// Actual browser QR canvas/video decoding; simulated camera hardware only. Never capture token screenshots.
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
 const memberAuth=createLocalMemberAuth({db});
 const stationToken='oas1_'+randomBytes(32).toString('base64url');await memberAuth.checkin.provisionStation(stationToken);
 runtime=await startLocalBackend({sessions:[{token:staffToken,user_id:i.ma,organization_id:i.org,active:true,mfaVerified:true,expiresAt:Date.now()+600000}],memberAuth});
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
   const code=await member.locator('#member-checkin-code').innerText();assert.ok(/^oa1_[A-Za-z0-9_-]{43}$/.test(code));
   // Decode the actual rendered member canvas using the separately pinned decoder.
   const rendered=await member.evaluate(async()=>{
    const canvas=document.getElementById('member-checkin-qr'),ctx=canvas.getContext('2d'),{default:decode}=await import('/checkin-decoder.mjs');
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height),result=decode(pixels.data,pixels.width,pixels.height,{inversionAttempts:'dontInvert'});
    const size=canvas.width,scale=size/41;
    const matrix=Array.from({length:33},(_,y)=>Array.from({length:33},(_,x)=>ctx.getImageData(Math.floor((x+4.5)*scale),Math.floor((y+4.5)*scale),1,1).data[0]===0?'1':'0').join(''));
    return {valid:result?.data===document.getElementById('member-checkin-code').textContent,matrix};
   });
   assert.equal(rendered.valid,true,'Rendered member canvas did not decode');
   assert.ok(await member.locator('#member-checkin-qr').isVisible());
   assert.deepEqual(await member.evaluate(()=>({local:localStorage.length,session:sessionStorage.length})),{local:0,session:0});
   await staff.goto(runtime.origin+'/portal');
   await staff.locator('#fixture-token').fill(staffToken);await staff.getByRole('button',{name:'Open workspace'}).click();await wait(staff,'Synthetic records loaded.');
   await staff.getByRole('button',{name:'Member check-in',exact:true}).click();await wait(staff,'Synthetic records loaded.');
   await staff.bringToFront();
   assert.match((await fetch(runtime.origin+'/portal')).headers.get('permissions-policy'),/camera=\(self\), microphone=\(\)/);
   const start=()=>staff.getByRole('button',{name:'Start QR scanner',exact:true}).click();
   const cameraStatus=expected=>staff.waitForFunction(value=>document.getElementById('checkin-camera-status')?.textContent===value,expected);
   // Explicit permission rejection must leave the manual input usable.
   await staff.evaluate(()=>{
    Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async()=>{throw new DOMException('Fixture camera permission denied','NotAllowedError');}});
   });
   await start();await cameraStatus('Camera unavailable or permission denied. Enter the code manually.');
   assert.ok(await staff.locator('#staff-checkin-code').isEnabled());
   // Real MediaStream and real decoder; only the external camera source is replaced by a canvas.
   const installCamera=matrix=>staff.evaluate(rows=>{
    Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async constraints=>{
     if(constraints.audio!==false||!constraints.video)throw Error('Unexpected camera constraints');
     const canvas=document.createElement('canvas');canvas.width=canvas.height=328;
     const ctx=canvas.getContext('2d');
     function frame(){
      ctx.fillStyle='#fff';ctx.fillRect(0,0,328,328);
      if(rows){ctx.fillStyle='#000';for(let y=0;y<33;y++)for(let x=0;x<33;x++)if(rows[y][x]==='1')ctx.fillRect((x+4)*8,(y+4)*8,8,8);}
     }
     frame();const stream=canvas.captureStream(10),track=stream.getVideoTracks()[0];
     const timer=setInterval(()=>{if(track.readyState==='ended'){clearInterval(timer);return;}frame();},100);
     window.__oaFixtureTrack=track;
     return stream;
    }});
   },matrix);
   await installCamera(null);await start();await cameraStatus('Point the camera at the member’s QR code.');
   assert.ok(await staff.locator('#staff-checkin-video').isVisible());
   await staff.getByRole('button',{name:'Appointments',exact:true}).click();await wait(staff,'Synthetic records loaded.');
   assert.equal(await staff.evaluate(()=>window.__oaFixtureTrack.readyState),'ended');
   await staff.getByRole('button',{name:'Member check-in',exact:true}).click();await wait(staff,'Synthetic records loaded.');
   await installCamera(rendered.matrix);await start();await cameraStatus('QR detected. Confirm the check-in below.');
   assert.ok((await staff.locator('#staff-checkin-code').inputValue())===code,'Camera did not decode the issued code');
   assert.equal(await staff.evaluate(()=>window.__oaFixtureTrack.readyState),'ended');
   assert.equal(await staff.locator('#staff-checkin-video').isVisible(),false);
   // Detection alone must not create an arrival.
   assert.equal(await staff.locator('tbody tr').filter({hasText:username}).count(),0);
   await staff.getByRole('button',{name:'Check in demo member'}).click();
   await wait(staff,'Demo arrival recorded for '+username+'. Identity, benefits and clinical clearance are not verified.');
   assert.equal(await staff.locator('#staff-checkin-code').inputValue(),'');
   assert.match(await staff.locator('#content').innerText(),/Identity verification required/);
   await staff.locator('#staff-checkin-code').fill(code);await staff.getByRole('button',{name:'Check in demo member'}).click();
   await wait(staff,'Code unavailable. Ask the member to generate a fresh code. Check recent arrivals before retrying.');
   assert.equal(await staff.locator('tbody tr').filter({hasText:username}).count(),1);
   // A separate reception station writes an arrival while staff is typing, with no manual refresh.
   await member.getByRole('button',{name:'Generate check-in code',exact:true}).click();await wait(member,'Demo check-in code ready.');
   const stationCode=await member.locator('#member-checkin-code').innerText();
   await staff.bringToFront();
   await staff.locator('#staff-checkin-code').fill('partial-scan');await staff.locator('#staff-checkin-code').focus();
   await memberAuth.checkin.scanStation(stationToken,{token:stationCode});
   await staff.locator('#station-arrival-rows tbody tr').filter({hasText:username}).waitFor({timeout:15000});
   assert.equal(await staff.locator('#staff-checkin-code').inputValue(),'partial-scan');
   assert.equal(await staff.locator('#staff-checkin-code').evaluate(e=>document.activeElement===e),true);
   await staff.locator('#staff-checkin-code').fill('');
   await member.getByRole('button',{name:'My account',exact:true}).click();await wait(member,'Synthetic records loaded.');
   assert.equal(await member.locator('#member-checkin-code').count(),0);
   assert.equal(await member.locator('#member-checkin-qr').count(),0);
   for(const page of [member,staff])assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2));
   // Only after code and scan input have been cleared.
   await staff.screenshot({path:join(output,'staff-checkin-'+width+'.png'),fullPage:true});
   results.push({width,issue:true,qrCanvasRoundtrip:true,cameraVideoDecode:true,cameraPermissionFallback:true,cameraCleanup:true,explicitConfirmation:true,manualReplayDenied:true,staffScan:true,noIdentityClearance:true,noTokenStorage:true,automaticStationArrival:true,manualInputPreserved:true});
  }finally{for(const c of contexts)await c.close();}
 }
 assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
 await writeFile(join(output,'member-checkin-results.json'),JSON.stringify({synthetic:true,results},null,2));
 console.log('Disposable QR check-in passed: rendered canvas roundtrip, simulated camera video decoding, camera cleanup, explicit confirmation, permission/manual fallback, single consume and responsive views.');
}finally{try{if(browser)await browser.close();}finally{try{if(runtime)await runtime.close();}finally{await db.close();}}}
