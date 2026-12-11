// Real protected HTTPS Chromium calendar acceptance against an isolated PostgreSQL fixture.
import assert from 'node:assert/strict';
import {createServer} from 'node:https';
import {randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {startDisposablePostgres,requireDisposableConfig} from '../app/db/local-postgres-fixture.mjs';
import {seedHostedOperationalFixture} from '../app/tests/fixtures/hosted-operational-fixture.mjs';
import {createHostedOperationalApplication} from '../app/server/hosted-operational-application.mjs';
import {createHostedPortalApplication} from '../app/server/hosted-portal-application.mjs';
import {moveCalendarDate} from '../app/lib/staff-calendar.mjs';
requireDisposableConfig(process.env);
const {chromium}=await import(pathToFileURL(process.env.OA_PLAYWRIGHT_MODULE).href);
const output=process.env.OA_PORTAL_OUTPUT??'/tmp/oa-workforce-browser-review',temp=await mkdtemp(join(tmpdir(),'oa-workforce-browser-'));
await mkdir(output,{recursive:true});
const results=[];let browser;
try{
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',join(temp,'key.pem'),'-out',join(temp,'cert.pem'),'-days','1','-subj','/CN=127.0.0.1','-addext','subjectAltName=IP:127.0.0.1'],{stdio:'ignore'});
 const tls={key:await readFile(join(temp,'key.pem')),cert:await readFile(join(temp,'cert.pem'))};
 browser=await chromium.launch({headless:true});
 for(const width of [1280,375]){
  const db=await startDisposablePostgres({schemaMode:'hosted-operational-candidate',workforceRoster:true,workforceCalendar:true}),contexts=[],errors=[],external=[];
  let portal,origin;
  const server=createServer({...tls,requestTimeout:15000,headersTimeout:10000},async(req,res)=>{
   try{
    if(!portal||req.headers.host!==new URL(origin).host||!req.url?.startsWith('/')||req.url.startsWith('//')){res.writeHead(403);res.end();return;}
    const chunks=[];let size=0;
    for await(const chunk of req){size+=chunk.length;if(size>4096){res.writeHead(413);res.end();return;}chunks.push(chunk);}
    const body=size?Buffer.concat(chunks):undefined;
    const request=new Request(origin+req.url,{method:req.method,headers:req.headers,...(body===undefined?{}:{body})});
    const response=await portal.handle(request);res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
   }catch{if(!res.headersSent)res.writeHead(503,{'cache-control':'no-store'});res.end();}
  });
  try{
   await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
   origin='https://127.0.0.1:'+server.address().port;
   // The signed member token is issued against real wall time; keep the fixture session clock aligned.
   const at=Date.now();
   const f=await seedHostedOperationalFixture({db,allowedOrigin:origin,at,workforceRoster:true,workforceCoverage:true,browserWindows:true});
   const shiftDate=f.bookDate,leaveDate=moveCalendarDate(shiftDate,1),weekday=new Date(shiftDate+'T00:00:00Z').getUTCDay();
   const application=await createHostedOperationalApplication(f.configuration),sessions=new Map(),pages={};
   const cookieId=req=>{const matches=(req.headers.get('cookie')??'').split(';').map(x=>x.trim()).filter(x=>x.startsWith('__Host-oa-review='));return matches.length===1?matches[0].slice('__Host-oa-review='.length):null;};
   portal=await createHostedPortalApplication({mode:'review_candidate',application,allowedOrigin:origin,resolveSession:async req=>sessions.get(cookieId(req)),endSession:async req=>sessions.delete(cookieId(req))});
   const wait=(page,value)=>page.waitForFunction(v=>document.getElementById('status').textContent===v,value,{timeout:15000});
   const layout=async page=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Calendar page overflow');
   const snapshot=async(page,name)=>{await layout(page);await page.screenshot({path:join(output,'workforce-'+name+'-'+width+'.png'),fullPage:true});};
   const show=async(page,mode='week')=>{await page.locator('[data-view="workforceCalendar"]').click();await wait(page,'Hosted review records loaded.');await page.getByLabel('Calendar date',{exact:true}).fill(shiftDate);await page.getByLabel('Calendar view',{exact:true}).selectOption(mode);await page.getByRole('button',{name:'Show calendar',exact:true}).click();await wait(page,'Hosted review records loaded.');await layout(page);};
   const review=async scope=>{await scope.getByLabel('Calendar review note',{exact:true}).fill('Reviewed invented calendar evidence');await scope.getByLabel('I reviewed the exact invented scheduling or planning evidence.').check();};
   const panel=(page,title)=>page.locator('#content > section').filter({has:page.getByRole('heading',{name:title,exact:true})});
   for(const role of ['owner','manager','clinician','ma','member']){
    const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width,height:900}});contexts.push(context);
    const token=role==='member'?await f.issue('member','member',false,'session-a'):await f.issue(role),cookie=randomBytes(32).toString('base64url');sessions.set(cookie,token);
    await context.addCookies([{name:'__Host-oa-review',value:cookie,url:origin+'/',httpOnly:true,secure:true,sameSite:'Strict'}]);
    await context.route('**/*',route=>{if(new URL(route.request().url()).origin===origin)return route.continue();external.push(route.request().resourceType());return route.abort();});
    const page=pages[role]=await context.newPage();page.on('pageerror',e=>errors.push(role+': '+e.message));page.on('request',req=>{if(req.headers().authorization)errors.push('Browser sent authorization header');});
    assert.equal((await page.goto(origin+'/portal')).status(),200,'Protected portal login for '+role);await wait(page,'Hosted review records loaded.');
    assert.equal(await page.locator('[data-view="workforceCalendar"]').count(),role==='member'?0:1);
    if(role!=='member'){await show(page);assert.equal(await page.locator('[data-calendar-day]').count(),7);}
   }
   const {owner,manager,clinician,ma,member}=pages;
   const create=panel(manager,'Create reviewed shift');await create.getByLabel('Shift staff').selectOption(f.ids.medicalAssistant);await create.getByLabel('Shift start').fill(shiftDate+'T09:00');await create.getByLabel('Shift end').fill(shiftDate+'T11:00');
   await create.getByRole('button',{name:'Create reviewed shift',exact:true}).click();await wait(manager,'Review the invented calendar evidence first.');await review(create);
   await create.getByRole('button',{name:'Create reviewed shift',exact:true}).click();await wait(manager,'Synthetic action saved.');
   await show(ma);assert.equal(await ma.locator('[data-calendar-shift]').count(),1);assert.equal(await ma.getByRole('button',{name:'Cancel reviewed shift'}).count(),0);
   await show(clinician);assert.equal(await clinician.locator('[data-calendar-shift]').count(),0);
   await show(owner);let shift=owner.locator('[data-calendar-shift]');assert.equal(await shift.count(),1);
   await shift.getByLabel('Edited shift end').fill(shiftDate+'T12:00');await review(shift);await shift.getByRole('button',{name:'Save reviewed shift edit'}).click();await wait(owner,'Synthetic action saved.');assert.match(await shift.innerText(),/Revision 2/);
   await shift.getByRole('button',{name:'View shift history'}).click();await wait(owner,'Retained calendar history loaded.');assert.match(await shift.innerText(),/Revision 1/);
   await review(shift);await shift.getByRole('button',{name:'Cancel reviewed shift'}).click();await wait(owner,'Synthetic action saved.');assert.match(await shift.innerText(),/cancelled · Revision 3/);
   await shift.getByRole('button',{name:'View shift history'}).click();await wait(owner,'Retained calendar history loaded.');assert.match(await shift.innerText(),/Revision 3/);
   await show(ma,'month');assert.equal(await ma.locator('[data-calendar-view="month"]').count(),1);assert.equal((await ma.locator('[data-calendar-day]').count())%7,0);assert.match(await ma.locator('[data-calendar-shift]').innerText(),/cancelled/);
   const availability=ma.locator('[data-calendar-availability="'+f.ids.medicalAssistant+'"]');assert.equal(await ma.locator('[data-calendar-availability]').count(),1);
   await availability.getByRole('button',{name:'Add availability rule'}).click();await availability.getByLabel('Availability weekday').selectOption(String(weekday));await availability.getByLabel('Availability start').fill('09:00');await availability.getByLabel('Availability end').fill('12:00');await review(availability);
   await availability.getByRole('button',{name:'Save reviewed availability'}).click();await wait(ma,'Synthetic action saved.');assert.match(await availability.innerText(),/Revision 1/);
   await availability.getByRole('button',{name:'View availability history'}).click();await wait(ma,'Retained calendar history loaded.');assert.ok((await availability.innerText()).includes(['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][weekday]+' 09:00'));
   const leave=panel(ma,'Leave requests and independent review');await leave.getByLabel('Leave start').fill(leaveDate);await leave.getByLabel('Leave end').fill(leaveDate);await review(leave);
   await leave.getByRole('button',{name:'Submit reviewed leave request'}).click();await wait(ma,'Synthetic action saved.');assert.match(await ma.locator('[data-calendar-leave]').innerText(),/pending/);assert.equal(await ma.getByRole('button',{name:'Approve reviewed leave'}).count(),0);
   await show(manager,'month');const request=manager.locator('[data-calendar-leave]');await review(request);await request.getByRole('button',{name:'Approve reviewed leave'}).click();await wait(manager,'Synthetic action saved.');assert.match(await request.innerText(),/approved/);
   await ma.reload();await wait(ma,'Hosted review records loaded.');await show(ma,'month');await ma.getByLabel('Calendar date',{exact:true}).fill(leaveDate);await ma.getByRole('button',{name:'Show calendar',exact:true}).click();await wait(ma,'Hosted review records loaded.');assert.match(await ma.locator('[data-calendar-day="'+leaveDate+'"]').innerText(),/Approved leave/);
   await ma.locator('[data-calendar-leave]').getByRole('button',{name:'View leave history'}).click();await wait(ma,'Retained calendar history loaded.');assert.match(await ma.locator('[data-calendar-leave]').innerText(),/Revision 1/);assert.match(await ma.locator('[data-calendar-leave]').innerText(),/Revision 2/);
   await show(clinician,'month');assert.equal(await clinician.locator('[data-calendar-leave]').count(),0);
   assert.equal(await member.evaluate(async date=>(await fetch('/api/staff/workforce-calendar?'+new URLSearchParams({date,view:'week'}))).status,shiftDate),401);
   assert.equal((await db.query('SELECT count(*)::int AS n FROM oa_private.staff_time_states')).rows[0].n,0);
   await snapshot(ma,'employee-month');await snapshot(manager,'manager-month');await show(owner);await snapshot(owner,'owner-week');await snapshot(clinician,'clinician-own');
   assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
   results.push({width,roles:['owner','manager','clinician','ma','member'],weekly:true,monthly:true,shiftCreateEditCancel:true,retainedHistory:true,ownAvailability:true,independentLeaveApproval:true,roleIsolation:true,zeroClockEffects:true});
  }finally{await Promise.all(contexts.map(c=>c.close().catch(()=>{})));server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await db.close();}
 }
 await writeFile(join(output,'workforce-calendar-browser-results.json'),JSON.stringify(results,null,2));
 console.log('Protected workforce calendar desktop/mobile passed: weekly/monthly, owner/manager reviewed shift creation/edit/cancellation, retained history, own availability and leave, independent approval, role isolation, no clock mutation.');
}finally{await browser?.close();await rm(temp,{recursive:true,force:true});}
