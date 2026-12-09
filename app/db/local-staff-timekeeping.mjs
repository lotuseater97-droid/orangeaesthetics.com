// Disposable synthetic staff timekeeping. No real personnel, tax or wage disbursement.
import {createHash} from 'node:crypto';
import {isDisposablePostgres} from './local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from '../lib/postgres-transaction-runner.mjs';
import {BusinessError} from '../lib/business-api.mjs';
import {syntheticIds as ids} from '../lib/synthetic-business-store.mjs';
import {validateStaffClock,standardClockActions,previewStandardWeek} from '../lib/standard-ca-payroll-preview.mjs';
import {requestClockCorrection,reviewClockCorrection,applyClockCorrection,applyMissingBreak,replaceClockTimestamp,removeRecordedBreak} from '../lib/staff-clock-corrections.mjs';
import {addPayRate} from '../lib/staff-pay-rates.mjs';
import {parseBusinessLocalTime,businessLocalTime} from '../lib/business-local-time.mjs';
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
 // Hash weekly evidence rather than global revision; later unrelated punches do not stale a prior week.
 const timeSnapshot=w=>({staff_id:w.staff_id,week_start:w.week_start,week_end:w.week_end,daily:w.daily,worked_minutes:w.worked_minutes,regular_minutes:w.regular_minutes,overtime_minutes:w.overtime_minutes,doubletime_minutes:w.doubletime_minutes});
 const wageSnapshot=w=>({time:timeSnapshot(w),hourly_cents:w.hourly_cents,base_and_overtime_cents:w.base_and_overtime_cents,flags:w.flags});
 const previewFor=(s,week_start)=>wrap(()=>previewStandardWeek({staff_id:s.staff_id,events:s.events,rates:s.rates,week_start}));
 const closedWeek=w=>{
  const next=new Date(Date.parse(w.week_end+'T00:00:00Z')+86400000).toISOString().slice(0,10);
  if(now()<Date.parse(parseBusinessLocalTime(next+'T00:00')))fail('CONFLICT','Workweek is still open');
  if(w.flags.some(f=>['DST_WORKWEEK_REVIEW','OPEN_CLOCK_SESSION','CROSS_MIDNIGHT_REVIEW'].includes(f)))fail('CONFLICT','Clock or workweek exception requires review');
 };
 async function submit(actor,{week_start,request_id}={}){
  guard(actor);if(!uuid.test(request_id??''))fail('VALIDATION','Invalid timesheet identity');
  return tx(async({query:q})=>{
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['oa-week-sheet:'+request_id]);
   await q('INSERT INTO oa_private.fixture_staff_clock_states(staff_id) VALUES($1) ON CONFLICT DO NOTHING',[actor.user_id]);
   const s=(await q('SELECT * FROM oa_private.fixture_staff_clock_states WHERE staff_id=$1 FOR UPDATE',[actor.user_id])).rows[0];
   const w=previewFor(s,week_start);closedWeek(w);
   if(!w.worked_minutes)fail('CONFLICT','No completed test hours');
   const snap=timeSnapshot(w),fp=digest(snap);
   const prior=(await q('SELECT id,staff_id,week_start::text,status,time_digest FROM oa_private.fixture_staff_weekly_sheets WHERE id=$1',[request_id])).rows[0];
   if(prior){if(prior.staff_id!==actor.user_id||prior.week_start!==week_start||prior.time_digest!==fp)fail('CONFLICT','Timesheet identity mismatch');return {id:prior.id,status:prior.status};}
   const existing=(await q("SELECT id,status,time_digest,payroll_digest FROM oa_private.fixture_staff_weekly_sheets WHERE staff_id=$1 AND week_start=$2 AND status IN ('pending','approved') FOR UPDATE",[actor.user_id,week_start])).rows[0];
   if(existing){
    const unchanged=existing.time_digest===fp&&(existing.status==='pending'||existing.payroll_digest===digest(wageSnapshot(w)));
    if(unchanged)fail('CONFLICT','Current timesheet already exists');
    await q("UPDATE oa_private.fixture_staff_weekly_sheets SET status='superseded' WHERE id=$1",[existing.id]);
   }
   await q('INSERT INTO oa_private.fixture_staff_weekly_sheets(id,staff_id,week_start,time_digest,submitted_at,time_snapshot) VALUES($1,$2,$3,$4,$5,$6::jsonb)',[request_id,actor.user_id,week_start,fp,stamp(),JSON.stringify(snap)]);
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
    fp=digest(wageSnapshot(w));snap={...w,meal_premium_days,rest_premium_days,premium_cents:(meal_premium_days+rest_premium_days)*w.hourly_cents,gross_preparation_cents:w.base_and_overtime_cents+(meal_premium_days+rest_premium_days)*w.hourly_cents,reviewed:true,disbursement:false};
   }
   await q('UPDATE oa_private.fixture_staff_weekly_sheets SET status=$2,decision_id=$3,reviewed_at=$4,reviewer_id=$5,review_note=$6,payroll_digest=$7,payroll_snapshot=$8::jsonb WHERE id=$1',[id,decision,request_id,stamp(),actor.user_id,note,fp,JSON.stringify(snap)]);
   return {id,status:decision,payroll:snap};
  });
 }
 async function sheets(actor){
  if(actor?.role==='owner')guard(actor,true);else guard(actor);
  const rows=(await db.query('SELECT id,staff_id,week_start::text AS week_start,status,submitted_at,reviewed_at,review_note,payroll_digest,time_digest,payroll_snapshot,time_snapshot FROM oa_private.fixture_staff_weekly_sheets WHERE ($1::uuid IS NULL OR staff_id=$1) ORDER BY week_start DESC,submitted_at DESC LIMIT 101',[actor.role==='owner'?null:actor.user_id])).rows;
  const states=new Map();
  for(const row of rows.slice(0,100))if(!states.has(row.staff_id))states.set(row.staff_id,await read(db.query,row.staff_id));
  return {records:rows.slice(0,100).map(row=>{
   const w=previewFor(states.get(row.staff_id),row.week_start);
   const stale=row.time_digest!==digest(timeSnapshot(w))||row.status==='approved'&&row.payroll_digest!==digest(wageSnapshot(w));
   return {...row,stale};
  }),complete:rows.length<=100,mode:'synthetic_test'};
 }
 async function exportWeek(actor,{week_start}={}){
  guard(actor,true);
  // Whole-week export requires an approved, current snapshot for every employee with recorded hours.
  return tx(async({query:q})=>{
  // Hold all fixture staff state locks in a fixed order for a coherent export snapshot.
  for(const id of [...staffIds].sort()){await q('INSERT INTO oa_private.fixture_staff_clock_states(staff_id) VALUES($1) ON CONFLICT DO NOTHING',[id]);await q('SELECT staff_id FROM oa_private.fixture_staff_clock_states WHERE staff_id=$1 FOR UPDATE',[id]);}
  const rows=(await q("SELECT staff_id,week_start::text AS week_start,payroll_digest,time_digest,payroll_snapshot,status FROM oa_private.fixture_staff_weekly_sheets WHERE week_start=$1 AND status='approved'",[week_start])).rows;
  const data=[['employee','week_start','week_end','regular_minutes','overtime_minutes','doubletime_minutes','hourly_usd','meal_premium_days','rest_premium_days','gross_preparation_usd','status']];
  let total=0;
  for(const id of staffIds){
   const s=await read(q,id),w=previewFor(s,week_start);closedWeek(w);
   if(w.worked_minutes===0)continue;
   const row=rows.find(r=>r.staff_id===id&&r.week_start===week_start&&r.status==='approved'&&r.time_digest===digest(timeSnapshot(w)));
   if(!row||row.payroll_digest!==digest(wageSnapshot(w)))fail('CONFLICT','Current approved timesheet required for every employee with hours');
   const p=row.payroll_snapshot;
   total+=p.gross_preparation_cents;
   data.push([roles[staffIds.indexOf(id)],p.week_start,p.week_end,p.regular_minutes,p.overtime_minutes,p.doubletime_minutes,(p.hourly_cents/100).toFixed(2),p.meal_premium_days,p.rest_premium_days,(p.gross_preparation_cents/100).toFixed(2),'SYNTHETIC_PREPARATION_ONLY']);
  }
  if(!Number.isSafeInteger(total))fail('INTERNAL','Payroll total exceeds safe range');
  const quote=v=>'"'+String(v).replaceAll('"','""')+'"';
  return {week_start,gross_preparation_cents:total,csv:data.map(r=>r.map(quote).join(',')).join('\r\n')+'\r\n',disbursement:false,mode:'synthetic_test'};
  });
 }
 async function laborSummary(actor){
  guard(actor,true);
  const listing=await sheets(actor),approved=listing.records.filter(r=>r.status==='approved'&&!r.stale);
  const known=approved.reduce((n,r)=>n+r.payroll_snapshot.gross_preparation_cents,0);
  if(!Number.isSafeInteger(known)||known<0)fail('INTERNAL','Invalid retained wage preparation total');
  return {known_approved_gross_cents:known,current_approved_count:approved.length,pending_count:listing.records.filter(r=>r.status==='pending').length,stale_approved_count:listing.records.filter(r=>r.status==='approved'&&r.stale).length,history_complete:listing.complete,payroll_paid:false,profitability_complete:false};
 }
 async function periodLabor(actor,{start,end}){
  guard(actor,true);
  // Read all current approvals in the range, independently of the 100-row UI history limit.
  return tx(async({query:q})=>{
   for(const id of [...staffIds].sort())await q('SELECT staff_id FROM oa_private.fixture_staff_clock_states WHERE staff_id=$1 FOR SHARE',[id]);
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
  });
 }
 return Object.freeze({clock,requestCorrection,decideCorrection,rate,own,owner,preview,submit,decideSheet,sheets,exportWeek,laborSummary,periodLabor});
}
