// Protected disposable owner reporting. No provider actions or financial mutations.
import {BusinessError} from './business-api.mjs';
import {createPostgresTransactionRunner} from './postgres-transaction-runner.mjs';
import {financialReportPeriod} from './financial-report-period.mjs';
import {businessLocalTime} from './business-local-time.mjs';
import {summarizeMoney} from './owner-metrics.mjs';
import {summarizeExpenseCategories} from './owner-expense-report.mjs';
import {hostedManualReceiptHistory} from './hosted-manual-recognition.mjs';
import {hostedExpenseReportRows} from './hosted-expense-review.mjs';
import {ordinaryExpenseCategories} from './business-register-policy.mjs';
import {createHostedRetailOperations} from './hosted-retail-operations.mjs';
import {createHostedStaffTimekeeping} from './hosted-staff-timekeeping.mjs';
import {isDisposableMedicationInventoryOverview} from './hosted-medication-inventory-overview.mjs';
const fail=(code,message)=>{throw new BusinessError(code,message);};
const cents=n=>{if(!Number.isSafeInteger(n))fail('INTERNAL','Invalid report cents');return n;};
const nonnegative=n=>{const v=cents(Number(n));if(v<0)fail('INTERNAL','Invalid report balance');return v;};
const sum=values=>values.reduce((a,b)=>cents(a+nonnegative(b)),0);
const date=n=>businessLocalTime(n).slice(0,10);
const keys=['gross','refunds','earned','deferred','unreviewed'];
function balance(history,include){
 const result=Object.fromEntries(keys.map(k=>[k,0]));
 for(const receipt of history){
  if(!include(receipt.created))continue;
  const latest=receipt.revisions.filter(v=>include(v.at)).at(-1);
  const values=[receipt.amount_cents,latest?.refunded_cents??0,latest?.earned_cents??0,latest?.deferred_cents??0,latest?.unreviewed_cents??receipt.amount_cents];
  keys.forEach((k,i)=>{result[k]=cents(result[k]+nonnegative(values[i]));});
 }
 if(result.gross-result.refunds!==result.earned+result.deferred+result.unreviewed)fail('INTERNAL','Recognition balance mismatch');
 return result;
}
export function createHostedFinancialReport({pool,organizationId,retailPool,timePool,specialistMatches,medicationInventory,now=Date.now,allowMemberOrders=false}){
 if(medicationInventory!==undefined&&!isDisposableMedicationInventoryOverview(medicationInventory,organizationId))throw TypeError('Explicit branded disposable medication reporting required');
 const run=createPostgresTransactionRunner({pool,repeatableRead:true});
 if((retailPool===undefined)!==(timePool===undefined)||retailPool&&[pool,timePool].includes(retailPool)||timePool===pool)throw TypeError('Separate existing cost domains required');
 const retail=retailPool?createHostedRetailOperations({pool:retailPool,organizationId}):null;
 const workforce=timePool?createHostedStaffTimekeeping({pool:timePool,organizationId,now}):null;
 return async(actor,options)=>{
 const base=await run(async({query})=>{
  // Existing transaction runner already establishes repeatable-read; forbid all data writes.
  await query('SET TRANSACTION READ ONLY');
  if(actor?.active!==true||actor.organization_id!==organizationId||actor.role!=='owner')fail('FORBIDDEN','Verified owner required');
  const owner=(await query('SELECT role,active FROM public.oa_team_members WHERE organization_id=$1 AND user_id=$2',[organizationId,actor.user_id])).rows[0];
  if(owner?.role!=='owner'||owner.active!==true)fail('FORBIDDEN','Owner membership changed');
  const at=new Date((await query('SELECT CURRENT_TIMESTAMP AS at')).rows[0].at).getTime();
  let range;try{range=financialReportPeriod(options,at);}catch(e){fail('VALIDATION',e.message);}
  const history=await hostedManualReceiptHistory(query,organizationId,{allowMemberOrders});
  const opening=balance(history,t=>t<=at&&date(t)<range.start);
  const closing=balance(history,t=>t<=at&&date(t)<=range.end);
  const movement=Object.fromEntries(keys.map(k=>[k,cents(closing[k]-opening[k])]));
  const expenses=await hostedExpenseReportRows(query,organizationId);
  const dated=expenses.filter(e=>e.status==='paid'&&e.paid_on!==null);
  const paid=summarizeExpenseCategories({...range,expenses:dated});
  const unresolved=new Set(['other','equipment']);
  const operatingPaid=sum(paid.categories.filter(e=>!unresolved.has(e.category)).map(e=>e.amount_cents));
  const incurred=expenses.filter(e=>e.incurred_on>=range.start&&e.incurred_on<=range.end);
  const incurredCategories=ordinaryExpenseCategories.map(category=>({category,amount_cents:sum(incurred.filter(e=>e.category===category).map(e=>e.amount_cents))})).filter(e=>e.amount_cents>0);
  const other=(await query(`SELECT
   COALESCE(sum(amount_cents) FILTER(WHERE status='succeeded' AND (created_at AT TIME ZONE 'America/Los_Angeles')::date BETWEEN $3::date AND $4::date),0) AS excluded_succeeded_cents,
   COALESCE(sum(amount_cents) FILTER(WHERE status='refunded'),0) AS undated_refunded_cents,
   count(*)::int AS excluded_count
   FROM public.oa_payments WHERE organization_id=$1 AND NOT(id=ANY($2::uuid[])) AND status IN ('succeeded','refunded')`,[organizationId,history.map(r=>r.id),range.start,range.end])).rows[0];
  const specialist=(await query(`SELECT category,status,sum(amount_cents) AS amount_cents FROM public.oa_expenses
    WHERE organization_id=$1 AND NOT(category=ANY($2::text[])) AND status IN ('approved','paid') GROUP BY category,status`,[organizationId,ordinaryExpenseCategories])).rows.map(r=>({category:r.category,status:r.status,amount_cents:nonnegative(r.amount_cents)}));
  const receivable=(await query(`SELECT COALESCE(sum(balance_cents),0) AS balance_cents FROM public.oa_invoices WHERE organization_id=$1 AND status IN ('issued','partially_paid')`,[organizationId])).rows[0];
  const cash=summarizeMoney({charges:[{amount_cents:nonnegative(movement.gross)}],refunds:[{amount_cents:nonnegative(movement.refunds)}],expenses:[{amount_cents:paid.total_cents}]});
  return {...range,as_of:new Date(at).toISOString(),opening,closing,movement,cash,paid_expenses:paid,incurred_categories:incurredCategories,operating_paid_cents:operatingPaid,
    coverage:{undated_ordinary_paid_cents:sum(expenses.filter(e=>e.status==='paid'&&!e.paid_on).map(e=>e.amount_cents)),unclassified_paid_cents:paid.total_cents-operatingPaid,excluded_succeeded_cents:nonnegative(other.excluded_succeeded_cents),undated_refunded_cents:nonnegative(other.undated_refunded_cents),excluded_receipt_count:nonnegative(other.excluded_count),specialist_expenses_current:specialist,inventory_cost_available:false,payroll_cost_available:false,merchant_fee_available:false},
    current_recorded_receivables_cents:nonnegative(receivable.balance_cents),profitability_available:false,
    basis:'Pacific calendar dates; only reconciled manual receipt evidence and retained recognition/refund revisions through the selected boundaries. Expenses use current reviewed payment dates and classifications, not a locked historical close. Cash movement excludes unproved receipts, merchant fees, inventory and payroll; specialist expenses are current register evidence only, not additional period costs. No bank balance or profitability is represented.'};
 });
 // Medication evidence is a separately scoped current snapshot, never a period expense or additional deduction.
 const medication=medicationInventory?await medicationInventory.read({...actor,mfaVerified:true}):null;
 const medicationEvidence=medication?{medication_inventory:{as_of:medication.as_of,counts:medication.counts,alerts:medication.alerts,integrity_ok:medication.integrity_ok,valuation:medication.valuation,supplier_coverage:medication.supplier_coverage,additional_expense_cents:0,profitability_established:false,basis:'Current medication stock and supplier evidence, not a period expense. Purchase, usage, waste and shortage values are nonadditive; no extra deduction.'}}:{};
 if(!retail||!workforce)return {...base,...medicationEvidence};
 // Independent read-only snapshots of the already separated domain logins. No cross-role grants.
 const evidenceActor={...actor,mfaVerified:true}; // actor derives from the MFA-required hosted business verifier.
 const [inventory,labor,matched]=await Promise.all([retail.reportCosts(evidenceActor,base),workforce.periodLabor(evidenceActor,base),specialistMatches?.read(actor)]);
 const categoryTotal=category=>sum(base.coverage.specialist_expenses_current.filter(e=>e.category===category).map(e=>e.amount_cents));
 const supplier={unmatched_known_receipt_cents:inventory.current_known_receipt_cents,unknown_receipt_units:inventory.current_unknown_receipt_units,unmatched_inventory_expense_cents:categoryTotal('skincare_inventory'),unmatched_iv_inventory_expense_cents:categoryTotal('iv_inventory'),match_available:false,basis:'Current canonical stock receipt and expense register evidence; no canonical supplier match exists yet. Do not match equal amounts or subtract purchases again as FIFO cost.'};
 const payroll={unmatched_gross_expense_cents:categoryTotal('gross_payroll'),unmatched_employer_expense_cents:categoryTotal('employer_payroll_cost'),match_available:false,basis:'Current canonical expense evidence; approved gross preparation and gross expense records are not additive. Exact retained payroll match not yet available.'};
 return {...base,...medicationEvidence,inventory,labor,supplier:matched?.supplier??supplier,payroll:matched?.payroll??payroll,coverage:{...base.coverage,inventory_cost_available:inventory.period_cost_complete,payroll_cost_available:false,merchant_fee_available:false},basis:base.basis+' Retail and workforce evidence use separate restricted read-only snapshots with the business report cutoff; not a locked cross-domain accounting close. Specialist evidence is displayed separately, never added to the partial cash subtotal or used to infer profit.'};
 };
}
