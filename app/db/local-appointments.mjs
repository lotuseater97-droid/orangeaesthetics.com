// Disposable scheduling composition. No live bookings, real provider roster, clinical notes or payments.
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
 Object.freeze({code:'demo_iv_visit',label:'Sample IV appointment',duration_minutes:60})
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
 const today=()=>businessLocalTime(now()).slice(0,10);
 const limitDate=()=>businessLocalTime(now()+30*86400000).slice(0,10);
 const bookingDate=date=>{
  const window=operatingWindow(date);
  if(date<today()||date>limitDate())invalid();
  return window;
 };
 const options=()=>({services:demoAppointmentServices(),today:today(),last_date:limitDate(),timezone:'America/Los_Angeles',resources:resources.map(({code,label})=>({code,label}))});
 async function slotsFor(q,date,code){
  const service=serviceFor(code);if(!service)invalid();
  const window=bookingDate(date);if(!window)return [];
  const rows=(await q("SELECT id,provider_id,room_id,starts_at,ends_at,status FROM public.oa_resource_reservations WHERE organization_id=$1 AND status IN ('under_review','confirmed') AND starts_at<$3 AND ends_at>$2",[org,window.window_start,window.window_end])).rows;
  return availableResourceSlots({...window,resources,duration_minutes:service.duration_minutes,step_minutes:30,appointments:rows.map(r=>({...r,start_at:instant(r.starts_at),end_at:instant(r.ends_at)})),closures:[],now:new Date(now()).toISOString(),min_notice_minutes:60,max_days_ahead:31,max_results:100});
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
 async function list(actor,{date}){
  staff(actor);operatingWindow(date);
  // View requested and allocated appointments on a clinic-local date, including cancelled history.
  const start=parseBusinessLocalTime(date+'T00:00'),next=new Date(date+'T00:00:00Z');next.setUTCDate(next.getUTCDate()+1);
  const end=parseBusinessLocalTime(next.toISOString().slice(0,10)+'T00:00');
  const rows=(await db.query("SELECT a.id,a.service_code,a.requested_at,a.status,m.username,r.provider_id,r.room_id,r.starts_at,r.ends_at FROM oa_private.fixture_appointment_requests f JOIN public.oa_appointments a ON a.organization_id=f.organization_id AND a.id=f.appointment_id JOIN oa_private.fixture_member_accounts m ON m.id=f.member_id LEFT JOIN public.oa_resource_reservations r ON r.organization_id=a.organization_id AND r.appointment_id=a.id WHERE f.organization_id=$1 AND a.requested_at>=$2 AND a.requested_at<$3 ORDER BY a.requested_at,a.id LIMIT 100",[org,start,end])).rows;
  return {...options(),date,records:rows.map(r=>({...projection({...r,resource:resources.find(p=>p.provider_id===r.provider_id&&p.room_id===r.room_id)?.code??null}),username:r.username})),limit:100,complete:rows.length<100};
 }
 async function change(actor,{appointment_id,from_status,to_status,resource=null},asMember=false){
  const actor_id=asMember?member(actor):staff(actor);
  if(!uuid.test(appointment_id??'')||!['requested','under_review','confirmed'].includes(from_status)||!['under_review','confirmed','declined','cancelled'].includes(to_status)||!allowedNext('appointment',from_status).includes(to_status)||(asMember&&to_status!=='cancelled')||(to_status==='under_review'?!resources.some(p=>p.code===resource):resource!==null))invalid();
  try{
   return await tx(async({query:q})=>{
    const row=(await q('SELECT a.id,a.service_code,a.requested_at,a.status,f.member_id FROM oa_private.fixture_appointment_requests f JOIN public.oa_appointments a ON a.organization_id=f.organization_id AND a.id=f.appointment_id WHERE f.organization_id=$1 AND a.id=$2 FOR UPDATE OF a',[org,appointment_id])).rows[0];
    if(!row||(asMember&&row.member_id!==actor_id))fail('NOT_FOUND','Appointment unavailable');
    if(row.status!==from_status)conflict();
    const existing=(await q('SELECT id,status,starts_at,ends_at FROM public.oa_resource_reservations WHERE organization_id=$1 AND appointment_id=$2 FOR UPDATE',[org,row.id])).rows[0];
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
     if(to_status==='confirmed'&&!requestWindow({requested_at:instant(existing.starts_at),now:new Date(now()).toISOString(),min_notice_minutes:0,max_days_ahead:31}).allowed)conflict();
     await transitionReservation({query:q,organization_id:org,reservation_id:existing.id,from_status,to_status});
    }else if(existing)conflict();
    await q('UPDATE public.oa_appointments SET status=$3 WHERE organization_id=$1 AND id=$2',[org,row.id,to_status]);
    await event(q,{appointment_id:row.id,actor_id,actor_type:asMember?'member':'staff',from_status,to_status});
    return {id:row.id,status:to_status};
   });
  }catch(e){if(e instanceof ReservationConflictError||e instanceof ReservationTransitionConflict||e?.code==='23P01')conflict();throw e;}
 }
 return Object.freeze({options,available,request,list,change});
}
