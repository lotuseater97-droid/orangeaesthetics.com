// Review-only, exact checkout browser smoke. No remote services or real submissions.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,basename,join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {createOfflineReview} from './offline-public-review.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const modulePath=process.env.OA_PLAYWRIGHT_MODULE;
if(!modulePath)throw new Error('OA_PLAYWRIGHT_MODULE must point to installed Playwright module');
const {chromium}=await import(pathToFileURL(modulePath).href);
const output=resolve(process.env.OA_BROWSER_OUTPUT||'/tmp/oa-browser-review');
const pages=['index.html','aesthetics.html','iv-therapy.html','wellness.html','botox.html','fillers.html','microneedling.html','laser-hair-removal.html','prp.html','skin-tightening.html','memberships.html','contact.html','appointment-request.html','aesthetic-pricing.html','about.html','checkout.html','iv-combinations.html','pricing.html','shop.html','weight-loss.html'];
const allowed=new Set([...pages,'styles.css','shop.js','site-search.js','appointment-request-client.js','assets/public/oa-home-portrait.webp','assets/public/oa-aesthetics-consultation.webp','assets/public/oa-iv-infusion.webp','assets/public/oa-wrinkle-relaxer-consultation.webp','assets/public/oa-filler-consultation.webp','assets/public/oa-microneedling-consultation.webp','assets/public/oa-laser-hair-reduction.webp','assets/public/oa-prp-preparation.webp','assets/public/oa-skin-tightening-consultation.webp','assets/public/oa-rf-treatment-scene.webp','assets/public/oa-wellness-lifestyle.webp','assets/public/oa-rf-microneedling-treatment.webp']);
const offline=process.env.OA_OFFLINE_OUTPUT?await createOfflineReview({root,output:process.env.OA_OFFLINE_OUTPUT,pages,allowed}):null;
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.webp':'image/webp','.js':'text/javascript; charset=utf-8'};
const server=createServer(async(req,res)=>{
 try{
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405).end();return;}
  const route=new URL(req.url,'http://127.0.0.1').pathname;
  const path=route==='/'?'index.html':route.slice(1);
  if(!allowed.has(path)){res.writeHead(404).end();return;}
  const bytes=await readFile(resolve(root,path));
  res.writeHead(200,{'content-type':types[extname(path)],'cache-control':'no-store'});
  res.end(req.method==='HEAD'?undefined:bytes);
 }catch{res.writeHead(500).end();}
});
await mkdir(output,{recursive:true});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
const origin='http://127.0.0.1:'+server.address().port;
let browser;
const results=[];
const editorialImageRequests=[];
const navigationChecks=[];
const contrastChecks=[];
try{
 browser=await chromium.launch({headless:true});
 const widths=[375,768,1280,640];
 for(const width of widths){
  const context=await browser.newContext({viewport:{width,height:width<700?812:900},deviceScaleFactor:1,isMobile:false,hasTouch:width===375});
  await context.route('**/*',route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin!==origin&&req.resourceType()==='image')editorialImageRequests.push({width,url:req.url()});
   return url.origin===origin&&['GET','HEAD'].includes(req.method())?route.continue():route.abort();
  });
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  for(const path of pages){
   const response=await page.goto(origin+'/'+path,{waitUntil:'domcontentloaded'});
   assert.equal(response.status(),200,path);
   await page.evaluate(()=>document.fonts.ready);
   const info=await page.evaluate(()=>{
    const main=document.querySelector('main');
    const h1=main?.querySelectorAll('h1').length;
    const doc=document.documentElement;
    const photo=main?.querySelector('.oa-hero-photo img');
    const mainWidth=main?.getBoundingClientRect().width;
    return {h1,viewport:doc.clientWidth,scrollWidth:doc.scrollWidth,mainWidth,photo:photo?{width:photo.naturalWidth,height:photo.naturalHeight,visible:photo.getBoundingClientRect().width>0,complete:photo.complete}:null};
   });
   assert.equal(info.h1,1,path+' H1');
   assert.ok(info.scrollWidth<=info.viewport+2,path+' at '+width+'px overflows: '+JSON.stringify(info));
   assert.ok(await page.locator('header .oa-wellness-nav summary').isVisible(),path+' Wellness navigation');
   assert.ok(await page.locator('header').getByRole('link',{name:'Shop',exact:true}).isVisible(),path+' Shop navigation');
   await page.locator('#oa-service-search').waitFor({state:'visible'});
   assert.equal(await page.locator('footer.oa-site-footer').count(),1);
   assert.equal(await page.locator('footer a[href="/weight-loss.html"]').count(),1);
   if(['index.html','aesthetics.html','iv-therapy.html','botox.html','fillers.html','microneedling.html','laser-hair-removal.html','prp.html','skin-tightening.html','wellness.html'].includes(path)){
    const photo=page.locator('.oa-hero-photo img');
    await photo.evaluate(image=>image.decode());
    assert.equal(await photo.evaluate(image=>image.naturalWidth),1200);
    assert.equal(await photo.evaluate(image=>image.naturalHeight),800);
    assert.ok(await photo.isVisible(),path+' visible image');
   }
   if(path==='index.html'){
    assert.equal(await page.locator('main > section').count(),4);
    const previews=page.locator('.oa-service-preview img');
    assert.equal(await previews.count(),2);
    const imageSources=await page.locator('main img').evaluateAll(images=>images.map(img=>img.getAttribute('src')));
    assert.equal(new Set(imageSources).size,3);
    assert.deepEqual(imageSources,['/assets/public/oa-home-portrait.webp','/assets/public/oa-aesthetics-consultation.webp','/assets/public/oa-iv-infusion.webp']);
    for(const img of await previews.all()){
      await img.scrollIntoViewIfNeeded();
      await img.evaluate(el=>el.decode());
      assert.equal(await img.evaluate(el=>el.naturalWidth),1200);
      assert.equal(await img.evaluate(el=>el.naturalHeight),800);
      assert.ok(await img.isVisible());
    }
    await page.evaluate(()=>window.scrollTo(0,0));
    for(const name of ['Explore aesthetics','Explore IV therapy'])assert.ok(await page.locator('main .oa-home-hero').getByRole('link',{name,exact:true}).isVisible());
    const summary=page.locator('header .nav-group').first().locator('summary');
    await summary.focus();
    await page.keyboard.press('Enter');
    assert.equal(await summary.locator('..').evaluate(el=>el.open),true);
    assert.ok(await page.locator('header').getByRole('link',{name:'Botox, Dysport & Xeomin',exact:true}).isVisible());
    await page.keyboard.press('Enter');
    assert.equal(await summary.locator('..').evaluate(el=>el.open),false);
    await summary.blur();
   }
   if(path==='botox.html'){
    const cards=page.locator('.oa-injectable-card');
    assert.equal(await cards.count(),3);
    assert.deepEqual(await cards.evaluateAll(nodes=>nodes.map(node=>node.getAttribute('data-product'))),['botox','dysport','xeomin']);
    for(const card of await cards.all()){
      assert.ok(await card.isVisible());
      assert.ok(await card.locator('h3').isVisible());
      assert.equal(await card.locator('.oa-injectable-links a').count(),2);
      assert.ok(await card.locator('.oa-injectable-price').isVisible());
      const dimensions=await card.evaluate(node=>({scroll:node.scrollWidth,client:node.clientWidth}));
      assert.ok(dimensions.scroll<=dimensions.client+2,'injectable card overflow at '+width+'px');
    }
    assert.ok(await page.locator('#injectable-safety').isVisible());
    assert.match(await page.locator('#injectable-safety').innerText(),/boxed warning/);
   }
   if(path==='skin-tightening.html'){
    const hero=page.locator('.oa-hero-photo img');
    const detail=page.locator('.oa-equipment-detail .oa-equipment-photo img');
    assert.equal(await hero.getAttribute('src'),'/assets/public/oa-rf-treatment-scene.webp');
    assert.equal(await detail.count(),1);
    assert.equal(await detail.getAttribute('src'),'/assets/public/oa-skin-tightening-consultation.webp');
    assert.equal(await detail.getAttribute('loading'),'lazy');
    await detail.scrollIntoViewIfNeeded();
    await detail.evaluate(image=>image.decode());
    assert.equal(await detail.evaluate(image=>image.naturalWidth),1200);
    assert.equal(await detail.evaluate(image=>image.naturalHeight),800);
    assert.ok(await detail.isVisible());
    const heroBox=await hero.boundingBox(),detailBox=await detail.boundingBox();
    assert.ok(heroBox&&detailBox&&detailBox.width<=341&&detailBox.width<=heroBox.width+2,'equipment detail should remain secondary at '+width+'px');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2),'RF detail must not overflow');
    await page.evaluate(()=>window.scrollTo(0,0));
   }
   if(path==='microneedling.html'){
    const hero=page.locator('.oa-hero-photo img');
    const detail=page.locator('.oa-rf-treatment-photo img');
    assert.equal(await hero.getAttribute('src'),'/assets/public/oa-microneedling-consultation.webp');
    assert.equal(await detail.count(),1);
    assert.equal(await detail.getAttribute('src'),'/assets/public/oa-rf-microneedling-treatment.webp');
    assert.equal(await detail.getAttribute('loading'),'lazy');
    const card=page.locator('.oa-card').filter({has:page.getByRole('heading',{name:'RF microneedling',exact:true})});
    assert.equal(await card.locator('.oa-rf-treatment-photo img').count(),1);
    await detail.scrollIntoViewIfNeeded();
    await detail.evaluate(image=>image.decode());
    assert.equal(await detail.evaluate(image=>image.naturalWidth),1200);
    assert.equal(await detail.evaluate(image=>image.naturalHeight),800);
    assert.ok(await detail.isVisible());
    const heroBox=await hero.boundingBox(),detailBox=await detail.boundingBox();
    assert.ok(heroBox&&detailBox&&detailBox.width<=341&&detailBox.width<=heroBox.width+2,'RF microneedling detail should remain secondary at '+width+'px');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2),'RF microneedling detail must not overflow');
    await page.evaluate(()=>window.scrollTo(0,0));
   }
   // Verify actual rendered text tokens on the redesigned pages without claiming
   // a full accessibility conformance audit. Compare normal-size text with light surfaces.
   const contrast=await page.evaluate(()=>{
    const root=document.documentElement;
    const styles=getComputedStyle(root);
    const color=el=>getComputedStyle(el).color;
    const selectors=['.oa-public-v2 .eyebrow','.oa-public-v2 .oa-card p','.oa-public-v2 figcaption'];
    const found=selectors.flatMap(selector=>[...document.querySelectorAll(selector)].filter(el=>el.getClientRects().length).map(el=>({selector,text:el.textContent.trim().slice(0,80),color:color(el)})));
    return {muted:styles.getPropertyValue('--muted').trim(),bronze:styles.getPropertyValue('--bronze-text').trim(),found};
   });
   assert.equal(contrast.muted,'#57675e',path+' muted text token');
   assert.equal(contrast.bronze,'#7d5944',path+' bronze text token');
   for(const t of contrast.found){
    if(t.selector.endsWith('.eyebrow'))assert.equal(t.color,'rgb(125, 89, 68)',path+' eyebrow color');
    if(t.selector.endsWith('figcaption'))assert.equal(t.color,'rgb(87, 103, 94)',path+' caption color');
    // Some explicitly emphasized card text uses the darker sea or ink color.
    if(t.selector.endsWith('.oa-card p'))assert.ok(['rgb(87, 103, 94)','rgb(67, 93, 96)','rgb(45, 56, 54)'].includes(t.color),path+' card text: '+JSON.stringify(t));
   }
   contrastChecks.push({page:path,width,matched:contrast.found.length});
   // Native details must have consistent visible and accessibility state.
   // Test all three groups at each viewport on every marketing route.
   const groups=page.locator('header .nav-group');
   assert.equal(await groups.count(),3,path+' navigation groups');
   for(const group of await groups.all()){
    const summary=group.locator('summary'),submenu=group.locator('.nav-submenu');
    assert.equal(await group.evaluate(el=>el.open),false,path+' initially closed');
    await summary.focus();
    assert.equal(await submenu.isVisible(),false,path+' focus must not open closed menu');
    await page.keyboard.press('Enter');
    assert.equal(await group.evaluate(el=>el.open),true,path+' opens via keyboard');
    assert.ok(await submenu.isVisible(),path+' open menu visible');
    if(await group.locator('summary').innerText()==='Wellness'){
      const menuBox=await submenu.boundingBox();
      assert.ok(menuBox&&menuBox.x>=-2&&menuBox.x+menuBox.width<=width+2,path+' Wellness menu viewport at '+width);
      assert.equal(await submenu.locator('a[href="/weight-loss.html"]').count(),1);
      assert.ok(await submenu.locator('a[href="/wellness.html"]').isVisible());
    }
    await page.keyboard.press('Enter');
    assert.equal(await group.evaluate(el=>el.open),false,path+' closes via keyboard');
    assert.equal(await submenu.isVisible(),false,path+' closed menu hidden');
    await summary.click();
    assert.ok(await submenu.isVisible(),path+' opens via click');
    await summary.click();
    assert.equal(await submenu.isVisible(),false,path+' closes via click');
    await summary.blur();
   }
   await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
   navigationChecks.push({page:path,width,groups:3});
   // Save all public pages at each width, before any interaction changes the default view.
   await page.screenshot({path:join(output,basename(path,'.html')+'-'+width+'.png'),fullPage:true,animations:'disabled'});
   if(offline&&width===1280)await offline.capture(page,path);
   if(path==='index.html'){
    const input=page.locator('#oa-service-search'),panel=page.locator('#oa-search-results'),links=panel.locator('a');
    for(const [query,destination] of [['botox','/botox.html'],['weight loss','/weight-loss.html'],['NEOCUTIS','/shop.html'],['NAD+','/pricing.html'],['lumière','/shop.html']]){
     await input.fill(query);
     assert.ok(await panel.isVisible(),query);
     assert.equal(await links.first().getAttribute('href'),destination,query);
     const box=await panel.boundingBox();
     assert.ok(box&&box.x>=-2&&box.x+box.width<=width+2,'search panel fits viewport at '+width);
    }
    await input.fill('unknown-test-service');
    assert.equal(await links.count(),0);
    assert.match(await panel.locator('[role="status"]').innerText(),/No matching services/);
    await input.fill('weight loss');
    await input.press('Enter');
    assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('href')),'/weight-loss.html');
    await page.keyboard.press('Escape');
    assert.equal(await panel.isVisible(),false);
    await input.fill('NEOCUTIS');
    await links.first().click();
    assert.equal(new URL(page.url()).pathname,'/shop.html');
    await page.goto(origin+'/index.html',{waitUntil:'domcontentloaded'});
   }
   if(path==='memberships.html'){
    const signup=page.getByRole('link',{name:'Create free account',exact:true}),login=page.getByRole('link',{name:'Member login',exact:true});
    assert.ok(await signup.isVisible());assert.ok(await login.isVisible());
    await signup.click();assert.equal(new URL(page.url()).hash,'#member-signup-info');
    await login.click();assert.equal(new URL(page.url()).hash,'#member-login-info');
    assert.match(await page.locator('#member-login-info').innerText(),/Login and online billing are not currently available/);
    assert.equal(await page.locator('input[type="password"]').count(),0);
    await page.evaluate(()=>window.scrollTo(0,0));
   }
   if(path==='shop.html'){
    const add=page.locator('#products .catalog-add').first();
    const copy=page.locator('#bag-copy'),clear=page.locator('#bag-clear');
    assert.ok(await copy.isDisabled());assert.ok(await clear.isDisabled());
    await add.click();await add.click();
    assert.equal(await page.locator('#bag-items .oa-cart-row').count(),1);
    assert.match(await page.locator('#bag-items').innerText(),/Bio Serum Firm/);
    assert.match(await page.locator('#bag-total').innerText(),/580\.00/);
    await page.locator('#products .catalog-add').nth(1).click();
    assert.match(await page.locator('#bag-total').innerText(),/768\.00/);
    await page.locator('#bag-items [data-cart-action="minus"]').first().click();
    assert.match(await page.locator('#bag-total').innerText(),/478\.00/);
    assert.ok(await copy.isEnabled());assert.ok(await clear.isEnabled());
    const serialized=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('oa-retail-reference-cart-v1')));
    assert.deepEqual(serialized,[['neocutis_bio_serum_firm_30ml',1],['neocutis_bio_cream_firm_50ml',1]]);
    await page.locator('#bag-review').click();await page.waitForURL('**/checkout.html#retail-checkout');
    assert.match(await page.locator('#bag-total').innerText(),/478\.00/);
    assert.ok(await page.getByRole('button',{name:'Secure payment not available'}).isDisabled());
    assert.equal(await page.locator('#retail-checkout input').count(),0);
    await page.locator('#bag-items [data-cart-action="remove"]').first().click();
    assert.match(await page.locator('#bag-total').innerText(),/188\.00/);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2),'checkout cart overflow');
    await page.getByRole('link',{name:'Continue shopping',exact:true}).click();await page.waitForURL('**/shop.html#products');
    assert.match(await page.locator('#bag-total').innerText(),/188\.00/);
    await page.locator('#bag-clear').click();
    assert.ok(await page.locator('#bag-copy').isDisabled());assert.ok(await page.locator('#bag-clear').isDisabled());
    assert.match(await page.locator('#bag-items').innerText(),/Choose products/);
    // Reject forged price/quantity or unknown SKU instead of treating browser data as authority.
    await page.evaluate(()=>sessionStorage.setItem('oa-retail-reference-cart-v1',JSON.stringify([['neocutis_bio_serum_firm_30ml',1,1]])));
    await page.reload();assert.equal(await page.locator('#bag-items .oa-cart-row').count(),0);
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('oa-retail-reference-cart-v1')),null);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2),'shop cart overflow');
   }
   if(path==='iv-combinations.html'){
    assert.equal(await page.locator('#compat-rows tr').count(),15);
    await page.locator('#base').selectOption('basic_hydration');
    await page.locator('#addon').selectOption('glutathione_push');
    await page.locator('#check').click();
    assert.match(await page.locator('#result').innerText(),/Requires review/);
    assert.match(await page.locator('#result').innerText(),/not been cleared for automatic ordering/);
    await page.locator('#addon').selectOption('');
    await page.locator('#check').click();
    assert.match(await page.locator('#result').innerText(),/requires individual clinician screening/);
   }
   if(path==='appointment-request.html'){
    // No data entry or submission: only test the existing membership preselection.
    const memberPage=await page.goto(origin+'/appointment-request.html?membership=wellness',{waitUntil:'domcontentloaded'});
    assert.equal(memberPage.status(),200);
    assert.equal(await page.locator('#service').inputValue(),'Membership');
    assert.equal(await page.locator('#full-name').inputValue(),'');
    assert.equal(await page.locator('#email').inputValue(),'');
    assert.equal(await page.locator('#phone').inputValue(),'');
    await page.goto(origin+'/appointment-request.html?service=iv',{waitUntil:'domcontentloaded'});
    assert.equal(await page.locator('#service').inputValue(),'IV wellness');
    assert.equal(await page.locator('#full-name').inputValue(),'');
    await page.goto(origin+'/appointment-request.html?service=unknown',{waitUntil:'domcontentloaded'});
    assert.equal(await page.locator('#service').inputValue(),'');
   }
   assert.deepEqual(errors,[],path+' browser errors');
   results.push({page:path,width,h1:info.h1,scrollWidth:info.scrollWidth,viewport:info.viewport,result:'PASS'});
  }
  await context.close();
 }
 assert.deepEqual(editorialImageRequests,[],'Unexpected external image requests');
 const offlineEvidence=offline?await offline.verifyAndFinish(browser):null;
 await writeFile(join(output,'browser-results.json'),JSON.stringify({offlineReview:offlineEvidence,editorialImageRequests:editorialImageRequests.length,navigationChecks,contrastChecks,checks:results.length,viewports:widths,notes:'640px is a narrow-layout proxy for 200% zoom on 1280px, not literal browser zoom. External and non-read requests are blocked; local assets and fallback font layout only. All 20 pages captured at four widths. Local-only reference retail cart and checkout review, IV review safeguard, and empty membership preselection exercised. Screenshots require visual review.',results},null,2));
 console.log('Public browser review passed: '+results.length+' page/viewport combinations; '+widths.join(', ')+'px; twelve distinct local WebP assets, RF treatment and equipment details and homepage service previews decoded successfully; injectable card layout and visible safety disclosure verified; keyboard navigation and local planning/review interactions checked; no external services or real submissions.');
}finally{
 if(browser)await browser.close();
 await new Promise(ok=>server.close(ok));
}
