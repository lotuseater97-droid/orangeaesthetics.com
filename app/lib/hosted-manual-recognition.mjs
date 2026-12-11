// Documentary recognition of proven canonical synthetic manual receipts only.
// Recognition never changes gross receipts. A separately reviewed already-returned correction may reopen an invoice; no provider action.
import {BusinessError} from './business-api.mjs';
import {createPostgresTransactionRunner} from './postgres-transaction-runner.mjs';
import {createPostgresIdempotencyAdapter} from './postgres-idempotency.mjs';
import {inspectHostedManualInvoice,manualRefundTotalSql,manualInvoiceNetSql} from './hosted-manual-refund-evidence.mjs';
import {isReviewNote,manualReceiptAllocation,manualReceiptRefundAllocation,manualInvoiceReviewLockKey} from './business-register-policy.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,message)=>{throw new BusinessError(code,message);};
const exact=(p,keys)=>p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).length===keys.length&&keys.every(k=>Object.hasOwn(p,k));
// The aliases are static server literals; all record identifiers are parameters.
// Original receipt provenance requires both its immutable result and original audit event.
const proof=p=>"("+p+".status='succeeded' AND "+p+".method IN ('cash','check','other') AND EXISTS(SELECT 1 FROM public.oa_idempotency_keys k WHERE k.organization_id="+p+".organization_id AND k.status='committed' AND k.result_json->>'evidence_kind'='invoice_receipt' AND k.result_json->>'payment_id'="+p+".id::text AND k.result_json->>'id'="+p+".invoice_id::text AND k.result_json->>'amount_cents'="+p+".amount_cents::text AND k.result_json->>'method'="+p+".method) AND EXISTS(SELECT 1 FROM public.oa_audit_events a WHERE a.organization_id="+p+".organization_id AND a.entity_id="+p+".id AND a.entity_type='payment' AND a.action='recorded_manual_receipt'))";
export const manualReceiptProofSql=()=>proof('p');
// Registered evidence pickups retain the canonical manual ledger. Every other pickup
// remains excluded. This exception never authorizes a new receipt or transition.
export function manualPickupExclusionSql(invoiceAlias,allowMemberOrders=false){
 if(!['i','oa_invoices'].includes(invoiceAlias)||typeof allowMemberOrders!=='boolean')throw TypeError('Static canonical pickup scope required');
 const i=invoiceAlias;
 const registeredProof=`r.order_evidence_id IS NOT NULL AND EXISTS(
 SELECT 1 FROM public.oa_idempotency_keys k JOIN public.oa_audit_events a
 ON a.organization_id=k.organization_id AND a.id::text=k.result_json->>'audit_id' AND a.entity_type='invoice' AND a.entity_id=r.invoice_id AND a.action='reviewed_member_order' AND a.actor_id::text=k.result_json->>'actor_id'
 WHERE k.organization_id=r.organization_id AND k.id=r.order_evidence_id AND k.status='committed' AND k.result_ref=k.id::text
 AND k.result_json->>'id'=k.id::text AND k.result_json->>'evidence_kind'='member_order_evidence' AND k.result_json->>'invoice_id'=r.invoice_id::text AND k.result_json->>'member_id'=r.member_id::text
 AND r.contact_id=${i}.contact_id AND r.order_id IS NULL AND k.result_json->>'synthetic'='true' AND k.result_json->>'status'='paid_at_review' AND k.result_json->>'currency'='USD' AND k.result_json->>'total_cents'=${i}.total_cents::text
 AND jsonb_array_length(k.result_json->'receipts')=(SELECT count(*) FROM public.oa_payments z WHERE z.organization_id=r.organization_id AND z.invoice_id=r.invoice_id)
 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(k.result_json->'receipts') v WHERE NOT EXISTS(SELECT 1 FROM public.oa_payments z WHERE z.organization_id=r.organization_id AND z.invoice_id=r.invoice_id AND z.id::text=v->>'payment_id' AND z.amount_cents::text=v->>'amount_cents' AND z.method=v->>'method' AND date_trunc('milliseconds',z.created_at)=(v->>'recorded_at')::timestamptz AND ${proof('z')}))
 )`;
 return 'NOT EXISTS(SELECT 1 FROM oa_private.retail_pickups r WHERE r.organization_id='+i+'.organization_id AND r.invoice_id='+i+'.id'+(allowMemberOrders?' AND NOT COALESCE(('+registeredProof+'),false)':'')+')';
}
const eligible=allowMemberOrders=>"SELECT p.id,p.invoice_id,p.amount_cents,p.created_at,"+manualRefundTotalSql('i','p')+" AS refunded_cents,v.id AS review_id,v.result_json AS review FROM public.oa_payments p JOIN public.oa_invoices i ON i.organization_id=p.organization_id AND i.id=p.invoice_id LEFT JOIN LATERAL (SELECT k.id,k.result_json FROM public.oa_idempotency_keys k WHERE k.organization_id=p.organization_id AND k.status='committed' AND k.result_ref=p.id::text AND k.result_json->>'evidence_kind' IN ('manual_receipt_review','manual_receipt_refund') AND k.result_json->>'invoice_id'=p.invoice_id::text ORDER BY (k.result_json->>'revision')::int DESC,k.id DESC LIMIT 1) v ON true WHERE p.organization_id=$1 AND "+proof('p')+" AND p.created_at<=CURRENT_TIMESTAMP AND i.status IN ('issued','partially_paid','paid') AND i.status=CASE WHEN i.balance_cents=i.total_cents THEN 'issued' WHEN i.balance_cents=0 THEN 'paid' ELSE 'partially_paid' END AND i.total_cents-i.balance_cents="+manualInvoiceNetSql('i')+" AND NOT EXISTS(SELECT 1 FROM public.oa_payments z WHERE z.organization_id=i.organization_id AND z.invoice_id=i.id AND NOT "+proof('z')+") AND EXISTS(SELECT 1 FROM public.oa_idempotency_keys k WHERE k.organization_id=i.organization_id AND k.status='committed' AND k.result_ref=i.id::text AND k.result_json->>'status'='draft' AND k.result_json->>'currency'='USD') AND EXISTS(SELECT 1 FROM public.oa_audit_events a WHERE a.organization_id=i.organization_id AND a.entity_id=i.id AND a.entity_type='invoice' AND a.action='create') AND "+manualPickupExclusionSql('i',allowMemberOrders);
function project(row){
 const amount=Number(row.amount_cents),refunded=Number(row.refunded_cents);
 if(!uuid.test(row.id??'')||!uuid.test(row.invoice_id??'')||!Number.isSafeInteger(amount)||amount<1||!Number.isSafeInteger(refunded)||refunded<0||refunded>amount)fail('INTERNAL','Invalid receipt evidence');
 const base={id:row.id,invoice_id:row.invoice_id,amount_cents:amount,refunded_cents:refunded,review_id:null,revision:0,earned_cents:null,deferred_cents:null,unreviewed_cents:amount,reviewed_at:null};
 if(row.review===null){if(refunded!==0)fail('INTERNAL','Missing refund recognition revision');return base;}
 const v=row.review,allocation=manualReceiptAllocation({gross:amount,refunded,earned:v.earned_cents});
 if(!uuid.test(row.review_id??'')||v.review_id!==row.review_id||v.id!==row.id||v.invoice_id!==row.invoice_id||v.expected_amount_cents!==amount||v.refunded_cents!==refunded||!Number.isSafeInteger(v.revision)||v.revision<1||!allocation||v.deferred_cents!==allocation.deferred_cents||typeof v.recorded_at!=='string'||!Number.isFinite(Date.parse(v.recorded_at)))fail('INTERNAL','Invalid retained recognition revision');
 return {...base,...allocation,review_id:row.review_id,revision:v.revision,unreviewed_cents:0,reviewed_at:v.recorded_at};
}
export function createHostedManualRecognition({pool,organizationId,allowMemberOrders=false}={}){
 if(typeof allowMemberOrders!=='boolean')throw TypeError('Explicit registered evidence review required');
 if(!uuid.test(organizationId??''))throw TypeError('Canonical organization required');
 const org=organizationId,run=createPostgresTransactionRunner({pool});
 const guard=actor=>{if(actor?.active!==true||actor.organization_id!==org||actor.role!=='owner'||!uuid.test(actor.user_id??''))fail('FORBIDDEN','Verified owner required');};
 const safe=record=>{const {review_note,actor_id,evidence_kind,audit_id,...result}=record;return result;};
 async function read({actor,limit=50}){
  guard(actor);if(!Number.isSafeInteger(limit)||limit<1||limit>100)fail('VALIDATION','Invalid limit');
  const {rows}=await pool.query(eligible(allowMemberOrders)+' ORDER BY p.created_at DESC,p.id DESC LIMIT $2',[org,limit]);
  return rows.map(project);
 }
 async function review({actor,id,payload,key,action='manual_receipt_review'}){
  guard(actor);
  if(!uuid.test(id??'')||!isReviewNote(payload?.review_note))fail('VALIDATION','Reviewed recorded receipt required');
  const refund=action==='manual_receipt_refund';
  if(refund){
   if(!exact(payload,['expected_review_id','expected_amount_cents','expected_refunded_cents','amount_cents','earned_refund_cents','receivable_reopened','review_note'])||!uuid.test(payload.expected_review_id??'')||![payload.expected_amount_cents,payload.expected_refunded_cents,payload.amount_cents,payload.earned_refund_cents].every(n=>Number.isSafeInteger(n)&&n>=0)||payload.expected_amount_cents<1||payload.expected_refunded_cents>payload.expected_amount_cents||payload.amount_cents<1||payload.earned_refund_cents>payload.amount_cents||payload.receivable_reopened!==true)fail('VALIDATION','Reviewed already-returned receipt and reopened receivable required');
  }else if(action!=='manual_receipt_review'||!exact(payload,['expected_review_id','expected_amount_cents','earned_cents','review_note'])||!(payload.expected_review_id===null||uuid.test(payload.expected_review_id??''))||!manualReceiptAllocation({gross:payload.expected_amount_cents,refunded:0,earned:payload.earned_cents}))fail('VALIDATION','Reviewed recorded receipt recognition required');
  return run(async({query:q})=>{
   const owner=(await q('SELECT active,role FROM public.oa_team_members WHERE organization_id=$1 AND user_id=$2',[org,actor.user_id])).rows[0];
   if(owner?.active!==true||owner.role!=='owner')fail('FORBIDDEN','Owner membership changed');
   const claims=createPostgresIdempotencyAdapter({query:q});
   const claim=await claims.claimIdempotency({organization_id:org,key,operation:'review',kind:'invoice',payload:{actor_id:actor.user_id,action,id,payload}});
   if(claim.replayed)return safe(claim.result);
   if(!claim.claimed)fail('CONFLICT','Review identity unavailable');
   const reference=(await q('SELECT invoice_id FROM public.oa_payments WHERE organization_id=$1 AND id=$2',[org,id])).rows[0];
   if(!reference)fail('NOT_FOUND','Receipt unavailable');
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[manualInvoiceReviewLockKey(org,reference.invoice_id)]);
   const receipt=(await q(eligible(allowMemberOrders)+' AND p.id=$2',[org,id])).rows[0];
   if(!receipt)fail('CONFLICT','Receipt lacks reconciled original manual evidence');
   const current=project(receipt);
   const reconciliation=await inspectHostedManualInvoice({query:q,organization_id:org,invoice_id:current.invoice_id});
   if(!reconciliation.balanced||current.amount_cents!==payload.expected_amount_cents||current.review_id!==payload.expected_review_id)fail('CONFLICT','Receipt recognition or balance changed');
   let allocation,correction={};
   if(refund){
    if(!current.review_id||current.refunded_cents!==payload.expected_refunded_cents||!['partially_paid','paid'].includes(reconciliation.row.status))fail('CONFLICT','Prior refund evidence changed');
    allocation=manualReceiptRefundAllocation({gross:current.amount_cents,refunded:current.refunded_cents,earned:current.earned_cents,amount:payload.amount_cents,earnedRefund:payload.earned_refund_cents});
    if(!allocation)fail('CONFLICT','Refund exceeds reviewed earned or deferred balance');
    const oldBalance=Number(reconciliation.row.balance_cents),total=Number(reconciliation.row.total_cents),remaining=oldBalance+payload.amount_cents,net=reconciliation.net_cents-payload.amount_cents;
    if(!Number.isSafeInteger(remaining)||net<0||remaining>total||total-net!==remaining)fail('CONFLICT','Reopened receivable exceeds original invoice');
    correction={prior_balance_cents:oldBalance,prior_invoice_status:reconciliation.row.status,invoice_status:net===0?'issued':'partially_paid',balance_cents:remaining};
   }else{
    if(current.earned_cents===payload.earned_cents)fail('CONFLICT','Receipt already reviewed');
    allocation=manualReceiptAllocation({gross:current.amount_cents,refunded:current.refunded_cents,earned:payload.earned_cents});
    if(!allocation)fail('CONFLICT','Recognition exceeds net receipt');
   }
   const claimRow=(await q('SELECT id,clock_timestamp() AS recorded_at FROM public.oa_idempotency_keys WHERE organization_id=$1 AND key=$2 AND status=$3',[org,key,'pending'])).rows[0];
   if(!uuid.test(claimRow?.id??''))fail('INTERNAL','Review identity persistence failed');
   const retained={id,invoice_id:current.invoice_id,review_id:claimRow.id,revision:current.revision+1,supersedes_id:current.review_id,expected_amount_cents:current.amount_cents,refunded_cents:current.refunded_cents,...allocation,...correction,recorded_at:new Date(claimRow.recorded_at).toISOString(),actor_id:actor.user_id,evidence_kind:action,review_note:payload.review_note};
   if(!Number.isSafeInteger(retained.revision)||retained.revision>2147483647)fail('CONFLICT','Review revision limit reached');
   const audit=(await q("INSERT INTO public.oa_audit_events(organization_id,actor_id,entity_type,entity_id,action) VALUES($1,$2,'payment',$3,$4) RETURNING id",[org,actor.user_id,id,refund?'reviewed_manual_refund':'reviewed_manual_recognition'])).rows[0];
   if(!uuid.test(audit?.id??''))fail('INTERNAL','Receipt review audit persistence failed');
   if(refund)retained.audit_id=audit.id;
   await claims.finishIdempotency({organization_id:org,key,result:retained});
   // The committed evidence is still in this transaction. A failed canonical correction
   // rolls back evidence, audit and receivable together; gross receipt rows never change.
   if(refund){
    const updated=await q('UPDATE public.oa_invoices SET status=$3,balance_cents=$4 WHERE organization_id=$1 AND id=$2 AND status=$5 AND balance_cents=$6 RETURNING id',[org,current.invoice_id,correction.invoice_status,correction.balance_cents,correction.prior_invoice_status,correction.prior_balance_cents]);
    if(updated.rows.length!==1)fail('CONFLICT','Invoice changed or is ineligible for correction');
    if(!(await inspectHostedManualInvoice({query:q,organization_id:org,invoice_id:current.invoice_id})).balanced)fail('INTERNAL','Corrected receivable does not reconcile');
   }
   return safe(retained);
  });
 }
 return Object.freeze({read,review});
}

// Report-only evidence projection; reuse the exact canonical receipt eligibility and validation.
export async function hostedManualReceiptHistory(query,organizationId,{allowMemberOrders=false}={}){
 const {rows}=await query(eligible(allowMemberOrders)+' ORDER BY p.id LIMIT 10001',[organizationId]);
 if(rows.length>10000)fail('INTERNAL','Report evidence exceeds review capacity');
 const ids=rows.map(r=>r.id);
 const history=ids.length?(await query(`SELECT k.id,k.result_ref,k.result_json,
 EXISTS(SELECT 1 FROM public.oa_audit_events a WHERE a.organization_id=k.organization_id
 AND a.entity_type='payment' AND a.entity_id::text=k.result_ref AND a.actor_id::text=k.result_json->>'actor_id'
 AND a.action=CASE WHEN k.result_json->>'evidence_kind'='manual_receipt_refund' THEN 'reviewed_manual_refund' ELSE 'reviewed_manual_recognition' END
 AND (k.result_json->>'evidence_kind'<>'manual_receipt_refund' OR a.id::text=k.result_json->>'audit_id')) AS audited
 FROM public.oa_idempotency_keys k WHERE k.organization_id=$1 AND k.status='committed'
 AND k.result_ref=ANY($2::text[]) AND k.result_json->>'evidence_kind' IN ('manual_receipt_review','manual_receipt_refund')
 ORDER BY k.result_ref,(k.result_json->>'revision')::int,k.id LIMIT 100001`,[organizationId,ids])).rows:[];
 if(history.length>100000)fail('INTERNAL','Report history exceeds review capacity');
 const byId=new Map();for(const h of history){const list=byId.get(h.result_ref)??[];list.push(h);byId.set(h.result_ref,list);}
 return rows.map(row=>{
  const current=project(row),created=new Date(row.created_at).getTime();
  if(!Number.isFinite(created))fail('INTERNAL','Invalid receipt date');
  let prior=project({...row,refunded_cents:0,review_id:null,review:null}),last=created;
  const revisions=(byId.get(row.id)??[]).map(h=>{
   const v=h.result_json,at=Date.parse(v.recorded_at),refund=v.evidence_kind==='manual_receipt_refund';
   const allocation=refund?manualReceiptRefundAllocation({gross:current.amount_cents,refunded:prior.refunded_cents,earned:prior.earned_cents,amount:v.refund_amount_cents,earnedRefund:v.earned_refund_cents}):manualReceiptAllocation({gross:current.amount_cents,refunded:prior.refunded_cents,earned:v.earned_cents});
   if(!h.audited||!Number.isFinite(at)||at<last||v.revision!==prior.revision+1||v.supersedes_id!==prior.review_id||!allocation||allocation.earned_cents!==v.earned_cents||allocation.deferred_cents!==v.deferred_cents||v.refunded_cents!==(refund?allocation.refunded_cents:prior.refunded_cents)||refund&&(!prior.review_id||v.deferred_refund_cents!==allocation.deferred_refund_cents))fail('INTERNAL','Receipt history does not reconcile');
   prior=project({...row,refunded_cents:v.refunded_cents,review_id:h.id,review:v});last=at;
   return {...prior,at};
  });
  if(prior.review_id!==current.review_id||prior.refunded_cents!==current.refunded_cents||prior.earned_cents!==current.earned_cents)fail('INTERNAL','Receipt history incomplete');
  return {id:current.id,amount_cents:current.amount_cents,created,revisions};
 });
}
