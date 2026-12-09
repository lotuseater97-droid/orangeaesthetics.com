// Review-only synthetic net-to-date settlement coverage, never provider/bank transport or a cash posting.
import {createHash} from 'node:crypto';
import {currentCostLinesSql} from './local-cost-coverage.mjs';
import {syntheticIds as ids} from '../lib/synthetic-business-store.mjs';
import {businessLocalTime} from '../lib/business-local-time.mjs';
import {BusinessError} from '../lib/business-api.mjs';
const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
const digest=v=>createHash('sha256').update(JSON.stringify(stable(v))).digest('hex');
export async function merchantEvidence(query){
 const rows=(await query(`WITH fees AS (${currentCostLinesSql}), refunds AS (
 SELECT 'membership' AS kind,checkout_id AS order_id,refund_ref,amount_cents,refunded_at FROM oa_private.fixture_membership_refunds
 UNION ALL SELECT 'membership',checkout_id,refund_ref,amount_cents,refunded_at FROM oa_private.fixture_membership_incremental_refunds
 UNION ALL SELECT 'purchase',purchase_id,refund_ref,amount_cents,refunded_at FROM oa_private.fixture_test_purchase_refunds
 ) SELECT p.id AS payment_id,p.invoice_id,p.status,p.amount_cents::text AS gross,p.created_at::text AS posted_at,i.status AS invoice_status,i.balance_cents::text AS invoice_balance,i.total_cents::text AS invoice_total,
 COALESCE(c.state,o.state) AS order_state,COALESCE(c.amount_cents,o.amount_cents) AS order_amount,
 COALESCE((SELECT jsonb_agg(jsonb_build_object('ref',r.refund_ref,'amount_cents',r.amount_cents,'at',r.refunded_at) ORDER BY r.refund_ref) FROM refunds r WHERE (r.kind='membership' AND r.order_id=l.membership_id) OR (r.kind='purchase' AND r.order_id=l.purchase_id)),'[]'::jsonb) AS refunds,
 COALESCE((SELECT jsonb_agg(jsonb_build_object('review_id',a.action_id,'expense_id',a.expense_id,'amount_cents',a.amount_cents) ORDER BY a.expense_id,a.action_id) FROM fees a WHERE a.category='processing_fee' AND a.target_id=p.id),'[]'::jsonb) AS fees
 FROM oa_private.fixture_commerce_invoice_links l JOIN public.oa_payments p ON p.organization_id=l.organization_id AND p.id=l.payment_id AND p.invoice_id=l.invoice_id JOIN public.oa_invoices i ON i.organization_id=l.organization_id AND i.id=l.invoice_id
 LEFT JOIN oa_private.fixture_membership_checkouts c ON c.id=l.membership_id LEFT JOIN oa_private.fixture_member_test_purchases o ON o.id=l.purchase_id
 WHERE l.organization_id=$1 ORDER BY p.created_at,p.id`,[ids.org])).rows;
 const payments=rows.map(r=>{
  const gross_cents=Number(r.gross),refund_cents=r.refunds.reduce((n,x)=>n+x.amount_cents,0),fee_cents=r.fees.reduce((n,x)=>n+x.amount_cents,0),net_cents=gross_cents-refund_cents-fee_cents;
  if(![gross_cents,refund_cents,fee_cents,net_cents].every(Number.isSafeInteger))throw new BusinessError('INTERNAL','Invalid merchant evidence totals');
  const eligible=gross_cents>0&&refund_cents>=0&&fee_cents>=0&&net_cents>=0&&Number(r.invoice_total)===gross_cents&&r.order_amount===gross_cents&&Number(r.invoice_balance)===0&&
   (refund_cents===gross_cents?r.status==='refunded'&&r.order_state==='refunded'&&r.invoice_status==='refunded':r.status==='succeeded'&&r.order_state==='paid'&&r.invoice_status==='paid');
  const last=Math.max(Date.parse(r.posted_at),...r.refunds.map(x=>Date.parse(x.at)));
  return {payment_id:r.payment_id,invoice_id:r.invoice_id,gross_cents,refund_cents,fee_cents,net_cents,eligible,last_source_on:businessLocalTime(last).slice(0,10),evidence_digest:digest(r)};
 });
 const stored=(await query("SELECT DISTINCT ON (result->>'id') request_id,result,recorded_at FROM oa_private.fixture_business_record_actions WHERE organization_id=$1 AND kind='merchant_deposit_review' ORDER BY result->>'id',(result->>'revision')::int DESC",[ids.org])).rows;
 const byId=new Map(payments.map(p=>[p.payment_id,p])),claims=new Map();
 for(const h of stored)if(!h.result.released)for(const line of h.result.lines){
  if(claims.has(line.payment_id))throw new BusinessError('INTERNAL','Duplicate current synthetic deposit claim');
  claims.set(line.payment_id,h.result.id);
 }
 const batches=stored.map(h=>{
  const r=h.result,current=!r.released&&r.lines.every(l=>{const p=byId.get(l.payment_id);return p?.eligible&&p.evidence_digest===l.evidence_digest;});
  return {...r,review_id:h.request_id,recorded_at:h.recorded_at,current,stale:!r.released&&!current};
 });
 const matched=new Set(batches.filter(b=>b.current).flatMap(b=>b.lines.map(l=>l.payment_id)));
 const result=payments.map(p=>({...p,batch_id:claims.get(p.payment_id)??null,matched:matched.has(p.payment_id)}));
 const eligible=result.filter(p=>p.eligible),unmatched=eligible.filter(p=>!p.matched);
 const coverage={matched_net_cents:batches.filter(b=>b.current).reduce((n,b)=>n+b.net_cents,0),unmatched_eligible_net_cents:unmatched.reduce((n,p)=>n+p.net_cents,0),unmatched_payment_count:unmatched.length,unsupported_payment_count:result.length-eligible.length,stale_batch_count:batches.filter(b=>b.stale).length};
 if(Object.values(coverage).some(n=>!Number.isSafeInteger(n)||n<0))throw new BusinessError('INTERNAL','Invalid deposit coverage');
 return {payments:result,batches,coverage:{...coverage,basis:'Current synthetic full-payment net-to-date review only; later refunds or fee revisions invalidate coverage. No split payouts, payout timing adjustments, real bank statement, deposit posting or extra cost deduction.'}};
}
