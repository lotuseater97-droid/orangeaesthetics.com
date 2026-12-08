// Callback requests only. Disposable data, not appointments, medical records or marketing consent.
import {isDisposablePostgres} from './local-postgres-fixture.mjs';
import {syntheticIds as ids} from '../lib/synthetic-business-store.mjs';
import {BusinessError} from '../lib/business-api.mjs';
import {createPostgresTransactionRunner} from '../lib/postgres-transaction-runner.mjs';
const org=ids.org;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const services=Object.freeze([
 ['injectables','Injectables'],['skin_rejuvenation','Skin rejuvenation'],['laser','Laser'],['iv_wellness','IV wellness'],['membership','Membership'],['other_consultation','Other consultation']
].map(([code,label])=>Object.freeze({code,label})));
const fail=(code,message)=>{throw new BusinessError(code,message);};
const base=actor=>actor?.active===true&&actor.organization_id===org&&uuid.test(actor.user_id??'');
function member(actor){if(!base(actor)||actor.role!=='member'||actor.localMember!==true)fail('FORBIDDEN','Registered demo member required');return actor.user_id;}
function staff(actor){if(!base(actor)||actor.mfaVerified!==true||!['owner','manager'].includes(actor.role))fail('FORBIDDEN','Verified demo manager required');return actor.user_id;}
const view=r=>({id:r.id,service_code:r.service_code,callback_phone:r.callback_phone,status:r.status,created_at:r.created_at.toISOString()});
export function createLocalServiceRequests({db,now=()=>Date.now()}={}){
 if(!isDisposablePostgres(db)||typeof now!=='function')throw TypeError('Verified disposable fixture required');
 const tx=createPostgresTransactionRunner({pool:db.pool});
 const stamp=()=>new Date(now()).toISOString();
 async function event(q,id,actor,type,from,to){
  await q('INSERT INTO oa_private.fixture_service_request_events(organization_id,service_request_id,actor_id,actor_type,from_status,to_status,occurred_at) VALUES($1,$2,$3,$4,$5,$6,$7)',[org,id,actor,type,from,to,stamp()]);
 }
 async function request(actor,{service_code,callback_phone,request_id}){
  const id=member(actor);
  if(!services.some(s=>s.code===service_code)||typeof callback_phone!=='string'||!/^202-555-01[0-9]{2}$/.test(callback_phone)||typeof request_id!=='string'||!uuid.test(request_id))fail('VALIDATION','Select a service and an invented callback number');
  return tx(async({query:q})=>{
   if(!(await q('SELECT id FROM oa_private.fixture_member_accounts WHERE id=$1 FOR UPDATE',[id])).rows[0])fail('UNAUTHENTICATED','Demo account unavailable');
   const existing=(await q('SELECT * FROM oa_private.fixture_service_requests WHERE organization_id=$1 AND member_id=$2 AND request_id=$3',[org,id,request_id])).rows[0];
   if(existing){if(existing.service_code!==service_code||existing.callback_phone!==callback_phone)fail('CONFLICT','Request already used');return view(existing);}
   const duplicate=(await q("SELECT * FROM oa_private.fixture_service_requests WHERE organization_id=$1 AND member_id=$2 AND service_code=$3 AND status IN ('new','contacted')",[org,id,service_code])).rows[0];
   if(duplicate){if(duplicate.callback_phone!==callback_phone)fail('CONFLICT','Open request already exists; contact staff to change callback number');return view(duplicate);}
   const count=(await q("SELECT count(*)::int AS n FROM oa_private.fixture_service_requests WHERE organization_id=$1 AND member_id=$2 AND status IN ('new','contacted')",[org,id])).rows[0].n;
   if(count>=5)fail('RATE_LIMIT','Too many open requests');
   const row=(await q('INSERT INTO oa_private.fixture_service_requests(organization_id,member_id,request_id,service_code,callback_phone,created_at) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',[org,id,request_id,service_code,callback_phone,stamp()])).rows[0];
   await event(q,row.id,id,'member',null,'new');return view(row);
  });
 }
 async function own(actor){
  const id=member(actor),rows=(await db.query('SELECT * FROM oa_private.fixture_service_requests WHERE organization_id=$1 AND member_id=$2 ORDER BY created_at DESC,id LIMIT 50',[org,id])).rows;
  return {services,records:rows.map(view),booking:'disabled',limit:50};
 }
 async function queue(actor){
  staff(actor);
  const rows=(await db.query("SELECT r.*,a.username,l.appointment_id,p.status AS appointment_status,p.requested_at AS appointment_at FROM oa_private.fixture_service_requests r JOIN oa_private.fixture_member_accounts a ON a.id=r.member_id LEFT JOIN oa_private.fixture_callback_appointments l ON l.organization_id=r.organization_id AND l.service_request_id=r.id LEFT JOIN public.oa_appointments p ON p.organization_id=l.organization_id AND p.id=l.appointment_id WHERE r.organization_id=$1 ORDER BY CASE r.status WHEN 'new' THEN 0 WHEN 'contacted' THEN 1 ELSE 2 END,r.created_at,r.id LIMIT 100",[org])).rows;
  return {services,records:rows.map(r=>({...view(r),username:r.username,appointment_id:r.appointment_id??null,appointment_status:r.appointment_status??null,appointment_at:r.appointment_at?.toISOString()??null})),limit:100};
 }
 async function change(actor,{id,from_status,to_status}){
  const actorId=staff(actor);
  if(typeof id!=='string'||!uuid.test(id)||!((from_status==='new'&&['contacted','closed'].includes(to_status))||(from_status==='contacted'&&to_status==='closed')))fail('VALIDATION','Invalid request transition');
  return tx(async({query:q})=>{
   const row=(await q('UPDATE oa_private.fixture_service_requests SET status=$4 WHERE organization_id=$1 AND id=$2 AND status=$3 RETURNING *',[org,id,from_status,to_status])).rows[0];
   if(!row)fail('CONFLICT','Request changed or unavailable');
   await event(q,id,actorId,'staff',from_status,to_status);return view(row);
  });
 }
 return Object.freeze({request,own,queue,change});
}
