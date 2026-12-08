// Actual member and owner/manager browser flows over disposable PostgreSQL; no live bookings.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {startDisposablePostgres} from '../app/db/local-postgres-fixture.mjs';
import {createLocalMemberAuth} from '../app/db/local-member-auth.mjs';
import {startLocalBackend} from '../app/server/local-backend.mjs';
import {businessLocalTime} from '../app/lib/business-local-time.mjs';
import {syntheticIds as i} from '../app/lib/synthetic-business-store.mjs';
const {chromium}=await import(pathToFileURL(process.env.OA_PLAYWRIGHT_MODULE).href);
const output=process.env.OA_PORTAL_OUTPUT??'/tmp/oa-appointment-review';await mkdir(output,{recursive:true});
const db=await startDisposablePostgres(),staffToken=randomBytes(32).toString('base64url');
let browser,runtime;const results=[],errors=[],external=[];
try{
 runtime=await startLocalBackend({sessions:[{token:staffToken,user_id:i.manager,organization_id:i.org,active:true,mfaVerified:true,expiresAt:Date.now()+600000}],memberAuth:createLocalMemberAuth({db,enableMemberTimeSelectionForTests:true})});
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
   await member.getByRole('button',{name:'Create free demo account',exact:true}).click();
   await wait(member,'Synthetic records loaded.');
   await go(member,'Appointments');
   assert.match(await member.locator('#content').innerText(),/No records/);
   let date;
   for(let d=3;d<12;d++){const value=businessLocalTime(Date.now()+d*86400000).slice(0,10);if(new Date(value+'T00:00:00Z').getUTCDay()===0){date=value;break;}}
   assert.ok(date);
   await member.locator('#appointment-date').fill(date);
   await member.getByRole('button',{name:'Find appointment times'}).click();await wait(member,'No sample times available.');
   let day;
   for(let d=3;d<12;d++){const value=businessLocalTime(Date.now()+d*86400000).slice(0,10);if(new Date(value+'T00:00:00Z').getUTCDay()===(width===1280?1:2)){day=value;break;}}
   assert.ok(day);
   await member.locator('#appointment-date').fill(day);
   await member.getByRole('button',{name:'Find appointment times'}).click();await wait(member,'Sample appointment times loaded.');
   assert.equal(await member.locator('#appointment-time option').count(),18);
   await member.screenshot({path:join(output,'appointment-options-'+width+'.png'),fullPage:true});
   await member.getByRole('button',{name:'Send demo request'}).click();await wait(member,'Demo appointment requested. Await staff review.');
   assert.match(await member.locator('tbody tr').innerText(),/requested/);
   assert.equal(await member.locator('tbody tr').count(),1);
   await staff.goto(runtime.origin+'/portal');
   await staff.locator('#fixture-token').fill(staffToken);await staff.getByRole('button',{name:'Open workspace'}).click();await wait(staff,'Synthetic records loaded.');
   await go(staff,'Scheduling');await staff.locator('#schedule-date').fill(day);
   await staff.getByRole('button',{name:'View date'}).click();await wait(staff,'Synthetic records loaded.');
   const row=staff.locator('tbody tr').filter({hasText:username});assert.equal(await row.count(),1);
   await row.locator('select').selectOption('pair_a');
   await row.getByRole('button',{name:'Reserve for review'}).click();await wait(staff,'Demo schedule updated.');
   assert.match(await row.innerText(),/under review/);
   assert.match(await row.innerText(),/Sample provider A \/ Room A/);
   await row.getByRole('button',{name:'Confirm',exact:true}).click();await wait(staff,'Demo schedule updated.');
   assert.match(await row.innerText(),/confirmed/);
   await staff.screenshot({path:join(output,'appointment-schedule-'+width+'.png'),fullPage:true});
   await member.locator('#refresh').click();await wait(member,'Synthetic records loaded.');
   assert.match(await member.locator('tbody tr').innerText(),/confirmed/);
   await member.getByRole('button',{name:'Cancel request'}).click();await wait(member,'Demo appointment cancelled.');
   assert.match(await member.locator('tbody tr').innerText(),/cancelled/);
   await staff.locator('#refresh').click();await wait(staff,'Synthetic records loaded.');
   assert.match(await row.innerText(),/cancelled/);
   for(const page of [member,staff]){
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2),'Appointment page horizontal overflow');
    assert.deepEqual(await page.evaluate(()=>({local:localStorage.length,session:sessionStorage.length})),{local:0,session:0});
   }
   results.push({width,closedDay:true,request:true,reserve:true,confirm:true,ownCancellation:true,staffRefresh:true});
  }finally{for(const c of contexts)await c.close();}
 }
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 await writeFile(join(output,'appointment-schedule-results.json'),JSON.stringify({synthetic:true,results},null,2));
 console.log('Member/staff appointment scheduling passed on desktop and mobile.');
}finally{try{if(browser)await browser.close();}finally{try{if(runtime)await runtime.close();}finally{await db.close();}}}
