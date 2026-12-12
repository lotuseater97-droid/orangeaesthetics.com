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
 const passwords=Object.fromEntries(['owner','manager','clinician','ma'].map(r=>[r,randomBytes(24).toString('base64url')]));
 await assert.rejects(()=>startOwnerReview({env:{OA_DISPOSABLE_POSTGRES:'1'},tls,passwords,port:0}),/Explicit local owner review/);
 await assert.rejects(()=>startOwnerReview({env:{OA_OWNER_REVIEW:'1',OA_DISPOSABLE_POSTGRES:'1',DATABASE_URL:'blocked'},tls,passwords,port:0}),/Remove external/);
 await assert.rejects(()=>startOwnerReview({env:{OA_OWNER_REVIEW:'1',OA_DISPOSABLE_POSTGRES:'1'},tls,passwords:{owner:'short'},port:0}),/Distinct temporary/);
 runtime=await startOwnerReview({env:{OA_OWNER_REVIEW:'1',OA_DISPOSABLE_POSTGRES:'1'},tls,passwords,port:0});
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
  await p.getByLabel('Username',{exact:true}).fill(role);await p.getByLabel('Review password',{exact:true}).fill(passwords[role]);
  const [submitted]=await Promise.all([p.waitForResponse(r=>r.url()===origin+'/login'&&r.request().method()==='POST'),p.getByRole('button',{name:'Sign in',exact:true}).click()]);
  assert.equal(submitted.status(),303,'Valid same-origin browser login must redirect');
  assert.equal((await submitted.request().allHeaders()).origin,origin);
  assert.equal(submitted.headers().location,'/portal');await p.waitForURL(origin+'/portal');
  await p.waitForFunction(()=>document.getElementById('status').textContent==='Hosted review records loaded.');
  assert.equal((await p.request.get(origin+'/api/private/session')).status(),200);
  const cookies=await c.cookies();assert.equal(cookies.length,1);assert.equal(cookies[0].httpOnly,true);assert.equal(cookies[0].secure,true);assert.equal(cookies[0].sameSite,'Strict');
  assert.deepEqual(await p.evaluate(()=>[localStorage.length,sessionStorage.length,document.cookie]),[0,0,'']);
  return {c,p};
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
 const {c,p}=await signIn('clinician',375);await p.locator('[data-view="medicationInventory"]').click();await p.waitForFunction(()=>document.getElementById('status').textContent==='Hosted review records loaded.');
 assert.equal(await p.locator('#medication-receiving').count(),0);assert.equal(await p.locator('.medication-summary').count(),0);assert.equal((await p.request.get(origin+'/review-samples')).status(),403);await c.close();
 for(let i=0;i<5;i++){const response=await anonymous.request.post(origin+'/login',{form:{username:'owner',password:'incorrect-review-password'},headers:{origin}});assert.equal(response.status(),401);}
 assert.equal((await anonymous.request.post(origin+'/login',{form:{username:'owner',password:passwords.owner},headers:{origin}})).status(),429);
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('Owner review launcher passed: actual restricted PostgreSQL, local HTTPS login, desktop/mobile owner dashboard, workforce calendar, medication sample and role privacy, cookie isolation, logout, cross-origin and brute-force denial.');
}finally{await browser?.close();await runtime?.close();await rm(temp,{recursive:true,force:true});}
