// Synthetic accounting evidence only; no merchant, refund, notification or payment execution.
import {BusinessError} from './business-api.mjs';
import {createPostgresTransactionRunner} from './postgres-transaction-runner.mjs';
import {createPostgresIdempotencyAdapter} from './postgres-idempotency.mjs';
import {createPostgresPaymentReconciliation} from './postgres-payment-reconciliation.mjs';
import {isReviewNote,manualInvoiceTransitionAllowed,manualReceiptMethods,manualInvoiceReviewLockKey} from './business-register-policy.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,msg)=>{throw new BusinessError(code,msg);};
const positive=n=>Number.isSafeInteger(n)&&n>0;
const exact=(p,keys)=>p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).length===keys.length&&keys.every(k=>Object.hasOwn(p,k));
const money=n=>{const value=Number(n);if(!Number.isSafeInteger(value)||value<0)fail('INTERNAL','Invalid stored money');return value;};
export function createHostedManualInvoiceReview({pool,organizationId}={}){
 if(!uuid.test(organizationId??''))throw TypeError('Canonical organization required');
 const org=organizationId,run=createPostgresTransactionRunner({pool});
 return async function execute({actor,action,id,payload,key}){
  if(actor?.active!==true||actor.organization_id!==org||actor.role!=='owner'||!uuid.test(actor.user_id??''))fail('FORBIDDEN','Verified owner required');
  if(!uuid.test(id??'')||!isReviewNote(payload?.review_note))fail('VALIDATION','Reviewed invoice required');
  if(action==='invoice_change'){
   if(!exact(payload,['expected_status','to','review_note'])||!manualInvoiceTransitionAllowed(payload.expected_status,payload.to))fail('VALIDATION','Invalid reviewed invoice transition');
  }else if(action==='invoice_receipt'){
   if(!exact(payload,['expected_balance_cents','amount_cents','method','review_note'])||!positive(payload.expected_balance_cents)||!positive(payload.amount_cents)||payload.amount_cents>10000000||!manualReceiptMethods.includes(payload.method))fail('VALIDATION','Reviewed already received synthetic receipt required');
  }else fail('VALIDATION','Unsupported invoice review action');
  return run(async({query:q})=>{
   const owner=(await q('SELECT active,role FROM public.oa_team_members WHERE organization_id=$1 AND user_id=$2',[org,actor.user_id])).rows[0];
   if(owner?.active!==true||owner.role!=='owner')fail('FORBIDDEN','Owner membership changed');
   const claims=createPostgresIdempotencyAdapter({query:q});
   const claim=await claims.claimIdempotency({organization_id:org,key,operation:'review',kind:'invoice',payload:{actor_id:actor.user_id,action,id,payload}});
   const safe=value=>{const {review_note,evidence_kind,actor_id,...record}=value;return record;};
   if(claim.replayed)return safe(claim.result);
   if(!claim.claimed)fail('CONFLICT','Review identity unavailable');
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[manualInvoiceReviewLockKey(org,id)]);
   const row=(await q('SELECT id,status,total_cents,balance_cents FROM public.oa_invoices WHERE organization_id=$1 AND id=$2 FOR UPDATE',[org,id])).rows[0];
   if(!row){
    if((await q('SELECT id FROM public.oa_invoices WHERE organization_id=$1 AND id=$2',[org,id])).rows.length)fail('CONFLICT','Invoice not eligible for manual review');
    fail('NOT_FOUND','Invoice unavailable');
   }
   // RLS requires original draft provenance; preserve any commerce-linked record.
   if((await q('SELECT invoice_id FROM oa_private.retail_pickups WHERE organization_id=$1 AND invoice_id=$2',[org,id])).rows.length)fail('CONFLICT','Retail invoice is controlled by original ledger');
   const recon=await createPostgresPaymentReconciliation({query:q}).inspectInvoice({organization_id:org,invoice_id:id});
   if(!recon.balanced)fail('CONFLICT','Invoice reconciliation required');
   const total=money(row.total_cents),balance=money(row.balance_cents);
   const unproven=(await q("SELECT count(*)::int AS n FROM public.oa_payments p WHERE p.organization_id=$1 AND p.invoice_id=$2 AND NOT EXISTS(SELECT 1 FROM public.oa_idempotency_keys k WHERE k.organization_id=p.organization_id AND k.status='committed' AND k.result_json->>'evidence_kind'='invoice_receipt' AND k.result_json->>'payment_id'=p.id::text AND k.result_json->>'id'=p.invoice_id::text AND k.result_json->>'amount_cents'=p.amount_cents::text AND k.result_json->>'method'=p.method)",[org,id])).rows[0].n;
   if(unproven!==0)fail('CONFLICT','Existing payment evidence requires separate reconciliation');
   let result,entityId,entityType,auditAction;
   if(action==='invoice_change'){
    if(row.status!==payload.expected_status||recon.payment_count!==0||balance!==total||payload.to==='issued'&&total===0)fail('CONFLICT','Invoice changed or has payment history');
    const updated=(await q('UPDATE public.oa_invoices SET status=$3 WHERE organization_id=$1 AND id=$2 AND status=$4 RETURNING id,status',[org,id,payload.to,payload.expected_status])).rows[0];
    if(!updated)fail('CONFLICT','Invoice changed');
    result={...updated,balance_cents:balance};entityId=id;entityType='invoice';auditAction='reviewed_transition';
   }else{
    if(!['issued','partially_paid'].includes(row.status)||balance!==payload.expected_balance_cents||payload.amount_cents>balance)fail('CONFLICT','Invoice balance changed or receipt exceeds balance');
    const payment=(await q("INSERT INTO public.oa_payments(organization_id,invoice_id,amount_cents,method,status) VALUES($1,$2,$3,$4,'succeeded') RETURNING id,created_at",[org,id,payload.amount_cents,payload.method])).rows[0];
    if(!uuid.test(payment?.id??''))fail('INTERNAL','Receipt persistence failed');
    const remaining=balance-payload.amount_cents,status=remaining===0?'paid':'partially_paid';
    const updated=(await q('UPDATE public.oa_invoices SET status=$3,balance_cents=$4 WHERE organization_id=$1 AND id=$2 AND balance_cents=$5 RETURNING id,status',[org,id,status,remaining,balance])).rows[0];
    if(!updated)fail('CONFLICT','Invoice balance changed');
    result={id,payment_id:payment.id,status,balance_cents:remaining,amount_cents:payload.amount_cents,method:payload.method,recorded_at:new Date(payment.created_at).toISOString()};entityId=payment.id;entityType='payment';auditAction='recorded_manual_receipt';
   }
   const event=(await q('INSERT INTO public.oa_audit_events(organization_id,actor_id,entity_type,entity_id,action) VALUES($1,$2,$3,$4,$5) RETURNING id',[org,actor.user_id,entityType,entityId,auditAction])).rows[0];
   if(!event?.id)fail('INTERNAL','Audit persistence failed');
   const retained={...result,evidence_kind:action,actor_id:actor.user_id,review_note:payload.review_note};
   await claims.finishIdempotency({organization_id:org,key,result:retained});
   return safe(retained);
  });
 };
}
