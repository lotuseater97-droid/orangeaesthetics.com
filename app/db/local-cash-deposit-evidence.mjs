// Whole-receipt gross cash/check deposit evidence. Not bank transport, a new cash ledger, or net cash on hand.
import {createHash} from 'node:crypto';
import {BusinessError} from '../lib/business-api.mjs';
import {businessLocalTime} from '../lib/business-local-time.mjs';
import {syntheticIds as ids} from '../lib/synthetic-business-store.mjs';
const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
const digest=v=>createHash('sha256').update(JSON.stringify(stable(v))).digest('hex');
export async function cashDepositEvidence(query){
 const rows=(await query(`SELECT p.id AS payment_id,p.invoice_id,p.method,p.status,p.amount_cents::text AS amount,p.created_at::text AS posted_at,p.deposited_at::text AS original_deposit_at,p.external_reference,a.request_id AS source_id,a.evidence->>'amount_cents' AS source_amount,a.evidence->>'method' AS source_method,a.result->>'payment_id' AS source_payment
 FROM public.oa_payments p LEFT JOIN oa_private.fixture_business_record_actions a ON a.organization_id=p.organization_id AND a.request_id=p.id AND a.kind='invoice_receipt'
 WHERE p.organization_id=$1 AND p.method IN ('cash','check') AND p.status IN ('succeeded','refunded') AND NOT EXISTS(SELECT 1 FROM oa_private.fixture_commerce_invoice_links l WHERE l.organization_id=p.organization_id AND l.invoice_id=p.invoice_id)
 ORDER BY p.created_at,p.id`,[ids.org])).rows;
 const payments=rows.map(r=>{
  const gross_cents=Number(r.amount);
  if(!Number.isSafeInteger(gross_cents)||gross_cents<=0)throw new BusinessError('INTERNAL','Invalid recorded gross receipt');
  const eligible=r.status==='succeeded'&&r.original_deposit_at===null&&r.source_id===r.payment_id&&r.source_payment===r.payment_id&&Number(r.source_amount)===gross_cents&&r.source_method===r.method&&r.external_reference==='fixture-recorded-receipt-'+r.payment_id;
  return {payment_id:r.payment_id,invoice_id:r.invoice_id,method:r.method,gross_cents,posted_at:r.posted_at,received_on:businessLocalTime(Date.parse(r.posted_at)).slice(0,10),eligible,evidence_digest:digest(r)};
 });
 const rows2=(await query("SELECT DISTINCT ON (result->>'id') request_id,result,recorded_at FROM oa_private.fixture_business_record_actions WHERE organization_id=$1 AND kind='cash_deposit_review' ORDER BY result->>'id',(result->>'revision')::int DESC",[ids.org])).rows;
 const byId=new Map(payments.map(p=>[p.payment_id,p])),claims=new Map();
 for(const h of rows2)if(!h.result.released)for(const line of h.result.lines){
  if(claims.has(line.payment_id))throw new BusinessError('INTERNAL','Duplicate current manual deposit claim');
  claims.set(line.payment_id,h.result.id);
 }
 const batches=rows2.map(h=>{
  const r=h.result,current=!r.released&&r.lines.every(l=>{const p=byId.get(l.payment_id);return p?.eligible&&p.evidence_digest===l.evidence_digest;});
  return {...r,review_id:h.request_id,recorded_at:h.recorded_at,current,stale:!r.released&&!current};
 });
 const matched=new Map(batches.filter(b=>b.current).flatMap(b=>b.lines.map(l=>[l.payment_id,b])));
 const records=payments.map(p=>({...p,batch_id:claims.get(p.payment_id)??null,matched:matched.has(p.payment_id),deposited_on:matched.get(p.payment_id)?.deposited_on??null}));
 const eligible=records.filter(p=>p.eligible),unmatched=eligible.filter(p=>!p.matched);
 const sum=(arr,k)=>arr.reduce((n,p)=>n+p[k],0);
 const coverage={matched_gross_cents:sum(batches.filter(b=>b.current),'gross_cents'),unmatched_cash_cents:sum(unmatched.filter(p=>p.method==='cash'),'gross_cents'),unmatched_check_cents:sum(unmatched.filter(p=>p.method==='check'),'gross_cents'),unmatched_receipt_count:unmatched.length,unsupported_receipt_count:records.length-eligible.length,stale_batch_count:batches.filter(b=>b.stale).length};
 if(Object.values(coverage).some(n=>!Number.isSafeInteger(n)||n<0))throw new BusinessError('INTERNAL','Invalid manual deposit coverage');
 return {payments:records,batches,coverage:{...coverage,basis:'Whole original gross cash/check receipts matched to an invented deposit slip; reviewed refunds remain separate outflows. No inference of deposit timing for historical records, actual bank balance, net cash on hand or additional revenue.'}};
}
