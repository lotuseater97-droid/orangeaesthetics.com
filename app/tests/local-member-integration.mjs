// Explicit disposable SQL integration; no hosted account.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
import {startDisposablePostgres} from '../db/local-postgres-fixture.mjs';
import {createLocalMemberAuth} from '../db/local-member-auth.mjs';
import {startLocalBackend} from '../server/local-backend.mjs';
import {syntheticIds as i} from '../lib/synthetic-business-store.mjs';
import worker from '../../worker.mjs';
const fakePassword=()=>randomBytes(20).toString('base64url');
const name=()=> 'demo-'+randomBytes(8).toString('hex');
test('registered demo member accounts persist, enforce isolation and never activate billing',async t=>{
 assert.throws(()=>createLocalMemberAuth({db:{mode:'disposable-postgres'}}),/Verified disposable fixture/);
 const db=await startDisposablePostgres();let runtime;
 t.after(async()=>{try{if(runtime)await runtime.close();}finally{await db.close();}});
 let now=Date.now();
 const workforce=randomBytes(32).toString('base64url');
 const sessions=[{token:workforce,user_id:i.owner,organization_id:i.org,active:true,mfaVerified:true,expiresAt:now+86400000}];
 const restart=async()=>{if(runtime){await runtime.close();runtime=null;}runtime=await startLocalBackend({sessions,memberAuth:createLocalMemberAuth({db,now:()=>now}),now:()=>now});};
 await restart();
 const request=async(path,{body,token,origin,method=body===undefined?'GET':'POST'}={})=>{
  const res=await fetch(runtime.origin+path,{method,headers:{...(token?{authorization:'Bearer '+token}:{}),...(body===undefined?{}:{origin:origin??runtime.origin,'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
  return {status:res.status,headers:res.headers,json:await res.json()};
 };
 const a={username:name(),password:fakePassword(),plan_interest:'performance'},b={username:name(),password:fakePassword(),plan_interest:'elite'};
 const signup=body=>request('/api/demo-member/signup',{body});
 const login=({username,password})=>request('/api/demo-member/login',{body:{username,password}});
 const account=token=>request('/api/member/me',{token});
 let tokenA,tokenB,idA;
 await t.test('explicit same-origin demo signup only, no real identity or privileged fields',async()=>{
  assert.equal((await request('/api/health')).json.memberRegistration,true);
  for(const body of [{...a,username:'real@example.com'},{...a,password:'short'},{...a,role:'owner'},{...a,plan_interest:'active_paid'},{...a,email:'fake@example.invalid'}])assert.equal((await signup(body)).status,400);
  assert.equal((await request('/api/demo-member/signup',{body:a,origin:'https://foreign.invalid'})).status,403);
  assert.equal((await request('/api/demo-member/signup')).status,405);
  const race=await Promise.all([signup(a),signup(a)]);
  assert.deepEqual(race.map(x=>x.status).sort(),[201,409]);
  const created=race.find(x=>x.status===201);
  assert.deepEqual(created.json.account,{status:'created',membership:'pending_enrollment',billing:'disabled'});
  assert.equal((await signup(b)).status,201);
  const rows=(await db.query('SELECT username,password_salt,password_hash,plan_interest FROM oa_private.fixture_member_accounts')).rows;
  assert.equal(rows.length,2);
  for(const row of rows){assert.equal(row.password_salt.length,16);assert.equal(row.password_hash.length,32);assert.ok(!row.password_hash.equals(Buffer.from(a.password)));}
  assert.ok(!rows[0].password_salt.equals(rows[1].password_salt));
  for(const role of ['anon','authenticated'])await assert.rejects(()=>db.asBrowserRole(role,q=>q('SELECT password_hash FROM oa_private.fixture_member_accounts')),{code:'42501'});
 });
 await t.test('login, token rotation, scope, no billing or benefit entitlement',async()=>{
  const invalid=await login({username:a.username,password:fakePassword()}),unknown=await login({username:name(),password:fakePassword()});
  assert.equal(invalid.status,401);assert.deepEqual(invalid.json,unknown.json);
  const signedA=await login(a),signedB=await login(b);assert.equal(signedA.status,200);assert.equal(signedB.status,200);
  tokenA=signedA.json.token;tokenB=signedB.json.token;
  assert.equal(signedA.headers.get('cache-control'),'no-store');
  assert.match(tokenA,/^[A-Za-z0-9_-]{43}$/);
  const meA=await account(tokenA),meB=await account(tokenB);assert.equal(meA.status,200);assert.equal(meB.status,200);
  idA=meA.json.account.id;
  assert.notEqual(idA,meB.json.account.id);
  assert.equal(meA.json.account.plan_interest,'performance');assert.equal(meB.json.account.plan_interest,'elite');
  assert.equal(meA.json.account.membership,'pending_enrollment');assert.equal(meA.json.account.billing,'disabled');
  assert.equal(meA.json.account.benefits,'unavailable_pending_policy');
  assert.deepEqual(Object.keys(meA.json.account).sort(),['benefits','billing','id','membership','plan_interest','status','username']);
  assert.equal((await request('/api/private/session',{token:tokenA})).json.role,'member');
  assert.equal((await request('/api/member/me?member_id='+meB.json.account.id,{token:tokenA})).status,400);
  assert.equal((await request('/api/owner/overview',{token:tokenA})).status,403);
  assert.equal((await request('/api/business/expenses',{token:tokenA,body:{}})).status,403);
  for(const path of ['/api/checkout','/api/member/benefits','/api/stripe/webhook'])assert.equal((await request(path,{token:tokenA})).status,404);
  const records=(await db.query('SELECT token_hash FROM oa_private.fixture_member_sessions WHERE member_id=$1',[idA])).rows;
  assert.ok(records[0].token_hash.equals(createHash('sha256').update(tokenA).digest()));
  const rotated=await login(a);assert.equal(rotated.status,200);assert.notEqual(rotated.json.token,tokenA);
  assert.equal((await account(tokenA)).status,401);tokenA=rotated.json.token;
 });
 await t.test('persist across local HTTP restart, revoke on logout, expire, preserve workforce isolation',async()=>{
  await restart();
  assert.equal((await account(tokenA)).json.account.id,idA);
  const revoked=await request('/api/demo-member/logout',{token:tokenA,body:{}});assert.equal(revoked.status,200);
  assert.equal((await account(tokenA)).status,401);
  assert.equal((await account(tokenB)).status,200);
  assert.equal((await request('/api/demo-member/logout',{token:workforce,body:{}})).status,401);
  assert.equal((await request('/api/private/session',{token:workforce})).json.role,'owner');
  now+=30*60*1000+1;
  assert.equal((await account(tokenB)).status,401);
  const relog=await login(a);assert.equal(relog.status,200);assert.equal((await account(relog.json.token)).json.account.id,idA);
  const count=(await db.query('SELECT count(*)::int AS n FROM oa_private.fixture_member_accounts')).rows[0].n;assert.equal(count,2);
 });
 console.log('Demo member SQL verified: signup, local password hashing, plan interest only, tenant/role boundary, token rotation, expiry, restart persistence, logout revocation and no billing.');
});
test('ordinary synthetic runtime and public Worker do not expose registration',async t=>{
 const runtime=await startLocalBackend({sessions:[{token:randomBytes(32).toString('base64url'),user_id:i.owner,organization_id:i.org,active:true,mfaVerified:true,expiresAt:Date.now()+60000}]});
 t.after(()=>runtime.close());
 const r=await fetch(runtime.origin+'/api/health');assert.equal((await r.json()).memberRegistration,false);
 for(const path of ['/api/demo-member/signup','/api/demo-member/login','/api/demo-member/logout']){
  assert.equal((await fetch(runtime.origin+path,{method:'POST',headers:{origin:runtime.origin,'content-type':'application/json'},body:'{}'})).status,404);
  for(const [method,expected] of [['GET',404],['HEAD',404],['POST',405]]){
   let assetHits=0;const res=await worker.fetch(new Request('https://orangeaesthetics.com'+path,{method}),{ASSETS:{fetch:async()=>{assetHits++;throw Error('Must not access assets');}}});
   assert.equal(res.status,expected,path+' '+method);assert.equal(assetHits,0);
  }
 }
});
