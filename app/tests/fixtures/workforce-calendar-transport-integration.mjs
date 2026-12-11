// Mandatory actual authenticated HTTP transport and dedicated disposable PostgreSQL.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {startDisposablePostgres} from '../../db/local-postgres-fixture.mjs';
import {createHostedOperationalApplication} from '../../server/hosted-operational-application.mjs';
import {seedHostedOperationalFixture} from './hosted-operational-fixture.mjs';
test('protected canonical workforce calendar transport preserves own scope, reviewed changes and dedicated startup privileges',async t=>{
 const origin='https://clinic.example.invalid',at=Date.parse('2027-03-09T17:00:00.000Z'),path='/api/staff/workforce-calendar';
 const db=await startDisposablePostgres({schemaMode:'hosted-operational-candidate',workforceRoster:true,workforceCalendar:true});t.after(()=>db.close());
 const f=await seedHostedOperationalFixture({db,allowedOrigin:origin,at,workforceRoster:true,workforceCoverage:true,browserWindows:true}),q=db.query,config=f.configuration;
 let app=await createHostedOperationalApplication(config);
 const owner=await f.issue('owner'),manager=await f.issue('manager'),clinician=await f.issue('clinician'),employee=await f.issue('ma'),member=await f.issue('member','member',false,'session-a'),weak=await f.issue('ma','workforce',false),foreign=await f.issue('foreign-workforce');
 const call=async(p,token,body,requestOrigin=origin,target=app)=>{const r=await target.handle(new Request(origin+p,{method:body===undefined?'GET':'POST',headers:{...(token?{authorization:'Bearer '+token}:{}),...(body===undefined?{}:{origin:requestOrigin,'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})}));return {status:r.status,json:await r.json()};};
 const week=path+'?date=2027-03-10&view=week',month=path+'?date=2027-03-10&view=month';
 const before=await call(week,owner);assert.equal(before.status,200);assert.equal(before.json.staff.length,4);assert.equal(before.json.self_id,f.ids.owner);assert.equal(before.json.calendar.length,7);
 assert.equal((await call(month,manager)).json.calendar.flat().length%7,0);
 for(const [token,id] of [[clinician,f.ids.clinician],[employee,f.ids.medicalAssistant]]){
  const own=await call(week,token);assert.equal(own.status,200);assert.deepEqual(own.json.staff.map(r=>r.staff_id),[id]);assert.equal(own.json.self_id,id);
  assert.ok((await call('/api/private/session',token)).json.workspaces.includes('workforceCalendar'));
 }
 for(const token of [member,weak,foreign,null])assert.equal((await call(week,token)).status,401);
 for(const p of [path+'?date=2027-03-10',week+'&staff_id='+f.ids.ma,week+'&view=month'])assert.equal((await call(p,owner)).status,400);
 const shift={staff_id:f.ids.medicalAssistant,shift_id:randomUUID(),request_id:randomUUID(),expected_revision:0,action:'create',local_start:'2027-03-10T09:00',local_end:'2027-03-10T11:00',review_note:'Reviewed invented shift',reviewed:true};
 assert.equal((await call(path+'/shift',employee,shift)).status,403);
 assert.equal((await call(path+'/shift',owner,shift,'https://foreign.example.invalid')).status,403);
 assert.equal((await call(path+'/shift',owner,{...shift,organization_id:f.ids.other})).status,400);
 const made=await call(path+'/shift',manager,shift);assert.equal(made.status,200);assert.equal(made.json.record.revision,1);
 assert.deepEqual(await call(path+'/shift',manager,shift),made);
 const mine=await call(week,employee);assert.equal(mine.json.records.length,1);assert.equal(mine.json.records[0].id,shift.shift_id);
 assert.equal((await call(week,clinician)).json.records.length,0);
 const edit={...shift,request_id:randomUUID(),expected_revision:1,action:'edit',local_end:'2027-03-10T12:00'};
 assert.equal((await call(path+'/shift',owner,edit)).json.record.revision,2);
 assert.equal((await call(path+'/shift',owner,{...edit,request_id:randomUUID()})).status,409);
 const history=path+'/shift-history?shift_id='+shift.shift_id;
 assert.equal((await call(history,employee)).status,403);
 const historyRead=await call(history,owner);assert.deepEqual(historyRead.json.records.map(r=>r.revision),[1,2]);
 const cancel={...shift,request_id:randomUUID(),expected_revision:2,action:'cancel',local_start:null,local_end:null};
 assert.equal((await call(path+'/shift',owner,cancel)).json.record.status,'cancelled');
 assert.equal((await call(month,employee)).json.records[0].status,'cancelled');
 const plan=(staff,record,action,state,revision=0)=>({staff_id:staff,record_id:record,request_id:randomUUID(),expected_revision:revision,action,state,review_note:'Reviewed invented planning evidence',reviewed:true});
 const availability=plan(shift.staff_id,shift.staff_id,'availability_replace',{rules:[{staff_id:shift.staff_id,weekday:3,start:'09:00',end:'12:00'}]});
 assert.equal((await call(path+'/planning',clinician,availability)).status,403);
 assert.equal((await call(path+'/planning',employee,availability)).status,200);
 const leave=plan(shift.staff_id,randomUUID(),'leave_request',{start:'2027-03-11',end:'2027-03-11'});
 assert.equal((await call(path+'/planning',employee,leave)).json.record.state.status,'pending');
 const approve=plan(shift.staff_id,leave.record_id,'leave_decide',{status:'approved'},1);
 assert.equal((await call(path+'/planning',employee,approve)).status,403);
 assert.equal((await call(path+'/planning',manager,approve)).json.record.state.status,'approved');
 const leaveHistory=path+'/planning-history?kind=leave&record_id='+leave.record_id;
 assert.equal((await call(leaveHistory,clinician)).status,404);
 assert.deepEqual((await call(leaveHistory,employee)).json.records.map(r=>r.result.state.status),['pending','approved']);
 const ownMonth=(await call(month,employee)).json;
 assert.equal(ownMonth.availability.length,1);assert.equal(ownMonth.leave.length,1);
 assert.ok(ownMonth.calendar.flat().find(d=>d.date==='2027-03-11').absentStaff.includes(shift.staff_id));
 assert.equal((await call(week,clinician)).json.leave.length,0);
 app=await createHostedOperationalApplication(config);
 assert.equal((await call(month,employee)).json.leave[0].status,'approved');
 const blocked=await call('/api/owner/roster/change',owner,{staff_id:shift.staff_id,request_id:randomUUID(),expected_role:'ma',expected_active:true,expected_revision:0,to_role:'ma',to_active:false,review_note:'Reviewed invented offboarding',reviewed:true});assert.equal(blocked.status,200);
 assert.equal((await call(week,employee)).status,401);
 assert.equal((await call(path+'/planning',employee,availability)).status,401);
 assert.equal((await call(leaveHistory,owner)).json.records.length,2);
 // Exact calendar runtime startup privilege negatives, restored after each disposable test.
 const role='"'+db.calendarRole+'"',runtime='"'+db.runtimeRole+'"';
 await q('REVOKE SELECT ON oa_private.workforce_current_planning FROM '+role);
 try{await assert.rejects(()=>createHostedOperationalApplication(config),/Unsafe workforce calendar relation privileges/);}finally{await q('GRANT SELECT ON oa_private.workforce_current_planning TO '+role);}
 await q('GRANT UPDATE ON oa_private.workforce_shift_revisions TO '+role);
 try{await assert.rejects(()=>createHostedOperationalApplication(config),/Unsafe workforce calendar relation privileges/);}finally{await q('REVOKE UPDATE ON oa_private.workforce_shift_revisions FROM '+role);}
 const fn='oa_private.apply_workforce_planning(uuid,uuid,uuid,uuid,integer,text,jsonb,text,timestamptz)';
 await q('REVOKE EXECUTE ON FUNCTION '+fn+' FROM '+role);
 try{await assert.rejects(()=>createHostedOperationalApplication(config),/Unsafe workforce calendar routine privileges/);}finally{await q('GRANT EXECUTE ON FUNCTION '+fn+' TO '+role);}
 await q('GRANT EXECUTE ON FUNCTION '+fn+' TO '+runtime);
 try{await assert.rejects(()=>createHostedOperationalApplication(config),/Unsafe workforce calendar routine privileges/);}finally{await q('REVOKE EXECUTE ON FUNCTION '+fn+' FROM '+runtime);}
 await q('GRANT SELECT ON public.oa_contacts TO '+role);
 try{await assert.rejects(()=>createHostedOperationalApplication(config),/Workforce calendar runtime has excessive source privileges/);}finally{await q('REVOKE SELECT ON public.oa_contacts FROM '+role);}
 await createHostedOperationalApplication(config);
 assert.equal((await q('SELECT count(*)::int AS n FROM oa_private.staff_time_states')).rows[0].n,0);
 const standalone=await startDisposablePostgres({schemaMode:'hosted-operational-candidate'});t.after(()=>standalone.close());
 const disabled=await seedHostedOperationalFixture({db:standalone,allowedOrigin:origin,at});
 const disabledApp=await createHostedOperationalApplication(disabled.configuration),disabledOwner=await disabled.issue('owner');
 assert.equal((await call(week,disabledOwner,undefined,origin,disabledApp)).status,404);
 assert.ok(!(await call('/api/private/session',disabledOwner,undefined,origin,disabledApp)).json.workspaces.includes('workforceCalendar'));
});
