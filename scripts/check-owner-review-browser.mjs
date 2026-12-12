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
 const passwords=Object.fromEntries(['owner','manager','clinician','ma','member','member2'].map(r=>[r,randomBytes(24).toString('base64url')]));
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
 const signIn=async(role,width)=>{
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
  const session=await response.json();assert.equal(session.role,role==='member2'?'member':role);
  assert.equal(session.registeredMember,['member','member2'].includes(role));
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
 await ownerContext.close();
 const expired=await signIn('member',375);clockOffset=31*60*1000;
 assert.equal((await expired.p.request.get(origin+'/api/private/session')).status(),401);
 assert.equal((await expired.p.request.get(origin+'/api/member/dashboard')).status(),401);await expired.c.close();
 for(let i=0;i<5;i++){const response=await anonymous.request.post(origin+'/login',{form:{username:'owner',password:'incorrect-review-password'},headers:{origin}});assert.equal(response.status(),401);}
 assert.equal((await anonymous.request.post(origin+'/login',{form:{username:'owner',password:passwords.owner},headers:{origin}})).status(),429);
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('Unified local review launcher passed: actual restricted PostgreSQL, one HTTPS login, desktop/mobile owner, manager, clinician, MA and two separate members; role and member isolation, read-only history, session expiry, logout and stale cookie denial; prior workforce, medication and login safeguards.');
}finally{await browser?.close();await runtime?.close();await rm(temp,{recursive:true,force:true});}
