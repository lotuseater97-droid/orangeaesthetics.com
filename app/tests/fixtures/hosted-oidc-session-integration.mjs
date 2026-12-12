// Actual PostgreSQL + signed fictional provider protocol rehearsal. No real IdP,
// fixture credentials or external requests. All signing material is generated.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {generateKeyPair,SignJWT} from 'jose';
import {startDisposablePostgres} from '../../db/local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from '../../lib/postgres-transaction-runner.mjs';
import {portalSessionGrantPlan} from '../../db/hosted-review/portal-session-runtime-grants.mjs';
import {createSyntheticOidcSessionAdapter} from '../../server/hosted-oidc-session-adapter.mjs';

const origin='https://preview.example.invalid',issuer='https://identity.example.invalid',org='00000000-0000-4000-8000-000000000001';
const hash=x=>createHash('sha256').update(x).digest();
test('signed OIDC code/PKCE adapter with actual restricted PostgreSQL attempts and durable sessions',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-checkin-candidate'});t.after(()=>db.close());
 const q=db.query,tx=createPostgresTransactionRunner({pool:db.pool});
 await q("INSERT INTO public.oa_organizations(id,name) VALUES($1,'Fictional OIDC clinic')",[org]);
 const owner=randomUUID(),member=randomUUID(),contact=randomUUID();
 await q("INSERT INTO oa_private.workforce_identities(id,issuer,subject,active) VALUES($1,$2,'fictional-owner',true)",[owner,issuer]);
 await q("INSERT INTO public.oa_team_members(organization_id,user_id,role) VALUES($1,$2,'owner')",[org,owner]);
 await q("INSERT INTO public.oa_contacts(id,organization_id,display_name) VALUES($1,$2,'Fictional contact')",[contact,org]);
 await q("INSERT INTO orange_app.members(id,auth_subject,display_name,status) VALUES($1,'fictional-member','Fictional member','active')",[member]);
 await q("INSERT INTO oa_private.member_business_links(organization_id,member_id,contact_id,issuer,active) VALUES($1,$2,$3,$4,true)",[org,member,contact,issuer]);
 for(const path of ['portal-authorization-attempts.sql','portal-sessions.sql']){
  const migration=await readFile(new URL('../../db/hosted-review/'+path,import.meta.url),'utf8');
  await tx(async({query})=>query(migration));
 }
 await tx(async({query})=>{for(const sql of portalSessionGrantPlan({mode:'disposable_rehearsal',database:db.database,roleName:db.runtimeRole,organizationId:org}))await query(sql);});
 const keys=await generateKeyPair('ES256'),foreignKeys=await generateKeyPair('ES256');
 const c={mode:'synthetic_protocol_rehearsal',pool:db.runtimePool,origin,issuer,jwksUrl:issuer+'/keys',authorizationEndpoint:issuer+'/authorize',tokenEndpoint:issuer+'/token',clientId:'fictional-client',clientSecret:randomBytes(32).toString('base64url'),workforceAudience:'fictional-workforce',memberAudience:'fictional-member',encryptionKey:randomBytes(32)};
 const pending=new Map();let exchanges=0;
 const sign=(claims,aud,subject,key=keys.privateKey)=>new SignJWT(claims).setProtectedHeader({alg:'ES256'}).setIssuer(issuer).setAudience(aud).setSubject(subject).setIssuedAt().setExpirationTime('5m').sign(key);
 const fetchToken=async(url,options)=>{
  exchanges++;assert.equal(url,c.tokenEndpoint);assert.equal(options.redirect,'error');assert.equal(options.method,'POST');
  assert.equal(options.headers.authorization,'Basic '+Buffer.from(c.clientId+':'+c.clientSecret).toString('base64'));
  const body=options.body,code=body.get('code'),request=pending.get(code);pending.delete(code);
  assert.ok(request);assert.equal(body.get('grant_type'),'authorization_code');assert.equal(body.get('redirect_uri'),origin+'/auth/callback');
  assert.equal(hash(body.get('code_verifier')).toString('base64url'),request.challenge);
  if(request.fault==='provider')throw Error('Fictional provider unavailable');
  if(request.fault==='redirect')return new Response(null,{status:302,headers:{location:'https://foreign.example.invalid/token'}});
  if(request.fault==='oversize')return new Response('x'.repeat(65537),{headers:{'content-type':'application/json'}});
  const subject=request.fault==='unmapped'?'unmapped-subject':request.kind==='workforce'?'fictional-owner':'fictional-member';
  const audience=request.kind==='workforce'?c.workforceAudience:c.memberAudience,claims=request.kind==='workforce'?{amr:request.fault==='mfa'?['pwd']:['pwd','mfa']}:{sid:randomUUID()};
  const access=await sign(claims,request.fault==='audience'?[audience,'wrong']:audience,subject,request.fault==='signature'?foreignKeys.privateKey:keys.privateKey);
  const id=await sign({nonce:request.fault==='nonce'?randomBytes(32).toString('base64url'):request.nonce,auth_time:Math.floor(Date.now()/1000)-(request.fault==='auth_time'?3600:0),at_hash:hash(access).subarray(0,16).toString('base64url')},c.clientId,request.fault==='subject'?'different-subject':subject);
  request.access=access;return Response.json({token_type:'Bearer',access_token:access,id_token:id});
 };
 const deps={keySet:async()=>keys.publicKey,fetchToken};
 const make=()=>createSyntheticOidcSessionAdapter(c,deps);
 const a=make(),b=make();
 const begin=async(kind,fault=null,oldCookie=null)=>{
  const r=await a.begin(new Request(origin+'/auth/start',{method:'POST',headers:{origin,...(oldCookie?{cookie:oldCookie}:{})}}),kind);assert.equal(r.status,303);
  const location=new URL(r.headers.get('location')),state=location.searchParams.get('state'),code=randomBytes(24).toString('base64url');
  const record={kind,fault,nonce:location.searchParams.get('nonce'),challenge:location.searchParams.get('code_challenge')};pending.set(code,record);
  const binding=r.headers.getSetCookie().find(x=>x.startsWith('__Host-oa-staging-auth=')).split(';')[0];
  const url=origin+'/auth/callback?'+new URLSearchParams({code,state,iss:issuer});
  return {url,binding,record,state};
 };
 const finish=(attempt,override)=>b.callback(new Request(attempt.url,{headers:{cookie:override??attempt.binding}}));
 const readSessionCookie=r=>{assert.equal(r.status,303);assert.equal(r.headers.get('location'),origin+'/portal');const s=r.headers.getSetCookie().find(x=>x.startsWith('__Host-oa-staging='));assert.match(s,/; Secure; HttpOnly; SameSite=Strict$/);return s.split(';')[0];};
 const handle=x=>hash(x.split('=')[1]);
 const resolve=(cookie,adapter=a)=>adapter.resolveSession(new Request(origin+'/portal',{headers:{cookie}}));
 const logout=(cookie,adapter=a)=>adapter.endSession(new Request(origin+'/api/private/logout',{method:'POST',headers:{origin,cookie}}));
 const retained=async cookie=>(await q('SELECT * FROM oa_portal_auth.portal_sessions WHERE organization_id=$1 AND session_hash=$2',[org,handle(cookie)])).rows[0];

 const first=await begin('workforce');
 const attemptRow=(await q('SELECT * FROM oa_portal_auth.authorization_attempts WHERE state_hash=$1',[hash(first.state)])).rows[0];
 assert.ok(attemptRow.pkce_ciphertext.length>32);assert.equal(attemptRow.consumed_at,null);
 assert.equal((await finish(first,'__Host-oa-staging-auth='+randomBytes(32).toString('base64url'))).status,401);assert.equal(exchanges,0);
 const callbackRace=await Promise.all([finish(first),finish(first)]);assert.deepEqual(callbackRace.map(r=>r.status).sort(),[303,401]);assert.equal(exchanges,1);
 const ownerCookie=readSessionCookie(callbackRace.find(r=>r.status===303));assert.equal(await resolve(ownerCookie,b),first.record.access);
 const row=await retained(ownerCookie);assert.equal(row.principal_id,owner);assert.equal(row.role_at_login,'owner');
 assert.ok(!row.token_ciphertext.includes(Buffer.from(first.record.access)));assert.equal((await q('SELECT pkce_ciphertext FROM oa_portal_auth.authorization_attempts WHERE state_hash=$1',[hash(first.state)])).rows[0].pkce_ciphertext,null);
 assert.equal((await finish(first)).status,401);assert.equal(exchanges,1);
 for(const fault of ['mfa','nonce','subject','audience','signature','auth_time','unmapped','provider','redirect','oversize']){
  const attempt=await begin('workforce',fault);assert.equal((await finish(attempt)).status,401,fault);assert.equal((await finish(attempt)).status,401,'consumed on failure: '+fault);
 }
 assert.equal(await resolve(ownerCookie),first.record.access);
 const memberAttempt=await begin('member'),memberCookie=readSessionCookie(await finish(memberAttempt));assert.equal(await resolve(memberCookie,b),memberAttempt.record.access);
 const memberRow=await retained(memberCookie);assert.equal(memberRow.principal_id,member);assert.equal(memberRow.role_at_login,'member');
 const qrHash=randomBytes(32).toString('hex');
 await q("INSERT INTO oa_private.checkin_credentials(organization_id,member_id,token_hash,session_hash,issued_at,expires_at) VALUES($1,$2,$3,$4,statement_timestamp(),statement_timestamp()+interval '60 seconds')",[org,member,qrHash,memberRow.member_session_hash]);
 assert.equal(await logout(memberCookie,b),true);assert.equal(await resolve(memberCookie),null);
 const canonical=(await q('SELECT revoked_at FROM oa_private.checkin_sessions WHERE organization_id=$1 AND member_id=$2 AND session_hash=$3',[org,member,memberRow.member_session_hash])).rows[0];assert.ok(canonical.revoked_at instanceof Date);
 assert.ok((await q('SELECT revoked_at FROM oa_private.checkin_credentials WHERE token_hash=$1',[qrHash])).rows[0].revoked_at instanceof Date);
 const next=await begin('workforce',null,ownerCookie);assert.equal(await resolve(ownerCookie),null);
 const nextCookie=readSessionCookie(await finish(next));assert.equal(await resolve(nextCookie),next.record.access);
 // Ciphertext copied to a different retained handle fails authenticated AAD
 // binding and is authoritatively retired, not delivered to the browser.
 await q('UPDATE oa_portal_auth.portal_sessions SET token_ciphertext=$3 WHERE organization_id=$1 AND session_hash=$2',[org,handle(nextCookie),row.token_ciphertext]);
 assert.equal(await resolve(nextCookie,b),null);assert.equal((await retained(nextCookie)).token_ciphertext,null);
 // Changed canonical role is detected by the same database resolve path.
 const final=await begin('workforce'),finalCookie=readSessionCookie(await finish(final));
 await q("UPDATE public.oa_team_members SET role='manager' WHERE organization_id=$1 AND user_id=$2",[org,owner]);
 assert.equal(await resolve(finalCookie),null);
 assert.equal((await retained(finalCookie)).revocation_reason,'identity_changed');
 const failing=createSyntheticOidcSessionAdapter({...c,pool:{query:async()=>{throw Error('Fictional DB failure');}}},deps);
 assert.equal(await resolve(finalCookie,failing),null);assert.equal(await logout(finalCookie,failing),false);
});
