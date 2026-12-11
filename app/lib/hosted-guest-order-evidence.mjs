// Retained synthetic guest order proof over existing immutable invoice lines and
// reviewed receipts. No order/payment creation, inventory, clinical or provider action.
import {BusinessError} from './business-api.mjs';
import {createPostgresTransactionRunner} from './postgres-transaction-runner.mjs';
import {createPostgresIdempotencyAdapter} from './postgres-idempotency.mjs';
import {inspectHostedManualInvoice,manualInvoiceNetSql,manualRefundTotalSql} from './hosted-manual-refund-evidence.mjs';
import {manualReceiptProofSql} from './hosted-manual-recognition.mjs';
import {isReviewNote,manualInvoiceReviewLockKey} from './business-register-policy.mjs';
import {referenceCartCatalog} from './reference-member-cart-catalog.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,message)=>{throw new BusinessError(code,message);};
const catalog=new Map(referenceCartCatalog.filter(x=>x.kind==='retail').map(x=>[x.sku,x]));
const cents=v=>{const n=Number(v);if(!Number.isSafeInteger(n)||n<0)fail('INTERNAL','Invalid canonical cents');return n;};
const sum=rows=>rows.reduce((a,b)=>cents(a+cents(b)),0);
const safe=v=>{const {review_note,actor_id,audit_id,evidence_kind,...result}=v;return result;};
export function createHostedGuestOrderEvidence({pool,organizationId:org}={}){
 if(!uuid.test(org??''))throw TypeError('Explicit guest purchase review organization required');
 const run=createPostgresTransactionRunner({pool});
 return async({actor,id,payload,key})=>{
  if(actor?.active!==true||actor.role!=='owner'||actor.organization_id!==org||!uuid.test(actor.user_id??''))fail('FORBIDDEN','Verified owner required');
  if(!uuid.test(id??'')||!payload||Array.isArray(payload)||Object.keys(payload).length!==2||!uuid.test(payload.invoice_id??'')||!isReviewNote(payload.review_note))fail('VALIDATION','Reviewed guest draft and invoice required');
  const invoice=payload.invoice_id;
  return run(async({query:q})=>{
   const owner=(await q('SELECT role,active FROM public.oa_team_members WHERE organization_id=$1 AND user_id=$2',[org,actor.user_id])).rows[0];
   if(owner?.role!=='owner'||owner.active!==true)fail('FORBIDDEN','Owner access changed');
   const claims=createPostgresIdempotencyAdapter({query:q});
   const claim=await claims.claimIdempotency({organization_id:org,key,operation:'review',kind:'invoice',payload:{action:'guest_order_evidence',actor_id:actor.user_id,id,payload}});
   if(claim.replayed)return safe(claim.result);
   if(!claim.claimed)fail('CONFLICT','Review identity unavailable');
   // One evidence record per canonical draft and invoice; serialize with refund review.
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['oa-guest-order:'+org]);
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[manualInvoiceReviewLockKey(org,invoice)]);
   const d=(await q('SELECT id,contact_id,items,subtotal_cents FROM oa_private.guest_order_source WHERE organization_id=$1 AND id=$2',[org,id])).rows[0];
   const inv=(await q('SELECT id,contact_id,status,currency,total_cents,balance_cents FROM public.oa_invoices WHERE organization_id=$1 AND id=$2',[org,invoice])).rows[0];
   if(!d||!inv)fail('NOT_FOUND','Guest purchase source unavailable');
   if(inv.contact_id!==d.contact_id||inv.status!=='paid'||inv.currency!=='USD'||cents(inv.balance_cents)!==0||cents(inv.total_cents)!==cents(d.subtotal_cents)||cents(inv.total_cents)===0)fail('CONFLICT','Exact settled guest invoice required');
   if((await q("SELECT 1 FROM public.oa_idempotency_keys WHERE organization_id=$1 AND status='committed' AND ((result_json->>'evidence_kind'='guest_order_evidence' AND result_json->>'draft_id'=$2) OR (result_json->>'evidence_kind' IN ('guest_order_evidence','member_order_evidence','membership_paid_period') AND result_json->>'invoice_id'=$3)) LIMIT 1",[org,id,invoice])).rows.length)fail('CONFLICT','Guest draft or invoice already attributed');
   const prior=(await q("SELECT 1 FROM public.oa_idempotency_keys k WHERE k.organization_id=$1 AND k.status='committed' AND k.result_ref=$2 AND k.result_json->>'status'='draft' AND k.result_json->>'currency'='USD' AND k.result_json->>'total_cents'=$3 AND EXISTS(SELECT 1 FROM public.oa_audit_events a WHERE a.organization_id=k.organization_id AND a.entity_type='invoice' AND a.entity_id::text=k.result_ref AND a.action='create') LIMIT 1",[org,invoice,String(inv.total_cents)])).rows.length;
   if(!prior)fail('CONFLICT','Original canonical invoice evidence required');
   const inspection=await inspectHostedManualInvoice({query:q,organization_id:org,invoice_id:invoice});
   if(!inspection.balanced||inspection.refunded_cents!==0||inspection.net_cents!==cents(inv.total_cents))fail('CONFLICT','Current complete original settlement required');
   const receipts=(await q("SELECT p.id,p.amount_cents,p.method,p.created_at,"+manualReceiptProofSql()+" AS proven FROM public.oa_payments p WHERE p.organization_id=$1 AND p.invoice_id=$2 ORDER BY p.id LIMIT 101",[org,invoice])).rows;
   if(!receipts.length||receipts.length>100||receipts.some(p=>p.proven!==true)||sum(receipts.map(p=>p.amount_cents))!==cents(inv.total_cents))fail('CONFLICT','Unproved or incomplete manual receipt evidence');
   const raw=(await q('SELECT id,service_code,description,quantity,unit_price_cents,total_cents FROM public.oa_invoice_lines WHERE organization_id=$1 AND invoice_id=$2 ORDER BY line_number,id LIMIT 51',[org,invoice])).rows;
   if(!Array.isArray(d.items)||d.items.length<1||d.items.length>13||raw.length!==d.items.length)fail('CONFLICT','Exact retail draft lines required');
   const selections=new Map(d.items);
   if(selections.size!==d.items.length)fail('CONFLICT','Invalid draft selections');
   const seen=new Set();
   const lines=raw.map(row=>{
    const item=catalog.get(row.service_code),price=cents(row.unit_price_cents),total=cents(row.total_cents);
    if(!item||seen.has(row.service_code)||!Number.isSafeInteger(row.quantity)||row.quantity<1||row.quantity>item.max||selections.get(row.service_code)!==row.quantity||item.cents!==price||total!==price*row.quantity)fail('CONFLICT','Exact reviewed retail line prices and quantities required');
    seen.add(row.service_code);
    return {line_id:row.id,sku:row.service_code,description:row.description,quantity:row.quantity,unit_price_cents:price,total_cents:total};
   });
   if(sum(lines.map(x=>x.total_cents))!==cents(inv.total_cents))fail('CONFLICT','Line total differs from settlement');
   const identity=(await q("SELECT id,clock_timestamp() AS recorded_at FROM public.oa_idempotency_keys WHERE organization_id=$1 AND key=$2 AND status='pending'",[org,key])).rows[0];
   const audit=(await q("INSERT INTO public.oa_audit_events(organization_id,actor_id,entity_type,entity_id,action) VALUES($1,$2,'invoice',$3,'reviewed_guest_order') RETURNING id",[org,actor.user_id,invoice])).rows[0];
   if(!uuid.test(identity?.id??'')||!uuid.test(audit?.id??''))fail('INTERNAL','Guest order evidence persistence failed');
   const result={id:identity.id,draft_id:id,invoice_id:invoice,status:'paid_at_review',currency:'USD',total_cents:cents(inv.total_cents),lines,receipts:receipts.map(p=>({payment_id:p.id,amount_cents:cents(p.amount_cents),method:p.method,recorded_at:new Date(p.created_at).toISOString()})),recorded_at:new Date(identity.recorded_at).toISOString(),synthetic:true,payment_execution:'disabled',actor_id:actor.user_id,audit_id:audit.id,evidence_kind:'guest_order_evidence',review_note:payload.review_note};
   await claims.finishIdempotency({organization_id:org,key,result});
   return safe(result);
  });
 };
}
// Fixed-clinic view definitions, emitted only by the already reviewed disposable grant plans.
// Never expose raw idempotency JSON, review notes, email addresses or private code digests.
const literalOrg=id=>{if(!uuid.test(id??''))throw TypeError('Scoped guest order view required');return "'"+id+"'::uuid";};
export function guestOrderProjectionSql(organizationId,{history=false,claimed=false}={}){
 const org=literalOrg(organizationId);
 if(claimed&&!history)throw TypeError('Paid history link requires member projection');
 return `SELECT d.organization_id,d.id AS draft_id,k.id AS evidence_id,i.id AS invoice_id,
  (k.result_json->>'total_cents')::bigint AS total_cents,k.result_json->'lines' AS lines,k.result_json->'receipts' AS receipts,
  k.result_json->>'recorded_at' AS recorded_at,i.status AS current_invoice_status,i.balance_cents AS current_balance_cents,
  (i.status='paid' AND i.balance_cents=0 AND i.total_cents=(k.result_json->>'total_cents')::bigint AND ${manualRefundTotalSql('i')}=0 AND ${manualInvoiceNetSql('i')}=i.total_cents AND NOT EXISTS(SELECT 1 FROM public.oa_payments p WHERE p.organization_id=i.organization_id AND p.invoice_id=i.id AND NOT ${manualReceiptProofSql()})) AS claimable
  ${history?',l.member_id':''}${claimed?',g.linked_at AS purchase_linked_at':''}
 FROM oa_private.guest_retail_drafts d
 JOIN public.oa_idempotency_keys k ON k.organization_id=d.organization_id AND k.status='committed' AND k.result_json->>'evidence_kind'='guest_order_evidence' AND k.result_json->>'draft_id'=d.id::text AND k.result_ref=k.id::text AND k.result_json->>'id'=k.id::text
 JOIN public.oa_invoices i ON i.organization_id=d.organization_id AND i.id::text=k.result_json->>'invoice_id' AND i.contact_id=d.contact_id
 JOIN public.oa_audit_events a ON a.organization_id=d.organization_id AND a.id::text=k.result_json->>'audit_id' AND a.entity_type='invoice' AND a.entity_id=i.id AND a.action='reviewed_guest_order' AND a.actor_id::text=k.result_json->>'actor_id'
 ${history?'JOIN oa_private.guest_retail_links l ON l.organization_id=d.organization_id AND l.draft_id=d.id':''}
 ${claimed?'JOIN oa_private.guest_retail_paid_links g ON g.organization_id=d.organization_id AND g.draft_id=d.id AND g.member_id=l.member_id AND g.evidence_id=k.id':''}
 WHERE d.organization_id=${org} AND k.result_json->>'status'='paid_at_review' AND k.result_json->>'currency'='USD' AND k.result_json->>'synthetic'='true'`;
}
