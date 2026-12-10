// Canonical hosted adaptation of existing staff clock/correction/rate operations.
// Same verified policy helpers; no employee classification or payroll payment authority.
import {createHash} from 'node:crypto';
import {createPostgresTransactionRunner} from './postgres-transaction-runner.mjs';
import {BusinessError} from './business-api.mjs';
import {validateStaffClock,standardClockActions,previewStandardWeek} from './standard-ca-payroll-preview.mjs';
import {requestClockCorrection,reviewClockCorrection,applyClockCorrection,applyMissingBreak,replaceClockTimestamp,removeRecordedBreak} from './staff-clock-corrections.mjs';
import {addPayRate,correctPayRate} from './staff-pay-rates.mjs';
import {businessLocalTime} from './business-local-time.mjs';
const roles=['manager','clinician','ma'];
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,message)=>{throw new BusinessError(code,message);};
const clean=x=>typeof x==='string'&&x.trim().length>0&&x.length<=240;
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const empty=id=>({staff_id:id,revision:0,events:[],corrections:[],rates:[]});
const sortEvents=events=>events.sort((a,b)=>Date.parse(a.instant)-Date.parse(b.instant));
const wrap=work=>{try{return work();}catch(e){fail('CONFLICT',e.message);}};
export function createHostedStaffTimekeeping({pool,organizationId:org,now=Date.now}={}){
 if(!uuid.test(org??'')||typeof pool?.query!=='function'||typeof pool?.connect!=='function'||typeof now!=='function')throw TypeError('Dedicated workforce time database required');
 const tx=createPostgresTransactionRunner({pool}),stamp=()=>new Date(now()).toISOString();
 function guard(a,owner=false){
  if(a?.organization_id!==org||a.active!==true||a.mfaVerified!==true||!uuid.test(a.user_id??'')||(owner?a.role!=='owner':!roles.includes(a.role)))fail('FORBIDDEN','Verified workforce role required');
 }
 async function authorize(q,a,owner=false){
  guard(a,owner);
  const row=(await q('SELECT role FROM oa_private.callback_staff_directory WHERE organization_id=$1 AND user_id=$2',[org,a.user_id])).rows[0];
  if(row?.role!==a.role)fail('FORBIDDEN','Staff access changed');
 }
 async function profile(q,id){
  if(!uuid.test(id??''))fail('VALIDATION','Valid staff identifier required');
  const row=(await q('SELECT staff_id,active,workweek_policy FROM oa_private.time_staff_directory WHERE organization_id=$1 AND staff_id=$2',[org,id])).rows[0];
  if(!row||row.workweek_policy!=='standard_hourly_pacific_monday')fail('FORBIDDEN','Reviewed standard hourly profile required');
  return row;
 }
 const read=async(q,id)=>(await q('SELECT staff_id,revision,events,corrections,rates FROM oa_private.staff_time_states WHERE organization_id=$1 AND staff_id=$2',[org,id])).rows[0]??empty(id);
 async function change(actor,id,request_id,kind,payload,work){
  if(!uuid.test(id??'')||!uuid.test(request_id??''))fail('VALIDATION','Valid staff action identity required');
  const fingerprint=digest([org,kind,id,actor.user_id,payload]);
  return tx(async({query:q})=>{
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))',['oa-hosted-time:'+org+':'+request_id]);
   await authorize(q,actor,actor.role==='owner');const target=await profile(q,id);
   if(actor.role!=='owner'&&(id!==actor.user_id||!target.active))fail('FORBIDDEN','Own active employee record required');
   await q('INSERT INTO oa_private.staff_time_states(organization_id,staff_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[org,id]);
   const state=(await q('SELECT staff_id,revision,events,corrections,rates FROM oa_private.staff_time_states WHERE organization_id=$1 AND staff_id=$2 FOR UPDATE',[org,id])).rows[0];
   await authorize(q,actor,actor.role==='owner');
   const prior=(await q('SELECT staff_id,fingerprint,evidence FROM oa_private.staff_time_actions WHERE organization_id=$1 AND request_id=$2',[org,request_id])).rows[0];
   if(prior){if(prior.fingerprint!==fingerprint||prior.staff_id!==id)fail('CONFLICT','Staff action identity mismatch');return prior.evidence.result;}
   if(kind==='offboard_correction_request'&&(await profile(q,id)).active)fail('CONFLICT','Inactive employee required');
   if(state.events.length>=20000||state.corrections.length>=1000||state.rates.length>=1000)fail('CONFLICT','Retained history limit requires review');
   const at=stamp(),next=work(state,at),revision=state.revision+1,result={...next.result,staff_id:id,revision,mode:'hosted_candidate'};
   await q('UPDATE oa_private.staff_time_states SET revision=$3,events=$4::jsonb,corrections=$5::jsonb,rates=$6::jsonb WHERE organization_id=$1 AND staff_id=$2',[org,id,revision,JSON.stringify(next.events??state.events),JSON.stringify(next.corrections??state.corrections),JSON.stringify(next.rates??state.rates)]);
   await q('INSERT INTO oa_private.staff_time_actions(organization_id,request_id,staff_id,revision,actor_id,kind,fingerprint,evidence,occurred_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9)',[org,request_id,id,revision,actor.user_id,kind,fingerprint,JSON.stringify({payload,result}),at]);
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
  guard(actor);if(!clean(reason)||!['missed-in','missed-out','break','rest','other'].includes(kind))fail('VALIDATION','Correction kind and reason required');
  return change(actor,actor.user_id,request_id,'correction_request',{date,kind,reason},(s,at)=>{
   const rec=wrap(()=>requestClockCorrection([],actor.user_id,{date,kind,reason}))[0];rec.id=request_id;rec.requested_at=at;
   return {corrections:[...s.corrections,rec],result:{correction:rec}};
  });
 }
 async function offboardCorrectionRequest(actor,{staff_id,request_id,date,kind,reason,reviewed}={}){
  guard(actor,true);
  if(!clean(reason)||!['missed-in','missed-out','break','rest','other'].includes(kind)||reviewed!==true||typeof date!=='string'||date>businessLocalTime(now()).slice(0,10))fail('VALIDATION','Reviewed historical correction evidence required');
  return change(actor,staff_id,request_id,'offboard_correction_request',{date,kind,reason,reviewed},(s,at)=>{
   const rec=wrap(()=>requestClockCorrection([],staff_id,{date,kind,reason}))[0];rec.id=request_id;rec.requested_at=at;rec.requested_by=actor.user_id;rec.source='owner_offboarded_staff';
   return {corrections:[...s.corrections,rec],result:{correction:rec}};
  });
 }
 async function decideCorrection(actor,{staff_id,request_id,correction_id,decision,note,operation=null,instant=null,start=null,end=null,original=null,replacement=null}={}){
  guard(actor,true);if(!uuid.test(correction_id??'')||!clean(note)||!['rejected','accepted-for-correction'].includes(decision))fail('VALIDATION','Explicit correction decision required');
  const values=[instant,start,end,original,replacement].filter(v=>v!==null);if(values.some(v=>typeof v!=='string'||!Number.isFinite(Date.parse(v))||Date.parse(v)>now()))fail('VALIDATION','Correction timestamps must be historical');
  return change(actor,staff_id,request_id,'correction_decision',{correction_id,decision,note,operation,instant,start,end,original,replacement},s=>{
   let records=wrap(()=>reviewClockCorrection(s.corrections,correction_id,decision,note));
   if(decision==='rejected'){if(operation!==null||values.length)fail('VALIDATION','Rejected request cannot edit time');return {corrections:records,result:{status:'rejected',correction_id}};}
   if(['insert-rest','remove-rest','replace-rest'].includes(operation)){
    const req=records.find(r=>r.id===correction_id);
    if(req?.kind!=='rest'||!((operation==='insert-rest'&&start&&end&&values.length===2)||(operation==='remove-rest'&&start&&values.length===1)||(operation==='replace-rest'&&original&&start&&end&&values.length===3)))fail('VALIDATION','Reviewed paid-rest request and exact timestamps required');
    const before=wrap(()=>validateStaffClock(s.events,staff_id)),removed=[],inserted=[];
    const closed=(a,b)=>before.sessions.some(session=>a>session.start&&b<session.end);
    const sameDate=t=>businessLocalTime(t).slice(0,10)===req.date;
    if(operation!=='insert-rest'){
     const old=operation==='replace-rest'?original:start,index=s.events.findIndex(e=>e.action==='rest-start'&&e.instant===old);
     const a=s.events[index],b=s.events[index+1];
     if(index<0||b?.action!=='rest-end'||!sameDate(a.instant)||!sameDate(b.instant)||!closed(Date.parse(a.instant),Date.parse(b.instant)))fail('CONFLICT','Completed paid-rest pair on the requested workday required');
     removed.push(a,b);
    }
    if(operation!=='remove-rest'){
     const a=Date.parse(start),b=Date.parse(end);
     if(b<=a||!sameDate(a)||!sameDate(b)||!closed(a,b))fail('CONFLICT','Paid rest must remain within a completed shift on the requested workday');
     inserted.push({staff_id,action:'rest-start',instant:new Date(a).toISOString(),correction_id},{staff_id,action:'rest-end',instant:new Date(b).toISOString(),correction_id});
    }
    const events=sortEvents([...s.events.filter(e=>!removed.includes(e)),...inserted]);
    const after=wrap(()=>validateStaffClock(events,staff_id));
    if(before.status!==after.status||JSON.stringify(before.completed)!==JSON.stringify(after.completed))fail('CONFLICT','Paid rest correction cannot change paid hours or active clock status');
    records=records.map(r=>r.id===correction_id?{...r,status:'applied',application_note:note.trim(),removed_rest:removed,inserted_rest:inserted}:r);
    return {events,corrections:records,result:{status:'applied',correction_id,paid_hours_changed:false}};
   }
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
  guard(actor,true);if(!clean(reason)||!Number.isSafeInteger(hourly_cents)||hourly_cents<1||hourly_cents>100000)fail('VALIDATION','Valid hourly rate required');
  return change(actor,staff_id,request_id,'rate',{effective_date,hourly_cents,reason},s=>{
   const rates=wrap(()=>addPayRate(s.rates,staff_id,effective_date,hourly_cents,reason));
   return {rates,result:{rate:rates.at(-1)}};
  });
 }
 async function rateCorrection(actor,{staff_id,request_id,effective_date,expected_rate_id,hourly_cents,review_note,reviewed}={}){
  guard(actor,true);if(!/^PR-[1-9][0-9]{0,3}$/.test(expected_rate_id??'')||!clean(review_note)||reviewed!==true||!Number.isSafeInteger(hourly_cents)||hourly_cents<1||hourly_cents>100000)fail('VALIDATION','Reviewed correction of current hourly rate required');
  return change(actor,staff_id,request_id,'rate_correction',{effective_date,expected_rate_id,hourly_cents,review_note,reviewed},s=>{
   const rates=wrap(()=>correctPayRate(s.rates,staff_id,effective_date,expected_rate_id,hourly_cents,review_note));
   return {rates,result:{rate:rates.at(-1)}};
  });
 }

 const project=s=>({staff_id:s.staff_id,revision:s.revision,...validateStaffClock(s.events,s.staff_id),events:s.events,corrections:s.corrections,rates:s.rates});
 async function own(actor){
  guard(actor);
  return tx(async({query:q})=>{await authorize(q,actor);const p=await profile(q,actor.user_id);if(!p.active)fail('FORBIDDEN','Active employee required');return {clock:project(await read(q,actor.user_id)),mode:'hosted_candidate'};});
 }
 async function owner(actor){
  guard(actor,true);
  return tx(async({query:q})=>{
   await authorize(q,actor,true);const rows=(await q('SELECT staff_id,role,active,workweek_policy FROM oa_private.time_staff_directory WHERE organization_id=$1 ORDER BY staff_id LIMIT 51',[org])).rows;
   const records=[];for(const p of rows.slice(0,50))records.push({...project(await read(q,p.staff_id)),role:p.role,access_active:p.active,workweek_policy:p.workweek_policy});
   return {mode:'hosted_candidate',records,complete:rows.length<=50,limit:50};
  });
 }
 async function preview(actor,{staff_id,week_start}={}){
  const isOwner=actor?.role==='owner';guard(actor,isOwner);
  if(!isOwner&&staff_id!==actor.user_id)fail('FORBIDDEN','Own time only');
  return tx(async({query:q})=>{
   await authorize(q,actor,isOwner);const p=await profile(q,staff_id);if(!isOwner&&!p.active)fail('FORBIDDEN','Active employee required');
   const s=await read(q,staff_id),w=wrap(()=>previewStandardWeek({staff_id,events:s.events,rates:s.rates,week_start}));
   return {...w,mode:'hosted_candidate',workday_policy:'reviewed standard hourly Pacific calendar day; Monday-Sunday',revision:s.revision,payroll_approved:false,payroll_disbursement:false,approval:'disabled_pending_review_integration'};
  });
 }
 return Object.freeze({own,owner,clock,requestCorrection,offboardCorrectionRequest,decideCorrection,rate,rateCorrection,preview});
}
