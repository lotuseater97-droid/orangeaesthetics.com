// Shared callback workflow; only server-owned schema/identity policy selects an adapter.
import {BusinessError} from './business-api.mjs';
import {createPostgresTransactionRunner} from './postgres-transaction-runner.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const services=Object.freeze([
 ['injectables','Injectables'],['skin_rejuvenation','Skin rejuvenation'],['laser','Laser'],['iv_wellness','IV wellness'],['membership','Membership'],['other_consultation','Other consultation']
].map(([code,label])=>Object.freeze({code,label})));
const fail=(code,message)=>{throw new BusinessError(code,message);};
const view=r=>({id:r.id,service_code:r.service_code,callback_phone:r.callback_phone,status:r.status,created_at:r.created_at.toISOString()});
const mappings=Object.freeze({
 disposable:Object.freeze({requests:'oa_private.fixture_service_requests',events:'oa_private.fixture_service_request_events',members:'oa_private.fixture_member_accounts',name:'a.username',memberKey:'a.id',links:'oa_private.fixture_callback_appointments',appointments:'oa_private.fixture_appointment_requests'}),
 hosted:Object.freeze({requests:'oa_private.service_requests',events:'oa_private.service_request_events',members:'oa_private.callback_member_directory',name:'a.display_name',memberKey:'a.member_id',links:'oa_private.callback_appointments',appointments:'oa_private.appointment_requests'})
});
const validHostedPhone=value=>typeof value==='string'&&value.length>=7&&value.length<=35&&/^[+0-9(). -]+$/.test(value)&&value.replace(/[^0-9]/g,'').length>=7&&value.replace(/[^0-9]/g,'').length<=15;
export function createServiceRequestWorkflow({db,organizationId:org,mode,now=()=>Date.now(),allowSyntheticPublicIntake=false}={}){
 if(typeof allowSyntheticPublicIntake!=='boolean'||!Object.hasOwn(mappings,mode)||!uuid.test(org??'')||typeof db?.query!=='function'||typeof now!=='function')throw TypeError('Explicit server callback adapters required');
 const tables=mappings[mode],local=mode==='disposable';
 const base=actor=>actor?.active===true&&actor.organization_id===org&&uuid.test(actor.user_id??'');
 function member(actor){if(!base(actor)||actor.role!=='member'||(local?actor.localMember!==true:actor.hostedMember!==true))fail('FORBIDDEN','Registered member required');return actor.user_id;}
 function staff(actor){if(!base(actor)||actor.mfaVerified!==true||!(local?['owner','manager']:['owner','manager','receptionist']).includes(actor.role))fail('FORBIDDEN','Verified callback staff required');return actor.user_id;}
 async function lockMember(q,id){
  if(local)return !!(await q('SELECT id FROM oa_private.fixture_member_accounts WHERE id=$1 FOR UPDATE',[id])).rows[0];
  await q('SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))',['oa-member-callback:'+org+':'+id]);
  return !!(await q('SELECT member_id FROM oa_private.callback_member_directory WHERE organization_id=$1 AND member_id=$2 AND active AND status=\'active\'',[org,id])).rows[0];
 }
 async function recheckStaff(q,id){
  if(!local&&!(await q("SELECT user_id FROM oa_private.callback_staff_directory WHERE organization_id=$1 AND user_id=$2 AND role IN ('owner','manager','receptionist')",[org,id])).rows[0])fail('FORBIDDEN','Staff access changed');
 }
 const tx=createPostgresTransactionRunner({pool:db.pool});
 const stamp=()=>new Date(now()).toISOString(),guestAttempts=[];
 async function event(q,id,actor,type,from,to){
  await q(`INSERT INTO ${tables.events}(organization_id,service_request_id,actor_id,actor_type,from_status,to_status,occurred_at) VALUES($1,$2,$3,$4,$5,$6,$7)`,[org,id,actor,type,from,to,stamp()]);
 }
 async function request(actor,{service_code,callback_phone,request_id}){
  const id=member(actor);
  if(!services.some(s=>s.code===service_code)||!(local?typeof callback_phone==='string'&&/^202-555-01[0-9]{2}$/.test(callback_phone):validHostedPhone(callback_phone))||typeof request_id!=='string'||!uuid.test(request_id))fail('VALIDATION','Select a service and valid callback number');
  return tx(async({query:q})=>{
   if(!await lockMember(q,id))fail('UNAUTHENTICATED','Account unavailable');
   const existing=(await q(`SELECT * FROM ${tables.requests} WHERE organization_id=$1 AND member_id=$2 AND request_id=$3`,[org,id,request_id])).rows[0];
   if(existing){if(existing.service_code!==service_code||existing.callback_phone!==callback_phone)fail('CONFLICT','Request already used');return view(existing);}
   const duplicate=(await q(`SELECT * FROM ${tables.requests} WHERE organization_id=$1 AND member_id=$2 AND service_code=$3 AND status IN ('new','contacted')`,[org,id,service_code])).rows[0];
   if(duplicate){if(duplicate.callback_phone!==callback_phone)fail('CONFLICT','Open request already exists; contact staff to change callback number');return view(duplicate);}
   const count=(await q(`SELECT count(*)::int AS n FROM ${tables.requests} WHERE organization_id=$1 AND member_id=$2 AND status IN ('new','contacted')`,[org,id])).rows[0].n;
   if(count>=5)fail('RATE_LIMIT','Too many open requests');
   const row=(await q(`INSERT INTO ${tables.requests}(organization_id,member_id,request_id,service_code,callback_phone,created_at) VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,[org,id,request_id,service_code,callback_phone,stamp()])).rows[0];
   await event(q,row.id,id,'member',null,'new');return view(row);
  });
 }
 // Identical real-form contract, but accepts prescribed fictional data only.
 // Never return a customer/request identifier or indicate whether an account exists.
 async function guestRequest({name,email,phone,service,website}){
  if(!local&&!allowSyntheticPublicIntake)fail('FORBIDDEN','Public hosted intake is disabled');
  if(typeof website!=='string')fail('VALIDATION','Invalid guest fields');
  if(website)return;
  const serviceCode=services.find(s=>s.label===service)?.code;
  if(typeof name!=='string'||!/^Demo Customer [A-Za-z0-9-]{1,32}$/.test(name)||typeof email!=='string'||!/^demo-[a-z0-9-]{3,48}@example\.invalid$/.test(email)||typeof phone!=='string'||!/^202-555-01[0-9]{2}$/.test(phone)||!serviceCode)fail('VALIDATION','Invented contact details and a known service required');
  const at=now();
  while(guestAttempts.length&&guestAttempts[0]<=at-60000)guestAttempts.shift();
  if(guestAttempts.length>=60)fail('RATE_LIMIT','Too many disposable requests');
  guestAttempts.push(at);
  await tx(async({query:q})=>{
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))',['oa-demo-guest-callback:'+org]);
   const old=(await q(`SELECT id FROM ${tables.requests} WHERE organization_id=$1 AND member_id IS NULL AND guest_name=$2 AND guest_email=$3 AND callback_phone=$4 AND service_code=$5 AND status IN ('new','contacted')`,[org,name,email,phone,serviceCode])).rows[0];
   if(old)return;
   const count=(await q(`SELECT count(*)::int AS n FROM ${tables.requests} WHERE organization_id=$1 AND member_id IS NULL AND status IN ('new','contacted')`,[org])).rows[0].n;
   if(count>=100)fail('RATE_LIMIT','Disposable callback queue is full');
   let row;
   if(local){
    row=(await q(`INSERT INTO ${tables.requests}(organization_id,member_id,guest_name,guest_email,request_id,service_code,callback_phone,created_at) VALUES($1,NULL,$2,$3,gen_random_uuid(),$4,$5,$6) RETURNING id`,[org,name,email,serviceCode,phone,stamp()])).rows[0];
   }else{
    // One new unverified administrative contact per accepted request, not an identity match.
    // Transaction and clinic lock prevent orphan contacts on failure or open-request replay.
    const contact=(await q('INSERT INTO public.oa_contacts(organization_id,display_name,email,phone) VALUES($1,$2,$3,$4) RETURNING id',[org,name,email,phone])).rows[0];
    row=(await q(`INSERT INTO ${tables.requests}(organization_id,member_id,guest_name,guest_email,guest_contact_id,request_id,service_code,callback_phone,created_at) VALUES($1,NULL,$2,$3,$4,gen_random_uuid(),$5,$6,$7) RETURNING id`,[org,name,email,contact.id,serviceCode,phone,stamp()])).rows[0];
   }
   await event(q,row.id,row.id,'guest',null,'new');
   // Durable held intent for the existing staff-review template; no recipient or send path.
   if(!local)await q('INSERT INTO oa_private.callback_notification_outbox(organization_id,service_request_id,created_at) VALUES($1,$2,$3)',[org,row.id,stamp()]);
  });
 }
 async function own(actor){
  const id=member(actor),rows=(await db.query(`SELECT * FROM ${tables.requests} WHERE organization_id=$1 AND member_id=$2 ORDER BY created_at DESC,id LIMIT 50`,[org,id])).rows;
  return {services,records:rows.map(view),booking:'disabled',limit:50};
 }
 async function summary(actor){
  staff(actor);
  // Count the entire active queue, not just the first 100 displayed records. No contact details.
  const row=(await db.query(`SELECT count(*) FILTER (WHERE status='new')::int AS awaiting, count(*) FILTER (WHERE status='contacted')::int AS contacted FROM ${tables.requests} WHERE organization_id=$1 AND status IN ('new','contacted')`,[org])).rows[0];
  return {awaiting:row.awaiting,contacted:row.contacted};
 }
 async function queue(actor,{status='all',offset=0,search=''}={}){
  staff(actor);
  if(!['all','new','contacted','closed'].includes(status)||!Number.isSafeInteger(offset)||offset<0||offset>100000||typeof search!=='string'||search.length>80||/[^ -~]/.test(search))fail('VALIDATION','Invalid callback queue filters');
  search=search.trim().toLowerCase();
  const rows=(await db.query(`SELECT r.*,COALESCE(${tables.name},r.guest_name) AS username,COALESCE(l.appointment_id,f.appointment_id) AS appointment_id,p.status AS appointment_status,p.requested_at AS appointment_at FROM ${tables.requests} r LEFT JOIN ${tables.members} a ON ${tables.memberKey}=r.member_id LEFT JOIN ${tables.links} l ON l.organization_id=r.organization_id AND l.service_request_id=r.id LEFT JOIN ${tables.appointments} f ON f.organization_id=r.organization_id AND f.guest_service_request_id=r.id LEFT JOIN public.oa_appointments p ON p.organization_id=r.organization_id AND p.id=COALESCE(l.appointment_id,f.appointment_id) WHERE r.organization_id=$1 AND ($2='all' OR r.status=$2) AND ($3='' OR strpos(lower(COALESCE(${tables.name},r.guest_name,'')),$3)>0 OR strpos(COALESCE(r.guest_email,''),$3)>0 OR strpos(r.callback_phone,$3)>0 OR strpos(r.id::text,$3)>0) ORDER BY CASE r.status WHEN 'new' THEN 0 WHEN 'contacted' THEN 1 ELSE 2 END,r.created_at,r.id LIMIT 101 OFFSET $4`,[org,status,search,offset])).rows;
  return {services,summary:await summary(actor),status,search,offset,next_offset:rows.length>100?offset+100:null,records:rows.slice(0,100).map(r=>({...view(r),username:r.username,source:r.member_id?'member':'public_guest',email:r.guest_email??null,appointment_id:r.appointment_id??null,appointment_status:r.appointment_status??null,appointment_at:r.appointment_at?.toISOString()??null})),limit:100};
 }
 async function change(actor,{id,from_status,to_status}){
  const actorId=staff(actor);
  if(typeof id!=='string'||!uuid.test(id)||!((from_status==='new'&&['contacted','closed'].includes(to_status))||(from_status==='contacted'&&to_status==='closed')))fail('VALIDATION','Invalid request transition');
  return tx(async({query:q})=>{
   await recheckStaff(q,actorId);
   const row=(await q(`UPDATE ${tables.requests} SET status=$4 WHERE organization_id=$1 AND id=$2 AND status=$3 RETURNING *`,[org,id,from_status,to_status])).rows[0];
   if(!row)fail('CONFLICT','Request changed or unavailable');
   await event(q,id,actorId,'staff',from_status,to_status);return view(row);
  });
 }
 return Object.freeze({request,...((local||allowSyntheticPublicIntake)?{guestRequest}:{}),own,queue,summary,change});
}
