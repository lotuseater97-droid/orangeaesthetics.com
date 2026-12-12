import assert from 'node:assert/strict';
import test from 'node:test';
import {createHostedOidcPortal} from '../server/hosted-oidc-portal.mjs';
const origin='https://preview.example.invalid',identity='https://identity.example.invalid';
const session='__Host-oa-staging=fictional',clearSession='__Host-oa-staging=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0',clearAttempt='__Host-oa-staging-auth=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0';
async function fixture(){
 const state={begins:[],callbacks:0,ends:0,valid:true,allowEnd:true,foreign:false,forwarded:[]};
 const adapter={origin,authorizationOrigin:identity,
  begin:async(_request,kind)=>{state.begins.push(kind);return new Response(null,{status:303,headers:{location:(state.foreign?'https://foreign.example.invalid':identity)+'/authorize','set-cookie':'fictional-binding=value'}});},
  callback:async request=>{state.callbacks++;return new URL(request.url).searchParams.has('bad')?new Response('private provider error',{status:401}):new Response(null,{status:303,headers:{location:origin+'/portal','set-cookie':session}});},
  resolveSession:async request=>state.valid&&request.headers.get('cookie')===session?'abc.def.ghi':null,
  endSession:async()=>{state.ends++;if(state.allowEnd)state.valid=false;return state.allowEnd;},
  clearSessionCookie:()=>clearSession,clearAuthorizationCookie:()=>clearAttempt};
 const application={guestRetailReviewEnabled:false,async handle(request){
  state.forwarded.push({path:new URL(request.url).pathname,authorization:request.headers.get('authorization'),cookie:request.headers.get('cookie')});
  return Response.json({mode:'hosted_candidate',role:'owner'});
 }};
 const portal=await createHostedOidcPortal({mode:'review_candidate',adapter,application});
 return {state,adapter,application,portal};
}
const get=(portal,path,headers={},peerKey='peer-a')=>portal.handle(new Request(origin+path,{headers}),{peerKey});
const start=(portal,body,peerKey='peer-a',headers={})=>portal.handle(new Request(origin+'/auth/start',{method:'POST',headers:{origin,...headers},body}),{peerKey});
test('one branded OIDC entrance has no public credentials or role selection',async()=>{
 const {portal,adapter,application,state}=await fixture();
 assert.equal((await get(portal,'/')).headers.get('location'),origin+'/login');
 const r=await get(portal,'/login');assert.equal(r.status,200);
 const html=await r.text();assert.match(html,/ORANGE AESTHETICS/);assert.match(html,/name="kind" value="member"/);assert.match(html,/name="kind" value="workforce"/);
 assert.doesNotMatch(html,/name="role"|name="password"|<script|<iframe/);
 assert.match(r.headers.get('content-security-policy'),/form-action 'self' https:\/\/identity\.example\.invalid/);
 assert.equal(r.headers.get('cache-control'),'no-store');
 assert.equal(r.headers.get('referrer-policy'),'same-origin');
 assert.equal((await get(portal,'/login?next=https://foreign.example.invalid')).status,400);
 assert.equal((await get(portal,'/portal')).headers.get('location'),origin+'/login');
 assert.equal((await get(portal,'/portal.mjs')).status,401);
 assert.equal((await get(portal,'/api/private/session')).status,401);
 for(const path of ['/guest-retail','/api/guest-retail/checkout','/api/appointment-request','/api/demo-login','/api/health'])assert.equal((await get(portal,path)).status,404);
 assert.equal(state.forwarded.length,0);
 await assert.rejects(()=>createHostedOidcPortal({mode:'production',adapter,application}));
 await assert.rejects(()=>createHostedOidcPortal({mode:'review_candidate',adapter:{...adapter,origin:'https://portal.orangeaesthetics.com'},application}));
 await assert.rejects(()=>createHostedOidcPortal({mode:'review_candidate',adapter,application:{...application,guestRetailReviewEnabled:true}}));
});
test('start form accepts exactly one audience and rejects origin, role and bounded-body violations',async()=>{
 const {portal,state}=await fixture();
 const form=kind=>new URLSearchParams({kind});
 assert.equal((await start(portal,form('workforce'),'good')).status,303);
 assert.equal((await start(portal,form('member'),'good')).status,303);
 for(const value of [new URLSearchParams({kind:'member',role:'owner'}),new URLSearchParams([['kind','member'],['kind','workforce']]),form('owner'),form('x'.repeat(300))])assert.equal((await start(portal,value,'invalid')).status,400);
 assert.equal((await start(portal,form('member'),'foreign',{origin:'https://foreign.example.invalid'})).status,403);
 assert.equal((await start(portal,form('member'),'foreign',{'sec-fetch-site':'cross-site'})).status,403);
 assert.equal((await start(portal,form('member'),'foreign',{authorization:'Bearer abc.def.ghi'})).status,403);
 state.foreign=true;assert.equal((await start(portal,form('member'),'another')).status,503);
 assert.deepEqual(state.begins,['workforce','member','member']);
});
test('authorization limits bind trusted peer, not forwarding headers, and have a process-wide ceiling',async()=>{
 const {portal,state}=await fixture();
 for(let i=0;i<4;i++)assert.equal((await start(portal,new URLSearchParams({kind:'member'}),'same-peer',{'x-forwarded-for':'fictional-'+i})).status,303);
 const denied=await start(portal,new URLSearchParams({kind:'member'}),'same-peer',{'x-forwarded-for':'new-address'});
 assert.equal(denied.status,429);assert.equal(denied.headers.get('retry-after'),'60');
 for(let i=0;i<8;i++)assert.equal((await start(portal,new URLSearchParams({kind:'member'}),'peer-'+i)).status,303);
 assert.equal((await start(portal,new URLSearchParams({kind:'member'}),'new-peer')).status,429);
 assert.equal(state.begins.length,12);
 for(let i=0;i<12;i++)assert.equal((await get(portal,'/auth/callback?bad=1',{},'callback-peer')).headers.get('location'),origin+'/login?status=retry');
 assert.equal((await get(portal,'/auth/callback?bad=2',{'x-forwarded-for':'new-address'},'callback-peer')).headers.get('location'),origin+'/login?status=retry');
 assert.equal(state.callbacks,12);
});
test('callback cleans both success and error URLs and preserves opaque cookies',async()=>{
 const {portal,state}=await fixture();
 const good=await get(portal,'/auth/callback?code=fictional&state=fictional',{'sec-fetch-site':'cross-site'});
 assert.equal(good.status,303);assert.equal(good.headers.get('location'),origin+'/auth/complete');assert.deepEqual(good.headers.getSetCookie(),[session]);
 const complete=await get(portal,'/auth/complete',{'sec-fetch-site':'cross-site'});
 assert.equal(complete.status,200);assert.equal(complete.headers.get('referrer-policy'),'no-referrer');assert.match(await complete.text(),/href="\/portal">Continue to portal/);
 const bad=await get(portal,'/auth/callback?bad=private-provider-value');
 assert.equal(bad.status,303);assert.equal(bad.headers.get('location'),origin+'/login?status=retry');assert.deepEqual(bad.headers.getSetCookie(),[clearAttempt]);assert.equal(await bad.text(),'');
 assert.match(await (await get(portal,'/login?status=retry')).text(),/Unable to complete sign-in/);
 assert.equal(state.callbacks,2);
});
test('protected transport retains origin checks and clears cookies only after confirmed logout',async()=>{
 const {portal,state}=await fixture();
 const p=await get(portal,'/portal',{cookie:session});assert.equal(p.status,200);assert.match(await p.text(),/data-oidc-entrance="true"/);
 const a=await get(portal,'/api/private/session',{cookie:session});assert.equal(a.status,200);
 assert.deepEqual(state.forwarded.at(-1),{path:'/api/private/session',authorization:'Bearer abc.def.ghi',cookie:null});
 assert.equal((await get(portal,'/api/private/session',{cookie:session,authorization:'Bearer forged'})).status,403);
 assert.equal((await get(portal,'/portal',{cookie:session,'sec-fetch-site':'cross-site'})).status,403);
 const logout=()=>portal.handle(new Request(origin+'/api/private/logout',{method:'POST',headers:{cookie:session,origin}}));
 state.allowEnd=false;const failed=await logout();assert.equal(failed.status,409);assert.deepEqual(failed.headers.getSetCookie(),[]);
 state.allowEnd=true;const ended=await logout();assert.equal(ended.status,200);assert.deepEqual(ended.headers.getSetCookie(),[clearSession]);assert.deepEqual(await ended.json(),{signed_out:true});
 assert.equal((await get(portal,'/api/private/session',{cookie:session})).status,401);
 assert.equal((await get(portal,'/portal',{cookie:session})).headers.get('location'),origin+'/login');
 assert.equal(state.ends,2);
});
