import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import worker from '../../worker.mjs';
const read=(path)=>readFileSync(new URL('../../'+path,import.meta.url),'utf8');
const pages=['index.html','aesthetics.html','iv-therapy.html','wellness.html','botox.html','fillers.html','microneedling.html','laser-hair-removal.html','prp.html','skin-tightening.html','about.html','aesthetic-pricing.html','appointment-request.html','checkout.html','contact.html','iv-combinations.html','memberships.html','pricing.html','shop.html','weight-loss.html'];
const main=(html)=>html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1]||'';
test('each public page has visible Shop navigation, a Wellness submenu, consistent footer and local search',()=>{
 let footer;
 for(const page of pages){
  const html=read(page),nav=html.match(/<nav\b[^>]*>[\s\S]*?<\/nav>/i)?.[0]||'';
  const current=target=>page===target?' aria-current="page"':'';
  const wellness='<details class="nav-group oa-wellness-nav"><summary>Wellness</summary><div class="nav-submenu"><a href="/wellness.html"'+current('wellness.html')+'>Wellness overview</a><a href="/weight-loss.html"'+current('weight-loss.html')+'>Medical weight management</a></div></details>';
  const shop='<a href="/shop.html"'+current('shop.html')+'>Shop</a>';
  assert.ok(nav.includes(wellness+shop),page);
  assert.match(nav,/Botox, Dysport &amp; Xeomin/,page);
  assert.match(nav,/class="nav-cta" href="\/appointment-request\.html"[^>]*>Request Service<\/a>/,page);
  assert.doesNotMatch(html,/href="\/provider\.html"/,page);
  assert.match(nav,/\/skin-tightening\.html/,page);
  assert.match(html,/<div class="oa-site-search" role="search" hidden>/,page);
  assert.match(html,/<label[^>]*for="oa-service-search">Search treatments and services<\/label>/,page);
  assert.match(html,/<input id="oa-service-search" type="search"[^>]*autocomplete="off"/,page);
  assert.match(html,/<script src="\/site-search\.js" defer><\/script>/,page);
  const actual=html.match(/<footer\b[\s\S]*?<\/footer>/)?.[0];
  assert.ok(actual,page+' footer');
  if(footer)assert.equal(actual,footer,page+' shared footer');else footer=actual;
 }
 for(const path of ['/shop.html','/weight-loss.html','/wellness.html','/contact.html','/appointment-request.html'])assert.ok(footer.includes('href="'+path+'"'),path);
 assert.match(main(read('wellness.html')),/<a class="text-link" href="\/weight-loss\.html">Medical weight management/);
 const source=read('site-search.js');
 assert.doesNotMatch(source,/\b(?:fetch|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|innerHTML)\b/);
 const targets=[...source.matchAll(/'\/([a-z-]+\.html)'/g)].map(match=>match[1]);
 assert.equal(targets.length,17);
 for(const path of targets)assert.ok(pages.includes(path),path);
});
test('home contains exactly four main sections, two core service paths, pricing and appointment; no partner promotion',()=>{
 const html=main(read('index.html'));assert.equal((html.match(/<section\b/g)||[]).length,4);assert.equal((html.match(/<h1\b/g)||[]).length,1);for(const value of ['Where beauty','Medical Aesthetics','IV Therapy','$11','$99','Request a service'])assert.ok(html.includes(value),value);
 assert.doesNotMatch(html,/Flourish Longer|Pacific Urgent Care|wellness\.html/);
});
test('Wellness is unique and self-canonical with independent partner pathways, no duplicate IV price menu',()=>{
 const html=read('wellness.html'),body=main(html);assert.match(html,/rel="canonical" href="https:\/\/orangeaesthetics\.com\/wellness\.html"/);for(const value of ['Orange Aesthetics','Pacific Urgent Care','Flourish Longer with Kaja','https://pacific-uc.com/','https://flourishlonger.com/','independent unpaid referral partner','No shared booking'])assert.ok(body.includes(value),value);
 assert.doesNotMatch(body,/\$50|\$99|\$149|500 mL/);
 const xml=read('sitemap.xml');assert.equal((xml.match(/\/wellness\.html<\/loc>/g)||[]).length,1);assert.doesNotMatch(xml,/provider\.html/);
});
test('retired provider route is a fixed local 308 without asset access; method guards preserved',async()=>{
 let assetCalls=0;const env={ASSETS:{fetch:async()=>{assetCalls++;return new Response('asset');}}};
 for(const path of ['/provider.html','/provider','/provider/','/provider.html?next=https://example.invalid/']){for(const method of ['GET','HEAD']){const r=await worker.fetch(new Request('https://orangeaesthetics.com'+path,{method}),env);assert.equal(r.status,308);assert.equal(r.headers.get('location'),'/contact.html');assert.equal(r.headers.get('x-content-type-options'),'nosniff');assert.equal(r.headers.get('x-frame-options'),'DENY');assert.equal(await r.text(),'');}}
 assert.equal(assetCalls,0);assert.equal((await worker.fetch(new Request('https://orangeaesthetics.com/provider.html',{method:'POST'}),env)).status,405);
 assert.equal((await worker.fetch(new Request('https://orangeaesthetics.com/app/provider.html'),env)).status,404);
 const stub=read('provider.html');assert.match(stub,/noindex,follow/);assert.match(stub,/href="\/contact\.html"/);assert.doesNotMatch(stub,/Meet Shaun|Our Provider|Biography/i);
});
test('treatment pages have unique H1, mechanism, expectation, maintenance and risk copy; no false shared pricing',()=>{
 for(const page of ['botox.html','fillers.html','microneedling.html','laser-hair-removal.html','prp.html','skin-tightening.html']){const body=main(read(page));assert.equal((body.match(/<h1\b/g)||[]).length,1,page);assert.match(body,/How do(?:es)? (?:they|it) work/i,page);assert.match(body,/visit|expect/i,page);assert.match(body,/maintenance|frequency/i,page);assert.match(body,/risk|safety/i,page);assert.match(body,/appointment-request\.html/,page);}
 const botox=main(read('botox.html'));for(const value of ['Dysport','Xeomin','not interchangeable','three months','difficulty breathing','Botox $11 per unit'])assert.ok(botox.includes(value),value);
 const prices=main(read('aesthetic-pricing.html'));assert.match(prices,/<strong>Botox<\/strong><span><b>\$11 per unit<\/b>/);assert.match(prices,/<strong>Dysport<\/strong><span>Ask for current pricing/);assert.match(prices,/<strong>Xeomin<\/strong><span>Ask for current pricing/);
});
test('membership plans preserve approved benefits, discounts and inquiry-only terms',()=>{
 const html=main(read('memberships.html'));for(const value of ['$99','$199','$399','15% off','20% off','25% off','One Mini PlenishIV','One qualifying','Two qualifying','No online charge','subject to legal approval','not activated','NAD+ is separate'])assert.ok(html.includes(value),value);
});

test('selected original homepage photograph is local, exact, optimized and appropriately labeled',()=>{
 const page=main(read('index.html'));
 const image=readFileSync(new URL('../../assets/public/oa-home-portrait.webp',import.meta.url));
 assert.equal(createHash('sha256').update(image).digest('hex'),'9992c10ed890d49fa3bad1f6d4c1c8a9cbcbae80350755d1686d7aa377d8b9a3');
 assert.equal(image.length,66808);
 assert.equal(image.toString('ascii',0,4),'RIFF');
 assert.equal(image.toString('ascii',8,12),'WEBP');
 assert.match(page,/<img src="\/assets\/public\/oa-home-portrait\.webp" width="1200" height="800" alt="[^"]+" fetchpriority="high"/);
 assert.match(page,/<figcaption>Illustrative image<\/figcaption>/);
 assert.equal((page.match(/<img\b/g)||[]).length,3);
 assert.doesNotMatch(page,/images\.unsplash\.com|oa-hero-accent/);
});

test('aesthetics landing uses its own verified local consultation image, not the homepage portrait',()=>{
 const body=main(read('aesthetics.html'));
 const image=readFileSync(new URL('../../assets/public/oa-aesthetics-consultation.webp',import.meta.url));
 assert.equal(createHash('sha256').update(image).digest('hex'),'aba092b3f6949a396707f59eae6634815fa99ae2484fae9b286432b4b78793a7');
 assert.equal(image.length,84370);
 assert.match(body,/<img src="\/assets\/public\/oa-aesthetics-consultation\.webp" width="1200" height="800" alt="[^"]+" fetchpriority="high"/);
 assert.match(body,/<figcaption>Illustrative image<\/figcaption>/);
 assert.doesNotMatch(body,/oa-home-portrait\.webp|images\.unsplash\.com/);
});

test('IV therapy uses its own optimized local illustrative image and retains clinical safety',()=>{
 const body=main(read('iv-therapy.html'));
 const image=readFileSync(new URL('../../assets/public/oa-iv-infusion.webp',import.meta.url));
 assert.equal(createHash('sha256').update(image).digest('hex'),'445771dab8b6f8621410f5644bd8405b1660fc366ab7c680a89782e3ce34754f');
 assert.equal(image.length,69342);
 assert.equal(image.toString('ascii',0,4),'RIFF');
 assert.equal(image.toString('ascii',8,12),'WEBP');
 assert.match(body,/<img src="\/assets\/public\/oa-iv-infusion\.webp" width="1200" height="800" alt="[^"]+" fetchpriority="high"/);
 assert.match(body,/<figcaption>Illustrative image<\/figcaption>/);
 assert.equal((body.match(/<img\b/g)||[]).length,1);
 assert.doesNotMatch(body,/oa-home-portrait\.webp|oa-aesthetics-consultation\.webp|images\.unsplash\.com/);
 for(const value of ['NAD+','Same-bag and same-line','glutathione','clinical compatibility review','infection','clinician'])assert.ok(body.includes(value),value);
});


test('combined wrinkle-relaxer page uses a distinct verified consultation photo and preserves clinical copy',()=>{
 const body=main(read('botox.html'));
 const image=readFileSync(new URL('../../assets/public/oa-wrinkle-relaxer-consultation.webp',import.meta.url));
 assert.equal(image.length,64886);
 assert.equal(createHash('sha256').update(image).digest('hex'),'ebc3711e06ed2beca7e2c5b0214a81513f8924ddf3c04c7ecb0f9bad3b8d90c4');
 assert.equal(image.toString('ascii',0,4),'RIFF');
 assert.equal(image.toString('ascii',8,12),'WEBP');
 assert.match(body,/<img src="\/assets\/public\/oa-wrinkle-relaxer-consultation\.webp" width="1200" height="800" alt="[^"]+" fetchpriority="high"/);
 assert.match(body,/<figcaption>Illustrative image<\/figcaption>/);
 assert.equal((body.match(/<img\b/g)||[]).length,1);
 assert.doesNotMatch(body,/oa-home-portrait\.webp|oa-aesthetics-consultation\.webp|oa-iv-infusion\.webp|images\.unsplash\.com/);
 for(const value of ['Botox','Dysport','Xeomin','not interchangeable','three months','difficulty breathing','Botox $11 per unit'])assert.ok(body.includes(value),value);
});

test('homepage service preview images are local, distinct and limited to the two existing core paths',()=>{
 const body=main(read('index.html'));
 const images=[...body.matchAll(/<img src="([^"]+)"/g)].map(m=>m[1]);
 assert.deepEqual(images,['/assets/public/oa-home-portrait.webp','/assets/public/oa-aesthetics-consultation.webp','/assets/public/oa-iv-infusion.webp']);
 assert.equal(new Set(images).size,3);
 assert.equal((body.match(/class="oa-service-preview"/g)||[]).length,2);
 assert.equal((body.match(/<figcaption>Illustrative image<\/figcaption>/g)||[]).length,3);
 assert.equal((body.match(/<section\b/g)||[]).length,4);
 for(const path of images.slice(1))assert.ok(body.includes('src="'+path+'" width="1200" height="800"'));
 assert.doesNotMatch(body,/Flourish Longer|Pacific Urgent Care|wellness\.html|images\.unsplash\.com/);
});

test('dermal fillers has a distinct optimized local illustrative photograph, with educational and safety content preserved',()=>{
 const body=main(read('fillers.html'));
 const image=readFileSync(new URL('../../assets/public/oa-filler-consultation.webp',import.meta.url));
 assert.equal(image.length,67584);
 assert.equal(createHash('sha256').update(image).digest('hex'),'57560a0dcebf7c30a5b04b6838efedab392886fce7c25e24ebc2db6f3f135589');
 assert.equal(image.toString('ascii',0,4),'RIFF');
 assert.equal(image.toString('ascii',8,12),'WEBP');
 assert.match(body,/<img src="\/assets\/public\/oa-filler-consultation\.webp" width="1200" height="800" alt="[^"]+" fetchpriority="high"/);
 assert.match(body,/<figcaption>Illustrative image<\/figcaption>/);
 assert.equal((body.match(/<img\b/g)||[]).length,1);
 assert.doesNotMatch(body,/oa-home-portrait\.webp|oa-aesthetics-consultation\.webp|oa-iv-infusion\.webp|oa-wrinkle-relaxer-consultation\.webp|images\.unsplash\.com/);
 for(const value of ['Hyaluronic','blood vessel','blindness or stroke','unusual or severe pain','maintenance'])assert.ok(body.includes(value),value);
});

test('microneedling uses a distinct optimized local illustrative consultation and preserves RF-specific safety',()=>{
 const body=main(read('microneedling.html'));
 const image=readFileSync(new URL('../../assets/public/oa-microneedling-consultation.webp',import.meta.url));
 assert.equal(image.length,55282);
 assert.equal(createHash('sha256').update(image).digest('hex'),'6138f33810ad5168d7c9f74f49bb7adca595d8539f60865990641fee5db0adb3');
 assert.equal(image.toString('ascii',0,4),'RIFF');
 assert.equal(image.toString('ascii',8,12),'WEBP');
 assert.match(body,/<img src="\/assets\/public\/oa-microneedling-consultation\.webp" width="1200" height="800" alt="[^"]+" fetchpriority="high"/);
 assert.match(body,/<figcaption>Illustrative image<\/figcaption>/);
 assert.equal((body.match(/<img\b/g)||[]).length,2);
 const rf=readFileSync(new URL('../../assets/public/oa-rf-microneedling-treatment.webp',import.meta.url));
 assert.equal(rf.length,72126);
 assert.equal(createHash('sha256').update(rf).digest('hex'),'63f19dc07e468a3fc85f37fdd85191f9fe98abad1105716989a150e6c77a49f1');
 assert.equal(rf.toString('ascii',0,4),'RIFF');
 assert.equal(rf.toString('ascii',8,12),'WEBP');
 assert.match(body,/<figure class="oa-equipment-photo oa-rf-treatment-photo"><img src="\/assets\/public\/oa-rf-microneedling-treatment\.webp" width="1200" height="800" alt="[^"]+" loading="lazy" decoding="async"><figcaption>Illustrative RF treatment scene<\/figcaption>/);
 const rfCard=body.match(/<article class="oa-card"><h3>RF microneedling<\/h3>[\s\S]*?<\/article>/)?.[0]||'';
 assert.ok(rfCard.includes('/assets/public/oa-rf-microneedling-treatment.webp'));
 assert.deepEqual([...body.matchAll(/<img src="([^"]+)"/g)].map(m=>m[1]),['/assets/public/oa-microneedling-consultation.webp','/assets/public/oa-rf-microneedling-treatment.webp']);
 assert.doesNotMatch(body,/oa-rf-treatment-scene\.webp|oa-skin-tightening-consultation\.webp/);
 assert.doesNotMatch(body,/oa-home-portrait\.webp|oa-aesthetics-consultation\.webp|oa-iv-infusion\.webp|oa-wrinkle-relaxer-consultation\.webp|oa-filler-consultation\.webp|images\.unsplash\.com/);
 for(const value of ['Traditional microneedling','RF microneedling','Results and frequency','Downtime','RF-specific risks','fat loss','nerve injury','not FDA-authorized to deliver PRP','Ask for confirmed rates'])assert.ok(body.includes(value),value);
});

test('laser hair reduction has a distinct optimized illustrative photo and preserves clinical precautions',()=>{
 const body=main(read('laser-hair-removal.html'));
 const image=readFileSync(new URL('../../assets/public/oa-laser-hair-reduction.webp',import.meta.url));
 assert.equal(image.length,62144);
 assert.equal(createHash('sha256').update(image).digest('hex'),'91b690dac8e3251a072f625619abfd2666bf848bf8da5aae45cc5c00d3b47e9e');
 assert.equal(image.toString('ascii',0,4),'RIFF');
 assert.equal(image.toString('ascii',8,12),'WEBP');
 assert.match(body,/<img src="\/assets\/public\/oa-laser-hair-reduction\.webp" width="1200" height="800" alt="[^"]+" fetchpriority="high"/);
 assert.match(body,/<figcaption>Illustrative image<\/figcaption>/);
 assert.equal((body.match(/<img\b/g)||[]).length,1);
 assert.doesNotMatch(body,/oa-home-portrait\.webp|oa-aesthetics-consultation\.webp|oa-iv-infusion\.webp|oa-wrinkle-relaxer-consultation\.webp|oa-filler-consultation\.webp|oa-microneedling-consultation\.webp|images\.unsplash\.com/);
 for(const value of ['rather than promise permanent removal','four to six weeks','Protective eyewear','Burns, blistering, pigment changes','recent sun exposure','some hair can regrow','Pricing depends on the treatment area'])assert.ok(body.includes(value),value);
});

test('PRP uses an optimized local illustrative still life and retains clinical evidence limits and precautions',()=>{
 const body=main(read('prp.html'));
 const image=readFileSync(new URL('../../assets/public/oa-prp-preparation.webp',import.meta.url));
 assert.equal(image.length,56812);
 assert.equal(createHash('sha256').update(image).digest('hex'),'fc910853321dc9bbf6dca14e237f5e00cfcc9255167c00c5e341784a05bf79bb');
 assert.equal(image.toString('ascii',0,4),'RIFF');
 assert.equal(image.toString('ascii',8,12),'WEBP');
 assert.match(body,/<img src="\/assets\/public\/oa-prp-preparation\.webp" width="1200" height="800" alt="[^"]+" fetchpriority="high"/);
 assert.match(body,/<figcaption>Illustrative image<\/figcaption>/);
 assert.equal((body.match(/<img\b/g)||[]).length,1);
 assert.doesNotMatch(body,/oa-home-portrait\.webp|oa-aesthetics-consultation\.webp|oa-iv-infusion\.webp|oa-wrinkle-relaxer-consultation\.webp|oa-filler-consultation\.webp|oa-microneedling-consultation\.webp|oa-laser-hair-reduction\.webp|images\.unsplash\.com/);
 for(const value of ['Hair regrowth is not guaranteed','not an FDA-authorized combined use','blood draw','This is not a universal schedule','bleeding and infection','Pricing and procedure availability are confirmed during consultation'])assert.ok(body.includes(value),value);
});

test('skin tightening leads with the treatment scene and retains a distinct smaller equipment illustration',()=>{
 const body=main(read('skin-tightening.html'));
 const files=[['oa-rf-treatment-scene.webp',61044,'e287ef6b6eb3f372a046b24094672a82724ae3d07469fb0b299c8127be1afdce'],['oa-skin-tightening-consultation.webp',58326,'cbf94866004323a19880ba4b522ef697b66d97d00c90a7e0cb86a137917f77d0']];
 for(const [file,bytes,hash] of files){
  const image=readFileSync(new URL('../../assets/public/'+file,import.meta.url));
  assert.equal(image.length,bytes);
  assert.equal(createHash('sha256').update(image).digest('hex'),hash);
  assert.equal(image.toString('ascii',0,4),'RIFF');
  assert.equal(image.toString('ascii',8,12),'WEBP');
 }
 assert.match(body,/<figure class="oa-hero-photo"><img src="\/assets\/public\/oa-rf-treatment-scene\.webp" width="1200" height="800" alt="[^"]+" fetchpriority="high" decoding="async"><figcaption>Illustrative image<\/figcaption>/);
 assert.match(body,/<figure class="oa-equipment-photo"><img src="\/assets\/public\/oa-skin-tightening-consultation\.webp" width="1200" height="800" alt="[^"]+" loading="lazy" decoding="async"><figcaption>Illustrative equipment detail<\/figcaption>/);
 const imageSources=[...body.matchAll(/<img\s+src="([^"]+)"/g)].map(m=>m[1]);
 assert.deepEqual(imageSources,['/assets/public/oa-rf-treatment-scene.webp','/assets/public/oa-skin-tightening-consultation.webp']);
 assert.doesNotMatch(body,/images\.unsplash\.com/);
 for(const value of ['What is non-needling RF?','no fixed schedule or result is promised','burns, blisters, pigment changes','implanted devices','No skin-lightening outcome is guaranteed','Pricing is consultation-based'])assert.ok(body.includes(value),value);
});

test('shop retains a nontransactional catalog without unverified stock-photo branding',()=>{
 const body=main(read('shop.html'));
 assert.doesNotMatch(body,/images\.unsplash\.com/);
 assert.match(body,/For planning only\. No reservation, order, or payment is made/);
 assert.match(body,/No online product orders or payments are accepted through this page yet/);
 assert.equal((body.match(/class="catalog-add"/g)||[]).length,13);
 assert.match(body,/Variable price; confirm the exact product/);
 assert.match(body,/href="\/checkout\.html#retail-checkout">Review checkout/);
 assert.match(body,/id="shopping-cart"/);
 const checkout=main(read('checkout.html'));
 assert.match(checkout,/id="retail-checkout"/);
 assert.match(checkout,/disabled>Secure payment not available/);
 assert.doesNotMatch(checkout,/<input[^>]*(?:credit|card|password)/i);
 const ids=[...body.matchAll(/data-sku="([a-z0-9_]+)"/g)].map(m=>m[1]);
 assert.equal(new Set(ids).size,13);
 assert.ok(!ids.some(id=>id.includes('aftercare')));
 const code=read('shop.js');
 assert.doesNotMatch(code,/\b(?:fetch|XMLHttpRequest|sendBeacon|localStorage|innerHTML)\b/);
 assert.match(code,/sessionStorage\.setItem\(storageKey,JSON\.stringify\(\[\.\.\.bag\]\)\)/);
 const catalog=JSON.parse(code.match(/const rows=(\[.*\]);/)[1]);
 assert.deepEqual(catalog.map(row=>row[0]),ids);
 for(const item of JSON.parse(read('app/catalog.json')).retail)assert.equal(catalog.find(r=>r[0]===item.code)[3],item.reference_price_cents);
 assert.match(read('shop.html'),/<script src="\/shop\.js" defer>/);
});


test('laser skin rejuvenation education is separate from RF and hair reduction, with availability and pricing gated',()=>{
 const skin=main(read('skin-tightening.html'));
 assert.match(skin,/id="laser-rejuvenation"/);
 for(const value of ['Non-ablative laser skin rejuvenation','not ablative laser resurfacing','does not establish the same results','not currently offered for treatment booking or pricing','eye injury','device-specific and clinical review','https://pubmed.ncbi.nlm.nih.gov/37991524/'])assert.ok(skin.includes(value),value);
 assert.match(main(read('aesthetics.html')),/non-ablative laser skin rejuvenation, an option under device-specific and clinical review/);
 assert.match(main(read('laser-hair-removal.html')),/href="\/skin-tightening\.html#laser-rejuvenation"/);
 assert.doesNotMatch(main(read('aesthetic-pricing.html')), /laser skin rejuvenation/i);
 assert.doesNotMatch(skin,/FDA-cleared laser rejuvenation/i);
 assert.match(skin,/AresLite DM40 Plus brochure lists an SR mode/);
 assert.equal((skin.match(/<img\b/g)||[]).length,2);
 const laserEducation=skin.match(/<div id="laser-rejuvenation"[\s\S]*?<\/div>/)?.[0]||'';
 assert.ok(laserEducation.includes('not currently offered for treatment booking or pricing'));
 assert.doesNotMatch(laserEducation,/<img\b/);
});


test('device descriptions name verified reference models without branding the illustrative machine photos',()=>{
 const laser=main(read('laser-hair-removal.html')),micro=main(read('microneedling.html')),skin=main(read('skin-tightening.html'));
 assert.match(laser,/AresLite DM40 Plus, a professional diode laser platform/);
 assert.match(laser,/handpiece display and a cooling system/);
 assert.match(micro,/MINAS TM50B platform/);
 assert.match(skin,/MINAS TM50B platform/);
 assert.match(micro,/pen-style device/);
 assert.doesNotMatch(micro,/Dr\. Skin Pen|Dr\. Pen/);
 for(const html of [laser,micro,skin])for(const match of html.matchAll(/<img\b[^>]*alt="([^"]+)"[^>]*>/gi))assert.doesNotMatch(match[1],/AresLite|DM40|MINAS|TM50B|Dr\. Skin Pen/i);
 const botox=main(read('botox.html'));
 for(const value of ['Official Botox Cosmetic product information','Official Dysport product information','Official Xeomin product information','Units are not interchangeable','difficulty breathing','Botox $11 per unit'])assert.ok(botox.includes(value),value);
 assert.match(botox,/href="https:\/\/www\.botoxcosmetic\.com\//);
 assert.match(botox,/href="https:\/\/www\.dysportusa\.com\/faqs"/);
 assert.match(botox,/href="https:\/\/www\.xeominaesthetic\.com\//);
});


test('Wellness has its own local illustrative lifestyle image and preserves its three independent pathways',()=>{
 const body=main(read('wellness.html'));
 const image=readFileSync(new URL('../../assets/public/oa-wellness-lifestyle.webp',import.meta.url));
 assert.equal(image.length,117180);
 assert.equal(createHash('sha256').update(image).digest('hex'),'9135262d110a2a5b94ab2da6b25b1acff9ac322fa2da8be17464942bd2e98a99');
 assert.equal(image.toString('ascii',0,4),'RIFF');
 assert.equal(image.toString('ascii',8,12),'WEBP');
 assert.match(body,/<img src="\/assets\/public\/oa-wellness-lifestyle\.webp" width="1200" height="800" alt="[^"]+" fetchpriority="high"/);
 assert.match(body,/<figcaption>Illustrative image<\/figcaption>/);
 assert.equal((body.match(/<img\b/g)||[]).length,1);
 assert.equal((body.match(/<section\b/g)||[]).length,3);
 for(const value of ['Orange Aesthetics &amp; Wellness','Pacific Urgent Care &amp; Family Medicine','Flourish Longer with Kaja','independent unpaid referral partner','No shared booking','https://pacific-uc.com/','https://flourishlonger.com/'])assert.ok(body.includes(value),value);
 assert.doesNotMatch(main(read('index.html')), /oa-wellness-lifestyle|Flourish Longer|Pacific Urgent Care/);
});


test('RF equipment illustration and treatment metadata distinguish the applicators and preserve service gates',()=>{
 const skin=read('skin-tightening.html'),laser=read('laser-hair-removal.html');
 assert.match(skin,/alt="Illustrative silver RF applicator with a transparent electrode tip and black collar beside a treatment machine"/);
 assert.match(main(skin),/broad cooling attachment is distinct from the fractional RF treatment handpiece/);
 assert.match(main(skin),/verify the applicable handpiece, device labeling and suitability/);
 assert.match(skin,/<meta name="description" content="Explore non-needling radiofrequency skin tightening consultations and learn about laser skin rejuvenation under clinical review in Orange, CA\."/);
 assert.match(main(skin),/not currently offered for treatment booking or pricing/);
 assert.doesNotMatch(laser,/<meta name="description"[^>]*introductory treatment/);
 assert.match(laser,/<meta name="description"[^>]*consultation-based pricing/);
});


test('injectable comparison distinguishes three U.S. product labels, pricing and immediate safety disclosure',()=>{
 const body=main(read('botox.html'));
 const cards=[...body.matchAll(/<article class="oa-card oa-injectable-card" data-product="([^"]+)" aria-labelledby="([^"]+)">([\s\S]*?)<\/article>/g)];
 assert.deepEqual(cards.map(c=>c[1]),['botox','dysport','xeomin']);
 const expected=[['Botox Cosmetic','OnabotulinumtoxinA','platysma bands','485d9b71-6881-42c5-a620-a4360c7192ab','$11 per unit'],['Dysport','AbobotulinumtoxinA','younger than 65','97513722-8426-4ce3-b85d-0e08e436a140','Ask for current pricing'],['Xeomin','IncobotulinumtoxinA','accessory proteins','ccdc3aae-6e2d-4cd0-a51c-8375bfee9458','Ask for current pricing']];
 cards.forEach((c,i)=>{
  assert.ok(c[3].includes('id="'+c[2]+'"'));
  for(const v of expected[i])assert.ok(c[3].includes(v),v);
  assert.ok(c[3].includes('Prescription treatment'));
  assert.ok(c[3].includes('U.S. approved cosmetic uses'));
  assert.doesNotMatch(c[3],/<img\b|<svg\b|\bBuy now\b/);
 });
 assert.equal((body.match(/id="injectable-safety"/g)||[]).length,1);
 assert.ok(body.indexOf('id="injectable-safety"')>body.indexOf('data-product="xeomin"'));
 assert.ok(body.indexOf('id="injectable-safety"')<body.indexOf('<h2>What to expect</h2>'));
 for(const v of ['boxed warning','life-threatening','difficulty breathing','Units are not interchangeable','three months','Botox $11 per unit','Cow’s milk protein allergy'])assert.ok(body.includes(v),v);
 assert.equal((body.match(/<img\b/g)||[]).length,1);
});


test('public stylesheet uses local editorial imagery and readable brand text tokens',()=>{
 const css=read('styles.css');
 assert.doesNotMatch(css,/images\.unsplash\.com|(?:^|[;{])color:var\(--bronze\)/i);
 assert.match(css,/--bronze:#a77b61/);
 assert.match(css,/--bronze-text:#7d5944/);
 assert.match(css,/--muted:#57675e/);
 const luminance=hex=>{
  const v=hex.match(/[0-9a-f]{2}/gi).map(channel=>parseInt(channel,16)/255).map(c=>c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4);
  return 0.2126*v[0]+0.7152*v[1]+0.0722*v[2];
 };
 const ratio=(a,b)=>(Math.max(luminance(a),luminance(b))+0.05)/(Math.min(luminance(a),luminance(b))+0.05);
 // Target the known light card, hero, soft section, note and page surfaces.
 // This is a token-level check, not certification of every text/background pair.
 for(const fg of ['7d5944','57675e','435d60'])for(const bg of ['faf8f3','f6f4ef','e7eee8','fffdf9','f4f0e8'])assert.ok(ratio(fg,bg)>=4.5,fg+' on '+bg);
 assert.match(css,/header \.nav-group\[open\]>\.nav-submenu\{display:grid\}/);
 assert.doesNotMatch(css,/\.nav-group:(?:hover|focus-within)>\.nav-submenu/);
 for(const name of pages)assert.doesNotMatch(read(name),/images\.unsplash\.com/i,name);
});

test('public member entry points link to inquiry and clearly gated access, never credential entry',()=>{
 const html=read('memberships.html');
 assert.match(html,/<a class="btn" href="#member-signup-info">Create free account<\/a>/);
 assert.match(html,/id="member-signup-info"/);
 assert.match(html,/No monthly fee/);
 assert.match(main(read("checkout.html")),/href="\/memberships\.html#member-signup-info">Create free account to continue/);
 assert.match(html,/<a class="text-link" href="#member-login-info">Member login<\/a>/);
 assert.match(html,/id="membership-plans"/);
 assert.match(html,/id="member-login-info"/);
 assert.match(html,/Login and online billing are not currently available/);
 assert.doesNotMatch(html,/<input\b[^>]*type="password"|\/api\/demo-member\//i);
});

test('unified member draft catalog matches public reference prices, with medical add-ons and variable pricing excluded',async()=>{
 const {referenceCartCatalog}=await import('../lib/reference-member-cart-catalog.mjs');
 const publicRows=JSON.parse(read('shop.js').match(/const rows=(\[.*\]);/)[1]);
 assert.deepEqual(referenceCartCatalog.filter(x=>x.kind==='retail').map(x=>[x.sku,x.name,x.size,x.cents]),publicRows);
 const pricing=main(read('pricing.html'));
 for(const row of referenceCartCatalog.filter(x=>x.kind==='iv')){
  assert.ok(pricing.includes('<strong>'+row.name+'</strong>'),row.sku);
  assert.ok(pricing.includes('<b>$'+row.cents/100+'</b>'),row.sku);
  assert.equal(row.max,1);
 }
 assert.ok(!referenceCartCatalog.some(x=>/add.on|glutathione|high.dose|additional_hydration/i.test(x.sku)));
 assert.deepEqual(referenceCartCatalog.filter(x=>x.kind==='membership').map(x=>[x.sku,x.cents]),[['membership_wellness',9900],['membership_performance',19900],['membership_elite',39900]]);
 assert.doesNotMatch(read('shop.js'),/iv_basic_hydration|membership_performance/);
});

test('public membership choices remain inquiry links, with only allowlisted local plan intent hooks',()=>{
 const html=main(read('memberships.html'));
 for(const plan of ['wellness','performance','elite'])assert.ok(html.includes('href="/appointment-request.html?membership='+plan+'" data-member-plan="'+plan+'"'));
 assert.doesNotMatch(html,/\/portal#plan-/);
});

test('public checkout describes planned guest option without live contact capture',()=>{
 const html=main(read('checkout.html'));
 assert.match(html,/data-guest-preview href="\/contact\.html">Ask about guest checkout/);
 assert.doesNotMatch(html,/\/guest-checkout|\/api\/demo-guest-retail|<input\b[^>]*type="email"/);
});

test('service detail page calls to action preselect only published callback categories',()=>{
 const map={'botox.html':'injectables','fillers.html':'injectables','microneedling.html':'skin','prp.html':'skin','skin-tightening.html':'skin','laser-hair-removal.html':'laser','iv-therapy.html':'iv','pricing.html':'iv','iv-combinations.html':'iv','weight-loss.html':'consultation'};
 for(const [page,code] of Object.entries(map))assert.ok(main(read(page)).includes('/appointment-request.html?service='+code),page);
});
