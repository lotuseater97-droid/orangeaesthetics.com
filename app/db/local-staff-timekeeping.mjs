// Disposable synthetic staff timekeeping. No real personnel, tax or wage disbursement.
import {createHash} from 'node:crypto';
import {isDisposablePostgres} from './local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from '../lib/postgres-transaction-runner.mjs';
import {BusinessError} from '../lib/business-api.mjs';
import {syntheticIds as ids} from '../lib/synthetic-business-store.mjs';
import {validateStaffClock,standardClockActions,previewStandardWeek,weightedHourlyCandidate,reviewedBreakPremium} from '../lib/standard-ca-payroll-preview.mjs';
import {requestClockCorrection,reviewClockCorrection,applyClockCorrection,applyMissingBreak,replaceClockTimestamp,removeRecordedBreak} from '../lib/staff-clock-corrections.mjs';
import {addPayRate,correctPayRate} from '../lib/staff-pay-rates.mjs';
import {parseBusinessLocalTime,businessLocalTime} from '../lib/business-local-time.mjs';
const roles=['manager','clinician','ma'],staffIds=roles.map(r=>ids[r]);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,message)=>{throw new BusinessError(code,message);};
const actorRole=a=>a?.organization_id===ids.org&&a.active===true&&a.mfaVerified===true&&['owner',...roles].includes(a.role)&&a.user_id===ids[a.role];
const guard=(a,owner=false)=>{if(!actorRole(a)||(owner?a.role!=='owner':!roles.includes(a.role)))fail('FORBIDDEN','Verified synthetic workforce role required');};
const clean=x=>typeof x==='string'&&x.trim().length>0&&x.length<=240;
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const empty=id=>({staff_id:id,revision:0,events:[],corrections:[],rates:[],overnight_reviews:[],weighted_rate_reviews:[]});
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
   if(kind==='offboard_correction_request'&&!(await q('SELECT 1 FROM public.oa_team_members WHERE organization_id=$1 AND user_id=$2 AND active=false FOR SHARE',[ids.org,id])).rows.length)fail('CONFLICT','Inactive fixture employee required');
   if(state.events.length>=20000||state.corrections.length>=1000||state.rates.length>=1000||state.overnight_reviews.length>=1000||state.weighted_rate_reviews.length>=1000)fail('CONFLICT','Disposable history limit reached');
   const at=stamp(),next=work(state,at);
   const revision=state.revision+1,result={...next.result,staff_id:id,revision,mode:'synthetic_test'};
   await q('UPDATE oa_private.fixture_staff_clock_states SET revision=$2,events=$3::jsonb,corrections=$4::jsonb,rates=$5::jsonb,overnight_reviews=$6::jsonb,weighted_rate_reviews=$7::jsonb WHERE staff_id=$1',[id,revision,JSON.stringify(next.events??state.events),JSON.stringify(next.corrections??state.corrections),JSON.stringify(next.rates??state.rates),JSON.stringify(next.overnight_reviews??state.overnight_reviews),JSON.stringify(next.weighted_rate_reviews??state.weighted_rate_reviews)]);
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
  guard(actor,true);if(!clean(reason)||!Number.isSafeInteger(hourly_cents)||hourly_cents<1||hourly_cents>100000)fail('VALIDATION','Synthetic hourly rate required');
  return change(actor,staff_id,request_id,'rate',{effective_date,hourly_cents,reason},s=>{
   const rates=wrap(()=>addPayRate(s.rates,staff_id,effective_date,hourly_cents,reason));
   return {rates,result:{rate:rates.at(-1)}};
  });
 }
 async function rateCorrection(actor,{staff_id,request_id,effective_date,expected_rate_id,hourly_cents,review_note,reviewed}={}){
  guard(actor,true);if(!/^PR-[1-9][0-9]{0,3}$/.test(expected_rate_id??'')||!clean(review_note)||reviewed!==true||!Number.isSafeInteger(hourly_cents)||hourly_cents<1||hourly_cents>100000)fail('VALIDATION','Reviewed correction of current synthetic rate required');
  return change(actor,staff_id,request_id,'rate_correction',{effective_date,expected_rate_id,hourly_cents,review_note,reviewed},s=>{
   const rates=wrap(()=>correctPayRate(s.rates,staff_id,effective_date,expected_rate_id,hourly_cents,review_note));
   return {rates,result:{rate:rates.at(-1)}};
  });
 }
 const project=s=>({staff_id:s.staff_id,revision:s.revision,...validateStaffClock(s.events,s.staff_id),events:s.events,corrections:s.corrections,rates:s.rates,overnight_reviews:s.overnight_reviews.slice(-30),weighted_rate_reviews:s.weighted_rate_reviews.slice(-30)});
 async function own(actor){guard(actor);return {clock:project(await read(db.query,actor.user_id)),mode:'synthetic_test'};}
 async function owner(actor){guard(actor,true);const inactive=(await db.query('SELECT user_id FROM public.oa_team_members WHERE organization_id=$1 AND active=false',[ids.org])).rows.map(r=>r.user_id);return {records:await Promise.all(staffIds.map(async id=>({...project(await read(db.query,id)),access_active:!inactive.includes(id)}))),mode:'synthetic_test'};}
 async function preview(actor,{staff_id,week_start}={}){
  if(actor?.role==='owner')guard(actor,true);else{guard(actor);if(staff_id!==actor.user_id)fail('FORBIDDEN','Own time only');}
  if(!staffIds.includes(staff_id))fail('VALIDATION','Invalid synthetic employee');
  const s=await read(db.query,staff_id),w=previewFor(s,week_start);return {...w,time_evidence_digest:digest(timeSnapshot(w)),revision:s.revision,mode:'synthetic_test'};
 }
 // Hash weekly evidence rather than global revision; later unrelated punches do not stale a prior week.
 const timeSnapshot=w=>({staff_id:w.staff_id,week_start:w.week_start,week_end:w.week_end,daily:w.daily,worked_minutes:w.worked_minutes,regular_minutes:w.regular_minutes,overtime_minutes:w.overtime_minutes,doubletime_minutes:w.doubletime_minutes,...(w.overnight_review?{overnight_review_id:w.overnight_review.id,overnight_evidence_digest:w.overnight_review.evidence_digest}:{}),...(w.weighted_rate_review?{weighted_rate_review_id:w.weighted_rate_review.id,weighted_rate_evidence_digest:w.weighted_rate_review.evidence_digest}:{})});
 const wageSnapshot=w=>({time:timeSnapshot(w),hourly_cents:w.hourly_cents,base_and_overtime_cents:w.base_and_overtime_cents,flags:w.flags,...(w.rate_calculation?{rate_calculation:w.rate_calculation}:{})});
 const rawPreview=(s,week_start,splitOvernight=false)=>wrap(()=>previewStandardWeek({staff_id:s.staff_id,events:s.events,rates:s.rates,week_start,splitOvernight}));
 const overnightCandidate=(s,week_start)=>{
  const w=rawPreview(s,week_start,true);
  if(!w.overnight_sessions?.length||w.flags.some(f=>['CROSS_MIDNIGHT_REVIEW','DST_WORKWEEK_REVIEW','OPEN_CLOCK_SESSION'].includes(f)))return null;
  const evidence={time:timeSnapshot(w),sessions:w.overnight_sessions,workday_policy:w.workday_policy};
  return {w,evidence,evidence_digest:digest(evidence)};
 };
 const latestOvernight=(s,week_start)=>s.overnight_reviews.filter(r=>r.week_start===week_start).at(-1)??null;
 const previewWithOvernight=(s,week_start)=>{
  const raw=rawPreview(s,week_start);
  if(!raw.flags.includes('CROSS_MIDNIGHT_REVIEW'))return raw;
  const candidate=overnightCandidate(s,week_start),prior=latestOvernight(s,week_start);
  if(!candidate)return raw;
  if(prior?.evidence_digest===candidate.evidence_digest)return {...candidate.w,overnight_review:{id:prior.id,evidence_digest:prior.evidence_digest,review_note:prior.review_note,reviewed_at:prior.reviewed_at}};
  return {...raw,overnight_candidate:{evidence_digest:candidate.evidence_digest,expected_review_id:prior?.id??null,time:candidate.evidence.time,sessions:candidate.evidence.sessions,prior_review_stale:!!prior}};
 };
 const latestWeighted=(s,week_start)=>s.weighted_rate_reviews.filter(r=>r.week_start===week_start).at(-1)??null;
 const weightedCandidate=(s,week_start)=>{
  const w=previewWithOvernight(s,week_start),calculation=wrap(()=>weightedHourlyCandidate(w,s.rates));
  if(!calculation)return null;
  const evidence={time:timeSnapshot(w),calculation,policy:'standard hourly only; all worked time and effective daily rates; no other compensation'};
  return {w,calculation,evidence,evidence_digest:digest(evidence)};
 };
 const previewFor=(s,week_start)=>{
  const w=previewWithOvernight(s,week_start),candidate=weightedCandidate(s,week_start);
  if(!candidate)return w;
  const prior=latestWeighted(s,week_start);
  if(prior?.evidence_digest===candidate.evidence_digest)return {...w,hourly_cents:candidate.calculation.display_hourly_cents,base_and_overtime_cents:candidate.calculation.base_and_overtime_cents,flags:w.flags.filter(f=>f!=='MULTIPLE_RATE_REVIEW'),rate_calculation:candidate.calculation,weighted_rate_review:{id:prior.id,evidence_digest:prior.evidence_digest,review_note:prior.review_note,reviewed_at:prior.reviewed_at}};
  return {...w,weighted_rate_candidate:{evidence_digest:candidate.evidence_digest,expected_review_id:prior?.id??null,calculation:candidate.calculation,prior_review_stale:!!prior}};
 };
 async function reviewWeightedRate(actor,{staff_id,week_start,request_id,expected_review_id,evidence_digest,review_note,reviewed,hourly_only_confirmed}={}){
  guard(actor,true);
  if(expected_review_id!==null&&!uuid.test(expected_review_id??'')||!/^[a-f0-9]{64}$/.test(evidence_digest??'')||!clean(review_note)||reviewed!==true||hourly_only_confirmed!==true)fail('VALIDATION','Reviewed hourly-only compensation evidence required');
  return change(actor,staff_id,request_id,'weighted_rate_review',{week_start,expected_review_id,evidence_digest,review_note,reviewed,hourly_only_confirmed},(s,at)=>{
   const candidate=weightedCandidate(s,week_start),prior=latestWeighted(s,week_start);
   if(!candidate||candidate.evidence_digest!==evidence_digest||(prior?.id??null)!==expected_review_id||prior?.evidence_digest===evidence_digest)fail('CONFLICT','Weighted rate evidence changed, unsupported or already reviewed');
   closedWeek({...candidate.w,flags:candidate.w.flags.filter(f=>f!=='MULTIPLE_RATE_REVIEW')});
   const record={id:request_id,week_start,evidence_digest,supersedes_id:prior?.id??null,evidence:candidate.evidence,review_note,reviewed_at:at,reviewer_id:actor.user_id};
   return {weighted_rate_reviews:[...s.weighted_rate_reviews,record],result:{id:request_id,week_start,evidence_digest,status:'reviewed'}};
  });
 }
 async function reviewOvernight(actor,{staff_id,week_start,request_id,expected_review_id,evidence_digest,review_note,reviewed}={}){
  guard(actor,true);
  if(expected_review_id!==null&&!uuid.test(expected_review_id??'')||!/^[a-f0-9]{64}$/.test(evidence_digest??'')||!clean(review_note)||reviewed!==true)fail('VALIDATION','Explicit reviewed overnight evidence required');
  return change(actor,staff_id,request_id,'overnight_review',{week_start,expected_review_id,evidence_digest,review_note,reviewed},(s,at)=>{
   const candidate=overnightCandidate(s,week_start),prior=latestOvernight(s,week_start);
   if(!candidate||candidate.evidence_digest!==evidence_digest||(prior?.id??null)!==expected_review_id||prior?.evidence_digest===evidence_digest)fail('CONFLICT','Overnight allocation unsupported, changed or already reviewed');
   closedWeek({...candidate.w,flags:candidate.w.flags.filter(f=>f!=='MULTIPLE_RATE_REVIEW')});
   const record={id:request_id,week_start,evidence_digest,supersedes_id:prior?.id??null,evidence:candidate.evidence,review_note,reviewed_at:at,reviewer_id:actor.user_id};
   return {overnight_reviews:[...s.overnight_reviews,record],result:{id:request_id,week_start,evidence_digest,status:'reviewed'}};
  });
 }
 const closedWeek=w=>{
  const next=new Date(Date.parse(w.week_end+'T00:00:00Z')+86400000).toISOString().slice(0,10);
  if(now()<Date.parse(parseBusinessLocalTime(next+'T00:00')))fail('CONFLICT','Workweek is still open');
  if(w.flags.some(f=>['DST_WORKWEEK_REVIEW','OPEN_CLOCK_SESSION','CROSS_MIDNIGHT_REVIEW','MULTIPLE_RATE_REVIEW'].includes(f)))fail('CONFLICT','Clock or workweek exception requires review');
 };
 async function submit(actor,{week_start,request_id}={}){
  guard(actor);return submitFor(actor,{staff_id:actor.user_id,week_start,request_id});
 }
 async function offboardSubmit(actor,{staff_id,week_start,request_id,expected_time_digest,review_note,reviewed}={}){
  guard(actor,true);if(!staffIds.includes(staff_id)||!/^[a-f0-9]{64}$/.test(expected_time_digest??'')||!clean(review_note)||reviewed!==true)fail('VALIDATION','Reviewed inactive staff payroll evidence required');
  return submitFor(actor,{staff_id,week_start,request_id,expected_time_digest,review_note});
 }
 async function submitFor(actor,{staff_id,week_start,request_id,expected_time_digest=null,review_note=null}){
  if(!uuid.test(request_id??''))fail('VALIDATION','Invalid timesheet identity');const delegated=actor.role==='owner',source=delegated?'owner_offboarded_staff':'employee';
  return tx(async({query:q})=>{
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['oa-week-sheet:'+request_id]);
   if(delegated&&!(await q('SELECT 1 FROM public.oa_team_members WHERE organization_id=$1 AND user_id=$2 AND active=false FOR SHARE',[ids.org,staff_id])).rows.length)fail('CONFLICT','Inactive fixture employee required');
   await q('INSERT INTO oa_private.fixture_staff_clock_states(staff_id) VALUES($1) ON CONFLICT DO NOTHING',[staff_id]);
   const s=(await q('SELECT * FROM oa_private.fixture_staff_clock_states WHERE staff_id=$1 FOR UPDATE',[staff_id])).rows[0];
   const w=previewFor(s,week_start);closedWeek(w);
   if(!w.worked_minutes)fail('CONFLICT','No completed test hours');
   const snap=timeSnapshot(w),fp=digest(snap);
   const prior=(await q('SELECT id,staff_id,week_start::text,status,time_digest,submission_source,submitted_by,submission_note FROM oa_private.fixture_staff_weekly_sheets WHERE id=$1',[request_id])).rows[0];
   if(prior){if(prior.staff_id!==staff_id||prior.week_start!==week_start||prior.time_digest!==fp||prior.submission_source!==source||(prior.submitted_by??prior.staff_id)!==actor.user_id||prior.submission_note!==review_note||delegated&&prior.time_digest!==expected_time_digest)fail('CONFLICT','Timesheet identity mismatch');return {id:prior.id,status:prior.status};}
   if(delegated&&expected_time_digest!==fp)fail('CONFLICT','Reviewed time evidence changed');
   const existing=(await q("SELECT id,status,time_digest,payroll_digest FROM oa_private.fixture_staff_weekly_sheets WHERE staff_id=$1 AND week_start=$2 AND status IN ('pending','approved') FOR UPDATE",[staff_id,week_start])).rows[0];
   if(existing){
    const unchanged=existing.time_digest===fp&&(existing.status==='pending'||existing.payroll_digest===digest(wageSnapshot(w)));
    if(unchanged)fail('CONFLICT','Current timesheet already exists');
    await q("UPDATE oa_private.fixture_staff_weekly_sheets SET status='superseded' WHERE id=$1",[existing.id]);
   }
   await q('INSERT INTO oa_private.fixture_staff_weekly_sheets(id,staff_id,week_start,time_digest,submitted_at,time_snapshot,submission_source,submitted_by,submission_note) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9)',[request_id,staff_id,week_start,fp,stamp(),JSON.stringify(snap),source,actor.user_id,review_note]);
   return {id:request_id,status:'pending'};
  });
 }
 async function decideSheet(actor,{id,request_id,decision,note,meal_premium_days,rest_premium_days,reviewed}={}){
  guard(actor,true);
  if(!uuid.test(id??'')||!uuid.test(request_id??'')||!['approved','rejected'].includes(decision)||!clean(note)||reviewed!==true||![meal_premium_days,rest_premium_days].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=7)||decision==='rejected'&&(meal_premium_days||rest_premium_days))fail('VALIDATION','Explicit timesheet and premium review required');
  return tx(async({query:q})=>{
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['oa-week-decision:'+request_id]);
   const initial=(await q('SELECT staff_id FROM oa_private.fixture_staff_weekly_sheets WHERE id=$1',[id])).rows[0];if(!initial)fail('NOT_FOUND','Timesheet unavailable');
   const s=(await q('SELECT * FROM oa_private.fixture_staff_clock_states WHERE staff_id=$1 FOR UPDATE',[initial.staff_id])).rows[0];
   const sheet=(await q('SELECT *,week_start::text AS week FROM oa_private.fixture_staff_weekly_sheets WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(sheet.decision_id===request_id){
    if(sheet.status!==decision||sheet.review_note!==note||decision==='approved'&&(sheet.payroll_snapshot.meal_premium_days!==meal_premium_days||sheet.payroll_snapshot.rest_premium_days!==rest_premium_days))fail('CONFLICT','Decision identity mismatch');
    return {id,status:sheet.status,payroll:sheet.payroll_snapshot};
   }
   if(sheet.status!=='pending')fail('CONFLICT','Pending timesheet required');
   let snap=null,fp=null;
   if(decision==='approved'){
    const w=previewFor(s,sheet.week);closedWeek(w);
    if(digest(timeSnapshot(w))!==sheet.time_digest||w.base_and_overtime_cents===null||!w.hourly_cents)fail('CONFLICT','Time or rate review changed; new submission required');
    const workedDays=w.daily.filter(d=>d.worked_ms>0).length;
    if(meal_premium_days>workedDays||rest_premium_days>workedDays)fail('VALIDATION','Premium days exceed worked days');
    const premium_cents=wrap(()=>reviewedBreakPremium(w,meal_premium_days+rest_premium_days));
    fp=digest(wageSnapshot(w));snap={...w,meal_premium_days,rest_premium_days,premium_cents,gross_preparation_cents:w.base_and_overtime_cents+premium_cents,reviewed:true,disbursement:false};
   }
   await q('UPDATE oa_private.fixture_staff_weekly_sheets SET status=$2,decision_id=$3,reviewed_at=$4,reviewer_id=$5,review_note=$6,payroll_digest=$7,payroll_snapshot=$8::jsonb WHERE id=$1',[id,decision,request_id,stamp(),actor.user_id,note,fp,JSON.stringify(snap)]);
   return {id,status:decision,payroll:snap};
  });
 }
 async function sheets(actor){
  if(actor?.role==='owner')guard(actor,true);else guard(actor);
  const rows=(await db.query('SELECT id,staff_id,week_start::text AS week_start,status,submitted_at,reviewed_at,review_note,payroll_digest,time_digest,payroll_snapshot,time_snapshot,submission_source,submitted_by,submission_note FROM oa_private.fixture_staff_weekly_sheets WHERE ($1::uuid IS NULL OR staff_id=$1) ORDER BY week_start DESC,submitted_at DESC LIMIT 101',[actor.role==='owner'?null:actor.user_id])).rows;
  const states=new Map();
  for(const row of rows.slice(0,100))if(!states.has(row.staff_id))states.set(row.staff_id,await read(db.query,row.staff_id));
  return {records:rows.slice(0,100).map(row=>{
   const w=previewFor(states.get(row.staff_id),row.week_start);
   const stale=row.time_digest!==digest(timeSnapshot(w))||row.status==='approved'&&row.payroll_digest!==digest(wageSnapshot(w));
   return {...row,stale};
  }),complete:rows.length<=100,mode:'synthetic_test'};
 }
 async function lockAllStaff(q){
  for(const id of [...staffIds].sort()){await q('INSERT INTO oa_private.fixture_staff_clock_states(staff_id) VALUES($1) ON CONFLICT DO NOTHING',[id]);await q('SELECT staff_id FROM oa_private.fixture_staff_clock_states WHERE staff_id=$1 FOR UPDATE',[id]);}
 }
 async function prepareWeek(q,week_start){
  // Caller holds every staff state lock in the same order as export and expense matching.
  if(typeof week_start!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(week_start)||!Number.isFinite(Date.parse(week_start+'T00:00:00Z'))||new Date(week_start+'T00:00:00Z').toISOString().slice(0,10)!==week_start||new Date(week_start+'T00:00:00Z').getUTCDay()!==1)fail('VALIDATION','Monday workweek date required');
  const rows=(await q("SELECT id,staff_id,week_start::text AS week_start,payroll_digest,time_digest,payroll_snapshot,status FROM oa_private.fixture_staff_weekly_sheets WHERE week_start=$1 AND status='approved'",[week_start])).rows;
  const data=[['employee','week_start','week_end','regular_minutes','overtime_minutes','doubletime_minutes','hourly_usd','meal_premium_days','rest_premium_days','gross_preparation_usd','status','hourly_rate_basis','reviewed_straight_time_usd','reviewed_overtime_premium_usd','break_premium_usd']];
  let total=0;const approvals=[];
  for(const id of staffIds){
   const s=await read(q,id),w=previewFor(s,week_start);closedWeek(w);
   if(w.worked_minutes===0)continue;
   const row=rows.find(r=>r.staff_id===id&&r.week_start===week_start&&r.status==='approved'&&r.time_digest===digest(timeSnapshot(w)));
   if(!row||row.payroll_digest!==digest(wageSnapshot(w)))fail('CONFLICT','Current approved timesheet required for every employee with hours');
   const p=row.payroll_snapshot;
   approvals.push([row.id,row.staff_id,row.time_digest,row.payroll_digest,p.meal_premium_days,p.rest_premium_days,p.gross_preparation_cents]);
   total+=p.gross_preparation_cents;
   data.push([roles[staffIds.indexOf(id)],p.week_start,p.week_end,p.regular_minutes,p.overtime_minutes,p.doubletime_minutes,(p.hourly_cents/100).toFixed(2),p.meal_premium_days,p.rest_premium_days,(p.gross_preparation_cents/100).toFixed(2),'SYNTHETIC_PREPARATION_ONLY',p.rate_calculation?'weighted_hourly_display_rounded':'single_hourly',p.rate_calculation?(p.rate_calculation.straight_time_cents/100).toFixed(2):'',p.rate_calculation?(p.rate_calculation.overtime_premium_cents/100).toFixed(2):'',(p.premium_cents/100).toFixed(2)]);
  }
  if(!Number.isSafeInteger(total))fail('INTERNAL','Payroll total exceeds safe range');
  const quote=v=>'"'+String(v).replaceAll('"','""')+'"';
  return {week_start,gross_preparation_cents:total,approval_digest:digest(approvals),csv:data.map(r=>r.map(quote).join(',')).join('\r\n')+'\r\n',disbursement:false,mode:'synthetic_test'};
 }
 async function exportWeek(actor,{week_start}={}){
  guard(actor,true);return tx(async({query:q})=>{await lockAllStaff(q);return prepareWeek(q,week_start);});
 }
 async function reopenSheet(actor,{id,request_id,note,reviewed}={}){
  guard(actor,true);
  if(!uuid.test(id??'')||!uuid.test(request_id??'')||!clean(note)||reviewed!==true)fail('VALIDATION','Explicit reviewed correction of approval required');
  return tx(async({query:q})=>{
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['oa-week-reopen:'+request_id]);
   const prior=(await q('SELECT prior_sheet_id,review_note FROM oa_private.fixture_staff_sheet_reopens WHERE request_id=$1',[request_id])).rows[0];
   if(prior){if(prior.prior_sheet_id!==id||prior.review_note!==note)fail('CONFLICT','Approval correction identity mismatch');return {id:request_id,status:'pending',supersedes_id:id};}
   const initial=(await q('SELECT staff_id FROM oa_private.fixture_staff_weekly_sheets WHERE id=$1',[id])).rows[0];if(!initial)fail('NOT_FOUND','Approved timesheet unavailable');
   const s=(await q('SELECT * FROM oa_private.fixture_staff_clock_states WHERE staff_id=$1 FOR UPDATE',[initial.staff_id])).rows[0];
   const sheet=(await q('SELECT *,week_start::text AS week FROM oa_private.fixture_staff_weekly_sheets WHERE id=$1 FOR UPDATE',[id])).rows[0];
   if(sheet.status!=='approved')fail('CONFLICT','Current approved sheet required');
   const w=previewFor(s,sheet.week);closedWeek(w);
   if(sheet.time_digest!==digest(timeSnapshot(w))||sheet.payroll_digest!==digest(wageSnapshot(w)))fail('CONFLICT','Clock or pay rate changed; employee resubmission required');
   await q("UPDATE oa_private.fixture_staff_weekly_sheets SET status='superseded' WHERE id=$1",[id]);
   const at=stamp();await q("INSERT INTO oa_private.fixture_staff_weekly_sheets(id,staff_id,week_start,time_digest,submitted_at,time_snapshot,submission_source,submitted_by,submission_note) VALUES($1,$2,$3,$4,$5,$6::jsonb,'owner_reopened',$7,$8)",[request_id,s.staff_id,sheet.week,sheet.time_digest,at,JSON.stringify(timeSnapshot(w)),actor.user_id,note]);
   await q('INSERT INTO oa_private.fixture_staff_sheet_reopens(request_id,prior_sheet_id,actor_id,review_note,recorded_at) VALUES($1,$2,$3,$4,$5)',[request_id,id,actor.user_id,note,at]);
   return {id:request_id,status:'pending',supersedes_id:id};
  });
 }
 async function matchPayroll(actor,{request_id,week_start,expense_id,expected_match_id,expected_approval_digest,review_note,reviewed}={}){
  guard(actor,true);
  if(!uuid.test(request_id??'')||!uuid.test(expense_id??'')||expected_match_id!==null&&!uuid.test(expected_match_id??'')||!/^([a-f0-9]{64})$/.test(expected_approval_digest??'')||!clean(review_note)||reviewed!==true)fail('VALIDATION','Reviewed gross wage expense and current export required');
  return tx(async({query:q})=>{
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['oa-payroll-match:'+request_id]);
   await lockAllStaff(q);
   const prior=(await q('SELECT *,week_start::text AS week FROM oa_private.fixture_payroll_expense_matches WHERE id=$1',[request_id])).rows[0];
   if(prior){if(prior.week!==week_start||prior.expense_id!==expense_id||prior.supersedes_id!==expected_match_id||prior.approval_digest!==expected_approval_digest||prior.review_note!==review_note)fail('CONFLICT','Payroll matching identity mismatch');return {id:prior.id,week_start,matched_cents:Number(prior.matched_cents),revision:prior.revision};}
   const prepared=await prepareWeek(q,week_start);
   if(prepared.approval_digest!==expected_approval_digest||prepared.gross_preparation_cents<1)fail('CONFLICT','Payroll approval changed; prepare again');
   const e=(await q("SELECT id,category,status,amount_cents FROM public.oa_expenses WHERE organization_id=$1 AND id=$2 FOR UPDATE",[ids.org,expense_id])).rows[0];
   if(!e||e.category!=='gross_payroll'||!['approved','paid'].includes(e.status)||Number(e.amount_cents)!==prepared.gross_preparation_cents)fail('CONFLICT','Approved gross payroll expense must equal current weekly preparation');
   const latest=(await q('SELECT id,revision,approval_digest,expense_id FROM oa_private.fixture_payroll_expense_matches WHERE organization_id=$1 AND week_start=$2 ORDER BY revision DESC LIMIT 1',[ids.org,week_start])).rows[0];
   if((latest?.id??null)!==expected_match_id||latest?.approval_digest===prepared.approval_digest&&latest.expense_id===expense_id)fail('CONFLICT','Payroll matching review changed or is already current');
   if((await q('SELECT 1 FROM oa_private.fixture_payroll_expense_matches WHERE organization_id=$1 AND expense_id=$2 AND week_start<>$3',[ids.org,expense_id,week_start])).rows.length)fail('CONFLICT','Payroll expense already attributed to another workweek');
   const revision=(latest?.revision??0)+1;
   await q('INSERT INTO oa_private.fixture_payroll_expense_matches(id,organization_id,week_start,revision,supersedes_id,expense_id,approval_digest,matched_cents,actor_id,review_note,recorded_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[request_id,ids.org,week_start,revision,expected_match_id,expense_id,prepared.approval_digest,prepared.gross_preparation_cents,actor.user_id,review_note,stamp()]);
   return {id:request_id,week_start,matched_cents:prepared.gross_preparation_cents,revision};
  });
 }
 async function payrollMatches(actor,snapshotQuery=null){
  guard(actor,true);
  const readMatches=async q=>{
   const rows=(await q(`SELECT DISTINCT ON (m.week_start) m.id,m.week_start::text AS week_start,m.revision,m.expense_id,m.approval_digest,m.matched_cents,m.recorded_at,e.amount_cents,e.status,e.category FROM oa_private.fixture_payroll_expense_matches m JOIN public.oa_expenses e ON e.organization_id=m.organization_id AND e.id=m.expense_id WHERE m.organization_id=$1 ORDER BY m.week_start DESC,m.revision DESC`,[ids.org])).rows;
   const expenses=(await q("SELECT id,amount_cents,status,incurred_on::text AS incurred_on FROM public.oa_expenses WHERE organization_id=$1 AND category='gross_payroll' AND status IN ('approved','paid') ORDER BY incurred_on DESC,id",[ids.org])).rows;
   const matches=[];let known=0,stale=0;const matched=new Set();
   for(const r of rows){
    let prepared=null;try{prepared=await prepareWeek(q,r.week_start);}catch(e){if(!(e instanceof BusinessError)||!['CONFLICT','VALIDATION'].includes(e.code))throw e;}
    const current=!!prepared&&prepared.approval_digest===r.approval_digest&&prepared.gross_preparation_cents===Number(r.matched_cents)&&Number(r.amount_cents)===Number(r.matched_cents)&&['approved','paid'].includes(r.status)&&r.category==='gross_payroll';
    if(current){known+=Number(r.matched_cents);matched.add(r.expense_id);}else stale++;
    matches.push({id:r.id,week_start:r.week_start,revision:r.revision,expense_id:r.expense_id,matched_cents:Number(r.matched_cents),current,recorded_at:r.recorded_at});
   }
   const unmatched=expenses.filter(r=>!matched.has(r.id)).reduce((n,r)=>n+Number(r.amount_cents),0);
   if(![known,unmatched].every(x=>Number.isSafeInteger(x)&&x>=0))fail('INTERNAL','Invalid gross payroll matching coverage');
   return {records:matches.slice(0,100),expenses:expenses.slice(0,100).map(e=>({...e,amount_cents:Number(e.amount_cents),matched:matched.has(e.id)})),complete:matches.length<=100&&expenses.length<=100,matched_gross_cents:known,unmatched_gross_expense_cents:unmatched,stale_match_count:stale,payroll_paid:false,basis:'Current exact gross wage expense-to-approved workweek matches; not a separate cost deduction or payroll disbursement.'};
  };
  return snapshotQuery?readMatches(snapshotQuery):tx(async({query:q})=>{await lockAllStaff(q);return readMatches(q);});
 }
 async function laborSummary(actor){
  guard(actor,true);
  const listing=await sheets(actor),approved=listing.records.filter(r=>r.status==='approved'&&!r.stale);
  const known=approved.reduce((n,r)=>n+r.payroll_snapshot.gross_preparation_cents,0);
  if(!Number.isSafeInteger(known)||known<0)fail('INTERNAL','Invalid retained wage preparation total');
  return {known_approved_gross_cents:known,current_approved_count:approved.length,pending_count:listing.records.filter(r=>r.status==='pending').length,stale_approved_count:listing.records.filter(r=>r.status==='approved'&&r.stale).length,history_complete:listing.complete,payroll_paid:false,profitability_complete:false};
 }
 async function periodLabor(actor,{start,end},snapshotQuery=null){
  guard(actor,true);
  // Read all current approvals in the range, independently of the 100-row UI history limit.
  const readLabor=async q=>{
   const rows=(await q("SELECT staff_id,week_start::text AS week_start,time_digest,payroll_digest,payroll_snapshot,reviewed_at FROM oa_private.fixture_staff_weekly_sheets WHERE status='approved' AND (reviewed_at AT TIME ZONE 'America/Los_Angeles')::date BETWEEN $1 AND $2 ORDER BY staff_id,week_start",[start,end])).rows;
   const states=new Map();let known=0,approved=0,stale=0;
   for(const r of rows){
    if(!staffIds.includes(r.staff_id))fail('CONFLICT','Unknown fixture employee');
    if(!states.has(r.staff_id))states.set(r.staff_id,await read(q,r.staff_id));
    const w=previewFor(states.get(r.staff_id),r.week_start);
    if(r.time_digest!==digest(timeSnapshot(w))||r.payroll_digest!==digest(wageSnapshot(w))){stale++;continue;}
    known+=r.payroll_snapshot.gross_preparation_cents;approved++;
   }
   if(!Number.isSafeInteger(known)||known<0)fail('INTERNAL','Invalid wage total');
   return {known_approved_gross_cents:known,current_approved_count:approved,stale_approved_count:stale,basis:'Current valid gross wage approvals by reviewed date; not paid payroll or workday accrual.',payroll_paid:false,profitability_complete:false};
  };
  return snapshotQuery?readLabor(snapshotQuery):tx(async({query:q})=>{for(const id of [...staffIds].sort())await q('SELECT staff_id FROM oa_private.fixture_staff_clock_states WHERE staff_id=$1 FOR SHARE',[id]);return readLabor(q);});
 }
 async function closeLaborReadiness(actor,{start,end},q){
  guard(actor,true);if(typeof q!=='function')throw TypeError('Close snapshot query required');
  const day=86400000,begin=Date.parse(start+'T00:00:00Z'),last=Date.parse(end+'T00:00:00Z'),monday=begin-((new Date(begin).getUTCDay()+6)%7)*day;
  const rows=(await q("SELECT staff_id,week_start::text AS week_start,status,time_digest,payroll_digest,payroll_snapshot FROM oa_private.fixture_staff_weekly_sheets WHERE week_start BETWEEN $1 AND $2 AND status IN ('pending','approved')",[new Date(monday).toISOString().slice(0,10),end])).rows;
  const unresolved=[];let reviewed_weeks=0;
  for(const id of staffIds){const state=await read(q,id);for(let at=monday;at<=last;at+=7*day){
   const week_start=new Date(at).toISOString().slice(0,10),w=previewFor(state,week_start);
   if(!w.worked_minutes&&!w.flags.some(x=>['OPEN_CLOCK_SESSION','CROSS_MIDNIGHT_REVIEW'].includes(x)))continue;
   const row=rows.find(r=>r.staff_id===id&&r.week_start===week_start);
   const current=row?.status==='approved'&&row.time_digest===digest(timeSnapshot(w))&&row.payroll_digest===digest(wageSnapshot(w))&&w.base_and_overtime_cents!==null;
   if(current){reviewed_weeks++;continue;}
   unresolved.push({staff_id:id,week_start,reason:row?.status==='approved'?'stale_approval':row?.status==='pending'?'pending_approval':'missing_approval',flags:w.flags});
  }}
  return {reviewed_weeks,unresolved_count:unresolved.length,records:unresolved.slice(0,100),complete:unresolved.length<=100,basis:'Whole workweeks intersecting the selected dates; no workday accrual is inferred.'};
 }
 return Object.freeze({clock,requestCorrection,offboardCorrectionRequest,decideCorrection,rate,rateCorrection,reviewWeightedRate,reviewOvernight,own,owner,preview,submit,offboardSubmit,decideSheet,sheets,exportWeek,reopenSheet,matchPayroll,payrollMatches,laborSummary,periodLabor,closeLaborReadiness});
}
