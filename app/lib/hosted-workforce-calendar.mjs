// Canonical planned calendar rehearsal only; distinct from actual worked time.
import {isDisposableWorkforceCalendarPostgres} from '../db/local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from './postgres-transaction-runner.mjs';
import {BusinessError} from './business-api.mjs';
import {parseBusinessLocalTime,businessLocalTime} from './business-local-time.mjs';
import {availabilityConflicts} from './staff-availability.mjs';
import {leaveConflicts,calendarAbsences} from './staff-leave.mjs';
import {weeklySchedule,monthlySchedule,moveCalendarDate} from './staff-calendar.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const administrative=['owner','manager'],roles=[...administrative,'clinician','ma','receptionist'];
const fields=['staff_id','shift_id','request_id','expected_revision','action','local_start','local_end','review_note','reviewed'];
const fail=(code,message)=>{throw new BusinessError(code,message);};
const denied=()=>fail('FORBIDDEN','Current verified workforce access required');
const invalid=()=>fail('VALIDATION','Exact reviewed Pacific-time planned shift required');
const errors={VALIDATION:'Invalid reviewed planned shift',CONFLICT:'Planned shift evidence changed or is historical',FORBIDDEN:'Current owner or manager required',NOT_FOUND:'Staff or shift unavailable',OVERLAP:'Overlapping planned shift',COVERAGE_HOLD:'Resolve previously covered current or future appointments first'};
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const planningFields=['staff_id','record_id','request_id','expected_revision','action','state','review_note','reviewed'];
const reviewNote=v=>typeof v==='string'&&v.trim().length>0&&v.length<=240&&!/[\x00-\x1f\x7f]/.test(v);
const planningProject=r=>({id:r.record_id,staff_id:r.staff_id,revision:r.revision,...r.state});
const coverageHold=()=>fail('CONFLICT','Resolve planned shifts or assigned appointment coverage first');
const project=r=>({id:r.shift_id,staff_id:r.staff_id,revision:r.revision,status:r.status,clock_in:new Date(r.starts_at).toISOString(),clock_out:new Date(r.ends_at).toISOString()});
export function createHostedWorkforceCalendar({db,organizationId,allowSyntheticWorkforceCalendar=false,now=Date.now}={}){
 if(!isDisposableWorkforceCalendarPostgres(db)||allowSyntheticWorkforceCalendar!==true||!uuid(organizationId)||typeof now!=='function'||!db.calendarPool||!/^oa_fixture_calendar_[a-f0-9]{24}$/.test(db.calendarRole)||db.calendarRole.slice(-24)!==db.database.slice(-24))throw TypeError('Explicit restricted disposable workforce calendar required');
 const org=organizationId,run=createPostgresTransactionRunner({pool:db.calendarPool});
 function guard(actor,admin=false){
  if(actor?.organization_id!==org||actor.active!==true||actor.mfaVerified!==true||!uuid(actor.user_id)||!(admin?administrative:roles).includes(actor.role))denied();
 }
 async function authorize(q,actor,admin=false){
  guard(actor,admin);
  const proof=(await q("SELECT current_database() AS db,current_user AS usr,session_user AS login,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolreplication,rolinherit,EXISTS(SELECT 1 FROM pg_auth_members a WHERE a.member=r.oid) AS member_of FROM pg_roles r WHERE rolname=current_user")).rows[0];
  if(!proof||proof.db!==db.database||proof.usr!==db.calendarRole||proof.login!==proof.usr||['rolsuper','rolbypassrls','rolcreatedb','rolcreaterole','rolreplication','rolinherit','member_of'].some(k=>proof[k]!==false))denied();
  await q('SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))',['oa-hosted-schedule:'+org]);
  const current=(await q('SELECT role,active FROM oa_private.workforce_calendar_staff WHERE organization_id=$1 AND staff_id=$2',[org,actor.user_id])).rows[0];
  if(current?.role!==actor.role||current.active!==true)denied();
 }
 async function planningRows(q,staff=null){
  const rows=(await q('SELECT kind,record_id,staff_id,revision,state FROM oa_private.workforce_current_planning WHERE organization_id=$1 AND ($2::uuid IS NULL OR staff_id=$2) ORDER BY kind,staff_id,record_id LIMIT 1001',[org,staff])).rows;
  if(rows.length>1000)fail('CONFLICT','Workforce planning record limit requires review');
  return {availability:rows.filter(r=>r.kind==='availability').map(planningProject),leave:rows.filter(r=>r.kind==='leave').map(planningProject)};
 }
 function checkCoverage(intervals,rules,leaves){
  // Reservation evidence may have subminute timestamps: conservatively cover every touched minute.
  const rounded=intervals.map(s=>({...s,clock_in:new Date(Math.floor(Date.parse(s.clock_in)/60000)*60000).toISOString(),clock_out:new Date(Math.ceil(Date.parse(s.clock_out)/60000)*60000).toISOString()}));
  if(availabilityConflicts(rounded,rules).length||leaveConflicts(intervals,leaves).length)coverageHold();
 }
 async function futureIntervals(q,staff,at){
  const rows=(await q("SELECT shift_id AS id,staff_id,starts_at,ends_at FROM oa_private.workforce_current_shifts WHERE organization_id=$1 AND staff_id=$2 AND status='scheduled' AND ends_at>$3 UNION ALL SELECT id,staff_id,starts_at,ends_at FROM oa_private.workforce_planning_reservations WHERE organization_id=$1 AND staff_id=$2 AND ends_at>$3 LIMIT 1001",[org,staff,new Date(at)])).rows;
  if(rows.length>1000)fail('CONFLICT','Workforce coverage limit requires review');
  return rows.map(r=>({id:r.id,staff_id:r.staff_id,clock_in:new Date(r.starts_at).toISOString(),clock_out:new Date(r.ends_at).toISOString()}));
 }
 async function changePlanning(actor,p){
  guard(actor);
  if(!exact(p,planningFields)||!['staff_id','record_id','request_id'].every(k=>uuid(p[k]))||!Number.isSafeInteger(p.expected_revision)||p.expected_revision<0||p.expected_revision>=2147483647||!['availability_replace','leave_request','leave_decide'].includes(p.action)||p.reviewed!==true||!reviewNote(p.review_note))invalid();
  const admin=administrative.includes(actor.role),own=actor.user_id===p.staff_id;
  if(p.action==='availability_replace'){
   if(!own&&!admin)denied();
   if(p.record_id!==p.staff_id||!exact(p.state,['rules'])||!Array.isArray(p.state.rules)||p.state.rules.length>100||p.state.rules.some(r=>!exact(r,['staff_id','weekday','start','end'])||r.staff_id!==p.staff_id)||new Set(p.state.rules.map(r=>JSON.stringify([r.weekday,r.start,r.end]))).size!==p.state.rules.length)invalid();
   try{availabilityConflicts([],p.state.rules);}catch{invalid();}
  }else if(p.action==='leave_request'){
   if(!own||actor.role==='owner')denied();
   if(p.expected_revision!==0||!exact(p.state,['start','end']))invalid();
   try{leaveConflicts([],[{id:p.record_id,staff_id:p.staff_id,start:p.state.start,end:p.state.end,status:'pending'}]);}catch{invalid();}
   if(Date.parse(p.state.end+'T00:00:00Z')-Date.parse(p.state.start+'T00:00:00Z')>365*86400000)invalid();
  }else{
   if(!admin||own)denied();
   if(p.expected_revision<1||!exact(p.state,['status'])||!['approved','rejected'].includes(p.state.status))invalid();
  }
  return run(async({query:q})=>{
   await authorize(q,actor);
   const at=now();
   const priorRequest=(await q('SELECT request_id FROM oa_private.workforce_planning_revisions WHERE organization_id=$1 AND request_id=$2',[org,p.request_id])).rows[0];
   if(!priorRequest){
    const target=(await q('SELECT role,active FROM oa_private.workforce_calendar_staff WHERE organization_id=$1 AND staff_id=$2',[org,p.staff_id])).rows[0];
    if(!target||target.role==='owner')fail('NOT_FOUND','Staff unavailable');
    if(!target.active)fail('CONFLICT','Inactive staff cannot change planning');
    if(p.action==='leave_decide'&&actor.role==='manager'&&target.role==='manager')denied();
    const {availability,leave}=await planningRows(q,p.staff_id);
    const rules=availability.flatMap(x=>x.rules),today=businessLocalTime(at).slice(0,10);
    if(p.action==='availability_replace'){
     if((availability[0]?.revision??0)!==p.expected_revision)fail('CONFLICT','Availability revision changed');
     checkCoverage(await futureIntervals(q,p.staff_id,at),p.state.rules,leave);
    }else if(p.action==='leave_request'){
     if(p.state.start<today||leave.some(r=>r.id===p.record_id))fail('CONFLICT','Leave request changed or is historical');
    }else{
     const previous=leave.find(r=>r.id===p.record_id);
     if(!previous||previous.revision!==p.expected_revision||previous.status!=='pending'||previous.end<today||p.state.status==='approved'&&previous.start<today)fail('CONFLICT','Leave request changed or is historical');
     if(p.state.status==='approved')checkCoverage(await futureIntervals(q,p.staff_id,at),rules,leave.map(r=>r.id===p.record_id?{...r,status:'approved'}:r));
    }
   }
   const result=(await q('SELECT oa_private.apply_workforce_planning($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9) AS result',[actor.user_id,p.staff_id,p.record_id,p.request_id,p.expected_revision,p.action,JSON.stringify(p.state),p.review_note,new Date(at)])).rows[0]?.result;
   if(!result||typeof result!=='object')fail('INTERNAL','Workforce planning change unavailable');
   if(result.error){if(result.error==='COVERAGE_HOLD')coverageHold();fail(Object.hasOwn(errors,result.error)?result.error:'INTERNAL',errors[result.error]??'Workforce planning change unavailable');}
   return result;
  });
 }
 async function planningHistory(actor,request){
  guard(actor);
  if(!exact(request,['kind','record_id'])||!['availability','leave'].includes(request.kind)||!uuid(request.record_id))invalid();
  return run(async({query:q})=>{
   await authorize(q,actor);
   const own=administrative.includes(actor.role)?null:actor.user_id;
   const rows=(await q('SELECT revision,result,payload FROM oa_private.workforce_planning_revisions WHERE organization_id=$1 AND kind=$2 AND record_id=$3 AND ($4::uuid IS NULL OR staff_id=$4) ORDER BY revision LIMIT 501',[org,request.kind,request.record_id,own])).rows;
   if(!rows.length)fail('NOT_FOUND','Workforce planning record unavailable');
   if(rows.length>500)fail('CONFLICT','Retained planning history requires review');
   return {records:rows,mode:'synthetic_test',payroll_execution:'disabled'};
  });
 }
 async function change(actor,p){
  guard(actor,true);
  if(!exact(p,fields)||!['staff_id','shift_id','request_id'].every(k=>uuid(p[k]))||!Number.isSafeInteger(p.expected_revision)||p.expected_revision<0||p.expected_revision>=2147483647||!['create','edit','cancel'].includes(p.action)||(p.action==='create')!==(p.expected_revision===0)||p.reviewed!==true||typeof p.review_note!=='string'||!p.review_note.trim()||p.review_note.length>240||/[\x00-\x1f\x7f]/.test(p.review_note))invalid();
  let start=null,end=null;
  if(p.action==='cancel'){if(p.local_start!==null||p.local_end!==null)invalid();}
  else{try{start=parseBusinessLocalTime(p.local_start);end=parseBusinessLocalTime(p.local_end);}catch{invalid();}if(end<=start||Date.parse(end)-Date.parse(start)>48*3600000)invalid();}
  return run(async({query:q})=>{
   await authorize(q,actor,true);
   if(p.action!=='cancel'&&!(await q('SELECT request_id FROM oa_private.workforce_shift_revisions WHERE organization_id=$1 AND request_id=$2',[org,p.request_id])).rows.length){
    const {availability,leave}=await planningRows(q,p.staff_id);
    checkCoverage([{id:p.shift_id,staff_id:p.staff_id,clock_in:start,clock_out:end}],availability.flatMap(x=>x.rules),leave);
   }
   const result=(await q('SELECT oa_private.apply_workforce_shift($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS result',[actor.user_id,p.staff_id,p.shift_id,p.request_id,p.expected_revision,p.action,start,end,p.review_note,new Date(now())])).rows[0]?.result;
   if(!result||typeof result!=='object')fail('INTERNAL','Planned shift change unavailable');
   if(result.error)fail(['OVERLAP','COVERAGE_HOLD'].includes(result.error)?'CONFLICT':Object.hasOwn(errors,result.error)?result.error:'INTERNAL',errors[result.error]??'Planned shift change unavailable');
   return result;
  });
 }
 async function list(actor,request){
  guard(actor);
  if(!exact(request,['date','view'])||!['week','month'].includes(request.view))invalid();
  let days,first,last;
  try{days=request.view==='week'?weeklySchedule(request.date,[]):monthlySchedule(request.date,[]).flat();first=parseBusinessLocalTime(days[0].date+'T00:00');last=parseBusinessLocalTime(moveCalendarDate(days.at(-1).date,1)+'T00:00');}catch{invalid();}
  return run(async({query:q})=>{
   await authorize(q,actor);
   const own=administrative.includes(actor.role)?null:actor.user_id;
   const rows=(await q('SELECT shift_id,staff_id,revision,status,starts_at,ends_at FROM oa_private.workforce_current_shifts WHERE organization_id=$1 AND ($2::uuid IS NULL OR staff_id=$2) AND starts_at<$4 AND ends_at>$3 ORDER BY starts_at,shift_id LIMIT 1001',[org,own,first,last])).rows;
   if(rows.length>1000)fail('CONFLICT','Narrow the planned calendar range');
   const records=rows.map(project),active=records.filter(r=>r.status==='scheduled');
   const {availability,leave}=await planningRows(q,own);
   const calendar=request.view==='week'?calendarAbsences(weeklySchedule(request.date,active),leave):monthlySchedule(request.date,active).map(week=>calendarAbsences(week,leave));
   const staff=(await q('SELECT staff_id,role,active FROM oa_private.workforce_calendar_staff WHERE organization_id=$1 AND ($2::uuid IS NULL OR staff_id=$2) ORDER BY staff_id LIMIT 501',[org,own])).rows;
   if(staff.length>500)fail('CONFLICT','Workforce directory requires review');
   return {records,calendar,availability,leave,staff,self_id:actor.user_id,role:actor.role,today:businessLocalTime(now()).slice(0,10),timezone:'America/Los_Angeles',mode:'synthetic_test',payroll_execution:'disabled'};
  });
 }
 async function history(actor,request){
  guard(actor,true);if(!exact(request,['shift_id'])||!uuid(request.shift_id))invalid();
  return run(async({query:q})=>{
   await authorize(q,actor,true);
   const rows=(await q('SELECT revision,result,payload FROM oa_private.workforce_shift_revisions WHERE organization_id=$1 AND shift_id=$2 ORDER BY revision LIMIT 501',[org,request.shift_id])).rows;
   if(!rows.length)fail('NOT_FOUND','Planned shift unavailable');
   if(rows.length>500)fail('CONFLICT','Retained shift history requires review');
   return {records:rows,mode:'synthetic_test'};
  });
 }
 return Object.freeze({list,change,history,changePlanning,planningHistory});
}
