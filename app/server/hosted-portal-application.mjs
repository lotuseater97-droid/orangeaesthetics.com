// Review-only same-origin portal transport. Approved server-side session integration
// must resolve an opaque cookie to a verified JWT and terminate the session authoritatively.
// Never accept a browser bearer, demo account, URL credential or client-provided role.
import {readFile} from 'node:fs/promises';
const headers=Object.freeze({'cache-control':'no-store','x-content-type-options':'nosniff','x-frame-options':'DENY','referrer-policy':'no-referrer','x-robots-tag':'noindex, nofollow','cross-origin-resource-policy':'same-origin','permissions-policy':'camera=(self), microphone=(), geolocation=()','content-security-policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'"});
const failure=(status,error)=>new Response(JSON.stringify({error}),{status,headers:{...headers,'content-type':'application/json; charset=utf-8'}});
export async function createHostedPortalApplication({mode,application,allowedOrigin,resolveSession,endSession}={}){
 if(mode!=='review_candidate'||typeof application?.handle!=='function'||typeof resolveSession!=='function'||typeof endSession!=='function'||new URL(allowedOrigin).origin!==allowedOrigin||!allowedOrigin.startsWith('https://'))throw TypeError('Explicit reviewed server-side session integration required');
 const definitions={
  '/portal':['../prototypes/synthetic-portal.html','text/html; charset=utf-8'],
  '/portal.css':['../prototypes/synthetic-portal.css','text/css; charset=utf-8'],
  '/portal.mjs':['../prototypes/synthetic-portal.mjs','text/javascript; charset=utf-8'],
  '/cart-handoff.mjs':['../prototypes/cart-handoff.mjs','text/javascript; charset=utf-8'],
  '/checkin-camera.mjs':['../prototypes/checkin-camera.mjs','text/javascript; charset=utf-8'],
  '/medication-code.mjs':['../lib/medication-code.mjs','text/javascript; charset=utf-8'],
  '/medication-camera.mjs':['../prototypes/medication-camera.mjs','text/javascript; charset=utf-8'],
  '/medication-workspace.mjs':['../prototypes/medication-workspace.mjs','text/javascript; charset=utf-8']
 };
 const guestEnabled=application.guestRetailReviewEnabled===true;
 if(guestEnabled){definitions['/guest-retail']=['../prototypes/guest-retail.html','text/html; charset=utf-8'];definitions['/guest-retail.mjs']=['../prototypes/guest-retail.mjs','text/javascript; charset=utf-8'];}
 const assets=new Map();
 for(const [path,[file,type]] of Object.entries(definitions)){
  let body=await readFile(new URL(file,import.meta.url),'utf8');
  if(path==='/portal')body=body.replace('<html lang="en">','<html lang="en" data-mode="hosted-review">').replace('Local synthetic workspace','Protected hosted review').replace('LOCAL DEVELOPMENT SANDBOX','PROTECTED HOSTED REVIEW').replace('Invented records only. No real accounts, patient data, payments or live connections.','Authorized synthetic records only. No actual payments, payroll or clinical activation.').replace('<div id="login-panel" class="panel login">','<div id="login-panel" class="panel login" hidden inert>').replace('This is a functional synthetic development interface, not a deployed business or clinical system.','Hosted review only. Not a deployed clinical or payment system.');
  if(path==='/guest-retail')body=body.replace('<html lang="en">','<html lang="en" data-mode="hosted-review">').replace('LOCAL DEVELOPMENT SANDBOX','SYNTHETIC GUEST RETAIL REVIEW').replace('Private test order recovery code','Private guest draft code').replace('Anyone with the code can access this fictional order.','A holder of the code and an authenticated member account can link this fictional draft once.').replace('We do not store it in this browser or send it to anyone.','The code is shown here only; the database retains its digest. It is not emailed.').replace('<a href="/checkout.html#retail-checkout">Back to checkout</a><a href="/memberships.html#member-signup-info">Create a free account instead</a>','<a href="/portal">Return to protected member portal</a>');
  assets.set(path,{body,type});
 }
 const decoder=await readFile(new URL('../node_modules/jsqr/dist/jsQR.js',import.meta.url),'utf8');
 assets.set('/checkin-decoder.mjs',{body:'const module={exports:{}};const exports=module.exports;\n'+decoder+'\nexport default module.exports;\n',type:'text/javascript; charset=utf-8'});
 return Object.freeze({async handle(request){
  if(!(request instanceof Request)||request.signal.aborted)return failure(400,'VALIDATION');
  const url=new URL(request.url),origin=request.headers.get('origin'),site=request.headers.get('sec-fetch-site');
  if(url.origin!==allowedOrigin||origin!==null&&origin!==allowedOrigin||site!==null&&!['same-origin','none'].includes(site)||request.method==='POST'&&origin!==allowedOrigin||request.headers.has('authorization'))return failure(403,'FORBIDDEN');
  const asset=assets.get(url.pathname),logout=url.pathname==='/api/private/logout',api=url.pathname.startsWith('/api/');
  if(!asset&&!api)return failure(404,'NOT_FOUND');
  if(asset&&(url.search||!['GET','HEAD'].includes(request.method)))return failure(405,'METHOD_NOT_ALLOWED');
  if(logout&&(url.search||request.method!=='POST'||request.body!==null))return failure(400,'VALIDATION');
  if(url.pathname==='/api/guest-retail/checkout')return guestEnabled?application.handle(request):failure(404,'NOT_FOUND');
  if(guestEnabled&&asset&&['/guest-retail','/guest-retail.mjs','/portal.css','/cart-handoff.mjs'].includes(url.pathname))return new Response(request.method==='HEAD'?null:asset.body,{status:200,headers:{...headers,'content-type':asset.type}});
  let credential;
  try{credential=await resolveSession(request);}catch{return failure(401,'UNAUTHENTICATED');}
  if(typeof credential!=='string'||credential.length>8192||!(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/).test(credential))return failure(401,'UNAUTHENTICATED');
  const session=await application.handle(new Request(allowedOrigin+'/api/private/session',{headers:{authorization:'Bearer '+credential}}));
  if(session.status!==200)return failure(session.status===403?403:401,'UNAUTHENTICATED');
  if(logout){
   try{if(await endSession(request)!==true)return failure(409,'CONFLICT');}catch{return failure(409,'CONFLICT');}
   return new Response(JSON.stringify({signed_out:true}),{status:200,headers:{...headers,'content-type':'application/json; charset=utf-8'}});
  }
  if(asset)return new Response(request.method==='HEAD'?null:asset.body,{status:200,headers:{...headers,'content-type':asset.type}});
  if(url.pathname==='/api/private/session'&&request.method==='GET'&&!url.search)return session;
  if(url.pathname.startsWith('/api/demo-')||url.pathname.includes('/test-')||url.pathname==='/api/health')return failure(404,'NOT_FOUND');
  const forwarded=new Headers(request.headers);forwarded.delete('cookie');forwarded.set('authorization','Bearer '+credential);
  return application.handle(new Request(request,{headers:forwarded}));
 }});
}
