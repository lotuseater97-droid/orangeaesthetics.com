// Disposable scheduling composition. No live bookings, real provider roster, clinical notes or payments.
import {createHash} from 'node:crypto';
import {isDisposablePostgres} from './local-postgres-fixture.mjs';
import {syntheticIds as ids} from '../lib/synthetic-business-store.mjs';
import {BusinessError} from '../lib/business-api.mjs';
import {businessLocalTime,parseBusinessLocalTime} from '../lib/business-local-time.mjs';
import {availableResourceSlots,requestWindow} from '../lib/booking-capacity.mjs';
import {insertReservation,ReservationConflictError} from '../lib/reservation-store.mjs';
import {transitionReservation,ReservationTransitionConflict} from '../lib/reservation-transitions.mjs';
import {allowedNext} from '../lib/workflow-rules.mjs';
import {createPostgresTransactionRunner} from '../lib/postgres-transaction-runner.mjs';
const org=ids.org;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fixtureId=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const services=Object.freeze([
 Object.freeze({code:'demo_aesthetic_consult',label:'Sample aesthetics consultation',duration_minutes:30}),
 Object.freeze({code:'demo_iv_visit',label:'Sample IV appointment',duration_minutes:60}),
 Object.freeze({code:'demo_service_consult',label:'Sample service consultation',duration_minutes:30})
]);
const resources=Object.freeze([
 Object.freeze({code:'pair_a',provider_id:ids.clinician,room_id:fixtureId(101),label:'Sample provider A / Room A'}),
 Object.freeze({code:'pair_b',provider_id:fixtureId(102),room_id:fixtureId(103),label:'Sample provider B / Room B'})
]);
const fail=(code,message)=>{throw new BusinessError(code,message);};
const invalid=()=>fail('VALIDATION','Invalid scheduling request');
const conflict=()=>fail('CONFLICT','Slot or appointment state changed; refresh');
const instant=v=>v instanceof Date?v.toISOString():v;
const dateOnly=/^\d{4}-\d{2}-\d{2}$/;
const serviceFor=code=>services.find(s=>s.code===code);
const callbackVisit=code=>code==='iv_wellness'?'demo_iv_visit':['injectables','skin_rejuvenation','laser'].includes(code)?'demo_aesthetic_consult':['membership','other_consultation'].includes(code)?'demo_service_consult':null;
const manager=actor=>actor?.active===true&&actor.mfaVerified===true&&actor.organization_id===org&&uuid.test(actor.user_id??'')&&['owner','manager'].includes(actor.role);
function member(actor){
 if(actor?.active!==true||actor.role!=='member'||actor.localMember!==true||actor.organization_id!==org||!uuid.test(actor.user_id??''))fail('FORBIDDEN','Registered demo member required');
 return actor.user_id;
}
function staff(actor){if(!manager(actor))fail('FORBIDDEN','Verified demo manager required');return actor.user_id;}
function operatingWindow(date){
 if(typeof date!=='string'||!dateOnly.test(date))invalid();
 const d=new Date(date+'T00:00:00Z');
 if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==date)invalid();
 const day=d.getUTCDay();
 if(day===0)return null;
 return {window_start:parseBusinessLocalTime(date+'T08:00'),window_end:parseBusinessLocalTime(date+(day===6?'T14:00':'T17:00'))};
}
const projection=r=>({id:r.id,service_code:r.service_code,requested_at:instant(r.requested_at),status:r.status,resource:r.resource??null,starts_at:instant(r.starts_at)??null,ends_at:instant(r.ends_at)??null});
export const demoAppointmentServices=()=>services.map(x=>({...x}));
export function createLocalAppointments({db,now=()=>Date.now(),enableMemberTimeSelectionForTests=false}={}){
 if(!isDisposablePostgres(db)||typeof now!=='function')throw TypeError('Verified disposable fixture required');
 const tx=createPostgresTransactionRunner({pool:db.pool});
 const lockSchedule=q=>q('SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))',['oa-demo-schedule:'+org]);
 const today=()=>businessLocalTime(now()).slice(0,10);
 const limitDate=()=>businessLocalTime(now()+30*86400000).slice(0,10);
 const bookingDate=date=>{
  const window=operatingWindow(date);
  if(date<today()||date>limitDate())invalid();
  return window;
 };
 const options=()=>({services:demoAppointmentServices(),today:today(),last_date:limitDate(),timezone:'America/Los_Angeles',resources:resources.map(({code,label})=>({code,label}))});
 async function slotsFor(q,date,code,excludeReservation=null){
  const service=serviceFor(code);if(!service)invalid();
  const window=bookingDate(date);if(!window)return [];
  const rows=(await q("SELECT id,provider_id,room_id,starts_at,ends_at,status FROM public.oa_resource_reservations WHERE organization_id=$1 AND status IN ('under_review','confirmed') AND starts_at<$3 AND ends_at>$2 AND ($4::uuid IS NULL OR id<>$4)",[org,window.window_start,window.window_end,excludeReservation])).rows;
  const inactive=(await q('SELECT user_id FROM public.oa_team_members WHERE organization_id=$1 AND active=false',[org])).rows.map(r=>r.user_id);
  const eligible=resources.filter(r=>!inactive.includes(r.provider_id));if(!eligible.length)return [];
  return availableResourceSlots({...window,resources:eligible,duration_minutes:service.duration_minutes,step_minutes:30,appointments:rows.map(r=>({...r,start_at:instant(r.starts_at),end_at:instant(r.ends_at)})),closures:[],now:new Date(now()).toISOString(),min_notice_minutes:60,max_days_ahead:31,max_results:100});
 }
 async function available(actor,{date,service_code}){
  if(enableMemberTimeSelectionForTests!==true)fail('FORBIDDEN','Online time selection disabled');
  member(actor);
  const slots=await slotsFor(db.query,date,service_code);
  // Do not expose other members, reservations, or provider identifiers to members.
  return {...options(),slots:[...new Set(slots.map(s=>s.start_at))].map(start_at=>({start_at,local_time:businessLocalTime(start_at)})),status:'request_only'};
 }
 async function event(q,{appointment_id,actor_id,actor_type,from_status,to_status}){
  await q('INSERT INTO oa_private.fixture_appointment_events(organization_id,appointment_id,actor_id,actor_type,from_status,to_status,occurred_at) VALUES($1,$2,$3,$4,$5,$6,$7)',[org,appointment_id,actor_id,actor_type,from_status,to_status,new Date(now()).toISOString()]);
 }
 async function request(actor,{service_code,requested_at,request_id}){
  if(enableMemberTimeSelectionForTests!==true)fail('FORBIDDEN','Online time selection disabled');
  const id=member(actor);
  if(!serviceFor(service_code)||!uuid.test(request_id??'')||typeof requested_at!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$/.test(requested_at)||!Number.isFinite(Date.parse(requested_at))||new Date(requested_at).toISOString()!==requested_at)invalid();
  return tx(async({query:q})=>{
   await lockSchedule(q);
   const account=(await q('SELECT id,username FROM oa_private.fixture_member_accounts WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(!account)fail('UNAUTHENTICATED','Demo member unavailable');
   const old=(await q('SELECT a.* FROM oa_private.fixture_appointment_requests f JOIN public.oa_appointments a ON a.organization_id=f.organization_id AND a.id=f.appointment_id WHERE f.organization_id=$1 AND f.member_id=$2 AND f.request_id=$3',[org,id,request_id])).rows[0];
   if(old){if(old.service_code!==service_code||instant(old.requested_at)!==requested_at)conflict();return projection(old);}
   const date=businessLocalTime(requested_at).slice(0,10);
   if(!(await slotsFor(q,date,service_code)).some(s=>s.start_at===requested_at))conflict();
   const existing=(await q("SELECT a.id FROM oa_private.fixture_appointment_requests f JOIN public.oa_appointments a ON a.organization_id=f.organization_id AND a.id=f.appointment_id WHERE f.organization_id=$1 AND f.member_id=$2 AND a.requested_at=$3 AND a.status IN ('requested','under_review','confirmed')",[org,id,requested_at])).rows[0];
   if(existing)conflict();
   const count=(await q("SELECT count(*)::int AS n FROM oa_private.fixture_appointment_requests f JOIN public.oa_appointments a ON a.organization_id=f.organization_id AND a.id=f.appointment_id WHERE f.organization_id=$1 AND f.member_id=$2 AND a.status IN ('requested','under_review','confirmed')",[org,id])).rows[0].n;
   if(count>=5)fail('RATE_LIMIT','Too many open demo requests');
   let link=(await q('SELECT contact_id FROM oa_private.fixture_member_contacts WHERE organization_id=$1 AND member_id=$2',[org,id])).rows[0];
   if(!link){
    await q("INSERT INTO public.oa_organizations(id,name) VALUES($1,'Disposable clinic') ON CONFLICT(id) DO NOTHING",[org]);
    const contact=(await q('INSERT INTO public.oa_contacts(organization_id,display_name) VALUES($1,$2) RETURNING id',[org,account.username])).rows[0];
    await q('INSERT INTO oa_private.fixture_member_contacts(member_id,organization_id,contact_id) VALUES($1,$2,$3)',[id,org,contact.id]);link={contact_id:contact.id};
   }
   const row=(await q('INSERT INTO public.oa_appointments(organization_id,contact_id,service_code,requested_at) VALUES($1,$2,$3,$4) RETURNING id,service_code,requested_at,status',[org,link.contact_id,service_code,requested_at])).rows[0];
   await q('INSERT INTO oa_private.fixture_appointment_requests(organization_id,appointment_id,member_id,request_id) VALUES($1,$2,$3,$4)',[org,row.id,id,request_id]);
   await event(q,{appointment_id:row.id,actor_id:id,actor_type:'member',from_status:null,to_status:'requested'});
   return projection(row);
  });
 }
 // Staff schedule only after the callback has actually been marked contacted.
 async function readCallback(q,id){
  if(typeof id!=='string'||!uuid.test(id))invalid();
  const row=(await q('SELECT id,member_id,service_code,status FROM oa_private.fixture_service_requests WHERE organization_id=$1 AND id=$2',[org,id])).rows[0];
  if(!row)fail('NOT_FOUND','Callback unavailable');
  return row;
 }
 async function callbackSlots(actor,{id,date}){
  staff(actor);
  const row=await readCallback(db.query,id);
  if(row.status!=='contacted')conflict();
  const code=callbackVisit(row.service_code);if(!code)invalid();
  const slots=await slotsFor(db.query,date,code);
  return {service:serviceFor(code),slots:slots.map(s=>({start_at:s.start_at,local_time:businessLocalTime(s.start_at),resource:resources.find(r=>r.provider_id===s.provider_id&&r.room_id===s.room_id).code})),timezone:'America/Los_Angeles'};
 }
 async function bookCallback(actor,{id,starts_at,resource,agreed}){
  const actorId=staff(actor),pair=resources.find(r=>r.code===resource);
  if(agreed!==true||!pair||typeof starts_at!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$/.test(starts_at)||!Number.isFinite(Date.parse(starts_at))||new Date(starts_at).toISOString()!==starts_at)invalid();
  try{
   return await tx(async({query:q})=>{
    await lockSchedule(q);
    // All member booking operations share the account lock before locking the callback.
    const target=await readCallback(q,id);
    const account=target.member_id?(await q('SELECT id,username FROM oa_private.fixture_member_accounts WHERE id=$1 FOR UPDATE',[target.member_id])).rows[0]:null;
    if(target.member_id&&!account)fail('NOT_FOUND','Callback unavailable');
    const row=(await q('SELECT id,member_id,guest_name,guest_email,callback_phone,service_code,status FROM oa_private.fixture_service_requests WHERE organization_id=$1 AND id=$2 FOR UPDATE',[org,id])).rows[0];
    if(!row||row.member_id!==target.member_id)conflict();
    const code=callbackVisit(row.service_code);
    if(!code)invalid();
    const previous=(await q('SELECT a.id,a.service_code,a.requested_at,a.status,r.provider_id,r.room_id,r.starts_at,r.ends_at FROM oa_private.fixture_appointment_requests f JOIN public.oa_appointments a ON a.organization_id=f.organization_id AND a.id=f.appointment_id JOIN public.oa_resource_reservations r ON r.organization_id=a.organization_id AND r.appointment_id=a.id LEFT JOIN oa_private.fixture_callback_appointments l ON l.organization_id=f.organization_id AND l.appointment_id=f.appointment_id WHERE f.organization_id=$1 AND (l.service_request_id=$2 OR f.guest_service_request_id=$2)',[org,id])).rows[0];
    if(previous){
     // Retain original callback replay identity after a reviewed resource handoff.
     const handoff=(await q("SELECT result FROM oa_private.fixture_business_record_actions WHERE organization_id=$1 AND kind='appointment_handoff' AND result->>'id'=$2 ORDER BY recorded_at,request_id LIMIT 1",[org,previous.id])).rows[0]?.result;
     const moved=(await q("SELECT result FROM oa_private.fixture_business_record_actions WHERE organization_id=$1 AND kind='appointment_reschedule' AND result->>'id'=$2 ORDER BY (result->>'revision')::int DESC LIMIT 1",[org,previous.id])).rows[0]?.result;
     const original=moved?.original_booking??{starts_at:instant(previous.starts_at),provider_id:handoff?.prior.provider_id??previous.provider_id,room_id:handoff?.prior.room_id??previous.room_id};
     if(original.starts_at!==starts_at||original.provider_id!==pair.provider_id||original.room_id!==pair.room_id)conflict();
     // Replay returns the current outcome, even if subsequently cancelled; never rebook.
     return projection({...previous,resource:resources.find(r=>r.provider_id===previous.provider_id&&r.room_id===previous.room_id)?.code??null});
    }
    if(row.status!=='contacted')conflict();
    const slots=await slotsFor(q,businessLocalTime(starts_at).slice(0,10),code);
    const selected=slots.find(s=>s.start_at===starts_at&&s.provider_id===pair.provider_id&&s.room_id===pair.room_id);
    if(!selected)conflict();
    let link;
    if(account){
     const overlap=(await q("SELECT a.id FROM oa_private.fixture_appointment_requests f JOIN public.oa_appointments a ON a.organization_id=f.organization_id AND a.id=f.appointment_id JOIN public.oa_resource_reservations r ON r.organization_id=a.organization_id AND r.appointment_id=a.id WHERE f.organization_id=$1 AND f.member_id=$2 AND r.status IN ('under_review','confirmed') AND r.starts_at<$4 AND r.ends_at>$3",[org,account.id,starts_at,selected.end_at])).rows[0];
     if(overlap)conflict();
     link=(await q('SELECT contact_id FROM oa_private.fixture_member_contacts WHERE organization_id=$1 AND member_id=$2',[org,account.id])).rows[0];
     if(!link){
      await q("INSERT INTO public.oa_organizations(id,name) VALUES($1,'Disposable clinic') ON CONFLICT(id) DO NOTHING",[org]);
      const contact=(await q('INSERT INTO public.oa_contacts(organization_id,display_name) VALUES($1,$2) RETURNING id',[org,account.username])).rows[0];
      await q('INSERT INTO oa_private.fixture_member_contacts(member_id,organization_id,contact_id) VALUES($1,$2,$3)',[account.id,org,contact.id]);link={contact_id:contact.id};
     }
    }else{
     // Exact contact-detail overlap is only a conservative scheduling check, never identity matching.
     const overlap=(await q("SELECT a.id FROM oa_private.fixture_appointment_requests f JOIN oa_private.fixture_service_requests g ON g.organization_id=f.organization_id AND g.id=f.guest_service_request_id JOIN public.oa_appointments a ON a.organization_id=f.organization_id AND a.id=f.appointment_id JOIN public.oa_resource_reservations r ON r.organization_id=a.organization_id AND r.appointment_id=a.id WHERE f.organization_id=$1 AND g.guest_email=$2 AND g.callback_phone=$3 AND r.status IN ('under_review','confirmed') AND r.starts_at<$5 AND r.ends_at>$4",[org,row.guest_email,row.callback_phone,starts_at,selected.end_at])).rows[0];
     if(overlap)conflict();
     await q("INSERT INTO public.oa_organizations(id,name) VALUES($1,'Disposable clinic') ON CONFLICT(id) DO NOTHING",[org]);
     // A new administrative contact for this one booking; no account, marketing permission or clinical identity.
     const contact=(await q('INSERT INTO public.oa_contacts(organization_id,display_name) VALUES($1,$2) RETURNING id',[org,row.guest_name])).rows[0];
     link={contact_id:contact.id};
    }
    const appt=(await q("INSERT INTO public.oa_appointments(organization_id,contact_id,service_code,requested_at,status,assigned_to) VALUES($1,$2,$3,$4,'confirmed',$5) RETURNING id,service_code,requested_at,status",[org,link.contact_id,code,starts_at,pair.provider_id])).rows[0];
    // Separate fixture request key, generated by PostgreSQL; callback mapping is the replay key.
    await q('INSERT INTO oa_private.fixture_appointment_requests(organization_id,appointment_id,member_id,guest_service_request_id,request_id) VALUES($1,$2,$3,$4,gen_random_uuid())',[org,appt.id,account?.id??null,account?null:id]);
    await insertReservation({query:q,organization_id:org,appointment_id:appt.id,provider_id:pair.provider_id,room_id:pair.room_id,starts_at,ends_at:selected.end_at,status:'confirmed'});
    if(account)await q('INSERT INTO oa_private.fixture_callback_appointments(organization_id,service_request_id,appointment_id,member_id) VALUES($1,$2,$3,$4)',[org,id,appt.id,account.id]);
    await event(q,{appointment_id:appt.id,actor_id:actorId,actor_type:'staff',from_status:null,to_status:'confirmed'});
    await q("UPDATE oa_private.fixture_service_requests SET status='closed' WHERE organization_id=$1 AND id=$2 AND status='contacted'",[org,id]);
    await q("INSERT INTO oa_private.fixture_service_request_events(organization_id,service_request_id,actor_id,actor_type,from_status,to_status,occurred_at) VALUES($1,$2,$3,'staff','contacted','closed',$4)",[org,id,actorId,new Date(now()).toISOString()]);
    return projection({...appt,resource,starts_at,ends_at:selected.end_at});
   });
  }catch(e){if(e instanceof ReservationConflictError||e?.code==='23P01')conflict();throw e;}
 }
 async function list(actor,{date}){
  staff(actor);operatingWindow(date);
  // View requested and allocated appointments on a clinic-local date, including cancelled history.
  const start=parseBusinessLocalTime(date+'T00:00'),next=new Date(date+'T00:00:00Z');next.setUTCDate(next.getUTCDate()+1);
  const end=parseBusinessLocalTime(next.toISOString().slice(0,10)+'T00:00');
  const rows=(await db.query("SELECT a.id,a.service_code,a.requested_at,a.status,COALESCE(m.username,g.guest_name) AS username,r.provider_id,r.room_id,r.starts_at,r.ends_at,(f.is_guest OR EXISTS(SELECT 1 FROM oa_private.fixture_callback_appointments c WHERE c.organization_id=f.organization_id AND c.appointment_id=f.appointment_id)) AS callback_booking FROM oa_private.fixture_appointment_requests f JOIN public.oa_appointments a ON a.organization_id=f.organization_id AND a.id=f.appointment_id LEFT JOIN oa_private.fixture_member_accounts m ON m.id=f.member_id LEFT JOIN oa_private.fixture_service_requests g ON g.organization_id=f.organization_id AND g.id=f.guest_service_request_id LEFT JOIN public.oa_resource_reservations r ON r.organization_id=a.organization_id AND r.appointment_id=a.id WHERE f.organization_id=$1 AND a.requested_at>=$2 AND a.requested_at<$3 ORDER BY a.requested_at,a.id LIMIT 100",[org,start,end])).rows;
  const inactive=(await db.query('SELECT user_id FROM public.oa_team_members WHERE organization_id=$1 AND active=false',[org])).rows.map(x=>x.user_id);
  const arrived=(await db.query('SELECT appointment_id FROM oa_private.fixture_appointment_arrivals WHERE organization_id=$1 AND appointment_id=ANY($2::uuid[])',[org,rows.map(r=>r.id)])).rows.map(x=>x.appointment_id);
  const histories=(await db.query("SELECT result->>'id' AS appointment_id,result,recorded_at FROM oa_private.fixture_business_record_actions WHERE organization_id=$1 AND kind='appointment_handoff' AND result->>'id'=ANY($2::text[]) ORDER BY recorded_at DESC,request_id",[org,rows.map(r=>r.id)])).rows;
  const moves=(await db.query("SELECT result->>'id' AS appointment_id,result,recorded_at FROM oa_private.fixture_business_record_actions WHERE organization_id=$1 AND kind='appointment_reschedule' AND result->>'id'=ANY($2::text[]) ORDER BY (result->>'revision')::int DESC",[org,rows.map(r=>r.id)])).rows;
  const active_resources=resources.filter(r=>!inactive.includes(r.provider_id)).map(({code,label})=>({code,label}));
  return {...options(),active_resources,date,records:rows.map(r=>{
   const resource=resources.find(p=>p.provider_id===r.provider_id&&p.room_id===r.room_id)?.code??null;
   const provider_inactive=inactive.includes(r.provider_id),handoff_allowed=provider_inactive&&['under_review','confirmed'].includes(r.status)&&!arrived.includes(r.id)&&Date.parse(r.starts_at)>=now()+3600000&&active_resources.length>0;
   const reschedules=moves.filter(h=>h.appointment_id===r.id),reschedule_allowed=r.callback_booking&&r.status==='confirmed'&&resource!==null&&!arrived.includes(r.id)&&Date.parse(r.starts_at)>now()&&active_resources.length>0;
   return {...projection({...r,resource}),username:r.username,provider_inactive,handoff_allowed,reschedule_allowed,reschedule_revision:reschedules[0]?.result.revision??0,reschedule_history:reschedules.map(h=>({revision:h.result.revision,prior_starts_at:h.result.prior.starts_at,starts_at:h.result.starts_at,prior_resource:h.result.prior.resource,resource:h.result.resource,recorded_at:instant(h.recorded_at)})),handoff_history:histories.filter(h=>h.appointment_id===r.id).map(h=>({prior_resource:h.result.prior.resource,resource:h.result.resource,recorded_at:instant(h.recorded_at)}))};
  }),limit:100,complete:rows.length<100};
 }
 // Daily reception is administrative only. QR credentials are consumed by the existing scan path.
 function receptionDay(at){
  const day=businessLocalTime(at).slice(0,10),next=new Date(day+'T00:00:00Z');
  next.setUTCDate(next.getUTCDate()+1);
  return {day,start:parseBusinessLocalTime(day+'T00:00'),end:parseBusinessLocalTime(next.toISOString().slice(0,10)+'T00:00')};
 }
 async function reception(actor){
  staff(actor);
  const {day,start,end}=receptionDay(now());
  const args=[org,start,end];
  const rows=(await db.query("SELECT a.id,a.service_code,a.requested_at,a.status,f.member_id,f.is_guest,COALESCE(m.username,g.guest_name) AS username,r.status AS reservation_status,r.provider_id,r.room_id,r.starts_at,r.ends_at,h.scan_id,h.recorded_at FROM oa_private.fixture_appointment_requests f JOIN public.oa_appointments a ON a.organization_id=f.organization_id AND a.id=f.appointment_id LEFT JOIN oa_private.fixture_member_accounts m ON m.id=f.member_id LEFT JOIN oa_private.fixture_service_requests g ON g.organization_id=f.organization_id AND g.id=f.guest_service_request_id LEFT JOIN public.oa_resource_reservations r ON r.organization_id=a.organization_id AND r.appointment_id=a.id LEFT JOIN oa_private.fixture_appointment_arrivals h ON h.organization_id=f.organization_id AND h.appointment_id=f.appointment_id WHERE f.organization_id=$1 AND a.requested_at>=$2 AND a.requested_at<$3 ORDER BY a.requested_at,a.id LIMIT 101",args)).rows;
  const scans=(await db.query("SELECT s.id,s.member_id,s.scanned_at,m.username FROM oa_private.fixture_checkin_scans s JOIN oa_private.fixture_member_accounts m ON m.id=s.member_id WHERE s.organization_id=$1 AND s.scanned_at>=$2 AND s.scanned_at<$3 AND NOT EXISTS (SELECT 1 FROM oa_private.fixture_appointment_arrivals h WHERE h.organization_id=s.organization_id AND h.scan_id=s.id) ORDER BY s.scanned_at DESC,s.id LIMIT 101",args)).rows;
  const complete=rows.length<=100&&scans.length<=100,visible=rows.slice(0,100),unlinked=scans.slice(0,100);
  return {date:day,timezone:'America/Los_Angeles',complete,records:visible.map(row=>({
   ...projection({...row,resource:resources.find(p=>p.provider_id===row.provider_id&&p.room_id===row.room_id)?.code??null}),
   username:row.username,source:row.is_guest?'public_guest':'member',
   arrival:row.recorded_at?{recorded_at:instant(row.recorded_at),method:row.scan_id?'qr':'staff_guest'}:null,
   can_record_guest:row.is_guest&&row.status==='confirmed'&&row.reservation_status==='confirmed'&&!row.recorded_at
  })),unlinked:unlinked.map(scan=>({
   id:scan.id,username:scan.username,scanned_at:instant(scan.scanned_at),
   candidates:visible.filter(row=>row.member_id===scan.member_id&&row.status==='confirmed'&&row.reservation_status==='confirmed'&&!row.recorded_at).map(row=>({appointment_id:row.id,service_code:row.service_code,starts_at:instant(row.starts_at)}))
  }))};
 }
 async function arrive(actor,{appointment_id,scan_id,reviewed}){
  const actorId=staff(actor);
  if(!uuid.test(appointment_id??'')||(scan_id!==null&&(typeof scan_id!=='string'||!uuid.test(scan_id)))||reviewed!==true)invalid();
  try{
   return await tx(async({query:q})=>{
    await lockSchedule(q);
    const at=now(),{start,end}=receptionDay(at);
    const row=(await q("SELECT a.id,a.status,a.requested_at,f.member_id,f.is_guest,r.status AS reservation_status FROM oa_private.fixture_appointment_requests f JOIN public.oa_appointments a ON a.organization_id=f.organization_id AND a.id=f.appointment_id LEFT JOIN public.oa_resource_reservations r ON r.organization_id=a.organization_id AND r.appointment_id=a.id WHERE f.organization_id=$1 AND a.id=$2 FOR UPDATE OF a",[org,appointment_id])).rows[0];
    if(!row)fail('NOT_FOUND','Appointment unavailable');
    if(row.status!=='confirmed'||row.reservation_status!=='confirmed'||row.requested_at<new Date(start)||row.requested_at>=new Date(end))conflict();
    const prior=(await q('SELECT scan_id,recorded_at FROM oa_private.fixture_appointment_arrivals WHERE organization_id=$1 AND appointment_id=$2',[org,appointment_id])).rows[0];
    if(prior){if(prior.scan_id!==scan_id)conflict();return {appointment_id,recorded_at:instant(prior.recorded_at),method:scan_id?'qr':'staff_guest'};}
    if(row.is_guest){
     if(scan_id!==null)invalid();
    }else{
     if(scan_id===null)invalid();
     const scan=(await q('SELECT member_id,scanned_at FROM oa_private.fixture_checkin_scans WHERE organization_id=$1 AND id=$2 FOR UPDATE',[org,scan_id])).rows[0];
     if(!scan||scan.member_id!==row.member_id||scan.scanned_at<new Date(start)||scan.scanned_at>=new Date(end)||scan.scanned_at>new Date(at))conflict();
     if((await q('SELECT appointment_id FROM oa_private.fixture_appointment_arrivals WHERE scan_id=$1',[scan_id])).rows[0])conflict();
    }
    const recorded_at=new Date(at).toISOString();
    await q('INSERT INTO oa_private.fixture_appointment_arrivals(organization_id,appointment_id,member_id,scan_id,recorded_by,recorded_at) VALUES($1,$2,$3,$4,$5,$6)',[org,appointment_id,row.member_id,scan_id,actorId,recorded_at]);
    return {appointment_id,recorded_at,method:scan_id?'qr':'staff_guest'};
   });
  }catch(e){if(e?.code==='23505')conflict();throw e;}
 }
 // Staff-only changes to future, confirmed callback bookings. Arrival and treatment records are never moved.
 async function movable(q,id,lock=false){
  if(!uuid.test(id??''))invalid();
  const row=(await q("SELECT a.id,a.service_code,a.status,a.requested_at,a.assigned_to,f.member_id,g.guest_email,g.callback_phone,(f.is_guest OR EXISTS(SELECT 1 FROM oa_private.fixture_callback_appointments c WHERE c.organization_id=f.organization_id AND c.appointment_id=f.appointment_id)) AS callback_booking FROM oa_private.fixture_appointment_requests f JOIN public.oa_appointments a ON a.organization_id=f.organization_id AND a.id=f.appointment_id LEFT JOIN oa_private.fixture_service_requests g ON g.organization_id=f.organization_id AND g.id=f.guest_service_request_id WHERE f.organization_id=$1 AND a.id=$2"+(lock?' FOR UPDATE OF a':''),[org,id])).rows[0];
  if(!row)fail('NOT_FOUND','Appointment unavailable');
  const current=(await q('SELECT id,status,starts_at,ends_at,provider_id,room_id FROM public.oa_resource_reservations WHERE organization_id=$1 AND appointment_id=$2'+(lock?' FOR UPDATE':''),[org,id])).rows[0];
  const pair=resources.find(r=>r.provider_id===current?.provider_id&&r.room_id===current?.room_id);
  if(!row.callback_booking||row.status!=='confirmed'||current?.status!=='confirmed'||!pair||row.assigned_to!==pair.provider_id||instant(row.requested_at)!==instant(current.starts_at)||Date.parse(current.starts_at)<=now()||(await q('SELECT 1 FROM oa_private.fixture_appointment_arrivals WHERE organization_id=$1 AND appointment_id=$2',[org,id])).rows.length||(await q('SELECT 1 FROM oa_private.fixture_paid_iv_fulfillment WHERE organization_id=$1 AND appointment_id=$2',[org,id])).rows.length)conflict();
  const latest=(await q("SELECT result FROM oa_private.fixture_business_record_actions WHERE organization_id=$1 AND kind='appointment_reschedule' AND result->>'id'=$2 ORDER BY (result->>'revision')::int DESC LIMIT 1",[org,id])).rows[0]?.result;
  return {row,current,pair,latest};
 }
 async function moveSlots(q,ctx,date){
  const {row,current}=ctx;
  const candidates=await slotsFor(q,date,row.service_code,current.id);
  // Check person overlap without linking or merging guest identities.
  const overlaps=(await q("SELECT r.starts_at,r.ends_at FROM oa_private.fixture_appointment_requests f JOIN public.oa_resource_reservations r ON r.organization_id=f.organization_id AND r.appointment_id=f.appointment_id LEFT JOIN oa_private.fixture_service_requests g ON g.organization_id=f.organization_id AND g.id=f.guest_service_request_id WHERE f.organization_id=$1 AND f.appointment_id<>$2 AND r.status IN ('under_review','confirmed') AND (($3::uuid IS NOT NULL AND f.member_id=$3) OR ($3::uuid IS NULL AND f.is_guest AND g.guest_email=$4 AND g.callback_phone=$5))",[org,row.id,row.member_id,row.guest_email??null,row.callback_phone??null])).rows;
  return candidates.filter(s=>s.start_at!==instant(current.starts_at)&&!overlaps.some(r=>Date.parse(r.starts_at)<Date.parse(s.end_at)&&Date.parse(r.ends_at)>Date.parse(s.start_at)));
 }
 async function rescheduleSlots(actor,{appointment_id,date}){
  staff(actor);
  return tx(async({query:q})=>{
   await lockSchedule(q);const ctx=await movable(q,appointment_id),slots=await moveSlots(q,ctx,date);
   return {expected_starts_at:instant(ctx.current.starts_at),expected_resource:ctx.pair.code,expected_revision:ctx.latest?.revision??0,slots:slots.map(s=>({start_at:s.start_at,local_time:businessLocalTime(s.start_at),resource:resources.find(r=>r.provider_id===s.provider_id&&r.room_id===s.room_id).code})),timezone:'America/Los_Angeles'};
  });
 }
 async function reschedule(actor,p={}){
  const actor_id=staff(actor),{request_id,appointment_id,expected_starts_at,expected_resource,expected_revision,starts_at,resource,review_note,reviewed,agreed}=p;
  const validTime=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\.000Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
  const newPair=resources.find(r=>r.code===resource);
  if(!uuid.test(request_id??'')||!uuid.test(appointment_id??'')||!validTime(expected_starts_at)||!validTime(starts_at)||expected_starts_at===starts_at||!resources.some(r=>r.code===expected_resource)||!newPair||!Number.isSafeInteger(expected_revision)||expected_revision<0||typeof review_note!=='string'||!review_note.trim()||review_note.length>240||reviewed!==true||agreed!==true)invalid();
  const evidence={request_id,appointment_id,expected_starts_at,expected_resource,expected_revision,starts_at,resource,review_note,reviewed,agreed},fp=createHash('sha256').update(JSON.stringify([actor_id,evidence])).digest('hex');
  try{return await tx(async({query:q})=>{
   await lockSchedule(q);
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['oa-business-record:'+request_id]);
   const replay=(await q('SELECT kind,fingerprint,result FROM oa_private.fixture_business_record_actions WHERE organization_id=$1 AND request_id=$2',[org,request_id])).rows[0];
   if(replay){if(replay.kind!=='appointment_reschedule'||replay.fingerprint!==fp)conflict();return replay.result;}
   const ctx=await movable(q,appointment_id,true),{row,current,pair,latest}=ctx;
   if(expected_starts_at!==instant(current.starts_at)||expected_resource!==pair.code||expected_revision!==(latest?.revision??0))conflict();
   const selected=(await moveSlots(q,ctx,businessLocalTime(starts_at).slice(0,10))).find(s=>s.start_at===starts_at&&s.provider_id===newPair.provider_id&&s.room_id===newPair.room_id);
   if(!selected)conflict();
   const firstHandoff=latest?null:(await q("SELECT result FROM oa_private.fixture_business_record_actions WHERE organization_id=$1 AND kind='appointment_handoff' AND result->>'id'=$2 ORDER BY recorded_at,request_id LIMIT 1",[org,row.id])).rows[0]?.result;
   const original_booking=latest?.original_booking??{starts_at:instant(current.starts_at),provider_id:firstHandoff?.prior.provider_id??current.provider_id,room_id:firstHandoff?.prior.room_id??current.room_id};
   await q('UPDATE public.oa_resource_reservations SET provider_id=$3,room_id=$4,starts_at=$5,ends_at=$6 WHERE organization_id=$1 AND id=$2',[org,current.id,newPair.provider_id,newPair.room_id,starts_at,selected.end_at]);
   await q('UPDATE public.oa_appointments SET requested_at=$3,assigned_to=$4 WHERE organization_id=$1 AND id=$2',[org,row.id,starts_at,newPair.provider_id]);
   const result={id:row.id,reservation_id:current.id,status:'confirmed',revision:expected_revision+1,original_booking,prior:{starts_at:instant(current.starts_at),ends_at:instant(current.ends_at),resource:pair.code,provider_id:current.provider_id,room_id:current.room_id},starts_at,ends_at:selected.end_at,resource,provider_id:newPair.provider_id,room_id:newPair.room_id,mode:'synthetic_test'};
   await q('INSERT INTO oa_private.fixture_business_record_actions(request_id,organization_id,actor_id,kind,fingerprint,result,evidence,recorded_at) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8)',[request_id,org,actor_id,'appointment_reschedule',fp,JSON.stringify(result),JSON.stringify(evidence),new Date(now()).toISOString()]);
   return result;
  });}catch(e){if(e instanceof ReservationConflictError||e?.code==='23P01')conflict();throw e;}
 }
 async function handoff(actor,p={}){
  const actor_id=staff(actor);
  const {request_id,appointment_id,expected_status,expected_resource,resource,review_note,reviewed,agreed}=p;
  const oldPair=resources.find(r=>r.code===expected_resource),newPair=resources.find(r=>r.code===resource);
  if(!uuid.test(request_id??'')||!uuid.test(appointment_id??'')||!['under_review','confirmed'].includes(expected_status)||!oldPair||!newPair||oldPair===newPair||typeof review_note!=='string'||!review_note.trim()||review_note.length>240||reviewed!==true||agreed!==true)invalid();
  const evidence={request_id,appointment_id,expected_status,expected_resource,resource,review_note,reviewed,agreed},fp=createHash('sha256').update(JSON.stringify([actor_id,evidence])).digest('hex');
  try{return await tx(async({query:q})=>{
   await lockSchedule(q);
   // Use the same retained reviewed action register; preserve previous assignment evidence.
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['oa-business-record:'+request_id]);
   const prior=(await q('SELECT kind,fingerprint,result FROM oa_private.fixture_business_record_actions WHERE organization_id=$1 AND request_id=$2',[org,request_id])).rows[0];
   if(prior){if(prior.kind!=='appointment_handoff'||prior.fingerprint!==fp)conflict();return prior.result;}
   const row=(await q('SELECT a.id,a.service_code,a.status,a.assigned_to,a.requested_at FROM oa_private.fixture_appointment_requests f JOIN public.oa_appointments a ON a.organization_id=f.organization_id AND a.id=f.appointment_id WHERE f.organization_id=$1 AND a.id=$2 FOR UPDATE OF a',[org,appointment_id])).rows[0];
   if(!row)fail('NOT_FOUND','Appointment unavailable');
   const current=(await q('SELECT id,provider_id,room_id,starts_at,ends_at,status FROM public.oa_resource_reservations WHERE organization_id=$1 AND appointment_id=$2 FOR UPDATE',[org,appointment_id])).rows[0];
   if(!current||row.status!==expected_status||current.status!==expected_status||current.provider_id!==oldPair.provider_id||current.room_id!==oldPair.room_id||row.assigned_to!==oldPair.provider_id||instant(row.requested_at)!==instant(current.starts_at))conflict();
   if(!(await q('SELECT 1 FROM public.oa_team_members WHERE organization_id=$1 AND user_id=$2 AND active=false',[org,oldPair.provider_id])).rows.length)conflict();
   if((await q('SELECT 1 FROM oa_private.fixture_appointment_arrivals WHERE organization_id=$1 AND appointment_id=$2',[org,appointment_id])).rows.length)conflict();
   const starts_at=instant(current.starts_at),ends_at=instant(current.ends_at);
   const slot=(await slotsFor(q,businessLocalTime(starts_at).slice(0,10),row.service_code)).find(s=>s.start_at===starts_at&&s.end_at===ends_at&&s.provider_id===newPair.provider_id&&s.room_id===newPair.room_id);
   if(!slot)conflict();
   // Same reservation identity, status and time. Database exclusion constraints remain authoritative.
   await q('UPDATE public.oa_resource_reservations SET provider_id=$3,room_id=$4 WHERE organization_id=$1 AND id=$2',[org,current.id,newPair.provider_id,newPair.room_id]);
   await q('UPDATE public.oa_appointments SET assigned_to=$3 WHERE organization_id=$1 AND id=$2',[org,appointment_id,newPair.provider_id]);
   const result={id:appointment_id,reservation_id:current.id,status:expected_status,starts_at,ends_at,prior:{resource:expected_resource,provider_id:current.provider_id,room_id:current.room_id},resource,provider_id:newPair.provider_id,room_id:newPair.room_id,mode:'synthetic_test'};
   await q('INSERT INTO oa_private.fixture_business_record_actions(request_id,organization_id,actor_id,kind,fingerprint,result,evidence,recorded_at) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8)',[request_id,org,actor_id,'appointment_handoff',fp,JSON.stringify(result),JSON.stringify(evidence),new Date(now()).toISOString()]);
   return result;
  });}catch(e){if(e instanceof ReservationConflictError||e?.code==='23P01')conflict();throw e;}
 }
 async function change(actor,{appointment_id,from_status,to_status,resource=null},asMember=false){
  const actor_id=asMember?member(actor):staff(actor);
  if(!uuid.test(appointment_id??'')||!['requested','under_review','confirmed'].includes(from_status)||!['under_review','confirmed','declined','cancelled'].includes(to_status)||!allowedNext('appointment',from_status).includes(to_status)||(asMember&&to_status!=='cancelled')||(to_status==='under_review'?!resources.some(p=>p.code===resource):resource!==null))invalid();
  try{
   return await tx(async({query:q})=>{
    await lockSchedule(q);
    const row=(await q('SELECT a.id,a.service_code,a.requested_at,a.status,f.member_id FROM oa_private.fixture_appointment_requests f JOIN public.oa_appointments a ON a.organization_id=f.organization_id AND a.id=f.appointment_id WHERE f.organization_id=$1 AND a.id=$2 FOR UPDATE OF a',[org,appointment_id])).rows[0];
    if(!row||(asMember&&row.member_id!==actor_id))fail('NOT_FOUND','Appointment unavailable');
    if(row.status!==from_status)conflict();
    const existing=(await q('SELECT id,status,starts_at,ends_at,provider_id FROM public.oa_resource_reservations WHERE organization_id=$1 AND appointment_id=$2 FOR UPDATE',[org,row.id])).rows[0];
    if(to_status==='under_review'){
     if(existing)conflict();
     const starts_at=instant(row.requested_at),pair=resources.find(p=>p.code===resource);
     const slots=await slotsFor(q,businessLocalTime(starts_at).slice(0,10),row.service_code);
     const selected=slots.find(s=>s.start_at===starts_at&&s.provider_id===pair.provider_id&&s.room_id===pair.room_id);
     if(!selected)conflict();
     await insertReservation({query:q,organization_id:org,appointment_id:row.id,provider_id:pair.provider_id,room_id:pair.room_id,starts_at,ends_at:selected.end_at,status:'under_review'});
     await q('UPDATE public.oa_appointments SET assigned_to=$3 WHERE organization_id=$1 AND id=$2',[org,row.id,pair.provider_id]);
    }else if(from_status!=='requested'){
     if(!existing||existing.status!==from_status)conflict();
     if(to_status==='confirmed'&&(await q('SELECT 1 FROM public.oa_team_members WHERE organization_id=$1 AND user_id=$2 AND active=false',[org,existing.provider_id])).rows.length)conflict();
     if(to_status==='confirmed'&&!requestWindow({requested_at:instant(existing.starts_at),now:new Date(now()).toISOString(),min_notice_minutes:0,max_days_ahead:31}).allowed)conflict();
     await transitionReservation({query:q,organization_id:org,reservation_id:existing.id,from_status,to_status});
    }else if(existing)conflict();
    await q('UPDATE public.oa_appointments SET status=$3 WHERE organization_id=$1 AND id=$2',[org,row.id,to_status]);
    await event(q,{appointment_id:row.id,actor_id,actor_type:asMember?'member':'staff',from_status,to_status});
    return {id:row.id,status:to_status};
   });
  }catch(e){if(e instanceof ReservationConflictError||e instanceof ReservationTransitionConflict||e?.code==='23P01')conflict();throw e;}
 }
 return Object.freeze({options,available,request,list,change,handoff,rescheduleSlots,reschedule,callbackSlots,bookCallback,reception,arrive});
}
