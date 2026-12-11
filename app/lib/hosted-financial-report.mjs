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
export function createHostedFinancialReport({pool,organizationId}){
 const run=createPostgresTransactionRunner({pool,repeatableRead:true});
 return async(actor,options)=>run(async({query})=>{
  // Existing transaction runner already establishes repeatable-read; forbid all data writes.
  await query('SET TRANSACTION READ ONLY');
  if(actor?.active!==true||actor.organization_id!==organizationId||actor.role!=='owner')fail('FORBIDDEN','Verified owner required');
  const owner=(await query('SELECT role,active FROM public.oa_team_members WHERE organization_id=$1 AND user_id=$2',[organizationId,actor.user_id])).rows[0];
  if(owner?.role!=='owner'||owner.active!==true)fail('FORBIDDEN','Owner membership changed');
  const at=new Date((await query('SELECT CURRENT_TIMESTAMP AS at')).rows[0].at).getTime();
  let range;try{range=financialReportPeriod(options,at);}catch(e){fail('VALIDATION',e.message);}
  const history=await hostedManualReceiptHistory(query,organizationId);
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
}
