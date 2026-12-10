// Default callback-only member + manager browser flow; no real contact or booking.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {startDisposablePostgres} from '../app/db/local-postgres-fixture.mjs';
import {createLocalMemberAuth} from '../app/db/local-member-auth.mjs';
import {startLocalBackend} from '../app/server/local-backend.mjs';
import {syntheticIds as i} from '../app/lib/synthetic-business-store.mjs';
import {businessLocalTime,parseBusinessLocalTime} from '../app/lib/business-local-time.mjs';
const {chromium}=await import(pathToFileURL(process.env.OA_PLAYWRIGHT_MODULE).href);
const output=process.env.OA_PORTAL_OUTPUT??'/tmp/oa-callback-review';
await mkdir(output,{recursive:true});
const db=await startDisposablePostgres(),staffToken=randomBytes(32).toString('base64url');
let runtime,browser,fixtureNow=Date.now();const results=[],errors=[],external=[];
try{
 runtime=await startLocalBackend({sessions:[{token:staffToken,user_id:i.manager,organization_id:i.org,active:true,mfaVerified:true,expiresAt:Date.now()+60*86400000}],now:()=>fixtureNow,memberAuth:createLocalMemberAuth({db,now:()=>fixtureNow})});
 browser=await chromium.launch({headless:true});
 for(const width of [1280,375]){
  const contexts=await Promise.all([0,1].map(()=>browser.newContext({viewport:{width,height:900}})));
  try{
   for(const c of contexts)await c.route('**/*',route=>{if(new URL(route.request().url()).origin===runtime.origin)return route.continue();external.push(route.request().resourceType());return route.abort();});
   const [member,staff]=await Promise.all(contexts.map(c=>c.newPage()));
   for(const page of [member,staff])page.on('pageerror',e=>errors.push(e.message));
   const wait=(page,expected)=>page.waitForFunction(value=>document.getElementById('status').textContent===value,expected);
   const go=async(page,name)=>{await page.locator('#workspace-nav').getByRole('button',{name,exact:true}).click();await wait(page,'Synthetic records loaded.');};
   const username='demo-'+randomBytes(8).toString('hex'),password=randomBytes(20).toString('base64url');
   await member.goto(runtime.origin+'/portal');
   await member.getByRole('button',{name:'Create free account',exact:true}).click();
   await member.locator('#member-signup-username').fill(username);
   await member.locator('#member-signup-password').fill(password);
   const login=member.waitForResponse(r=>r.url().endsWith('/api/demo-member/login')&&r.status()===200);
   await member.getByRole('button',{name:'Create free demo account',exact:true}).click();await wait(member,'Synthetic records loaded.');
   const token=(await (await login).json()).token;
   await go(member,'Service requests');
   assert.match(await member.locator('#content').innerText(),/Our staff will call you/);
   assert.equal(await member.locator('#content input[type="date"],#content input[type="time"],#appointment-time,#appointment-date').count(),0);
   assert.equal(await member.getByRole('button',{name:'Find appointment times'}).count(),0);
   assert.equal((await fetch(runtime.origin+'/api/member/appointment-options',{headers:{authorization:'Bearer '+token}})).status,403);
   await member.locator('#callback-service').selectOption('iv_wellness');
   await member.locator('#callback-phone').fill('714-921-3870');
   assert.equal(await member.locator('#callback-phone').evaluate(e=>e.checkValidity()),false);
   const phone=width===1280?'202-555-0101':'202-555-0102';
   await member.locator('#callback-phone').fill(phone);
   assert.equal(await member.locator('#callback-phone').evaluate(e=>e.checkValidity()),true);
   await member.getByRole('button',{name:'Request a callback',exact:true}).click();await wait(member,'Demo service request received. Staff callback pending.');
   assert.match(await member.locator('tbody tr').innerText(),/awaiting callback/);
   assert.equal(await member.locator('tbody tr').count(),1);
   await member.screenshot({path:join(output,'member-service-requests-'+width+'.png'),fullPage:true});
   await staff.goto(runtime.origin+'/portal');
   await staff.locator('#fixture-token').fill(staffToken);await staff.getByRole('button',{name:'Open workspace'}).click();await wait(staff,'Synthetic records loaded.');
   await staff.bringToFront();
   await staff.waitForFunction(()=>document.getElementById('reception-requests-text').textContent==='1 awaiting callback · 0 contacted');
   await go(staff,'Service requests');
   const row=staff.locator('tbody tr').filter({hasText:username});assert.equal(await row.count(),1);
   assert.match(await row.innerText(),/IV wellness/);assert.ok((await row.innerText()).includes(phone));
   await row.getByRole('button',{name:'Mark contacted',exact:true}).click();await wait(staff,'Demo callback queue updated.');
   assert.match(await row.innerText(),/contacted/);
   await staff.screenshot({path:join(output,'staff-callback-queue-'+width+'.png'),fullPage:true});
   const prior=width===1280?0:2;
   assert.equal((await db.query('SELECT count(*)::int AS n FROM public.oa_appointments')).rows[0].n,prior);
   assert.equal((await db.query('SELECT count(*)::int AS n FROM public.oa_resource_reservations')).rows[0].n,prior);
   await row.getByRole('button',{name:'Arrange appointment',exact:true}).click();
   let date;
   for(let d=3;d<12;d++){const local=businessLocalTime(fixtureNow+d*86400000).slice(0,10);if(new Date(local+'T00:00:00Z').getUTCDay()===(width===1280?1:2)){date=local;break;}}
   assert.ok(date);
   await staff.locator('#callback-booking-date').fill(date);
   await staff.getByRole('button',{name:'Find staff appointment times',exact:true}).click();await wait(staff,'Staff appointment times loaded.');
   assert.ok(await staff.locator('#callback-booking-time option').count()>0);
   assert.equal(await staff.locator('#callback-booking-agreed').isChecked(),false);
   await staff.getByRole('button',{name:'Confirm staff appointment',exact:true}).click();
   assert.equal(await staff.locator('#callback-booking-agreed').evaluate(e=>e.checkValidity()),false);
   assert.equal((await db.query('SELECT count(*)::int AS n FROM public.oa_appointments')).rows[0].n,prior);
   await staff.locator('#callback-booking-agreed').check();
   await staff.getByRole('button',{name:'Confirm staff appointment',exact:true}).click();await wait(staff,'Demo appointment confirmed by staff.');
   assert.match(await row.innerText(),/Appointment confirmed/);
   await staff.bringToFront();
   await staff.waitForFunction(()=>document.getElementById('reception-requests-text').textContent==='0 awaiting callback · 0 contacted',null,{timeout:15000});
   await staff.screenshot({path:join(output,'staff-confirmed-callback-'+width+'.png'),fullPage:true});
   await member.locator('#refresh').click();await wait(member,'Synthetic records loaded.');
   assert.match(await member.locator('tbody tr').filter({hasText:'IV wellness'}).innerText(),/closed/);
   assert.match(await member.locator('tbody tr').filter({hasText:'demo iv visit'}).innerText(),/confirmed/);
   assert.equal(await member.locator('#content input[type="date"],#appointment-time,#callback-booking-date').count(),0);
   assert.equal((await db.query('SELECT count(*)::int AS n FROM public.oa_appointments')).rows[0].n,prior+1);
   assert.equal((await db.query('SELECT count(*)::int AS n FROM public.oa_resource_reservations')).rows[0].n,prior+1);
   for(const page of [member,staff]){
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2));
    assert.deepEqual(await page.evaluate(()=>({local:localStorage.length,session:sessionStorage.length})),{local:0,session:0});
   }
   // The actual public source form must reach the same protected staff queue, without signup.
   await member.goto(runtime.origin+'/appointment-request.html');
   await member.getByRole('heading',{name:'Request a service.'}).waitFor();
   assert.match(await member.locator('main').innerText(),/Fictional details only/);
   assert.equal(await member.locator('main input[type="date"],main input[type="time"],main input[type="password"]').count(),0);
   await member.locator('#full-name').fill('Demo Customer Public-'+width);
   await member.locator('#email').fill('demo-public-'+width+'@example.invalid');
   await member.locator('#phone').fill('202-555-0103');
   assert.equal(await member.locator('#phone').evaluate(e=>e.checkValidity()),true);
   await member.locator('#service').selectOption('Skin rejuvenation');
   await member.getByRole('button',{name:'Request a callback',exact:true}).click();
   await member.waitForFunction(()=>document.getElementById('appointment-message').textContent.includes('No appointment has been booked.'));
   assert.equal(await member.locator('#full-name').inputValue(),'');
   await member.screenshot({path:join(output,'public-callback-confirmed-'+width+'.png'),fullPage:true});
   await staff.bringToFront();
   // New public submission becomes visible in the manager notification without a manual refresh.
   await staff.waitForFunction(()=>document.getElementById('reception-requests-text').textContent==='1 awaiting callback · 0 contacted',null,{timeout:15000});
   await staff.getByRole('button',{name:'Open callback queue',exact:true}).click();await wait(staff,'Synthetic records loaded.');
   const guest=staff.locator('tbody tr').filter({hasText:'Demo Customer Public-'+width});
   assert.equal(await guest.count(),1);assert.match(await guest.innerText(),/Guest · public website/);
   assert.match(await guest.innerText(),/Skin rejuvenation/);assert.ok((await guest.innerText()).includes('demo-public-'+width+'@example.invalid'));
   await guest.getByRole('button',{name:'Mark contacted',exact:true}).click();await wait(staff,'Demo callback queue updated.');
   assert.match(await guest.innerText(),/contacted/);
   await guest.getByRole('button',{name:'Arrange appointment',exact:true}).click();
   await staff.locator('#callback-booking-date').fill(date);
   await staff.getByRole('button',{name:'Find staff appointment times',exact:true}).click();await wait(staff,'Staff appointment times loaded.');
   await staff.locator('#callback-booking-agreed').check();
   await staff.getByRole('button',{name:'Confirm staff appointment',exact:true}).click();await wait(staff,'Demo appointment confirmed by staff.');
   assert.match(await guest.innerText(),/Appointment confirmed/);
   assert.equal((await db.query('SELECT count(*)::int AS n FROM public.oa_appointments')).rows[0].n,prior+2);
   assert.equal((await db.query('SELECT count(*)::int AS n FROM public.oa_resource_reservations')).rows[0].n,prior+2);
   assert.equal((await db.query('SELECT count(*)::int AS n FROM oa_private.fixture_member_accounts')).rows[0].n,width===1280?1:2);
   await staff.screenshot({path:join(output,'staff-guest-booking-'+width+'.png'),fullPage:true});
   await go(staff,'Scheduling');await staff.locator('#schedule-date').fill(date);
   await staff.getByRole('button',{name:'View date'}).click();await wait(staff,'Synthetic records loaded.');
   assert.match(await staff.locator('tbody tr').filter({hasText:'Demo Customer Public-'+width}).innerText(),/confirmed/);
   // Move both confirmed bookings to the next operating date, preserving IDs and reception flow.
   const oldDate=date;const replacement=new Date(date+'T00:00:00Z');replacement.setUTCDate(replacement.getUTCDate()+1);date=replacement.toISOString().slice(0,10);
   const priorBookings=(await db.query("SELECT a.id,r.id AS reservation_id,a.requested_at FROM public.oa_appointments a JOIN public.oa_resource_reservations r ON r.appointment_id=a.id WHERE a.requested_at>=$1 AND a.requested_at<$2 ORDER BY a.id",[parseBusinessLocalTime(oldDate+'T00:00'),parseBusinessLocalTime(date+'T00:00')])).rows;assert.equal(priorBookings.length,2);
   for(const booking of priorBookings){
    const move=staff.locator('[data-appointment-reschedule="'+booking.id+'"]');await move.locator('summary').click();
    await move.getByLabel('Replacement appointment date',{exact:true}).fill(date);await move.getByRole('button',{name:'Find replacement times',exact:true}).click();await wait(staff,'Replacement times loaded.');
    await move.getByLabel('Invented reschedule review note',{exact:true}).fill('Invented agreed replacement visit');
    await move.getByRole('checkbox',{name:'I reviewed the replacement reservation and confirmed the invented customer agreed.'}).check();
    await move.getByRole('button',{name:'Save reviewed appointment reschedule',exact:true}).click();await wait(staff,'Reviewed appointment reschedule saved.');
   }
   await staff.locator('#schedule-date').fill(date);await staff.getByRole('button',{name:'View date'}).click();await wait(staff,'Synthetic records loaded.');
   assert.equal(await staff.locator('tbody tr').count(),2);assert.match(await staff.locator('#content').innerText(),/Retained reschedule/);
   for(const booking of priorBookings){const saved=(await db.query('SELECT id,starts_at FROM public.oa_resource_reservations WHERE appointment_id=$1',[booking.id])).rows[0];assert.equal(saved.id,booking.reservation_id);assert.notDeepEqual(saved.starts_at,booking.requested_at);}
   await staff.screenshot({path:join(output,'staff-reviewed-reschedule-'+width+'.png'),fullPage:true});
   await go(staff,'Service requests');await staff.getByLabel('Callback status filter',{exact:true}).selectOption('closed');await staff.getByLabel('Find callback customer or request',{exact:true}).fill('demo-public-'+width+'@example.invalid');await staff.getByRole('button',{name:'Apply callback filters',exact:true}).click();await wait(staff,'Synthetic records loaded.');assert.equal(await staff.locator('tbody tr').count(),1);assert.match(await staff.locator('tbody tr').innerText(),/Appointment confirmed/);await staff.getByRole('button',{name:'Clear callback filters',exact:true}).click();await wait(staff,'Synthetic records loaded.');
   // Advance only the disposable backend clock to the confirmed visit date.
   fixtureNow=Date.parse(parseBusinessLocalTime(date+'T08:00'));
   await member.goto(runtime.origin+'/portal');
   await member.locator('#member-login-username').fill(username);await member.locator('#member-login-password').fill(password);
   await member.getByRole('button',{name:'Sign in as member',exact:true}).click();await wait(member,'Synthetic records loaded.');
   await go(member,'My check-in');await member.getByRole('button',{name:'Generate check-in code',exact:true}).click();await wait(member,'Demo check-in code ready.');
   const code=await member.locator('#member-checkin-code').innerText();
   await staff.bringToFront();await go(staff,'Member check-in');
   await staff.locator('#staff-checkin-code').fill(code);await staff.getByRole('button',{name:'Check in demo member',exact:true}).click();
   await wait(staff,'Demo arrival recorded for '+username+'. Identity, benefits and clinical clearance are not verified.');
   await go(staff,'Daily reception');
   const scanRow=staff.locator('tbody tr').filter({has:staff.getByRole('button',{name:'Link QR arrival',exact:true})});
   assert.equal(await scanRow.count(),1);
   await scanRow.locator('select').selectOption({index:1});
   await scanRow.getByRole('checkbox').check();
   await scanRow.getByRole('button',{name:'Link QR arrival',exact:true}).click();await wait(staff,'Demo appointment arrival recorded.');
   assert.match(await staff.locator('tbody tr').filter({hasText:username}).innerText(),/Recorded · QR/);
   const guestArrival=staff.locator('tbody tr').filter({hasText:'Demo Customer Public-'+width});
   await guestArrival.getByRole('checkbox').check();
   await guestArrival.getByRole('button',{name:'Record guest arrival',exact:true}).click();await wait(staff,'Demo appointment arrival recorded.');
   assert.match(await guestArrival.innerText(),/Recorded · Staff guest/);
   assert.equal((await db.query('SELECT count(*)::int AS n FROM oa_private.fixture_appointment_arrivals')).rows[0].n,prior+2);
   await staff.screenshot({path:join(output,'daily-reception-'+width+'.png'),fullPage:true});
   for(const page of [member,staff])assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2));
   results.push({width,callbackOnly:true,timeSelectionDenied:true,staffContacted:true,agreementRequired:true,noReservationBeforeStaffConfirmation:true,staffConfirmed:true,actualPublicForm:true,sharedQueue:true,noGuestAccount:true,guestStaffBooking:true,automaticCallbackCounts:true,memberQrArrival:true,guestManualArrival:true});
  }finally{for(const c of contexts)await c.close();}
 }
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 await writeFile(join(output,'service-request-results.json'),JSON.stringify({synthetic:true,results},null,2));
 console.log('Default callback-only service requests passed on desktop and mobile.');
}finally{try{if(browser)await browser.close();}finally{try{if(runtime)await runtime.close();}finally{await db.close();}}}
