// Mandatory actual PostgreSQL rehearsal. New dedicated fixture, no callback or
// other domain grants: its otherwise unused runtime login is the session-role stand-in.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {startDisposablePostgres} from '../../db/local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from '../../lib/postgres-transaction-runner.mjs';
import {portalAuthorizationGrantPlan} from '../../db/hosted-review/portal-authorization-runtime-grants.mjs';

const org='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002';
const issueSql='SELECT oa_portal_auth.issue_authorization_attempt($1::bytea,$2::bytea,$3::bytea,$4::bytea,$5::bytea,$6::integer) AS issued';
const consumeSql='SELECT * FROM oa_portal_auth.consume_authorization_attempt($1::bytea,$2::bytea,$3::bytea)';
const attempt=()=>[randomBytes(32),randomBytes(32),randomBytes(32),randomBytes(32),randomBytes(80),600];
const proof=a=>[a[0],a[1],a[3]];
const denied={code:'42501'};

test('hosted authorization attempt migration, isolated runtime grants, single use and bounded protocol state',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-checkin-candidate'});t.after(()=>db.close());
 const q=db.query,run=createPostgresTransactionRunner({pool:db.pool});
 const source=await readFile(new URL('../../db/hosted-review/portal-authorization-attempts.sql',import.meta.url),'utf8');
 await q("INSERT INTO public.oa_organizations(id,name) VALUES($1,'Fictional auth clinic'),($2,'Other fictional clinic')",[org,other]);
 // DDL rollback leaves no partial schema. Apply the same fresh-only migration once.
 await assert.rejects(()=>run(async({query})=>{await query(source);throw Error('Intentional migration rollback');}),/Intentional migration rollback/);
 assert.equal((await q("SELECT to_regnamespace('oa_portal_auth') AS schema")).rows[0].schema,null);
 await run(async({query})=>query(source));
 const config={mode:'disposable_rehearsal',database:db.database,roleName:db.runtimeRole,organizationId:org};
 const install=opts=>run(async({query})=>{for(const sql of portalAuthorizationGrantPlan(opts))await query(sql);});
 await assert.rejects(()=>install({...config,organizationId:'00000000-0000-4000-8000-000000000099'}),denied);
 // Actual overprivileged login must fail the grant-plan guard, not inherit it.
 await q('GRANT SELECT ON public.oa_organizations TO "'+db.runtimeRole+'"');
 await assert.rejects(()=>install(config),denied);
 await q('REVOKE SELECT ON public.oa_organizations FROM "'+db.runtimeRole+'"');
 await install(config);
 await assert.rejects(()=>install(config),denied);
 const runtime=db.runtimePool;
 const issue=async a=>(await runtime.query(issueSql,a)).rows[0].issued;
 const consume=async a=>(await runtime.query(consumeSql,a)).rows;
 const first=attempt();
 const identity=(await runtime.query('SELECT current_database() AS db,current_user AS role,session_user AS login')).rows[0];
 assert.deepEqual(identity,{db:db.database,role:db.runtimeRole,login:db.runtimeRole});
 assert.equal(await issue(first),true);
 assert.equal(await issue(first),false);
 const retained=await q('SELECT organization_id,state_hash,binding_hash,nonce_hash,context_hash,pkce_ciphertext,created_at,expires_at,consumed_at FROM oa_portal_auth.authorization_attempts');
 assert.equal(retained.rows.length,1);assert.equal(retained.rows[0].organization_id,org);
 assert.deepEqual(retained.rows[0].state_hash,first[0]);assert.deepEqual(retained.rows[0].pkce_ciphertext,first[4]);
 assert.equal(retained.rows[0].expires_at-retained.rows[0].created_at,600000);
 // A second clinic can have independent state, but this login has no route to it.
 const foreign=attempt();
 await q("INSERT INTO oa_portal_auth.authorization_attempts(organization_id,state_hash,binding_hash,nonce_hash,context_hash,pkce_ciphertext,created_at,expires_at) VALUES($1,$2,$3,$4,$5,$6,statement_timestamp(),statement_timestamp()+interval '10 minutes')",[other,...foreign.slice(0,5)]);
 assert.deepEqual(await consume(proof(foreign)),[]);
 assert.equal((await q('SELECT consumed_at FROM oa_portal_auth.authorization_attempts WHERE organization_id=$1',[other])).rows[0].consumed_at,null);
 for(const bad of [[randomBytes(32),first[1],first[3]],[first[0],randomBytes(32),first[3]],[first[0],first[1],randomBytes(32)]])assert.deepEqual(await consume(bad),[]);
 const raced=await Promise.all([consume(proof(first)),consume(proof(first))]);
 assert.deepEqual(raced.map(r=>r.length).sort(),[0,1]);
 const winner=raced.find(r=>r.length)[0];assert.deepEqual(winner.nonce_hash,first[2]);assert.deepEqual(winner.pkce_ciphertext,first[4]);
 assert.deepEqual(await consume(proof(first)),[]);
 assert.equal(await issue(first),false,'Retained tombstone prevents recreation within the original lifetime');
 const used=(await q('SELECT consumed_at,pkce_ciphertext FROM oa_portal_auth.authorization_attempts WHERE organization_id=$1 AND state_hash=$2',[org,first[0]])).rows[0];
 assert.ok(used.consumed_at instanceof Date);assert.equal(used.pkce_ciphertext,null);
 // Exact invalid digest/opaque envelope/lifetime cases are rejected by the routine.
 for(const bad of [[null,...first.slice(1)],[Buffer.alloc(31),...first.slice(1)],[...first.slice(0,4),Buffer.alloc(31),600],[...first.slice(0,4),Buffer.alloc(4097),600],[...first.slice(0,5),0],[...first.slice(0,5),601]])await assert.rejects(()=>issue(bad),{code:'22023'});
 await assert.rejects(()=>consume([first[0],first[1],Buffer.alloc(31)]),{code:'22023'});
 for(const sql of ['SELECT * FROM oa_portal_auth.runtime_scope','SELECT * FROM oa_portal_auth.authorization_attempts','DELETE FROM oa_portal_auth.authorization_attempts','UPDATE oa_portal_auth.authorization_attempts SET consumed_at=NULL','INSERT INTO oa_portal_auth.runtime_scope(login_name,organization_id) VALUES(current_user,gen_random_uuid())','SELECT * FROM public.oa_contacts','SELECT * FROM oa_private.checkin_sessions'])await assert.rejects(()=>runtime.query(sql),denied);
 for(const role of ['anon','authenticated'])await assert.rejects(()=>db.asBrowserRole(role,query=>query(issueSql,attempt())),denied);
 await assert.rejects(()=>db.checkinPool.query(issueSql,attempt()),denied);
 // Actual clock expiry is independent of caller time. Issue later prunes unconsumed expired rows.
 const expired=attempt(),pruned=attempt();expired[5]=1;pruned[5]=1;
 assert.equal(await issue(expired),true);assert.equal(await issue(pruned),true);
 await q('SELECT pg_sleep(1.2)');
 assert.deepEqual(await consume(proof(expired)),[]);
 assert.equal(await issue(attempt()),true);
 assert.equal((await q('SELECT count(*)::int AS n FROM oa_portal_auth.authorization_attempts WHERE organization_id=$1 AND state_hash=ANY($2::bytea[])',[org,[expired[0],pruned[0]]])).rows[0].n,0);
 const current=(await q('SELECT count(*)::int AS n FROM oa_portal_auth.authorization_attempts WHERE organization_id=$1',[org])).rows[0].n;
 for(let i=current;i<128;i++)assert.equal(await issue(attempt()),true);
 assert.equal(await issue(attempt()),false,'Bounded live attempts and tombstones');
 assert.equal((await q('SELECT count(*)::int AS n FROM oa_portal_auth.authorization_attempts WHERE organization_id=$1',[org])).rows[0].n,128);
 assert.equal((await q('SELECT count(*)::int AS n FROM oa_portal_auth.authorization_attempts WHERE organization_id=$1',[other])).rows[0].n,1);
 // Fresh-only repeat refuses to overwrite a populated schema; failed DDL leaves evidence unchanged.
 await assert.rejects(()=>run(async({query})=>query(source)),{code:'42P06'});
 assert.equal((await q('SELECT count(*)::int AS n FROM oa_portal_auth.authorization_attempts WHERE organization_id=$1',[org])).rows[0].n,128);
});
