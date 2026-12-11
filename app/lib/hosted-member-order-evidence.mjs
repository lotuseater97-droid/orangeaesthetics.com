// Documentary registered-account order settlement over retained canonical evidence.
// No provider action, clinical authorization, grant, fulfillment or order mutation.
import {BusinessError} from './business-api.mjs';
import {createPostgresTransactionRunner} from './postgres-transaction-runner.mjs';
import {createPostgresIdempotencyAdapter} from './postgres-idempotency.mjs';
import {inspectHostedManualInvoice} from './hosted-manual-refund-evidence.mjs';
import {manualReceiptProofSql} from './hosted-manual-recognition.mjs';
import {isReviewNote,manualInvoiceReviewLockKey} from './business-register-policy.mjs';
import {projectCart} from './member-cart-policy.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,message)=>{throw new BusinessError(code,message);};
const cents=v=>{const n=Number(v);if(!Number.isSafeInteger(n)||n<0)fail('INTERNAL','Invalid canonical cents');return n;};
const sum=values=>values.reduce((a,v)=>cents(a+cents(v)),0);
const safe=v=>{const {actor_id,audit_id,evidence_kind,review_note,...result}=v;return result;};
const maxAllocations=36;
const validAllocation=a=>Array.isArray(a)&&a.length===3&&uuid.test(a[0]??'')&&uuid.test(a[1]??'')&&Number.isSafeInteger(a[2])&&a[2]>0;
// Explicit owner-reviewed allocation, not an inferred allocation or a second ledger.
// Each retained receipt and invoice line must be accounted for exactly once in aggregate.
export function exactMemberOrderAllocation(lines,receipts,allocations){
 if(!Array.isArray(lines)||!lines.length||!Array.isArray(receipts)||!receipts.length||!Array.isArray(allocations)||!allocations.length||allocations.length>maxAllocations||allocations.some(a=>!validAllocation(a)))fail('VALIDATION','Explicit receipt and line allocations required');
 const lineTotals=new Map(lines.map(x=>[x.line_id,cents(x.total_cents)])),receiptTotals=new Map(receipts.map(x=>[x.payment_id,cents(x.amount_cents)]));
 if(lineTotals.size!==lines.length||receiptTotals.size!==receipts.length||[...lineTotals,...receiptTotals].some(([id,n])=>!uuid.test(id??'')||n===0))fail('CONFLICT','Invalid canonical allocation sources');
 const seen=new Set(),lineUsed=new Map(),receiptUsed=new Map();
 for(const [payment,line,amount] of allocations){
  const k=payment+':'+line;
  if(!lineTotals.has(line)||!receiptTotals.has(payment)||seen.has(k))fail('CONFLICT','Unknown or repeated allocation');
  seen.add(k);
  const lv=(lineUsed.get(line)??0)+amount,rv=(receiptUsed.get(payment)??0)+amount;
  if(!Number.isSafeInteger(lv)||!Number.isSafeInteger(rv)||lv>lineTotals.get(line)||rv>receiptTotals.get(payment))fail('CONFLICT','Allocation exceeds retained line or receipt');
  lineUsed.set(line,lv);receiptUsed.set(payment,rv);
 }
 if([...lineTotals].some(([id,n])=>lineUsed.get(id)!==n)||[...receiptTotals].some(([id,n])=>receiptUsed.get(id)!==n))fail('CONFLICT','Every line and receipt must reconcile exactly');
 return allocations.map(([payment_id,line_id,amount_cents])=>({payment_id,line_id,amount_cents})).sort((a,b)=>a.payment_id.localeCompare(b.payment_id)||a.line_id.localeCompare(b.line_id));
}
export function exactMemberOrderLines(source,raw,invoiceTotal){
 const cart=projectCart(source);
 if(!cart.lines.length||!cart.lines.some(x=>x.kind!=='membership')||!Array.isArray(raw)||raw.length!==cart.lines.length)fail('CONFLICT','Exact registered purchase cart required; membership-only uses period review');
 const expected=new Map(cart.lines.map(x=>[x.sku,x])),seen=new Set(),ids=new Set();
 const lines=raw.map(row=>{
  const item=expected.get(row.service_code),price=cents(row.unit_price_cents),total=cents(row.total_cents);
  if(!item||!uuid.test(row.id??'')||ids.has(row.id)||seen.has(row.service_code)||row.quantity!==item.quantity||price!==item.cents||total!==item.total_cents||total===0)fail('CONFLICT','Exact reference line quantity and price required');
  seen.add(row.service_code);ids.add(row.id);
  return {line_id:row.id,sku:row.service_code,kind:item.kind,description:row.description,quantity:row.quantity,unit_price_cents:price,total_cents:total};
 });
 if(sum(lines.map(x=>x.total_cents))!==cents(invoiceTotal))fail('CONFLICT','Line totals differ from original settlement');
 return lines;
}
export function createHostedMemberOrderEvidence({pool,organizationId:org}={}){
 if(!uuid.test(org??''))throw TypeError('Explicit registered purchase review organization required');
 const run=createPostgresTransactionRunner({pool});
 return async({actor,id,payload,key})=>{
  if(actor?.active!==true||actor.role!=='owner'||actor.organization_id!==org||!uuid.test(actor.user_id??''))fail('FORBIDDEN','Verified owner required');
  if(!uuid.test(id??'')||!payload||Array.isArray(payload)||Object.keys(payload).length!==4||!uuid.test(payload.invoice_id??'')||!Number.isSafeInteger(payload.expected_cart_revision)||payload.expected_cart_revision<1||!isReviewNote(payload.review_note)||!Array.isArray(payload.allocations)||!payload.allocations.length||payload.allocations.length>maxAllocations||payload.allocations.some(a=>!validAllocation(a)))fail('VALIDATION','Exact reviewed member cart, invoice and allocations required');
  const invoice=payload.invoice_id;
  return run(async({query:q})=>{
   const owner=(await q('SELECT role,active FROM public.oa_team_members WHERE organization_id=$1 AND user_id=$2',[org,actor.user_id])).rows[0];
   if(owner?.role!=='owner'||owner.active!==true)fail('FORBIDDEN','Owner access changed');
   const claims=createPostgresIdempotencyAdapter({query:q}),claim=await claims.claimIdempotency({organization_id:org,key,operation:'review',kind:'invoice',payload:{action:'member_order_evidence',actor_id:actor.user_id,id,payload}});
   if(claim.replayed)return safe(claim.result);
   if(!claim.claimed)fail('CONFLICT','Review identity unavailable');
   // Same lock used for authoritative cart changes, member session revocation and related history writes.
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['oa-hosted-checkin:'+org+':'+id]);
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[manualInvoiceReviewLockKey(org,invoice)]);
   const d=(await q('SELECT member_id,contact_id,revision,items FROM oa_private.member_order_source WHERE organization_id=$1 AND member_id=$2',[org,id])).rows[0];
   const inv=(await q('SELECT id,contact_id,status,currency,total_cents,balance_cents FROM public.oa_invoices WHERE organization_id=$1 AND id=$2',[org,invoice])).rows[0];
   if(!d||!inv)fail('NOT_FOUND','Registered purchase source unavailable');
   if(d.revision!==payload.expected_cart_revision||inv.contact_id!==d.contact_id||inv.status!=='paid'||inv.currency!=='USD'||cents(inv.balance_cents)!==0||cents(inv.total_cents)===0)fail('CONFLICT','Current exact settled member cart and invoice required');
   if((await q("SELECT 1 FROM public.oa_idempotency_keys WHERE organization_id=$1 AND status='committed' AND ((result_json->>'evidence_kind' IN ('member_order_evidence','guest_order_evidence','membership_paid_period') AND result_json->>'invoice_id'=$2) OR (result_json->>'evidence_kind'='member_order_evidence' AND result_json->>'member_id'=$3 AND result_json->>'cart_revision'=$4)) LIMIT 1",[org,invoice,id,String(d.revision)])).rows.length)fail('CONFLICT','Invoice or cart revision already attributed');
   if((await q('SELECT 1 FROM oa_private.retail_pickups WHERE organization_id=$1 AND invoice_id=$2 LIMIT 1',[org,invoice])).rows.length)fail('CONFLICT','Existing retail fulfillment invoice requires review');
   const original=(await q("SELECT 1 FROM public.oa_idempotency_keys k WHERE k.organization_id=$1 AND k.status='committed' AND k.result_ref=$2 AND k.result_json->>'status'='draft' AND k.result_json->>'currency'='USD' AND k.result_json->>'total_cents'=$3 AND EXISTS(SELECT 1 FROM public.oa_audit_events a WHERE a.organization_id=k.organization_id AND a.entity_type='invoice' AND a.entity_id::text=k.result_ref AND a.action='create') LIMIT 1",[org,invoice,String(inv.total_cents)])).rows.length;
   if(!original)fail('CONFLICT','Original canonical invoice evidence required');
   const inspection=await inspectHostedManualInvoice({query:q,organization_id:org,invoice_id:invoice});
   if(!inspection.balanced||inspection.refunded_cents!==0||inspection.net_cents!==cents(inv.total_cents))fail('CONFLICT','Complete original settlement required');
   const rawReceipts=(await q("SELECT p.id,p.amount_cents,p.method,p.created_at,"+manualReceiptProofSql()+" AS proven FROM public.oa_payments p WHERE p.organization_id=$1 AND p.invoice_id=$2 ORDER BY p.id LIMIT 37",[org,invoice])).rows;
   if(!rawReceipts.length||rawReceipts.length>maxAllocations||rawReceipts.some(p=>p.proven!==true)||sum(rawReceipts.map(p=>p.amount_cents))!==cents(inv.total_cents))fail('CONFLICT','Complete original receipt evidence required');
   const raw=(await q('SELECT id,service_code,description,quantity,unit_price_cents,total_cents FROM public.oa_invoice_lines WHERE organization_id=$1 AND invoice_id=$2 ORDER BY line_number,id LIMIT 16',[org,invoice])).rows;
   const lines=exactMemberOrderLines(d,raw,inv.total_cents);
   const receipts=rawReceipts.map(p=>({payment_id:p.id,amount_cents:cents(p.amount_cents),method:p.method,recorded_at:new Date(p.created_at).toISOString()}));
   const allocations=exactMemberOrderAllocation(lines,receipts,payload.allocations);
   const identity=(await q("SELECT id,clock_timestamp() AS recorded_at FROM public.oa_idempotency_keys WHERE organization_id=$1 AND key=$2 AND status='pending'",[org,key])).rows[0];
   const audit=(await q("INSERT INTO public.oa_audit_events(organization_id,actor_id,entity_type,entity_id,action) VALUES($1,$2,'invoice',$3,'reviewed_member_order') RETURNING id",[org,actor.user_id,invoice])).rows[0];
   if(!uuid.test(identity?.id??'')||!uuid.test(audit?.id??''))fail('INTERNAL','Order evidence persistence failed');
   const result={id:identity.id,member_id:id,invoice_id:invoice,cart_revision:d.revision,status:'paid_at_review',currency:'USD',total_cents:cents(inv.total_cents),lines,receipts,allocations,recorded_at:new Date(identity.recorded_at).toISOString(),synthetic:true,payment_execution:'disabled',clinical_clearance:'not_granted',fulfillment:'disabled',membership_grants:'not_applied',actor_id:actor.user_id,audit_id:audit.id,evidence_kind:'member_order_evidence',review_note:payload.review_note};
   await claims.finishIdempotency({organization_id:org,key,result});
   return safe(result);
  });
 };
}
