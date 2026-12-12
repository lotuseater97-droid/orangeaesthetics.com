// Separate exact-branch local owner access acceptance. No deployment.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {chromium} from '../app/node_modules/playwright/index.mjs';
import {startOwnerReview} from '../app/server/owner-review-local.mjs';
const temp=await mkdtemp(join(tmpdir(),'oa-owner-review-'));
let runtime,browser;
try{
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',join(temp,'key.pem'),'-out',join(temp,'cert.pem'),'-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost'],{stdio:'ignore'});
 const tls={key:await readFile(join(temp,'key.pem')),cert:await readFile(join(temp,'cert.pem'))};
 const passwords=Object.fromEntries(['owner','manager','clinician','ma','receptionist','member','member2'].map(r=>[r,randomBytes(24).toString('base64url')]));
 await assert.rejects(()=>startOwnerReview({env:{OA_DISPOSABLE_POSTGRES:'1'},tls,passwords,port:0}),/Explicit local owner review/);
 await assert.rejects(()=>startOwnerReview({env:{OA_OWNER_REVIEW:'1',OA_DISPOSABLE_POSTGRES:'1',DATABASE_URL:'blocked'},tls,passwords,port:0}),/Remove external/);
 await assert.rejects(()=>startOwnerReview({env:{OA_OWNER_REVIEW:'1',OA_DISPOSABLE_POSTGRES:'1'},tls,passwords:{owner:'short'},port:0}),/Distinct temporary/);
 let clockOffset=0;
 runtime=await startOwnerReview({env:{OA_OWNER_REVIEW:'1',OA_DISPOSABLE_POSTGRES:'1'},tls,passwords,port:0,sessionNow:()=>Date.now()+clockOffset});
 const origin=runtime.origin;
 browser=await chromium.launch();
 const errors=[],external=[];
 const context=async width=>{const c=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width,height:900}});await c.route('**/*',r=>{if(new URL(r.request().url()).origin===origin)return r.continue();external.push(r.request().resourceType());return r.abort();});return c;};
 const anonymous=await context(1280);
 assert.equal((await anonymous.request.get(origin+'/api/private/session')).status(),401);
 assert.equal((await anonymous.request.get(origin+'/portal.mjs')).status(),401);
 assert.equal((await anonymous.request.get(origin+'/login')).headers()['referrer-policy'],'same-origin');
 assert.equal((await anonymous.request.post(origin+'/login',{form:{username:'owner',password:passwords.owner},headers:{origin:'null'}})).status(),403);
 assert.equal((await anonymous.request.post(origin+'/login',{form:{username:'owner',password:passwords.owner},headers:{origin:'https://foreign.example.invalid'}})).status(),403);
 assert.equal((await anonymous.request.post(origin+'/login',{form:{username:'owner',password:passwords.owner}})).status(),403);
 const signIn=async(role,width,expectedRole=role)=>{
  const c=await context(width),p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(origin+'/');
  await p.getByRole('heading',{name:'Welcome back',exact:true}).waitFor();
  assert.equal(new URL(p.url()).pathname,'/login');assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  await p.getByLabel('Username',{exact:true}).fill(role);await p.getByLabel('Review password',{exact:true}).fill(passwords[role]);
  const [submitted]=await Promise.all([p.waitForResponse(r=>r.url()===origin+'/login'&&r.request().method()==='POST'),p.getByRole('button',{name:'Sign in',exact:true}).click()]);
  assert.equal(submitted.status(),303,'Valid same-origin browser login must redirect');
  assert.equal((await submitted.request().allHeaders()).origin,origin);
  assert.equal(submitted.headers().location,'/portal');await p.waitForURL(origin+'/portal');
  await p.waitForFunction(()=>document.getElementById('status').textContent==='Hosted review records loaded.');
  const response=await p.request.get(origin+'/api/private/session');assert.equal(response.status(),200);
  const session=await response.json();const isMember=['member','member2'].includes(role)||role.startsWith('demo-');
  assert.equal(session.role,isMember?'member':expectedRole);
  assert.equal(session.registeredMember,isMember);
  assert.ok(session.workspaces.length>0);
  const cookies=await c.cookies();assert.equal(cookies.length,1);assert.equal(cookies[0].httpOnly,true);assert.equal(cookies[0].secure,true);assert.equal(cookies[0].sameSite,'Strict');
  assert.deepEqual(await p.evaluate(()=>[localStorage.length,sessionStorage.length,document.cookie]),[0,0,'']);
  return {c,p,session};
 };
 for(const width of [1280,375]){
  const {c,p}=await signIn('owner',width);
  for(const view of ['overview','workforceCalendar','medicationInventory']){
   await p.locator('[data-view="'+view+'"]').click();await p.waitForFunction(()=>document.getElementById('status').textContent==='Hosted review records loaded.');
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  }
  assert.match(await p.locator('#medication-overview').innerText(),/FIXTURE-MED-OWNER-REVIEW/);
  const sample=await p.request.get(origin+'/review-samples');assert.equal(sample.status(),200);const code=(await sample.text()).match(/<code>(oam1_[a-f0-9-]+)<\/code>/)?.[1];assert.ok(code);
  await p.getByLabel('Medication barcode or clinic vial code').fill(code);await p.getByRole('button',{name:'Review medication code',exact:true}).click();await p.waitForFunction(()=>document.getElementById('status').textContent==='Hosted review records loaded.');
  assert.match(await p.locator('#medication-identified').innerText(),/Remaining quantity: 10000 microliter/);
  assert.equal((await p.request.get(origin+'/guest-retail')).status(),404);
  const logout=await p.evaluate(async()=> (await fetch('/api/private/logout',{method:'POST'})).status);assert.equal(logout,200);
  assert.equal((await p.request.get(origin+'/api/private/session')).status(),401);
  await c.close();
 }
 const {c:ownerContext,p:ownerPage}=await signIn('owner',1280);
 const readOwnerHistory=async()=>{const r=await ownerPage.request.get(origin+'/api/owner/membership-review');assert.equal(r.status(),200);const {review}=await r.json();return review.records.map(({member_id,appointments,orders,invoices,receipts})=>({member_id,appointments,orders,invoices,receipts}));};
 const historyBefore=await readOwnerHistory();
 const post=(p,path,data)=>p.request.post(origin+path,{data,headers:{origin}});
 const denied=async response=>assert.ok([401,403].includes(response.status()),'Privileged operation must be denied: '+new URL(response.url()).pathname+' status '+response.status());
 let receptionistId;
 for(const width of [1280,375]){
  for(const role of ['manager','clinician','ma']){
   const {c,p,session}=await signIn(role,width);
   assert.ok(session.workspaces.includes('staffCheckin'));
   if(role==='manager'){assert.ok(session.workspaces.includes('reception'));await p.locator('[data-view="reception"]').click();await p.waitForFunction(()=>document.getElementById('status').textContent==='Hosted review records loaded.');}
   else{assert.ok(!session.workspaces.includes('reception'));assert.equal((await p.request.get(origin+'/review-samples')).status(),403);}
   assert.equal((await p.request.get(origin+'/api/owner/membership-review')).status(),403);
   await p.locator('[data-view="medicationInventory"]').click();await p.waitForFunction(()=>document.getElementById('status').textContent==='Hosted review records loaded.');
   if(role!=='manager'){assert.equal(await p.locator('#medication-receiving').count(),0);assert.equal(await p.locator('.medication-summary').count(),0);}
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   assert.equal(await p.evaluate(async()=> (await fetch('/api/private/logout',{method:'POST'})).status),200);
   assert.equal((await p.request.get(origin+'/api/private/session')).status(),401);await c.close();
  }
  {
   const {c,p,session}=await signIn('receptionist',width);
   const allowed=['callbacks','schedule','reception','staffCheckin','staffTime','workforceCalendar'];
   assert.deepEqual(session.workspaces,allowed);
   assert.equal(session.medicationInventoryEnabled,undefined);
   assert.equal(session.businessDraftsEnabled,false);assert.equal(session.businessRegistersWriteEnabled,false);assert.equal(session.businessInvoiceReviewEnabled,false);
   assert.deepEqual(await p.locator('#workspace-nav button').evaluateAll(nodes=>nodes.map(n=>n.dataset.view)),allowed);
   for(const view of allowed){
    await p.locator('[data-view="'+view+'"]').click();await p.waitForFunction(()=>document.getElementById('status').textContent==='Hosted review records loaded.');
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   }
   const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
   const calendarResponse=await p.request.get(origin+'/api/staff/workforce-calendar?'+new URLSearchParams({date:today,view:'week'}));
   assert.equal(calendarResponse.status(),200);
   const calendar=await calendarResponse.json();assert.equal(calendar.role,'receptionist');assert.deepEqual(calendar.staff.map(s=>s.staff_id),[calendar.self_id]);
   if(receptionistId)assert.equal(calendar.self_id,receptionistId);receptionistId=calendar.self_id;
   const clock=await p.request.get(origin+'/api/staff/time');assert.equal(clock.status(),200);assert.equal((await clock.json()).clock.staff_id,receptionistId);
   const roster=await ownerPage.request.get(origin+'/api/staff/roster');assert.equal(roster.status(),200);
   const other=(await roster.json()).records.find(r=>r.role==='manager').staff_id;
   await denied(await p.request.get(origin+'/api/staff/time/week?'+new URLSearchParams({staff_id:other,week_start:'2026-12-07'})));
   for(const path of ['/api/staff/roster','/api/owner/time','/api/owner/membership-review','/api/owner/financial-report?period=month','/api/owner/records?collection=tasks','/api/staff/retail/pickups','/api/owner/retail/stock','/api/staff/medications/overview','/api/clinician/registered-iv','/api/member/dashboard','/review-samples'])await denied(await p.request.get(origin+path));
   await denied(await post(p,'/api/staff/medications/identify',{code:'synthetic-not-a-drug'}));
   await denied(await post(p,'/api/staff/workforce-calendar/planning',{staff_id:other,record_id:other,request_id:crypto.randomUUID(),expected_revision:0,action:'availability_replace',state:{rules:[]},review_note:'Fictional cross-staff denial',reviewed:true}));
   assert.equal(await p.evaluate(async()=> (await fetch('/api/private/logout',{method:'POST'})).status),200);
   assert.equal((await p.request.get(origin+'/api/private/session')).status(),401);await c.close();
  }
  for(const role of ['member','member2']){
   const {c,p,session}=await signIn(role,width);
   assert.deepEqual(session.workspaces,['membership','benefits','memberVisits','receipts','memberCheckin','cart','guestHistory']);
   for(const view of ['membership','benefits','memberVisits','receipts','cart']){
    await p.locator('[data-view="'+view+'"]').click();await p.waitForFunction(()=>document.getElementById('status').textContent==='Hosted review records loaded.');
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   }
   assert.equal(await p.locator('[data-view="medicationInventory"],[data-view="reception"],[data-view="overview"]').count(),0);
   assert.equal((await p.request.get(origin+'/api/staff/schedule')).status(),401);
   assert.equal((await p.request.get(origin+'/api/owner/membership-review')).status(),401);
   const response=await p.request.get(origin+'/api/member/dashboard');assert.equal(response.status(),200);
   const {dashboard}=await response.json();assert.equal(dashboard.appointments.length,role==='member'?1:0);
   assert.equal(dashboard.orders.length,0);
   assert.equal((await p.request.get(origin+'/review-samples')).status(),403);
   const [old]=await c.cookies();
   assert.equal(await p.evaluate(async()=> (await fetch('/api/private/logout',{method:'POST'})).status),200);
   assert.equal((await p.request.get(origin+'/api/private/session')).status(),401);
   await c.addCookies([old]);assert.equal((await p.request.get(origin+'/api/private/session')).status(),401);
   await c.close();
  }
 }
 assert.deepEqual(await readOwnerHistory(),historyBefore);
 // Functional reception operations, using actual existing fictional member and retained records.
 const member=await signIn('member',1280),receptionist=await signIn('receptionist',1280);
 const req=await post(member.p,'/api/member/service-requests/create',{service_code:'laser',callback_phone:'202-555-0101',request_id:crypto.randomUUID()});
 assert.equal(req.status(),200);const request=(await req.json()).request;
 assert.equal(request.status,'new');
 const changed=await post(receptionist.p,'/api/staff/service-requests/change',{id:request.id,from_status:'new',to_status:'contacted'});
 assert.equal(changed.status(),200);assert.equal((await changed.json()).request.status,'contacted');
 const queue=await receptionist.p.request.get(origin+'/api/staff/service-requests');assert.equal(queue.status(),200);
 assert.equal((await queue.json()).requests.records.find(r=>r.id===request.id).status,'contacted');
 // Reception may arrange a reviewed callback, but never manufacture provider coverage.
 const bookDate=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()+86400000));
 const choices=async id=>{const r=await receptionist.p.request.get(origin+'/api/staff/service-requests/slots?'+new URLSearchParams({id,date:bookDate}));assert.equal(r.status(),200);return (await r.json()).options.slots;};
 assert.deepEqual(await choices(request.id),[],'No reviewed provider shift means no offered times');
 const currentRoster=await ownerPage.request.get(origin+'/api/staff/roster');assert.equal(currentRoster.status(),200);
 const provider=(await currentRoster.json()).records.find(r=>r.role==='clinician'&&r.access_active);
 assert.ok(provider);
 const shift={staff_id:provider.staff_id,shift_id:crypto.randomUUID(),request_id:crypto.randomUUID(),expected_revision:0,action:'create',local_start:bookDate+'T09:00',local_end:bookDate+'T16:00',review_note:'Reviewed fictional provider coverage',reviewed:true};
 await denied(await post(receptionist.p,'/api/staff/workforce-calendar/shift',shift));
 const published=await post(ownerPage,'/api/staff/workforce-calendar/shift',shift);assert.equal(published.status(),200);
 const slots=await choices(request.id);assert.ok(slots.length>=3);
 const booking={id:request.id,starts_at:slots[0].start_at,resource:slots[0].resource,agreed:true};
 await denied(await post(member.p,'/api/staff/service-requests/book',booking));
 assert.equal((await post(receptionist.p,'/api/staff/service-requests/book',{...booking,agreed:false})).status(),400);
 const booked=await post(receptionist.p,'/api/staff/service-requests/book',booking);assert.equal(booked.status(),200);
 const {appointment}=await booked.json();assert.equal(appointment.status,'confirmed');assert.equal(appointment.starts_at,booking.starts_at);
 const replayBooking=await post(receptionist.p,'/api/staff/service-requests/book',booking);assert.equal(replayBooking.status(),200);assert.deepEqual((await replayBooking.json()).appointment,appointment);
 const moveOptions=await receptionist.p.request.get(origin+'/api/staff/schedule/reschedule-slots?'+new URLSearchParams({appointment_id:appointment.id,date:bookDate}));assert.equal(moveOptions.status(),200);
 const {options:move}=await moveOptions.json();assert.equal(move.expected_revision,0);assert.equal(move.expected_starts_at,appointment.starts_at);
 const replacement=move.slots.find(s=>Date.parse(s.start_at)>=Date.parse(appointment.ends_at));assert.ok(replacement);
 const changeTime={request_id:crypto.randomUUID(),appointment_id:appointment.id,expected_starts_at:move.expected_starts_at,expected_resource:move.expected_resource,expected_revision:move.expected_revision,starts_at:replacement.start_at,resource:replacement.resource,review_note:'customer_requested',reviewed:true,agreed:true};
 assert.equal((await post(receptionist.p,'/api/staff/schedule/reschedule',{...changeTime,reviewed:false})).status(),400);
 await denied(await post(member.p,'/api/staff/schedule/reschedule',changeTime));
 const moved=await post(receptionist.p,'/api/staff/schedule/reschedule',changeTime);assert.equal(moved.status(),200);
 const {appointment:updated}=await moved.json();assert.equal(updated.id,appointment.id);assert.equal(updated.revision,1);assert.equal(updated.prior.starts_at,appointment.starts_at);assert.equal(updated.starts_at,replacement.start_at);
 const repeated=await post(receptionist.p,'/api/staff/schedule/reschedule',changeTime);assert.equal(repeated.status(),200);assert.deepEqual((await repeated.json()).appointment,updated);
 assert.equal((await post(receptionist.p,'/api/staff/schedule/reschedule',{...changeTime,review_note:'schedule_correction'})).status(),409);
 assert.equal((await post(receptionist.p,'/api/staff/schedule/reschedule',{...changeTime,request_id:crypto.randomUUID()})).status(),409);
 const readSchedule=async()=>{const r=await receptionist.p.request.get(origin+'/api/staff/schedule?'+new URLSearchParams({date:bookDate}));assert.equal(r.status(),200);return (await r.json()).schedule.records.find(a=>a.id===appointment.id);};
 const retainedMove=await readSchedule();assert.equal(retainedMove.reschedule_revision,1);assert.equal(retainedMove.reschedule_history.length,1);assert.equal(retainedMove.reschedule_history[0].prior_starts_at,appointment.starts_at);assert.equal(retainedMove.starts_at,replacement.start_at);
 const readPatientAppointment=async()=>{const r=await member.p.request.get(origin+'/api/member/dashboard');assert.equal(r.status(),200);return (await r.json()).dashboard.appointments.find(a=>a.id===appointment.id);};
 assert.equal((await readPatientAppointment()).starts_at,replacement.start_at);
 // A separate member cannot see the first patient's appointment; released times are reusable.
 const secondBookingMember=await signIn('member2',375);
 const separateHistory=await secondBookingMember.p.request.get(origin+'/api/member/dashboard');assert.equal(separateHistory.status(),200);assert.ok(!(await separateHistory.json()).dashboard.appointments.some(a=>a.id===appointment.id));
 const another=await post(secondBookingMember.p,'/api/member/service-requests/create',{service_code:'laser',callback_phone:'202-555-0103',request_id:crypto.randomUUID()});assert.equal(another.status(),200);
 const secondRequest=(await another.json()).request;
 assert.equal((await post(receptionist.p,'/api/staff/service-requests/change',{id:secondRequest.id,from_status:'new',to_status:'contacted'})).status(),200);
 const beforeCancel=await choices(secondRequest.id);assert.ok(!beforeCancel.some(s=>s.start_at===replacement.start_at&&s.resource===replacement.resource));
 const cancellation={appointment_id:appointment.id,from_status:'confirmed',to_status:'cancelled',resource:null};
 await denied(await post(member.p,'/api/staff/schedule/change',cancellation));
 const cancelled=await post(receptionist.p,'/api/staff/schedule/change',cancellation);assert.equal(cancelled.status(),200);assert.equal((await cancelled.json()).appointment.status,'cancelled');
 const retainedCancellation=await readSchedule();assert.equal(retainedCancellation.status,'cancelled');assert.equal(retainedCancellation.reschedule_history.length,1);
 const patientCancellation=await readPatientAppointment();assert.equal(patientCancellation.status,'cancelled');assert.equal(patientCancellation.requested_at,replacement.start_at);
 const released=await choices(secondRequest.id);assert.ok(released.some(s=>s.start_at===replacement.start_at&&s.resource===replacement.resource));
 const cancelledReplay=await post(receptionist.p,'/api/staff/service-requests/book',booking);assert.equal(cancelledReplay.status(),200);assert.equal((await cancelledReplay.json()).appointment.status,'cancelled');
 assert.equal((await post(receptionist.p,'/api/staff/service-requests/change',{id:secondRequest.id,from_status:'contacted',to_status:'closed'})).status(),200);
 assert.equal(await secondBookingMember.p.evaluate(async()=> (await fetch('/api/private/logout',{method:'POST'})).status),200);await secondBookingMember.c.close();
 const issued=await post(member.p,'/api/member/check-in/issue',{});assert.equal(issued.status(),200);
 const {credential}=await issued.json();const scan=await post(receptionist.p,'/api/staff/check-in/scan',{token:credential.token});assert.equal(scan.status(),200);
 const {checkin}=await scan.json();assert.equal(checkin.identity_verified,false);assert.equal(checkin.eligibility_verified,false);assert.equal(checkin.clinical_clearance,'not_granted');assert.equal(checkin.redemption,'disabled');
 const reception=await receptionist.p.request.get(origin+'/api/staff/reception');assert.equal(reception.status(),200);
 const {reception:day}=await reception.json();const match=day.unlinked.find(r=>r.id===checkin.id);assert.ok(match);assert.equal(match.candidates.length,1);
 const arrival=await post(receptionist.p,'/api/staff/reception/arrive',{appointment_id:match.candidates[0].appointment_id,scan_id:checkin.id,reviewed:true});
 assert.equal(arrival.status(),200);assert.equal((await arrival.json()).arrival.method,'qr');
 const arrived=await receptionist.p.request.get(origin+'/api/staff/reception');
 assert.equal((await arrived.json()).reception.records.find(r=>r.id===match.candidates[0].appointment_id).arrival.method,'qr');
 await denied(await post(receptionist.p,'/api/owner/roster/change',{staff_id:receptionistId,request_id:crypto.randomUUID(),expected_role:'receptionist',expected_active:true,expected_revision:0,to_role:'manager',to_active:true,review_note:'Fictional escalation denial',reviewed:true}));
 const offboard=await post(ownerPage,'/api/owner/roster/change',{staff_id:receptionistId,request_id:crypto.randomUUID(),expected_role:'receptionist',expected_active:true,expected_revision:0,to_role:'receptionist',to_active:false,review_note:'Synthetic receptionist offboarding acceptance',reviewed:true});
 assert.equal(offboard.status(),200);const offboardRecord=(await offboard.json()).record;assert.equal(offboardRecord.roster_active,false);
 await denied(await receptionist.p.request.get(origin+'/api/private/session'));await denied(await receptionist.p.request.get(origin+'/api/staff/reception'));
 const retained=await ownerPage.request.get(origin+'/api/staff/roster');assert.equal(retained.status(),200);const roster=await retained.json();
 assert.equal(roster.records.find(r=>r.staff_id===receptionistId).access_active,false);
 assert.ok(roster.history.some(r=>r.staff_id===receptionistId&&r.result.roster_active===false));
 await member.p.evaluate(async()=> (await fetch('/api/private/logout',{method:'POST'})).status);await member.c.close();await receptionist.c.close();
 await ownerContext.close();
 // Actual local-only registration and recovery through the shared browser entrance.
 const makePassword=()=>randomBytes(24).toString('base64url');
 const formPost=(ctx,path,form)=>ctx.request.post(origin+path,{form,headers:{origin}});
 // Owner-controlled fictional workforce activation. No identity before single-use proof.
 const inviter=await signIn('owner',1280),inviteManager=await signIn('manager',375),invitePatient=await signIn('member2',375);
 const listStaff=async()=>{const r=await inviter.p.request.get(origin+'/api/staff/roster');assert.equal(r.status(),200);return (await r.json()).records;};
 const beforeInvites=await listStaff();
 assert.equal((await anonymous.request.get(origin+'/review-staff')).status(),401);
 for(const person of [inviteManager,invitePatient]){
  assert.equal(await person.p.locator('#staff-invitations-link').count(),0);
  assert.equal((await person.p.request.get(origin+'/review-staff')).status(),403);
  assert.equal((await formPost(person.c,'/review-staff',{action:'issue',username:'staff-demo-denied',role:'manager'})).status(),403);
 }
 await inviter.p.getByRole('link',{name:'Staff invitations',exact:true}).click();
 await inviter.p.getByRole('heading',{name:'Staff invitations',exact:true}).waitFor();
 const issue=async(name,role)=>{
  await inviter.p.getByLabel('Fictional staff username',{exact:true}).fill(name);
  await inviter.p.getByLabel('Assigned staff role',{exact:true}).selectOption(role);
  const [response]=await Promise.all([inviter.p.waitForResponse(r=>r.url()===origin+'/review-staff'&&r.request().method()==='POST'),inviter.p.getByRole('button',{name:'Create staff invitation',exact:true}).click()]);
  assert.equal(response.status(),201);assert.equal(response.headers()['referrer-policy'],'no-referrer');
  const code=await inviter.p.locator('#invitation-code').innerText();assert.match(code,/^[A-Za-z0-9_-]{43}$/);
  assert.equal(new URL(inviter.p.url()).search,'');assert.ok(!inviter.p.url().includes(code));
  await inviter.p.getByRole('link',{name:'Return to staff invitations',exact:true}).click();
  assert.equal(await inviter.p.locator('[data-invite-status="'+name+'"]').innerText(),'pending');
  assert.equal(await inviter.p.locator('#invitation-code').count(),0);return code;
 };
 assert.equal((await formPost(inviter.c,'/review-staff',{action:'issue',username:'staff-demo-owner',role:'owner'})).status(),400);
 assert.equal((await formPost(inviter.c,'/review-staff',{action:'issue',username:'demo-patient',role:'manager'})).status(),400);
 const staffName='staff-demo-reception',staffCode=await issue(staffName,'receptionist');
 assert.equal((await listStaff()).length,beforeInvites.length);
 assert.equal((await formPost(inviter.c,'/review-staff',{action:'issue',username:staffName,role:'manager'})).status(),409);
 assert.equal((await formPost(anonymous,'/register',{username:staffName,password:makePassword()})).status(),400);
 assert.equal((await formPost(anonymous,'/activate-staff',{username:staffName,password:makePassword(),invitation:staffCode,role:'owner'})).status(),400);
 assert.equal((await formPost(anonymous,'/activate-staff',{username:'staff-demo-mismatch',password:makePassword(),invitation:staffCode})).status(),401);
 const activate=async(name,code,width,role)=>{
  passwords[name]=makePassword();
  const c=await context(width),p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));
  await p.goto(origin+'/login');await p.getByRole('link',{name:'Activate a staff invitation',exact:true}).click();
  await p.getByLabel('Fictional staff username',{exact:true}).fill(name);
  await p.getByLabel('One-time invitation code',{exact:true}).fill(code);
  await p.getByLabel('New review password',{exact:true}).fill(passwords[name]);
  const [response]=await Promise.all([p.waitForResponse(r=>r.url()===origin+'/activate-staff'&&r.request().method()==='POST'),p.getByRole('button',{name:'Activate staff account',exact:true}).click()]);
  assert.equal(response.status(),201);await p.getByRole('heading',{name:'Staff account activated',exact:true}).waitFor();
  assert.equal((await c.request.get(origin+'/api/private/session')).status(),401);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  assert.deepEqual(await p.evaluate(()=>[localStorage.length,sessionStorage.length,document.cookie]),[0,0,'']);
  await c.close();
  const person=await signIn(name,width,role);
  assert.equal(person.session.registeredMember,false);
  await denied(await person.p.request.get(origin+'/api/owner/membership-review'));
  await denied(await person.p.request.get(origin+'/api/member/dashboard'));
  assert.equal((await person.p.request.get(origin+'/review-staff')).status(),403);
  return person;
 };
 const invitedReception=await activate(staffName,staffCode,375,'receptionist');
 assert.deepEqual(invitedReception.session.workspaces,['callbacks','schedule','reception','staffCheckin','staffTime','workforceCalendar']);
 await denied(await invitedReception.p.request.get(origin+'/api/staff/medications/overview'));
 const newRoster=(await listStaff()).filter(r=>!beforeInvites.some(old=>old.staff_id===r.staff_id));
 assert.equal(newRoster.length,1);assert.equal(newRoster[0].role,'receptionist');assert.equal(newRoster[0].access_active,true);
 assert.equal((await formPost(anonymous,'/activate-staff',{username:staffName,password:makePassword(),invitation:staffCode})).status(),401);
 await inviter.p.reload();assert.equal(await inviter.p.locator('[data-invite-status="'+staffName+'"]').innerText(),'used');
 const clinicianName='staff-demo-clinician',clinicianCode=await issue(clinicianName,'clinician');
 const invitedClinician=await activate(clinicianName,clinicianCode,1280,'clinician');
 assert.ok(invitedClinician.session.workspaces.includes('paidIv'));
 assert.ok(!invitedClinician.session.workspaces.includes('reception'));
 // Exercise the remaining two assignable roles without increasing production permissions.
 const invitedManagerName='staff-demo-manager',invitedManagerCode=await issue(invitedManagerName,'manager');
 const invitedManager=await activate(invitedManagerName,invitedManagerCode,1280,'manager');
 assert.ok(invitedManager.session.workspaces.includes('workforceRoster'));
 assert.ok(invitedManager.session.workspaces.includes('reception'));
 assert.ok(!invitedManager.session.workspaces.includes('paidIv'));
 assert.ok(!invitedManager.session.workspaces.includes('overview'));
 await denied(await invitedManager.p.request.get(origin+'/api/owner/time'));
 assert.equal(await invitedManager.p.evaluate(async()=> (await fetch('/api/private/logout',{method:'POST'})).status),200);await invitedManager.c.close();
 const invitedMaName='staff-demo-assistant',invitedMaCode=await issue(invitedMaName,'ma');
 const invitedMa=await activate(invitedMaName,invitedMaCode,375,'ma');
 assert.ok(invitedMa.session.workspaces.includes('staffTime'));assert.ok(invitedMa.session.workspaces.includes('workforceCalendar'));
 for(const view of ['workforceRoster','reception','callbacks','paidIv','overview'])assert.ok(!invitedMa.session.workspaces.includes(view));
 await denied(await invitedMa.p.request.get(origin+'/api/staff/roster'));await denied(await invitedMa.p.request.get(origin+'/api/staff/reception'));
 assert.equal(await invitedMa.p.evaluate(async()=> (await fetch('/api/private/logout',{method:'POST'})).status),200);await invitedMa.c.close();
 await inviter.p.reload();
 for(const name of [invitedManagerName,invitedMaName])assert.equal(await inviter.p.locator('[data-invite-status="'+name+'"]').innerText(),'used');
 const allActivated=(await listStaff()).filter(r=>!beforeInvites.some(old=>old.staff_id===r.staff_id));
 assert.deepEqual(allActivated.map(r=>r.role).sort(),['clinician','ma','manager','receptionist']);assert.ok(allActivated.every(r=>r.access_active===true));
 const revokedName='staff-demo-revoked',revokedCode=await issue(revokedName,'ma');
 await inviter.p.getByRole('button',{name:'Revoke '+revokedName,exact:true}).click();
 assert.equal(await inviter.p.locator('[data-invite-status="'+revokedName+'"]').innerText(),'revoked');
 assert.equal((await formPost(anonymous,'/activate-staff',{username:revokedName,password:makePassword(),invitation:revokedCode})).status(),401);
 const expiredName='staff-demo-expired',expiredCode=await issue(expiredName,'manager');
 clockOffset+=11*60*1000;
 assert.equal((await formPost(anonymous,'/activate-staff',{username:expiredName,password:makePassword(),invitation:expiredCode})).status(),401);
 await inviter.p.reload();assert.equal(await inviter.p.locator('[data-invite-status="'+expiredName+'"]').innerText(),'expired');
 assert.equal((await listStaff()).length,beforeInvites.length+4);
 const ended=await post(inviter.p,'/api/owner/roster/change',{staff_id:newRoster[0].staff_id,request_id:crypto.randomUUID(),expected_role:'receptionist',expected_active:true,expected_revision:0,to_role:'receptionist',to_active:false,review_note:'Synthetic invited employee offboarding',reviewed:true});
 assert.equal(ended.status(),200);await denied(await invitedReception.p.request.get(origin+'/api/private/session'));
 await invitedReception.c.close();
 // The script-free invitation page deliberately denies fetch via CSP. Return to the actual portal before testing its logout transport.
 await inviter.p.getByRole('link',{name:'Return to owner portal',exact:true}).click();
 await inviter.p.waitForURL(origin+'/portal');
 await inviter.p.waitForFunction(()=>document.getElementById('status').textContent==='Hosted review records loaded.');
 for(const person of [invitedClinician,inviteManager,invitePatient,inviter]){assert.equal(await person.p.evaluate(async()=> (await fetch('/api/private/logout',{method:'POST'})).status),200);await person.c.close();}
 const register=async(width,name)=>{
  passwords[name]=makePassword();
  const c=await context(width),p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));
  await p.goto(origin+'/login');await p.getByRole('link',{name:'Create a fictional patient account',exact:true}).click();
  await p.getByLabel('Fictional username',{exact:true}).fill(name);
  await p.getByLabel('New review password',{exact:true}).fill(passwords[name]);
  const [response]=await Promise.all([p.waitForResponse(r=>r.url()===origin+'/register'&&r.request().method()==='POST'),p.getByRole('button',{name:'Create patient account',exact:true}).click()]);
  assert.equal(response.status(),201);assert.equal(response.headers()['referrer-policy'],'no-referrer');
  const code=await p.locator('#recovery-code').innerText();assert.match(code,/^[A-Za-z0-9_-]{43}$/);
  assert.equal(new URL(p.url()).search,'');assert.ok(!p.url().includes(code));
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  assert.deepEqual(await p.evaluate(()=>[localStorage.length,sessionStorage.length,document.cookie]),[0,0,'']);
  assert.equal((await c.request.get(origin+'/api/private/session')).status(),401);
  await c.close();return code;
 };
 const firstName='demo-registration-a',secondName='demo-registration-b';
 const originalCode=await register(1280,firstName),otherCode=await register(375,secondName);
 assert.notEqual(originalCode,otherCode);
 assert.equal((await formPost(anonymous,'/register',{username:firstName,password:makePassword()})).status(),409);
 assert.equal((await formPost(anonymous,'/register',{username:'owner',password:makePassword()})).status(),400);
 assert.equal((await formPost(anonymous,'/register',{username:'demo-escalation',password:makePassword(),role:'owner'})).status(),400);
 assert.equal((await anonymous.request.post(origin+'/register',{form:{username:'demo-cross-site',password:makePassword()},headers:{origin:'https://foreign.example.invalid'}})).status(),403);
 const first=await signIn(firstName,1280),second=await signIn(secondName,375),duplicate=await signIn(firstName,375);
 for(const person of [first,second,duplicate]){
  const {dashboard}=await (await person.p.request.get(origin+'/api/member/dashboard')).json();
  assert.equal(dashboard.appointments.length,0);assert.equal(dashboard.orders.length,0);
  await denied(await person.p.request.get(origin+'/api/owner/membership-review'));
 }
 const retainedRequest=await post(first.p,'/api/member/service-requests/create',{service_code:'laser',callback_phone:'202-555-0102',request_id:crypto.randomUUID()});
 assert.equal(retainedRequest.status(),200);const {request:createdRequest}=await retainedRequest.json();
 const otherRequests=await second.p.request.get(origin+'/api/member/service-requests');assert.equal(otherRequests.status(),200);
 assert.equal((await otherRequests.json()).requests.records.length,0);
 const oldQr=await post(first.p,'/api/member/check-in/issue',{});assert.equal(oldQr.status(),200);
 const {credential:oldCredential}=await oldQr.json();
 const previousPassword=passwords[firstName],newPassword=makePassword();
 const recoveryContext=await context(375),recoveryPage=await recoveryContext.newPage();recoveryPage.on('pageerror',e=>errors.push(e.message));
 await recoveryPage.goto(origin+'/login');await recoveryPage.getByRole('link',{name:'Recover a patient account',exact:true}).click();
 await recoveryPage.getByLabel('Fictional username',{exact:true}).fill(firstName);
 await recoveryPage.getByLabel('One-time recovery code',{exact:true}).fill(originalCode);
 await recoveryPage.getByLabel('New review password',{exact:true}).fill(newPassword);
 const [recoveryResponse]=await Promise.all([recoveryPage.waitForResponse(r=>r.url()===origin+'/recover'&&r.request().method()==='POST'),recoveryPage.getByRole('button',{name:'Reset patient password',exact:true}).click()]);
 assert.equal(recoveryResponse.status(),200);assert.equal(recoveryResponse.headers()['referrer-policy'],'no-referrer');
 const nextCode=await recoveryPage.locator('#recovery-code').innerText();assert.match(nextCode,/^[A-Za-z0-9_-]{43}$/);assert.notEqual(nextCode,originalCode);
 assert.equal(new URL(recoveryPage.url()).search,'');assert.ok(!recoveryPage.url().includes(nextCode));
 assert.deepEqual(await recoveryPage.evaluate(()=>[localStorage.length,sessionStorage.length,document.cookie]),[0,0,'']);
 assert.equal((await recoveryContext.request.get(origin+'/api/private/session')).status(),401);
 for(const person of [first,duplicate]){
  assert.equal((await person.p.request.get(origin+'/api/private/session')).status(),401);
  assert.equal((await person.p.request.get(origin+'/api/member/dashboard')).status(),401);
  await person.c.close();
 }
 const scanManager=await signIn('manager',375);
 const staleQr=await post(scanManager.p,'/api/staff/check-in/scan',{token:oldCredential.token});assert.ok([401,403,404,409].includes(staleQr.status()));
 assert.equal((await formPost(anonymous,'/recover',{username:firstName,recovery:originalCode,password:makePassword()})).status(),401);
 assert.equal((await formPost(anonymous,'/recover',{username:secondName,recovery:nextCode,password:makePassword()})).status(),401);
 assert.equal((await formPost(anonymous,'/recover',{username:'owner',recovery:nextCode,password:makePassword()})).status(),400);
 assert.equal((await formPost(anonymous,'/login',{username:firstName,password:previousPassword})).status(),401);
 passwords[firstName]=newPassword;
 const recovered=await signIn(firstName,375),saved=await recovered.p.request.get(origin+'/api/member/service-requests');
 assert.equal(saved.status(),200);assert.equal((await saved.json()).requests.records.find(r=>r.id===createdRequest.id).status,'new');
 assert.equal((await second.p.request.get(origin+'/api/private/session')).status(),200);
 for(const person of [recovered,second,scanManager]){assert.equal(await person.p.evaluate(async()=> (await fetch('/api/private/logout',{method:'POST'})).status),200);await person.c.close();}
 await recoveryContext.close();
 const expired=await signIn('member',375);clockOffset+=31*60*1000;
 assert.equal((await expired.p.request.get(origin+'/api/private/session')).status(),401);
 assert.equal((await expired.p.request.get(origin+'/api/member/dashboard')).status(),401);await expired.c.close();
 // One old-password rejection above plus four incorrect owner passwords is the unchanged five-failure limit.
 for(let i=0;i<4;i++){const response=await anonymous.request.post(origin+'/login',{form:{username:'owner',password:'incorrect-review-password'},headers:{origin}});assert.equal(response.status(),401);}
 assert.equal((await anonymous.request.post(origin+'/login',{form:{username:'owner',password:passwords.owner},headers:{origin}})).status(),429);
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('Unified local review launcher passed: actual restricted PostgreSQL, one HTTPS login, desktop/mobile owner, manager, clinician, MA, receptionist and two separate members; receptionist explicit permission isolation, own employee records, callback, QR arrival, retained offboarding and revoked access; prior patient, medication and session safeguards; actual fictional registration and one-time recovery, canonical session and QR revocation, replay and privilege denial; owner-only staff invitation, canonical activation, single-use/revoked/expired proof denial and invited staff offboarding; all four assignable invitation roles, receptionist reviewed provider-coverage booking/reschedule/cancellation, replay/stale revision denial, retained history and released availability.');
}finally{await browser?.close();await runtime?.close();await rm(temp,{recursive:true,force:true});}
