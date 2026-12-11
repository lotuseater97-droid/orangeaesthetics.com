import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegisteredIvReviewPolicy} from '../lib/registered-iv-review-policy.mjs';
import {evaluateSyntheticSingleBase,syntheticSingleBasePolicyVersion} from '../lib/synthetic-paid-iv-policy.mjs';
const u=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const stamp='2026-12-11T18:00:00.000Z',org=u(1),clinician=u(2),member=u(3),contact=u(4),order=u(5),line=u(6),appt=u(7),reviewId=u(8);
const checks=()=>({contraindicationsCleared:true,medicationsReviewed:true,labsReviewed:true,clinicianOrderVerified:true});
const date=h=>'2026-12-11T'+h+':00.000Z';
function fixture(){
 let time=Date.parse(stamp);
 const config={organizationId:org,allowSyntheticIvReview:true,ivServiceCode:'fixture_iv_visit',now:()=>time};
 const policy=createRegisteredIvReviewPolicy(config);
 const lines=[{line_id:line,sku:'iv_basic_hydration',kind:'iv',description:'Invented IV',quantity:1,unit_price_cents:5000,total_cents:5000},{line_id:u(11),sku:'fixture_retail',kind:'retail',description:'Invented retail',quantity:2,unit_price_cents:1000,total_cents:2000},{line_id:u(12),sku:'membership_wellness',kind:'membership',description:'Invented period',quantity:1,unit_price_cents:9900,total_cents:9900}];
 const input={reviewId,actor:{organization_id:org,user_id:clinician,role:'clinician',active:true,mfaVerified:true},member:{organization_id:org,member_id:member,contact_id:contact,active:true,status:'active'},
 order:{organization_id:org,member_id:member,contact_id:contact,financial_actor_id:u(20),evidence_id:order,invoice_id:u(9),cart_revision:1,total_cents:16900,lines,receipts:[{payment_id:u(10),amount_cents:7000,method:'cash',recorded_at:date('16:00')},{payment_id:u(13),amount_cents:9900,method:'cash',recorded_at:date('16:05')}],allocations:[{payment_id:u(10),line_id:line,amount_cents:5000},{payment_id:u(10),line_id:u(11),amount_cents:2000},{payment_id:u(13),line_id:u(12),amount_cents:9900}],recorded_at:date('16:10'),current_invoice_status:'paid',current_balance_cents:0,current_refunded_cents:0,current_net_cents:16900,current_reconciled:true,original_receipts_match:true},
 appointment:{organization_id:org,appointment_id:appt,member_id:member,contact_id:contact,is_guest:false,service_code:'fixture_iv_visit',status:'confirmed',reservation_status:'confirmed',assigned_to:clinician,provider_id:clinician,reservation_id:u(14),scan_id:u(15),arrival_member_id:member,scan_member_id:member,arrival_recorded_by:u(16),requested_at:date('17:30'),starts_at:date('17:30'),ends_at:date('18:30'),scanned_at:date('17:20'),arrival_recorded_at:date('17:25')},
 request:{member_id:member,order_id:order,line_id:line,appointment_id:appt,identity_reviewed:true,clinical_reviewed:true,single_base_reviewed:true,clinical_checks:checks()}};
 const completion=review=>({...input,review,request:{member_id:member,order_id:order,line_id:line,appointment_id:appt,review_id:reviewId,reviewed_completion:true}});
 return {input,policy,config,completion,setTime:v=>{time=Date.parse(v);}};
}
test('shared original synthetic same-bag evidence preserves fixture version and denies missing review or expired policy',()=>{
 assert.equal(syntheticSingleBasePolicyVersion,'synthetic_single_basic_v1');
 assert.equal(evaluateSyntheticSingleBase({clinicalClearance:true,clinicalChecks:checks(),now:stamp}).allowed,true);
 assert.equal(evaluateSyntheticSingleBase({clinicalClearance:false,clinicalChecks:checks(),now:stamp}).allowed,false);
 assert.equal(evaluateSyntheticSingleBase({clinicalClearance:true,clinicalChecks:{},now:stamp}).allowed,false);
 assert.equal(evaluateSyntheticSingleBase({clinicalClearance:true,clinicalChecks:checks(),now:'2100-01-01T00:00:00.000Z'}).allowed,false);
});
test('registered review is default off; trusted config must explicitly enable synthetic policy',()=>{
 const {config}=fixture();for(const change of [{allowSyntheticIvReview:false},{allowSyntheticIvReview:'true'},{organizationId:'foreign'},{ivServiceCode:undefined}])assert.throws(()=>createRegisteredIvReviewPolicy({...config,...change}),TypeError);
});
test('exact mixed registered order and separate clinician review permit only simulated completion',()=>{
 const f=fixture(),review=f.policy.recordReview(f.input);
 assert.equal(review.status,'clinician_review_recorded');assert.equal(review.clinician_id,clinician);assert.equal(review.line_id,line);assert.match(review.evidence_digest,/^[a-f0-9]{64}$/);
 assert.equal(review.clinical_clearance,'not_granted');assert.equal(review.redemption,'disabled');
 assert.equal(Object.isFrozen(review),true);assert.equal(Object.isFrozen(review.clinical_checks),true);
 f.setTime(date('18:05'));const result=f.policy.complete(f.completion(review));
 assert.equal(result.status,'completed_test');assert.equal(result.completed_at,date('18:05'));assert.equal(result.evidence_digest,review.evidence_digest);assert.equal(result.clinical_clearance,'not_granted');assert.equal(result.payment_execution,'disabled');assert.equal(result.redemption,'disabled');
 assert.equal(review.status,'clinician_review_recorded');assert.equal(Object.hasOwn(review,'completed_at'),false);
});
test('role, workforce and separate financial reviewer boundaries fail closed',()=>{
 for(const actor of [{role:'owner'},{role:'manager'},{role:'ma'},{role:'member'},{organization_id:u(99)},{active:false},{mfaVerified:false},{user_id:'invalid'}]){
  const f=fixture();Object.assign(f.input.actor,actor);assert.throws(()=>f.policy.recordReview(f.input),{code:'FORBIDDEN'});
 }
 const f=fixture();f.input.order.financial_actor_id=clinician;assert.throws(()=>f.policy.recordReview(f.input),{code:'CONFLICT'});
});
test('independent review cannot be replaced by financial evidence, extra request fields or incomplete checks',()=>{
 for(const change of [{identity_reviewed:false},{clinical_reviewed:false},{single_base_reviewed:false},{clinical_checks:{...checks(),labsReviewed:false}},{clinical_checks:{...checks(),unexpected:true}},{clinical_checks:undefined},{clinical_clearance:true},{line_id:'invalid'}]){
  const f=fixture();Object.assign(f.input.request,change);assert.throws(()=>f.policy.recordReview(f.input),{code:'VALIDATION'});
 }
 const f=fixture();assert.throws(()=>f.policy.complete(f.completion(undefined)),{code:'CONFLICT'});
});
test('canonical member, order, line and settlement must be exact; no partial or replaced receipt proof',()=>{
 for(const mutate of [
  f=>f.input.member.active=false,f=>f.input.member.status='inactive',f=>f.input.member.organization_id=u(99),
  f=>f.input.order.organization_id=u(99),f=>f.input.order.contact_id=u(99),f=>f.input.order.member_id=u(99),
  f=>f.input.request.order_id=u(99),f=>f.input.request.line_id=u(11),f=>f.input.order.lines[0].sku='iv_other',
  f=>{f.input.order.lines[0].quantity=2;f.input.order.lines[0].unit_price_cents=2500;},f=>{f.input.order.lines[1].kind='iv';},
  f=>f.input.order.original_receipts_match=false,f=>f.input.order.current_reconciled=false,
  f=>Object.assign(f.input.order,{current_refunded_cents:100,current_net_cents:16800,current_balance_cents:100,current_invoice_status:'partially_paid'}),
  f=>f.input.order.allocations.pop()
 ]){const f=fixture();mutate(f);assert.throws(()=>f.policy.recordReview(f.input));}
});
test('appointment must be same-member, confirmed, assigned and supported, with same-day canonical scan/arrival',()=>{
 for(const change of [{organization_id:u(99)},{appointment_id:u(99)},{member_id:u(99)},{contact_id:u(99)},{is_guest:true},{service_code:'consult'},{status:'cancelled'},{reservation_status:'under_review'},{assigned_to:u(99)},{provider_id:u(99)},{arrival_member_id:u(99)},{scan_member_id:u(99)},{scan_id:null},{reservation_id:null},{arrival_recorded_by:null},{arrival_recorded_at:date('18:01')},{scanned_at:date('17:26')},{scanned_at:'2026-12-10T17:20:00.000Z'},{arrival_recorded_at:'2026-12-10T17:25:00.000Z'},{requested_at:date('17:31')},{ends_at:date('17:00')}]){const f=fixture();Object.assign(f.input.appointment,change);assert.throws(()=>f.policy.recordReview(f.input),{code:'CONFLICT'});}
});
test('completion revalidates unchanged current evidence, retained review identity and current clinician',()=>{
 for(const mutate of [
  (f,r)=>{f.input.order.current_refunded_cents=1;f.input.order.current_net_cents=16899;f.input.order.current_balance_cents=1;f.input.order.current_invoice_status='partially_paid';},
  f=>f.input.order.original_receipts_match=false,f=>f.input.member.active=false,
  f=>f.input.order.lines[0].description='Changed evidence',f=>f.input.order.receipts[0].method='card',
  f=>f.input.appointment.scan_id=u(99),f=>f.input.appointment.reservation_id=u(99),f=>f.input.appointment.arrival_recorded_at=date('17:26'),
  f=>{f.input.actor.user_id=u(99);f.input.appointment.assigned_to=u(99);f.input.appointment.provider_id=u(99);},
  (f,r)=>r.review_id=u(99),(f,r)=>r.line_id=u(99),(f,r)=>r.evidence_digest='0'.repeat(64),
  (f,r)=>r.clinical_checks={...checks(),medicationsReviewed:false},
  (f,r)=>r.reviewed_at=date('17:24'),(f,r)=>r.reviewed_at=date('18:01'),
  f=>f.setTime('2026-12-12T08:01:00.000Z')
 ]){const f=fixture(),r={...f.policy.recordReview(f.input)};mutate(f,r);assert.throws(()=>f.policy.complete(f.completion(r)));}
});
test('reordering original receipt/line/allocations or database date representation does not change binding',()=>{
 const f=fixture(),r=f.policy.recordReview(f.input);f.input.order.lines.reverse();f.input.order.receipts.reverse();f.input.order.allocations.reverse();f.input.appointment.arrival_recorded_at=new Date(f.input.appointment.arrival_recorded_at);
 assert.equal(f.policy.complete(f.completion(r)).evidence_digest,r.evidence_digest);
});
