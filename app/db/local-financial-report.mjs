// Owner-only disposable reporting over the existing settlement, fulfillment, review and expense ledgers.
// No real merchant, employee or clinical data. Historical reporting is current-evidence reconciliation,
// not a locked accounting close. Recognition movements are calculated at two actual evidence cutoffs.
import {createHash} from 'node:crypto';
import {createPostgresTransactionRunner} from '../lib/postgres-transaction-runner.mjs';
import {cashDepositEvidence} from './local-cash-deposit-evidence.mjs';
import {merchantEvidence} from './local-merchant-evidence.mjs';
import {manualRecognition} from './local-manual-recognition.mjs';
import {localSupplierCoverage} from './local-supplier-coverage.mjs';
import {localCostCoverage} from './local-cost-coverage.mjs';
import {isDisposablePostgres} from './local-postgres-fixture.mjs';
import {BusinessError} from '../lib/business-api.mjs';
import {syntheticIds as ids} from '../lib/synthetic-business-store.mjs';
import {expenseTreatment} from './local-expense-operations.mjs';
import {financialReportPeriod} from '../lib/financial-report-period.mjs';
import {summarizeMoney} from '../lib/owner-metrics.mjs';
import {businessLocalTime} from '../lib/business-local-time.mjs';
const fail=(code,message)=>{throw new BusinessError(code,message);};
const owner=a=>{if(a?.role!=='owner'||a.user_id!==ids.owner||a.organization_id!==ids.org||a.active!==true||a.mfaVerified!==true)fail('FORBIDDEN','Verified fixture owner required');};
const cents=n=>{const x=Number(n);if(!Number.isSafeInteger(x))fail('INTERNAL','Invalid report total');return x;};
const positive=n=>{const x=cents(n);if(x<0)fail('INTERNAL','Invalid nonnegative balance');return x;};
const emptyCategories=()=>({operating:0,inventory:0,wages:0,employer_cost:0,fee:0,capital_review:0,unclassified:0});
const classify=rows=>{const result=emptyCategories();for(const r of rows){const key=expenseTreatment(r.category);result[key]=positive(result[key]+positive(r.amount_cents));}return result;};
const total=values=>cents(Object.values(values).reduce((n,v)=>n+v,0));
// Boundaries are exclusive. A current-day report excludes evidence after the supplied server clock.
const sql=`WITH cutoffs AS (
 SELECT 'opening'::text AS boundary,($1::date::timestamp AT TIME ZONE 'America/Los_Angeles') AS cutoff
 UNION ALL SELECT 'closing',LEAST((($2::date+1)::timestamp AT TIME ZONE 'America/Los_Angeles'),$4::timestamptz+interval '1 microsecond')
 ), settled AS (
 SELECT 'membership'::text AS kind,c.id,c.amount_cents,'[]'::jsonb AS lines,l.posted_at
 FROM oa_private.fixture_membership_checkouts c JOIN oa_private.fixture_commerce_invoice_links l ON l.membership_id=c.id AND l.organization_id=$3
 WHERE c.state IN ('paid','refunded')
 UNION ALL SELECT 'purchase',p.id,p.amount_cents,p.lines,l.posted_at
 FROM oa_private.fixture_member_test_purchases p JOIN oa_private.fixture_commerce_invoice_links l ON l.purchase_id=p.id AND l.organization_id=$3
 WHERE p.state IN ('paid','refunded')
 ), refunds AS (
 SELECT 'membership'::text AS kind,checkout_id AS id,refund_ref,amount_cents,refunded_at FROM oa_private.fixture_membership_refunds
 UNION ALL SELECT 'membership',checkout_id,refund_ref,amount_cents,refunded_at FROM oa_private.fixture_membership_incremental_refunds
 UNION ALL SELECT 'purchase',purchase_id,refund_ref,amount_cents,refunded_at FROM oa_private.fixture_test_purchase_refunds
 ), delivery AS (
 SELECT t.boundary,t.cutoff,s.*,COALESCE((SELECT sum(r.amount_cents) FROM refunds r WHERE r.kind=s.kind AND r.id=s.id AND r.refunded_at<t.cutoff),0) AS refunded_cents,
 COALESCE((SELECT sum((x->>'total_cents')::int) FROM jsonb_array_elements(s.lines) x WHERE
 (x->>'kind'='retail' AND EXISTS(SELECT 1 FROM oa_private.fixture_retail_reservations r JOIN public.oa_inventory_items i ON i.organization_id=r.organization_id AND i.id=r.item_id WHERE r.purchase_id=s.id AND r.organization_id=$3 AND i.sku=x->>'sku' AND r.fulfilled_at<t.cutoff))
 OR (x->>'kind'='iv' AND EXISTS(SELECT 1 FROM oa_private.fixture_paid_iv_fulfillment f WHERE f.purchase_id=s.id AND f.organization_id=$3 AND f.sku=x->>'sku' AND f.completed_at<t.cutoff))),0) AS delivered_cents
 FROM cutoffs t JOIN settled s ON s.posted_at<t.cutoff
 ), attributed AS (
 SELECT d.*,
 COALESCE((SELECT sum(l.amount_cents) FROM refunds r JOIN LATERAL (SELECT x.id,x.reviewed_at FROM oa_private.fixture_purchase_refund_reviews x WHERE x.refund_ref=r.refund_ref AND x.reviewed_at<d.cutoff ORDER BY x.revision DESC LIMIT 1) v ON true JOIN oa_private.fixture_purchase_refund_lines l ON l.review_id=v.id WHERE d.kind='purchase' AND r.kind='purchase' AND r.id=d.id AND r.refunded_at<d.cutoff AND v.reviewed_at<d.cutoff),0) AS allocated_cents,
 COALESCE((SELECT sum(l.amount_cents) FROM refunds r JOIN LATERAL (SELECT x.id,x.reviewed_at FROM oa_private.fixture_purchase_refund_reviews x WHERE x.refund_ref=r.refund_ref AND x.reviewed_at<d.cutoff ORDER BY x.revision DESC LIMIT 1) v ON true JOIN oa_private.fixture_purchase_refund_lines l ON l.review_id=v.id JOIN LATERAL jsonb_array_elements(d.lines) x ON x->>'sku'=l.sku WHERE d.kind='purchase' AND r.kind='purchase' AND r.id=d.id AND r.refunded_at<d.cutoff AND v.reviewed_at<d.cutoff AND
 ((x->>'kind'='retail' AND EXISTS(SELECT 1 FROM oa_private.fixture_retail_reservations z JOIN public.oa_inventory_items i ON i.organization_id=z.organization_id AND i.id=z.item_id WHERE z.purchase_id=d.id AND z.organization_id=$3 AND i.sku=l.sku AND z.fulfilled_at<d.cutoff))
 OR (x->>'kind'='iv' AND EXISTS(SELECT 1 FROM oa_private.fixture_paid_iv_fulfillment f WHERE f.purchase_id=d.id AND f.organization_id=$3 AND f.sku=l.sku AND f.completed_at<d.cutoff)))),0) AS delivered_refunds
 FROM delivery d
 ), recognition AS (
 SELECT d.*,
 CASE WHEN d.kind='membership' THEN COALESCE((SELECT CASE WHEN v.expected_refunded_cents=d.refunded_cents THEN v.earned_cents ELSE 0 END FROM oa_private.fixture_membership_earned_reviews v WHERE v.checkout_id=d.id AND v.reviewed_at<d.cutoff ORDER BY v.revision DESC LIMIT 1),0)
 WHEN d.refunded_cents=d.amount_cents OR d.delivered_cents=0 THEN 0
 WHEN d.delivered_cents=d.amount_cents THEN d.amount_cents-d.refunded_cents
 WHEN d.allocated_cents=d.refunded_cents THEN d.delivered_cents-d.delivered_refunds ELSE 0 END AS earned,
 CASE WHEN d.kind='purchase' AND d.delivered_cents>0 AND d.delivered_cents<d.amount_cents AND d.refunded_cents>0 AND d.refunded_cents<d.amount_cents AND d.allocated_cents<>d.refunded_cents THEN d.amount_cents-d.refunded_cents ELSE 0 END AS unresolved
 FROM attributed d
 ), balances AS (
 SELECT t.boundary,t.cutoff,
 COALESCE((SELECT sum(r.amount_cents) FROM recognition r WHERE r.boundary=t.boundary),0) AS gross,
 COALESCE((SELECT sum(r.refunded_cents) FROM recognition r WHERE r.boundary=t.boundary),0) AS refunds,
 COALESCE((SELECT sum(r.earned) FROM recognition r WHERE r.boundary=t.boundary),0) AS earned,
 COALESCE((SELECT sum(r.unresolved) FROM recognition r WHERE r.boundary=t.boundary),0) AS unresolved,
 COALESCE((SELECT sum(r.amount_cents-r.refunded_cents-r.earned-r.unresolved) FROM recognition r WHERE r.boundary=t.boundary),0) AS deferred,
 COALESCE((SELECT sum(r.earned) FROM recognition r WHERE r.boundary=t.boundary AND r.kind='membership'),0) AS membership_earned,
 COALESCE((SELECT sum((a.quantity-COALESCE((SELECT sum(z.quantity) FROM oa_private.fixture_retail_return_allocations z JOIN oa_private.fixture_retail_returns v ON v.request_id=z.request_id WHERE z.allocation_id=a.id AND v.disposition='resellable' AND v.recorded_at<t.cutoff),0))*a.unit_cost_cents::bigint)
 FROM oa_private.fixture_retail_cost_allocations a JOIN oa_private.fixture_retail_reservations r ON r.purchase_id=a.purchase_id AND r.item_id=a.item_id WHERE r.organization_id=$3 AND r.fulfilled_at<t.cutoff AND a.unit_cost_cents IS NOT NULL),0) AS retail_cost,
 COALESCE((SELECT sum(v.cost_cents) FROM oa_private.fixture_paid_iv_fulfillment f JOIN LATERAL (SELECT cost_cents FROM oa_private.fixture_iv_cost_reviews x WHERE x.purchase_id=f.purchase_id AND x.reviewed_at<t.cutoff ORDER BY x.revision DESC LIMIT 1) v ON true WHERE f.organization_id=$3 AND f.completed_at<t.cutoff),0) AS iv_cost
 FROM cutoffs t
 ), paid_expenses AS (
 SELECT e.category,sum(e.amount_cents) AS amount_cents FROM oa_private.fixture_effective_expenses e
 WHERE e.organization_id=$3 AND e.status='paid' AND e.paid_on BETWEEN $1 AND $2 AND e.payment_evidence_at<=$4 GROUP BY e.category
 ), incurred_expenses AS (
 SELECT category,sum(amount_cents) AS amount_cents FROM oa_private.fixture_effective_expenses WHERE organization_id=$3 AND status IN ('approved','paid') AND incurred_on BETWEEN $1 AND $2 GROUP BY category
 )
 SELECT
 (SELECT to_jsonb(b) FROM balances b WHERE boundary='opening') AS opening,
 (SELECT to_jsonb(b) FROM balances b WHERE boundary='closing') AS closing,
 (SELECT COALESCE(jsonb_agg(to_jsonb(e) ORDER BY e.category),'[]'::jsonb) FROM paid_expenses e) AS paid_categories,
 (SELECT COALESCE(jsonb_agg(to_jsonb(e) ORDER BY e.category),'[]'::jsonb) FROM incurred_expenses e) AS incurred_categories,
 (SELECT jsonb_build_object(
 'other_receipts_cents',COALESCE(sum(p.amount_cents) FILTER(WHERE p.status='succeeded' AND (p.created_at AT TIME ZONE 'America/Los_Angeles')::date BETWEEN $1 AND $2 AND p.created_at<=$4),0),
 'other_refunded_cents',COALESCE(sum(p.amount_cents) FILTER(WHERE p.status='refunded'),0)
 ) FROM public.oa_payments p WHERE p.organization_id=$3 AND NOT EXISTS(SELECT 1 FROM oa_private.fixture_commerce_invoice_links l WHERE l.organization_id=p.organization_id AND l.payment_id=p.id)) AS other,
 (SELECT COALESCE(sum(e.amount_cents),0) FROM oa_private.fixture_effective_expenses e WHERE e.organization_id=$3 AND e.status='paid' AND e.paid_on IS NULL) AS undated_expense_cents,
 (SELECT count(*) FROM oa_private.fixture_membership_checkouts c WHERE c.state IN ('paid','refunded') AND NOT EXISTS(SELECT 1 FROM settled s WHERE s.kind='membership' AND s.id=c.id))+
 (SELECT count(*) FROM oa_private.fixture_member_test_purchases p WHERE p.state IN ('paid','refunded') AND NOT EXISTS(SELECT 1 FROM settled s WHERE s.kind='purchase' AND s.id=p.id)) AS unlinked_paid_orders,
 (SELECT jsonb_build_object(
 'receivables_cents',COALESCE(sum(balance_cents) FILTER(WHERE status IN ('issued','partially_paid')),0),
 'overdue_cents',COALESCE(sum(balance_cents) FILTER(WHERE status IN ('issued','partially_paid') AND due_at<$4),0)) FROM public.oa_invoices WHERE organization_id=$3) AS receivables`;
export function createLocalFinancialReport({db,checkoutReview=null,staffTimekeeping=null,now=()=>Date.now()}={}){
 if(!isDisposablePostgres(db)||typeof now!=='function')throw TypeError('Explicit disposable report database required');
 async function report(actor,options={},snapshotQuery=null){
  owner(actor);const query=snapshotQuery??db.query;
  let range;try{range=financialReportPeriod(options,now());}catch(e){fail('VALIDATION',e.message);}
  const row=(await query(sql,[range.start,range.end,ids.org,new Date(now()).toISOString()])).rows[0];
  const unpack=b=>Object.fromEntries(['gross','refunds','earned','unresolved','deferred','membership_earned','retail_cost','iv_cost'].map(k=>[k,positive(b[k])]));
  const opening=unpack(row.opening),closing=unpack(row.closing);
  for(const b of [opening,closing])if(b.gross-b.refunds!==b.earned+b.deferred+b.unresolved)fail('INTERNAL','Period recognition balance mismatch');
  const movement=Object.fromEntries(Object.keys(opening).map(k=>[k,cents(closing[k]-opening[k])]));
  const paid=classify(row.paid_categories),incurred=classify(row.incurred_categories);
  const other=positive(row.other.other_receipts_cents),expenses=total(paid);
  const manual_recognition=await manualRecognition(query,{start:range.start,end:range.end,at:new Date(now()).toISOString()});
  const cash=summarizeMoney({charges:[{amount_cents:positive(movement.gross)},{amount_cents:other}],refunds:[{amount_cents:positive(movement.refunds)},{amount_cents:positive(manual_recognition.movement.refunded_cents)}],expenses:[{amount_cents:expenses}]});
  const labor=staffTimekeeping?await staffTimekeeping.periodLabor(actor,range,snapshotQuery):null;
  const supplier_coverage=await localSupplierCoverage(query),cost_coverage=await localCostCoverage(query);
  const payrollMatch=staffTimekeeping?await staffTimekeeping.payrollMatches(actor,snapshotQuery):null;
  const payroll_coverage=payrollMatch?{matched_gross_cents:payrollMatch.matched_gross_cents,unmatched_gross_expense_cents:payrollMatch.unmatched_gross_expense_cents,stale_match_count:payrollMatch.stale_match_count,basis:payrollMatch.basis}:null;
  const merchant_coverage=(await merchantEvidence(query)).coverage,cash_deposit_coverage=(await cashDepositEvidence(query)).coverage;
  const result=cents(movement.earned+manual_recognition.movement.earned_cents-movement.retail_cost-movement.iv_cost-incurred.operating-incurred.employer_cost-incurred.fee-(labor?.known_approved_gross_cents??0));
  return {...range,opening,closing,movement,cash,paid_expense_categories:row.paid_categories.map(r=>({...r,amount_cents:positive(r.amount_cents),treatment:expenseTreatment(r.category)})),paid_expense_breakdown:paid,incurred_expense_breakdown:incurred,
   manual_recognition,merchant_coverage,cash_deposit_coverage,other_recorded_receipts_cents:other,undated_paid_expense_cents:positive(row.undated_expense_cents),other_refunded_payment_cents:positive(row.other.other_refunded_cents),unlinked_paid_orders:positive(row.unlinked_paid_orders),
   current_receivables:{...row.receivables,as_of:new Date(now()).toISOString()},supplier_coverage,cost_coverage,payroll_coverage,labor,known_result_after_recorded_costs_cents:result,profitability_available:false,
   basis:'Pacific calendar dates; commerce uses recorded settlement, refund, delivery and review evidence through each boundary. Expenses use current approved/paid records by incurred date and paid evidence by payment date. Other receipts use record date for cash and reviewed recognition evidence for earned movements. Reviewed expense date and ordinary classification corrections use current evidence, not historical period locking. Current valid payroll is booked by approval date, not allocated to individual workdays. Receivables are current, not historical. This is not a locked accounting close or actual profit.',mode:'synthetic_test'};
 }
 async function overview(actor){
  owner(actor);const at=new Date(now()).toISOString(),today=businessLocalTime(now()).slice(0,10);
  const records=(await db.query(`SELECT jsonb_build_object(
   'pending_appointment_requests',(SELECT count(*) FROM public.oa_appointments WHERE organization_id=$1 AND status IN ('requested','under_review')),
   'confirmed_appointments_today',(SELECT count(*) FROM public.oa_appointments WHERE organization_id=$1 AND status='confirmed' AND (requested_at AT TIME ZONE 'America/Los_Angeles')::date=$2),
   'pending_callbacks',(SELECT count(*) FROM oa_private.fixture_service_requests WHERE organization_id=$1 AND status IN ('new','contacted')),
   'open_tasks',(SELECT count(*) FROM public.oa_tasks WHERE organization_id=$1 AND status IN ('open','in_progress')),
   'low_stock_count',(SELECT count(*) FROM public.oa_inventory_items i WHERE i.organization_id=$1 AND COALESCE((SELECT sum(m.quantity_delta) FROM public.oa_inventory_movements m WHERE m.organization_id=i.organization_id AND m.item_id=i.id),0)-COALESCE((SELECT sum(r.quantity) FROM oa_private.fixture_retail_reservations r JOIN oa_private.fixture_member_test_purchases p ON p.id=r.purchase_id WHERE r.organization_id=i.organization_id AND r.item_id=i.id AND r.movement_id IS NULL AND (p.state='paid' OR (p.state='pending' AND p.expires_at>$3))),0)<=i.reorder_threshold),
   'draft_expenses',(SELECT count(*) FROM public.oa_expenses WHERE organization_id=$1 AND status='draft'),
   'submitted_expenses',(SELECT count(*) FROM public.oa_expenses WHERE organization_id=$1 AND status='submitted'),
   'member_accounts',(SELECT count(*) FROM oa_private.fixture_member_accounts),
   'active_verified_memberships',(SELECT count(*) FROM oa_private.fixture_member_subscriptions WHERE state='active' AND payment_verified AND period_start<=$3 AND period_end>$3),
   'paid_iv_review_pending',(SELECT count(*) FROM oa_private.fixture_member_test_purchases p WHERE p.state='paid' AND EXISTS(SELECT 1 FROM jsonb_array_elements(p.lines) l WHERE l->>'kind'='iv') AND NOT EXISTS(SELECT 1 FROM oa_private.fixture_paid_iv_fulfillment f WHERE f.purchase_id=p.id AND f.completed_at IS NOT NULL))
   ) AS counts`,[ids.org,today,at])).rows[0].counts;
  // Current commerce aggregates already implement complete fixture-ledger reconciliation.
  const commerce=checkoutReview?await checkoutReview.owner(actor):null;
  const monthly=await report(actor,{period:'month'});
  const fallback=monthly.cash;
  return {...records,persistent:true,today,month:monthly,commerce_enabled:!!commerce,
   gross_cents:commerce?commerce.totals.gross_cents+commerce.finance.other_settled_receipts_cents:fallback.gross_cents,
   refunds_cents:commerce?commerce.totals.refund_cents+commerce.finance.manual_recognition.closing.refunded_cents:fallback.refund_cents,
   expenses_cents:commerce?commerce.finance.paid_operating_expenses_cents:fallback.expenses_cents,
   net_cash_before_other_costs_cents:commerce?commerce.finance.net_recorded_cash_before_other_costs_cents:fallback.net_cash_before_other_costs_cents,
   receivables_cents:monthly.current_receivables.receivables_cents,
   accounting_basis:commerce?'Current cumulative disposable business records; month report uses dated evidence. Counts and current receivables are not historical. No actual profit.':'Persistent month-to-date recorded evidence; no simulated checkout enabled. No actual profit.'};
 }
 // A retained close preparation is evidence only, never a posting, lock, or finalized profit.
 const closeTx=createPostgresTransactionRunner({pool:db.pool,repeatableRead:true});
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
 const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
 const digest=v=>createHash('sha256').update(JSON.stringify(stable(v))).digest('hex');
 const scoped=['public.oa_invoices','public.oa_payments','public.oa_expenses','public.oa_inventory_items','public.oa_inventory_movements','oa_private.fixture_commerce_invoice_links','oa_private.fixture_retail_reservations','oa_private.fixture_retail_receipts','oa_private.fixture_retail_returns','oa_private.fixture_paid_iv_fulfillment','oa_private.fixture_expense_payment_evidence','oa_private.fixture_supplier_receipt_matches','oa_private.fixture_cost_expense_reviews','oa_private.fixture_payroll_expense_matches','oa_private.fixture_business_record_actions'];
 const fixture=['fixture_membership_checkouts','fixture_member_test_purchases','fixture_membership_refunds','fixture_membership_incremental_refunds','fixture_test_purchase_refunds','fixture_retail_cost_allocations','fixture_retail_return_allocations','fixture_purchase_refund_reviews','fixture_purchase_refund_lines','fixture_membership_earned_reviews','fixture_iv_cost_reviews','fixture_cost_expense_lines','fixture_staff_clock_states','fixture_staff_weekly_sheets'];
 // All table names are fixed internal constants. Only hashes leave the database, not source row contents.
 const sourceSql='SELECT jsonb_build_array('+[...scoped.map(t=>" (SELECT encode(digest(COALESCE(string_agg(to_jsonb(x)::text, E'\\n' ORDER BY to_jsonb(x)::text),''),'sha256'),'hex') FROM "+t+" x WHERE x.organization_id=$1)"),...fixture.map(t=>" (SELECT encode(digest(COALESCE(string_agg(to_jsonb(x)::text, E'\\n' ORDER BY to_jsonb(x)::text),''),'sha256'),'hex') FROM oa_private."+t+" x)")].join(',')+') AS fingerprints';
 async function closeSnapshot(actor,start,end,q){
  let range;try{range=financialReportPeriod({period:'custom',start,end},now());}catch(e){fail('VALIDATION',e.message);}
  if(range.partial_period||(Date.parse(end+'T00:00:00Z')-Date.parse(start+'T00:00:00Z'))/86400000>365)fail('VALIDATION','Completed historical range of at most 366 days required');
  const r=await report(actor,{period:'custom',start,end},q),labor=staffTimekeeping?await staffTimekeeping.closeLaborReadiness(actor,range,q):null;
  const extra=(await q(`SELECT jsonb_build_object(
   'unreviewed_expenses',(SELECT count(*) FROM public.oa_expenses WHERE organization_id=$1 AND status IN ('draft','submitted') AND incurred_on BETWEEN $2 AND $3),
   'missing_membership_reviews',(SELECT count(*) FROM oa_private.fixture_membership_checkouts c WHERE c.state IN ('paid','refunded') AND NOT EXISTS(SELECT 1 FROM oa_private.fixture_membership_earned_reviews v WHERE v.checkout_id=c.id AND v.revision=(SELECT max(x.revision) FROM oa_private.fixture_membership_earned_reviews x WHERE x.checkout_id=c.id) AND v.expected_refunded_cents=COALESCE((SELECT r.amount_cents FROM oa_private.fixture_membership_refunds r WHERE r.checkout_id=c.id),(SELECT sum(r.amount_cents) FROM oa_private.fixture_membership_incremental_refunds r WHERE r.checkout_id=c.id),0))),
   'unlinked_returns',(SELECT count(*) FROM oa_private.fixture_retail_returns t WHERE t.organization_id=$1 AND NOT EXISTS(SELECT 1 FROM oa_private.fixture_purchase_refund_lines l JOIN oa_private.fixture_current_purchase_refund_reviews v ON v.id=l.review_id WHERE l.return_id=t.request_id)),
   'unknown_delivered_units',COALESCE((SELECT sum(a.quantity-COALESCE((SELECT sum(z.quantity) FROM oa_private.fixture_retail_return_allocations z JOIN oa_private.fixture_retail_returns t ON t.request_id=z.request_id WHERE z.allocation_id=a.id AND t.disposition='resellable'),0)) FROM oa_private.fixture_retail_cost_allocations a JOIN oa_private.fixture_retail_reservations r ON r.purchase_id=a.purchase_id AND r.item_id=a.item_id WHERE r.organization_id=$1 AND r.movement_id IS NOT NULL AND a.unit_cost_cents IS NULL),0),
   'unallocated_delivered_units',COALESCE((SELECT sum(r.quantity-COALESCE((SELECT sum(a.quantity) FROM oa_private.fixture_retail_cost_allocations a WHERE a.purchase_id=r.purchase_id AND a.item_id=r.item_id),0)) FROM oa_private.fixture_retail_reservations r WHERE r.organization_id=$1 AND r.movement_id IS NOT NULL),0),
   'manual_invoice_discrepancies',(SELECT count(*) FROM public.oa_invoices i WHERE i.organization_id=$1 AND NOT EXISTS(SELECT 1 FROM oa_private.fixture_commerce_invoice_links l WHERE l.invoice_id=i.id AND l.organization_id=i.organization_id) AND (EXISTS(SELECT 1 FROM public.oa_payments p WHERE p.organization_id=i.organization_id AND p.invoice_id=i.id AND p.status='refunded') OR i.status<>'void' AND i.total_cents-i.balance_cents<>COALESCE((SELECT sum(p.amount_cents) FROM public.oa_payments p WHERE p.organization_id=i.organization_id AND p.invoice_id=i.id AND p.status='succeeded'),0)-COALESCE((SELECT sum(r.refunded_cents) FROM oa_private.fixture_manual_refund_totals r WHERE r.organization_id=i.organization_id AND r.invoice_id=i.id),0)))
   ) AS metrics`,[ids.org,start,end])).rows[0].metrics;
  const issues=[];
  const add=(code,label,value,unit,scope='current')=>{if(!Number.isSafeInteger(value)||value<0)fail('INTERNAL','Invalid close evidence metric');if(value)issues.push({code,label,value,unit,scope});};
  add('unreviewed_expenses','Draft or submitted expenses',extra.unreviewed_expenses,'count','period');
  add('undated_payments','Paid expenses missing payment dates',r.undated_paid_expense_cents,'cents');
  add('manual_refunds','Other refunded payments lacking dated evidence',r.other_refunded_payment_cents,'cents');
  add('manual_income','Other recorded receipts requiring recognition review at closing boundary',r.manual_recognition.closing.unreviewed_cents,'cents','closing_boundary');
  add('unlinked_settlements','Paid orders missing ledger links',r.unlinked_paid_orders,'count');
  add('unresolved_refunds','Unresolved refund attribution at closing boundary',r.closing.unresolved,'cents','period');
  add('membership_reviews','Memberships missing current recognition review',extra.missing_membership_reviews,'count');
  add('physical_returns','Physical returns without current refund linkage',extra.unlinked_returns,'count');
  add('retail_cost_unknown','Delivered units without known cost',extra.unknown_delivered_units,'count');
  add('retail_cost_unallocated','Delivered units lacking allocation',extra.unallocated_delivered_units,'count');
  add('iv_cost_missing','Completed IV visits without reviewed cost',r.cost_coverage.unreviewed_completed_iv_count,'count');
  add('iv_cost_unlinked','Reviewed IV cost missing inventory evidence',r.cost_coverage.iv_unlinked_cost_cents,'cents');
  add('iv_cost_stale','Stale cost evidence allocations',r.cost_coverage.stale_allocation_count,'count');
  add('merchant_fee_unlinked','Recorded fees lacking settlement evidence',r.cost_coverage.fee_unallocated_cents,'cents');
  add('deposit_unmatched','Verified test settlements without current deposit evidence',r.merchant_coverage.unmatched_payment_count,'count');
  add('deposit_unsupported','Settlements requiring unsupported payout adjustment review',r.merchant_coverage.unsupported_payment_count,'count');
  add('deposit_stale','Stale synthetic deposit reviews',r.merchant_coverage.stale_batch_count,'count');
  add('cash_deposit_unmatched','Cash/check receipts without current gross deposit evidence',r.cash_deposit_coverage.unmatched_receipt_count,'count');
  add('cash_deposit_unsupported','Cash/check records requiring other deposit evidence review',r.cash_deposit_coverage.unsupported_receipt_count,'count');
  add('cash_deposit_stale','Stale cash/check deposit matches',r.cash_deposit_coverage.stale_batch_count,'count');
  add('supplier_receipts','Known supplier receipts missing expense link',r.supplier_coverage.unmatched_known_receipt_cents,'cents');
  add('supplier_units','Supplier units missing receipt cost',r.supplier_coverage.unknown_receipt_units,'count');
  add('supplier_expenses','Inventory expenses missing receipt link',r.supplier_coverage.unmatched_inventory_expense_cents,'cents');
  add('supplier_difference','Supplier expense/receipt difference',Math.abs(r.supplier_coverage.matched_receipt_cents-r.supplier_coverage.matched_supplier_expense_cents),'cents');
  add('payroll_unapproved','Intersecting employee workweeks without current approval',labor?.unresolved_count??0,'count','intersecting_workweeks');
  add('payroll_unmatched','Gross payroll expenses missing current approved-week match',r.payroll_coverage?.unmatched_gross_expense_cents??0,'cents');
  add('payroll_stale','Stale gross payroll matches',r.payroll_coverage?.stale_match_count??0,'count');
  add('manual_invoice_discrepancies','Manual invoice/payment discrepancies',extra.manual_invoice_discrepancies,'count');
  add('capital_review','Equipment costs require classification',r.incurred_expense_breakdown.capital_review,'cents','period');
  add('unclassified','Unclassified incurred expenses',r.incurred_expense_breakdown.unclassified,'cents','period');
  const {today,...historical}=r;const {as_of,...current_receivables}=historical.current_receivables;
  // Omit clock-only metadata; use a conservative current-source digest, including later evidence.
  const snapshot={report:{...historical,current_receivables},labor_readiness:labor,issues,external_gates:['Actual bank and merchant statements, fee verification and deposits','Employer payroll, taxes, capital classification and accounting-policy approval',...(!staffTimekeeping?['Staff timekeeping not enabled']:[])],source_fingerprint:digest((await q(sourceSql,[ids.org])).rows[0].fingerprints),finalized:false,profitability_available:false};
  return {snapshot,evidence_digest:digest(snapshot)};
 }
 async function closePreparation(actor,{start,end}={}){
  owner(actor);
  return closeTx(async({query:q})=>{
   const current=await closeSnapshot(actor,start,end,q);
   const history=(await q('SELECT id,revision,supersedes_id,evidence_digest,review_note,recorded_at,snapshot FROM oa_private.fixture_financial_close_preparations WHERE organization_id=$1 AND start_on=$2 AND end_on=$3 ORDER BY revision DESC LIMIT 21',[ids.org,start,end])).rows;
   const latest=history[0]??null;
   return {...current,latest:latest?{...latest,stale:latest.evidence_digest!==current.evidence_digest}:null,history:history.slice(0,20).map(({snapshot,...h})=>h),history_complete:history.length<=20,finalized:false,mode:'synthetic_test'};
  });
 }
 async function recordClosePreparation(actor,p){
  owner(actor);
  if(!uuid.test(p.request_id??'')||p.expected_revision_id!==null&&!uuid.test(p.expected_revision_id??'')||!/^[a-f0-9]{64}$/.test(p.evidence_digest??'')||typeof p.review_note!=='string'||!p.review_note.trim()||p.review_note.length>240||p.reviewed!==true)fail('VALIDATION','Explicit reviewed close preparation required');
  try{return await closeTx(async({query:q})=>{
   const old=(await q('SELECT id,start_on::text AS start_on,end_on::text AS end_on,revision,supersedes_id,evidence_digest,review_note FROM oa_private.fixture_financial_close_preparations WHERE organization_id=$1 AND id=$2',[ids.org,p.request_id])).rows[0];
   if(old){if(old.start_on!==p.start||old.end_on!==p.end||old.supersedes_id!==p.expected_revision_id||old.evidence_digest!==p.evidence_digest||old.review_note!==p.review_note)fail('CONFLICT','Close preparation identity mismatch');return {id:old.id,revision:old.revision,finalized:false};}
   const current=await closeSnapshot(actor,p.start,p.end,q);
   const latest=(await q('SELECT id,revision,evidence_digest FROM oa_private.fixture_financial_close_preparations WHERE organization_id=$1 AND start_on=$2 AND end_on=$3 ORDER BY revision DESC LIMIT 1',[ids.org,p.start,p.end])).rows[0];
   if((latest?.id??null)!==p.expected_revision_id||current.evidence_digest!==p.evidence_digest||latest?.evidence_digest===current.evidence_digest)fail('CONFLICT','Close preparation evidence changed or already reviewed');
   const revision=(latest?.revision??0)+1;
   await q("INSERT INTO public.oa_organizations(id,name) VALUES($1,'Member demo organization') ON CONFLICT(id) DO NOTHING",[ids.org]);
   await q('INSERT INTO oa_private.fixture_financial_close_preparations(id,organization_id,start_on,end_on,revision,supersedes_id,evidence_digest,review_note,snapshot,actor_id,recorded_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11)',[p.request_id,ids.org,p.start,p.end,revision,p.expected_revision_id,p.evidence_digest,p.review_note,JSON.stringify(current.snapshot),actor.user_id,new Date(now()).toISOString()]);
   return {id:p.request_id,revision,finalized:false};
  });}catch(e){if(['23505','40001'].includes(e.code))fail('CONFLICT','Concurrent close preparation; refresh');throw e;}
 }
 return Object.freeze({report,overview,closePreparation,recordClosePreparation});
}
