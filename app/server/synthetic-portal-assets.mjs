// Serve only fixed, non-public local portal assets. No arbitrary file lookup.
import {readFile} from 'node:fs/promises';
const definitions=Object.freeze({
 '/portal':['../prototypes/synthetic-portal.html','text/html; charset=utf-8'],
 '/portal.css':['../prototypes/synthetic-portal.css','text/css; charset=utf-8'],
 '/portal.mjs':['../prototypes/synthetic-portal.mjs','text/javascript; charset=utf-8'],
 '/cart-handoff.mjs':['../prototypes/cart-handoff.mjs','text/javascript; charset=utf-8'],
 '/checkin-camera.mjs':['../prototypes/checkin-camera.mjs','text/javascript; charset=utf-8'],
  '/medication-code.mjs':['../lib/medication-code.mjs','text/javascript; charset=utf-8'],
  '/medication-camera.mjs':['../prototypes/medication-camera.mjs','text/javascript; charset=utf-8'],
  '/medication-workspace.mjs':['../prototypes/medication-workspace.mjs','text/javascript; charset=utf-8']
});
const headers=Object.freeze({'cache-control':'no-store','x-content-type-options':'nosniff','x-frame-options':'DENY','referrer-policy':'no-referrer','x-robots-tag':'noindex, nofollow','cross-origin-resource-policy':'same-origin','permissions-policy':'camera=(), microphone=(), geolocation=()','content-security-policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'"});
export async function createPortalAssetHandler({memberPreview=false}={}){
 const assets=new Map(await Promise.all(Object.entries(definitions).map(async ([path,[file,type]])=>[path,{type,body:await readFile(new URL(file,import.meta.url))}])));
 if(memberPreview){
  // A pinned npm dependency, read from one exact local file; no remote script/CDN or arbitrary path.
  const decoder=await readFile(new URL('../node_modules/jsqr/dist/jsQR.js',import.meta.url),'utf8');
  assets.set('/checkin-decoder.mjs',{type:'text/javascript; charset=utf-8',body:'const module={exports:{}};const exports=module.exports;\n'+decoder+'\nexport default module.exports;\n'});
  for(const [path,file,type] of [['/guest-checkout','../prototypes/guest-retail.html','text/html; charset=utf-8'],['/guest-retail.mjs','../prototypes/guest-retail.mjs','text/javascript; charset=utf-8']]){
   assets.set(path,{type,body:await readFile(new URL(file,import.meta.url))});
  }
  for(const path of ['/shop.html','/checkout.html','/memberships.html','/pricing.html','/appointment-request.html']){
   let html=await readFile(new URL('../..'+path,import.meta.url),'utf8');
   html=html.replace(/<link rel="canonical"[^>]*>/g,'').replace(/href="\/styles\.css\?[^"]+"/g,'href="/styles.css"');
   html=html.replace(/data-demo-signup href="\/contact\.html">Ask about free account access/g,'data-demo-signup href="/portal#checkout">Create free demo account').replace(/data-demo-login href="\/contact\.html">Contact us about your membership/g,'data-demo-login href="/portal#checkout-login">Sign in to demo account');
   if(path==='/appointment-request.html'){
    html=html.replace('<form id="appointment-form"','<p class="note"><strong>Fictional details only:</strong> Demo Customer A, demo-guest@example.invalid, 202-555-0100. No actual callback, email or booking is sent.</p><form id="appointment-form"');
    html=html.replace('autocomplete="name"','autocomplete="off" placeholder="Demo Customer A"').replace('autocomplete="email"','autocomplete="off" placeholder="demo-guest@example.invalid"').replace('autocomplete="tel"','autocomplete="off" placeholder="202-555-0100"');
   }
   if(path==='/checkout.html')html=html.replace('data-guest-preview href="/contact.html">Ask about guest checkout','data-guest-preview href="/guest-checkout">Continue as guest');
   // Only known public plan links become local checkout intents. Public files retain inquiry fallback.
   if(path==='/memberships.html'){
    html=html.replace(/href="\/appointment-request\.html\?membership=(wellness|performance|elite)" data-member-plan="\1" aria-label="Request (Wellness|Performance|Elite) membership enrollment"/g,(_,code,name)=>'href="/portal#plan-'+code+'" data-member-plan="'+code+'" aria-label="Review '+name+' membership in cart"');
   }
   html=html.replace(/<body[^>]*>/,m=>m+'<div style="padding:10px;background:#fff0d6;text-align:center">LOCAL DEMO ONLY — fake records, no actual orders or payments.</div>');
   assets.set(path,{type:'text/html; charset=utf-8',body:html,preview:true});
  }
  for(const path of ['/styles.css','/shop.js','/site-search.js','/appointment-request-client.js']){
   let body=await readFile(new URL('../..'+path,import.meta.url),'utf8');
   if(path==='/styles.css')body=body.replace(/^@import[^\n]*\n/,'');
   assets.set(path,{type:path.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8',body,preview:true});
  }
 }
 return (req,origin)=>{
  const asset=assets.get(req.url);if(!asset)return null;
  const reject=(status,extra={})=>({status,headers:{...headers,...extra},body:''});
  const seen=new Set();
  for(let k=0;k<req.rawHeaders.length;k+=2){const name=req.rawHeaders[k].toLowerCase();if(['host','origin','sec-fetch-site','content-length','transfer-encoding'].includes(name)){if(seen.has(name))return reject(400);seen.add(name);}}
  if(req.headers.host!==new URL(origin).host||(req.headers.origin!==undefined&&req.headers.origin!==origin)||(req.headers['sec-fetch-site']!==undefined&&!['same-origin','none'].includes(req.headers['sec-fetch-site'])))return reject(403);
  if(!['GET','HEAD'].includes(req.method))return reject(405,{allow:'GET, HEAD'});
  if((req.headers['content-length']!==undefined&&req.headers['content-length']!=='0')||req.headers['transfer-encoding']!==undefined)return reject(400);
  return {status:200,headers:{...headers,...(memberPreview&&req.url==='/portal'?{'permissions-policy':'camera=(self), microphone=(), geolocation=()'}:{}),...(asset.preview?{'content-security-policy':headers['content-security-policy'].replace("style-src 'self'","style-src 'self' 'unsafe-inline'")}:{}),'content-type':asset.type},body:req.method==='HEAD'?'':asset.body};
 };
}
