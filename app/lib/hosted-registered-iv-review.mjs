// Internal disposable-only transactional adapter; intentionally not wired to HTTP or any live runtime.
import {isDisposableRegisteredIvPostgres} from '../db/local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from './postgres-transaction-runner.mjs';
import {createRegisteredIvReviewPolicy} from './registered-iv-review-policy.mjs';
import {BusinessError} from './business-api.mjs';
import {may} from './portal-permissions.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const fail=(code,message)=>{throw new BusinessError(code,message);};
const conflict=()=>fail('CONFLICT','Current exact registered IV rehearsal evidence required');
const forbidden=()=>fail('FORBIDDEN','Verified current clinician required');
const identityFields=['member_id','order_id','line_id','appointment_id'];
const bindingFields=['organization_id','member_id','contact_id','order_id','invoice_id','line_id','appointment_id','clinician_id','policy_version','review_id','evidence_digest','status','mode','clinical_clearance','redemption','payment_execution'];
const equalBinding=(a,b)=>a&&b&&bindingFields.every(k=>a[k]===b[k]);
export function createHostedRegisteredIvReview({db,organizationId,allowSyntheticIvReview=false,ivServiceCode,now=Date.now}={}){
 if(!isDisposableRegisteredIvPostgres(db)||allowSyntheticIvReview!==true||!db.ivReviewPool||!/^oa_fixture_ivreview_[a-f0-9]{24}$/.test(db.ivReviewRole)||!/^oa_fixture_db_[a-f0-9]{24}$/.test(db.database)||db.ivReviewRole.slice(-24)!==db.database.slice(-24))throw TypeError('Explicit disposable restricted IV rehearsal required');
 const org=organizationId,policy=createRegisteredIvReviewPolicy({organizationId:org,allowSyntheticIvReview,ivServiceCode,now}),run=createPostgresTransactionRunner({pool:db.ivReviewPool});
 function verify(actor,request,id){
  if(actor?.organization_id!==org||actor.active!==true||actor.mfaVerified!==true||!may(actor.role,'clinical.clearance_record')||!uuid(actor.user_id))forbidden();
  if(!request||!identityFields.every(k=>uuid(request[k]))||!uuid(id))fail('VALIDATION','Exact IV rehearsal request identity required');
 }
 async function source(q,actor,request){
  const proof=(await q("SELECT current_database() AS db,current_user AS usr,rolsuper,rolbypassrls,rolcreaterole,rolcreatedb,rolinherit,rolreplication FROM pg_roles WHERE rolname=current_user")).rows[0];
  if(!proof||proof.db!==db.database||proof.usr!==db.ivReviewRole||['rolsuper','rolbypassrls','rolcreaterole','rolcreatedb','rolinherit','rolreplication'].some(k=>proof[k]!==false))fail('FORBIDDEN','Restricted disposable IV login required');
  const locked=(await q('SELECT oa_private.lock_registered_iv_sources($1,$2,$3,$4) AS status',[request.member_id,request.order_id,request.appointment_id,actor.user_id])).rows[0]?.status;
  if(locked==='forbidden')forbidden();
  if(locked!=='ok')conflict();
  const orders=(await q('SELECT * FROM oa_private.registered_iv_order_source WHERE organization_id=$1 AND member_id=$2 AND evidence_id=$3',[org,request.member_id,request.order_id])).rows;
  const appointments=(await q('SELECT * FROM oa_private.registered_iv_appointment_source WHERE organization_id=$1 AND member_id=$2 AND appointment_id=$3',[org,request.member_id,request.appointment_id])).rows;
  if(orders.length!==1||appointments.length!==1)conflict();
  const order=orders[0],member={organization_id:order.organization_id,member_id:order.member_id,contact_id:order.contact_id,active:order.member_active,status:order.member_status};
  return {actor,member,order,appointment:appointments[0],request};
 }
 async function atomic(work){
  try{return await run(work);}catch(e){if(e?.code==='23505')conflict();throw e;}
 }
 async function record(actor,request,reviewId){
  verify(actor,request,reviewId);
  return atomic(async({query:q})=>{
   const input=await source(q,actor,request),candidate=policy.recordReview({...input,reviewId});
   const prior=(await q('SELECT review_json FROM oa_private.registered_iv_reviews WHERE organization_id=$1 AND review_id=$2',[org,reviewId])).rows[0]?.review_json;
   if(prior){if(!equalBinding(prior,candidate))conflict();return prior;}
   const result=(await q('INSERT INTO oa_private.registered_iv_reviews(organization_id,review_id,member_id,order_id,line_id,appointment_id,clinician_id,evidence_digest,review_json) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING review_json',[org,reviewId,candidate.member_id,candidate.order_id,candidate.line_id,candidate.appointment_id,candidate.clinician_id,candidate.evidence_digest,candidate])).rows[0]?.review_json;
   if(!result)fail('INTERNAL','Review persistence failed');
   return result;
  });
 }
 async function complete(actor,request){
  verify(actor,request,request?.review_id);
  return atomic(async({query:q})=>{
   const input=await source(q,actor,request);
   const prior=(await q('SELECT review_json FROM oa_private.registered_iv_reviews WHERE organization_id=$1 AND review_id=$2',[org,request.review_id])).rows[0]?.review_json;
   const candidate=policy.complete({...input,review:prior});
   const completed=(await q('SELECT completion_json FROM oa_private.registered_iv_completions WHERE organization_id=$1 AND review_id=$2',[org,request.review_id])).rows[0]?.completion_json;
   if(completed){if(!equalBinding(completed,candidate)||completed.reviewed_at!==candidate.reviewed_at)conflict();return completed;}
   const result=(await q('INSERT INTO oa_private.registered_iv_completions(organization_id,review_id,evidence_digest,completion_json) VALUES($1,$2,$3,$4) RETURNING completion_json',[org,request.review_id,candidate.evidence_digest,candidate])).rows[0]?.completion_json;
   if(!result)fail('INTERNAL','Completion persistence failed');
   return result;
  });
 }
 return Object.freeze({record,complete});
}
