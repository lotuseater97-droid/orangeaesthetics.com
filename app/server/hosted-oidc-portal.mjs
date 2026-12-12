// Request-only private review composition. No listener, real IdP configuration,
// deployment or fixture bootstrap. A future approved server must supply the
// trusted connection identity, not an untrusted forwarding header.
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {createHostedPortalApplication} from './hosted-portal-application.mjs';

const common=Object.freeze({'cache-control':'no-store','pragma':'no-cache','referrer-policy':'no-referrer','x-content-type-options':'nosniff','x-frame-options':'DENY','x-robots-tag':'noindex, nofollow','cross-origin-resource-policy':'same-origin'});
const strictCsp="default-src 'none'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'";
const json=(status,error,extra={})=>new Response(JSON.stringify({error}),{status,headers:{...common,'content-security-policy':strictCsp,'content-type':'application/json; charset=utf-8',...extra}});
const redirect=(origin,path,cookies=[])=>{
 const headers=new Headers({...common,'content-security-policy':strictCsp,location:origin+path});
 for(const cookie of cookies)headers.append('set-cookie',cookie);
 return new Response(null,{status:303,headers});
};
const httpsOrigin=value=>{
 if(typeof value!=='string'||value.length>512)throw TypeError('Exact reviewed HTTPS origin required');
 const u=new URL(value);
 if(u.protocol!=='https:'||u.origin!==value||u.username||u.password||!u.hostname.includes('.')||['orangeaesthetics.com','www.orangeaesthetics.com','portal.orangeaesthetics.com'].includes(u.hostname))throw TypeError('Exact reviewed HTTPS origin required');
 return u.origin;
};
const styles='*{box-sizing:border-box}body{margin:0;background:#f5f4ef;color:#203c32;font:16px system-ui;min-height:100vh;display:grid;place-items:center;padding:clamp(16px,5vw,48px)}main{width:min(100%,460px);background:white;border:1px solid #d8ded7;border-radius:16px;padding:clamp(20px,5vw,36px)}.brand{font-weight:700;letter-spacing:.12em;color:#896539;text-align:center}.sub{text-align:center;color:#52665c}h1{font:normal 2rem Georgia,serif;margin-top:28px}p{line-height:1.5}button,a.continue{display:block;width:100%;margin-top:12px;border:1px solid #254b3b;border-radius:7px;background:#254b3b;color:white;padding:13px;font:inherit;text-align:center;font-weight:600;text-decoration:none;cursor:pointer}button.secondary{background:white;color:#254b3b}button:focus-visible,a:focus-visible{outline:3px solid #896539;outline-offset:3px}.notice{font-size:.88rem;background:#fff3de;padding:12px;border-radius:8px;margin-top:24px}.error{color:#8c2920}';
function page({complete=false,retry=false,head=false,identityOrigin}){
 const body='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Orange Aesthetics | Patient &amp; Staff Portal</title><style>'+styles+'</style></head><body><main><p class="brand">ORANGE AESTHETICS</p><p class="sub">Patient &amp; Staff Portal</p>'+
 (complete?'<h1>Continue to your portal</h1><p>Use the link below to enter your protected workspace.</p><a class="continue" href="/portal">Continue to portal</a>':'<h1>Welcome back</h1><p>Continue through the secure identity provider. Your verified account determines your permissions.</p>'+(retry?'<p class="error" role="alert">Unable to complete sign-in. Please try again.</p>':'')+'<form method="post" action="/auth/start"><button type="submit" name="kind" value="member">Patient sign in</button><button type="submit" class="secondary" name="kind" value="workforce">Staff sign in</button></form>')+
 '<p class="notice">Private review only. Use approved fictional test accounts. No real patient data, live payments or clinical activation. Account registration and recovery are not available through this preview entrance.</p></main></body></html>';
 return new Response(head?null:body,{status:200,headers:{...common,'referrer-policy':complete?'no-referrer':'same-origin','content-type':'text/html; charset=utf-8','content-security-policy':strictCsp+"; style-src 'unsafe-inline'; form-action 'self' "+identityOrigin}});
}
// Limit the whole process and each trusted transport peer. The bounded map
// resets each minute; untrusted X-Forwarded-For/Forwarded never select a bucket.
// Distributed ingress limits and trusted proxy configuration remain release gates.
function authLimiter(){
 let since=performance.now(),totals={start:0,callback:0};const peers=new Map();
 const global={start:12,callback:48},perPeer={start:4,callback:12};
 return (kind,peerKey)=>{
  if(typeof peerKey!=='string'||peerKey.length<1||peerKey.length>128||/[\x00-\x1f\x7f]/.test(peerKey))return false;
  const now=performance.now();if(now-since>=60000){since=now;totals={start:0,callback:0};peers.clear();}
  const hash=createHash('sha256').update(peerKey).digest('hex');
  const peer=peers.get(hash)??{start:0,callback:0};
  if(totals[kind]>=global[kind]||peer[kind]>=perPeer[kind]||!peers.has(hash)&&peers.size>=256)return false;
  totals[kind]++;peer[kind]++;peers.set(hash,peer);return true;
 };
}
async function readStartForm(request){
 if(!/^application\/x-www-form-urlencoded(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')??'')||!request.body)return null;
 const length=request.headers.get('content-length');
 if(length!==null&&(!/^\d{1,3}$/.test(length)||Number(length)>256))return null;
 const reader=request.body.getReader();const parts=[];let size=0;
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>256)return null;parts.push(Buffer.from(value));}
  const form=new URLSearchParams(Buffer.concat(parts).toString('utf8'));
  if([...form.keys()].length!==1||form.getAll('kind').length!==1)return null;
  const kind=form.get('kind');return ['member','workforce'].includes(kind)?kind:null;
 }finally{try{await reader.cancel();}catch{}reader.releaseLock();}
}
export async function createHostedOidcPortal({mode,adapter,application}={}){
 if(mode!=='review_candidate'||typeof application?.handle!=='function'||application.guestRetailReviewEnabled===true||!['begin','callback','resolveSession','endSession','clearSessionCookie','clearAuthorizationCookie'].every(k=>typeof adapter?.[k]==='function'))throw TypeError('Explicit private OIDC portal composition required');
 const origin=httpsOrigin(adapter.origin),identityOrigin=httpsOrigin(adapter.authorizationOrigin);
 if(origin===identityOrigin)throw TypeError('Separate reviewed identity origin required');
 const protectedPortal=await createHostedPortalApplication({mode:'review_candidate',application,allowedOrigin:origin,resolveSession:request=>adapter.resolveSession(request),endSession:request=>adapter.endSession(request)});
 const limited=authLimiter();
 const retry=()=>redirect(origin,'/login?status=retry',[adapter.clearAuthorizationCookie()]);
 return Object.freeze({async handle(request,{peerKey}={}){
  if(!(request instanceof Request)||request.signal.aborted)return json(400,'VALIDATION');
  const url=new URL(request.url),method=request.method,site=request.headers.get('sec-fetch-site'),claimedOrigin=request.headers.get('origin');
  if(url.origin!==origin||request.headers.has('authorization')||claimedOrigin!==null&&claimedOrigin!==origin)return json(403,'FORBIDDEN');
  const path=url.pathname;
  try{
   if(path==='/auth/callback'){
    // Callback alone permits a cross-site top-level provider navigation.
    if(method!=='GET'||url.href.length>8192||!limited('callback',peerKey))return retry();
    const response=await adapter.callback(request);
    if(response.status!==303||response.headers.get('location')!==origin+'/portal')return retry();
    const headers=new Headers(response.headers);headers.set('location',origin+'/auth/complete');
    return new Response(null,{status:303,headers});
   }
   if(path==='/auth/start'){
    if(method!=='POST'||url.search||claimedOrigin!==origin||site!==null&&!['same-origin','none'].includes(site))return json(403,'FORBIDDEN');
    if(!limited('start',peerKey))return json(429,'RATE_LIMIT',{'retry-after':'60'});
    const kind=await readStartForm(request);if(!kind)return json(400,'VALIDATION');
    const response=await adapter.begin(request,kind);
    if(response.status!==303)return json(503,'UNAVAILABLE');
    const destination=new URL(response.headers.get('location'));
    if(destination.origin!==identityOrigin||destination.username||destination.password||destination.hash)return json(503,'UNAVAILABLE');
    return response;
   }
   if(path==='/'||path==='/login'||path==='/auth/complete'){
    if(!['GET','HEAD'].includes(method)||url.search&&(path!=='/login'||url.search!=='?status=retry'))return json(400,'VALIDATION');
    if(path==='/')return redirect(origin,'/login');
    return page({complete:path==='/auth/complete',retry:url.search==='?status=retry',head:method==='HEAD',identityOrigin});
   }
   if(path==='/guest-retail'||path==='/guest-retail.mjs'||path==='/api/guest-retail/checkout'||path==='/api/appointment-request'||path==='/api/health'||path.startsWith('/api/demo-')||path.includes('/test-'))return json(404,'NOT_FOUND');
   const response=await protectedPortal.handle(request);
   if(path==='/api/private/logout'&&response.status===200){
    if((await response.clone().json()).signed_out!==true)return json(409,'CONFLICT');
    const headers=new Headers(response.headers);headers.append('set-cookie',adapter.clearSessionCookie());
    return new Response(response.body,{status:200,headers});
   }
   if(path==='/portal'&&method==='GET'&&!url.search){
    if(response.status===401)return redirect(origin,'/login');
    if(response.status===200){
     const html=await response.text(),marker='data-mode="hosted-review"';
     if(html.split(marker).length!==2)return json(503,'UNAVAILABLE');
     const headers=new Headers(response.headers);headers.delete('content-length');
     return new Response(html.replace(marker,marker+' data-oidc-entrance="true"'),{status:200,headers});
    }
   }
   return response;
  }catch{return json(503,'UNAVAILABLE');}
 }});
}
