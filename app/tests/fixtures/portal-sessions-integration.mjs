// Mandatory actual PostgreSQL rehearsal. No real provider credentials, no
// token exchange, no network listener. Opaque random envelopes are test bytes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {startDisposablePostgres} from '../../db/local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from '../../lib/postgres-transaction-runner.mjs';
import {portalSessionGrantPlan} from '../../db/hosted-review/portal-session-runtime-grants.mjs';
import {hashHostedSession} from '../../lib/hosted-subject-verifier.mjs';
const org='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002',issuer='https://fictional-identity.example.invalid';
const createSql='SELECT oa_portal_auth.create_portal_session($1::bytea,$2::bytea,$3::text,$4::text,$5::text,$6::timestamptz,$7::bytea,$8::bytea,$9::integer) AS created';
const resolveSql='SELECT * FROM oa_portal_auth.resolve_portal_session($1::bytea,$2::bytea)';
const endSql='SELECT oa_portal_auth.end_portal_session($1::bytea,$2::bytea) AS ended';
const input=(kind,subject,{idle=1800,ttl=3600000,sid=randomUUID()}={})=>[
 randomBytes(32),randomBytes(32),kind,issuer,subject,new Date(Date.now()+ttl),
 kind==='member'?hashHostedSession({issuer,audience:'member',subject,sid}):null,randomBytes(128),idle
];
const pair=a=>a.slice(0,2);
const denied={code:'42501'};

test('hosted portal session migration: canonical roles, durable rotation, expiry and atomic member QR revocation',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-checkin-candidate'});t.after(()=>db.close());
 const q=db.query,tx=createPostgresTransactionRunner({pool:db.pool});
 const [attemptSql,sessionSql]=await Promise.all(['portal-authorization-attempts.sql','portal-sessions.sql'].map(path=>readFile(new URL('../../db/hosted-review/'+path,import.meta.url),'utf8')));
 await q("INSERT INTO public.oa_organizations(id,name) VALUES($1,'Fictional portal clinic'),($2,'Other fictional clinic')",[org,other]);
 const staff=Object.fromEntries(['owner','manager','clinician','ma','receptionist','foreign'].map(k=>[k,randomUUID()]));
 for(const [subject,id] of Object.entries(staff)){
  await q("INSERT INTO oa_private.workforce_identities(id,issuer,subject,active) VALUES($1,$2,$3,true)",[id,issuer,subject]);
  await q("INSERT INTO public.oa_team_members(organization_id,user_id,role) VALUES($1,$2,$3)",[subject==='foreign'?other:org,id,subject==='foreign'?'owner':subject]);
 }
 const members={};
 for(const subject of ['member-a','member-b','foreign-member']){
  const id=randomUUID(),contact=randomUUID(),clinic=subject==='foreign-member'?other:org;members[subject]=id;
  await q("INSERT INTO public.oa_contacts(id,organization_id,display_name) VALUES($1,$2,'Fictional member contact')",[contact,clinic]);
  await q("INSERT INTO orange_app.members(id,auth_subject,display_name,status) VALUES($1,$2,'Fictional member','active')",[id,subject]);
  await q("INSERT INTO oa_private.member_business_links(organization_id,member_id,contact_id,issuer,active) VALUES($1,$2,$3,$4,true)",[clinic,id,contact,issuer]);
 }
 await tx(async({query})=>query(attemptSql));
 await assert.rejects(()=>tx(async({query})=>{await query(sessionSql);throw Error('Intentional session migration rollback');}),/Intentional session migration rollback/);
 assert.equal((await q("SELECT to_regclass('oa_portal_auth.portal_sessions') AS name")).rows[0].name,null);
 await tx(async({query})=>query(sessionSql));
 const config={mode:'disposable_rehearsal',database:db.database,roleName:db.runtimeRole,organizationId:org};
 await tx(async({query})=>{for(const sql of portalSessionGrantPlan(config))await query(sql);});
 const p=db.runtimePool,create=async a=>(await p.query(createSql,a)).rows[0].created;
 const resolve=async a=>(await p.query(resolveSql,pair(a))).rows;
 const end=async a=>(await p.query(endSql,pair(a))).rows[0].ended;
 const retained=async a=>(await q('SELECT * FROM oa_portal_auth.portal_sessions WHERE organization_id=$1 AND session_hash=$2',[org,a[0]])).rows[0];
 const canonical=async a=>(await q('SELECT * FROM oa_private.checkin_sessions WHERE organization_id=$1 AND member_id=$2 AND session_hash=$3',[org,members[a[4]],a[6]])).rows[0];
 const markQr=async(a,{used=false}={})=>{
  const hash=randomBytes(32).toString('hex');
  await q("INSERT INTO oa_private.checkin_credentials(organization_id,member_id,token_hash,session_hash,issued_at,expires_at,consumed_at) SELECT organization_id,member_id,$4,session_hash,statement_timestamp(),LEAST(expires_at,statement_timestamp()+interval '60 seconds'),CASE WHEN $5::boolean THEN statement_timestamp() ELSE NULL END FROM oa_private.checkin_sessions WHERE organization_id=$1 AND member_id=$2 AND session_hash=$3",[org,members[a[4]],a[6],hash,used]);
  return hash;
 };
 const qr=async hash=>(await q('SELECT * FROM oa_private.checkin_credentials WHERE token_hash=$1',[hash])).rows[0];

 // Real canonical directory, no caller role argument or patient-to-staff fallback.
 for(const role of ['owner','manager','clinician','ma','receptionist']){
  const a=input('workforce',role);
  assert.equal(await create(a),true);
  const found=(await resolve(a))[0];assert.equal(found.mapped_role,role);assert.equal(found.principal_id,staff[role]);assert.deepEqual(found.token_ciphertext,a[7]);assert.equal(found.member_session_hash,null);
  assert.equal(await end(a),true);assert.equal(await end(a),true);assert.deepEqual(await resolve(a),[]);
  const row=await retained(a);assert.equal(row.revocation_reason,'logout');assert.equal(row.token_ciphertext,null);
 }
 for(const a of [input('workforce','foreign'),input('member','foreign-member'),input('member','owner'),input('workforce','member-a'),input('workforce','not-mapped')])assert.equal(await create(a),false);
 const wrongIssuer=input('workforce','owner');wrongIssuer[3]='https://other.example.invalid';assert.equal(await create(wrongIssuer),false);
 const expiredCredential=input('workforce','owner',{ttl:-60000});assert.equal(await create(expiredCredential),false);
 const malformed=input('workforce','owner');
 for(const bad of [[Buffer.alloc(31),...malformed.slice(1)],[...malformed.slice(0,6),randomBytes(32),...malformed.slice(7)],[...malformed.slice(0,8),1801],[...malformed.slice(0,7),Buffer.alloc(16385),1800]])await assert.rejects(()=>create(bad),{code:'22023'});
 const memberNoSid=input('member','member-a');memberNoSid[6]=null;await assert.rejects(()=>create(memberNoSid),{code:'22023'});

 // Separate connection reads committed durable state; wrong context cannot
 // resolve, terminate, or replace a previously created session.
 const workforce=input('workforce','owner',{ttl:24*3600000});
 assert.equal(await create(workforce),true);
 const stored=await retained(workforce);assert.equal(stored.expires_at-stored.created_at,8*3600000);
 const client=await p.connect();
 try{assert.equal((await client.query(resolveSql,pair(workforce))).rows[0].mapped_role,'owner');}finally{client.release();}
 const wrong=[workforce[0],randomBytes(32)];
 assert.deepEqual((await p.query(resolveSql,wrong)).rows,[]);
 assert.equal((await p.query(endSql,wrong)).rows[0].ended,false);
 assert.equal(await create(workforce),false);
 const rotations=[input('workforce','owner'),input('workforce','owner')];
 assert.deepEqual(await Promise.all(rotations.map(create)),[true,true]);
 assert.deepEqual(await resolve(workforce),[]);
 assert.equal((await retained(workforce)).revocation_reason,'rotation');
 const activeRows=await Promise.all(rotations.map(resolve));assert.deepEqual(activeRows.map(r=>r.length).sort(),[0,1]);
 const active=rotations[activeRows.findIndex(r=>r.length)];
 assert.equal((await q("SELECT count(*)::int AS n FROM oa_portal_auth.portal_sessions WHERE organization_id=$1 AND identity_kind='workforce' AND principal_id=$2 AND revoked_at IS NULL",[org,staff.owner])).rows[0].n,1);
 // An observed canonical role change invalidates the old session permanently.
 await q("UPDATE public.oa_team_members SET role='manager' WHERE organization_id=$1 AND user_id=$2",[org,staff.owner]);
 assert.deepEqual(await resolve(active),[]);assert.equal((await retained(active)).revocation_reason,'identity_changed');
 await q("UPDATE public.oa_team_members SET role='owner' WHERE organization_id=$1 AND user_id=$2",[org,staff.owner]);
 assert.deepEqual(await resolve(active),[]);

 const first=input('member','member-a'),second=input('member','member-b');
 assert.equal(await create(first),true);assert.equal(await create(second),true);
 const firstView=(await resolve(first))[0],firstRow=await retained(first),firstCanonical=await canonical(first);
 assert.equal(firstView.mapped_role,'member');assert.equal(firstView.principal_id,members['member-a']);assert.deepEqual(firstView.member_session_hash,first[6]);
 assert.equal(firstRow.expires_at-firstRow.created_at,1800000);assert.deepEqual(firstCanonical.expires_at,firstRow.expires_at);
 const firstQr=await markQr(first),usedQr=await markQr(first,{used:true}),secondQr=await markQr(second);
 const replacement=input('member','member-a');
 assert.equal(await create(replacement),true);assert.deepEqual(await resolve(first),[]);
 assert.equal((await retained(first)).revocation_reason,'rotation');assert.equal((await retained(first)).token_ciphertext,null);
 assert.ok((await canonical(first)).revoked_at instanceof Date);assert.ok((await qr(firstQr)).revoked_at instanceof Date);
 assert.ok((await qr(usedQr)).consumed_at instanceof Date);assert.equal((await qr(usedQr)).revoked_at,null);
 const reused=[...input('member','member-a')];reused[6]=first[6];
 assert.equal(await create(reused),false);assert.equal((await resolve(replacement)).length,1);
 assert.equal((await resolve(second)).length,1);assert.equal((await canonical(second)).revoked_at,null);assert.equal((await qr(secondQr)).revoked_at,null);
 const logoutQr=await markQr(replacement);
 assert.equal(await end(replacement),true);assert.deepEqual(await resolve(replacement),[]);
 assert.ok((await canonical(replacement)).revoked_at instanceof Date);assert.ok((await qr(logoutQr)).revoked_at instanceof Date);
 // Independent canonical session invalidation denies and retires its portal handle.
 await q("UPDATE oa_private.checkin_sessions SET revoked_at=GREATEST(issued_at,now()) WHERE organization_id=$1 AND member_id=$2 AND session_hash=$3",[org,members['member-b'],second[6]]);
 assert.deepEqual(await resolve(second),[]);assert.equal((await retained(second)).revocation_reason,'member_session_invalid');assert.ok((await qr(secondQr)).revoked_at instanceof Date);

 // Verify both idle expiry and provider expiry on real database time, including
 // a member deadline that cannot outlive its canonical QR session.
 const idle=input('workforce','manager',{idle:1}),shortToken=input('workforce','clinician',{ttl:1500}),shortMember=input('member','member-a',{idle:1});
 assert.equal(await create(idle),true);assert.equal(await create(shortToken),true);assert.equal(await create(shortMember),true);
 const shortQr=await markQr(shortMember);
 await q('SELECT pg_sleep(1.7)');
 for(const a of [idle,shortToken,shortMember]){assert.deepEqual(await resolve(a),[]);const row=await retained(a);assert.equal(row.revocation_reason,'expired');assert.equal(row.token_ciphertext,null);}
 assert.ok((await canonical(shortMember)).revoked_at instanceof Date);assert.ok((await qr(shortQr)).revoked_at instanceof Date);

 // Independent organization record is not visible or mutable through this login.
 const foreign=input('workforce','foreign');
 await q("INSERT INTO oa_portal_auth.portal_sessions(organization_id,session_hash,context_hash,identity_kind,principal_id,identity_issuer,identity_subject,role_at_login,token_ciphertext,created_at,last_seen_at,idle_seconds,expires_at) VALUES($1,$2,$3,'workforce',$4,$5,'foreign','owner',$6,statement_timestamp(),statement_timestamp(),1800,statement_timestamp()+interval '1 hour')",[other,foreign[0],foreign[1],staff.foreign,issuer,foreign[7]]);
 assert.deepEqual(await resolve(foreign),[]);assert.equal(await end(foreign),false);
 assert.equal((await q('SELECT revoked_at FROM oa_portal_auth.portal_sessions WHERE organization_id=$1 AND session_hash=$2',[other,foreign[0]])).rows[0].revoked_at,null);
 for(const sql of ['SELECT * FROM oa_portal_auth.portal_sessions','SELECT * FROM oa_portal_auth.runtime_scope','UPDATE oa_portal_auth.portal_sessions SET revoked_at=NULL','DELETE FROM oa_portal_auth.portal_sessions','SELECT * FROM oa_private.checkin_sessions','SELECT * FROM oa_private.checkin_credentials','SELECT * FROM public.oa_team_members',"SELECT * FROM oa_portal_auth.mapped_principal(gen_random_uuid(),'workforce','issuer','subject')","SELECT oa_portal_auth.retire_portal_session(gen_random_uuid(),decode(repeat('00',32),'hex'),'logout',now())"])await assert.rejects(()=>p.query(sql),denied);
 for(const role of ['anon','authenticated'])await assert.rejects(()=>db.asBrowserRole(role,query=>query(createSql,input('workforce','owner'))),denied);
 await assert.rejects(()=>db.checkinPool.query(resolveSql,pair(workforce)),denied);
 const total=(await q('SELECT count(*)::int AS n FROM oa_portal_auth.portal_sessions')).rows[0].n;
 await assert.rejects(()=>tx(async({query})=>query(sessionSql)),{code:'42P07'});
 assert.equal((await q('SELECT count(*)::int AS n FROM oa_portal_auth.portal_sessions')).rows[0].n,total);
});
