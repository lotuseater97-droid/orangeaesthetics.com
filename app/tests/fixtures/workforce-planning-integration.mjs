// Mandatory disposable PostgreSQL integration; canonical planned workforce evidence only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {startDisposablePostgres} from '../../db/local-postgres-fixture.mjs';
import {workforceCalendarGrantPlan} from '../../db/hosted-review/workforce-calendar-runtime-grants.mjs';
import {createHostedWorkforceCalendar} from '../../lib/hosted-workforce-calendar.mjs';
import {createPostgresTransactionRunner} from '../../lib/postgres-transaction-runner.mjs';
import {seedHostedOperationalFixture} from './hosted-operational-fixture.mjs';
test('canonical availability and independent leave decisions retain evidence and hold conflicting planned coverage',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-operational-candidate',workforceCalendar:true});t.after(()=>db.close());
 const f=await seedHostedOperationalFixture({db,allowedOrigin:'https://clinic.example.invalid',at:Date.parse('2027-03-09T17:00:00.000Z')}),q=db.query,org=f.ids.org;
 let now=Date.parse('2027-03-01T16:00:00.000Z');
 const config={db,organizationId:org,allowSyntheticWorkforceCalendar:true,now:()=>now};
 await createPostgresTransactionRunner({pool:db.pool})(async({query})=>{for(const sql of workforceCalendarGrantPlan({roleName:db.calendarRole,organizationId:org,allowSyntheticWorkforceCalendar:true}))await query(sql);});
 const s=createHostedWorkforceCalendar(config),owner={organization_id:org,user_id:f.ids.owner,role:'owner',active:true,mfaVerified:true};
 const manager={...owner,user_id:f.ids.ma,role:'manager'},clinician={...owner,user_id:f.ids.clinician,role:'clinician'},employee={...owner,user_id:f.ids.medicalAssistant,role:'ma'};
 const shift=(staff,start,end)=>({staff_id:staff,shift_id:randomUUID(),request_id:randomUUID(),expected_revision:0,action:'create',local_start:start,local_end:end,review_note:'Reviewed invented shift',reviewed:true});
 const rule=(staff,weekday,start,end)=>({staff_id:staff,weekday,start,end});
 const plan=(staff,record,action,state,revision=0)=>({staff_id:staff,record_id:record,request_id:randomUUID(),expected_revision:revision,action,state,review_note:'Reviewed invented planning evidence',reviewed:true});
 const availability=plan(employee.user_id,employee.user_id,'availability_replace',{rules:[rule(employee.user_id,5,'22:00','24:00'),rule(employee.user_id,6,'00:00','04:00')]});
 for(const a of [clinician,{...employee,organization_id:f.ids.other},{...employee,mfaVerified:false},{...employee,role:'manager'}])await assert.rejects(()=>s.changePlanning(a,availability),{code:'FORBIDDEN'});
 await assert.rejects(()=>s.changePlanning(employee,{...availability,state:{rules:[rule(employee.user_id,5,'22:00','21:00')]}}),{code:'VALIDATION'});
 await assert.rejects(()=>s.changePlanning(employee,{...availability,state:{rules:[rule(clinician.user_id,5,'09:00','10:00')]}}),{code:'VALIDATION'});
 const [first,replay]=await Promise.all([s.changePlanning(employee,availability),s.changePlanning(employee,availability)]);
 assert.deepEqual(first,replay);assert.equal(first.revision,1);
 await assert.rejects(()=>s.changePlanning(employee,{...availability,review_note:'Different review'}),{code:'CONFLICT'});
 const overnight=shift(employee.user_id,'2027-03-12T22:00','2027-03-13T02:00');
 await s.change(manager,overnight);
 await assert.rejects(()=>s.change(manager,shift(employee.user_id,'2027-03-11T09:00','2027-03-11T10:00')),/coverage/i);
 const narrow=plan(employee.user_id,employee.user_id,'availability_replace',{rules:[rule(employee.user_id,5,'22:00','24:00')]},1);
 await assert.rejects(()=>s.changePlanning(employee,narrow),/coverage/i);
 // Direct restricted routine also fails closed and rolls back the tentative conflicting revision.
 const direct=(await db.calendarPool.query('SELECT oa_private.apply_workforce_planning($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9) AS result',[employee.user_id,narrow.staff_id,narrow.record_id,narrow.request_id,narrow.expected_revision,narrow.action,JSON.stringify(narrow.state),narrow.review_note,new Date(now)])).rows[0].result;
 assert.equal(direct.error,'COVERAGE_HOLD');
 assert.equal((await s.planningHistory(employee,{kind:'availability',record_id:employee.user_id})).records.length,1);
 const expanded=plan(employee.user_id,employee.user_id,'availability_replace',{rules:[...availability.state.rules,rule(employee.user_id,1,'09:00','12:00')]},1);
 assert.equal((await s.changePlanning(employee,expanded)).revision,2);
 await assert.rejects(()=>s.changePlanning(employee,{...expanded,request_id:randomUUID(),expected_revision:1}),{code:'CONFLICT'});
 const clinicianNarrow=plan(clinician.user_id,clinician.user_id,'availability_replace',{rules:[rule(clinician.user_id,2,'11:00','12:00')]});
 await assert.rejects(()=>s.changePlanning(clinician,clinicianNarrow),/coverage/i); // existing Tuesday appointment 09:00–10:00
 const ask=plan(employee.user_id,randomUUID(),'leave_request',{start:'2027-03-13',end:'2027-03-13'});
 await assert.rejects(()=>s.changePlanning(manager,ask),{code:'FORBIDDEN'});
 assert.equal((await s.changePlanning(employee,ask)).state.status,'pending');
 const decide=(p,status)=>plan(p.staff_id,p.record_id,'leave_decide',{status},1);
 await assert.rejects(()=>s.changePlanning(employee,decide(ask,'approved')),{code:'FORBIDDEN'});
 const approval=decide(ask,'approved');
 await assert.rejects(()=>s.changePlanning(manager,approval),/coverage/i); // overnight shift crosses into leave date
 assert.equal((await s.planningHistory(employee,{kind:'leave',record_id:ask.record_id})).records.length,1);
 const rejected=await s.changePlanning(manager,decide(ask,'rejected'));assert.equal(rejected.state.status,'rejected');
 await assert.rejects(()=>s.changePlanning(owner,approval),{code:'CONFLICT'});
 const appointmentLeave=plan(clinician.user_id,randomUUID(),'leave_request',{start:'2027-03-09',end:'2027-03-09'});
 await s.changePlanning(clinician,appointmentLeave);
 await assert.rejects(()=>s.changePlanning(owner,decide(appointmentLeave,'approved')),/coverage/i);
 const ownManagerLeave=plan(manager.user_id,randomUUID(),'leave_request',{start:'2027-03-16',end:'2027-03-16'});
 await s.changePlanning(manager,ownManagerLeave);await assert.rejects(()=>s.changePlanning(manager,decide(ownManagerLeave,'approved')),{code:'FORBIDDEN'});
 await s.changePlanning(owner,decide(ownManagerLeave,'approved'));
 const free=plan(employee.user_id,randomUUID(),'leave_request',{start:'2027-03-15',end:'2027-03-15'});
 await s.changePlanning(employee,free);
 const competing=shift(employee.user_id,'2027-03-15T09:00','2027-03-15T11:00'),freeApproval=decide(free,'approved');
 const race=await Promise.allSettled([s.changePlanning(manager,freeApproval),s.change(owner,competing)]);
 assert.equal(race.filter(r=>r.status==='fulfilled').length,1);assert.equal(race.find(r=>r.status==='rejected').reason.code,'CONFLICT');
 if(race[1].status==='fulfilled'){
  await s.change(owner,{...competing,request_id:randomUUID(),expected_revision:1,action:'cancel',local_start:null,local_end:null});
  await s.changePlanning(manager,freeApproval);
 }
 const done=await s.changePlanning(manager,freeApproval);assert.equal(done.state.status,'approved');assert.equal(done.revision,2);
 await assert.rejects(()=>s.change(owner,shift(employee.user_id,'2027-03-15T09:00','2027-03-15T11:00')),/coverage/i);
 const directShift=shift(employee.user_id,'2027-03-15T09:00','2027-03-15T11:00');
 const blocked=(await db.calendarPool.query('SELECT oa_private.apply_workforce_shift($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS result',[owner.user_id,directShift.staff_id,directShift.shift_id,directShift.request_id,0,'create','2027-03-15T16:00:00Z','2027-03-15T18:00:00Z',directShift.review_note,new Date(now)])).rows[0].result;
 assert.equal(blocked.error,'COVERAGE_HOLD');
 const reopened=createHostedWorkforceCalendar(config),week=await reopened.list(employee,{date:'2027-03-15',view:'week'});
 assert.deepEqual(week.calendar.find(d=>d.date==='2027-03-15').absentStaff,[employee.user_id]);
 assert.equal(week.availability.length,1);assert.equal(week.availability[0].revision,2);assert.equal(week.leave.length,2);
 assert.equal((await reopened.list(clinician,{date:'2027-03-15',view:'month'})).availability.length,0);
 await assert.rejects(()=>reopened.planningHistory(clinician,{kind:'leave',record_id:free.record_id}),{code:'NOT_FOUND'});
 const history=await reopened.planningHistory(owner,{kind:'leave',record_id:free.record_id});assert.deepEqual(history.records.map(r=>r.result.state.status),['pending','approved']);
 assert.equal(history.records[0].result.actor_id,employee.user_id);assert.equal(history.records[1].result.actor_id,manager.user_id);
 assert.equal((await q('SELECT count(*)::int AS n FROM oa_private.staff_time_states')).rows[0].n,0);
 assert.equal((await q('SELECT status FROM public.oa_resource_reservations WHERE organization_id=$1',[org])).rows[0].status,'confirmed');
 for(const pool of [db.runtimePool,db.checkinPool,db.historyPool,db.retailPool,db.timePool,db.businessPool,db.businessWritePool].filter(Boolean)){
  for(const table of ['workforce_planning_revisions','workforce_current_planning','workforce_planning_reservations'])await assert.rejects(()=>pool.query('SELECT * FROM oa_private.'+table),{code:'42501'});
  await assert.rejects(()=>pool.query('SELECT oa_private.apply_workforce_planning(NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL)'),{code:'42501'});
 }
 for(const role of ['anon','authenticated'])await assert.rejects(()=>db.asBrowserRole(role,query=>query('SELECT * FROM oa_private.workforce_current_planning')),{code:'42501'});
 for(const sql of ['UPDATE oa_private.workforce_planning_revisions SET revision=revision','DELETE FROM oa_private.workforce_planning_revisions','INSERT INTO oa_private.workforce_planning_revisions SELECT * FROM oa_private.workforce_planning_revisions','SELECT * FROM public.oa_resource_reservations'])await assert.rejects(()=>db.calendarPool.query(sql),{code:'42501'});
 await q('UPDATE public.oa_team_members SET active=false WHERE organization_id=$1 AND user_id=$2',[org,employee.user_id]);
 await assert.rejects(()=>reopened.changePlanning(employee,plan(employee.user_id,randomUUID(),'leave_request',{start:'2027-03-20',end:'2027-03-20'})),{code:'FORBIDDEN'});
});
