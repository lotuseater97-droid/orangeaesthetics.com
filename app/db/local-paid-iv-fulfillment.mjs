// Disposable-only service completion rehearsal. The real IV policy remains draft/blocked.
import {isDisposablePostgres} from './local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from '../lib/postgres-transaction-runner.mjs';
import {evaluateSameBag} from '../lib/same-bag-engine.mjs';
import {businessLocalTime} from '../lib/business-local-time.mjs';
import {BusinessError} from '../lib/business-api.mjs';
import {syntheticIds} from '../lib/synthetic-business-store.mjs';
const org=syntheticIds.org,fail=(code,message)=>{throw new BusinessError(code,message);};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// Invented single-base fixture used only to exercise the policy engine, never exported or persisted as clinic policy.
const version='synthetic_single_basic_v1';
// Abstract test placeholders, not drug data or clinical instructions.
const formulation=Object.freeze({id:'fixture_only',version,diluentId:'fixture_carrier',finalVolumeMl:1,infusionMinutes:1,holdMinutes:1,ingredients:[{ingredientId:'fixture_component',sourceSku:'fixture_source',dose:1,unit:'fixture_unit',concentration:1,concentrationUnit:'fixture_concentration'}]});
const policy=Object.freeze({status:'approved',administration:'same_bag_same_line',formulationVersion:version,approvedDiluents:['fixture_carrier'],maxFinalVolumeMl:1,maxInfusionMinutes:1,maxHoldMinutes:1,approvedIngredients:[{ingredientId:'fixture_component',sourceSku:'fixture_source',unit:'fixture_unit',concentrationUnit:'fixture_concentration',status:'approved',maxDose:1,minConcentration:1,maxConcentration:1,maxTotalDose:1,sourceReference:'synthetic_test_only',reviewedBy:'synthetic_test_only',effectiveDate:'2000-01-01T00:00:00.000Z',expiresAt:'2100-01-01T00:00:00.000Z'}],rules:[]});
const staff=(actor,roles)=>{if(actor?.organization_id!==org||actor.active!==true||actor.mfaVerified!==true||!roles.includes(actor.role)||actor.user_id!==syntheticIds[actor.role])fail('FORBIDDEN','Verified test workforce required');};
const result=r=>({purchase_id:r.purchase_id,appointment_id:r.appointment_id,sku:r.sku,status:r.completed_at?'completed_test':'clinician_review_recorded',authorized_at:r.authorized_at,completed_at:r.completed_at,mode:'synthetic_test',clinical_clearance:'not_granted'});
export function createLocalPaidIvFulfillment({db,now=()=>Date.now()}={}){
 if(!isDisposablePostgres(db)||typeof now!=='function')throw TypeError('Explicit disposable IV rehearsal required');
 const tx=createPostgresTransactionRunner({pool:db.pool});
 async function list(actor){
  staff(actor,['owner','manager','clinician']);
  const today=businessLocalTime(now()).slice(0,10);
  const rows=(await db.query(`SELECT p.id,a.username,p.state,p.stock_managed,p.lines,
   f.appointment_id,f.authorized_at,f.completed_at,
   EXISTS(SELECT 1 FROM oa_private.fixture_test_purchase_refunds r WHERE r.purchase_id=p.id) AS has_refund,
   COALESCE((SELECT jsonb_agg(to_jsonb(v) ORDER BY v.requested_at,v.id) FROM (
    SELECT ap.id,ap.requested_at,h.recorded_at FROM oa_private.fixture_appointment_arrivals h
    JOIN public.oa_appointments ap ON ap.organization_id=h.organization_id AND ap.id=h.appointment_id
    JOIN public.oa_resource_reservations rr ON rr.organization_id=ap.organization_id AND rr.appointment_id=ap.id
    WHERE h.organization_id=$1 AND h.member_id=p.member_id AND ap.service_code='demo_iv_visit' AND ap.status='confirmed'
     AND rr.status='confirmed' AND ap.assigned_to=$2 AND rr.provider_id=$2
     AND NOT EXISTS(SELECT 1 FROM oa_private.fixture_paid_iv_fulfillment x WHERE x.appointment_id=ap.id AND x.purchase_id<>p.id)
    ORDER BY ap.requested_at,ap.id LIMIT 20
   ) v),'[]'::jsonb) AS candidates
   FROM oa_private.fixture_member_test_purchases p JOIN oa_private.fixture_member_accounts a ON a.id=p.member_id
   LEFT JOIN oa_private.fixture_paid_iv_fulfillment f ON f.purchase_id=p.id
   WHERE p.stock_managed=true AND p.state IN ('paid','refunded') AND EXISTS(SELECT 1 FROM jsonb_array_elements(p.lines) x WHERE x->>'kind'='iv')
    AND (NOT $3::boolean OR f.authorized_by=$2 OR EXISTS(SELECT 1 FROM oa_private.fixture_appointment_arrivals h JOIN public.oa_appointments ap ON ap.organization_id=h.organization_id AND ap.id=h.appointment_id WHERE h.organization_id=$1 AND h.member_id=p.member_id AND ap.assigned_to=$2 AND ap.service_code='demo_iv_visit' AND ap.status='confirmed'))
   ORDER BY p.created_at DESC,p.id LIMIT 51`,[org,syntheticIds.clinician,actor.role==='clinician'])).rows;
  return {records:rows.slice(0,50).map(r=>({id:r.id,username:r.username,sku:r.lines.find(l=>l.kind==='iv')?.sku,state:r.state,has_refund:r.has_refund,
   appointment_id:r.appointment_id,authorized_at:r.authorized_at,completed_at:r.completed_at,
   candidates:actor.role==='clinician'?r.candidates.filter(a=>businessLocalTime(Date.parse(a.requested_at)).slice(0,10)===today&&Date.parse(a.recorded_at)<=now()):[],
   eligible_fixture:r.lines.filter(l=>l.kind==='iv').length===1&&r.lines.find(l=>l.kind==='iv')?.sku==='iv_basic_hydration'})),complete:rows.length<=50,mode:'synthetic_test'};
 }
 async function lockedOrder(q,id){
  await q('SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))',['oa-demo-schedule:'+org]);
  const initial=(await q('SELECT member_id FROM oa_private.fixture_member_test_purchases WHERE id=$1',[id])).rows[0];
  if(!initial)fail('NOT_FOUND','Test purchase unavailable');
  await q('SELECT id FROM oa_private.fixture_member_accounts WHERE id=$1 FOR UPDATE',[initial.member_id]);
  return (await q('SELECT * FROM oa_private.fixture_member_test_purchases WHERE id=$1 FOR UPDATE',[id])).rows[0];
 }
 async function check(q,order,appointment,actor){
  const iv=order.lines.filter(l=>l.kind==='iv');
  if(!order.stock_managed||order.state!=='paid'||iv.length!==1||iv[0].sku!=='iv_basic_hydration'||iv[0].quantity!==1||(await q('SELECT 1 FROM oa_private.fixture_test_purchase_refunds WHERE purchase_id=$1',[order.id])).rows.length)fail('CONFLICT','Paid single-base test order without refund required');
  const ap=(await q(`SELECT a.requested_at,h.recorded_at FROM public.oa_appointments a
   JOIN oa_private.fixture_appointment_arrivals h ON h.organization_id=a.organization_id AND h.appointment_id=a.id
   JOIN public.oa_resource_reservations r ON r.organization_id=a.organization_id AND r.appointment_id=a.id
   WHERE a.organization_id=$1 AND a.id=$2 AND h.member_id=$3 AND a.service_code='demo_iv_visit' AND a.status='confirmed'
   AND r.status='confirmed' AND a.assigned_to=$4 AND r.provider_id=$4 FOR UPDATE OF a`,[org,appointment,order.member_id,actor.user_id])).rows[0];
  const t=now();if(!ap||+ap.recorded_at>t||businessLocalTime(+ap.requested_at).slice(0,10)!==businessLocalTime(t).slice(0,10))fail('CONFLICT','Same-day arrived assigned IV appointment required');
  if(!evaluateSameBag({formulation,policy,clinicalClearance:true,clinicalChecks:{contraindicationsCleared:true,medicationsReviewed:true,labsReviewed:true,clinicianOrderVerified:true},now:new Date(t).toISOString()}).allowed)fail('CONFLICT','Synthetic IV safety policy blocked');
 }
 async function authorize(actor,{order_id,appointment_id,identity_reviewed,clinical_reviewed,single_base_reviewed}={}){
  staff(actor,['clinician']);
  if(!uuid.test(order_id??'')||!uuid.test(appointment_id??'')||identity_reviewed!==true||clinical_reviewed!==true||single_base_reviewed!==true)fail('VALIDATION','Separate synthetic clinical review required');
  return tx(async({query:q})=>{
   const order=await lockedOrder(q,order_id);
   const prior=(await q('SELECT * FROM oa_private.fixture_paid_iv_fulfillment WHERE purchase_id=$1',[order_id])).rows[0];
   if(prior){if(prior.appointment_id!==appointment_id||prior.authorized_by!==actor.user_id)fail('CONFLICT','Synthetic review identity mismatch');return result(prior);}
   await check(q,order,appointment_id,actor);
   if((await q('SELECT 1 FROM oa_private.fixture_paid_iv_fulfillment WHERE appointment_id=$1',[appointment_id])).rows.length)fail('CONFLICT','Appointment already linked to a test purchase');
   const row=(await q("INSERT INTO oa_private.fixture_paid_iv_fulfillment(purchase_id,organization_id,member_id,appointment_id,sku,fixture_policy,authorized_by,authorized_at) VALUES($1,$2,$3,$4,'iv_basic_hydration',$5,$6,$7) RETURNING *",[order_id,org,order.member_id,appointment_id,version,actor.user_id,new Date(now()).toISOString()])).rows[0];
   return result(row);
  });
 }
 async function complete(actor,{order_id,reviewed_completion}={}){
  staff(actor,['clinician']);
  if(!uuid.test(order_id??'')||reviewed_completion!==true)fail('VALIDATION','Explicit simulated completion required');
  return tx(async({query:q})=>{
   const order=await lockedOrder(q,order_id);
   const prior=(await q('SELECT * FROM oa_private.fixture_paid_iv_fulfillment WHERE purchase_id=$1',[order_id])).rows[0];
   if(!prior||prior.authorized_by!==actor.user_id)fail('CONFLICT','Separate clinician review required');
   if(prior.completed_at)return result(prior);
   await check(q,order,prior.appointment_id,actor);
   const row=(await q('UPDATE oa_private.fixture_paid_iv_fulfillment SET completed_by=$2,completed_at=$3 WHERE purchase_id=$1 AND completed_at IS NULL RETURNING *',[order_id,actor.user_id,new Date(now()).toISOString()])).rows[0];
   if(!row)fail('CONFLICT','Test completion changed');
   return result(row);
  });
 }
 return Object.freeze({list,authorize,complete});
}
