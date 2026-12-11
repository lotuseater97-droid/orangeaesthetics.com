// Internal pure policy for disposable registered IV review; not a transport or clinical authorization.
// All source rows, actor, time, config and retained review must come from trusted server/database
// evidence. Never construct these from request fields. The future transactional adapter must
// enforce disposable database identity, restricted grants, source locks, uniqueness and persistence.
import {createHash} from 'node:crypto';
import {BusinessError} from './business-api.mjs';
import {businessLocalTime} from './business-local-time.mjs';
import {may} from './portal-permissions.mjs';
import {projectMemberOrderHistory} from './hosted-member-order-evidence.mjs';
import {evaluateSyntheticSingleBase,syntheticSingleBasePolicyVersion} from './synthetic-paid-iv-policy.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const fail=(code,message)=>{throw new BusinessError(code,message);};
const conflict=()=>fail('CONFLICT','Current exact registered IV test evidence required');
const fields=['member_id','order_id','line_id','appointment_id'];
const checkFields=['contraindicationsCleared','medicationsReviewed','labsReviewed','clinicianOrderVerified'];
const reviewFields=[...fields,'identity_reviewed','clinical_reviewed','single_base_reviewed','clinical_checks'];
const completionFields=[...fields,'review_id','reviewed_completion'];
const exactKeys=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const clinicalChecks=v=>exactKeys(v,checkFields)&&checkFields.every(k=>v[k]===true);
const iso=v=>{
 if(v instanceof Date&&Number.isFinite(+v))return v.toISOString();
 if(typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v)return v;
 conflict();
};
const day=v=>businessLocalTime(v).slice(0,10);
const byId=(a,b)=>a[0].localeCompare(b[0]);
const digest=value=>createHash('sha256').update(JSON.stringify(value),'utf8').digest('hex');
const denied={mode:'synthetic_test',clinical_clearance:'not_granted',redemption:'disabled',payment_execution:'disabled'};
function requestIdentity(request,keys){
 if(!exactKeys(request,keys)||!fields.every(k=>uuid(request[k])))fail('VALIDATION','Exact synthetic IV review identity required');
}
export function createRegisteredIvReviewPolicy({organizationId,allowSyntheticIvReview=false,ivServiceCode,now=()=>Date.now()}={}){
 if(allowSyntheticIvReview!==true||!uuid(organizationId)||typeof ivServiceCode!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(ivServiceCode)||typeof now!=='function')throw TypeError('Explicit disposable registered IV review configuration required');
 const org=organizationId;
 function evidence({actor,member,order,appointment,request},at){
  if(actor?.organization_id!==org||actor.active!==true||actor.mfaVerified!==true||!uuid(actor.user_id)||!may(actor.role,'clinical.clearance_record'))fail('FORBIDDEN','Verified clinician required for separate synthetic review');
  if(!Number.isSafeInteger(at)||!Number.isFinite(+new Date(at)))conflict();
  if(member?.organization_id!==org||member.member_id!==request.member_id||!uuid(member.contact_id)||member.active!==true||member.status!=='active')conflict();
  if(order?.organization_id!==org||order.member_id!==member.member_id||order.contact_id!==member.contact_id||order.evidence_id!==request.order_id||!uuid(order.financial_actor_id)||order.financial_actor_id===actor.user_id)conflict();
  const projected=projectMemberOrderHistory(order);
  if(projected.current_settlement_verified!==true||projected.current_refunded_cents!==0||projected.clinical_clearance!=='not_granted')conflict();
  const orderAt=iso(projected.recorded_at);
  if(Date.parse(orderAt)>at)conflict();
  const iv=projected.lines.filter(l=>l.kind==='iv');
  if(iv.length!==1||iv[0].line_id!==request.line_id||iv[0].sku!=='iv_basic_hydration'||iv[0].quantity!==1)conflict();
  if(appointment?.organization_id!==org||appointment.appointment_id!==request.appointment_id||appointment.member_id!==member.member_id||appointment.contact_id!==member.contact_id||appointment.is_guest!==false||appointment.service_code!==ivServiceCode||appointment.status!=='confirmed'||appointment.reservation_status!=='confirmed'||appointment.assigned_to!==actor.user_id||appointment.provider_id!==actor.user_id||appointment.arrival_member_id!==member.member_id||appointment.scan_member_id!==member.member_id||!uuid(appointment.reservation_id)||!uuid(appointment.scan_id)||!uuid(appointment.arrival_recorded_by))conflict();
  const requestedAt=iso(appointment.requested_at),startsAt=iso(appointment.starts_at),endsAt=iso(appointment.ends_at),arrivedAt=iso(appointment.arrival_recorded_at),scannedAt=iso(appointment.scanned_at);
  if(requestedAt!==startsAt||endsAt<=startsAt||scannedAt>arrivedAt||Date.parse(arrivedAt)>at||[startsAt,arrivedAt,scannedAt].some(v=>day(v)!==day(at)))conflict();
  // Bind the exact retained order and appointment evidence, not merely a paid flag.
  // Explicit field arrays avoid unstable JSON object-key order; sorting is by retained identity.
  const lines=projected.lines.map(l=>{
   if(!uuid(l.line_id)||typeof l.sku!=='string'||!['retail','membership','iv'].includes(l.kind)||typeof l.description!=='string'||!Number.isSafeInteger(l.quantity)||l.quantity<1||!Number.isSafeInteger(l.unit_price_cents)||l.unit_price_cents<1||!Number.isSafeInteger(l.total_cents)||l.total_cents!==l.quantity*l.unit_price_cents)conflict();
   return [l.line_id,l.sku,l.kind,l.description,l.quantity,l.unit_price_cents,l.total_cents];
  }).sort(byId);
  const receipts=projected.receipts.map(p=>{
   if(!uuid(p.payment_id)||!Number.isSafeInteger(p.amount_cents)||p.amount_cents<1||typeof p.method!=='string'||!p.method)conflict();
   const recorded=iso(p.recorded_at);if(recorded>orderAt)conflict();
   return [p.payment_id,p.amount_cents,p.method,recorded];
  }).sort(byId);
  const binding={organization_id:org,member_id:member.member_id,contact_id:member.contact_id,order_id:projected.evidence_id,invoice_id:projected.invoice_id,line_id:request.line_id,appointment_id:appointment.appointment_id,clinician_id:actor.user_id,policy_version:syntheticSingleBasePolicyVersion};
  const evidence_digest=digest([1,Object.values(binding),order.financial_actor_id,projected.cart_revision,projected.total_cents,orderAt,lines,receipts,projected.allocations.map(x=>[x.payment_id,x.line_id,x.amount_cents]),appointment.reservation_id,appointment.service_code,startsAt,endsAt,appointment.scan_id,scannedAt,arrivedAt,appointment.arrival_recorded_by]);
  return {binding,evidence_digest,arrivedAt,orderAt};
 }
 function safety(checks,at){
  if(!clinicalChecks(checks)||!evaluateSyntheticSingleBase({clinicalClearance:true,clinicalChecks:checks,now:new Date(at).toISOString()}).allowed)conflict();
 }
 function recordReview(input){
  const {request,reviewId}=input??{};
  requestIdentity(request,reviewFields);
  if(!uuid(reviewId)||request.identity_reviewed!==true||request.clinical_reviewed!==true||request.single_base_reviewed!==true||!clinicalChecks(request.clinical_checks))fail('VALIDATION','Separate explicit synthetic clinician review required');
  const at=now(),{binding,evidence_digest}=evidence(input,at);
  safety(request.clinical_checks,at);
  const checks=Object.freeze(Object.fromEntries(checkFields.map(k=>[k,true])));
  return Object.freeze({...binding,review_id:reviewId,evidence_digest,reviewed_at:new Date(at).toISOString(),clinical_checks:checks,status:'clinician_review_recorded',...denied});
 }
 function complete(input){
  const {request,review}=input??{};
  requestIdentity(request,completionFields);
  if(!uuid(request.review_id)||request.reviewed_completion!==true)fail('VALIDATION','Explicit simulated completion required');
  const at=now(),{binding,evidence_digest,arrivedAt,orderAt}=evidence(input,at);
  if(!review||review.status!=='clinician_review_recorded'||review.mode!=='synthetic_test'||review.clinical_clearance!=='not_granted'||review.redemption!=='disabled'||review.payment_execution!=='disabled'||review.review_id!==request.review_id||review.evidence_digest!==evidence_digest||Object.keys(binding).some(k=>review[k]!==binding[k]))conflict();
  const reviewedAt=iso(review.reviewed_at);
  if(reviewedAt<arrivedAt||reviewedAt<orderAt||Date.parse(reviewedAt)>at||day(reviewedAt)!==day(at))conflict();
  safety(review.clinical_checks,at);
  // Separate completion evidence; no mutation or consumption of the retained review.
  return Object.freeze({...binding,review_id:review.review_id,evidence_digest,reviewed_at:reviewedAt,completed_at:new Date(at).toISOString(),status:'completed_test',...denied});
 }
 return Object.freeze({recordReview,complete});
}
