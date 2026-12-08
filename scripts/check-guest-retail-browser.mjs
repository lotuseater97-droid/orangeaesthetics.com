// Fake retail contact capture; real local database and actual Chromium.
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {startDisposablePostgres} from '../app/db/local-postgres-fixture.mjs';
import {createLocalMemberAuth} from '../app/db/local-member-auth.mjs';
import {startLocalBackend} from '../app/server/local-backend.mjs';
import {syntheticIds as i} from '../app/lib/synthetic-business-store.mjs';
const modulePath=process.env.OA_PLAYWRIGHT_MODULE;if(!modulePath)throw Error('Playwright module required');
const {chromium}=await import(pathToFileURL(modulePath).href);
const output=process.env.OA_PORTAL_OUTPUT??'/tmp/oa-guest-review';await mkdir(output,{recursive:true});
const db=await startDisposablePostgres(),token=randomBytes(32).toString('base64url');
let runtime,browser;const results=[],errors=[],external=[];
try{
 runtime=await startLocalBackend({sessions:[{token,user_id:i.owner,organization_id:i.org,active:true,mfaVerified:true,expiresAt:Date.now()+300000}],memberAuth:createLocalMemberAuth({db})});
 browser=await chromium.launch({headless:true});
 for(const width of [1280,375]){
  const context=await browser.newContext({viewport:{width,height:900}});
  await context.route('**/*',route=>{if(new URL(route.request().url()).origin===runtime.origin)return route.continue();external.push(route.request().resourceType());return route.abort();});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto(runtime.origin+'/shop.html');
  await page.locator('#products .catalog-add').first().click();
  await page.locator('#bag-review').click();await page.waitForURL('**/checkout.html#retail-checkout');
  await page.getByRole('link',{name:'Continue as guest',exact:true}).click();await page.waitForURL('**/guest-checkout');
  assert.equal(await page.locator('#guest-email-optin').isChecked(),false);
  assert.equal(await page.locator('input[type="password"]').count(),0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2));
  await page.screenshot({path:join(output,'guest-checkout-'+width+'.png'),fullPage:true});
  await page.locator('#guest-last').fill('Customer '+width);
  await page.locator('#guest-email').fill('demo-width-'+width+'@example.invalid');
  if(width===1280)await page.locator('#guest-email-optin').check();
  await page.getByRole('button',{name:'Save demo checkout'}).click();
  await page.waitForFunction(()=>document.getElementById('guest-status').textContent.includes('Demo contact and preference saved.'));
  assert.match(await page.locator('#guest-status').innerText(),/\$290\.00/);
  assert.equal(await page.locator('#guest-form').isVisible(),false);
  assert.ok(await page.evaluate(()=>!!sessionStorage.getItem('oa-retail-reference-cart-v1')));
  assert.equal(await page.evaluate(()=>localStorage.length),0);
  await page.goto(runtime.origin+'/portal');
  await page.locator('#fixture-token').fill(token);await page.getByRole('button',{name:'Open workspace'}).click();
  await page.waitForFunction(()=>document.getElementById('status').textContent==='Synthetic records loaded.');
  await page.getByRole('button',{name:'Customers & marketing',exact:true}).click();
  await page.waitForFunction(()=>document.getElementById('status').textContent==='Synthetic records loaded.');
  const row=page.locator('tbody tr').filter({hasText:'demo-width-'+width+'@example.invalid'});
  assert.equal(await row.count(),1);
  assert.match(await row.innerText(),width===1280?/requested pending verification/:/not requested/);
  if(width===1280){
   await row.getByRole('button',{name:'Suppress email'}).click();
   await page.waitForFunction(()=>document.getElementById('status').textContent==='Demo email suppressed.');
   assert.match(await row.innerText(),/suppressed/);
   assert.ok(await row.getByRole('button',{name:'Suppress email'}).isDisabled());
  }
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2));
  await page.screenshot({path:join(output,'guest-customer-owner-'+width+'.png'),fullPage:true});
  await page.getByRole('button',{name:'Sign out',exact:true}).click();
  assert.equal(await page.locator('#content').innerText(),'');
  results.push({width,guestWithoutAccount:true,optionalEmail:true,ownerOnly:true,suppression:width===1280});
  await context.close();
 }
 assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
 await writeFile(join(output,'guest-retail-results.json'),JSON.stringify({synthetic:true,results},null,2));
 console.log('Guest retail demo passed: cart, no signup, optional preference, owner review, suppression and responsive layout.');
}finally{try{if(browser)await browser.close();}finally{try{if(runtime)await runtime.close();}finally{await db.close();}}}
