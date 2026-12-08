import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {spawn,spawnSync} from 'node:child_process';
import {request as rawHttpRequest} from 'node:http';
import {fileURLToPath} from 'node:url';
import {startLocalBackend} from '../server/local-backend.mjs';
import {syntheticIds as i} from '../lib/synthetic-business-store.mjs';
import worker from '../../worker.mjs';
const token=()=>randomBytes(32).toString('base64url');
const makeSession=(user_id,organization_id,mfaVerified=true)=>({token:token(),user_id,organization_id,mfaVerified,active:true,expiresAt:Date.now()+120000});
async function fixture(t){
 const sessions={owner:makeSession(i.owner,i.org),other:makeSession(i.otherOwner,i.otherOrg),manager:makeSession(i.manager,i.org),member:makeSession(i.member,i.org,false),noMfa:makeSession(i.owner,i.org,false)};
 const runtime=await startLocalBackend({sessions:Object.values(sessions)});t.after(()=>runtime.close());
 const request=(path,role,options={})=>fetch(runtime.origin+path,{...options,headers:{...(role?{authorization:'Bearer '+sessions[role].token}:{}),...options.headers}});
 return {runtime,sessions,request};
}
test('local portal fixed assets are cache-free, noindex, unframeable, and contain no fixture token',async t=>{
 const {request,sessions}=await fixture(t);
 for(const [path,type] of [['/portal','text/html'],['/portal.css','text/css'],['/portal.mjs','text/javascript']]){
  const res=await request(path);assert.equal(res.status,200,path);assert.match(res.headers.get('content-type'),new RegExp(type));assert.equal(res.headers.get('cache-control'),'no-store');assert.equal(res.headers.get('x-frame-options'),'DENY');assert.equal(res.headers.get('x-robots-tag'),'noindex, nofollow');
  assert.match(res.headers.get('content-security-policy'),/connect-src 'self'; form-action 'none'/);assert.match(res.headers.get('permissions-policy'),/camera=\(\)/);
  const body=await res.text();assert.ok(body.length>100);
  for(const session of Object.values(sessions))assert.ok(!body.includes(session.token));
  if(path==='/portal'){assert.match(body,/LOCAL DEVELOPMENT SANDBOX/);assert.doesNotMatch(body,/<input[^>]*name=/);}
  if(path==='/portal.mjs')assert.doesNotMatch(body,/\blocalStorage\b|\bsessionStorage\b|\binnerHTML\b|https?:\/\//);
  const head=await request(path,null,{method:'HEAD'});assert.equal(head.status,200);assert.equal(await head.text(),'');
 }
});
test('portal rejects non-loopback Host, cross-origin, non-read methods and arbitrary paths',async t=>{
 const {request,runtime}=await fixture(t);
 assert.equal((await request('/portal',null,{headers:{origin:'https://foreign.invalid'}})).status,403);
 assert.equal((await request('/portal.css',null,{headers:{'sec-fetch-site':'cross-site'}})).status,403);
 // Fetch may rewrite the forbidden Host header. Send the invalid authority via raw HTTP.
 const badHost=await new Promise((resolve,reject)=>{
  const req=rawHttpRequest(runtime.origin+'/portal',{headers:{host:'foreign.invalid'}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));});
  req.on('error',reject);req.end();
 });
 assert.equal(badHost,403);
 const method=await request('/portal',null,{method:'POST',body:'synthetic'});assert.equal(method.status,405);assert.equal(method.headers.get('allow'),'GET, HEAD');
 for(const path of ['/portal?token=example','/app/prototypes/synthetic-portal.html','/app/schema.sql','/.env','/portal%2emjs','/portal.css?x=1'])assert.ok([400,404].includes((await request(path)).status),path);
 assert.ok(runtime.origin.startsWith('http://127.0.0.1:'));
});
test('expense options are tenant-isolated and only MFA owners can access them',async t=>{
 const {request}=await fixture(t);
 const a=await request('/api/owner/expense-options','owner'),b=await request('/api/owner/expense-options','other');
 assert.equal(a.status,200);assert.equal(b.status,200);
 const av=(await a.json()).options,bv=(await b.json()).options;
 assert.deepEqual(av.vendors,[{id:i.vendor,label:'Synthetic vendor A'}]);assert.deepEqual(bv.vendors,[{id:i.otherVendor,label:'Synthetic vendor B'}]);
 assert.ok(av.categories.includes('supplies'));assert.ok(!av.categories.includes('clinical notes'));
 assert.equal((await request('/api/owner/expense-options')).status,401);
 for(const role of ['manager','member','noMfa'])assert.equal((await request('/api/owner/expense-options',role)).status,403);
 assert.equal((await request('/api/owner/expense-options?organization_id='+i.otherOrg,'owner')).status,400);
});
test('Cloudflare Worker cannot serve synthetic portal source or owner API',async()=>{
 let hits=0;const env={ASSETS:{fetch:async()=>{hits++;return new Response('unexpected asset');}}};
 for(const path of ['/app/prototypes/synthetic-portal.html','/app/prototypes/synthetic-portal.css','/app/prototypes/synthetic-portal.mjs','/app/server/synthetic-portal-assets.mjs','/app%2fprototypes%2fsynthetic-portal.html','/api/owner/expense-options']){
  for(const method of ['GET','HEAD'])assert.equal((await worker.fetch(new Request('https://orangeaesthetics.com'+path,{method}),env)).status,404,path);
 }
 assert.equal(hits,0);
});
const entry=fileURLToPath(new URL('../server/local-backend.mjs',import.meta.url));
const env=()=>{const e={...process.env};for(const k of ['DATABASE_URL','STRIPE_SECRET_KEY','STRIPE_TEST_SECRET_KEY','STRIPE_WEBHOOK_SECRET','NEON_DEV_DATABASE_URL','OIDC_ISSUER','OIDC_AUDIENCE','OIDC_JWKS_URL','STRIPE_PUBLISHABLE_KEY','SESSION_SECRET','STRIPE_LIVEMODE','HOST','OA_SYNTHETIC_BACKEND','OA_SYNTHETIC_OWNER_TOKEN','OA_SYNTHETIC_PORT'])delete e[k];return {...e,OA_SYNTHETIC_BACKEND:'1',OA_SYNTHETIC_OWNER_TOKEN:token(),OA_SYNTHETIC_PORT:'0'};};
test('explicit local CLI rejects hosted settings, actual provider configuration and weak token',()=>{
 for(const overrides of [{OA_SYNTHETIC_BACKEND:''},{HOST:'0.0.0.0'},{DATABASE_URL:'postgresql://invalid.invalid/no-connection'},{OIDC_ISSUER:'https://invalid.invalid/'},{STRIPE_LIVEMODE:'true'},{OA_SYNTHETIC_OWNER_TOKEN:'short'},{OA_SYNTHETIC_PORT:'bad'}]){
  const run=spawnSync(process.execPath,[entry],{env:{...env(),...overrides},encoding:'utf8',timeout:5000});
  assert.ifError(run.error);assert.equal(run.status,1);assert.match(run.stderr,/Synthetic runtime startup refused/);assert.doesNotMatch(run.stdout,/synthetic portal:/);
 }
});
test('credential-free CLI starts the real loopback portal and closes on termination',async t=>{
 const config=env(),child=spawn(process.execPath,[entry],{env:config,stdio:['ignore','pipe','pipe']});
 t.after(()=>{if(child.exitCode===null)child.kill();});
 let out='',err='';
 child.stderr.setEncoding('utf8');child.stderr.on('data',x=>err+=x);
 const origin=await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('Local CLI startup timeout')),5000);timer.unref();
  const done=(error,value)=>{clearTimeout(timer);error?reject(error):resolve(value);};
  child.once('error',e=>done(e));child.once('exit',code=>done(Error('CLI exited before startup: '+code)));
  child.stdout.setEncoding('utf8');child.stdout.on('data',s=>{out+=s;const m=out.match(/synthetic portal: (http:\/\/127\.0\.0\.1:\d+)\/portal/);if(m)done(null,m[1]);});
 });
 assert.ok(!out.includes(config.OA_SYNTHETIC_OWNER_TOKEN)&&!err.includes(config.OA_SYNTHETIC_OWNER_TOKEN));
 assert.equal((await fetch(origin+'/portal')).status,200);
 const session=await fetch(origin+'/api/private/session',{headers:{authorization:'Bearer '+config.OA_SYNTHETIC_OWNER_TOKEN}});assert.equal((await session.json()).role,'owner');
 const closed=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('CLI shutdown timeout')),5000);timer.unref();child.once('exit',code=>{clearTimeout(timer);resolve(code);});});
 child.kill('SIGTERM');assert.equal(await closed,0);
});
