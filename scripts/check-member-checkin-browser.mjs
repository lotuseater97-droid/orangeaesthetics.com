// Actual browser/manual entry; no camera access or screenshots of live token.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {startDisposablePostgres} from '../app/db/local-postgres-fixture.mjs';
import {createLocalMemberAuth} from '../app/db/local-member-auth.mjs';
import {startLocalBackend} from '../app/server/local-backend.mjs';
import {syntheticIds as i} from '../app/lib/synthetic-business-store.mjs';
const {chromium}=await import(pathToFileURL(process.env.OA_PLAYWRIGHT_MODULE).href);
const output=process.env.OA_PORTAL_OUTPUT??'/tmp/oa-checkin-review';await mkdir(output,{recursive:true});
const db=await startDisposablePostgres(),staffToken=randomBytes(32).toString('base64url');let runtime,browser;const results=[],errors=[],external=[];
try{
 runtime=await startLocalBackend({sessions:[{token:staffToken,user_id:i.ma,organization_id:i.org,active:true,mfaVerified:true,expiresAt:Date.now()+600000}],memberAuth:createLocalMemberAuth({db})});
 browser=await chromium.launch({headless:true});
 for(const width of [1280,375]){
  const contexts=await Promise.all([0,1].map(()=>browser.newContext({viewport:{width,height:900}})));
  try{
   for(const context of contexts)await context.route('**/*',route=>{if(new URL(route.request().url()).origin===runtime.origin)return route.continue();external.push(route.request().resourceType());return route.abort();});
   const [member,staff]=await Promise.all(contexts.map(c=>c.newPage()));
   for(const page of [member,staff])page.on('pageerror',e=>errors.push(e.message));
   const wait=(page,expected)=>page.waitForFunction(value=>document.getElementById('status').textContent===value,expected);
   await member.goto(runtime.origin+'/portal');
   await member.getByRole('button',{name:'Create free account',exact:true}).click();
   const username='demo-'+randomBytes(8).toString('hex'),password=randomBytes(20).toString('base64url');
   await member.locator('#member-signup-username').fill(username);await member.locator('#member-signup-password').fill(password);
   await member.getByRole('button',{name:'Create free demo account',exact:true}).click();await wait(member,'Synthetic records loaded.');
   await member.getByRole('button',{name:'My check-in',exact:true}).click();await wait(member,'Synthetic records loaded.');
   await member.getByRole('button',{name:'Generate check-in code',exact:true}).click();await wait(member,'Demo check-in code ready.');
   const code=await member.locator('#member-checkin-code').innerText();assert.match(code,/^oa1_[A-Za-z0-9_-]{43}$/);
   assert.deepEqual(await member.evaluate(()=>({local:localStorage.length,session:sessionStorage.length})),{local:0,session:0});
   await staff.goto(runtime.origin+'/portal');
   await staff.locator('#fixture-token').fill(staffToken);await staff.getByRole('button',{name:'Open workspace'}).click();await wait(staff,'Synthetic records loaded.');
   await staff.getByRole('button',{name:'Member check-in',exact:true}).click();await wait(staff,'Synthetic records loaded.');
   await staff.locator('#staff-checkin-code').fill(code);await staff.getByRole('button',{name:'Check in demo member'}).click();
   await wait(staff,'Demo arrival recorded for '+username+'. Identity, benefits and clinical clearance are not verified.');
   assert.equal(await staff.locator('#staff-checkin-code').inputValue(),'');
   assert.match(await staff.locator('#content').innerText(),/Identity verification required/);
   await staff.locator('#staff-checkin-code').fill(code);await staff.getByRole('button',{name:'Check in demo member'}).click();
   await wait(staff,'Code unavailable. Ask the member to generate a fresh code. Check recent arrivals before retrying.');
   assert.equal(await staff.locator('tbody tr').filter({hasText:username}).count(),1);
   await member.getByRole('button',{name:'My account',exact:true}).click();await wait(member,'Synthetic records loaded.');
   assert.equal(await member.locator('#member-checkin-code').count(),0);
   for(const page of [member,staff])assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2));
   // Only after code and scan input have been cleared.
   await staff.screenshot({path:join(output,'staff-checkin-'+width+'.png'),fullPage:true});
   results.push({width,issue:true,staffScan:true,replayDenied:true,noIdentityClearance:true,noTokenStorage:true});
  }finally{for(const c of contexts)await c.close();}
 }
 assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
 await writeFile(join(output,'member-checkin-results.json'),JSON.stringify({synthetic:true,results},null,2));
 console.log('Disposable member check-in passed: manual code entry, single consume, staff scope, replay denial and responsive views.');
}finally{try{if(browser)await browser.close();}finally{try{if(runtime)await runtime.close();}finally{await db.close();}}}
