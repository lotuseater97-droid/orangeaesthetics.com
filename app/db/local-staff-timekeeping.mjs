// Disposable synthetic staff timekeeping. No real personnel, tax or wage disbursement.
import {createHash} from 'node:crypto';
import {isDisposablePostgres} from './local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from '../lib/postgres-transaction-runner.mjs';
import {BusinessError} from '../lib/business-api.mjs';
import {syntheticIds as ids} from '../lib/synthetic-business-store.mjs';
import {validateStaffClock,standardClockActions,previewStandardWeek} from '../lib/standard-ca-payroll-preview.mjs';
import {requestClockCorrection,reviewClockCorrection,applyClockCorrection,applyMissingBreak,replaceClockTimestamp,removeRecordedBreak} from '../lib/staff-clock-corrections.mjs';
import {addPayRate} from '../lib/staff-pay-rates.mjs';
const roles=['manager','clinician','ma'],staffIds=roles.map(r=>ids[r]);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,message)=>{throw new BusinessError(code,message);};
const actorRole=a=>a?.organization_id===ids.org&&a.active===true&&a.mfaVerified===true&&['owner',...roles].includes(a.role)&&a.user_id===ids[a.role];
const guard=(a,owner=false)=>{if(!actorRole(a)||(owner?a.role!=='owner':!roles.includes(a.role)))fail('FORBIDDEN','Verified synthetic workforce role required');};
const clean=x=>typeof x==='string'&&x.trim().length>0&&x.length<=240;
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const empty=id=>({staff_id:id,revision:0,events:[],corrections:[],rates:[]});
const sortEvents=events=>events.sort((a,b)=>Date.parse(a.instant)-Date.parse(b.instant));
const wrap=work=>{try{return work();}catch(e){fail('CONFLICT',e.message);}};
export function createLocalStaffTimekeeping({db,now=()=>Date.now()}={}){
 if(!isDisposablePostgres(db)||typeof now!=='function')throw TypeError('Disposable staff clock required');
 const tx=createPostgresTransactionRunner({pool:db.pool}),stamp=()=>new Date(now()).toISOString();
 const read=async(q,id)=>(await q('SELECT * FROM oa_private.fixture_staff_clock_states WHERE staff_id=$1',[id])).rows[0]??empty(id);
 async function change(actor,id,request_id,kind,payload,work){
  if(!staffIds.includes(id)||!uuid.test(request_id??''))fail('VALIDATION','Invalid synthetic staff action');
  const fingerprint=digest([kind,id,actor.user_id,payload]);
  return tx(async({query:q})=>{
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['oa-time-action:'+request_id]);
   await q('INSERT INTO oa_private.fixture_staff_clock_states(staff_id) VALUES($1) ON CONFLICT DO NOTHING',[id]);
   const state=(await q('SELECT * FROM oa_private.fixture_staff_clock_states WHERE staff_id=$1 FOR UPDATE',[id])).rows[0];
   const prior=(await q('SELECT * FROM oa_private.fixture_staff_clock_actions WHERE request_id=$1',[request_id])).rows[0];
   if(prior){if(prior.fingerprint!==fingerprint||prior.staff_id!==id)fail('CONFLICT','Staff action identity mismatch');return prior.evidence.result;}
   if(state.events.length>=20000||state.corrections.length>=1000||state.rates.length>=1000)fail('CONFLICT','Disposable history limit reached');
   const at=stamp(),next=work(state,at);
   const revision=state.revision+1,result={...next.result,staff_id:id,revision,mode:'synthetic_test'};
   await q('UPDATE oa_private.fixture_staff_clock_states SET revision=$2,events=$3::jsonb,corrections=$4::jsonb,rates=$5::jsonb WHERE staff_id=$1',[id,revision,JSON.stringify(next.events??state.events),JSON.stringify(next.corrections??state.corrections),JSON.stringify(next.rates??state.rates)]);
   await q('INSERT INTO oa_private.fixture_staff_clock_actions(request_id,staff_id,revision,actor_id,kind,fingerprint,evidence,occurred_at) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8)',[request_id,id,revision,actor.user_id,kind,fingerprint,JSON.stringify({payload,result}),at]);
   return result;
  });
 }
 async function clock(actor,{action,request_id,off_duty_reviewed=false}={}){
  guard(actor);
  if(!standardClockActions.includes(action)||typeof off_duty_reviewed!=='boolean'||action==='break-start'&&off_duty_reviewed!==true||action!=='break-start'&&off_duty_reviewed!==false)fail('VALIDATION','Valid clock action and explicit off-duty meal confirmation required');
  return change(actor,actor.user_id,request_id,'clock',{action,off_duty_reviewed},(s,at)=>{
   const event={staff_id:actor.user_id,action,instant:at,request_id,...(action==='break-start'?{off_duty_reviewed:true}:{})};
   const events=[...s.events,event],v=wrap(()=>validateStaffClock(events,actor.user_id));
   return {events,result:{event,status:v.status}};
  });
 }
 async function requestCorrection(actor,{request_id,date,kind,reason}={}){
  guard(actor);if(!clean(reason)||!['missed-in','missed-out','break','other'].includes(kind))fail('VALIDATION','Correction kind and reason required');
  return change(actor,actor.user_id,request_id,'correction_request',{date,kind,reason},(s,at)=>{
   const rec=wrap(()=>requestClockCorrection([],actor.user_id,{date,kind,reason}))[0];rec.id=request_id;rec.requested_at=at;
   return {corrections:[...s.corrections,rec],result:{correction:rec}};
  });
 }
 async function decideCorrection(actor,{staff_id,request_id,correction_id,decision,note,operation=null,instant=null,start=null,end=null,original=null,replacement=null}={}){
  guard(actor,true);if(!uuid.test(correction_id??'')||!clean(note)||!['rejected','accepted-for-correction'].includes(decision))fail('VALIDATION','Explicit correction decision required');
  const values=[instant,start,end,original,replacement].filter(v=>v!==null);if(values.some(v=>typeof v!=='string'||!Number.isFinite(Date.parse(v))||Date.parse(v)>now()))fail('VALIDATION','Correction timestamps must be historical');
  return change(actor,staff_id,request_id,'correction_decision',{correction_id,decision,note,operation,instant,start,end,original,replacement},s=>{
   let records=wrap(()=>reviewClockCorrection(s.corrections,correction_id,decision,note));
   if(decision==='rejected'){if(operation!==null||values.length)fail('VALIDATION','Rejected request cannot edit time');return {corrections:records,result:{status:'rejected',correction_id}};}
   const core=s.events.filter(e=>!e.action.startsWith('rest-')),rest=s.events.filter(e=>e.action.startsWith('rest-'));
   let corrected;
   if(operation==='insert-punch'&&instant&&values.length===1){const request=records.find(r=>r.id===correction_id);corrected=wrap(()=>applyClockCorrection(records,core,correction_id,request.kind==='missed-in'?'in':'out',instant,note));}
   else if(operation==='insert-meal'&&start&&end&&values.length===2)corrected=wrap(()=>applyMissingBreak(records,core,correction_id,start,end,note));
   else if(operation==='replace-punch'&&original&&replacement&&values.length===2)corrected=wrap(()=>replaceClockTimestamp(records,core,correction_id,original,replacement,note));
   else if(operation==='remove-meal'&&start&&values.length===1)corrected=wrap(()=>removeRecordedBreak(records,core,correction_id,start,note));
   else fail('VALIDATION','Supported correction operation and timestamps required');
   // Existing helpers retain original/replacement evidence; paid-rest events are never silently deducted.
   const events=sortEvents([...corrected.events,...rest]);wrap(()=>validateStaffClock(events,staff_id));
   return {events,corrections:corrected.records,result:{status:'applied',correction_id}};
  });
 }
 async function rate(actor,{staff_id,request_id,effective_date,hourly_cents,reason}={}){
  guard(actor,true);if(!clean(reason)||!Number.isSafeInteger(hourly_cents)||hourly_cents<1||hourly_cents>100000)fail('VALIDATION','Synthetic hourly rate required');
  return change(actor,staff_id,request_id,'rate',{effective_date,hourly_cents,reason},s=>{
   const rates=wrap(()=>addPayRate(s.rates,staff_id,effective_date,hourly_cents,reason));
   return {rates,result:{rate:rates.at(-1)}};
  });
 }
 const project=s=>({staff_id:s.staff_id,revision:s.revision,...validateStaffClock(s.events,s.staff_id),events:s.events,corrections:s.corrections,rates:s.rates});
 async function own(actor){guard(actor);return {clock:project(await read(db.query,actor.user_id)),mode:'synthetic_test'};}
 async function owner(actor){guard(actor,true);return {records:await Promise.all(staffIds.map(id=>read(db.query,id).then(project))),mode:'synthetic_test'};}
 async function preview(actor,{staff_id,week_start}={}){
  if(actor?.role==='owner')guard(actor,true);else{guard(actor);if(staff_id!==actor.user_id)fail('FORBIDDEN','Own time only');}
  if(!staffIds.includes(staff_id))fail('VALIDATION','Invalid synthetic employee');
  const s=await read(db.query,staff_id);return {...wrap(()=>previewStandardWeek({staff_id,events:s.events,rates:s.rates,week_start})),revision:s.revision,mode:'synthetic_test'};
 }
 return Object.freeze({clock,requestCorrection,decideCorrection,rate,own,owner,preview});
}
