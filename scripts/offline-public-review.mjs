// Build a local, noninteractive visual review copy of the actual rendered candidate.
// Nothing in this module publishes a site, calls the appointment API or handles patient data.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,readdir} from 'node:fs/promises';
import {resolve,join,relative,isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';

const notice='OFFLINE DESIGN REVIEW — Not the live website. Forms, payments and external links are disabled. Typography may differ.';
const csp="default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'none'; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none'; media-src 'none'";
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');

export async function createOfflineReview({root,output,pages,allowed}){
 const out=resolve(output),rel=relative(root,out);
 // Never place generated preview files in the public repository asset directory.
 assert.ok(rel.startsWith('..')||isAbsolute(rel),'Review output must be outside the repository');
 const commit=process.env.GITHUB_SHA||execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
 assert.match(commit,/^[a-f0-9]{40}$/);
 assert.equal(new Set(pages).size,pages.length);
 for(const name of pages)assert.match(name,/^[a-z][a-z0-9-]*\.html$/);
 await mkdir(out,{recursive:true});
 assert.deepEqual(await readdir(out),[],'Use a fresh offline review output directory');
 // The browser's current review intentionally uses fallback fonts. Match that layout;
 // remove unused legacy external image declarations only in this review copy.
 function offlineCSS(css){
  const clean=css.replace(/^@import[^\r\n]*;\s*$/gm,'').replace(/url\(\s*(?:"[^"]*"|'[^']*'|[^)]*)\s*\)/gi,'none');
  assert.doesNotMatch(clean,/@import\b|url\s*\(|image-set\s*\(/i);
  return clean;
 }
 const css=offlineCSS(await readFile(join(root,'styles.css'),'utf8'))+
 '\n.oa-offline-review-notice{padding:8px 5%;background:#435d60;color:#fff;font:600 12px/1.5 Arial,sans-serif;text-align:center;overflow-wrap:anywhere}.oa-offline-review-notice p{margin:0}';
 const imageMap={};
 for(const path of allowed){
  if(!/^assets\/public\/[a-z0-9-]+\.webp$/.test(path))continue;
  const bytes=await readFile(join(root,path));
  assert.equal(bytes.toString('ascii',0,4),'RIFF');
  assert.equal(bytes.toString('ascii',8,12),'WEBP');
  imageMap['/'+path]='data:image/webp;base64,'+bytes.toString('base64');
 }
 const records=new Map();
 return {
  async capture(page,path){
   assert.ok(pages.includes(path)&&!records.has(path),'Unexpected or duplicate review page');
   const markup=await page.content();
   const snapshot=await page.evaluate(({markup,path,pages,css,imageMap,notice,csp})=>{
    const doc=new DOMParser().parseFromString(markup,'text/html');
    // Work only on a detached DOM; never execute candidate scripts again.
    doc.querySelectorAll('script,link,base,iframe,object,embed,video,audio,source,track,template,noscript,meta[http-equiv]').forEach(node=>node.remove());
    for(const form of [...doc.querySelectorAll('form')]){
     const replacement=doc.createElement('div');
     replacement.id=form.id;replacement.className=form.className;
     while(form.firstChild)replacement.append(form.firstChild);
     form.replaceWith(replacement);
    }
    const blockedAttributes=new Set(['srcset','imagesrcset','imagesizes','ping','formaction','formenctype','formmethod','formtarget','form','action','target','download','autofocus','srcdoc','background','poster','data','codebase','archive','manifest']);
    for(const node of doc.querySelectorAll('*')){
     for(const attr of [...node.attributes]){
      const name=attr.name.toLowerCase();
      if(name.startsWith('on')||blockedAttributes.has(name)||name==='xlink:href')node.removeAttribute(attr.name);
     }
     if(node.hasAttribute('contenteditable'))node.setAttribute('contenteditable','false');
     if(node.hasAttribute('src')&&node.tagName!=='IMG')node.removeAttribute('src');
     if(node.hasAttribute('href')&&node.tagName!=='A')node.removeAttribute('href');
    }
    for(const control of doc.querySelectorAll('input,select,textarea,button,fieldset')){
     control.setAttribute('disabled','');
     control.removeAttribute('name');control.removeAttribute('autofocus');
     control.setAttribute('autocomplete','off');
     if(control.tagName==='INPUT'){control.removeAttribute('value');control.removeAttribute('checked');}
     if(control.tagName==='TEXTAREA')control.textContent='';
    }
    let embedded=0;
    for(const img of doc.querySelectorAll('img')){
     const original=img.getAttribute('src')||'';
     const url=new URL(original,'https://orangeaesthetics.com/'+path);
     if(url.origin!=='https://orangeaesthetics.com'||!Object.hasOwn(imageMap,url.pathname))throw new Error('Unapproved image in '+path+': '+original);
     img.src=imageMap[url.pathname];img.loading='eager';embedded++;
    }
    const links=[];
    let disabledLinks=0;
    for(const a of doc.querySelectorAll('a[href]')){
     const href=a.getAttribute('href');
     const url=new URL(href,'https://orangeaesthetics.com/'+path);
     const target=url.pathname==='/'?'index.html':url.pathname.slice(1);
     if(url.origin==='https://orangeaesthetics.com'&&pages.includes(target)){
      // Do not carry query state into the offline copy. Navigation and local anchors remain usable.
      a.setAttribute('href',href.startsWith('#')?url.hash:target+url.hash);
      links.push({target,anchor:url.hash.slice(1)});
     }else{
      a.removeAttribute('href');a.setAttribute('aria-disabled','true');
      a.setAttribute('tabindex','-1');a.setAttribute('title','External action disabled in offline design review');
      disabledLinks++;
     }
    }
    // Existing inline styles (e.g. IV table) must not introduce any resource requests.
    for(const node of doc.querySelectorAll('style,[style]')){
     const text=node.tagName==='STYLE'?node.textContent:node.getAttribute('style');
     if(/@import\b|url\s*\(|image-set\s*\(/i.test(text||''))throw new Error('Unexpected resource in inline styling on '+path);
    }
    const policy=doc.createElement('meta');
    policy.setAttribute('http-equiv','Content-Security-Policy');policy.content=csp;
    const robots=doc.createElement('meta');robots.name='robots';robots.content='noindex,nofollow';
    doc.head.prepend(policy,robots);
    const sheet=doc.createElement('style');sheet.textContent=css;
    // Match the original stylesheet ordering: shared CSS before any page-specific style.
    const firstStyle=doc.head.querySelector('style');
    if(firstStyle)firstStyle.before(sheet);else doc.head.append(sheet);
    const banner=doc.createElement('aside');banner.className='oa-offline-review-notice';banner.setAttribute('role','note');banner.textContent=notice;
    doc.body.prepend(banner);
    return {html:'<!doctype html>\n'+doc.documentElement.outerHTML,embedded,disabledLinks,links,ids:[...doc.querySelectorAll('[id]')].map(node=>node.id)};
   },{markup,path,pages,css,imageMap,notice,csp});
   const bytes=Buffer.from(snapshot.html,'utf8');
   await writeFile(join(out,path),bytes,{flag:'wx'});
   records.set(path,{path,bytes:bytes.length,sha256:sha256(bytes),embeddedImages:snapshot.embedded,disabledExternalLinks:snapshot.disabledLinks,links:snapshot.links,ids:snapshot.ids});
  },
  async verifyAndFinish(browser){
   assert.equal(records.size,pages.length,'Incomplete review capture');
   for(const record of records.values()){
    for(const link of record.links){
     const target=records.get(link.target);
     assert.ok(target,record.path+' links to missing '+link.target);
     if(link.anchor)assert.ok(target.ids.includes(decodeURIComponent(link.anchor)),record.path+' links to missing anchor '+link.target+'#'+link.anchor);
    }
   }
   const attemptedNetwork=[];
   const checks=[];
   for(const width of [375,1280]){
    const context=await browser.newContext({viewport:{width,height:900},javaScriptEnabled:false,serviceWorkers:'block'});
    try{
     await context.route('**/*',route=>{
      const url=route.request().url();
      if(/^https?:/i.test(url)){attemptedNetwork.push(url);return route.abort();}
      return route.continue();
     });
     const page=await context.newPage();
     page.on('request',request=>{if(/^https?:/i.test(request.url()))attemptedNetwork.push(request.url());});
     for(const name of pages){
      await page.goto(pathToFileURL(join(out,name)).href,{waitUntil:'load'});
      const info=await page.evaluate(async()=>{
       const imgs=[...document.querySelectorAll('img')];
       await Promise.all(imgs.map(img=>img.decode()));
       return {h1:document.querySelectorAll('main h1').length,viewport:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,images:imgs.length,allImagesLocal:imgs.every(img=>img.src.startsWith('data:image/webp;base64,')&&img.naturalWidth>0),activeElements:document.querySelectorAll('script,form,iframe,object,embed,link').length,enabledControls:document.querySelectorAll('input:not([disabled]),select:not([disabled]),textarea:not([disabled]),button:not([disabled])').length,externalAnchors:[...document.querySelectorAll('a[href]')].filter(a=>!a.href.startsWith('file:')).length,notice:!!document.querySelector('.oa-offline-review-notice'),policy:document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content};
      });
      assert.equal(info.h1,1,name+' main heading');
      assert.ok(info.scrollWidth<=info.viewport+2,name+' preview overflow at '+width+'px');
      assert.equal(info.images,records.get(name).embeddedImages);
      assert.ok(info.allImagesLocal);
      assert.equal(info.activeElements,0);
      assert.equal(info.enabledControls,0);
      assert.equal(info.externalAnchors,0);
      assert.ok(info.notice);
      assert.equal(info.policy,csp);
      checks.push({page:name,width,images:info.images,result:'PASS'});
     }
     // Confirm the review package is actually browsable using ordinary relative file links.
     await page.goto(pathToFileURL(join(out,'index.html')).href);
     await page.locator('main .oa-home-hero').getByRole('link',{name:'Explore aesthetics',exact:true}).click();
     assert.equal(page.url(),pathToFileURL(join(out,'aesthetics.html')).href);
     await page.goto(pathToFileURL(join(out,'wellness.html')).href);
     assert.ok(await page.locator('main a[aria-disabled="true"]').count()>=2,'Independent partner links must be disabled in offline review');
    }finally{await context.close();}
   }
   assert.deepEqual(attemptedNetwork,[],'Offline review attempted a network request');
   const manifest={schema:1,sourceCommit:commit,reviewOnly:true,notes:['Captured default rendered public pages from the isolated browser review.','Local HTML navigation only. Scripts, forms, external links, query preselection and interactive calculators are disabled.','Fallback fonts are used; not an exact production-font or literal 200% zoom review.','This is not clinical approval or a deployment.'],files:[...records.values()].map(({ids,links,...record})=>record),verification:{checks:checks.length,viewports:[375,1280],networkRequests:0,results:checks}};
   await writeFile(join(out,'REVIEW-MANIFEST.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
   await writeFile(join(out,'START-HERE.txt'),'ORANGE AESTHETICS — PRIVATE OFFLINE DESIGN REVIEW\n\n1. Extract the entire downloaded ZIP into a folder.\n2. Open index.html in Chrome or Edge.\n3. Browse the internal navigation and treatment pages. Use the separate screenshot artifact to compare the four tested widths.\n\nSource Git commit: '+commit+'\nAll 20 public pages, with images embedded. No internet connection required.\nNo live forms, contact submission, checkout, external links or clinical decision tools. Do not enter personal or patient information. Fonts are fallback fonts, not the exact production font files. Generated photographs are illustrative and await visual/clinical approval.\n\nThis review copy is not a published website. Do not deploy it.\n',{flag:'wx'});
   console.log('Offline review verified: '+records.size+' pages, '+checks.length+' local file layout checks, zero network requests, all controls disabled.');
   return {pages:records.size,checks:checks.length,networkRequests:0};
  }
 };
}
