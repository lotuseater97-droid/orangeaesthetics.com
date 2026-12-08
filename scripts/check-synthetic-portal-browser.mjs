// Real browser exercises existing loopback API; no provider or real records.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {startLocalBackend} from '../app/server/local-backend.mjs';
import {syntheticIds as i} from '../app/lib/synthetic-business-store.mjs';
const modulePath=process.env.OA_PLAYWRIGHT_MODULE;
if(!modulePath)throw Error('Playwright module required');
const {chromium}=await import(pathToFileURL(modulePath).href);
const output=process.env.OA_PORTAL_OUTPUT??'/tmp/oa-synthetic-portal';
await mkdir(output,{recursive:true});
const mk=(user_id,organization_id,mfaVerified=true)=>({token:randomBytes(32).toString('base64url'),user_id,organization_id,active:true,mfaVerified,expiresAt:Date.now()+300000});
const sessions={owner:mk(i.owner,i.org),manager:mk(i.manager,i.org),member:mk(i.member,i.org,false),other:mk(i.otherOwner,i.otherOrg),clinician:mk(i.clinician,i.org),ma:mk(i.ma,i.org),noMfa:mk(i.owner,i.org,false)};
const runtime=await startLocalBackend({sessions:Object.values(sessions)});
let browser;const results=[],external=[],errors=[];
const sameOrigin=route=>{if(new URL(route.request().url()).origin===runtime.origin)return route.continue();external.push(route.request().resourceType());return route.abort();};
const loaded=(page,text='Synthetic records loaded.')=>page.waitForFunction(value=>document.getElementById('status').textContent===value,text);
const go=async(page,name)=>{await page.locator('#workspace-nav').getByRole('button',{name,exact:true}).click();await loaded(page);};
const login=async(page,role)=>{await page.locator('#fixture-token').fill(sessions[role].token);await page.getByRole('button',{name:'Open workspace'}).click();await loaded(page);assert.match(await page.locator('#role-label').innerText(),new RegExp(role==='other'?'owner':role));assert.equal(await page.locator('#fixture-token').inputValue(),'');};
const logout=async page=>{await page.getByRole('button',{name:'Sign out'}).click();await page.locator('#login-panel').waitFor({state:'visible'});assert.equal(await page.locator('#content').innerText(),'');assert.equal(await page.locator('#workspace').isVisible(),false);};
const fit=async(page,width)=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2),'Viewport overflow at '+width);
try{
 browser=await chromium.launch({headless:true});
 for(const width of [1280,375]){
  const context=await browser.newContext({viewport:{width,height:900}});await context.route('**/*',sameOrigin);
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  assert.equal((await page.goto(runtime.origin+'/portal')).status(),200);
  await page.locator('#sign-in:not([disabled])').waitFor({state:'visible'});
  await fit(page,width);
  await page.locator('#fixture-token').fill(sessions.noMfa.token);await page.getByRole('button',{name:'Open workspace'}).click();
  await page.waitForFunction(()=>document.getElementById('status').textContent==='This action is not permitted.');
  assert.equal(await page.locator('#workspace').isVisible(),false);
  await login(page,'owner');
  assert.match(await page.locator('#content').innerText(),/\$120\.00/);
  assert.match(await page.locator('#content').innerText(),/\$65\.00/);
  assert.match(await page.locator('#content').innerText(),/\$55\.00/);
  assert.match(await page.locator('#content').innerText(),/\$250\.00/);
  await fit(page,width);await page.screenshot({path:join(output,'overview-'+width+'.png'),fullPage:true});
  await go(page,'Appointments');assert.equal(await page.locator('tbody tr').count(),2);
  await go(page,'Tasks');assert.equal(await page.locator('tbody tr').count(),1);
  await go(page,'Inventory');assert.match(await page.locator('#content').innerText(),/Low stock/);
  await go(page,'Invoices');assert.match(await page.locator('#content').innerText(),/\$250\.00/);
  await go(page,'Expenses');await fit(page,width);
  assert.equal(await page.locator('#expense-vendor option').count(),1);
  assert.match(await page.locator('#expense-vendor').innerText(),/Synthetic vendor A/);
  if(width===1280){
   // Simulate a lost response after the actual backend commits. Retry must reuse the key.
   let intercepted=false,firstStatus,keys=[];
   await page.route('**/api/business/expenses',async route=>{
    if(route.request().method()!=='POST')return route.continue();
    keys.push(route.request().headers()['idempotency-key']);
    if(!intercepted){intercepted=true;const result=await route.fetch();firstStatus=result.status();await route.abort('failed');return;}
    return route.continue();
   });
   await page.locator('#expense-amount').fill('12.34');await page.getByRole('button',{name:'Save draft',exact:true}).click();
   await page.getByRole('button',{name:'Retry the same unconfirmed action'}).waitFor({state:'visible'});
   assert.equal(firstStatus,200);assert.equal(await page.locator('#refresh').isDisabled(),true);
   await page.getByRole('button',{name:'Retry the same unconfirmed action'}).click();await loaded(page,'Synthetic action saved.');
   assert.equal(keys.length,2);assert.equal(keys[0],keys[1]);assert.equal(await page.locator('tbody tr').count(),2);
   await page.unroute('**/api/business/expenses');
   const draft=page.locator('tbody tr').filter({hasText:'$12.34'});
   assert.equal(await draft.count(),1);
   await draft.getByRole('button',{name:'Submit for review'}).click();await loaded(page,'Synthetic action saved.');
   await draft.getByRole('button',{name:'Approve draft'}).click();await loaded(page,'Synthetic action saved.');
   assert.match(await draft.innerText(),/approved/);assert.equal(await draft.getByRole('button').count(),0);
   await page.locator('#expense-amount').fill('9.50');await page.getByRole('button',{name:'Save draft',exact:true}).click();await loaded(page,'Synthetic action saved.');
   const reject=page.locator('tbody tr').filter({hasText:'$9.50'});
   await reject.getByRole('button',{name:'Submit for review'}).click();await loaded(page,'Synthetic action saved.');
   await reject.getByRole('button',{name:'Reject draft'}).click();await loaded(page,'Synthetic action saved.');
   assert.match(await reject.innerText(),/rejected/);
   await go(page,'Audit history');assert.equal(await page.locator('tbody tr').count(),6);
   await go(page,'Overview');assert.match(await page.locator('#content').innerText(),/\$65\.00/);
   await go(page,'Expenses');
  }
  await fit(page,width);await page.screenshot({path:join(output,'expenses-'+width+'.png'),fullPage:true});
  await logout(page);await login(page,'manager');assert.equal(await page.locator('tbody tr').count(),2);
  for(const name of ['Expenses','Invoices','Overview','Audit history'])assert.equal(await page.locator('#workspace-nav').getByRole('button',{name,exact:true}).count(),0);
  await logout(page);await login(page,'clinician');assert.equal(await page.locator('tbody tr').count(),1);
  await logout(page);await login(page,'ma');assert.equal(await page.locator('tbody tr').count(),1);assert.equal(await page.locator('#workspace-nav').getByRole('button',{name:'Tasks'}).count(),0);
  await logout(page);await login(page,'member');assert.match(await page.locator('#content').innerText(),/Billing: disabled/);
  assert.equal(await page.locator('#workspace-nav button').count(),1);
  await logout(page);await login(page,'other');assert.match(await page.locator('#content').innerText(),/\$900\.00/);
  await go(page,'Expenses');assert.equal(await page.locator('tbody tr').count(),1);assert.match(await page.locator('#expense-vendor').innerText(),/Synthetic vendor B/);
  await logout(page);
  const storage=await page.evaluate(()=>({local:localStorage.length,session:sessionStorage.length}));assert.deepEqual(storage,{local:0,session:0});assert.deepEqual(await context.cookies(),[]);
  results.push({width,ownerOverview:true,readViews:true,mutationAndReplay:width===1280,rolesAndTenants:true,signOut:true,noStorage:true});
  await context.close();
 }
 assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
 await writeFile(join(output,'results.json'),JSON.stringify({synthetic:true,externalRequests:external.length,results},null,2));
 console.log('Synthetic portal browser passed: actual loopback API, desktop/mobile, owner financial views, expense create/replay/approve/reject, audit, role and tenant isolation, sign-out, no storage or external requests.');
}finally{if(browser)await browser.close();await runtime.close();}
