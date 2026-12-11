// Mandatory explicit integration suite in the isolated PostgreSQL CI jobs.
// No opt-out/skip; requires a disposable service, never a hosted account.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {generateKeyPair,SignJWT} from 'jose';
import {createHostedBusinessCore} from '../lib/hosted-business-core.mjs';
import {createHostedCallbackCore} from '../lib/hosted-callback-core.mjs';
import {hostedCallbackGrantPlan} from '../db/hosted-review/callback-runtime-grants.mjs';
import {hostedCheckinGrantPlan} from '../db/hosted-review/checkin-runtime-grants.mjs';
import {hostedMemberHistoryGrantPlan} from '../db/hosted-review/member-history-runtime-grants.mjs';
import {hostedRetailGrantPlan} from '../db/hosted-review/retail-runtime-grants.mjs';
import {hostedStaffTimeGrantPlan} from '../db/hosted-review/staff-time-runtime-grants.mjs';
import {createHostedOperationalApplication} from '../server/hosted-operational-application.mjs';
import {createHostedPortalApplication} from '../server/hosted-portal-application.mjs';
import {seedHostedOperationalFixture} from './fixtures/hosted-operational-fixture.mjs';
import {hashHostedSession} from '../lib/hosted-subject-verifier.mjs';
import {businessLocalTime} from '../lib/business-local-time.mjs';
import {startDisposablePostgres} from '../db/local-postgres-fixture.mjs';
import {createPostgresBusinessWriteStack} from '../lib/postgres-business-write-stack.mjs';
import {createPostgresTransactionRunner} from '../lib/postgres-transaction-runner.mjs';
import {createStaffMembershipSqlLookup} from '../lib/staff-membership-sql.mjs';
import {createOwnerDashboardBackend} from '../lib/owner-dashboard-backend.mjs';
import {createPostgresPaymentReconciliation} from '../lib/postgres-payment-reconciliation.mjs';
import {createStaffReservation} from '../lib/staff-reservation-service.mjs';
const u=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const i={org:u(1),other:u(2),owner:u(3),otherOwner:u(4),clinician:u(5),ma:u(6),contact:u(10),otherContact:u(11),vendor:u(20),otherVendor:u(21),item:u(30),otherItem:u(31),invoice:u(40),otherInvoice:u(41),a1:u(50),a2:u(51),a3:u(52),a4:u(53),otherAppointment:u(54),room:u(60),otherRoom:u(61)};
async function seed(q){
 await q("INSERT INTO public.oa_organizations(id,name) VALUES ($1,'Fixture A'),($2,'Fixture B')",[i.org,i.other]);
 for(const [user,org,role] of [[i.owner,i.org,'owner'],[i.otherOwner,i.other,'owner'],[i.clinician,i.org,'clinician'],[i.ma,i.org,'ma']]){
  await q('INSERT INTO auth.users(id) VALUES ($1)',[user]);
  await q('INSERT INTO public.oa_team_members(organization_id,user_id,role) VALUES ($1,$2,$3)',[org,user,role]);
 }
 await q("INSERT INTO public.oa_contacts(id,organization_id,display_name) VALUES ($1,$2,'Fixture contact A'),($3,$4,'Fixture contact B')",[i.contact,i.org,i.otherContact,i.other]);
 await q("INSERT INTO public.oa_vendors(id,organization_id,name) VALUES ($1,$2,'Fixture vendor A'),($3,$4,'Fixture vendor B')",[i.vendor,i.org,i.otherVendor,i.other]);
 await q("INSERT INTO public.oa_service_prices(organization_id,code,description,unit_price_cents,active) VALUES ($1,'fixture-service','Fixture service A',5000,true),($1,'fixture-disabled','Disabled fixture',9000,false),($2,'fixture-service','Fixture service B',9900,true)",[i.org,i.other]);
 await q("INSERT INTO public.oa_inventory_items(id,organization_id,sku,description,reorder_threshold) VALUES ($1,$2,'FIXTURE-A','Fixture stock A',5),($3,$4,'FIXTURE-B','Fixture stock B',5)",[i.item,i.org,i.otherItem,i.other]);
 await q("INSERT INTO public.oa_inventory_movements(organization_id,item_id,quantity_delta,reason) VALUES ($1,$2,8,'fixture'),($1,$2,-5,'fixture'),($3,$4,12,'fixture')",[i.org,i.item,i.other,i.otherItem]);
 await q("INSERT INTO public.oa_invoices(id,organization_id,contact_id,status,total_cents,balance_cents) VALUES ($1,$2,$3,'partially_paid',25000,13000),($4,$5,$6,'issued',90000,90000)",[i.invoice,i.org,i.contact,i.otherInvoice,i.other,i.otherContact]);
 await q("INSERT INTO public.oa_payments(organization_id,invoice_id,amount_cents,method,status) VALUES ($1,$2,12000,'cash','succeeded')",[i.org,i.invoice]);
 for(const [id,org,contact,assigned] of [[i.a1,i.org,i.contact,i.clinician],[i.a2,i.org,i.contact,i.ma],[i.a3,i.org,i.contact,i.clinician],[i.a4,i.org,i.contact,i.ma],[i.otherAppointment,i.other,i.otherContact,i.otherOwner]]){
  await q("INSERT INTO public.oa_appointments(id,organization_id,contact_id,service_code,requested_at,assigned_to) VALUES ($1,$2,$3,'fixture-service','2026-12-10T18:00:00Z',$4)",[id,org,contact,assigned]);
 }
}
test('real PostgreSQL business schemas, protected read/write workflows and durable transactions',async t=>{
 const db=await startDisposablePostgres();t.after(()=>db.close());
 const q=db.query;
 const scalar=async(sql,params=[])=>Object.values((await q(sql,params)).rows[0])[0];
 await seed(q);
 await t.test('repeat migrations, preserve records and verify denied browser roles',async()=>{
  await db.migrate();
  assert.equal(await scalar('SELECT count(*)::int FROM public.oa_organizations'),2);
  assert.equal(await scalar("SELECT count(*)::int FROM pg_class WHERE relname IN ('oa_expenses','oa_invoices','oa_appointments','oa_idempotency_keys','oa_audit_events','oa_resource_reservations') AND relrowsecurity"),6);
  for(const role of ['anon','authenticated']){
   assert.equal(await db.asBrowserRole(role,async run=>(await run("SELECT has_table_privilege(current_user,'public.oa_expenses','SELECT') AS allowed")).rows[0].allowed),false);
   await assert.rejects(()=>db.asBrowserRole(role,run=>run('SELECT * FROM public.oa_expenses')),{code:'42501'});
   await assert.rejects(()=>db.asBrowserRole(role,run=>run("INSERT INTO public.oa_expenses(organization_id,category,amount_cents,incurred_on) VALUES ($1,'fixture',1,CURRENT_DATE)",[i.org])),{code:'42501'});
  }
 });
 const token=()=>randomBytes(32).toString('base64url');
 const tokens={owner:token(),other:token(),clinician:token(),wrong:token()};
 const sessions=new Map([[tokens.owner,{user_id:i.owner,organization_id:i.org,active:true}],[tokens.other,{user_id:i.otherOwner,organization_id:i.other,active:true}],[tokens.clinician,{user_id:i.clinician,organization_id:i.org,active:true}],[tokens.wrong,{user_id:i.owner,organization_id:i.other,active:true}]]);
 const verifySession=async key=>sessions.get(key)??null;
 const lookupMembership=createStaffMembershipSqlLookup({query:q});
 const write=createPostgresBusinessWriteStack({pool:db.pool,verifySession,queryMembership:q});
 const read=createOwnerDashboardBackend({verifySession,lookupMembership,query:q});
 await t.test('actual protected SQL reads isolate organizations and staff assignments',async()=>{
  const records=(key,collection)=>read.list({sessionToken:tokens[key],collection});
  assert.equal((await records('owner','appointments')).length,4);
  assert.equal((await records('other','appointments')).length,1);
  assert.deepEqual(new Set((await records('clinician','appointments')).map(x=>x.id)),new Set([i.a1,i.a3]));
  const inventory=(await records('owner','inventory'))[0];assert.equal(inventory.sku,'FIXTURE-A');assert.equal(Number(inventory.on_hand),3);assert.ok(!('organization_id' in inventory));
  assert.equal(Number((await records('other','inventory'))[0].on_hand),12);
  await assert.rejects(()=>records('clinician','invoices'),{code:'FORBIDDEN'});
  await assert.rejects(()=>records('wrong','expenses'),{code:'FORBIDDEN'});
 });
 let expense;
 await t.test('concurrent expense retry writes exactly one record, one audit and durable receipt',async()=>{
  const payload={vendor_id:i.vendor,category:'supplies',amount_cents:1234,incurred_on:'2026-12-08'};
  const input={token:tokens.owner,payload,idempotency_key:'fixture_expense_create_001'};
  const [a,b]=await Promise.all([write.createExpense(input),write.createExpense(input)]);expense=a.id;
  assert.equal(a.id,b.id);assert.equal(a.status,'draft');
  assert.equal(await scalar('SELECT count(*)::int FROM public.oa_expenses WHERE organization_id=$1',[i.org]),1);
  assert.equal(await scalar('SELECT count(*)::int FROM public.oa_audit_events WHERE entity_id=$1',[expense]),1);
  assert.equal(await scalar("SELECT status FROM public.oa_idempotency_keys WHERE organization_id=$1 AND key=$2",[i.org,input.idempotency_key]),'committed');
  await assert.rejects(()=>write.createExpense({...input,payload:{...payload,amount_cents:900}}),{code:'CONFLICT'});
  await assert.rejects(()=>write.createExpense({...input,token:tokens.clinician,idempotency_key:'fixture_expense_denied_001'}),{code:'FORBIDDEN'});
  await assert.rejects(()=>write.createExpense({...input,payload:{...payload,vendor_id:i.otherVendor},idempotency_key:'fixture_expense_bad_fk_001'}),{code:'23503'});
  assert.equal(await scalar("SELECT count(*)::int FROM public.oa_idempotency_keys WHERE key='fixture_expense_bad_fk_001'"),0);
  assert.equal(await scalar('SELECT count(*)::int FROM public.oa_expenses WHERE organization_id=$1',[i.org]),1);
 });
 await t.test('expense review and simulated audit failure roll back actual database writes',async()=>{
  const input={token:tokens.owner,kind:'expense',id:expense};
  await assert.rejects(()=>write.transition({...input,token:tokens.other,to:'submitted',idempotency_key:'fixture_expense_wrong_org'}),{code:'NOT_FOUND'});
  const submitted=await write.transition({...input,to:'submitted',idempotency_key:'fixture_expense_submit_001'});assert.equal(submitted.status,'submitted');
  // Force the real audit insert to fail; the transactional mutation and claim must disappear.
  await q("ALTER TABLE public.oa_audit_events ADD CONSTRAINT fixture_block_transition CHECK (action <> 'transition') NOT VALID");
  try{
   await assert.rejects(()=>write.transition({...input,to:'approved',idempotency_key:'fixture_expense_audit_fail'}),{code:'23514'});
   assert.equal(await scalar('SELECT status FROM public.oa_expenses WHERE id=$1',[expense]),'submitted');
   assert.equal(await scalar("SELECT count(*)::int FROM public.oa_idempotency_keys WHERE key='fixture_expense_audit_fail'"),0);
  }finally{await q('ALTER TABLE public.oa_audit_events DROP CONSTRAINT fixture_block_transition');}
  const approved=await write.transition({...input,to:'approved',idempotency_key:'fixture_expense_approve_001'});assert.equal(approved.status,'approved');
  const replay=await write.transition({...input,to:'approved',idempotency_key:'fixture_expense_approve_001'});assert.deepEqual(replay,approved);
  assert.equal(await scalar('SELECT count(*)::int FROM public.oa_audit_events WHERE entity_id=$1',[expense]),3);
 });
 await t.test('invoice drafts use tenant catalog prices, retain historic line snapshots and roll back invalid orders',async()=>{
  const payload={customer_id:i.contact,currency:'USD',line_items:[{code:'fixture-service',quantity:2}]};
  const request={token:tokens.owner,payload,idempotency_key:'fixture_invoice_create_001'};
  const created=await write.createInvoice(request);assert.equal(created.status,'draft');assert.equal(created.total_cents,10000);
  await q("UPDATE public.oa_service_prices SET unit_price_cents=7000 WHERE organization_id=$1 AND code='fixture-service'",[i.org]);
  assert.equal(await scalar('SELECT unit_price_cents FROM public.oa_invoice_lines WHERE invoice_id=$1',[created.id]),'5000');
  assert.deepEqual(await write.createInvoice(request),created);
  const next=await write.createInvoice({...request,idempotency_key:'fixture_invoice_create_002'});assert.equal(next.total_cents,14000);
  await assert.rejects(()=>write.createInvoice({...request,payload:{...payload,customer_id:i.otherContact},idempotency_key:'fixture_invoice_bad_fk_001'}),{code:'23503'});
  await assert.rejects(()=>write.createInvoice({...request,payload:{...payload,line_items:[{code:'fixture-disabled',quantity:1}]},idempotency_key:'fixture_invoice_disabled_001'}),{code:'VALIDATION'});
  assert.equal(await scalar("SELECT count(*)::int FROM public.oa_idempotency_keys WHERE key IN ('fixture_invoice_bad_fk_001','fixture_invoice_disabled_001')"),0);
  const reconciler=createPostgresPaymentReconciliation({query:q});
  const balance=await reconciler.inspectInvoice({organization_id:i.org,invoice_id:i.invoice});
  assert.equal(balance.stored_balance_cents,13000);assert.equal(balance.undeposited_cents,12000);assert.equal(balance.balanced,true);
  await assert.rejects(()=>reconciler.inspectInvoice({organization_id:i.other,invoice_id:i.invoice}),{code:'NOT_FOUND'});
 });
 await t.test('real reservation exclusion prevents concurrent overlapping provider/room bookings',async()=>{
  const transaction=createPostgresTransactionRunner({pool:db.pool});
  const authorize=async({actor,organization_id,query=q})=>!!(await query("SELECT 1 FROM public.oa_team_members WHERE organization_id=$1 AND user_id=$2 AND active AND role='owner'",[organization_id,actor.id])).rows.length;
  const validateBooking=async({query,organization_id,appointment_id})=>!!(await query('SELECT 1 FROM public.oa_appointments WHERE organization_id=$1 AND id=$2',[organization_id,appointment_id])).rows.length;
  const request={actor:{id:i.owner},organization_id:i.org,provider_id:i.clinician,room_id:i.room,starts_at:'2026-12-10T18:00:00Z',ends_at:'2026-12-10T19:00:00Z',authorize,validateBooking,transaction};
  const competing=await Promise.allSettled([createStaffReservation({...request,appointment_id:i.a1}),createStaffReservation({...request,appointment_id:i.a2})]);
  assert.equal(competing.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(await scalar('SELECT count(*)::int FROM public.oa_resource_reservations WHERE organization_id=$1',[i.org]),1);
  const winner=(await q('SELECT appointment_id FROM public.oa_resource_reservations WHERE organization_id=$1',[i.org])).rows[0].appointment_id;
  const loser=winner===i.a1?i.a2:i.a1;
  await assert.rejects(()=>createStaffReservation({...request,appointment_id:loser,provider_id:i.ma}));
  await assert.rejects(()=>createStaffReservation({...request,appointment_id:loser,room_id:i.otherRoom}));
  await createStaffReservation({...request,appointment_id:i.a3,starts_at:'2026-12-10T19:00:00Z',ends_at:'2026-12-10T20:00:00Z'});
  await assert.rejects(()=>createStaffReservation({...request,appointment_id:i.otherAppointment}));
  assert.equal(await scalar('SELECT count(*)::int FROM public.oa_resource_reservations'),2);
 });
 await t.test('transaction runner rolls back and durable records survive a new connection',async()=>{
  const run=createPostgresTransactionRunner({pool:db.pool});
  await assert.rejects(()=>run(async({query})=>{await query("INSERT INTO public.oa_tasks(organization_id,title) VALUES ($1,'rollback fixture')",[i.org]);throw Error('intentional fixture rollback');}),/intentional fixture rollback/);
  assert.equal(await scalar("SELECT count(*)::int FROM public.oa_tasks WHERE title='rollback fixture'"),0);
  const newClient=await db.pool.connect();try{assert.equal((await newClient.query('SELECT status FROM public.oa_expenses WHERE id=$1',[expense])).rows[0].status,'approved');}finally{newClient.release();}
 });
 console.log('Disposable PostgreSQL verified: staged business schema reapply, browser role denial, tenant/assignment isolation, concurrent financial idempotency, atomic audit rollback, price snapshots, reconciliation, reservation exclusion, and durable records.');
});

test('schema-only recovered baseline and hosted business core compose under signed workforce auth',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-candidate'});t.after(()=>db.close());
 const q=db.query,scalar=async(sql,params=[])=>Object.values((await q(sql,params)).rows[0])[0];
 assert.equal(await scalar("SELECT count(*)::int FROM information_schema.tables WHERE table_schema='orange_app' AND table_type='BASE TABLE'"),10);
 assert.equal(await scalar("SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='orange_app'"),7);
 assert.equal(await scalar("SELECT count(*)::int FROM pg_indexes WHERE schemaname='orange_app'"),22);
 assert.equal(await scalar("SELECT count(*)::int FROM information_schema.tables WHERE table_schema='public' AND left(table_name,3)='oa_'"),17);
 assert.equal(await scalar("SELECT count(*)::int FROM information_schema.tables WHERE table_schema='oa_private'"),1);
 assert.equal(await scalar("SELECT to_regclass('auth.users')"),null);
 assert.equal(await scalar('SELECT count(*)::int FROM orange_app.members'),0);
 assert.equal(await scalar('SELECT count(*)::int FROM orange_app.audit_events'),0);
 for(const role of ['anon','authenticated']){
  await assert.rejects(()=>db.asBrowserRole(role,run=>run('SELECT * FROM orange_app.members')),{code:'42501'});
  await assert.rejects(()=>db.asBrowserRole(role,run=>run('SELECT * FROM oa_private.workforce_identities')),{code:'42501'});
  await assert.rejects(()=>db.asBrowserRole(role,run=>run('SELECT * FROM public.oa_expenses')),{code:'42501'});
 }
 const issuer='https://identity.example.invalid',audience='orange-business-test',allowedOrigin='https://clinic.example.invalid';
 const {publicKey,privateKey}=await generateKeyPair('RS256');
 const issue=({subject='demo-owner',mfa=true,expires='5m',tokenIssuer=issuer,tokenAudience=audience,extras={}}={})=>new SignJWT({...extras,amr:mfa?['pwd','mfa']:['pwd']}).setProtectedHeader({alg:'RS256'}).setSubject(subject).setIssuer(tokenIssuer).setAudience(tokenAudience).setIssuedAt().setExpirationTime(expires).sign(privateKey);
 await q("INSERT INTO public.oa_organizations(id,name) VALUES ($1,'Demo A'),($2,'Demo B')",[i.org,i.other]);
 for(const [user,org,role,subject] of [[i.owner,i.org,'owner','demo-owner'],[i.clinician,i.org,'clinician','demo-clinician'],[i.otherOwner,i.other,'owner','demo-other'],[i.ma,i.org,'manager','demo-manager']]){
  await q('INSERT INTO oa_private.workforce_identities(id,issuer,subject,active) VALUES ($1,$2,$3,true)',[user,issuer,subject]);
  await q('INSERT INTO public.oa_team_members(organization_id,user_id,role) VALUES ($1,$2,$3)',[org,user,role]);
 }
 await q("INSERT INTO public.oa_contacts(id,organization_id,display_name) VALUES ($1,$2,'Demo contact A'),($3,$4,'Demo contact B')",[i.contact,i.org,i.otherContact,i.other]);
 await q("INSERT INTO public.oa_vendors(id,organization_id,name) VALUES ($1,$2,'Demo vendor A')",[i.vendor,i.org]);
 await q("INSERT INTO public.oa_service_prices(organization_id,code,description,unit_price_cents) VALUES ($1,'fixture-service','Demo service',5000)",[i.org]);
 await q("INSERT INTO public.oa_appointments(id,organization_id,contact_id,service_code,requested_at,assigned_to) VALUES ($1,$2,$3,'fixture-service',now(),$4),($5,$2,$3,'fixture-service',now(),$6),($7,$8,$9,'fixture-service',now(),$10)",[i.a1,i.org,i.contact,i.clinician,i.a2,i.owner,i.otherAppointment,i.other,i.otherContact,i.otherOwner]);
 const core=createHostedBusinessCore({pool:db.pool,issuer,audience,jwksUrl:issuer+'/jwks',organizationId:i.org,allowedOrigin,keySet:publicKey});
 const read=async(token,collection='appointments',headers={},method='GET')=>{const result=await core.handleRead({method,url:allowedOrigin+'/api/owner/records?collection='+collection,headers:{...(token?{authorization:'Bearer '+token}:{}),...headers}});return {status:result.status,headers:result.headers,json:JSON.parse(result.body)};};
 const owner=await issue(),clinician=await issue({subject:'demo-clinician',extras:{role:'owner',organization_id:i.other}});
 assert.equal((await read()).status,401);
 assert.equal((await read(await issue({mfa:false}))).status,401);
 assert.equal((await read(await issue({subject:'demo-other'}))).status,401);
 assert.equal((await read(await issue({tokenIssuer:'https://untrusted.example.invalid'}))).status,401);
 assert.equal((await read(await issue({tokenAudience:'untrusted'}))).status,401);
 assert.equal((await read(await issue({expires:'-10m'}))).status,401);
 assert.equal((await read(owner,'appointments',{origin:'https://untrusted.example.invalid'})).status,403);
 assert.equal((await read(owner,'appointments',{},'POST')).status,405);
 const owned=await read(owner);assert.equal(owned.status,200);assert.equal(owned.headers['cache-control'],'no-store');
 assert.deepEqual(new Set(owned.json.records.map(x=>x.id)),new Set([i.a1,i.a2]));
 assert.deepEqual((await read(clinician)).json.records.map(x=>x.id),[i.a1]);
 assert.equal((await read(clinician,'invoices')).status,403);
 const manager=await issue({subject:'demo-manager'});
 assert.equal((await read(manager)).status,200);
 assert.equal((await read(manager,'invoices')).status,403);
 await assert.rejects(()=>core.createExpenseDraft({token:manager,payload:{vendor_id:i.vendor,category:'supplies',amount_cents:10,incurred_on:'2026-12-09'},idempotency_key:'hosted_manager_forbidden_001'}),{code:'FORBIDDEN'});
 const expense=await core.createExpenseDraft({token:owner,payload:{vendor_id:i.vendor,category:'supplies',amount_cents:1234,incurred_on:'2026-12-09'},idempotency_key:'hosted_core_expense_001'});
 assert.equal(expense.status,'draft');
 assert.equal((await core.createExpenseDraft({token:owner,payload:{vendor_id:i.vendor,category:'supplies',amount_cents:1234,incurred_on:'2026-12-09'},idempotency_key:'hosted_core_expense_001'})).id,expense.id);
 const invoice=await core.createInvoiceDraft({token:owner,payload:{customer_id:i.contact,currency:'USD',line_items:[{code:'fixture-service',quantity:2}]},idempotency_key:'hosted_core_invoice_001'});
 assert.equal(invoice.status,'draft');assert.equal(invoice.total_cents,10000);
 await assert.rejects(()=>core.createExpenseDraft({token:clinician,payload:{vendor_id:i.vendor,category:'supplies',amount_cents:1,incurred_on:'2026-12-09'},idempotency_key:'hosted_core_forbidden_001'}),{code:'FORBIDDEN'});
 assert.equal(await scalar('SELECT count(*)::int FROM public.oa_payments'),0);
 assert.equal(await scalar('SELECT count(*)::int FROM orange_app.payment_events'),0);
 await q('UPDATE oa_private.workforce_identities SET active=false WHERE id=$1',[i.owner]);
 assert.equal((await read(owner)).status,401);
 await assert.rejects(()=>db.migrate(),{code:'42P06'});
 assert.equal(await scalar('SELECT count(*)::int FROM public.oa_expenses'),1);
 assert.equal(await scalar('SELECT count(*)::int FROM public.oa_invoices'),1);
});

test('hosted callback workflow reuses canonical member identities and restricted clinic runtime',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-callback-candidate'});t.after(()=>db.close());
 const q=db.query,scalar=async(sql,params=[])=>Object.values((await q(sql,params)).rows[0])[0];
 const issuer='https://identity.example.invalid',allowedOrigin='https://clinic.example.invalid';
 const {publicKey,privateKey}=await generateKeyPair('RS256');
 const issue=(subject,audience,mfa=false)=>new SignJWT({amr:mfa?['pwd','mfa']:['pwd'],role:'owner',organization_id:i.other}).setProtectedHeader({alg:'RS256'}).setSubject(subject).setIssuer(issuer).setAudience(audience).setIssuedAt().setExpirationTime('5m').sign(privateKey);
 const memberA=u(100),memberB=u(101),memberOther=u(102),contactB=u(103),unmapped=u(104),guest=u(105),guestBooking=u(106);
 await q("INSERT INTO public.oa_organizations(id,name) VALUES($1,'Demo A'),($2,'Demo B')",[i.org,i.other]);
 await q("INSERT INTO public.oa_contacts(id,organization_id,display_name) VALUES($1,$2,'Member A'),($3,$2,'Member B'),($4,$5,'Other member')",[i.contact,i.org,contactB,i.otherContact,i.other]);
 for(const [id,subject,org,contact] of [[memberA,'member-a',i.org,i.contact],[memberB,'member-b',i.org,contactB],[memberOther,'member-other',i.other,i.otherContact]]){
  await q("INSERT INTO orange_app.members(id,auth_subject,display_name,status) VALUES($1,$2,$2,'active')",[id,subject]);
  await q("INSERT INTO oa_private.member_business_links(organization_id,member_id,contact_id,issuer,active) VALUES($1,$2,$3,$4,true)",[org,id,contact,issuer]);
 }
 await q("INSERT INTO orange_app.members(id,auth_subject,display_name,status) VALUES($1,'unmapped','Unmapped','active')",[unmapped]);
 for(const [id,subject,org,role] of [[i.owner,'owner',i.org,'owner'],[i.ma,'manager',i.org,'manager'],[i.clinician,'clinician',i.org,'clinician'],[i.otherOwner,'other-owner',i.other,'owner']]){
  await q("INSERT INTO oa_private.workforce_identities(id,issuer,subject,active) VALUES($1,$2,$3,true)",[id,issuer,subject]);
  await q("INSERT INTO public.oa_team_members(organization_id,user_id,role) VALUES($1,$2,$3)",[org,id,role]);
 }
 await q("INSERT INTO oa_private.service_requests(id,organization_id,guest_name,guest_email,request_id,service_code,callback_phone,created_at,status) VALUES($1,$2,'Demo Guest','demo@example.invalid',gen_random_uuid(),'laser','202-555-0103',now(),'closed')",[guest,i.org]);
 await q("INSERT INTO public.oa_appointments(id,organization_id,contact_id,service_code,requested_at,status) VALUES($1,$2,$3,'laser',now(),'confirmed')",[guestBooking,i.org,i.contact]);
 await q("INSERT INTO oa_private.appointment_requests(organization_id,appointment_id,guest_service_request_id,request_id) VALUES($1,$2,$3,gen_random_uuid())",[i.org,guestBooking,guest]);
 await q("INSERT INTO oa_private.service_requests(organization_id,member_id,request_id,service_code,callback_phone,created_at) VALUES($1,$2,gen_random_uuid(),'laser','202-555-0199',now())",[i.other,memberOther]);
 await createPostgresTransactionRunner({pool:db.pool})(async({query})=>{for(const sql of hostedCallbackGrantPlan({roleName:db.runtimeRole,organizationId:i.org}))await query(sql);});
 const pool=db.runtimePool,run=(sql,params=[])=>pool.query(sql,params);
 assert.equal((await run('SELECT current_user AS role')).rows[0].role,db.runtimeRole);
 assert.equal((await run('SELECT count(*)::int AS n FROM oa_private.service_requests WHERE organization_id=$1',[i.other])).rows[0].n,0);
 assert.equal((await run('SELECT count(*)::int AS n FROM oa_private.callback_member_directory')).rows[0].n,2);
 for(const sql of ['SELECT * FROM orange_app.members','SELECT * FROM orange_app.orders','SELECT * FROM oa_private.member_business_links','SELECT * FROM oa_private.workforce_identities','SELECT * FROM public.oa_payments','SELECT * FROM public.oa_expenses','DELETE FROM oa_private.service_requests','UPDATE oa_private.service_requests SET callback_phone=\'202-555-0199\'','UPDATE oa_private.service_request_events SET to_status=\'closed\''])await assert.rejects(()=>run(sql),{code:'42501'});
 for(const role of ['anon','authenticated'])await assert.rejects(()=>db.asBrowserRole(role,query=>query('SELECT * FROM oa_private.service_requests')),{code:'42501'});
 const core=createHostedCallbackCore({pool,organizationId:i.org,allowedOrigin,workforce:{issuer,audience:'workforce',jwksUrl:issuer+'/jwks',keySet:publicKey},member:{issuer,audience:'member',jwksUrl:issuer+'/jwks',keySet:publicKey}});
 const call=async(path,token,body,extra={})=>{const result=await core.handle({method:body===undefined?'GET':'POST',url:allowedOrigin+path,headers:{...(token?{authorization:'Bearer '+token}:{}),...(body===undefined?{}:{origin:allowedOrigin,'content-type':'application/json'}),...extra},...(body===undefined?{}:{rawBody:JSON.stringify(body)})});return {status:result.status,headers:result.headers,json:JSON.parse(result.body)};};
 const memberPath='/api/member/service-requests',staffPath='/api/staff/service-requests';
 const a=await issue('member-a','member'),b=await issue('member-b','member'),staff=await issue('manager','workforce',true);
 assert.equal((await call(memberPath)).status,401);
 assert.equal((await call(staffPath,a)).status,401);
 assert.equal((await call(staffPath,await issue('manager','workforce'))).status,401);
 assert.equal((await call(staffPath,await issue('clinician','workforce',true))).status,403);
 assert.equal((await call(staffPath,await issue('other-owner','workforce',true))).status,401);
 assert.equal((await call(memberPath,await issue('member-other','member'))).status,401);
 assert.equal((await call(memberPath,await issue('unmapped','member'))).status,401);
 const input={service_code:'iv_wellness',callback_phone:'202-555-0101',request_id:randomUUID()};
 const [one,two]=await Promise.all([call(memberPath+'/create',a,input),call(memberPath+'/create',a,input)]);
 assert.equal(one.status,200);assert.equal(two.status,200);const id=one.json.request.id;assert.equal(two.json.request.id,id);
 assert.equal((await call(memberPath+'/create',a,{...input,callback_phone:'202-555-0102'})).status,409);
 assert.equal((await call(memberPath+'/create',a,{...input,member_id:memberB})).status,400);
 assert.equal((await call(memberPath+'/create',a,input,{origin:'https://wrong.example.invalid'})).status,403);
 assert.equal((await call(memberPath+'/create',a,input,{'content-type':'text/plain'})).status,415);
 assert.equal((await call(memberPath,a)).json.requests.booking,'disabled');
 assert.equal((await call(memberPath,b)).json.requests.records.length,0);
 const queue=await call(staffPath+'?search=member-a',staff);assert.equal(queue.status,200);assert.equal(queue.headers['cache-control'],'no-store');assert.deepEqual(queue.json.requests.records.map(r=>r.id),[id]);
 assert.equal((await call(staffPath+'?status=closed',staff)).json.requests.records[0].appointment_id,guestBooking);
 assert.equal((await call(staffPath+'/summary',staff)).json.summary.awaiting,1);
 assert.equal((await call(staffPath+'/change',staff,{id,from_status:'new',to_status:'contacted'})).status,200);
 assert.equal((await call(staffPath+'/change',staff,{id,from_status:'new',to_status:'closed'})).status,409);
 assert.equal((await call(staffPath+'/summary',staff)).json.summary.contacted,1);
 assert.equal((await call(staffPath+'/book',staff,{})).status,404);
 assert.equal((await call('/api/member/appointment-options',a)).status,404);
 assert.equal((await call('/api/appointment-request',null,{})).status,404);
 assert.equal(await scalar("SELECT count(*)::int FROM oa_private.service_request_events WHERE service_request_id=$1",[id]),2);
 assert.equal(await scalar("SELECT count(*)::int FROM public.oa_appointments"),1);
 assert.equal(await scalar("SELECT count(*)::int FROM orange_app.payment_events"),0);
 await q("UPDATE oa_private.member_business_links SET active=false WHERE member_id=$1",[memberA]);
 assert.equal((await call(memberPath,a)).status,401);
 await q("UPDATE public.oa_team_members SET active=false WHERE organization_id=$1 AND user_id=$2",[i.org,i.ma]);
 assert.equal((await call(staffPath,staff)).status,401);
 assert.equal(await scalar("SELECT count(*)::int FROM oa_private.service_requests"),3);
});

test('hosted staff callback booking, reviewed rescheduling and arrival evidence through restricted runtime',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-schedule-candidate'});t.after(()=>db.close());
 const q=db.query,scalar=async(sql,params=[])=>Object.values((await q(sql,params)).rows[0])[0];
 const issuer='https://identity.example.invalid',allowedOrigin='https://clinic.example.invalid';
 const {publicKey,privateKey}=await generateKeyPair('RS256');
 const issue=(subject,audience,mfa=false)=>new SignJWT({amr:mfa?['pwd','mfa']:['pwd']}).setProtectedHeader({alg:'RS256'}).setSubject(subject).setIssuer(issuer).setAudience(audience).setIssuedAt().setExpirationTime('5m').sign(privateKey);
 const member=u(130),guest=u(131),scan=u(132),credential=u(133),date='2026-12-10',at=Date.parse('2026-12-10T16:00:00Z');
 const slot='2026-12-10T18:00:00.000Z',next='2026-12-10T19:00:00.000Z',third='2026-12-10T20:00:00.000Z';
 await q("INSERT INTO public.oa_organizations(id,name) VALUES($1,'Demo A'),($2,'Demo B')",[i.org,i.other]);
 await q("INSERT INTO public.oa_contacts(id,organization_id,display_name) VALUES($1,$2,'Demo member'),($3,$4,'Other contact')",[i.contact,i.org,i.otherContact,i.other]);
 await q("INSERT INTO orange_app.members(id,auth_subject,display_name,status) VALUES($1,'member-a','Member A','active')",[member]);
 await q("INSERT INTO oa_private.member_business_links(organization_id,member_id,contact_id,issuer,active) VALUES($1,$2,$3,$4,true)",[i.org,member,i.contact,issuer]);
 for(const [id,subject,org,role] of [[i.owner,'owner',i.org,'owner'],[i.ma,'manager',i.org,'manager'],[i.clinician,'clinician',i.org,'clinician'],[i.otherOwner,'other-owner',i.other,'owner']]){
  await q("INSERT INTO oa_private.workforce_identities(id,issuer,subject,active) VALUES($1,$2,$3,true)",[id,issuer,subject]);
  await q("INSERT INTO public.oa_team_members(organization_id,user_id,role) VALUES($1,$2,$3)",[org,id,role]);
 }
 await q("INSERT INTO oa_private.service_requests(id,organization_id,guest_name,guest_email,request_id,service_code,callback_phone,created_at,status) VALUES($1,$2,'Demo guest','demo@example.invalid',gen_random_uuid(),'laser','202-555-0103',now(),'contacted')",[guest,i.org]);
 await createPostgresTransactionRunner({pool:db.pool})(async({query})=>{for(const sql of hostedCallbackGrantPlan({roleName:db.runtimeRole,organizationId:i.org,includeScheduling:true}))await query(sql);});
 const pool=db.runtimePool,run=(sql,params=[])=>pool.query(sql,params);
 const policy={services:[{code:'review_consult',label:'Consultation',duration_minutes:60,callback_codes:['laser','iv_wellness']}],resources:[{code:'pair_a',label:'Provider A / Room A',provider_id:i.clinician,room_id:u(134),service_codes:['review_consult'],windows:[{date,start:'09:00',end:'16:00'}]},{code:'pair_b',label:'Provider B / Room B',provider_id:i.owner,room_id:u(135),service_codes:['review_consult'],windows:[{date,start:'09:00',end:'16:00'}]}]};
 const core=createHostedCallbackCore({pool,organizationId:i.org,allowedOrigin,workforce:{issuer,audience:'workforce',jwksUrl:issuer+'/jwks',keySet:publicKey},member:{issuer,audience:'member',jwksUrl:issuer+'/jwks',keySet:publicKey},schedulePolicy:policy,now:()=>at});
 const call=async(path,token,body)=>{const result=await core.handle({method:body===undefined?'GET':'POST',url:allowedOrigin+path,headers:{...(token?{authorization:'Bearer '+token}:{}),...(body===undefined?{}:{origin:allowedOrigin,'content-type':'application/json'})},...(body===undefined?{}:{rawBody:JSON.stringify(body)})});return {status:result.status,json:JSON.parse(result.body)};};
 const a=await issue('member-a','member'),staff=await issue('manager','workforce',true),clinician=await issue('clinician','workforce',true);
 const base='/api/staff/service-requests',schedule='/api/staff/schedule',reception='/api/staff/reception';
 const created=await call('/api/member/service-requests/create',a,{service_code:'iv_wellness',callback_phone:'202-555-0101',request_id:randomUUID()});
 assert.equal(created.status,200);const id=created.json.request.id;
 assert.equal((await call(base+'/slots?id='+id+'&date='+date,staff)).status,409);
 assert.equal((await call(base+'/change',staff,{id,from_status:'new',to_status:'contacted'})).status,200);
 assert.equal((await call(base+'/slots?id='+id+'&date='+date,clinician)).status,403);
 assert.equal((await call(base+'/slots?id='+id+'&date='+date,a)).status,401);
 assert.equal((await call('/api/member/appointment-options',a)).status,404);
 assert.equal((await call(base+'/slots?id='+id+'&date=2026-12-11',staff)).json.options.slots.length,0);
 const choices=await call(base+'/slots?id='+id+'&date='+date,staff);assert.equal(choices.status,200);assert.ok(choices.json.options.slots.some(x=>x.start_at===slot&&x.resource==='pair_a'));
 const booking={id,starts_at:slot,resource:'pair_a',agreed:true};
 assert.equal((await call(base+'/book',staff,{...booking,agreed:false})).status,400);
 const [one,two]=await Promise.all([call(base+'/book',staff,booking),call(base+'/book',staff,booking)]);
 assert.equal(one.status,200);assert.equal(two.status,200);const appointment=one.json.appointment.id;assert.equal(two.json.appointment.id,appointment);
 assert.equal((await call(base+'/book',staff,{id:guest,starts_at:slot,resource:'pair_a',agreed:true})).status,409);
 const guestResult=await call(base+'/book',staff,{id:guest,starts_at:slot,resource:'pair_b',agreed:true});
 assert.equal(guestResult.status,200);const guestAppointment=guestResult.json.appointment.id;
 assert.equal(await scalar("SELECT contact_id FROM public.oa_appointments WHERE id=$1",[appointment]),i.contact);
 const options=await call(schedule+'/reschedule-slots?appointment_id='+appointment+'&date='+date,staff);assert.equal(options.status,200);
 const revision=options.json.options;
 const move={request_id:randomUUID(),appointment_id:appointment,expected_starts_at:revision.expected_starts_at,expected_resource:revision.expected_resource,expected_revision:revision.expected_revision,starts_at:next,resource:'pair_a',review_note:'customer_requested',reviewed:true,agreed:true};
 assert.equal((await call(schedule+'/reschedule',staff,{...move,review_note:'arbitrary free text'})).status,400);
 const moved=await call(schedule+'/reschedule',staff,move);assert.equal(moved.status,200);assert.equal(moved.json.appointment.revision,1);
 assert.deepEqual((await call(schedule+'/reschedule',staff,move)).json,moved.json);
 assert.equal((await call(schedule+'/reschedule',staff,{...move,request_id:randomUUID(),starts_at:third})).status,409);
 assert.equal((await call(base+'/book',staff,booking)).json.appointment.starts_at,next);
 assert.equal((await call(reception+'/arrive',staff,{appointment_id:appointment,scan_id:null,reviewed:true})).status,400);
 await q("INSERT INTO oa_private.checkin_credentials(id,organization_id,member_id,token_hash,session_hash,issued_at,expires_at,consumed_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",[credential,i.org,member,'a'.repeat(64),Buffer.alloc(32),new Date(at-10000),new Date(at+30000),new Date(at)]);
 await q("INSERT INTO oa_private.checkin_scans(id,organization_id,member_id,credential_id,scanned_by,scanned_at) VALUES($1,$2,$3,$4,$5,$6)",[scan,i.org,member,credential,i.ma,new Date(at)]);
 const desk=await call(reception,staff);assert.equal(desk.status,200);assert.equal(desk.json.reception.unlinked[0].candidates[0].appointment_id,appointment);
 const arrived=await call(reception+'/arrive',staff,{appointment_id:appointment,scan_id:scan,reviewed:true});assert.equal(arrived.status,200);
 assert.deepEqual((await call(reception+'/arrive',staff,{appointment_id:appointment,scan_id:scan,reviewed:true})).json,arrived.json);
 assert.equal((await call(reception+'/arrive',staff,{appointment_id:guestAppointment,scan_id:scan,reviewed:true})).status,400);
 assert.equal((await call(reception+'/arrive',staff,{appointment_id:guestAppointment,scan_id:null,reviewed:true})).status,200);
 assert.equal((await call(schedule+'/reschedule-slots?appointment_id='+appointment+'&date='+date,staff)).status,409);
 assert.equal((await call(schedule+'/change',staff,{appointment_id:guestAppointment,from_status:'confirmed',to_status:'cancelled',resource:null})).status,409);
 const listing=await call(schedule+'?date='+date,staff);assert.equal(listing.status,200);assert.equal(listing.json.schedule.records.find(x=>x.id===appointment).reschedule_revision,1);
 assert.equal(await scalar('SELECT count(*)::int FROM oa_private.appointment_arrivals'),2);
 assert.equal(await scalar('SELECT count(*)::int FROM oa_private.schedule_actions'),1);
 assert.equal(await scalar('SELECT count(*)::int FROM orange_app.payment_events'),0);
 for(const sql of ['SELECT * FROM oa_private.checkin_credentials','SELECT * FROM oa_private.checkin_scans','DELETE FROM oa_private.schedule_actions','UPDATE oa_private.appointment_arrivals SET recorded_at=now()','SELECT * FROM public.oa_payments'])await assert.rejects(()=>run(sql),{code:'42501'});
 for(const role of ['anon','authenticated'])await assert.rejects(()=>db.asBrowserRole(role,query=>query('SELECT * FROM oa_private.appointment_arrivals')),{code:'42501'});
});

test('hosted QR issuance and consumption uses authoritative sessions and isolated role, then links reception arrival',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-checkin-candidate'});t.after(()=>db.close());
 const q=db.query,scalar=async(sql,p=[])=>Object.values((await q(sql,p)).rows[0])[0];
 const issuer='https://identity.example.invalid',allowedOrigin='https://clinic.example.invalid',memberId=u(180),sid='synthetic-session-a';
 const {publicKey,privateKey}=await generateKeyPair('RS256');let at=Date.now();
 const issue=(subject,audience,mfa=false,sessionId)=>new SignJWT({amr:mfa?['pwd','mfa']:['pwd'],...(sessionId?{sid:sessionId}:{})}).setProtectedHeader({alg:'RS256'}).setSubject(subject).setIssuer(issuer).setAudience(audience).setIssuedAt().setExpirationTime('10m').sign(privateKey);
 await q("INSERT INTO public.oa_organizations(id,name) VALUES($1,'Demo clinic'),($2,'Other clinic')",[i.org,i.other]);
 await q("INSERT INTO public.oa_contacts(id,organization_id,display_name) VALUES($1,$2,'Demo member')",[i.contact,i.org]);
 await q("INSERT INTO orange_app.members(id,auth_subject,display_name,status) VALUES($1,'member','Demo member','active')",[memberId]);
 await q("INSERT INTO oa_private.member_business_links(organization_id,member_id,contact_id,issuer,active) VALUES($1,$2,$3,$4,true)",[i.org,memberId,i.contact,issuer]);
 for(const [id,subject,role] of [[i.owner,'owner','owner'],[i.ma,'ma','ma'],[i.clinician,'clinician','clinician']]){
  await q("INSERT INTO oa_private.workforce_identities(id,issuer,subject,active) VALUES($1,$2,$3,true)",[id,issuer,subject]);
  await q("INSERT INTO public.oa_team_members(organization_id,user_id,role) VALUES($1,$2,$3)",[i.org,id,role]);
 }
 const hash=hashHostedSession({issuer,audience:'member',subject:'member',sid});
 const tomorrow=new Date(at+300000);
 await q("INSERT INTO oa_private.checkin_sessions(organization_id,member_id,session_hash,issued_at,expires_at) VALUES($1,$2,$3,$4,$5)",[i.org,memberId,hash,new Date(at-1000),tomorrow]);
 await q("INSERT INTO public.oa_appointments(id,organization_id,contact_id,service_code,requested_at,status,assigned_to) VALUES($1,$2,$3,'consult',$4,'confirmed',$5)",[i.a1,i.org,i.contact,new Date(at),i.clinician]);
 await q("INSERT INTO oa_private.appointment_requests(organization_id,appointment_id,member_id,request_id) VALUES($1,$2,$3,gen_random_uuid())",[i.org,i.a1,memberId]);
 await q("INSERT INTO public.oa_resource_reservations(organization_id,appointment_id,provider_id,room_id,starts_at,ends_at,status) VALUES($1,$2,$3,$4,$5,$6,'confirmed')",[i.org,i.a1,i.clinician,i.room,new Date(at),new Date(at+3600000)]);
 await createPostgresTransactionRunner({pool:db.pool})(async({query})=>{
  for(const sql of hostedCallbackGrantPlan({roleName:db.runtimeRole,organizationId:i.org,includeScheduling:true}))await query(sql);
  for(const sql of hostedCheckinGrantPlan({roleName:db.checkinRole,scheduleRoleName:db.runtimeRole,organizationId:i.org}))await query(sql);
 });
 const policy={services:[{code:'consult',label:'Consultation',duration_minutes:60,callback_codes:['laser']}],resources:[{code:'room_a',label:'Provider A / Room A',provider_id:i.clinician,room_id:i.room,service_codes:['consult'],windows:[]}]};
 const core=createHostedCallbackCore({pool:db.runtimePool,checkinPool:db.checkinPool,organizationId:i.org,allowedOrigin,workforce:{issuer,audience:'workforce',jwksUrl:issuer+'/jwks',keySet:publicKey},member:{issuer,audience:'member',jwksUrl:issuer+'/jwks',keySet:publicKey},schedulePolicy:policy,now:()=>at});
 const call=async(path,token,body)=>{const res=await core.handle({method:body===undefined?'GET':'POST',url:allowedOrigin+path,headers:{...(token?{authorization:'Bearer '+token}:{}),...(body===undefined?{}:{origin:allowedOrigin,'content-type':'application/json'})},...(body===undefined?{}:{rawBody:JSON.stringify(body)})});return {status:res.status,json:JSON.parse(res.body),headers:res.headers};};
 const member=await issue('member','member',false,sid),staff=await issue('ma','workforce',true),owner=await issue('owner','workforce',true);
 const issuePath='/api/member/check-in/issue',scanPath='/api/staff/check-in/scan';
 assert.equal((await call(issuePath,await issue('member','member'),{})).status,401);
 assert.equal((await call(issuePath,await issue('member','member',false,'unknown-session'),{})).status,401);
 assert.equal((await call(issuePath,staff,{})).status,401);
 const first=await call(issuePath,member,{});assert.equal(first.status,200);assert.equal(first.headers['cache-control'],'no-store');
 assert.equal(first.json.credential.qr_matrix.length,33);
 assert.equal(Date.parse(first.json.credential.expires_at)-Date.parse(first.json.credential.issued_at),60000);
 const second=await call(issuePath,member,{});assert.equal(second.status,200);
 assert.equal((await call(scanPath,staff,{token:first.json.credential.token})).status,404);
 assert.equal((await call(scanPath,await issue('ma','workforce'),{token:second.json.credential.token})).status,401);
 const scans=await Promise.all([call(scanPath,staff,{token:second.json.credential.token}),call(scanPath,staff,{token:second.json.credential.token})]);
 assert.deepEqual(scans.map(x=>x.status).sort(),[200,404]);const scan=scans.find(x=>x.status===200).json.checkin;
 assert.equal(scan.identity_verified,false);assert.equal(scan.eligibility_verified,false);assert.equal(scan.clinical_clearance,'not_granted');assert.equal(scan.redemption,'disabled');
 const history=await call('/api/staff/check-in/history',staff);assert.equal(history.status,200);assert.equal(history.json.records.length,1);
 assert.equal((await call('/api/staff/check-in/history',owner)).json.records.length,0);
 const desk=await call('/api/staff/reception',owner);assert.equal(desk.status,200);assert.equal(desk.json.reception.unlinked[0].id,scan.id);
 assert.equal((await call('/api/staff/reception/arrive',owner,{appointment_id:i.a1,scan_id:scan.id,reviewed:true})).status,200);
 const third=await call(issuePath,member,{});assert.equal(third.status,200);at+=61000;
 assert.equal((await call(scanPath,staff,{token:third.json.credential.token})).status,404);
 const fourth=await call(issuePath,member,{});assert.equal(fourth.status,200);
 await q('UPDATE oa_private.checkin_sessions SET revoked_at=$4 WHERE organization_id=$1 AND member_id=$2 AND session_hash=$3',[i.org,memberId,hash,new Date(at)]);
 assert.equal((await call(scanPath,staff,{token:fourth.json.credential.token})).status,404);
 assert.equal((await call(issuePath,member,{})).status,401);
 await assert.rejects(()=>q('UPDATE oa_private.checkin_sessions SET revoked_at=NULL WHERE member_id=$1',[memberId]));
 assert.equal(await scalar('SELECT count(*)::int FROM oa_private.checkin_scans'),1);
 assert.equal(await scalar('SELECT count(*)::int FROM oa_private.appointment_arrivals'),1);
 assert.equal(await scalar('SELECT count(*)::int FROM orange_app.payment_events'),0);
 assert.equal((await call('/api/demo-station/check-in',null,{token:second.json.credential.token})).status,404);
 const defaultSchedule=await call('/api/staff/schedule',owner);assert.equal(defaultSchedule.status,200);assert.equal(defaultSchedule.json.schedule.date,businessLocalTime(at).slice(0,10));assert.ok(defaultSchedule.json.schedule.review_reasons.includes('customer_requested'));
 for(const sql of ['SELECT * FROM oa_private.checkin_sessions','SELECT * FROM oa_private.checkin_credentials','SELECT * FROM oa_private.checkin_scans'])await assert.rejects(()=>db.runtimePool.query(sql),{code:'42501'});
 for(const sql of ['UPDATE oa_private.checkin_sessions SET revoked_at=NULL','DELETE FROM oa_private.checkin_scans','SELECT * FROM public.oa_appointments','SELECT * FROM orange_app.orders','SELECT * FROM public.oa_payments'])await assert.rejects(()=>db.checkinPool.query(sql),{code:'42501'});
 for(const role of ['anon','authenticated'])await assert.rejects(()=>db.asBrowserRole(role,query=>query('SELECT * FROM oa_private.checkin_sessions')),{code:'42501'});
});

test('hosted canonical membership and order history is quantity-aware, scoped and read-only',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-membership-candidate'});t.after(()=>db.close());
 const q=db.query,scalar=async(sql,p=[])=>Object.values((await q(sql,p)).rows[0])[0],at=Date.now(),issuer='https://identity.example.invalid',allowedOrigin='https://clinic.example.invalid';
 const {publicKey,privateKey}=await generateKeyPair('RS256');
 const issue=(sub,aud,mfa=false,sid)=>new SignJWT({amr:mfa?['pwd','mfa']:['pwd'],...(sid?{sid}:{}),role:'owner',organization_id:i.other}).setProtectedHeader({alg:'RS256'}).setSubject(sub).setIssuer(issuer).setAudience(aud).setIssuedAt().setExpirationTime('10m').sign(privateKey);
 const a=u(201),b=u(202),other=u(203),contactB=u(204),subscription=u(205),incomplete=u(206),catalog=u(207),retail=u(208),order=u(209),item=u(210),grant=u(211),purchaseGrant=u(212),otherOrder=u(213),otherSub=u(214),refundOrder=u(215),refundItem=u(216),refundGrant=u(217);
 await q("INSERT INTO public.oa_organizations(id,name) VALUES($1,'Demo A'),($2,'Demo B')",[i.org,i.other]);
 await q("INSERT INTO public.oa_contacts(id,organization_id,display_name) VALUES($1,$2,'Member A'),($3,$2,'Member B'),($4,$5,'Other member')",[i.contact,i.org,contactB,i.otherContact,i.other]);
 for(const [id,subject,org,contact] of [[a,'a',i.org,i.contact],[b,'b',i.org,contactB],[other,'other',i.other,i.otherContact]]){
  await q("INSERT INTO orange_app.members(id,auth_subject,display_name,status) VALUES($1,$2,$2,'active')",[id,subject]);
  await q("INSERT INTO oa_private.member_business_links(organization_id,member_id,contact_id,issuer,active) VALUES($1,$2,$3,$4,true)",[org,id,contact,issuer]);
  await q("INSERT INTO oa_private.checkin_sessions(organization_id,member_id,session_hash,issued_at,expires_at) VALUES($1,$2,$3,$4,$5)",[org,id,hashHostedSession({issuer,audience:'member',subject,sid:'session-'+subject}),new Date(at-1000),new Date(at+300000)]);
 }
 for(const [id,subject,role] of [[i.owner,'owner','owner'],[i.ma,'manager','manager']]){
  await q("INSERT INTO oa_private.workforce_identities(id,issuer,subject,active) VALUES($1,$2,$3,true)",[id,issuer,subject]);
  await q("INSERT INTO public.oa_team_members(organization_id,user_id,role) VALUES($1,$2,$3)",[i.org,id,role]);
 }
 await q("INSERT INTO orange_app.memberships(id,member_id,plan_code,status,period_start,period_end,processor_subscription_id) VALUES($1,$2,'wellness','active',$3,$4,'sub_demo_not_exposed'),($5,$2,'elite','paused',NULL,NULL,NULL),($6,$7,'performance','active',$3,$4,NULL)",[subscription,a,new Date(at-86400000),new Date(at+86400000),incomplete,otherSub,other]);
 await q("INSERT INTO orange_app.catalog_items(id,sku,name,kind,price_cents) VALUES($1,'demo-iv','Demo IV','service',5000),($2,'demo-retail','Demo skincare','retail',2000)",[catalog,retail]);
 await q("INSERT INTO orange_app.orders(id,member_id,status,total_cents,processor_checkout_id) VALUES($1,$2,'paid',17000,'cs_test_demo_not_exposed'),($3,$4,'pending',2000,NULL),($5,$2,'paid',5000,'cs_test_demo_refund')",[order,a,otherOrder,other,refundOrder]);
 await q("INSERT INTO orange_app.order_items(id,order_id,catalog_item_id,quantity,unit_price_cents) VALUES($1,$2,$3,3,5000),($4,$2,$5,1,2000),($6,$7,$5,1,2000),($8,$9,$3,1,5000)",[item,order,catalog,u(218),retail,u(219),otherOrder,refundItem,refundOrder]);
 await q("INSERT INTO orange_app.payment_events(processor,event_id,event_type,order_id) VALUES('stripe','evt_demo_hidden','checkout.session.completed',$1),('stripe','evt_demo_refund','checkout.session.completed',$2)",[order,refundOrder]);
 await q("INSERT INTO orange_app.benefit_grants(id,member_id,membership_id,quantity,created_at,expires_at) VALUES($1,$2,$3,5,$4,$5)",[grant,a,subscription,new Date(at-10*86400000),new Date(at-86400000)]);
 await q("INSERT INTO orange_app.benefit_grants(id,member_id,order_item_id,catalog_item_id,quantity,created_at) VALUES($1,$2,$3,$4,3,$5),($6,$2,$7,$4,1,$5)",[purchaseGrant,a,item,catalog,new Date(at-86400000),refundGrant,refundItem]);
 await q("UPDATE orange_app.orders SET status='refunded' WHERE id=$1",[refundOrder]);
 await q("INSERT INTO orange_app.redemptions(member_id,grant_id,quantity,status,staff_subject) VALUES($1,$2,2,'completed','demo-staff-hidden'),($1,$2,1,'reversed','demo-staff-hidden')",[a,grant]);
 await q("INSERT INTO public.oa_invoices(id,organization_id,contact_id,status,total_cents,balance_cents) VALUES($1,$2,$3,'issued',5000,5000),($4,$2,$3,'draft',4000,4000)",[i.invoice,i.org,i.contact,u(220)]);
 await createPostgresTransactionRunner({pool:db.pool})(async({query})=>{
  for(const sql of hostedCallbackGrantPlan({roleName:db.runtimeRole,organizationId:i.org}))await query(sql);
  for(const sql of hostedMemberHistoryGrantPlan({roleName:db.historyRole,organizationId:i.org}))await query(sql);
 });
 const core=createHostedCallbackCore({pool:db.runtimePool,historyPool:db.historyPool,organizationId:i.org,allowedOrigin,workforce:{issuer,audience:'workforce',jwksUrl:issuer+'/jwks',keySet:publicKey},member:{issuer,audience:'member',jwksUrl:issuer+'/jwks',keySet:publicKey},now:()=>at});
 const call=async(path,token,method='GET')=>{const res=await core.handle({method,url:allowedOrigin+path,headers:token?{authorization:'Bearer '+token}:{}});return {status:res.status,headers:res.headers,json:JSON.parse(res.body)};};
 const memberA=await issue('a','member',false,'session-a'),memberB=await issue('b','member',false,'session-b'),owner=await issue('owner','workforce',true),manager=await issue('manager','workforce',true);
 const dashboard='/api/member/dashboard',review='/api/owner/membership-review';
 assert.equal((await call(dashboard,await issue('a','member'))).status,401);
 assert.equal((await call(dashboard,await issue('a','member',false,'missing'))).status,401);
 assert.equal((await call(dashboard,await issue('other','member',false,'session-other'))).status,401);
 assert.equal((await call(dashboard+'?member_id='+b,memberA)).status,400);
 assert.equal((await call(review,manager)).status,403);
 assert.equal((await call(review,memberA)).status,401);
 const response=await call(dashboard,memberA);assert.equal(response.status,200);assert.equal(response.headers['cache-control'],'no-store');
 const d=response.json.dashboard;
 assert.equal(d.available_credits,0);assert.equal(d.expirationApproved,false);assert.equal(d.recorded_unused_quantity,7);assert.equal(d.recorded_paid_order_unused_quantity,3);
 const membership=d.grants.find(g=>g.id===grant);assert.equal(membership.used,2);assert.equal(membership.reversed,1);assert.equal(membership.remaining,3);assert.equal(membership.expiry_passed,true);assert.equal(membership.expired,false);
 assert.equal(d.grants.find(g=>g.id===purchaseGrant).proposed_expiry,null);
 assert.equal(d.grants.find(g=>g.id===refundGrant).payment_state,'refund_review');
 assert.equal(d.subscriptions.find(s=>s.id===subscription).payment_verified,false);assert.equal(d.subscriptions.find(s=>s.id===incomplete).period_review,true);
 assert.equal(d.orders.length,2);assert.equal(d.orders.find(o=>o.id===order).lines.find(l=>l.kind==='retail').quantity,1);assert.equal(d.invoices.length,1);
 const raw=JSON.stringify(d);for(const hidden of ['sub_demo_not_exposed','cs_test_demo_not_exposed','evt_demo_hidden','demo-staff-hidden','session-a'])assert.ok(!raw.includes(hidden));
 assert.equal((await call(dashboard,memberB)).json.dashboard.grants.length,0);
 const admin=await call(review,owner);assert.equal(admin.status,200);assert.equal(admin.json.review.records.length,2);
 assert.equal(admin.json.review.records.find(r=>r.member_id===a).recorded_unused_quantity,7);
 assert.equal((await call(dashboard,memberA,'POST')).status,405);
 assert.equal((await call('/api/member/redeem',memberA,'POST')).status,404);
 const scope=(await db.historyPool.query('SELECT count(*)::int AS n FROM oa_private.history_orders WHERE organization_id=$1',[i.other])).rows[0].n;assert.equal(scope,0);
 for(const sql of ['SELECT * FROM orange_app.orders','SELECT * FROM orange_app.benefit_grants','SELECT * FROM oa_private.checkin_credentials','SELECT * FROM oa_private.checkin_sessions','SELECT * FROM public.oa_payments'])await assert.rejects(()=>db.historyPool.query(sql),{code:'42501'});
 // Joined history views are structurally non-updatable. Prove both ACL denial and rejected SQL.
 assert.equal((await db.historyPool.query("SELECT has_table_privilege(current_user,'oa_private.history_subscriptions','UPDATE') AS allowed")).rows[0].allowed,false);
 await assert.rejects(()=>db.historyPool.query("UPDATE oa_private.history_subscriptions SET state='active'"),error=>['42501','55000'].includes(error?.code));
 for(const role of ['anon','authenticated'])await assert.rejects(()=>db.asBrowserRole(role,query=>query('SELECT * FROM oa_private.history_grants')),{code:'42501'});
 await q('UPDATE oa_private.checkin_sessions SET revoked_at=$3 WHERE organization_id=$1 AND member_id=$2',[i.org,a,new Date(at)]);
 assert.equal((await call(dashboard,memberA)).status,401);
 // Both historical entrypoints fail closed even for the schema owner.
 const before=(await q('SELECT id,quantity,expires_at FROM orange_app.benefit_grants ORDER BY id')).rows;
 for(const id of [grant,purchaseGrant,refundGrant]){
  await assert.rejects(()=>q('SELECT orange_app.redeem_credit($1,$2,1,$3)',[id,a,'demo-staff-hidden']),{code:'42501'});
  await assert.rejects(()=>q('SELECT orange_app.redeem_credit_v2($1,$2,1,$3,$4)',[id,a,'demo-staff-hidden','synthetic_no_redemption']),{code:'42501'});
 }
 assert.deepEqual((await q('SELECT id,quantity,expires_at FROM orange_app.benefit_grants ORDER BY id')).rows,before);
 assert.equal(await scalar('SELECT count(*)::int FROM orange_app.benefit_grants'),3);
 assert.equal(await scalar('SELECT count(*)::int FROM orange_app.redemptions'),2);
});

test('hosted retail canonical paid invoice/order linkage, guest pickup and restricted stock movement',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-retail-candidate'});t.after(()=>db.close());
 const q=db.query,scalar=async(sql,p=[])=>Object.values((await q(sql,p)).rows[0])[0];
 const issuer='https://identity.example.invalid',allowedOrigin='https://clinic.example.invalid',sku='neocutis_bio_serum_firm_30ml';
 const {publicKey,privateKey}=await generateKeyPair('RS256');
 const issue=(sub,aud='workforce',mfa=true)=>new SignJWT({amr:mfa?['pwd','mfa']:['pwd'],role:'owner',organization_id:i.other}).setProtectedHeader({alg:'RS256'}).setSubject(sub).setIssuer(issuer).setAudience(aud).setIssuedAt().setExpirationTime('10m').sign(privateKey);
 const member=u(250),catalog=u(251),order=u(252),guestContact=u(253),guestInvoice=u(254),shortInvoice=u(255),refundInvoice=u(256),unpaidInvoice=u(257);
 await q("INSERT INTO public.oa_organizations(id,name) VALUES($1,'Demo clinic'),($2,'Other clinic')",[i.org,i.other]);
 await q("INSERT INTO public.oa_contacts(id,organization_id,display_name,email) VALUES($1,$2,'Demo member','same@example.invalid'),($3,$2,'Demo guest','same@example.invalid'),($4,$5,'Other guest','other@example.invalid')",[i.contact,i.org,guestContact,i.otherContact,i.other]);
 await q("INSERT INTO orange_app.members(id,auth_subject,display_name) VALUES($1,'member','Demo member')",[member]);
 await q("INSERT INTO oa_private.member_business_links(organization_id,member_id,contact_id,issuer,active) VALUES($1,$2,$3,$4,true)",[i.org,member,i.contact,issuer]);
 for(const [id,subject,org,role] of [[i.owner,'owner',i.org,'owner'],[i.ma,'manager',i.org,'manager'],[i.clinician,'clinician',i.org,'clinician'],[i.otherOwner,'other',i.other,'owner']]){
  await q('INSERT INTO oa_private.workforce_identities(id,issuer,subject,active) VALUES($1,$2,$3,true)',[id,issuer,subject]);
  await q('INSERT INTO public.oa_team_members(organization_id,user_id,role) VALUES($1,$2,$3)',[org,id,role]);
 }
 await q("INSERT INTO orange_app.catalog_items(id,sku,name,kind,price_cents) VALUES($1,$2,'Demo skincare','retail',29000)",[catalog,sku]);
 await q("INSERT INTO orange_app.orders(id,member_id,status,total_cents,processor_checkout_id) VALUES($1,$2,'paid',58000,'cs_test_demo_retail')",[order,member]);
 await q('INSERT INTO orange_app.order_items(order_id,catalog_item_id,quantity,unit_price_cents) VALUES($1,$2,2,29000)',[order,catalog]);
 await q("INSERT INTO orange_app.payment_events(processor,event_id,event_type,order_id) VALUES('stripe','evt_demo_retail','checkout.session.completed',$1)",[order]);
 for(const [invoice,org,contact,quantity,paid] of [[i.invoice,i.org,i.contact,2,true],[guestInvoice,i.org,guestContact,1,true],[shortInvoice,i.org,guestContact,3,true],[refundInvoice,i.org,guestContact,1,true],[unpaidInvoice,i.org,guestContact,1,false],[i.otherInvoice,i.other,i.otherContact,1,true]]){
  await q('INSERT INTO public.oa_invoices(id,organization_id,contact_id,status,total_cents,balance_cents) VALUES($1,$2,$3,$4,$5,$6)',[invoice,org,contact,paid?'paid':'issued',quantity*29000,paid?0:quantity*29000]);
  await q('INSERT INTO public.oa_invoice_lines(organization_id,invoice_id,line_number,service_code,description,quantity,unit_price_cents,total_cents) VALUES($1,$2,1,$3,$4,$5,29000,$6)',[org,invoice,sku,'Demo skincare',quantity,quantity*29000]);
  if(paid)await q("INSERT INTO public.oa_payments(organization_id,invoice_id,amount_cents,method,status) VALUES($1,$2,$3,'cash','succeeded')",[org,invoice,quantity*29000]);
 }
 await createPostgresTransactionRunner({pool:db.pool})(async({query})=>{
  for(const sql of hostedCallbackGrantPlan({roleName:db.runtimeRole,organizationId:i.org}))await query(sql);
  for(const sql of hostedRetailGrantPlan({roleName:db.retailRole,organizationId:i.org}))await query(sql);
 });
 const core=createHostedCallbackCore({pool:db.runtimePool,retailPool:db.retailPool,organizationId:i.org,allowedOrigin,workforce:{issuer,audience:'workforce',jwksUrl:issuer+'/jwks',keySet:publicKey},member:{issuer,audience:'member',jwksUrl:issuer+'/jwks',keySet:publicKey}});
 const call=async(path,token,body)=>{const res=await core.handle({method:body===undefined?'GET':'POST',url:allowedOrigin+path,headers:{...(token?{authorization:'Bearer '+token}:{}),...(body===undefined?{}:{origin:allowedOrigin,'content-type':'application/json'})},...(body===undefined?{}:{rawBody:JSON.stringify(body)})});return {status:res.status,json:JSON.parse(res.body),headers:res.headers};};
 const owner=await issue('owner'),manager=await issue('manager'),clinician=await issue('clinician'),memberToken=await issue('member','member',false),other=await issue('other');
 const o='/api/owner/retail/',s='/api/staff/retail/';
 const receipt={sku,quantity:4,request_id:randomUUID(),unit_cost_cents:10000};
 assert.equal((await call(o+'stock',manager)).status,403);
 assert.equal((await call(o+'receive',manager,receipt)).status,403);
 const first=await call(o+'receive',owner,receipt);assert.equal(first.status,200);
 assert.deepEqual((await call(o+'receive',owner,receipt)).json,first.json);
 assert.equal((await call(o+'receive',owner,{...receipt,quantity:5})).status,409);
 assert.equal((await call(s+'pickups',clinician)).status,403);
 assert.equal((await call(s+'pickups',memberToken)).status,401);
 assert.equal((await call(s+'pickups',other)).status,401);
 const registered={invoice_id:i.invoice,order_id:order,reviewed:true};
 assert.equal((await call(o+'admit',owner,{...registered,order_id:null})).status,409);
 assert.equal((await call(o+'admit',owner,{invoice_id:i.otherInvoice,order_id:null,reviewed:true})).status,409);
 assert.equal((await call(o+'admit',owner,{invoice_id:unpaidInvoice,order_id:null,reviewed:true})).status,409);
 assert.equal((await call(o+'admit',manager,registered)).status,403);
 const admitted=await Promise.all([call(o+'admit',owner,registered),call(o+'admit',owner,registered)]);assert.deepEqual(admitted.map(x=>x.status),[200,200]);
 assert.equal((await call(o+'admit',owner,{invoice_id:shortInvoice,order_id:null,reviewed:true})).status,409);
 assert.equal((await call(o+'admit',owner,{invoice_id:guestInvoice,order_id:null,reviewed:true})).status,200);
 assert.equal((await call(o+'admit',owner,{invoice_id:refundInvoice,order_id:null,reviewed:true})).status,200);
 const stock=await call(o+'stock',owner);assert.equal(stock.status,200);assert.equal(stock.json.stock.records[0].available,0);
 const queue=await call(s+'pickups',manager);assert.equal(queue.status,200);assert.equal(queue.headers['cache-control'],'no-store');assert.equal(queue.json.pickups.records.length,3);
 assert.ok(queue.json.pickups.records.some(x=>x.source==='guest'&&x.customer_label==='Demo guest'));
 assert.ok(queue.json.pickups.records.some(x=>x.source==='registered'&&x.customer_label==='Demo member'));
 for(const hidden of ['same@example.invalid','cs_test_demo_retail','evt_demo_retail','58000'])assert.ok(!JSON.stringify(queue.json).includes(hidden));
 await q("UPDATE public.oa_invoices SET status='refunded' WHERE id=$1",[refundInvoice]);
 assert.equal((await call(s+'handoff',manager,{invoice_id:refundInvoice,reviewed:true})).status,409);
 assert.equal((await call(s+'handoff',manager,{invoice_id:i.invoice,reviewed:false})).status,400);
 const handed=await Promise.all([call(s+'handoff',manager,{invoice_id:i.invoice,reviewed:true}),call(s+'handoff',manager,{invoice_id:i.invoice,reviewed:true})]);assert.deepEqual(handed.map(x=>x.status),[200,200]);
 assert.equal((await call(s+'handoff',manager,{invoice_id:guestInvoice,reviewed:true})).status,200);
 const final=await call(o+'stock',owner);assert.equal(final.json.stock.records[0].on_hand,1);assert.equal(final.json.stock.records[0].reserved,1);
 assert.equal((await call(s+'pickups?invoice_id='+i.invoice,manager)).json.pickups.records[0].status,'fulfilled');
 assert.equal((await call(s+'pickups?invoice_id='+refundInvoice,manager)).json.pickups.records[0].status,'settlement_review');
 assert.equal(await scalar('SELECT count(*)::int FROM oa_private.retail_stock_receipts'),1);
 assert.equal(await scalar('SELECT count(*)::int FROM oa_private.retail_handoffs'),2);
 assert.equal(await scalar('SELECT count(*)::int FROM public.oa_inventory_movements'),3);
 assert.equal(await scalar('SELECT count(*)::int FROM orange_app.members'),1);
 assert.equal(await scalar('SELECT count(*)::int FROM orange_app.payment_events'),1);
 for(const sql of ['SELECT * FROM public.oa_payments','SELECT * FROM orange_app.orders','SELECT * FROM oa_private.checkin_credentials','DELETE FROM oa_private.retail_pickups','UPDATE public.oa_inventory_movements SET quantity_delta=100','UPDATE oa_private.retail_handoffs SET fulfilled_at=now()'])await assert.rejects(()=>db.retailPool.query(sql),{code:'42501'});
 assert.equal((await db.retailPool.query('SELECT oa_private.lock_retail_settlement($1,NULL) AS e',[i.otherInvoice])).rows[0].e,null);
 for(const role of ['anon','authenticated'])await assert.rejects(()=>db.asBrowserRole(role,query=>query('SELECT * FROM oa_private.retail_pickups')),{code:'42501'});

 // Release requires recorded complete refund evidence, not just invoice status.
 const release={invoice_id:refundInvoice,reviewed:true};
 assert.equal((await call(o+'release',manager,release)).status,403);
 assert.equal((await call(o+'release',owner,release)).status,409);
 assert.equal((await call(o+'release',owner,{invoice_id:i.invoice,reviewed:true})).status,409);
 await q("UPDATE public.oa_payments SET status='refunded' WHERE invoice_id=$1",[refundInvoice]);
 const releases=await Promise.all([call(o+'release',owner,release),call(o+'release',owner,release)]);
 assert.deepEqual(releases.map(x=>x.status),[200,200]);
 assert.equal((await call(s+'handoff',manager,release)).status,409);
 assert.equal((await call(s+'pickups?invoice_id='+refundInvoice,manager)).json.pickups.records[0].status,'released');
 assert.equal((await call(o+'stock',owner)).json.stock.records[0].available,1);
 assert.equal(await scalar('SELECT count(*)::int FROM oa_private.retail_releases'),1);
 assert.equal(await scalar('SELECT count(*)::int FROM public.oa_inventory_movements'),3);
 const returned={invoice_id:i.invoice,sku,quantity:1,disposition:'resellable',reason:'customer_return',request_id:randomUUID(),reviewed:true};
 assert.equal((await call(o+'return',manager,returned)).status,403);
 assert.equal((await call(o+'return',owner,{...returned,reason:'damaged'})).status,400);
 const ret=await call(o+'return',owner,returned);assert.equal(ret.status,200);
 assert.deepEqual((await call(o+'return',owner,returned)).json,ret.json);
 assert.equal((await call(o+'return',owner,{...returned,quantity:2})).status,409);
 const damaged={...returned,request_id:randomUUID(),disposition:'not_resellable',reason:'damaged'};
 const damage=await call(o+'return',owner,damaged);assert.equal(damage.status,200);assert.equal(damage.json.return.movement_id,null);
 assert.equal((await call(o+'return',owner,{...returned,request_id:randomUUID()})).status,409);
 assert.equal((await call(o+'stock',owner)).json.stock.records[0].on_hand,2);
 assert.equal(await scalar('SELECT count(*)::int FROM oa_private.retail_returns'),2);
 assert.equal(await scalar('SELECT sum(quantity)::int FROM oa_private.retail_return_allocations'),2);
 assert.equal((await call(o+'receive',owner,{...receipt,request_id:randomUUID(),quantity:2,unit_cost_cents:null})).status,200);
 assert.equal((await call(o+'admit',owner,{invoice_id:shortInvoice,order_id:null,reviewed:true})).status,200);
 assert.equal((await call(s+'handoff',manager,{invoice_id:shortInvoice,reviewed:true})).status,200);
 const costs=(await q('SELECT unit_cost_cents,sum(quantity)::int AS quantity FROM oa_private.retail_cost_allocations WHERE invoice_id=$1 GROUP BY unit_cost_cents ORDER BY unit_cost_cents NULLS LAST',[shortInvoice])).rows;
 assert.deepEqual(costs,[{unit_cost_cents:10000,quantity:2},{unit_cost_cents:null,quantity:1}]);
 const {createHostedRetailOperations}=await import('../lib/hosted-retail-operations.mjs');
 const retail=createHostedRetailOperations({pool:db.retailPool,organizationId:i.org});
 const actor={user_id:i.owner,organization_id:i.org,role:'owner',active:true,mfaVerified:true},day=businessLocalTime(Date.now()).slice(0,10);
 const report=await retail.reportCosts(actor,{start:day,end:day,as_of:new Date().toISOString()});
 assert.equal(report.known_fulfilled_cents,50000);assert.equal(report.known_resellable_return_cents,10000);assert.equal(report.known_net_cost_cents,40000);assert.equal(report.unknown_fulfilled_units,1);assert.equal(report.not_resellable_return_units,1);assert.equal(report.current_known_receipt_cents,40000);assert.equal(report.current_unknown_receipt_units,2);assert.equal(report.period_cost_complete,false);
 await assert.rejects(()=>retail.reportCosts({...actor,role:'manager'},{start:day,end:day,as_of:new Date().toISOString()}),e=>e.code==='FORBIDDEN');
 assert.equal((await call(o+'stock',owner)).json.stock.records[0].on_hand,1);
 assert.equal(await scalar('SELECT count(*)::int FROM public.oa_inventory_movements'),6);
 assert.equal(await scalar('SELECT count(*)::int FROM orange_app.payment_events'),1);
 for(const sql of ['DELETE FROM oa_private.retail_releases','UPDATE oa_private.retail_returns SET quantity=99','UPDATE oa_private.retail_cost_allocations SET unit_cost_cents=0','DELETE FROM oa_private.retail_return_allocations'])await assert.rejects(()=>db.retailPool.query(sql),{code:'42501'});
 for(const role of ['anon','authenticated'])await assert.rejects(()=>db.asBrowserRole(role,query=>query('SELECT * FROM oa_private.retail_cost_allocations')),{code:'42501'});

});

test('canonical hosted staff clock, corrections and standard gross preview use scoped workforce records',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-time-candidate'});t.after(()=>db.close());
 const q=db.query,scalar=async(sql,p=[])=>Object.values((await q(sql,p)).rows[0])[0],issuer='https://identity.example.invalid',allowedOrigin='https://clinic.example.invalid';let at=Date.parse('2026-12-07T16:00:00Z');
 const {publicKey,privateKey}=await generateKeyPair('RS256');
 const issue=(sub,aud='workforce',mfa=true)=>new SignJWT({amr:mfa?['pwd','mfa']:['pwd'],role:'owner',organization_id:i.other}).setProtectedHeader({alg:'RS256'}).setSubject(sub).setIssuer(issuer).setAudience(aud).setIssuedAt().setExpirationTime('10m').sign(privateKey);
 const employee=u(280),managerId=u(281),unconfigured=u(282),otherEmployee=u(283);
 await q("INSERT INTO public.oa_organizations(id,name) VALUES($1,'Demo clinic'),($2,'Other clinic')",[i.org,i.other]);
 for(const [id,subject,org,role] of [[i.owner,'owner',i.org,'owner'],[employee,'employee',i.org,'ma'],[managerId,'manager',i.org,'manager'],[unconfigured,'unconfigured',i.org,'clinician'],[otherEmployee,'other',i.other,'ma']]){
  await q('INSERT INTO oa_private.workforce_identities(id,issuer,subject,active) VALUES($1,$2,$3,true)',[id,issuer,subject]);
  await q('INSERT INTO public.oa_team_members(organization_id,user_id,role) VALUES($1,$2,$3)',[org,id,role]);
  if(id!==i.owner&&id!==unconfigured)await q("INSERT INTO oa_private.staff_time_profiles(organization_id,staff_id,workweek_policy) VALUES($1,$2,'standard_hourly_pacific_monday')",[org,id]);
 }
 await createPostgresTransactionRunner({pool:db.pool})(async({query})=>{
  for(const sql of hostedCallbackGrantPlan({roleName:db.runtimeRole,organizationId:i.org}))await query(sql);
  for(const sql of hostedStaffTimeGrantPlan({roleName:db.timeRole,organizationId:i.org}))await query(sql);
 });
 const core=createHostedCallbackCore({pool:db.runtimePool,timePool:db.timePool,organizationId:i.org,allowedOrigin,workforce:{issuer,audience:'workforce',jwksUrl:issuer+'/jwks',keySet:publicKey},member:{issuer,audience:'member',jwksUrl:issuer+'/jwks',keySet:publicKey},now:()=>at});
 const call=async(path,token,body)=>{const res=await core.handle({method:body===undefined?'GET':'POST',url:allowedOrigin+path,headers:{...(token?{authorization:'Bearer '+token}:{}),...(body===undefined?{}:{origin:allowedOrigin,'content-type':'application/json'})},...(body===undefined?{}:{rawBody:JSON.stringify(body)})});return {status:res.status,json:JSON.parse(res.body),headers:res.headers};};
 const owner=await issue('owner'),staff=await issue('employee'),manager=await issue('manager'),other=await issue('other'),unc=await issue('unconfigured');
 const s='/api/staff/time',o='/api/owner/time';
 assert.equal((await call(s,staff)).status,200);assert.equal((await call(s,unc)).status,403);assert.equal((await call(s,other)).status,401);
 assert.equal((await call(s,await issue('employee','workforce',false))).status,401);
 assert.equal((await call(o,manager)).status,403);
 const rate={staff_id:employee,request_id:randomUUID(),effective_date:'2026-12-07',hourly_cents:2000,reason:'Synthetic standard hourly rate'};
 assert.equal((await call(o+'/rate',manager,rate)).status,403);
 assert.equal((await call(o+'/rate',owner,{...rate,staff_id:otherEmployee})).status,403);
 const rated=await call(o+'/rate',owner,rate);assert.equal(rated.status,200);
 assert.deepEqual((await call(o+'/rate',owner,rate)).json,rated.json);
 const first={action:'in',request_id:randomUUID(),off_duty_reviewed:false};
 assert.equal((await call(s+'/clock',staff,{...first,action:'out'})).status,409);
 const punch=await call(s+'/clock',staff,first);assert.equal(punch.status,200);
 assert.deepEqual((await call(s+'/clock',staff,first)).json,punch.json);
 assert.equal((await call(s+'/clock',staff,{...first,action:'out'})).status,409);
 for(const [action,time] of [['rest-start','18:00'],['rest-end','18:10'],['break-start','20:00'],['break-end','20:30'],['rest-start','23:00'],['rest-end','23:10'],['out','25:30']]){
  at=Date.parse('2026-12-07T00:00:00Z')+(Number(time.split(':')[0])*60+Number(time.split(':')[1]))*60000;
  const payload={action,request_id:randomUUID(),off_duty_reviewed:action==='break-start'};
  if(action==='break-start')assert.equal((await call(s+'/clock',staff,{...payload,off_duty_reviewed:false})).status,400);
  assert.equal((await call(s+'/clock',staff,payload)).status,200,action);
 }
 const preview=s+'/week?staff_id='+employee+'&week_start=2026-12-07';
 assert.equal((await call(preview,manager)).status,403);
 const week=await call(preview,staff);assert.equal(week.status,200);assert.equal(week.headers['cache-control'],'no-store');
 assert.equal(week.json.preview.worked_minutes,540);assert.equal(week.json.preview.regular_minutes,480);assert.equal(week.json.preview.overtime_minutes,60);
 assert.equal(week.json.preview.base_and_overtime_cents,19000);assert.equal(week.json.preview.payroll_approved,false);assert.equal(week.json.preview.payroll_disbursement,false);
 const req={request_id:randomUUID(),date:'2026-12-07',kind:'other',reason:'Synthetic correction request'};
 assert.equal((await call(s+'/correction',staff,req)).status,200);
 const decision={staff_id:employee,request_id:randomUUID(),correction_id:req.request_id,decision:'rejected',note:'Reviewed synthetic request',operation:null,instant:null,start:null,end:null,original:null,replacement:null};
 assert.equal((await call(o+'/correction',owner,decision)).status,200);
 assert.equal((await call(s,staff)).json.clock.corrections[0].status,'rejected');
 assert.equal((await call(s,manager)).json.clock.events.length,0);
 assert.equal((await call(o,owner)).json.records.length,2);
 assert.equal((await call(s+'/submit',staff,{week_start:'2026-12-07',request_id:randomUUID()})).status,409);
 await q('UPDATE public.oa_team_members SET active=false WHERE organization_id=$1 AND user_id=$2',[i.org,employee]);
 assert.equal((await call(s,staff)).status,401);
 assert.equal((await call(preview,owner)).json.preview.base_and_overtime_cents,19000);
 assert.equal((await call(o,owner)).json.records.find(x=>x.staff_id===employee).access_active,false);
 assert.equal(await scalar('SELECT count(*)::int FROM oa_private.staff_time_actions'),11);
 assert.equal(await scalar('SELECT count(*)::int FROM public.oa_payments'),0);
 for(const sql of ['UPDATE oa_private.staff_time_actions SET revision=99','DELETE FROM oa_private.staff_time_actions','SELECT * FROM oa_private.staff_time_profiles','SELECT * FROM public.oa_payments','SELECT * FROM orange_app.orders','SELECT * FROM oa_private.checkin_credentials'])await assert.rejects(()=>db.timePool.query(sql),{code:'42501'});
 for(const role of ['anon','authenticated'])await assert.rejects(()=>db.asBrowserRole(role,query=>query('SELECT * FROM oa_private.staff_time_states')),{code:'42501'});

 const sheet={week_start:'2026-12-07',request_id:randomUUID()};
 // A second configured employee works an ordinary overnight shift with two effective rates.
 for(const [day,amount] of [['2026-12-07',2000],['2026-12-08',3000]])assert.equal((await call(o+'/rate',owner,{staff_id:managerId,request_id:randomUUID(),effective_date:day,hourly_cents:amount,reason:'Synthetic reviewed hourly rate'})).status,200);
 at=Date.parse('2026-12-08T07:00:00Z');
 assert.equal((await call(s+'/clock',manager,{action:'in',request_id:randomUUID(),off_duty_reviewed:false})).status,200);
 at=Date.parse('2026-12-08T09:00:00Z');
 assert.equal((await call(s+'/clock',manager,{action:'out',request_id:randomUUID(),off_duty_reviewed:false})).status,200);
 at=Date.parse('2026-12-14T16:00:00Z');
 const exportPath=o+'/export?week_start=2026-12-07';
 const managerPreview=s+'/week?staff_id='+managerId+'&week_start=2026-12-07';
 assert.equal((await call(exportPath,manager)).status,403);
 assert.equal((await call(exportPath,owner)).status,409);
 const overnight=(await call(managerPreview,manager)).json.preview;
 assert.ok(overnight.flags.includes('CROSS_MIDNIGHT_REVIEW'));
 assert.ok(overnight.overnight_candidate);
 const review={staff_id:managerId,week_start:'2026-12-07',request_id:randomUUID(),expected_review_id:null,evidence_digest:overnight.overnight_candidate.evidence_digest,review_note:'Reviewed synthetic overnight evidence',reviewed:true};
 assert.equal((await call(o+'/overnight-review',manager,review)).status,403);
 assert.equal((await call(o+'/overnight-review',owner,review)).status,200);
 const weighted=(await call(managerPreview,manager)).json.preview;
 assert.ok(weighted.flags.includes('MULTIPLE_RATE_REVIEW'));assert.ok(weighted.weighted_rate_candidate);
 assert.equal((await call(o+'/weighted-rate-review',owner,{...review,request_id:randomUUID(),evidence_digest:weighted.weighted_rate_candidate.evidence_digest,hourly_only_confirmed:true})).status,200);
 const reviewed=(await call(managerPreview,manager)).json.preview;
 assert.equal(reviewed.base_and_overtime_cents,5000);assert.equal(reviewed.worked_minutes,120);
 // Original worker is inactive, so only an explicitly reviewed delegated submission is allowed.
 const current=(await call(preview,owner)).json.preview;
 const delegated={staff_id:employee,...sheet,expected_time_digest:current.time_evidence_digest,review_note:'Reviewed synthetic offboarded hours',reviewed:true};
 assert.equal((await call(s+'/submit',staff,sheet)).status,401);
 assert.equal((await call(o+'/offboard-submit',owner,{...delegated,expected_time_digest:'a'.repeat(64)})).status,409);
 const submission=await call(o+'/offboard-submit',owner,delegated);assert.equal(submission.status,200);
 assert.deepEqual((await call(o+'/offboard-submit',owner,delegated)).json,submission.json);
 const secondSheet={week_start:sheet.week_start,request_id:randomUUID()};
 assert.equal((await call(s+'/submit',manager,secondSheet)).status,200);
 assert.equal((await call(s+'/sheets',manager)).json.records.length,1);
 const approve={id:sheet.request_id,request_id:randomUUID(),decision:'approved',note:'Reviewed synthetic premiums',meal_premium_days:1,rest_premium_days:0,reviewed:true};
 assert.equal((await call(o+'/decide',manager,approve)).status,403);
 assert.equal((await call(o+'/decide',owner,{...approve,meal_premium_days:2})).status,400);
 const approved=await call(o+'/decide',owner,approve);assert.equal(approved.status,200);assert.equal(approved.json.sheet.payroll.gross_preparation_cents,21000);
 assert.deepEqual((await call(o+'/decide',owner,approve)).json,approved.json);
 assert.equal((await call(exportPath,owner)).status,409);
 const approveManager={...approve,id:secondSheet.request_id,request_id:randomUUID(),meal_premium_days:0};
 assert.equal((await call(o+'/decide',owner,approveManager)).status,200);
 const prepared=await call(exportPath,owner);assert.equal(prepared.status,200);
 assert.equal(prepared.json.export.gross_preparation_cents,26000);assert.equal(prepared.json.export.disbursement,false);assert.ok(prepared.json.export.csv.includes(employee));assert.ok(prepared.json.export.csv.includes(managerId));
 const reopen={id:sheet.request_id,request_id:randomUUID(),note:'Reviewed correction of premium decision',reviewed:true};
 assert.equal((await call(o+'/reopen',owner,reopen)).status,200);
 assert.equal((await call(exportPath,owner)).status,409);
 assert.equal((await call(o+'/decide',owner,{...approve,id:reopen.request_id,request_id:randomUUID(),meal_premium_days:0})).status,200);
 const revised=await call(exportPath,owner);assert.equal(revised.json.export.gross_preparation_cents,24000);assert.notEqual(revised.json.export.approval_digest,prepared.json.export.approval_digest);
 const {createHostedStaffTimekeeping}=await import('../lib/hosted-staff-timekeeping.mjs');
 const time=createHostedStaffTimekeeping({pool:db.timePool,organizationId:i.org,now:()=>at});
 const laborActor={user_id:i.owner,organization_id:i.org,role:'owner',active:true,mfaVerified:true},range={start:'2026-12-07',end:'2026-12-14',as_of:new Date(at).toISOString()};
 const labor=await time.periodLabor(laborActor,range);assert.equal(labor.known_approved_gross_cents,24000);assert.equal(labor.current_approved_count,2);assert.equal(labor.stale_approved_count,0);
 await assert.rejects(()=>time.periodLabor({...laborActor,role:'manager'},range),e=>e.code==='FORBIDDEN');
 const all=(await call(s+'/sheets',owner)).json.records;
 assert.equal(all.find(x=>x.id===sheet.request_id).status,'superseded');assert.equal(all.find(x=>x.id===sheet.request_id).payroll_snapshot.gross_preparation_cents,21000);
 const changeRate={staff_id:employee,request_id:randomUUID(),effective_date:'2026-12-07',expected_rate_id:'PR-1',hourly_cents:2500,review_note:'Reviewed synthetic rate correction',reviewed:true};
 assert.equal((await call(o+'/rate-correction',owner,changeRate)).status,200);
 assert.equal((await call(exportPath,owner)).status,409);
 assert.equal((await call(s+'/sheets',owner)).json.records.find(x=>x.id===reopen.request_id).stale,true);
 const staleLabor=await time.periodLabor(laborActor,range);assert.equal(staleLabor.known_approved_gross_cents,5000);assert.equal(staleLabor.stale_approved_count,1);assert.equal(staleLabor.stale_workweeks,1);
 for(const sql of ['UPDATE oa_private.staff_weekly_sheets SET time_digest=repeat(\'a\',64)','DELETE FROM oa_private.staff_weekly_sheets','UPDATE oa_private.staff_sheet_reopens SET review_note=\'changed\''])await assert.rejects(()=>db.timePool.query(sql),{code:'42501'});
 await assert.rejects(()=>db.timePool.query("UPDATE oa_private.staff_weekly_sheets SET payroll_snapshot='{}'::jsonb WHERE id=$1",[sheet.request_id]));
 assert.equal(await scalar('SELECT count(*)::int FROM public.oa_payments'),0);

});

test('complete hosted operational candidate composes all five restricted logins and multi-role workflows',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-operational-candidate'});t.after(()=>db.close());
 const {configuration,databases,issue,memberId,sku,at,issuer}=await seedHostedOperationalFixture({db,allowedOrigin:'https://clinic.example.invalid'});
 const q=db.query,allowedOrigin=configuration.allowedOrigin;
 await assert.rejects(()=>createHostedOperationalApplication({...configuration,mode:'production'}));
 await assert.rejects(()=>createHostedOperationalApplication({...configuration,databases:{...databases,history:databases.checkin}}));
 await assert.rejects(()=>createHostedOperationalApplication({...configuration,databases:{...databases,time:{...databases.time,pool:db.pool}}}));
 const app=await createHostedOperationalApplication(configuration);
 const call=async(path,token,body,extra={})=>{
  const result=await app.handle(new Request(allowedOrigin+path,{method:body===undefined?'GET':'POST',headers:{...(token?{authorization:'Bearer '+token}:{}),...(body===undefined?{}:{origin:allowedOrigin,'content-type':'application/json'}),...extra},...(body===undefined?{}:{body:JSON.stringify(body)})}));
  return {status:result.status,json:await result.json(),headers:result.headers};
 };
 const member=await issue('member','member',false,'session-a'),owner=await issue('owner'),manager=await issue('manager'),clinician=await issue('clinician'),ma=await issue('ma');
 const callback=await call('/api/member/service-requests/create',member,{service_code:'laser',callback_phone:'202-555-0101',request_id:randomUUID()});assert.equal(callback.status,200);
 assert.equal((await call('/api/staff/service-requests?status=all',manager)).status,200);
 assert.equal((await call('/api/staff/schedule',manager)).status,200);
 const qr=await call('/api/member/check-in/issue',member,{});assert.equal(qr.status,200);
 const scan=await call('/api/staff/check-in/scan',ma,{token:qr.json.credential.token});assert.equal(scan.status,200);
 assert.equal((await call('/api/staff/reception/arrive',manager,{appointment_id:i.a1,scan_id:scan.json.checkin.id,reviewed:true})).status,200);
 assert.equal((await call('/api/member/cart',member)).status,404);assert.equal((await call('/api/member/cart/update',member,{operation:'replace',items:[],expected_revision:0})).status,404);
 const dashboard=await call('/api/member/dashboard',member);assert.equal(dashboard.status,200);assert.equal(dashboard.headers.get('cache-control'),'no-store');assert.equal(dashboard.json.dashboard.appointments[0].id,i.a1);assert.equal(dashboard.json.dashboard.available_credits,0);
 assert.equal((await call('/api/owner/membership-review',owner)).status,200);
 assert.equal((await call('/api/owner/membership-review',manager)).status,403);
 assert.equal((await call('/api/owner/retail/receive',owner,{sku,quantity:2,request_id:randomUUID(),unit_cost_cents:null})).status,200);
 assert.equal((await call('/api/owner/retail/stock',owner)).json.stock.records[0].available,2);
 assert.equal((await call('/api/staff/retail/pickups',manager)).status,200);
 assert.equal((await call('/api/staff/time/clock',clinician,{action:'in',request_id:randomUUID(),off_duty_reviewed:false})).status,200);
 assert.equal((await call('/api/staff/time',clinician)).json.clock.events.length,1);
 assert.equal((await call('/api/staff/time',ma)).json.clock.events.length,0);
 assert.equal((await call('/api/owner/time',owner)).json.records.length,3);
 assert.equal((await call('/api/owner/time',manager)).status,403);
 assert.equal((await call('/api/member/dashboard',manager)).status,401);
 assert.equal((await call('/api/member/check-in/issue',member,{}, {origin:'https://other.example.invalid'})).status,403);
 assert.equal((await call('/api/member/check-in/issue',member,{padding:'x'.repeat(5000)})).status,413);
 for(const [path,credential] of [['/api/member/redeem',member],['/api/member/appointment-options',member],['/api/member/checkout',member],['/api/payroll/disburse',owner],['/api/demo-station/check-in',ma],['/api/appointment-request',member]])assert.equal((await call(path,credential,{})).status,404);

 const sessions=new Map([['owner-fixture',owner],['member-fixture',member],['manager-fixture',manager],['clinician-fixture',clinician],['ma-fixture',ma]]);
 // Synthetic server-owned session lookup only. No production cookie or provider integration.
 const portal=await createHostedPortalApplication({mode:'review_candidate',application:app,allowedOrigin,resolveSession:async req=>sessions.get(req.headers.get('cookie')),endSession:async req=>sessions.delete(req.headers.get('cookie'))});
 const request=(path,cookie,options={})=>portal.handle(new Request(allowedOrigin+path,{...options,headers:{...(cookie?{cookie}:{}),...options.headers}}));
 assert.equal((await request('/portal')).status,401);
 const page=await request('/portal','owner-fixture');assert.equal(page.status,200);assert.ok((await page.text()).includes('data-mode="hosted-review"'));
 assert.equal((await request('/portal.mjs','owner-fixture')).status,200);
 assert.equal((await request('/api/private/session','member-fixture')).status,200);
 const memberSession=await (await request('/api/private/session','member-fixture')).json();assert.deepEqual(memberSession.workspaces,['membership','benefits','memberVisits','receipts','memberCheckin']);
 const managerSession=await (await request('/api/private/session','manager-fixture')).json();assert.ok(managerSession.workspaces.includes('schedule'));assert.ok(!managerSession.workspaces.includes('retailStock'));
 const ownerSession=await (await request('/api/private/session','owner-fixture')).json();assert.ok(ownerSession.workspaces.includes('retailStock'));assert.ok(ownerSession.workspaces.includes('staffTime'));
 assert.deepEqual((await (await request('/api/private/session','ma-fixture')).json()).workspaces,['staffCheckin','staffTime']);
 assert.equal((await request('/api/staff/time','clinician-fixture')).status,200);
 assert.equal((await request('/api/member/dashboard','member-fixture')).status,200);
 assert.equal((await request('/api/owner/retail/stock','manager-fixture')).status,403);
 assert.equal((await request('/api/demo-member/login','member-fixture',{method:'POST',headers:{origin:allowedOrigin,'content-type':'application/json'},body:'{}'})).status,404);
 assert.equal((await request('/api/private/session','owner-fixture',{headers:{authorization:'Bearer '+owner}})).status,403);
 assert.equal((await request('/api/private/logout','owner-fixture',{method:'POST',headers:{origin:'https://other.example.invalid'}})).status,403);
 assert.equal((await request('/api/private/logout','owner-fixture',{method:'POST',headers:{origin:allowedOrigin}})).status,200);
 assert.equal((await request('/portal','owner-fixture')).status,401);
 await q('UPDATE oa_private.checkin_sessions SET revoked_at=$3 WHERE organization_id=$1 AND member_id=$2',[i.org,memberId,new Date(at)]);
 assert.equal((await request('/api/member/service-requests','member-fixture')).status,401);
 assert.equal((await request('/portal','member-fixture')).status,401);
 assert.equal((await q('SELECT count(*)::int AS n FROM oa_private.appointment_arrivals')).rows[0].n,1);
 assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_payments')).rows[0].n,0);
 assert.equal((await q('SELECT count(*)::int AS n FROM orange_app.payment_events')).rows[0].n,0);
});

test('explicit disposable hosted public intake persists one canonical contact and callback through staff booking and arrival',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-operational-candidate'});t.after(()=>db.close());
 const f=await seedHostedOperationalFixture({db,allowedOrigin:'https://clinic.example.invalid',browserWindows:true,publicIntake:true});
 const q=db.query,origin=f.configuration.allowedOrigin,manager=await f.issue('manager'),member=await f.issue('member','member',false,'session-a');
 let clock=f.at;
 const app=await createHostedOperationalApplication({...f.configuration,now:()=>clock});
 const disabled=await createHostedOperationalApplication({...f.configuration,allowSyntheticPublicIntake:false});
 const form={name:'Demo Customer Hosted',email:'demo-hosted@example.invalid',phone:'202-555-0104',service:'Laser',website:''};
 async function call(path,body,token,extra={},target=app){
  const res=await target.handle(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{...(token?{authorization:'Bearer '+token}:{}),...(body===undefined?{}:{origin,'content-type':'application/json'}),...extra},...(body===undefined?{}:{body:JSON.stringify(body)})}));
  return {status:res.status,json:await res.json(),cache:res.headers.get('cache-control')};
 }
 const intake='/api/appointment-request';
 assert.equal((await call(intake,form,null,{},disabled)).status,404);
 assert.equal((await call(intake,form,null,{origin:'https://other.example.invalid'})).status,403);
 assert.equal((await call(intake,form,member)).status,403);
 assert.equal((await call(intake,{...form,medical_notes:'invented'})).status,400);
 assert.equal((await call(intake,{...form,name:'Not Synthetic'})).status,400);
 assert.equal((await call(intake,{...form,website:'bot'})).status,200);
 const held='oa_private.callback_notification_outbox';
 assert.equal((await q('SELECT count(*)::int AS n FROM '+held)).rows[0].n,0);
 // Simulate an outbox write failure after contact/request/event writes. The entire intake must roll back.
 assert.match(db.runtimeRole,/^oa_fixture_runtime_[a-f0-9]{24}$/);
 const grant='INSERT (organization_id,service_request_id,created_at) ON '+held;
 await q('REVOKE '+grant+' FROM "'+db.runtimeRole+'"');
 try{
  assert.equal((await call(intake,form)).status,500);
  assert.equal((await q('SELECT count(*)::int AS n FROM '+held)).rows[0].n,0);
  assert.equal((await q('SELECT count(*)::int AS n FROM oa_private.service_requests')).rows[0].n,0);
  assert.equal((await q('SELECT count(*)::int AS n FROM oa_private.service_request_events')).rows[0].n,0);
  assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_contacts')).rows[0].n,1);
 }finally{await q('GRANT '+grant+' TO "'+db.runtimeRole+'"');}
 const attempts=await Promise.all([call(intake,form),call(intake,form)]);
 for(const attempt of attempts)assert.deepEqual(attempt,{status:200,json:{message:'Received'},cache:'no-store'});
 const saved=(await q("SELECT r.id,r.guest_contact_id,c.display_name,c.email,c.phone FROM oa_private.service_requests r JOIN public.oa_contacts c ON c.organization_id=r.organization_id AND c.id=r.guest_contact_id WHERE r.organization_id=$1 AND r.member_id IS NULL",[f.ids.org])).rows;
 assert.equal(saved.length,1);assert.equal(saved[0].display_name,form.name);assert.equal(saved[0].email,form.email);assert.equal(saved[0].phone,form.phone);
 assert.equal((await q("SELECT count(*)::int AS n FROM public.oa_contacts WHERE organization_id=$1",[f.ids.org])).rows[0].n,2);
 assert.equal((await q("SELECT count(*)::int AS n FROM oa_private.service_request_events WHERE service_request_id=$1 AND actor_type='guest'",[saved[0].id])).rows[0].n,1);
 assert.equal((await q("SELECT count(*)::int AS n FROM orange_app.members")).rows[0].n,1);
 assert.equal((await q("SELECT count(*)::int AS n FROM public.oa_appointments WHERE organization_id=$1",[f.ids.org])).rows[0].n,1);
 assert.equal((await call('/api/staff/service-requests',undefined,member)).status,401);
 const queue=await call('/api/staff/service-requests',undefined,manager);
 assert.equal(queue.status,200);assert.equal(queue.json.requests.records.find(r=>r.id===saved[0].id)?.source,'public_guest');
 const id=saved[0].id;
 const notices=(await q('SELECT organization_id,service_request_id,notification_type,status FROM '+held)).rows;
 assert.deepEqual(notices,[{organization_id:f.ids.org,service_request_id:id,notification_type:'appointment_review_needed',status:'held'}]);
 await assert.rejects(()=>db.runtimePool.query('SELECT * FROM '+held),e=>e.code==='42501');
 await assert.rejects(()=>db.runtimePool.query('UPDATE '+held+" SET status='sent'"),e=>e.code==='42501');
 await assert.rejects(()=>db.runtimePool.query('INSERT INTO '+held+'(organization_id,service_request_id,created_at) VALUES($1,$2,now())',[f.ids.other,id]),e=>e.code==='42501');
 assert.equal((await call('/api/staff/service-requests/change',{id,from_status:'new',to_status:'contacted'},manager)).status,200);
 const slots=await call('/api/staff/service-requests/slots?id='+id+'&date='+f.bookDate,undefined,manager);
 assert.equal(slots.status,200);assert.ok(slots.json.options.slots.length>0);
 const slot=slots.json.options.slots[0];
 const booking=await call('/api/staff/service-requests/book',{id,starts_at:slot.start_at,resource:slot.resource,agreed:true},manager);
 assert.equal(booking.status,200);
 const appointment=booking.json.appointment.id;
 assert.equal((await q('SELECT contact_id FROM public.oa_appointments WHERE id=$1',[appointment])).rows[0].contact_id,saved[0].guest_contact_id);
 assert.equal((await q("SELECT count(*)::int AS n FROM public.oa_contacts WHERE organization_id=$1",[f.ids.org])).rows[0].n,2);
 clock=Date.parse(slot.start_at);
 assert.equal((await call('/api/staff/reception/arrive',{appointment_id:appointment,scan_id:null,reviewed:true},manager)).status,200);
 assert.equal((await q("SELECT count(*)::int AS n FROM oa_private.appointment_arrivals WHERE appointment_id=$1",[appointment])).rows[0].n,1);
 assert.deepEqual((await q('SELECT organization_id,service_request_id,notification_type,status FROM '+held)).rows,notices);
 assert.equal((await q("SELECT count(*)::int AS n FROM public.oa_payments")).rows[0].n,0);
 assert.equal((await q("SELECT count(*)::int AS n FROM orange_app.payment_events")).rows[0].n,0);
});

test('optional protected business registers use canonical scoped read-only records and deny nonowner finances',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-operational-candidate'});t.after(()=>db.close());
 const f=await seedHostedOperationalFixture({db,allowedOrigin:'https://clinic.example.invalid',publicIntake:true,businessRecords:true});
 const q=db.query,origin=f.configuration.allowedOrigin,org=f.ids.org,other=f.ids.other;
 await q("INSERT INTO public.oa_contacts(id,organization_id,display_name) VALUES($1,$2,'Other clinic contact')",[i.otherContact,other]);
 await q("INSERT INTO public.oa_vendors(id,organization_id,name) VALUES($1,$2,'Demo supplier'),($3,$4,'Other supplier')",[i.vendor,org,i.otherVendor,other]);
 await q("INSERT INTO public.oa_tasks(organization_id,title) VALUES($1,'Demo review task'),($2,'Other task')",[org,other]);
 await q("INSERT INTO public.oa_service_prices(organization_id,code,description,unit_price_cents,active) VALUES($1,'demo-register','Demo service',5000,false),($2,'other-register','Other price',9000,true)",[org,other]);
 await q("INSERT INTO public.oa_invoices(id,organization_id,contact_id,status,total_cents,balance_cents) VALUES($1,$2,$3,'partially_paid',10000,6000),($4,$5,$6,'issued',20000,20000)",[i.invoice,org,f.ids.contact,i.otherInvoice,other,i.otherContact]);
 await q("INSERT INTO public.oa_payments(organization_id,invoice_id,amount_cents,method,status,external_reference) VALUES($1,$2,4000,'cash','succeeded','fixture-not-exposed'),($3,$4,1000,'card','succeeded','other-not-exposed')",[org,i.invoice,other,i.otherInvoice]);
 await q("INSERT INTO public.oa_expenses(organization_id,vendor_id,category,amount_cents,incurred_on,status) VALUES($1,$2,'supplies',1234,'2026-12-10','approved'),($3,$4,'other',5555,'2026-12-10','approved')",[org,i.vendor,other,i.otherVendor]);
 const app=await createHostedOperationalApplication(f.configuration),owner=await f.issue('owner'),manager=await f.issue('manager'),clinician=await f.issue('clinician'),ma=await f.issue('ma'),member=await f.issue('member','member',false,'session-a');
 const {business,...withoutBusiness}=f.databases,disabled=await createHostedOperationalApplication({...f.configuration,databases:withoutBusiness});
 const read=async(collection,token=owner,extra='',target=app,headers={})=>{
  const res=await target.handle(new Request(origin+'/api/owner/records?collection='+collection+extra,{headers:{...(token?{authorization:'Bearer '+token}:{}),...headers}}));
  return {status:res.status,json:await res.json(),cache:res.headers.get('cache-control')};
 };
 assert.equal((await read('contacts',owner,'',disabled)).status,404);
 const intake=await app.handle(new Request(origin+'/api/appointment-request',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({name:'Demo Customer Register',email:'demo-register@example.invalid',phone:'202-555-0106',service:'Laser',website:''})}));assert.equal(intake.status,200);
 const contacts=await read('contacts',owner,'&search=register');
 assert.equal(contacts.status,200);assert.equal(contacts.cache,'no-store');assert.equal(contacts.json.records.length,1);
 const linked=(await q("SELECT guest_contact_id FROM oa_private.service_requests WHERE guest_email='demo-register@example.invalid'")).rows[0];assert.equal(contacts.json.records[0].id,linked.guest_contact_id);
 assert.equal((await read('contacts')).json.records.length,2);
 assert.deepEqual((await read('vendors')).json.records.map(x=>x.name),['Demo supplier']);
 assert.deepEqual((await read('tasks',manager)).json.records.map(x=>x.title),['Demo review task']);
 const catalog=await read('catalog');assert.equal(catalog.json.records.length,1);assert.equal(catalog.json.records[0].active,false);
 assert.deepEqual((await read('invoices')).json.records.map(x=>x.id),[i.invoice]);
 const payment=await read('payments');assert.equal(payment.json.records.length,1);assert.equal(Number(payment.json.records[0].amount_cents),4000);assert.ok(!Object.hasOwn(payment.json.records[0],'external_reference'));
 assert.equal(Number((await read('expenses')).json.records[0].amount_cents),1234);
 for(const c of ['contacts','catalog','invoices','payments','expenses','vendors'])assert.equal((await read(c,manager)).status,403);
 for(const credential of [clinician,ma])assert.equal((await read('tasks',credential)).status,403);
 assert.equal((await read('contacts',member)).status,401);assert.equal((await read('contacts',null)).status,401);
 assert.equal((await read('contacts',owner,'&organization_id='+other)).status,400);
 assert.equal((await read('contacts',owner,'&limit=101')).status,400);
 assert.equal((await read('contacts',owner,'&collection=payments')).status,400);
 assert.equal((await read('contacts',owner,'',app,{origin:'https://other.example.invalid'})).status,403);
 const post=await app.handle(new Request(origin+'/api/owner/records?collection=expenses',{method:'POST',headers:{authorization:'Bearer '+owner,origin,'content-type':'application/json'},body:'{}'}));assert.equal(post.status,405);
 assert.equal((await db.businessPool.query('SELECT count(*)::int AS n FROM public.oa_contacts WHERE organization_id=$1',[other])).rows[0].n,0);
 for(const sql of ['SELECT external_reference FROM public.oa_payments','SELECT * FROM orange_app.members','SELECT * FROM oa_private.service_requests','UPDATE public.oa_vendors SET name=\'altered\'','DELETE FROM public.oa_payments'])await assert.rejects(()=>db.businessPool.query(sql),e=>e.code==='42501');
 assert.match(db.businessRole,/^oa_fixture_business_[a-f0-9]{24}$/);
 await q('GRANT UPDATE (name) ON public.oa_vendors TO "'+db.businessRole+'"');
 try{await assert.rejects(()=>createHostedOperationalApplication(f.configuration),/read-only/);}finally{await q('REVOKE UPDATE (name) ON public.oa_vendors FROM "'+db.businessRole+'"');}
 const sessions=new Map([['owner-fixture',owner],['manager-fixture',manager]]);
 const portal=await createHostedPortalApplication({mode:'review_candidate',application:app,allowedOrigin:origin,resolveSession:async req=>sessions.get(req.headers.get('cookie')),endSession:async req=>sessions.delete(req.headers.get('cookie'))});
 const call=(path,cookie)=>portal.handle(new Request(origin+path,{headers:cookie?{cookie}:{}}));
 assert.equal((await call('/api/owner/records?collection=contacts')).status,401);
 assert.equal((await call('/api/owner/records?collection=contacts','owner-fixture')).status,200);
 assert.equal((await call('/api/owner/records?collection=payments','manager-fixture')).status,403);
 const ownerSession=await (await call('/api/private/session','owner-fixture')).json(),managerSession=await (await call('/api/private/session','manager-fixture')).json();
 assert.ok(ownerSession.workspaces.includes('businessContacts')&&ownerSession.workspaces.includes('payments'));assert.ok(managerSession.workspaces.includes('tasks')&&!managerSession.workspaces.includes('payments'));
 await q('UPDATE oa_private.workforce_identities SET active=false WHERE id=$1',[f.ids.owner]);
 assert.equal((await read('contacts')).status,401);
 assert.equal((await call('/api/owner/records?collection=contacts','owner-fixture')).status,401);
 assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_payments')).rows[0].n,2);
});

test('protected reviewed invoice and expense drafts reuse canonical transactions without payment access',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-operational-candidate'});t.after(()=>db.close());
 const f=await seedHostedOperationalFixture({db,allowedOrigin:'https://clinic.example.invalid',businessRecords:true,businessDrafts:true});
 const q=db.query,org=f.ids.org,other=f.ids.other,origin=f.configuration.allowedOrigin;
 await q("INSERT INTO public.oa_contacts(id,organization_id,display_name) VALUES($1,$2,'Other clinic contact')",[i.otherContact,other]);
 await q("INSERT INTO public.oa_vendors(id,organization_id,name) VALUES($1,$2,'Demo draft supplier'),($3,$4,'Other draft supplier')",[i.vendor,org,i.otherVendor,other]);
 await q("INSERT INTO public.oa_service_prices(organization_id,code,description,unit_price_cents,active) VALUES($1,'demo-draft','Demo draft service',5000,true),($1,'demo-inactive','Inactive',6000,false),($2,'other-draft','Other service',9000,true)",[org,other]);
 const app=await createHostedOperationalApplication(f.configuration),owner=await f.issue('owner'),manager=await f.issue('manager'),clinician=await f.issue('clinician'),member=await f.issue('member','member',false,'session-a');
 const {businessWrite,...readOnly}=f.databases,disabled=await createHostedOperationalApplication({...f.configuration,databases:readOnly});
 async function post(path,body,key=randomUUID(),token=owner,extra={},target=app){
  const res=await target.handle(new Request(origin+path,{method:'POST',headers:{origin,'content-type':'application/json','idempotency-key':key,...(token?{authorization:'Bearer '+token}:{}),...extra},body:JSON.stringify(body)}));return {status:res.status,json:await res.json(),cache:res.headers.get('cache-control')};
 }
 const expense={vendor_id:i.vendor,category:'supplies',amount_cents:1234,incurred_on:'2026-12-10',reviewed:true};
 const invoice={customer_id:f.ids.contact,currency:'USD',line_items:[{code:'demo-draft',quantity:2}],reviewed:true};
 const epath='/api/business/expenses',ipath='/api/business/invoices';
 assert.equal((await post(epath,expense,randomUUID(),owner,{},disabled)).status,404);
 for(const token of [manager,clinician])assert.equal((await post(epath,expense,randomUUID(),token)).status,403);
 for(const token of [member,null])assert.equal((await post(epath,expense,randomUUID(),token)).status,401);
 assert.equal((await post(epath,expense,randomUUID(),owner,{origin:'https://other.example.invalid'})).status,403);
 assert.equal((await post(epath,{...expense,reviewed:false})).status,400);
 assert.equal((await post(epath,{...expense,incurred_on:'2026-02-30'})).status,400);
 assert.equal((await post(epath,{...expense,vendor_id:i.otherVendor})).status,400);
 assert.equal((await post(ipath,{...invoice,customer_id:i.otherContact})).status,400);
 assert.equal((await post(ipath,{...invoice,line_items:[{code:'demo-inactive',quantity:1}]})).status,400);
 assert.equal((await post(ipath,{...invoice,line_items:[{code:'other-draft',quantity:1}]})).status,400);
 assert.equal((await post(ipath,{...invoice,line_items:[{code:'demo-draft',quantity:1,unit_price_cents:1}]})).status,400);
 const ekey=randomUUID(),attempts=await Promise.all([post(epath,expense,ekey),post(epath,expense,ekey)]);
 assert.deepEqual(attempts[0],attempts[1]);assert.equal(attempts[0].status,200);assert.equal(attempts[0].cache,'no-store');
 const e=attempts[0].json.record;assert.equal(e.status,'draft');
 assert.equal((await post(epath,{...expense,amount_cents:1235},ekey)).status,409);
 const transition=epath+'/'+e.id+'/transition';
 assert.equal((await post(transition,{to:'paid',reviewed:true})).status,400);
 assert.equal((await post(transition,{to:'approved',reviewed:true})).status,409);
 const submitKey=randomUUID(),submit=await post(transition,{to:'submitted',reviewed:true},submitKey);assert.equal(submit.status,200);
 assert.deepEqual(await post(transition,{to:'submitted',reviewed:true},submitKey),submit);
 assert.equal((await post(transition,{to:'rejected',reviewed:true})).json.record.status,'rejected');
 assert.equal((await post(transition,{to:'draft',reviewed:true})).json.record.status,'draft');
 assert.equal((await post(transition,{to:'submitted',reviewed:true})).json.record.status,'submitted');
 assert.equal((await post(transition,{to:'approved',reviewed:true})).json.record.status,'approved');
 const ikey=randomUUID(),draft=await post(ipath,invoice,ikey);assert.equal(draft.status,200);assert.equal(draft.json.record.total_cents,10000);assert.deepEqual(await post(ipath,invoice,ikey),draft);
 const id=draft.json.record.id;assert.equal((await post(ipath+'/'+id+'/transition',{to:'issued',reviewed:true})).status,404);
 const lines=(await q('SELECT quantity,unit_price_cents,total_cents FROM public.oa_invoice_lines WHERE invoice_id=$1',[id])).rows;
 assert.equal(lines.length,1);assert.equal(lines[0].quantity,2);assert.equal(Number(lines[0].unit_price_cents),5000);assert.equal(Number(lines[0].total_cents),10000);
 const records=await app.handle(new Request(origin+'/api/owner/records?collection=expenses',{headers:{authorization:'Bearer '+owner}}));assert.equal(records.status,200);assert.equal((await records.json()).records[0].status,'approved');
 assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_expenses')).rows[0].n,1);
 assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_invoices')).rows[0].n,1);
 assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_audit_events WHERE entity_type IN (\'expense\',\'invoice\')')).rows[0].n,7);
 assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_idempotency_keys')).rows[0].n,7);
 for(const sql of ["INSERT INTO public.oa_payments(organization_id,invoice_id,amount_cents,method,status) VALUES(gen_random_uuid(),gen_random_uuid(),1,'cash','succeeded')","UPDATE public.oa_service_prices SET unit_price_cents=1","UPDATE public.oa_invoices SET status='paid'","DELETE FROM public.oa_expenses"])await assert.rejects(()=>db.businessWritePool.query(sql),e=>e.code==='42501');
 assert.match(db.businessWriteRole,/^oa_fixture_businesswrite_[a-f0-9]{24}$/);
 const grant='INSERT (organization_id,actor_id,entity_type,entity_id,action) ON public.oa_audit_events';
 await q('REVOKE '+grant+' FROM "'+db.businessWriteRole+'"');
 try{assert.equal((await post(epath,{...expense,amount_cents:999})).status,500);}finally{await q('GRANT '+grant+' TO "'+db.businessWriteRole+'"');}
 assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_expenses')).rows[0].n,1);
 assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_idempotency_keys')).rows[0].n,7);
 const sessions=new Map([['owner-fixture',owner],['manager-fixture',manager]]);
 const portal=await createHostedPortalApplication({mode:'review_candidate',application:app,allowedOrigin:origin,resolveSession:async req=>sessions.get(req.headers.get('cookie')),endSession:async req=>sessions.delete(req.headers.get('cookie'))});
 const ppost=async(cookie,body)=>portal.handle(new Request(origin+epath,{method:'POST',headers:{origin,'content-type':'application/json','idempotency-key':randomUUID(),...(cookie?{cookie}:{})},body:JSON.stringify(body)}));
 assert.equal((await ppost(null,expense)).status,401);assert.equal((await ppost('manager-fixture',expense)).status,403);
 const ownerSession=await (await portal.handle(new Request(origin+'/api/private/session',{headers:{cookie:'owner-fixture'}}))).json();
 assert.equal(ownerSession.businessDraftsEnabled,true);
 assert.equal((await ppost('owner-fixture',{...expense,amount_cents:222})).status,200);
 await q('GRANT UPDATE (unit_price_cents) ON public.oa_service_prices TO "'+db.businessWriteRole+'"');
 try{await assert.rejects(()=>createHostedOperationalApplication(f.configuration),/excessive mutation/);}finally{await q('REVOKE UPDATE (unit_price_cents) ON public.oa_service_prices FROM "'+db.businessWriteRole+'"');}
 await q('UPDATE oa_private.workforce_identities SET active=false WHERE id=$1',[f.ids.owner]);assert.equal((await post(epath,expense)).status,401);
 assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_payments')).rows[0].n,0);
 assert.equal((await q('SELECT count(*)::int AS n FROM orange_app.payment_events')).rows[0].n,0);
});

test('canonical vendor and task operations preserve reviewed evidence, permissions and atomic replay',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-operational-candidate'});t.after(()=>db.close());
 const f=await seedHostedOperationalFixture({db,allowedOrigin:'https://clinic.example.invalid',businessRecords:true,businessDrafts:true});
 const q=db.query,org=f.ids.org,other=f.ids.other,origin=f.configuration.allowedOrigin;
 const otherTask=randomUUID(),otherAssignee=randomUUID();
 await q("INSERT INTO public.oa_tasks(id,organization_id,title) VALUES($1,$2,'Demo: Other clinic task')",[otherTask,other]);
 await q("INSERT INTO oa_private.workforce_identities(id,issuer,subject,active) VALUES($1,$2,'other-assignee',true)",[otherAssignee,f.issuer]);
 await q("INSERT INTO public.oa_team_members(organization_id,user_id,role,active) VALUES($1,$2,'manager',true)",[other,otherAssignee]);
 const app=await createHostedOperationalApplication(f.configuration),owner=await f.issue('owner'),manager=await f.issue('manager'),clinician=await f.issue('clinician'),ma=await f.issue('ma'),member=await f.issue('member','member',false,'session-a');
 const {businessWrite,...readOnly}=f.databases,disabled=await createHostedOperationalApplication({...f.configuration,databases:readOnly});
 const base='/api/business/',vendors=base+'vendors',tasks=base+'tasks';
 async function post(path,body,token=owner,key=randomUUID(),target=app,extra={}){
  const res=await target.handle(new Request(origin+path,{method:'POST',headers:{origin,'content-type':'application/json','idempotency-key':key,...(token?{authorization:'Bearer '+token}:{}),...extra},body:JSON.stringify(body)}));return {status:res.status,json:await res.json()};
 }
 const read=async(collection,token)=>{const r=await app.handle(new Request(origin+'/api/owner/records?collection='+collection,{headers:{authorization:'Bearer '+token}}));return {status:r.status,json:await r.json()};};
 const vendor={name:'Demo: Canonical supplier',review_note:'Invented supplier evidence',reviewed:true};
 const task={title:'Demo: Canonical review task',assignee_id:f.ids.clinician,due_on:'2026-12-12',reviewed:true};
 assert.equal((await post(vendors,vendor,owner,randomUUID(),disabled)).status,404);
 assert.equal((await post(vendors,vendor,manager)).status,403);
 for(const token of [clinician,ma])assert.equal((await post(tasks,task,token)).status,403);
 for(const token of [member,null])assert.equal((await post(tasks,task,token)).status,401);
 assert.equal((await post(tasks,task,manager,randomUUID(),app,{origin:'https://other.example.invalid'})).status,403);
 assert.equal((await post(tasks,{...task,assignee_id:otherAssignee},manager)).status,409);
 assert.equal((await post(tasks,{...task,due_on:'2026-02-30'},manager)).status,400);
 assert.equal((await post(tasks,{...task,organization_id:other},manager)).status,400);
 assert.equal((await post(vendors,{...vendor,review_note:''})).status,400);
 const key=randomUUID(),replies=await Promise.all([post(vendors,vendor,owner,key),post(vendors,vendor,owner,key)]);
 assert.deepEqual(replies[0],replies[1]);assert.equal(replies[0].status,200);assert.equal(replies[0].json.record.name,vendor.name);
 assert.ok(!Object.hasOwn(replies[0].json.record,'review_note'));
 assert.equal((await post(vendors,{...vendor,name:'Demo: Changed supplier'},owner,key)).status,409);
 assert.equal((await post(vendors,{...vendor,name:'Demo: CANONICAL SUPPLIER'})).status,409);
 const assignees=await read('taskAssignees',manager);assert.equal(assignees.status,200);assert.equal(assignees.json.records.length,3);assert.ok(assignees.json.records.every(r=>r.id!==otherAssignee&&Object.keys(r).length===2));
 assert.equal((await read('taskAssignees',clinician)).status,403);
 const tkey=randomUUID(),created=await post(tasks,task,manager,tkey);assert.equal(created.status,200);assert.deepEqual(await post(tasks,task,manager,tkey),created);
 assert.equal((await post(tasks,task,owner,tkey)).status,409);
 const id=created.json.record.id,transition=tasks+'/'+id+'/transition',handoff=tasks+'/'+id+'/reassign';
 // The hosted read contract must retain the current assignment for reviewed handoffs.
 for(const token of [owner,manager]){
  const listing=await read('tasks',token);assert.equal(listing.status,200);
  const assigned=listing.json.records.find(r=>r.id===id);
  assert.equal(assigned?.assigned_to,f.ids.clinician);
  assert.deepEqual(Object.keys(assigned).sort(),['assigned_to','due_at','id','status','title']);
  assert.ok(!listing.json.records.some(r=>r.id===otherTask));
 }
 for(const token of [clinician,ma])assert.equal((await read('tasks',token)).status,403);
 assert.equal((await read('tasks',member)).status,401);
 const old=await post(tasks+'/'+otherTask+'/transition',{expected_status:'open',to:'done',reviewed:true},manager);assert.equal(old.status,404);
 assert.equal((await post(transition,{expected_status:'in_progress',to:'done',reviewed:true},manager)).status,409);
 const skey=randomUUID(),start=await post(transition,{expected_status:'open',to:'in_progress',reviewed:true},manager,skey);
 assert.equal(start.status,200);assert.deepEqual(await post(transition,{expected_status:'open',to:'in_progress',reviewed:true},manager,skey),start);
 const change={expected_assigned_to:f.ids.clinician,assignee_id:f.ids.medicalAssistant,review_note:'Invented handoff evidence',reviewed:true};
 const hkey=randomUUID(),changed=await post(handoff,change,owner,hkey);assert.equal(changed.status,200);assert.deepEqual(await post(handoff,change,owner,hkey),changed);
 assert.equal((await read('tasks',manager)).json.records.find(r=>r.id===id)?.assigned_to,f.ids.medicalAssistant);
 assert.equal((await post(handoff,change,owner)).status,409);
 assert.equal((await post(transition,{expected_status:'in_progress',to:'done',reviewed:true},manager)).status,200);
 assert.equal((await post(handoff,{...change,expected_assigned_to:f.ids.medicalAssistant,assignee_id:null},owner)).status,409);
 // Completed rows are still visible within the clinic, but cannot be locked for mutation.
 assert.equal((await post(transition,{expected_status:'in_progress',to:'open',reviewed:true},manager)).status,409);
 assert.equal((await post(tasks+'/'+randomUUID()+'/transition',{expected_status:'open',to:'done',reviewed:true},manager)).status,404);
 assert.equal((await db.businessWritePool.query('SELECT status FROM public.oa_tasks WHERE organization_id=$1 AND id=$2',[org,id])).rows[0].status,'done');
 assert.equal((await db.businessWritePool.query("UPDATE public.oa_tasks SET status='open' WHERE organization_id=$1 AND id=$2 RETURNING id",[org,id])).rowCount,0);
 assert.equal((await db.businessWritePool.query('UPDATE public.oa_tasks SET assigned_to=NULL WHERE organization_id=$1 AND id=$2 RETURNING id',[org,id])).rowCount,0);
 assert.equal((await db.businessWritePool.query('SELECT id FROM public.oa_tasks WHERE organization_id=$1 AND id=$2',[other,otherTask])).rowCount,0);
 const found=(await read('tasks',manager)).json.records;assert.equal(found.length,1);assert.equal(found[0].status,'done');assert.equal(found[0].assigned_to,f.ids.medicalAssistant);
 const retained=(await q('SELECT result_json FROM public.oa_idempotency_keys WHERE organization_id=$1 AND key=$2',[org,hkey])).rows[0].result_json;
 assert.equal(retained.review_note,change.review_note);assert.equal(retained.prior_assigned_to,f.ids.clinician);
 const audits=(await q("SELECT actor_id,entity_type,action FROM public.oa_audit_events WHERE organization_id=$1 AND entity_type IN ('vendor','task')",[org])).rows;
 assert.equal(audits.length,5);assert.equal(audits.filter(x=>x.actor_id===f.ids.ma&&x.entity_type==='task').length,3);
 assert.equal((await q('SELECT status FROM public.oa_tasks WHERE id=$1',[otherTask])).rows[0].status,'open');
 const grant='INSERT (organization_id,actor_id,entity_type,entity_id,action) ON public.oa_audit_events';
 await q('REVOKE '+grant+' FROM "'+db.businessWriteRole+'"');
 try{assert.equal((await post(vendors,{...vendor,name:'Demo: Rollback supplier'})).status,500);}finally{await q('GRANT '+grant+' TO "'+db.businessWriteRole+'"');}
 assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_vendors WHERE organization_id=$1',[org])).rows[0].n,1);
 assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_idempotency_keys WHERE organization_id=$1',[org])).rows[0].n,5);
 for(const sql of ["UPDATE public.oa_vendors SET name='altered'","DELETE FROM public.oa_tasks","UPDATE public.oa_team_members SET active=false","SELECT * FROM public.oa_payments"])await assert.rejects(()=>db.businessWritePool.query(sql),e=>e.code==='42501');
 assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_payments')).rows[0].n,0);
});

test('optional hosted manual invoice review records synthetic receipt evidence atomically without provider activity',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-operational-candidate'});t.after(()=>db.close());
 const f=await seedHostedOperationalFixture({db,allowedOrigin:'https://clinic.example.invalid',businessRecords:true,businessDrafts:true,invoiceReview:true});
 const q=db.query,org=f.ids.org,other=f.ids.other,origin=f.configuration.allowedOrigin;
 await q("INSERT INTO public.oa_service_prices(organization_id,code,description,unit_price_cents,active) VALUES($1,'demo-receipt','Demo reviewed service',5000,true)",[org]);
 // Historical result references are text, including non-UUID values; never cast those to UUID.
 const historicalKey='historical-text-reference';
 await q("INSERT INTO public.oa_idempotency_keys(organization_id,key,request_hash,status,result_ref,result_json) VALUES($1,$2,$3,'committed','legacy-reference-not-a-uuid',$4::jsonb)",[org,historicalKey,'a'.repeat(64),JSON.stringify({id:'legacy-reference-not-a-uuid',status:'draft',currency:'USD'})]);
 const historical=randomUUID(),foreign=randomUUID();
 await q("INSERT INTO public.oa_contacts(id,organization_id,display_name) VALUES($1,$2,'Other clinic contact')",[i.otherContact,other]);
 await q("INSERT INTO public.oa_invoices(id,organization_id,contact_id,status,total_cents,balance_cents) VALUES($1,$2,$3,'issued',10000,10000),($4,$5,$6,'issued',10000,10000)",[historical,org,f.ids.contact,foreign,other,i.otherContact]);
 const app=await createHostedOperationalApplication(f.configuration),owner=await f.issue('owner'),manager=await f.issue('manager'),clinician=await f.issue('clinician'),ma=await f.issue('ma'),member=await f.issue('member','member',false,'session-a');
 const {businessWrite,...readOnly}=f.databases;
 const disabled=await createHostedOperationalApplication({...f.configuration,databases:readOnly,allowSyntheticInvoiceReview:false});
 await assert.rejects(()=>createHostedOperationalApplication({...f.configuration,allowSyntheticInvoiceReview:false}),/Unsafe operational database privileges|excessive mutation/);
 const base='/api/business/invoices';
 async function post(path,body,key=randomUUID(),token=owner,target=app,extra={}){
  const res=await target.handle(new Request(origin+path,{method:'POST',headers:{origin,'content-type':'application/json','idempotency-key':key,...(token?{authorization:'Bearer '+token}:{}),...extra},body:JSON.stringify(body)}));return {status:res.status,json:await res.json(),cache:res.headers.get('cache-control')};
 }
 const draft={customer_id:f.ids.contact,currency:'USD',line_items:[{code:'demo-receipt',quantity:2}],reviewed:true};
 const issue={expected_status:'draft',to:'issued',review_note:'Invented invoice reviewed',reviewed:true};
 const receipt={expected_balance_cents:10000,amount_cents:4000,method:'cash',review_note:'Invented already received cash evidence',reviewed:true};
 async function create(){const r=await post(base,draft);assert.equal(r.status,200);return r.json.record.id;}
 const id=await create(),transition=base+'/'+id+'/transition',receive=base+'/'+id+'/receipt';
 assert.equal((await post(transition,issue,randomUUID(),owner,disabled)).status,404);
 for(const token of [manager,clinician,ma])assert.equal((await post(transition,issue,randomUUID(),token)).status,403);
 for(const token of [member,null])assert.equal((await post(receive,receipt,randomUUID(),token)).status,401);
 assert.equal((await post(transition,issue,randomUUID(),owner,app,{origin:'https://other.example.invalid'})).status,403);
 assert.equal((await post(transition,{...issue,reviewed:false})).status,400);
 assert.equal((await post(transition,{...issue,to:'paid'})).status,400);
 assert.equal((await post(receive,receipt)).status,409);
 assert.equal((await post(base+'/'+historical+'/receipt',receipt)).status,409);
 assert.equal((await post(base+'/'+foreign+'/receipt',receipt)).status,404);
 const linked=await create();
 await q('INSERT INTO oa_private.retail_pickups(organization_id,invoice_id,contact_id,admitted_by,admitted_at) VALUES($1,$2,$3,$4,now())',[org,linked,f.ids.contact,f.ids.owner]);
 assert.equal((await post(base+'/'+linked+'/transition',issue)).status,409);
 const voided=await create(),vpath=base+'/'+voided+'/transition';
 assert.equal((await post(vpath,{...issue,to:'void'})).json.record.status,'void');
 assert.equal((await post(vpath,issue)).status,409);
 const ikey=randomUUID(),issued=await post(transition,issue,ikey);assert.equal(issued.status,200);assert.equal(issued.json.record.status,'issued');assert.deepEqual(await post(transition,issue,ikey),issued);
 assert.equal((await post(transition,issue)).status,409);
 assert.equal((await post(receive,{...receipt,method:'card'})).status,400);
 assert.equal((await post(receive,{...receipt,external_reference:'invented'})).status,400);
 assert.equal((await post(receive,{...receipt,amount_cents:10001})).status,409);
 await assert.rejects(()=>db.businessWritePool.query("INSERT INTO public.oa_payments(organization_id,invoice_id,amount_cents,method,status) VALUES($1,$2,1,'card','succeeded')",[org,id]),e=>e.code==='42501');
 await assert.rejects(()=>db.businessWritePool.query("INSERT INTO public.oa_payments(organization_id,invoice_id,amount_cents,method,status) VALUES($1,$2,1,'cash','succeeded')",[org,historical]),e=>e.code==='42501');
 const grant='INSERT (organization_id,actor_id,entity_type,entity_id,action) ON public.oa_audit_events';
 await q('REVOKE '+grant+' FROM "'+db.businessWriteRole+'"');
 try{assert.equal((await post(receive,receipt)).status,500);}finally{await q('GRANT '+grant+' TO "'+db.businessWriteRole+'"');}
 assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_payments')).rows[0].n,0);
 assert.equal(Number((await q('SELECT balance_cents FROM public.oa_invoices WHERE id=$1',[id])).rows[0].balance_cents),10000);
 const key=randomUUID(),attempts=await Promise.all([post(receive,receipt,key),post(receive,receipt,key)]);
 assert.equal(attempts[0].status,200);assert.deepEqual(attempts[0],attempts[1]);assert.equal(attempts[0].cache,'no-store');
 const paid=attempts[0].json.record;assert.equal(paid.status,'partially_paid');assert.equal(paid.balance_cents,6000);assert.ok(!Object.hasOwn(paid,'review_note'));
 assert.equal((await post(receive,{...receipt,amount_cents:3999},key)).status,409);
 assert.equal((await post(receive,receipt)).status,409);
 assert.equal((await post(transition,{...issue,expected_status:'issued',to:'void'})).status,409);
 const finalReceipt={...receipt,expected_balance_cents:6000,amount_cents:6000,method:'check'};
 const competing=await Promise.all([post(receive,finalReceipt),post(receive,finalReceipt)]);assert.deepEqual(competing.map(x=>x.status).sort(),[200,409]);
 const stored=(await q('SELECT status,balance_cents FROM public.oa_invoices WHERE id=$1',[id])).rows[0];assert.equal(stored.status,'paid');assert.equal(Number(stored.balance_cents),0);
 assert.equal((await post(receive,finalReceipt)).status,409);
 assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_payments WHERE invoice_id=$1',[id])).rows[0].n,2);
 const recon=await createPostgresPaymentReconciliation({query:q}).inspectInvoice({organization_id:org,invoice_id:id});assert.equal(recon.balanced,true);assert.equal(recon.observed_succeeded_cents,10000);assert.equal(recon.undeposited_cents,10000);
 const retained=(await q('SELECT result_json FROM public.oa_idempotency_keys WHERE organization_id=$1 AND key=$2',[org,key])).rows[0].result_json;
 assert.equal(retained.evidence_kind,'invoice_receipt');assert.equal(retained.review_note,receipt.review_note);assert.equal(retained.payment_id,paid.payment_id);
 assert.equal((await q("SELECT count(*)::int AS n FROM public.oa_audit_events WHERE organization_id=$1 AND entity_type='payment' AND action='recorded_manual_receipt'",[org])).rows[0].n,2);
 assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_payments WHERE external_reference IS NOT NULL OR deposited_at IS NOT NULL')).rows[0].n,0);
 for(const sql of ["UPDATE public.oa_payments SET status='refunded'","DELETE FROM public.oa_payments","UPDATE public.oa_invoices SET total_cents=1","SELECT external_reference FROM public.oa_payments","SELECT * FROM orange_app.orders"])await assert.rejects(()=>db.businessWritePool.query(sql),e=>e.code==='42501');
 assert.equal((await db.businessWritePool.query("UPDATE public.oa_invoices SET status='issued',balance_cents=total_cents WHERE organization_id=$1 AND id=$2 RETURNING id",[org,id])).rowCount,0);
 const sessions=new Map([['owner-fixture',owner],['manager-fixture',manager]]);
 const portal=await createHostedPortalApplication({mode:'review_candidate',application:app,allowedOrigin:origin,resolveSession:async req=>sessions.get(req.headers.get('cookie')),endSession:async req=>sessions.delete(req.headers.get('cookie'))});
 const session=async cookie=>(await portal.handle(new Request(origin+'/api/private/session',{headers:{cookie}}))).json();
 assert.equal((await session('owner-fixture')).businessInvoiceReviewEnabled,true);assert.equal((await session('manager-fixture')).businessInvoiceReviewEnabled,false);
 const records=await portal.handle(new Request(origin+'/api/owner/records?collection=payments',{headers:{cookie:'owner-fixture'}}));assert.equal(records.status,200);assert.equal((await records.json()).records.length,2);
 assert.equal((await q('SELECT count(*)::int AS n FROM orange_app.payment_events')).rows[0].n,0);
 assert.equal((await q('SELECT count(*)::int AS n FROM orange_app.redemptions')).rows[0].n,0);
 assert.equal((await q('SELECT result_ref FROM public.oa_idempotency_keys WHERE organization_id=$1 AND key=$2',[org,historicalKey])).rows[0].result_ref,'legacy-reference-not-a-uuid');
});

test('canonical manual receipt recognition retains exact earned and deferred revisions without mutating gross receipts or invoices',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-operational-candidate'});t.after(()=>db.close());
 const f=await seedHostedOperationalFixture({db,allowedOrigin:'https://clinic.example.invalid',businessRecords:true,businessDrafts:true,invoiceReview:true});
 const q=db.query,org=f.ids.org,other=f.ids.other,origin=f.configuration.allowedOrigin;
 await q("INSERT INTO public.oa_service_prices(organization_id,code,description,unit_price_cents,active) VALUES($1,'demo-recognition','Demo recognition service',10000,true)",[org]);
 const app=await createHostedOperationalApplication(f.configuration),owner=await f.issue('owner'),manager=await f.issue('manager'),clinician=await f.issue('clinician'),ma=await f.issue('ma'),member=await f.issue('member','member',false,'session-a');
 const {businessWrite,...readOnly}=f.databases,disabled=await createHostedOperationalApplication({...f.configuration,databases:readOnly,allowSyntheticInvoiceReview:false});
 const base='/api/business/invoices',collection='/api/owner/records?collection=manualReceiptRecognition';
 async function post(path,body,key=randomUUID(),token=owner,target=app,extra={}){
  const res=await target.handle(new Request(origin+path,{method:'POST',headers:{origin,'content-type':'application/json','idempotency-key':key,...(token?{authorization:'Bearer '+token}:{}),...extra},body:JSON.stringify(body)}));return {status:res.status,json:await res.json()};
 }
 async function read(token=owner,target=app){
  const r=await target.handle(new Request(origin+collection,{headers:token?{authorization:'Bearer '+token}:{}}));return {status:r.status,json:await r.json()};
 }
 const draft={customer_id:f.ids.contact,currency:'USD',line_items:[{code:'demo-recognition',quantity:1}],reviewed:true};
 const created=await post(base,draft);assert.equal(created.status,200);const invoice=created.json.record.id;
 const issue=await post(base+'/'+invoice+'/transition',{expected_status:'draft',to:'issued',review_note:'Invented invoice evidence',reviewed:true});assert.equal(issue.status,200);
 async function receipt(amount,balance){const r=await post(base+'/'+invoice+'/receipt',{expected_balance_cents:balance,amount_cents:amount,method:'cash',review_note:'Invented received receipt',reviewed:true});assert.equal(r.status,200);return r.json.record.payment_id;}
 const first=await receipt(4000,10000);
 const path='/api/business/receipts/'+first+'/recognition';
 const input={expected_review_id:null,expected_amount_cents:4000,earned_cents:1500,review_note:'Invented earned receipt evidence',reviewed:true};
 assert.equal((await read(owner,disabled)).status,404);assert.equal((await post(path,input,randomUUID(),owner,disabled)).status,404);
 for(const token of [manager,clinician,ma]){assert.equal((await read(token)).status,403);assert.equal((await post(path,input,randomUUID(),token)).status,403);}
 for(const token of [member,null]){assert.equal((await read(token)).status,401);assert.equal((await post(path,input,randomUUID(),token)).status,401);}
 assert.equal((await post(path,input,randomUUID(),owner,app,{origin:'https://other.example.invalid'})).status,403);
 assert.equal((await post(path,{...input,reviewed:false})).status,400);
 assert.equal((await post(path,{...input,earned_cents:4001})).status,400);
 assert.equal((await post(path,{...input,earned_cents:-1})).status,400);
 assert.equal((await post(path,{...input,expected_amount_cents:5000})).status,409);
 assert.equal((await post(path,{...input,refund_amount_cents:1})).status,400);
 const initial=(await read()).json.records;assert.equal(initial.length,1);assert.deepEqual(initial[0],{id:first,invoice_id:invoice,amount_cents:4000,refunded_cents:0,review_id:null,revision:0,earned_cents:null,deferred_cents:null,unreviewed_cents:4000,reviewed_at:null});
 const key=randomUUID(),same=await Promise.all([post(path,input,key),post(path,input,key)]);assert.equal(same[0].status,200);assert.deepEqual(same[0],same[1]);
 const v1=same[0].json.record;assert.equal(v1.revision,1);assert.equal(v1.earned_cents,1500);assert.equal(v1.deferred_cents,2500);assert.equal(v1.supersedes_id,null);assert.ok(!Object.hasOwn(v1,'review_note'));
 assert.equal((await post(path,{...input,earned_cents:1501},key)).status,409);
 assert.equal((await post(path,input)).status,409);
 assert.equal((await post(path,{...input,expected_review_id:v1.review_id})).status,409);
 const second=await receipt(6000,6000); // paid invoices remain immutable, but their receipts can be reviewed.
 const revise={...input,expected_review_id:v1.review_id,earned_cents:3000};
 const competing=await Promise.all([post(path,revise),post(path,{...revise,earned_cents:2000})]);
 assert.deepEqual(competing.map(x=>x.status).sort(),[200,409]);
 const v2=competing.find(x=>x.status===200).json.record;assert.equal(v2.revision,2);assert.equal(v2.supersedes_id,v1.review_id);assert.equal(v2.earned_cents+v2.deferred_cents,4000);
 const grant='INSERT (organization_id,actor_id,entity_type,entity_id,action) ON public.oa_audit_events';
 await q('REVOKE '+grant+' FROM "'+db.businessWriteRole+'"');
 const secondPath='/api/business/receipts/'+second+'/recognition',secondInput={...input,expected_amount_cents:6000,earned_cents:0};
 try{assert.equal((await post(secondPath,secondInput)).status,500);}finally{await q('GRANT '+grant+' TO "'+db.businessWriteRole+'"');}
 assert.equal((await read()).json.records.find(r=>r.id===second).review_id,null);
 const zero=await post(secondPath,secondInput);assert.equal(zero.status,200);assert.equal(zero.json.record.deferred_cents,6000);
 const final=(await read()).json.records;assert.equal(final.length,2);
 assert.equal(final.find(r=>r.id===first).review_id,v2.review_id);assert.equal(final.find(r=>r.id===first).unreviewed_cents,0);
 assert.ok(final.every(r=>!Object.hasOwn(r,'review_note')));
 const retained=(await q("SELECT id,result_json FROM public.oa_idempotency_keys WHERE organization_id=$1 AND result_ref=$2 AND result_json->>'evidence_kind'='manual_receipt_review' ORDER BY (result_json->>'revision')::int",[org,first])).rows;
 assert.equal(retained.length,2);assert.equal(retained[0].id,v1.review_id);assert.equal(retained[0].result_json.earned_cents,1500);assert.equal(retained[0].result_json.review_note,input.review_note);assert.equal(retained[1].id,v2.review_id);
 const historical=randomUUID(),historicalPayment=randomUUID(),foreign=randomUUID(),foreignPayment=randomUUID();
 await q("INSERT INTO public.oa_contacts(id,organization_id,display_name) VALUES($1,$2,'Other clinic contact')",[i.otherContact,other]);
 await q("INSERT INTO public.oa_invoices(id,organization_id,contact_id,status,total_cents,balance_cents) VALUES($1,$2,$3,'paid',4000,0),($4,$5,$6,'paid',4000,0)",[historical,org,f.ids.contact,foreign,other,i.otherContact]);
 await q("INSERT INTO public.oa_payments(id,organization_id,invoice_id,amount_cents,method,status) VALUES($1,$2,$3,4000,'cash','succeeded'),($4,$5,$6,4000,'cash','succeeded')",[historicalPayment,org,historical,foreignPayment,other,foreign]);
 assert.equal((await post('/api/business/receipts/'+historicalPayment+'/recognition',input)).status,409);
 assert.equal((await post('/api/business/receipts/'+foreignPayment+'/recognition',input)).status,404);
 assert.equal((await read()).json.records.length,2);
 const header=(await q('SELECT status,balance_cents,total_cents FROM public.oa_invoices WHERE id=$1',[invoice])).rows[0];assert.equal(header.status,'paid');assert.equal(Number(header.balance_cents),0);assert.equal(Number(header.total_cents),10000);
 const payments=(await q('SELECT amount_cents,status FROM public.oa_payments WHERE invoice_id=$1',[invoice])).rows;assert.equal(payments.length,2);assert.equal(payments.reduce((n,r)=>n+Number(r.amount_cents),0),10000);assert.ok(payments.every(r=>r.status==='succeeded'));
 assert.equal((await q("SELECT count(*)::int AS n FROM public.oa_audit_events WHERE organization_id=$1 AND action='reviewed_manual_recognition'",[org])).rows[0].n,3);
 assert.equal((await q('SELECT count(*)::int AS n FROM orange_app.payment_events')).rows[0].n,0);
 assert.equal((await q('SELECT count(*)::int AS n FROM orange_app.redemptions')).rows[0].n,0);
 await q('UPDATE oa_private.workforce_identities SET active=false WHERE id=$1',[f.ids.owner]);assert.equal((await read()).status,401);assert.equal((await post(path,revise)).status,401);
});

test('retained manual refund evidence reopens only reconciled receivables and preserves gross receipt history',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-operational-candidate'});t.after(()=>db.close());
 const f=await seedHostedOperationalFixture({db,allowedOrigin:'https://clinic.example.invalid',businessRecords:true,businessDrafts:true,invoiceReview:true});
 const q=db.query,org=f.ids.org,origin=f.configuration.allowedOrigin,other=f.ids.other;
 await q("INSERT INTO public.oa_service_prices(organization_id,code,description,unit_price_cents,active) VALUES($1,'demo-refund','Demo retained correction',10000,true)",[org]);
 const app=await createHostedOperationalApplication(f.configuration),owner=await f.issue('owner'),manager=await f.issue('manager'),clinician=await f.issue('clinician'),ma=await f.issue('ma'),member=await f.issue('member','member',false,'session-a');
 const base='/api/business/invoices',collection='/api/owner/records?collection=manualReceiptRecognition';
 async function post(path,body,key=randomUUID(),token=owner,target=app,extra={}){
  const res=await target.handle(new Request(origin+path,{method:'POST',headers:{origin,'content-type':'application/json','idempotency-key':key,...(token?{authorization:'Bearer '+token}:{}),...extra},body:JSON.stringify(body)}));return {status:res.status,json:await res.json()};
 }
 const created=await post(base,{customer_id:f.ids.contact,currency:'USD',line_items:[{code:'demo-refund',quantity:1}],reviewed:true});assert.equal(created.status,200);const invoice=created.json.record.id;
 assert.equal((await post(base+'/'+invoice+'/transition',{expected_status:'draft',to:'issued',review_note:'Invented invoice reviewed',reviewed:true})).status,200);
 async function receipt(amount,balance){const r=await post(base+'/'+invoice+'/receipt',{expected_balance_cents:balance,amount_cents:amount,method:'cash',review_note:'Invented previously received evidence',reviewed:true});assert.equal(r.status,200);return r.json.record.payment_id;}
 const payment=await receipt(10000,10000),path='/api/business/receipts/'+payment;
 const recognition={expected_review_id:null,expected_amount_cents:10000,earned_cents:6000,review_note:'Invented earned evidence',reviewed:true};
 const v1=await post(path+'/recognition',recognition);assert.equal(v1.status,200);
 const input={expected_review_id:v1.json.record.review_id,expected_amount_cents:10000,expected_refunded_cents:0,amount_cents:2500,earned_refund_cents:1000,receivable_reopened:true,review_note:'Invented already returned evidence',reviewed:true};
 const refund=path+'/refund-evidence';
 const {businessWrite,...reader}=f.databases,disabled=await createHostedOperationalApplication({...f.configuration,databases:reader,allowSyntheticInvoiceReview:false});
 assert.equal((await post(refund,input,randomUUID(),owner,disabled)).status,404);
 for(const token of [manager,clinician,ma])assert.equal((await post(refund,input,randomUUID(),token)).status,403);
 for(const token of [member,null])assert.equal((await post(refund,input,randomUUID(),token)).status,401);
 assert.equal((await post(refund,input,randomUUID(),owner,app,{origin:'https://other.example.invalid'})).status,403);
 assert.equal((await post(refund,{...input,receivable_reopened:false})).status,400);
 assert.equal((await post(refund,{...input,amount_cents:5000,earned_refund_cents:0})).status,409);
 assert.equal((await post(refund,{...input,amount_cents:7000,earned_refund_cents:7000})).status,409);
 assert.equal((await post(refund,{...input,expected_refunded_cents:1})).status,409);
 assert.equal((await post(refund,{...input,expected_review_id:randomUUID()})).status,409);
 assert.equal((await db.businessWritePool.query("UPDATE public.oa_invoices SET status='issued',balance_cents=total_cents WHERE organization_id=$1 AND id=$2 RETURNING id",[org,invoice])).rowCount,0);
 const grant='UPDATE (status,balance_cents) ON public.oa_invoices';
 await q('REVOKE '+grant+' FROM "'+db.businessWriteRole+'"');
 try{assert.equal((await post(refund,input)).status,500);}finally{await q('GRANT '+grant+' TO "'+db.businessWriteRole+'"');}
 assert.equal((await q("SELECT count(*)::int AS n FROM public.oa_idempotency_keys WHERE result_json->>'evidence_kind'='manual_receipt_refund'")).rows[0].n,0);
 assert.equal((await q("SELECT count(*)::int AS n FROM public.oa_audit_events WHERE action='reviewed_manual_refund'")).rows[0].n,0);
 const key=randomUUID(),same=await Promise.all([post(refund,input,key),post(refund,input,key)]);assert.equal(same[0].status,200);assert.deepEqual(same[0],same[1]);
 const v2=same[0].json.record;assert.equal(v2.revision,2);assert.equal(v2.refunded_cents,2500);assert.equal(v2.earned_cents,5000);assert.equal(v2.deferred_cents,2500);assert.equal(v2.balance_cents,2500);assert.equal(v2.invoice_status,'partially_paid');assert.ok(!Object.hasOwn(v2,'audit_id'));
 assert.equal((await post(refund,input)).status,409);
 assert.equal((await post(refund,{...input,review_note:'Different evidence'},key)).status,409);
 const later=await post(path+'/recognition',{...recognition,expected_review_id:v2.review_id,earned_cents:4000});assert.equal(later.status,200);const v3=later.json.record;assert.equal(v3.refunded_cents,2500);assert.equal(v3.deferred_cents,3500);
 const final={...input,expected_review_id:v3.review_id,expected_refunded_cents:2500,amount_cents:7500,earned_refund_cents:4000};
 const racing=await Promise.all([post(refund,final),post(refund,final)]);assert.deepEqual(racing.map(x=>x.status).sort(),[200,409]);
 const v4=racing.find(x=>x.status===200).json.record;assert.equal(v4.refunded_cents,10000);assert.equal(v4.earned_cents,0);assert.equal(v4.deferred_cents,0);assert.equal(v4.invoice_status,'issued');assert.equal(v4.balance_cents,10000);
 const replacement=await receipt(10000,10000);assert.notEqual(replacement,payment);
 const replacementReview=await post('/api/business/receipts/'+replacement+'/recognition',{...recognition,earned_cents:10000});assert.equal(replacementReview.status,200);
 const listing=await app.handle(new Request(origin+collection,{headers:{authorization:'Bearer '+owner}}));assert.equal(listing.status,200);const rows=(await listing.json()).records;assert.equal(rows.length,2);
 assert.equal(rows.find(r=>r.id===payment).review_id,v4.review_id);assert.equal(rows.find(r=>r.id===payment).refunded_cents,10000);assert.equal(rows.find(r=>r.id===replacement).earned_cents,10000);
 const history=(await q("SELECT result_json FROM public.oa_idempotency_keys WHERE organization_id=$1 AND result_ref=$2 AND result_json->>'evidence_kind' IN ('manual_receipt_review','manual_receipt_refund') ORDER BY (result_json->>'revision')::int",[org,payment])).rows.map(r=>r.result_json);
 assert.equal(history.length,4);assert.equal(history[0].earned_cents,6000);assert.equal(history[1].refund_amount_cents,2500);assert.equal(history[3].refund_amount_cents,7500);assert.equal(history[3].supersedes_id,v3.review_id);assert.ok(history[1].audit_id&&history[3].audit_id);
 const stored=(await q('SELECT status,balance_cents,total_cents FROM public.oa_invoices WHERE id=$1',[invoice])).rows[0];assert.equal(stored.status,'paid');assert.equal(Number(stored.balance_cents),0);assert.equal(Number(stored.total_cents),10000);
 const gross=(await q('SELECT id,amount_cents,status,external_reference,deposited_at FROM public.oa_payments WHERE invoice_id=$1',[invoice])).rows;assert.equal(gross.length,2);assert.equal(gross.reduce((n,r)=>n+Number(r.amount_cents),0),20000);assert.ok(gross.every(r=>r.status==='succeeded'&&r.external_reference===null&&r.deposited_at===null));
 assert.equal((await db.businessWritePool.query("UPDATE public.oa_invoices SET status='issued',balance_cents=total_cents WHERE organization_id=$1 AND id=$2 RETURNING id",[org,invoice])).rowCount,0);
 for(const sql of ["UPDATE public.oa_payments SET status='refunded'","DELETE FROM public.oa_payments","UPDATE public.oa_idempotency_keys SET result_json='{}' WHERE status='committed' RETURNING id"]) {
  if(sql.includes('idempotency'))assert.equal((await db.businessWritePool.query(sql)).rowCount,0);else await assert.rejects(()=>db.businessWritePool.query(sql),e=>e.code==='42501');
 }
 const financial=await app.handle(new Request(origin+'/api/owner/financial-report?period=month',{headers:{authorization:'Bearer '+owner}}));assert.equal(financial.status,200);const fr=(await financial.json()).report;assert.equal(fr.movement.gross,20000);assert.equal(fr.movement.refunds,10000);assert.equal(fr.movement.earned,10000);assert.equal(fr.closing.deferred,0);assert.equal(fr.closing.unreviewed,0);assert.equal(fr.profitability_available,false);
 const historical=randomUUID(),hp=randomUUID(),foreign=randomUUID(),fp=randomUUID();
 await q("INSERT INTO public.oa_contacts(id,organization_id,display_name) VALUES($1,$2,'Other clinic contact')",[i.otherContact,other]);
 await q("INSERT INTO public.oa_invoices(id,organization_id,contact_id,status,total_cents,balance_cents) VALUES($1,$2,$3,'paid',10000,0),($4,$5,$6,'paid',10000,0)",[historical,org,f.ids.contact,foreign,other,i.otherContact]);
 await q("INSERT INTO public.oa_payments(id,organization_id,invoice_id,amount_cents,method,status) VALUES($1,$2,$3,10000,'cash','succeeded'),($4,$5,$6,10000,'cash','succeeded')",[hp,org,historical,fp,other,foreign]);
 assert.equal((await post('/api/business/receipts/'+hp+'/refund-evidence',input)).status,409);assert.equal((await post('/api/business/receipts/'+fp+'/refund-evidence',input)).status,404);
 assert.equal((await q("SELECT count(*)::int AS n FROM public.oa_audit_events WHERE action='reviewed_manual_refund'")).rows[0].n,2);
 assert.equal((await q('SELECT count(*)::int AS n FROM orange_app.payment_events')).rows[0].n,0);assert.equal((await q('SELECT count(*)::int AS n FROM orange_app.redemptions')).rows[0].n,0);
});

test('canonical ordinary expense evidence reconciles paid dates and classifications without double recording or actual payment',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-operational-candidate'});t.after(()=>db.close());
 const f=await seedHostedOperationalFixture({db,allowedOrigin:'https://clinic.example.invalid',businessRecords:true,businessDrafts:true,invoiceReview:true});
 const q=db.query,org=f.ids.org,other=f.ids.other,origin=f.configuration.allowedOrigin;
 await q("INSERT INTO public.oa_vendors(id,organization_id,name) VALUES($1,$2,'Demo expense supplier'),($3,$4,'Other expense supplier')",[i.vendor,org,i.otherVendor,other]);
 const app=await createHostedOperationalApplication(f.configuration),owner=await f.issue('owner'),manager=await f.issue('manager'),clinician=await f.issue('clinician'),ma=await f.issue('ma'),member=await f.issue('member','member',false,'session-a');
 const base='/api/business/expenses',collection='/api/owner/records?collection=expenseReconciliation';
 async function post(path,body,key=randomUUID(),token=owner,target=app,extra={}){
  const r=await target.handle(new Request(origin+path,{method:'POST',headers:{origin,'content-type':'application/json','idempotency-key':key,...(token?{authorization:'Bearer '+token}:{}),...extra},body:JSON.stringify(body)}));return {status:r.status,json:await r.json()};
 }
 async function read(token=owner,target=app){
  const r=await target.handle(new Request(origin+collection,{headers:token?{authorization:'Bearer '+token}:{}}));return {status:r.status,json:await r.json()};
 }
 const {businessWrite,...reader}=f.databases,disabled=await createHostedOperationalApplication({...f.configuration,databases:reader,allowSyntheticInvoiceReview:false});
 const create=async(category,amount=1234)=>{const r=await post(base,{vendor_id:i.vendor,category,amount_cents:amount,incurred_on:'2026-12-01',reviewed:true});assert.equal(r.status,200);return r.json.record.id;};
 const approve=async id=>{for(const to of ['submitted','approved'])assert.equal((await post(base+'/'+id+'/transition',{to,reviewed:true})).status,200);};
 const id=await create('other'),path=base+'/'+id,paid={expected_amount_cents:1234,paid_on:'2026-12-03',already_paid:true,review_note:'Invented evidence already paid',reviewed:true};
 assert.equal((await read(owner,disabled)).status,404);assert.equal((await post(path+'/paid-evidence',paid,randomUUID(),owner,disabled)).status,404);
 assert.equal((await post(path+'/paid-evidence',paid)).status,409);
 await approve(id);
 assert.equal((await post(path+'/transition',{to:'paid',reviewed:true})).status,400);
 assert.equal((await db.businessWritePool.query("UPDATE public.oa_expenses SET status='paid' WHERE organization_id=$1 AND id=$2 RETURNING id",[org,id])).rowCount,0);
 for(const token of [manager,clinician,ma]){assert.equal((await post(path+'/paid-evidence',paid,randomUUID(),token)).status,403);assert.equal((await read(token)).status,403);}
 for(const token of [member,null]){assert.equal((await post(path+'/paid-evidence',paid,randomUUID(),token)).status,401);assert.equal((await read(token)).status,401);}
 assert.equal((await post(path+'/paid-evidence',paid,randomUUID(),owner,app,{origin:'https://other.example.invalid'})).status,403);
 assert.equal((await post(path+'/paid-evidence',{...paid,already_paid:false})).status,400);
 assert.equal((await post(path+'/paid-evidence',{...paid,paid_on:'2026-02-30'})).status,400);
 assert.equal((await post(path+'/paid-evidence',{...paid,paid_on:'2026-11-30'})).status,409);
 assert.equal((await post(path+'/paid-evidence',{...paid,paid_on:'9999-12-31'})).status,409);
 assert.equal((await post(path+'/paid-evidence',{...paid,expected_amount_cents:1235})).status,409);
 const before=(await read()).json.records.find(r=>r.id===id);assert.equal(before.can_record_paid,true);assert.equal(before.paid_on,null);
 const grant='UPDATE (status) ON public.oa_expenses';
 await q('REVOKE '+grant+' FROM "'+db.businessWriteRole+'"');
 try{assert.equal((await post(path+'/paid-evidence',paid)).status,500);}finally{await q('GRANT '+grant+' TO "'+db.businessWriteRole+'"');}
 assert.equal((await q("SELECT count(*)::int AS n FROM public.oa_idempotency_keys WHERE result_json->>'evidence_kind'='expense_payment_evidence'")).rows[0].n,0);
 assert.equal((await q('SELECT status FROM public.oa_expenses WHERE id=$1',[id])).rows[0].status,'approved');
 const key=randomUUID(),same=await Promise.all([post(path+'/paid-evidence',paid,key),post(path+'/paid-evidence',paid,key)]);assert.equal(same[0].status,200);assert.deepEqual(same[0],same[1]);
 const p1=same[0].json.record;assert.equal(p1.status,'paid');assert.equal(p1.paid_on,'2026-12-03');assert.ok(!Object.hasOwn(p1,'review_note'));
 assert.equal((await post(path+'/paid-evidence',paid)).status,409);assert.equal((await post(path+'/paid-evidence',{...paid,paid_on:'2026-12-04'},key)).status,409);
 assert.equal((await db.businessWritePool.query("UPDATE public.oa_expenses SET status='draft' WHERE organization_id=$1 AND id=$2 RETURNING id",[org,id])).rowCount,0);
 const date={expected_amount_cents:1234,expected_evidence_id:p1.review_id,paid_on:'2026-12-04',review_note:'Invented corrected payment date',reviewed:true};
 const competing=await Promise.all([post(path+'/date-review',date),post(path+'/date-review',{...date,paid_on:'2026-12-05'})]);assert.deepEqual(competing.map(r=>r.status).sort(),[200,409]);
 const d1=competing.find(r=>r.status===200).json.record;assert.equal(d1.prior_paid_on,'2026-12-03');assert.equal(d1.prior_evidence_id,p1.review_id);
 const d2=await post(path+'/date-review',{...date,expected_evidence_id:d1.review_id,paid_on:'2026-12-06'});assert.equal(d2.status,200);assert.equal(d2.json.record.revision,2);assert.equal(d2.json.record.supersedes_id,d1.review_id);
 const category={expected_amount_cents:1234,expected_review_id:null,category:'supplies',review_note:'Invented ordinary expense classification',reviewed:true};
 for(const c of ['gross_payroll','skincare_inventory','processing_fee','iv_inventory','employer_payroll_cost'])assert.equal((await post(path+'/classification-review',{...category,category:c})).status,400);
 const c1=await post(path+'/classification-review',category);assert.equal(c1.status,200);assert.equal(c1.json.record.original_category,'other');
 const c2=await post(path+'/classification-review',{...category,expected_review_id:c1.json.record.review_id,category:'utilities'});assert.equal(c2.status,200);assert.equal(c2.json.record.revision,2);assert.equal(c2.json.record.prior_category,'supplies');
 assert.equal((await post(path+'/classification-review',category)).status,409);
 const listing=(await read()).json.records,r=listing.find(x=>x.id===id);assert.equal(r.status,'paid');assert.equal(r.amount_cents,1234);assert.equal(r.original_category,'other');assert.equal(r.category,'utilities');assert.equal(r.incurred_on,'2026-12-01');assert.equal(r.original_paid_on,'2026-12-03');assert.equal(r.paid_on,'2026-12-06');assert.equal(r.payment_evidence_id,d2.json.record.review_id);assert.ok(!Object.hasOwn(r,'review_note'));
 const {summarizeExpenseCategories}=await import('../lib/owner-expense-report.mjs');
 assert.equal(summarizeExpenseCategories({start:'2026-12-03',end:'2026-12-03',expenses:[r]}).total_cents,0);
 const report=summarizeExpenseCategories({start:'2026-12-06',end:'2026-12-06',expenses:[r]});assert.equal(report.total_cents,1234);assert.equal(report.categories[0].category,'utilities');
 const original=(await q('SELECT status,amount_cents,category,incurred_on::text AS incurred_on FROM public.oa_expenses WHERE id=$1',[id])).rows[0];assert.equal(original.status,'paid');assert.equal(Number(original.amount_cents),1234);assert.equal(original.category,'other');assert.equal(original.incurred_on,'2026-12-01');
 const retained=(await q("SELECT result_json FROM public.oa_idempotency_keys WHERE organization_id=$1 AND result_ref=$2 AND result_json->>'evidence_kind' IN ('expense_payment_evidence','expense_date_review','expense_classification_review')",[org,id])).rows.map(x=>x.result_json);
 assert.equal(retained.length,5);assert.ok(retained.every(x=>x.audit_id&&x.review_note));assert.equal(retained.find(x=>x.review_id===p1.review_id).paid_on,'2026-12-03');
 const historic=randomUUID(),special=randomUUID(),foreign=randomUUID(),unsupported=randomUUID(),ordinary=await create('rent',4321);
 await approve(ordinary);
 assert.equal((await post(base+'/'+ordinary+'/classification-review',{...category,expected_amount_cents:4321})).status,409);
 await q("INSERT INTO public.oa_expenses(id,organization_id,vendor_id,category,amount_cents,incurred_on,status) VALUES($1,$2,$3,'equipment',1234,'2026-12-01','paid'),($4,$2,$3,'gross_payroll',1234,'2026-12-01','paid'),($5,$6,$7,'other',1234,'2026-12-01','paid'),($8,$2,$3,'other',1234,'2026-12-01','approved')",[historic,org,i.vendor,special,foreign,other,i.otherVendor,unsupported]);
 assert.equal((await post(base+'/'+unsupported+'/paid-evidence',paid)).status,409);
 assert.equal((await post(base+'/'+special+'/date-review',{...date,expected_evidence_id:null})).status,409);
 assert.equal((await post(base+'/'+foreign+'/date-review',{...date,expected_evidence_id:null})).status,404);
 const unknown=(await read()).json.records.find(x=>x.id===historic);assert.equal(unknown.paid_on,null);assert.equal(unknown.payment_evidence_id,null);
 assert.equal((await post(base+'/'+historic+'/date-review',{...date,expected_evidence_id:null})).status,200);
 assert.equal((await post(base+'/'+historic+'/classification-review',category)).status,200);
 const final=(await read()).json.records;assert.equal(final.find(x=>x.id===historic).original_paid_on,null);assert.equal(final.find(x=>x.id===historic).paid_on,'2026-12-04');assert.ok(!final.some(x=>[special,foreign].includes(x.id)));
 for(const sql of ["UPDATE public.oa_expenses SET amount_cents=1","UPDATE public.oa_expenses SET category='supplies'","DELETE FROM public.oa_expenses","UPDATE public.oa_payments SET status='refunded'"])await assert.rejects(()=>db.businessWritePool.query(sql),e=>e.code==='42501');
 assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_payments')).rows[0].n,0);assert.equal((await q('SELECT count(*)::int AS n FROM orange_app.payment_events')).rows[0].n,0);
 const reportPath='/api/owner/financial-report';
 async function financial(query='',token=owner,target=app){const res=await target.handle(new Request(origin+reportPath+query,{headers:token?{authorization:'Bearer '+token}:{}}));return {status:res.status,json:await res.json()};}
 for(const token of [manager,clinician,ma])assert.equal((await financial('',token)).status,403);
 for(const token of [member,null])assert.equal((await financial('',token)).status,401);
 assert.equal((await financial('',owner,disabled)).status,404);
 for(const query of ['?period=day&period=month','?period=custom&start=2026-02-30&end=2026-12-06','?unknown=1','?period=custom&start=2026-12-06&end=2026-12-04'])assert.equal((await financial(query)).status,400);
 for(const period of ['day','week','month','year','quarter'])assert.equal((await financial('?period='+period+'&anchor=2026-12-06')).status,200);
 const old=(await financial('?period=custom&start=2026-12-03&end=2026-12-03')).json.report;assert.equal(old.paid_expenses.total_cents,0);
 const updated=(await financial('?period=custom&start=2026-12-04&end=2026-12-06')).json.report;assert.equal(updated.paid_expenses.total_cents,2468);assert.deepEqual(updated.paid_expenses.categories.map(x=>x.category).sort(),['supplies','utilities']);assert.equal(updated.coverage.specialist_expenses_current.find(x=>x.category==='gross_payroll').amount_cents,1234);assert.equal(updated.profitability_available,false);assert.equal(updated.coverage.payroll_cost_available,false);assert.equal(updated.payroll.unmatched_gross_expense_cents,1234);assert.equal(updated.payroll.match_available,true);assert.equal(updated.supplier.match_available,true);assert.equal(updated.inventory.known_net_cost_cents,0);assert.equal(updated.labor.known_approved_gross_cents,0);
 await q('UPDATE oa_private.workforce_identities SET active=false WHERE id=$1',[f.ids.owner]);assert.equal((await read()).status,401);assert.equal((await financial()).status,401);assert.equal((await post(path+'/date-review',date)).status,401);
});

test('canonical retained specialist matches reconcile exact supplier receipts and current full payroll without duplicate attribution',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-operational-candidate'});t.after(()=>db.close());
 const f=await seedHostedOperationalFixture({db,allowedOrigin:'https://clinic.example.invalid',businessRecords:true,businessDrafts:true,invoiceReview:true});
 const org=f.ids.org,origin=f.configuration.allowedOrigin,q=db.query;
 let at=f.at;const app=await createHostedOperationalApplication({...f.configuration,now:()=>at});
 const owner=await f.issue('owner'),manager=await f.issue('manager'),staff=await f.issue('clinician');
 const request=async(path,body,token=owner,key=randomUUID())=>{const res=await app.handle(new Request(origin+path,{headers:{authorization:'Bearer '+token,...(body===undefined?{}:{origin,'content-type':'application/json','idempotency-key':key})},...(body===undefined?{}:{method:'POST',body:JSON.stringify(body)})}));return {status:res.status,json:await res.json()};};
 await q("INSERT INTO public.oa_vendors(id,organization_id,name) VALUES($1,$2,'Demo specialist supplier')",[i.vendor,org]);
 const expense=async(category,amount)=>{const x=await request('/api/business/expenses',{vendor_id:i.vendor,category,amount_cents:amount,incurred_on:'2026-12-01',reviewed:true});assert.equal(x.status,200);const id=x.json.record.id;for(const to of ['submitted','approved'])assert.equal((await request('/api/business/expenses/'+id+'/transition',{to,reviewed:true})).status,200);return id;};
 const receive=async(unit_cost_cents)=>{const request_id=randomUUID();assert.equal((await request('/api/owner/retail/receive',{sku:f.sku,quantity:2,unit_cost_cents,request_id})).status,200);return request_id;};
 const r1=await receive(1000),r2=await receive(1500),unknown=await receive(null),e1=await expense('skincare_inventory',5000),e2=await expense('skincare_inventory',5000);
 const path=id=>'/api/business/expenses/'+id,report=async()=>{const r=await request('/api/owner/financial-report?period=month');assert.equal(r.status,200);return r.json.report;};
 const match={receipt_ids:[r1,r2],review_note:'Reviewed invented supplier receipt evidence',reviewed:true};
 assert.equal((await request(path(e1)+'/supplier-match',match,manager)).status,403);
 assert.equal((await request(path(e1)+'/supplier-match',{...match,receipt_ids:[r1,unknown]})).status,409);
 assert.equal((await request(path(e1)+'/supplier-match',{...match,receipt_ids:[r1]})).status,409);
 const key=randomUUID(),same=await Promise.all([request(path(e1)+'/supplier-match',match,owner,key),request(path(e1)+'/supplier-match',{...match,receipt_ids:[r2,r1]},owner,key)]);assert.equal(same[0].status,200);assert.deepEqual(same[0],same[1]);
 assert.equal((await request(path(e2)+'/supplier-match',match)).status,409);
 const first=(await report()).supplier;assert.equal(first.matched_supplier_expense_cents,5000);assert.equal(first.matched_receipt_cents,5000);assert.equal(first.unmatched_inventory_expense_cents,5000);assert.equal(first.unknown_receipt_units,2);
 const release={expected_match_id:same[0].json.record.review_id,review_note:'Reviewed invented supplier correction',reviewed:true};
 assert.equal((await request(path(e1)+'/supplier-release',release)).status,200);assert.equal((await request(path(e1)+'/supplier-release',release)).status,409);
 assert.equal((await request(path(e2)+'/supplier-match',match)).status,200);
 const gross=await expense('gross_payroll',2000),otherGross=await expense('gross_payroll',2000);
 const staffId=f.ids.clinician,week_start='2026-11-30';
 assert.equal((await request('/api/owner/time/rate',{staff_id:staffId,request_id:randomUUID(),effective_date:week_start,hourly_cents:2000,reason:'Reviewed invented hourly rate'})).status,200);
 at=Date.parse('2026-12-01T16:00:00Z');assert.equal((await request('/api/staff/time/clock',{action:'in',request_id:randomUUID(),off_duty_reviewed:false},staff)).status,200);
 at+=3600000;assert.equal((await request('/api/staff/time/clock',{action:'out',request_id:randomUUID(),off_duty_reviewed:false},staff)).status,200);
 at=Date.parse('2026-12-07T16:00:00Z');
 const sheet=randomUUID();assert.equal((await request('/api/staff/time/submit',{week_start,request_id:sheet},staff)).status,200);
 assert.equal((await request('/api/owner/time/decide',{id:sheet,request_id:randomUUID(),decision:'approved',note:'Reviewed invented wage evidence',meal_premium_days:0,rest_premium_days:0,reviewed:true})).status,200);
 const prepared=(await request('/api/owner/time/export?week_start='+week_start)).json.export;assert.equal(prepared.gross_preparation_cents,2000);
 const pay={week_start,expected_match_id:null,expected_approval_digest:prepared.approval_digest,review_note:'Reviewed invented payroll expense evidence',reviewed:true};
 assert.equal((await request(path(gross)+'/payroll-match',{...pay,expected_approval_digest:'a'.repeat(64)})).status,409);
 const matched=await request(path(gross)+'/payroll-match',pay);assert.equal(matched.status,200);assert.equal((await request(path(otherGross)+'/payroll-match',pay)).status,409);
 const current=await report();assert.equal(current.payroll.matched_gross_cents,2000);assert.equal(current.payroll.unmatched_gross_expense_cents,2000);assert.equal(current.cash.expenses_cents,0);assert.equal(current.profitability_available,false);
 assert.equal((await request('/api/owner/time/reopen',{id:sheet,request_id:randomUUID(),note:'Reviewed invented premium correction',reviewed:true})).status,200);
 const stale=(await report()).payroll;assert.equal(stale.matched_gross_cents,0);assert.equal(stale.unmatched_gross_expense_cents,4000);assert.equal(stale.stale_match_count,1);
 assert.equal((await q("SELECT count(*)::int AS n FROM public.oa_idempotency_keys WHERE result_json->>'evidence_kind' IN ('supplier_match','supplier_release','payroll_match')")).rows[0].n,4);
 assert.equal((await q("SELECT count(*)::int AS n FROM public.oa_expenses WHERE status='approved' AND category IN ('skincare_inventory','gross_payroll')")).rows[0].n,4);
 assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_payments')).rows[0].n,0);
 assert.equal((await q('SELECT count(*)::int AS n FROM orange_app.payment_events')).rows[0].n,0);
});

test('protected canonical draft cart reuses local reference policy and authoritative session with no commerce activation',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-operational-candidate'});t.after(()=>db.close());
 const f=await seedHostedOperationalFixture({db,allowedOrigin:'https://clinic.example.invalid',memberCart:true}),q=db.query,org=f.ids.org,origin=f.configuration.allowedOrigin;
 const second=u(320),secondContact=u(321),foreign=u(322),foreignContact=u(323);
 for(const [member,contact,clinic,subject,sid] of [[second,secondContact,org,'member-two','session-two'],[foreign,foreignContact,f.ids.other,'foreign-member','foreign-session']]){
  await q("INSERT INTO public.oa_contacts(id,organization_id,display_name) VALUES($1,$2,'Synthetic second contact')",[contact,clinic]);
  await q("INSERT INTO orange_app.members(id,auth_subject,display_name,status) VALUES($1,$2,'Synthetic other member','active')",[member,subject]);
  await q('INSERT INTO oa_private.member_business_links(organization_id,member_id,contact_id,issuer,active) VALUES($1,$2,$3,$4,true)',[clinic,member,contact,f.issuer]);
  await q('INSERT INTO oa_private.checkin_sessions(organization_id,member_id,session_hash,issued_at,expires_at) VALUES($1,$2,$3,$4,$5)',[clinic,member,hashHostedSession({issuer:f.issuer,audience:'member',subject,sid}),new Date(f.at-1000),new Date(f.at+300000)]);
 }
 const app=await createHostedOperationalApplication(f.configuration);
 await assert.rejects(()=>createHostedOperationalApplication({...f.configuration,allowSyntheticMemberCart:false}));
 const member=await f.issue('member','member',false,'session-a'),other=await f.issue('member-two','member',false,'session-two'),foreignToken=await f.issue('foreign-member','member',false,'foreign-session'),owner=await f.issue('owner'),manager=await f.issue('manager');
 const call=async(path,token=member,body,extra={})=>{const res=await app.handle(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{...(token?{authorization:'Bearer '+token}:{}),...(body===undefined?{}:{origin,'content-type':'application/json'}),...extra},...(body===undefined?{}:{body:JSON.stringify(body)})}));return {status:res.status,json:await res.json(),headers:res.headers};};
 const read='/api/member/cart',update=read+'/update',command=(items,expected_revision=0,operation='replace')=>({items,expected_revision,operation});
 const empty=await call(read);assert.equal(empty.status,200);assert.equal(empty.headers.get('cache-control'),'no-store');assert.equal(empty.json.cart.revision,0);assert.deepEqual(empty.json.cart.lines,[]);
 assert.ok((await call('/api/private/session')).json.workspaces.includes('cart'));
 for(const token of [owner,manager,foreignToken,await f.issue('member','member',false),null])assert.equal((await call(read,token)).status,401);
 assert.equal((await call(read+'?member_id='+second)).status,400);
 const first=command([[f.sku,2],['iv_basic_hydration',1],['membership_wellness',1]]);
 const saved=await call(update,member,first);assert.equal(saved.status,200);assert.equal(saved.json.cart.revision,1);assert.equal(saved.json.cart.one_time_cents,63000);assert.equal(saved.json.cart.recurring_monthly_cents,9900);assert.equal(saved.json.cart.billing,'disabled');assert.equal(saved.json.cart.order,'draft_only');assert.equal(saved.json.cart.clinical_clearance,'not_granted');
 assert.deepEqual((await call(update,member,first)).json,saved.json);
 assert.equal((await call(update,member,command([[f.sku,3]],0))).status,409);
 for(const bad of [command([[f.sku,11]],1),command([[f.sku,1],[f.sku,2]],1),command([['iv_basic_hydration',1],['iv_full_plenish',1]],1),command([['iv_basic_hydration',1]],1,'import_retail'),command([[f.sku,1,1]],1),{...command([],1),member_id:second}])assert.equal((await call(update,member,bad)).status,400);
 assert.equal((await call(update,member,command([],1),{origin:'https://other.example.invalid'})).status,403);
 const merged=await call(update,member,command([[f.sku,3]],1,'import_retail'));assert.equal(merged.status,200);assert.equal(merged.json.cart.revision,2);assert.equal(merged.json.cart.selections.find(row=>row[0]===f.sku)[1],3);assert.equal(merged.json.cart.lines.length,3);
 assert.deepEqual((await call(update,member,command([[f.sku,3]],1,'import_retail'))).json,merged.json);
 const conflict=await Promise.all([call(update,member,command([[f.sku,4]],2)),call(update,member,command([[f.sku,5]],2))]);assert.deepEqual(conflict.map(v=>v.status).sort(),[200,409]);
 const own=await call(read,other);assert.deepEqual(own.json.cart.selections,[]);assert.equal((await call(update,other,command([[f.sku,1]]))).status,200);
 assert.equal((await call(read,other)).json.cart.selections[0][1],1);assert.equal((await call(read)).json.cart.revision,3);
 const restarted=await createHostedOperationalApplication(f.configuration);assert.equal((await restarted.handle(new Request(origin+read,{headers:{authorization:'Bearer '+member}}))).status,200);
 await assert.rejects(()=>db.historyPool.query('INSERT INTO oa_private.member_draft_carts(organization_id,member_id) VALUES($1,$2)',[f.ids.other,foreign]),{code:'42501'});
 for(const sql of ['DELETE FROM oa_private.member_draft_carts','UPDATE oa_private.member_draft_carts SET member_id=gen_random_uuid()','SELECT * FROM orange_app.orders','SELECT * FROM public.oa_payments'])await assert.rejects(()=>db.historyPool.query(sql),{code:'42501'});
 for(const role of ['anon','authenticated'])await assert.rejects(()=>db.asBrowserRole(role,query=>query('SELECT * FROM oa_private.member_draft_carts')),{code:'42501'});
 await q('UPDATE oa_private.checkin_sessions SET revoked_at=$3 WHERE organization_id=$1 AND member_id=$2',[org,f.memberId,new Date(f.at)]);
 assert.equal((await call(read)).status,401);assert.equal((await call(update,member,command([],3))).status,401);
 assert.equal((await call(read,other)).status,200);
 assert.equal((await q('SELECT count(*)::int AS n FROM oa_private.member_draft_carts')).rows[0].n,2);
 for(const table of ['orange_app.orders','orange_app.payment_events','orange_app.benefit_grants','orange_app.redemptions','public.oa_payments'])assert.equal((await q('SELECT count(*)::int AS n FROM '+table)).rows[0].n,0);
 assert.equal((await call('/api/member/checkout',other,{})).status,404);
});

test('canonical guest draft capture, separate preference and durable suppression, proof-linked own history only',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-operational-candidate'});t.after(()=>db.close());
 const f=await seedHostedOperationalFixture({db,allowedOrigin:'https://clinic.example.invalid',memberCart:true,guestRetail:true}),q=db.query,org=f.ids.org,origin=f.configuration.allowedOrigin;
 const second=u(330),secondContact=u(331),foreign=u(332),foreignContact=u(333);
 for(const [id,contact,clinic,subject,sid] of [[second,secondContact,org,'guest-link-two','session-two'],[foreign,foreignContact,f.ids.other,'guest-link-foreign','session-foreign']]){
  await q("INSERT INTO public.oa_contacts(id,organization_id,display_name,email) VALUES($1,$2,'Synthetic other member','demo-same@example.invalid')",[contact,clinic]);
  await q("INSERT INTO orange_app.members(id,auth_subject,display_name,status) VALUES($1,$2,'Synthetic other member','active')",[id,subject]);
  await q('INSERT INTO oa_private.member_business_links(organization_id,member_id,contact_id,issuer,active) VALUES($1,$2,$3,$4,true)',[clinic,id,contact,f.issuer]);
  await q('INSERT INTO oa_private.checkin_sessions(organization_id,member_id,session_hash,issued_at,expires_at) VALUES($1,$2,$3,$4,$5)',[clinic,id,hashHostedSession({issuer:f.issuer,audience:'member',subject,sid}),new Date(f.at-1000),new Date(f.at+300000)]);
 }
 const app=await createHostedOperationalApplication(f.configuration);
 await assert.rejects(()=>createHostedOperationalApplication({...f.configuration,allowSyntheticGuestRetail:false}));
 const member=await f.issue('member','member',false,'session-a'),other=await f.issue('guest-link-two','member',false,'session-two'),foreignToken=await f.issue('guest-link-foreign','member',false,'session-foreign'),owner=await f.issue('owner'),manager=await f.issue('manager');
 const call=async(path,token=null,body,extra={})=>{const res=await app.handle(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{...(token?{authorization:'Bearer '+token}:{}),...(body===undefined?{}:{origin,'content-type':'application/json'}),...extra},...(body===undefined?{}:{body:JSON.stringify(body)})}));return {status:res.status,json:await res.json()};};
 const capture='/api/guest-retail/checkout',list='/api/owner/guest-retail',link='/api/member/guest-retail/link',history='/api/member/guest-retail';
 const fields={request_id:randomUUID(),first_name:'Demo',last_name:'Customer Guest',email:'demo-same@example.invalid',items:[[f.sku,2]],email_marketing:true,checkout_token:'a'.repeat(64)};
 for(const invalid of [{...fields,email:'real@example.com'},{...fields,items:[['iv_basic_hydration',1]]},{...fields,checkout_token:'short'},{...fields,email_marketing:'true'},{...fields,member_id:second}])assert.equal((await call(capture,null,invalid)).status,400);
 assert.equal((await call(capture,member,fields)).status,403);assert.equal((await call(capture,null,fields,{cookie:'demo=1'})).status,403);assert.equal((await call(capture,null,fields,{origin:'https://other.example.invalid'})).status,403);
 const submitted=await Promise.all([call(capture,null,fields),call(capture,null,fields)]);
 assert.equal(submitted[0].status,200);assert.deepEqual(submitted[0],submitted[1]);
 const d=submitted[0].json.draft;assert.equal(d.status,'draft_only');assert.equal(d.payment,'disabled');assert.equal(d.email_verified,false);assert.equal(d.marketing_eligible,false);assert.equal(d.account_created,false);assert.equal(d.subtotal_cents,58000);
 assert.equal(JSON.stringify(d).includes(fields.checkout_token),false);
 assert.equal((await call(capture,null,{...fields,email_marketing:false})).status,409);
 assert.equal((await call(capture,null,{...fields,request_id:randomUUID()})).status,409);
 assert.equal((await q('SELECT count(*)::int AS n FROM oa_private.guest_retail_drafts')).rows[0].n,1);
 const draftRow=(await q('SELECT contact_id,proof_hash FROM oa_private.guest_retail_drafts WHERE id=$1',[d.id])).rows[0];assert.notEqual(draftRow.contact_id,secondContact);assert.notEqual(draftRow.proof_hash,fields.checkout_token);
 assert.equal((await q('SELECT email FROM public.oa_contacts WHERE id=$1',[draftRow.contact_id])).rows[0].email,fields.email);
 assert.equal((await q('SELECT requested,disclosure_version FROM oa_private.guest_retail_preferences WHERE draft_id=$1',[d.id])).rows[0].requested,true);
 assert.equal((await call(list,manager)).status,403);assert.equal((await call(list,member)).status,401);assert.equal((await call(history,owner)).status,401);
 assert.deepEqual((await call(history,other)).json.history.records,[]);
 const view=(await call(list+'?search=demo-same',owner)).json;assert.equal(view.eligible_recipients,0);assert.equal(view.records[0].email_preference,'requested_pending_verification');assert.equal(view.records[0].account_linked,false);
 assert.equal(JSON.stringify(view).includes(draftRow.proof_hash),false);
 const proof={draft_id:d.id,checkout_token:fields.checkout_token,reviewed:true};
 assert.equal((await call(link,member,{...proof,checkout_token:'c'.repeat(64)})).status,404);
 assert.equal((await call(link,member,{...proof,reviewed:false})).status,400);
 assert.equal((await call(link,foreignToken,proof)).status,401);assert.equal((await call(link,await f.issue('member','member',false),proof)).status,401);
 assert.equal((await call(list+'/suppress',manager,{draft_id:d.id})).status,403);
 assert.equal((await call(list+'/suppress',owner,{draft_id:d.id})).status,200);
 assert.equal((await call(list+'/suppress',owner,{draft_id:d.id})).status,200);
 const noOpt=await call(capture,null,{...fields,request_id:randomUUID(),checkout_token:'b'.repeat(64),email_marketing:false});
 assert.equal(noOpt.status,200);assert.notEqual(noOpt.json.draft.id,d.id);
 assert.equal((await q('SELECT requested FROM oa_private.guest_retail_preferences WHERE draft_id=$1',[noOpt.json.draft.id])).rows[0].requested,false);
 const [a,b]=await Promise.all([call(link,member,proof),call(link,other,proof)]);
 assert.deepEqual([a.status,b.status].sort(),[200,409]);const winner=a.status===200?member:other,loser=a.status===200?other:member;
 assert.equal((await call(link,winner,proof)).status,200);assert.equal((await call(link,loser,proof)).status,409);
 const records=(await call(history,winner)).json.history.records;assert.equal(records.length,1);assert.equal(records[0].id,d.id);assert.equal(records[0].status,'draft_only');assert.equal(JSON.stringify(records).includes(fields.email),false);assert.deepEqual((await call(history,loser)).json.history.records,[]);
 const after=(await call(list+'?search=demo-same',owner)).json;
 assert.equal(after.records.length,2);assert.ok(after.records.every(row=>row.email_preference==='suppressed'&&!row.marketing_eligible));assert.equal(after.records.filter(row=>row.account_linked).length,1);
 assert.equal((await q('SELECT count(*)::int AS n FROM oa_private.guest_retail_suppressions')).rows[0].n,1);
 assert.equal((await q('SELECT count(*)::int AS n FROM oa_private.guest_retail_links')).rows[0].n,1);
 assert.equal((await q('SELECT count(*)::int AS n FROM orange_app.members')).rows[0].n,3);
 const restarted=await createHostedOperationalApplication(f.configuration);
 const recovered=await restarted.handle(new Request(origin+history,{headers:{authorization:'Bearer '+winner}}));assert.deepEqual((await recovered.json()).history.records,records);
 for(const sql of ['SELECT email FROM oa_private.guest_retail_drafts','SELECT * FROM oa_private.guest_retail_preferences','UPDATE oa_private.guest_retail_links SET member_id=gen_random_uuid()','DELETE FROM oa_private.guest_retail_links'])await assert.rejects(()=>db.historyPool.query(sql),{code:'42501'});
 for(const sql of ['DELETE FROM oa_private.guest_retail_suppressions','UPDATE oa_private.guest_retail_preferences SET requested=false','UPDATE oa_private.guest_retail_drafts SET email=\'demo-other@example.invalid\''])await assert.rejects(()=>db.runtimePool.query(sql),{code:'42501'});
 await assert.rejects(()=>db.historyPool.query("INSERT INTO oa_private.guest_retail_links(organization_id,draft_id,member_id,linked_at,proof_method) VALUES($1,$2,$3,now(),'authenticated_account_and_draft_code')",[f.ids.other,d.id,foreign]),{code:'42501'});
 for(const role of ['anon','authenticated'])await assert.rejects(()=>db.asBrowserRole(role,query=>query('SELECT * FROM oa_private.guest_retail_drafts')),{code:'42501'});
 await q('UPDATE oa_private.checkin_sessions SET revoked_at=$2 WHERE organization_id=$1',[org,new Date(f.at)]);
 assert.equal((await call(history,winner)).status,401);assert.equal((await call(link,winner,proof)).status,401);
 for(const table of ['orange_app.orders','orange_app.payment_events','orange_app.benefit_grants','orange_app.redemptions','public.oa_payments','public.oa_invoices'])assert.equal((await q('SELECT count(*)::int AS n FROM '+table)).rows[0].n,0);
});

test('canonical immutable guest order evidence requires exact retained settlement and separate authenticated paid history permission',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-operational-candidate'});t.after(()=>db.close());
 const f=await seedHostedOperationalFixture({db,allowedOrigin:'https://clinic.example.invalid',businessRecords:true,businessDrafts:true,invoiceReview:true,guestRetail:true}),q=db.query,org=f.ids.org,origin=f.configuration.allowedOrigin;
 const second=u(340),secondContact=u(341),foreign=u(342),foreignContact=u(343);
 for(const [id,contact,clinic,subject,sid] of [[second,secondContact,org,'guest-purchase-two','session-two'],[foreign,foreignContact,f.ids.other,'guest-purchase-foreign','session-foreign']]){
  await q("INSERT INTO public.oa_contacts(id,organization_id,display_name,email) VALUES($1,$2,'Synthetic other member','demo-purchase@example.invalid')",[contact,clinic]);
  await q("INSERT INTO orange_app.members(id,auth_subject,display_name,status) VALUES($1,$2,'Synthetic other member','active')",[id,subject]);
  await q('INSERT INTO oa_private.member_business_links(organization_id,member_id,contact_id,issuer,active) VALUES($1,$2,$3,$4,true)',[clinic,id,contact,f.issuer]);
  await q('INSERT INTO oa_private.checkin_sessions(organization_id,member_id,session_hash,issued_at,expires_at) VALUES($1,$2,$3,$4,$5)',[clinic,id,hashHostedSession({issuer:f.issuer,audience:'member',subject,sid}),new Date(f.at-1000),new Date(f.at+300000)]);
 }
 await q("INSERT INTO public.oa_service_prices(organization_id,code,description,unit_price_cents,active) VALUES($1,$2,'Synthetic retained skincare',29000,true),($1,'demo-mismatched-retail','Unrelated reviewed line',58000,true)",[org,f.sku]);
 const app=await createHostedOperationalApplication(f.configuration),owner=await f.issue('owner'),manager=await f.issue('manager'),member=await f.issue('member','member',false,'session-a'),other=await f.issue('guest-purchase-two','member',false,'session-two'),foreignToken=await f.issue('guest-purchase-foreign','member',false,'session-foreign');
 async function call(path,token,body,key=randomUUID(),target=app,extra={}){
  const headers={...(token?{authorization:'Bearer '+token}:{}),...(body===undefined?{}:{origin,'content-type':'application/json',...(path.startsWith('/api/business/')?{'idempotency-key':key}:{})}),...extra};
  const res=await target.handle(new Request(origin+path,{method:body===undefined?'GET':'POST',headers,...(body===undefined?{}:{body:JSON.stringify(body)})}));
  return {status:res.status,json:await res.json()};
 }
 const base='/api/business/invoices',capture='/api/guest-retail/checkout',link='/api/member/guest-retail/link',paid='/api/member/guest-retail/paid-link',history='/api/member/guest-retail';
 const proof=(draft,token)=>({draft_id:draft,checkout_token:token,reviewed:true});
 const order=draft=>'/api/business/guest-retail/'+draft+'/order-evidence';
 const payload=invoice=>({invoice_id:invoice,review_note:'Reviewed exact synthetic guest settlement',reviewed:true});
 const makeDraft=async(token)=>{
  const result=await call(capture,null,{request_id:randomUUID(),first_name:'Demo',last_name:'Customer Purchase',email:'demo-purchase@example.invalid',items:[[f.sku,2]],email_marketing:false,checkout_token:token});
  assert.equal(result.status,200);
  const id=result.json.draft.id;
  return {id,contact:(await q('SELECT contact_id FROM oa_private.guest_retail_drafts WHERE organization_id=$1 AND id=$2',[org,id])).rows[0].contact_id};
 };
 const makeInvoice=async(contact,code=f.sku,quantity=2)=>{
  const result=await call(base,owner,{customer_id:contact,currency:'USD',line_items:[{code,quantity}],reviewed:true});assert.equal(result.status,200);
  return result.json.record.id;
 };
 const issue=async invoice=>assert.equal((await call(base+'/'+invoice+'/transition',owner,{expected_status:'draft',to:'issued',review_note:'Reviewed fictional invoice',reviewed:true})).status,200);
 const receipt=async(invoice,amount,balance)=>{
  const result=await call(base+'/'+invoice+'/receipt',owner,{expected_balance_cents:balance,amount_cents:amount,method:'cash',review_note:'Already received invented evidence',reviewed:true});assert.equal(result.status,200);
  return result.json.record.payment_id;
 };
 const returnFunds=async payment=>{
  const path='/api/business/receipts/'+payment;
  const recognition=await call(path+'/recognition',owner,{expected_review_id:null,expected_amount_cents:29000,earned_cents:20000,review_note:'Reviewed invented recognition',reviewed:true});assert.equal(recognition.status,200);
  const correction=await call(path+'/refund-evidence',owner,{expected_review_id:recognition.json.record.review_id,expected_amount_cents:29000,expected_refunded_cents:0,amount_cents:1000,earned_refund_cents:1000,receivable_reopened:true,review_note:'Reviewed already returned invented funds',reviewed:true});assert.equal(correction.status,200);
 };
 const token='d'.repeat(64),d=await makeDraft(token),privateProof=proof(d.id,token);
 assert.notEqual(d.contact,secondContact);
 assert.equal((await call(link,member,privateProof)).status,200);
 assert.equal((await call(paid,member,privateProof)).status,409);
 const inv=await makeInvoice(d.contact);
 for(const role of [manager])assert.equal((await call(order(d.id),role,payload(inv))).status,403);
 for(const role of [member,null])assert.equal((await call(order(d.id),role,payload(inv))).status,401);
 assert.equal((await call(order(d.id),owner,payload(inv),randomUUID(),app,{origin:'https://other.example.invalid'})).status,403);
 assert.equal((await call(order(d.id),owner,payload(inv))).status,409);
 assert.equal((await call(order(d.id),owner,{...payload(inv),reviewed:false})).status,400);
 await issue(inv);
 const first=await receipt(inv,29000,58000);
 assert.equal((await call(order(d.id),owner,payload(inv))).status,409);
 const last=await receipt(inv,29000,29000);
 const wrong=await makeInvoice(d.contact,'demo-mismatched-retail',1);await issue(wrong);await receipt(wrong,58000,58000);
 assert.equal((await call(order(d.id),owner,payload(wrong))).status,409);
 const unrelated=await makeInvoice(secondContact);await issue(unrelated);await receipt(unrelated,58000,58000);
 assert.equal((await call(order(d.id),owner,payload(unrelated))).status,409);
 const unproved=(await q("INSERT INTO public.oa_invoices(organization_id,contact_id,status,currency,total_cents,balance_cents) VALUES($1,$2,'paid','USD',58000,0) RETURNING id",[org,d.contact])).rows[0].id;
 await q("INSERT INTO public.oa_payments(organization_id,invoice_id,amount_cents,method,status) VALUES($1,$2,58000,'cash','succeeded')",[org,unproved]);
 assert.equal((await call(order(d.id),owner,payload(unproved))).status,409);
 const before=(await q("SELECT count(*)::int AS n FROM public.oa_payments")).rows[0].n;
 const key=randomUUID(),saved=await Promise.all([call(order(d.id),owner,payload(inv),key),call(order(d.id),owner,payload(inv),key)]);
 assert.equal(saved[0].status,200);assert.deepEqual(saved[0],saved[1]);
 const record=saved[0].json.record;assert.equal(record.status,'paid_at_review');assert.equal(record.total_cents,58000);assert.equal(record.payment_execution,'disabled');
 assert.equal(record.lines.length,1);assert.equal(record.lines[0].sku,f.sku);assert.equal(record.lines[0].quantity,2);assert.equal(record.lines[0].unit_price_cents,29000);assert.equal(record.lines[0].total_cents,58000);
 assert.deepEqual(record.receipts.map(r=>r.payment_id).sort(),[first,last].sort());
 assert.ok(!Object.hasOwn(record,'review_note')&&!Object.hasOwn(record,'actor_id'));
 assert.equal((await call(order(d.id),owner,payload(inv))).status,409);
 assert.equal((await call(order(d.id),owner,{...payload(inv),review_note:'Changed evidence'},key)).status,409);
 assert.equal((await q("SELECT count(*)::int AS n FROM public.oa_payments")).rows[0].n,before);
 const listing=(await call('/api/owner/guest-retail',owner)).json;
 assert.equal(listing.records[0].purchase_evidence_id,record.id);assert.equal(listing.records[0].current_invoice_status,'paid');assert.equal(listing.eligible_recipients,0);
 assert.deepEqual((await call(history,member)).json.history.purchases,[]);
 assert.deepEqual((await call(history,other)).json.history.purchases,[]);
 assert.equal((await call(paid,member,{...privateProof,checkout_token:'e'.repeat(64)})).status,404);
 assert.equal((await call(paid,other,privateProof)).status,409);
 assert.equal((await call(paid,foreignToken,privateProof)).status,401);
 assert.equal((await call(paid,member,{...privateProof,reviewed:false})).status,400);
 const linked=await Promise.all([call(paid,member,privateProof),call(paid,member,privateProof)]);
 assert.equal(linked[0].status,200);assert.deepEqual(linked[0],linked[1]);assert.equal(linked[0].json.link.status,'linked_paid_history');
 let purchases=(await call(history,member)).json.history.purchases;
 assert.equal(purchases.length,1);assert.equal(purchases[0].evidence_id,record.id);assert.equal(purchases[0].current_settlement_verified,true);
 assert.deepEqual(purchases[0].lines,record.lines);assert.deepEqual(purchases[0].receipts,record.receipts);
 assert.equal(JSON.stringify(purchases).includes('demo-purchase@example.invalid'),false);assert.equal(JSON.stringify(purchases).includes(token),false);
 const original=(await q('SELECT result_json FROM public.oa_idempotency_keys WHERE id=$1',[record.id])).rows[0].result_json;
 const update=await db.businessWritePool.query("UPDATE public.oa_idempotency_keys SET result_json='{}'::jsonb WHERE id=$1 RETURNING id",[record.id]);assert.equal(update.rowCount,0);
 await assert.rejects(()=>db.historyPool.query("UPDATE oa_private.guest_retail_paid_links SET member_id=gen_random_uuid()"),{code:'42501'});
 await assert.rejects(()=>db.historyPool.query("SELECT * FROM public.oa_payments"),{code:'42501'});
 await assert.rejects(()=>db.runtimePool.query("SELECT * FROM oa_private.guest_paid_history"),{code:'42501'});
 for(const role of ['anon','authenticated'])await assert.rejects(()=>db.asBrowserRole(role,query=>query('SELECT * FROM oa_private.guest_retail_paid_links')),{code:'42501'});
 await returnFunds(first);
 purchases=(await call(history,member)).json.history.purchases;
 assert.equal(purchases.length,1);assert.equal(purchases[0].current_settlement_verified,false);assert.equal(purchases[0].current_invoice_status,'partially_paid');assert.equal(purchases[0].current_balance_cents,1000);assert.equal(purchases[0].total_cents,58000);
 assert.deepEqual(purchases[0].lines,record.lines);assert.deepEqual(purchases[0].receipts,record.receipts);
 assert.deepEqual((await q('SELECT result_json FROM public.oa_idempotency_keys WHERE id=$1',[record.id])).rows[0].result_json,original);
 const secondToken='f'.repeat(64),d2=await makeDraft(secondToken),proof2=proof(d2.id,secondToken);assert.equal((await call(link,other,proof2)).status,200);
 const invoice2=await makeInvoice(d2.contact);await issue(invoice2);const payment2=await receipt(invoice2,29000,58000);await receipt(invoice2,29000,29000);
 assert.equal((await call(order(d2.id),owner,payload(invoice2))).status,200);
 await returnFunds(payment2);
 assert.equal((await call(paid,other,proof2)).status,409);assert.deepEqual((await call(history,other)).json.history.purchases,[]);
 const restarted=await createHostedOperationalApplication(f.configuration);
 assert.deepEqual((await call(history,member,undefined,randomUUID(),restarted)).json.history.purchases,purchases);
 await q('UPDATE oa_private.checkin_sessions SET revoked_at=$3 WHERE organization_id=$1 AND member_id=$2',[org,f.memberId,new Date(f.at)]);
 assert.equal((await call(history,member)).status,401);assert.equal((await call(paid,member,privateProof)).status,401);
 assert.equal((await q('SELECT count(*)::int AS n FROM oa_private.guest_retail_paid_links')).rows[0].n,1);
 for(const table of ['orange_app.orders','orange_app.payment_events','orange_app.benefit_grants','orange_app.redemptions','public.oa_inventory_movements'])assert.equal((await q('SELECT count(*)::int AS n FROM '+table)).rows[0].n,0);
});

test('canonical synthetic membership paid periods require settled evidence and retain renewal, cancellation and refunded grant history',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-operational-candidate'});t.after(()=>db.close());
 let clock=Date.UTC(2026,0,31,12);
 const f=await seedHostedOperationalFixture({db,allowedOrigin:'https://clinic.example.invalid',at:clock,businessRecords:true,businessDrafts:true,invoiceReview:true,membershipPeriods:true}),q=db.query,org=f.ids.org,origin=f.configuration.allowedOrigin;
 const otherId=u(350),otherContact=u(351),foreignId=u(352),foreignContact=u(353);
 for(const [id,contact,clinic,subject] of [[otherId,otherContact,org,'period-other'],[foreignId,foreignContact,f.ids.other,'period-foreign']]){
  await q("INSERT INTO public.oa_contacts(id,organization_id,display_name) VALUES($1,$2,'Synthetic other membership')",[contact,clinic]);
  await q("INSERT INTO orange_app.members(id,auth_subject,display_name,status) VALUES($1,$2,'Synthetic other membership','active')",[id,subject]);
  await q('INSERT INTO oa_private.member_business_links(organization_id,member_id,contact_id,issuer,active) VALUES($1,$2,$3,$4,true)',[clinic,id,contact,f.issuer]);
 }
 await q("INSERT INTO public.oa_service_prices(organization_id,code,description,unit_price_cents,active) VALUES($1,'membership_wellness','Synthetic Wellness',9900,true),($1,'membership_elite','Synthetic Elite',39900,true),($1,'demo-unrelated','Synthetic unrelated service',9900,true)",[org]);
 const config={...f.configuration,now:()=>clock},app=await createHostedOperationalApplication(config);
 await assert.rejects(()=>createHostedOperationalApplication({...config,allowSyntheticMembershipPeriods:false}));
 const owner=await f.issue('owner'),manager=await f.issue('manager');
 let member=await f.issue('member','member',false,'session-a');
 const session=async(id,subject,sid,clinic=org)=>{
  await q('INSERT INTO oa_private.checkin_sessions(organization_id,member_id,session_hash,issued_at,expires_at) VALUES($1,$2,$3,$4,$5)',[clinic,id,hashHostedSession({issuer:f.issuer,audience:'member',subject,sid}),new Date(clock-1000),new Date(clock+300000)]);
  return f.issue(subject,'member',false,sid);
 };
 let other=await session(otherId,'period-other','session-other'),foreign=await session(foreignId,'period-foreign','session-foreign',f.ids.other);
 async function call(path,token,body,key=randomUUID(),extra={},target=app){
  const headers={...(token?{authorization:'Bearer '+token}:{}),...(body===undefined?{}:{origin,'content-type':'application/json',...(path.startsWith('/api/business/')?{'idempotency-key':key}:{})}),...extra};
  const res=await target.handle(new Request(origin+path,{method:body===undefined?'GET':'POST',headers,...(body===undefined?{}:{body:JSON.stringify(body)})}));
  return {status:res.status,json:await res.json()};
 }
 const base='/api/business/invoices',period=id=>'/api/business/members/'+id+'/paid-period',cancel='/api/member/membership/cancel-period',dashboard='/api/member/dashboard';
 const body=invoice=>({invoice_id:invoice,review_note:'Reviewed exact invented membership period settlement',reviewed:true});
 const makeInvoice=async(contact,code='membership_wellness')=>{
  const x=await call(base,owner,{customer_id:contact,currency:'USD',line_items:[{code,quantity:1}],reviewed:true});assert.equal(x.status,200);return x.json.record.id;
 };
 const issue=async invoice=>assert.equal((await call(base+'/'+invoice+'/transition',owner,{expected_status:'draft',to:'issued',review_note:'Reviewed fictional membership invoice',reviewed:true})).status,200);
 const receipt=async(invoice,amount,balance)=>{
  const x=await call(base+'/'+invoice+'/receipt',owner,{expected_balance_cents:balance,amount_cents:amount,method:'cash',review_note:'Already received invented evidence',reviewed:true});assert.equal(x.status,200);return x.json.record.payment_id;
 };
 const settled=async(contact,code='membership_wellness',amount=9900)=>{const invoice=await makeInvoice(contact,code);await issue(invoice);const payment=await receipt(invoice,amount,amount);return {invoice,payment};};
 const refund=async(payment,amount=9900)=>{
  const path='/api/business/receipts/'+payment;
  const recognition=await call(path+'/recognition',owner,{expected_review_id:null,expected_amount_cents:amount,earned_cents:0,review_note:'Reviewed invented deferred membership funds',reviewed:true});assert.equal(recognition.status,200);
  const correction=await call(path+'/refund-evidence',owner,{expected_review_id:recognition.json.record.review_id,expected_amount_cents:amount,expected_refunded_cents:0,amount_cents:amount,earned_refund_cents:0,receivable_reopened:true,review_note:'Reviewed already returned invented membership funds',reviewed:true});assert.equal(correction.status,200);
 };
 const inv=await makeInvoice(f.ids.contact);
 for(const token of [member,null])assert.equal((await call(period(f.memberId),token,body(inv))).status,401);
 assert.equal((await call(period(f.memberId),manager,body(inv))).status,403);
 assert.equal((await call(period(f.memberId),owner,body(inv),randomUUID(),{origin:'https://other.example.invalid'})).status,403);
 assert.equal((await call(period(f.memberId),owner,{...body(inv),reviewed:false})).status,400);
 assert.equal((await call(period(f.memberId),owner,body(inv))).status,409);
 await issue(inv);await receipt(inv,3000,9900);
 assert.equal((await call(period(f.memberId),owner,body(inv))).status,409);
 await receipt(inv,6900,6900);
 assert.equal((await call(period(otherId),owner,body(inv))).status,409);
 assert.equal((await call(period(foreignId),owner,body(inv))).status,404);
 const wrong=await settled(f.ids.contact,'demo-unrelated');
 assert.equal((await call(period(f.memberId),owner,body(wrong.invoice))).status,409);
 const unproved=(await q("INSERT INTO public.oa_invoices(organization_id,contact_id,status,currency,total_cents,balance_cents) VALUES($1,$2,'paid','USD',9900,0) RETURNING id",[org,f.ids.contact])).rows[0].id;
 await q("INSERT INTO public.oa_payments(organization_id,invoice_id,amount_cents,method,status) VALUES($1,$2,9900,'cash','succeeded')",[org,unproved]);
 assert.equal((await call(period(f.memberId),owner,body(unproved))).status,409);
 const paidBefore=(await q('SELECT count(*)::int AS n FROM public.oa_payments')).rows[0].n;
 const key=randomUUID(),replay=await Promise.all([call(period(f.memberId),owner,body(inv),key),call(period(f.memberId),owner,body(inv),key)]);
 assert.equal(replay[0].status,200);assert.deepEqual(replay[0],replay[1]);const first=replay[0].json.record;
 assert.equal(first.plan,'wellness');assert.equal(first.credit_quantity,1);assert.equal(first.total_cents,9900);assert.equal(first.period_start,'2026-01-31T12:00:00.000Z');assert.equal(first.period_end,'2026-02-28T12:00:00.000Z');assert.equal(first.receipts.length,2);assert.equal(first.redemption,'disabled');assert.equal(first.expirationApproved,false);
 assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_payments')).rows[0].n,paidBefore);
 assert.equal((await call(period(f.memberId),owner,body(inv))).status,409);
 assert.equal((await call(period(f.memberId),owner,{...body(inv),review_note:'Different invented review'},key)).status,409);
 let own=(await call(dashboard,member)).json.dashboard;
 assert.equal(own.synthetic_membership_periods.length,1);assert.equal(own.synthetic_membership_periods[0].current_settlement_verified,true);assert.equal(own.grants[0].payment_state,'synthetic_membership_paid_period');assert.equal(own.available_credits,0);assert.equal(own.recorded_unused_quantity,1);
 assert.deepEqual((await call(dashboard,other)).json.dashboard.synthetic_membership_periods,[]);
 assert.equal((await call(dashboard,foreign)).status,401);
 const secondMember=await settled(otherContact,'membership_elite',39900);
 const secondProof=await call(period(otherId),owner,body(secondMember.invoice));assert.equal(secondProof.status,200);assert.equal(secondProof.json.record.credit_quantity,2);
 await refund(secondMember.payment,39900);
 let otherHistory=(await call(dashboard,other)).json.dashboard;assert.equal(otherHistory.synthetic_membership_periods[0].current_settlement_verified,false);assert.equal(otherHistory.recorded_unused_quantity,2);assert.equal(otherHistory.grants[0].payment_state,'synthetic_membership_refund_review');assert.equal(otherHistory.available_credits,0);
 const renewal=await settled(f.ids.contact),otherRenewal=await settled(otherContact,'membership_elite',39900),changedPlan=await settled(f.ids.contact,'membership_elite',39900);
 assert.equal((await call(period(f.memberId),owner,body(renewal.invoice))).status,409);
 clock=Date.parse(first.period_end);
 member=await session(f.memberId,'member','session-renewal');other=await session(otherId,'period-other','session-other-renewal');
 assert.equal((await call(period(otherId),owner,body(otherRenewal.invoice))).status,409);
 assert.equal((await call(period(f.memberId),owner,body(changedPlan.invoice))).status,409);
 const next=await call(period(f.memberId),owner,body(renewal.invoice));assert.equal(next.status,200);const second=next.json.record;
 assert.equal(second.membership_id,first.membership_id);assert.notEqual(second.grant_id,first.grant_id);assert.equal(second.period_start,first.period_end);assert.equal(second.period_end,'2026-03-28T12:00:00.000Z');
 own=(await call(dashboard,member)).json.dashboard;assert.equal(own.synthetic_membership_periods.length,2);assert.equal(own.recorded_unused_quantity,2);assert.equal(own.available_credits,0);
 assert.equal((await call(cancel,other,{membership_id:first.membership_id,reviewed:true})).status,404);
 assert.equal((await call(cancel,manager,{membership_id:first.membership_id,reviewed:true})).status,401);
 assert.equal((await call(cancel,member,{membership_id:first.membership_id,reviewed:false})).status,400);
 const cancellation=await call(cancel,member,{membership_id:first.membership_id,reviewed:true});assert.equal(cancellation.status,200);assert.equal(cancellation.json.cancellation.effective_at,second.period_end);
 assert.deepEqual(await call(cancel,member,{membership_id:first.membership_id,reviewed:true}),cancellation);
 const third=await settled(f.ids.contact);
 clock=Date.parse(second.period_end);member=await session(f.memberId,'member','session-cancelled');
 assert.equal((await call(period(f.memberId),owner,body(third.invoice))).status,409);
 await refund(renewal.payment);
 own=(await call(dashboard,member)).json.dashboard;
 assert.equal(own.synthetic_membership_periods.length,2);assert.equal(own.synthetic_membership_periods[0].current_settlement_verified,false);assert.equal(own.synthetic_membership_periods[1].current_settlement_verified,true);assert.equal(own.synthetic_membership_periods[0].cancellation_effective_at,second.period_end);
 assert.equal(own.recorded_unused_quantity,2);assert.equal(own.available_credits,0);assert.ok(own.grants.every(g=>g.expired===false));
 assert.equal((await q('SELECT count(*)::int AS n FROM orange_app.memberships WHERE member_id=$1',[f.memberId])).rows[0].n,1);
 assert.equal((await q('SELECT count(*)::int AS n FROM orange_app.benefit_grants WHERE member_id=$1',[f.memberId])).rows[0].n,2);
 assert.equal((await q('SELECT count(*)::int AS n FROM oa_private.member_period_cancellations')).rows[0].n,1);
 for(const sql of ['SELECT * FROM orange_app.memberships','SELECT * FROM orange_app.benefit_grants','SELECT oa_private.apply_synthetic_membership_period(gen_random_uuid())','UPDATE oa_private.member_period_cancellations SET effective_at=now()'])await assert.rejects(()=>db.historyPool.query(sql),{code:'42501'});
 await assert.rejects(()=>db.businessWritePool.query("UPDATE orange_app.benefit_grants SET quantity=99"),{code:'42501'});
 await assert.rejects(()=>db.businessWritePool.query("SELECT oa_private.apply_synthetic_membership_period(gen_random_uuid())"),{code:'42501'});
 for(const role of ['anon','authenticated'])await assert.rejects(()=>db.asBrowserRole(role,query=>query('SELECT * FROM oa_private.member_period_cancellations')),{code:'42501'});
 const restarted=await createHostedOperationalApplication(config);assert.deepEqual((await call(dashboard,member,undefined,randomUUID(),{},restarted)).json.dashboard.synthetic_membership_periods,own.synthetic_membership_periods);
 await q('UPDATE oa_private.checkin_sessions SET revoked_at=$3 WHERE organization_id=$1 AND member_id=$2 AND revoked_at IS NULL',[org,f.memberId,new Date(clock)]);
 assert.equal((await call(cancel,member,{membership_id:first.membership_id,reviewed:true})).status,401);
 for(const table of ['orange_app.orders','orange_app.payment_events','orange_app.redemptions'])assert.equal((await q('SELECT count(*)::int AS n FROM '+table)).rows[0].n,0);
});

test('canonical registered mixed settlement retains exact line and receipt attribution with no treatment, payment or benefit activation',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-operational-candidate'});t.after(()=>db.close());
 const f=await seedHostedOperationalFixture({db,allowedOrigin:'https://clinic.example.invalid',businessRecords:true,businessDrafts:true,invoiceReview:true,memberCart:true,memberOrders:true}),q=db.query,org=f.ids.org,origin=f.configuration.allowedOrigin;
 const app=await createHostedOperationalApplication(f.configuration);
 await assert.rejects(()=>createHostedOperationalApplication({...f.configuration,allowSyntheticMemberOrders:false}));
 const owner=await f.issue('owner'),manager=await f.issue('manager'),member=await f.issue('member','member',false,'session-a');
 const call=async(path,token,body,key=randomUUID())=>{const res=await app.handle(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{...(token?{authorization:'Bearer '+token}:{}),...(body===undefined?{}:{origin,'content-type':'application/json','idempotency-key':key})},...(body===undefined?{}:{body:JSON.stringify(body)})}));return {status:res.status,json:await res.json()};};
 const sku='neocutis_neo_cleanse_gentle_125ml',items=[[sku,2],['iv_basic_hydration',1],['membership_wellness',1]];
 await q("INSERT INTO public.oa_service_prices(organization_id,code,description,unit_price_cents,active) VALUES($1,$2,'Synthetic retail review',4000,true),($1,'iv_basic_hydration','Synthetic IV review',5000,true),($1,'membership_wellness','Synthetic plan review',9900,true)",[org,sku]);
 const update='/api/member/cart/update',cart=await call(update,member,{operation:'replace',expected_revision:0,items});assert.equal(cart.status,200);assert.equal(cart.json.cart.revision,1);
 const base='/api/business/invoices',path='/api/business/members/'+f.memberId+'/order-evidence';
 const create=async selections=>{const x=await call(base,owner,{customer_id:f.ids.contact,currency:'USD',line_items:selections.map(([code,quantity])=>({code,quantity})),reviewed:true});assert.equal(x.status,200);return x.json.record.id;};
 const issue=async id=>assert.equal((await call(base+'/'+id+'/transition',owner,{expected_status:'draft',to:'issued',review_note:'Reviewed invented invoice evidence',reviewed:true})).status,200);
 const receive=async(id,amount,balance)=>{const x=await call(base+'/'+id+'/receipt',owner,{expected_balance_cents:balance,amount_cents:amount,method:'cash',review_note:'Already received invented funds',reviewed:true});assert.equal(x.status,200);return x.json.record.payment_id;};
 const getLines=async id=>Object.fromEntries((await q('SELECT id,service_code FROM public.oa_invoice_lines WHERE organization_id=$1 AND invoice_id=$2',[org,id])).rows.map(x=>[x.service_code,x.id]));
 const invoice=await create(items),line=await getLines(invoice);
 await issue(invoice);const p1=await receive(invoice,10000,22900);
 const payload={invoice_id:invoice,expected_cart_revision:1,allocations:[[p1,line[sku],8000],[p1,line.iv_basic_hydration,2000]],review_note:'Reviewed exact invented line allocations',reviewed:true};
 assert.equal((await call(path,owner,payload)).status,409);
 const p2=await receive(invoice,12900,12900);payload.allocations.push([p2,line.iv_basic_hydration,3000],[p2,line.membership_wellness,9900]);
 for(const token of [member,null])assert.equal((await call(path,token,payload)).status,401);
 assert.equal((await call(path,manager,payload)).status,403);
 assert.equal((await call('/api/business/members/'+u(999)+'/order-evidence',owner,payload)).status,404);
 assert.equal((await call(path,owner,{...payload,expected_cart_revision:2})).status,409);
 assert.equal((await call(path,owner,{...payload,allocations:payload.allocations.slice(1)})).status,409);
 assert.equal((await call(path,owner,{...payload,allocations:[...payload.allocations,[p1,line[sku],1]]})).status,409);
 const key=randomUUID(),[first,replay]=await Promise.all([call(path,owner,payload,key),call(path,owner,payload,key)]);
 assert.equal(first.status,200);assert.deepEqual(first,replay);
 const dashboard='/api/member/dashboard',review='/api/owner/membership-review';
 const ownHistory=async()=>{const res=await call(dashboard,member);assert.equal(res.status,200);return res.json.dashboard.registered_order_history;};
 const ownerHistory=async()=>{const res=await call(review,owner);assert.equal(res.status,200);return res.json.review.records.find(x=>x.member_id===f.memberId).registered_order_history;};
 const originalHistory=await ownHistory();assert.equal(originalHistory.length,1);assert.deepEqual(await ownerHistory(),originalHistory);
 const original=originalHistory[0];assert.equal(original.current_settlement_verified,true);assert.equal(original.current_reconciled,true);assert.equal(original.current_refunded_cents,0);assert.equal(original.current_net_cents,22900);assert.equal(original.current_balance_cents,0);
 for(const field of ['review_note','actor_id','audit_id','member_id','contact_id','organization_id'])assert.equal(Object.hasOwn(original,field),false);
 const proof=first.json.record;assert.equal(proof.total_cents,22900);assert.equal(proof.lines.length,3);assert.equal(proof.allocations.length,4);assert.equal(proof.clinical_clearance,'not_granted');assert.equal(proof.membership_grants,'not_applied');assert.equal(proof.fulfillment,'disabled');assert.equal(proof.payment_execution,'disabled');
 assert.equal((await call(path,owner,payload)).status,409);
 assert.equal((await call(path,owner,{...payload,review_note:'Different invented review'},key)).status,409);
 const second=await create(items);await issue(second);const p3=await receive(second,22900,22900),l2=await getLines(second);
 assert.equal((await call(path,owner,{...payload,invoice_id:second,allocations:[[p3,l2[sku],8000],[p3,l2.iv_basic_hydration,5000],[p3,l2.membership_wellness,9900]]})).status,409);
 const receipt='/api/business/receipts/'+p1;
 const recognition=await call(receipt+'/recognition',owner,{expected_review_id:null,expected_amount_cents:10000,earned_cents:0,review_note:'Reviewed invented deferred funds',reviewed:true});assert.equal(recognition.status,200);
 const correction=await call(receipt+'/refund-evidence',owner,{expected_review_id:recognition.json.record.review_id,expected_amount_cents:10000,expected_refunded_cents:0,amount_cents:1000,earned_refund_cents:0,receivable_reopened:true,review_note:'Reviewed already returned invented funds',reviewed:true});assert.equal(correction.status,200);
 assert.deepEqual(await call(path,owner,payload,key),first);
 const returned=(await ownHistory())[0];assert.equal(returned.current_refunded_cents,1000);assert.equal(returned.current_net_cents,21900);assert.equal(returned.current_balance_cents,1000);assert.equal(returned.current_invoice_status,'partially_paid');assert.equal(returned.current_settlement_verified,false);assert.equal(returned.current_reconciled,true);assert.equal(returned.refund_line_attribution,'not_reviewed');
 assert.deepEqual(returned.lines,proof.lines);assert.deepEqual(returned.receipts,proof.receipts);assert.deepEqual(returned.allocations,proof.allocations);assert.deepEqual(await ownerHistory(),[returned]);
 assert.equal((await call(review,manager)).status,403);assert.equal((await call(review,member)).status,401);assert.equal((await call(dashboard,owner)).status,401);
 const restarted=await createHostedOperationalApplication(f.configuration);
 const persisted=await restarted.handle(new Request(origin+dashboard,{headers:{authorization:'Bearer '+member}}));assert.equal(persisted.status,200);assert.deepEqual((await persisted.json()).dashboard.registered_order_history,[returned]);
 assert.equal((await call(path,owner,payload)).status,409);
 assert.equal((await q("SELECT count(*)::int AS n FROM public.oa_idempotency_keys WHERE result_json->>'evidence_kind'='member_order_evidence'")).rows[0].n,1);
 assert.equal((await q("SELECT count(*)::int AS n FROM public.oa_audit_events WHERE action='reviewed_member_order'")).rows[0].n,1);
 assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_payments')).rows[0].n,3);
 assert.equal((await q('SELECT amount_cents FROM public.oa_payments WHERE id=$1',[p1])).rows[0].amount_cents.toString(),'10000');
 for(const table of ['orange_app.orders','orange_app.payment_events','orange_app.memberships','orange_app.benefit_grants','orange_app.redemptions','public.oa_inventory_movements'])assert.equal((await q('SELECT count(*)::int AS n FROM '+table)).rows[0].n,0);
 for(const pool of [db.runtimePool,db.historyPool,db.businessPool,db.retailPool,db.timePool,db.checkinPool])await assert.rejects(()=>pool.query('SELECT * FROM oa_private.member_order_source'),{code:'42501'});
 // PostgreSQL rejects non-updatable join views with SQLSTATE 55000 before
 // evaluating UPDATE grants. Assert ACLs independently as well as actual denial.
 const sourceAcl=(await db.businessWritePool.query("SELECT has_table_privilege(current_user,'oa_private.member_order_source','SELECT') AS readable,has_any_column_privilege(current_user,'oa_private.member_order_source','INSERT,UPDATE,REFERENCES') OR has_table_privilege(current_user,'oa_private.member_order_source','DELETE,TRUNCATE,TRIGGER') AS writable")).rows[0];
 assert.deepEqual(sourceAcl,{readable:true,writable:false});
 await assert.rejects(()=>db.businessWritePool.query('UPDATE oa_private.member_order_source SET revision=99'),{code:'55000'});
 await assert.rejects(()=>db.businessWritePool.query('UPDATE oa_private.member_draft_carts SET revision=99'),{code:'42501'});
 assert.equal((await q('SELECT revision FROM oa_private.member_draft_carts WHERE organization_id=$1 AND member_id=$2',[org,f.memberId])).rows[0].revision,1);
 for(const role of ['anon','authenticated'])await assert.rejects(()=>db.asBrowserRole(role,query=>query('SELECT * FROM oa_private.member_order_source')),{code:'42501'});
 const historyAcl=(await db.historyPool.query("SELECT has_table_privilege(current_user,'oa_private.member_order_history','SELECT') AS readable,has_any_column_privilege(current_user,'oa_private.member_order_history','INSERT,UPDATE,REFERENCES') OR has_table_privilege(current_user,'oa_private.member_order_history','DELETE,TRUNCATE,TRIGGER') AS writable")).rows[0];
 assert.deepEqual(historyAcl,{readable:true,writable:false});
 for(const pool of [db.runtimePool,db.businessWritePool,db.businessPool,db.retailPool,db.timePool,db.checkinPool])await assert.rejects(()=>pool.query('SELECT * FROM oa_private.member_order_history'),{code:'42501'});
 for(const role of ['anon','authenticated'])await assert.rejects(()=>db.asBrowserRole(role,query=>query('SELECT * FROM oa_private.member_order_history')),{code:'42501'});
 for(const sql of ['SELECT * FROM public.oa_idempotency_keys','SELECT * FROM public.oa_payments'])await assert.rejects(()=>db.historyPool.query(sql),{code:'42501'});
 for(const [id,contact,clinic,subject] of [[u(360),u(361),org,'order-history-other'],[u(362),u(363),f.ids.other,'order-history-foreign']]){
  await q("INSERT INTO public.oa_contacts(id,organization_id,display_name) VALUES($1,$2,'Other synthetic history')",[contact,clinic]);
  await q("INSERT INTO orange_app.members(id,auth_subject,display_name,status) VALUES($1,$2,'Other synthetic history','active')",[id,subject]);
  await q('INSERT INTO oa_private.member_business_links(organization_id,member_id,contact_id,issuer,active) VALUES($1,$2,$3,$4,true)',[clinic,id,contact,f.issuer]);
  await q('INSERT INTO oa_private.checkin_sessions(organization_id,member_id,session_hash,issued_at,expires_at) VALUES($1,$2,$3,$4,$5)',[clinic,id,hashHostedSession({issuer:f.issuer,audience:'member',subject,sid:subject}),new Date(f.at-1000),new Date(f.at+300000)]);
  const token=await f.issue(subject,'member',false,subject),response=await call(dashboard,token);
  if(clinic===org){assert.equal(response.status,200);assert.deepEqual(response.json.dashboard.registered_order_history,[]);}else assert.equal(response.status,401);
 }
 const ownerReview=await call(review,owner);assert.equal(ownerReview.json.review.records.some(x=>x.member_id===u(362)),false);assert.deepEqual(ownerReview.json.review.records.find(x=>x.member_id===u(360)).registered_order_history,[]);
 await receive(invoice,1000,1000);
 const restored=(await ownHistory())[0];assert.equal(restored.current_balance_cents,0);assert.equal(restored.current_net_cents,22900);assert.equal(restored.current_refunded_cents,1000);assert.equal(restored.current_settlement_verified,false);assert.deepEqual(restored.receipts,proof.receipts);assert.deepEqual(restored.allocations,proof.allocations);
 const edited=await call(update,member,{operation:'replace',expected_revision:1,items:[[sku,1]]});assert.equal(edited.status,200);assert.equal(edited.json.cart.revision,2);assert.deepEqual(await ownHistory(),[restored]);
 await q('UPDATE oa_private.checkin_sessions SET revoked_at=$3 WHERE organization_id=$1 AND member_id=$2',[org,f.memberId,new Date(f.at)]);assert.equal((await call(dashboard,member)).status,401);

});
