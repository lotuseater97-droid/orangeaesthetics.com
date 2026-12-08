import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {startLocalBackend} from '../server/local-backend.mjs';
import {backendRoutes} from '../server/backend-router.mjs';
import {createSyntheticBusinessStore,syntheticIds as i} from '../lib/synthetic-business-store.mjs';
const token=()=>randomBytes(32).toString('base64url');
const now=Date.parse('2026-12-03T20:00:00Z');
const fixture=async t=>{
 const sessions={},entries=[];
 const add=(name,user_id,organization_id,opts={})=>{const entry={token:token(),user_id,organization_id,active:true,mfaVerified:true,expiresAt:now+60000,...opts};sessions[name]=entry.token;entries.push(entry);};
 add('owner',i.owner,i.org);add('manager',i.manager,i.org);add('clinician',i.clinician,i.org);
 add('ma',i.ma,i.org);add('member',i.member,i.org,{mfaVerified:false});add('other',i.otherOwner,i.otherOrg);
 add('otherMember',i.otherMember,i.otherOrg);add('noMfa',i.owner,i.org,{mfaVerified:false});
 add('expired',i.owner,i.org,{expiresAt:now-1});add('inactive',i.owner,i.org,{active:false});
 add('wrongOrg',i.owner,i.otherOrg);
 const server=await startLocalBackend({sessions:entries,now:()=>now});t.after(()=>server.close());
 const call=async (path,role,options={})=>{
  const headers={...(role?{authorization:'Bearer '+(sessions[role]??role)}:{}),...options.headers};
  if(options.method==='POST'){headers.origin=options.origin??server.origin;headers['content-type']='application/json';headers['idempotency-key']=options.key??'synthetic-key-00001';}
  const res=await fetch(server.origin+path,{method:options.method??'GET',headers,body:options.body===undefined?undefined:JSON.stringify(options.body)});
  return {status:res.status,headers:res.headers,body:await res.json()};
 };
 return {server,call,sessions};
};
const draft={vendor_id:i.vendor,category:'supplies',amount_cents:1234,incurred_on:'2026-12-03'};
test('standalone synthetic HTTP health and route registry expose no production services',async t=>{
 const {call}=await fixture(t);
 const a=await call('/api/health');assert.equal(a.status,200);assert.equal(a.body.synthetic,true);assert.equal(a.body.production,false);assert.equal(a.headers.get('cache-control'),'no-store');
 for(const path of ['/api/stripe/webhook','/api/checkout','/api/member/benefits','/api/clinical/checkins/id/clearance','/api/staff/checkins/scan'])assert.equal((await call(path,'owner')).status,404);
 assert.equal(backendRoutes().length,9);
 assert.ok(backendRoutes().some(r=>r.path==='/api/owner/expense-options'&&r.method==='GET'));
});
test('session and workforce MFA derive identity server side; wrong organization and expired sessions denied',async t=>{
 const {call}=await fixture(t);
 assert.equal((await call('/api/private/session')).status,401);
 for(const r of ['expired','inactive'])assert.equal((await call('/api/private/session',r)).status,401);
 for(const r of ['noMfa','wrongOrg'])assert.equal((await call('/api/private/session',r)).status,403);
 assert.equal((await call('/api/private/session','owner')).body.role,'owner');
 assert.equal((await call('/api/private/session','member',{headers:{'x-role':'owner'}})).body.role,'member');
 assert.equal((await call('/api/owner/overview','member')).status,403);
 assert.equal((await call('/api/owner/overview','manager')).status,403);
 assert.equal((await call('/api/owner/records?collection=expenses','manager')).status,403);
});
test('member can read only own account; client-supplied ID or workforce impersonation denied',async t=>{
 const {call}=await fixture(t);
 assert.equal((await call('/api/member/me','member')).body.account.id,i.member);
 assert.equal((await call('/api/member/me','otherMember')).body.account.id,i.otherMember);
 assert.equal((await call('/api/member/me?member_id='+i.otherMember,'member')).status,400);
 assert.equal((await call('/api/member/me','owner')).status,403);
});
test('owner read model and aggregate isolate tenants and redact records; staff limited to assigned appointments',async t=>{
 const {call}=await fixture(t);
 const a=await call('/api/owner/records?collection=appointments','owner');
 assert.equal(a.status,200);assert.equal(a.body.records.length,2);assert.ok(a.body.records.every(r=>!('organization_id' in r)&&!('assigned_to' in r)));
 assert.equal((await call('/api/owner/records?collection=appointments','other')).body.records.length,1);
 assert.equal((await call('/api/owner/records?collection=appointments','clinician')).body.records.length,1);
 assert.equal((await call('/api/owner/records?collection=appointments','ma')).body.records[0].status,'under_review');
 assert.equal((await call('/api/owner/overview','owner')).body.overview.receivables_cents,25000);
 assert.equal((await call('/api/owner/overview','other')).body.overview.receivables_cents,90000);
 assert.equal((await call('/api/owner/records?collection=invoices&limit=1&limit=2','owner')).status,400);
 assert.equal((await call('/api/owner/records?collection=expenses&organization_id='+i.otherOrg,'owner')).status,400);
});
test('expense drafts, exact replay, state changes and audit are transactional; no payment activation',async t=>{
 const {call}=await fixture(t);
 const create=()=>call('/api/business/expenses','owner',{method:'POST',body:draft,key:'expense-create-001'});
 const [a,b]=await Promise.all([create(),create()]);assert.equal(a.status,200);assert.equal(b.status,200);assert.equal(a.body.record.id,b.body.record.id);
 const id=a.body.record.id,path='/api/business/expenses/'+id+'/transition';
 assert.equal((await call('/api/business/expenses','owner',{method:'POST',body:{...draft,amount_cents:999},key:'expense-create-001'})).status,409);
 assert.equal((await call('/api/business/expenses','manager',{method:'POST',body:draft})).status,403);
 assert.equal((await call(path,'other',{method:'POST',body:{to:'submitted'},key:'other-submit-001'})).status,404);
 assert.equal((await call(path,'owner',{method:'POST',body:{to:'approved'},key:'bad-approve-001'})).status,409);
 assert.equal((await call(path,'owner',{method:'POST',body:{to:'submitted'},key:'expense-submit-001'})).body.record.status,'submitted');
 assert.equal((await call(path,'owner',{method:'POST',body:{to:'approved'},key:'expense-approve-001'})).body.record.status,'approved');
 assert.equal((await call(path,'owner',{method:'POST',body:{to:'approved'},key:'expense-approve-001'})).status,200);
 assert.equal((await call(path,'owner',{method:'POST',body:{to:'paid'},key:'expense-paid-001'})).status,400);
 const audit=await call('/api/owner/audit','owner');assert.equal(audit.body.records.length,3);assert.ok(audit.body.records.every(r=>r.record_id===id));
 assert.equal((await call('/api/owner/audit','other')).body.records.length,0);
 assert.equal((await call('/api/owner/overview','owner')).body.overview.expenses_cents,6500);
});
test('invalid inputs, cross-origin and forbidden fields fail without audit or side effects',async t=>{
 const {call}=await fixture(t);
 for(const body of [{...draft,vendor_id:i.otherVendor},{...draft,incurred_on:'2026-02-30'},{...draft,amount_cents:0},{...draft,category:'patient history'},{...draft,patient_name:'synthetic prohibited field'},{...draft,organization_id:i.otherOrg}]){
  assert.equal((await call('/api/business/expenses','owner',{method:'POST',body})).status,400);
 }
 assert.equal((await call('/api/business/expenses','owner',{method:'POST',body:draft,origin:'https://other.invalid'})).status,403);
 assert.equal((await call('/api/private/session','owner',{headers:{'sec-fetch-site':'cross-site'}})).status,403);
 assert.equal((await call('/api/business/expenses','owner',{method:'POST',body:{...draft,category:'x'.repeat(5000)}})).status,413);
 assert.equal((await call('/api/business/expenses','owner',{method:'POST',body:draft,key:'short'})).status,400);
 assert.equal((await call('/api/owner/audit','owner')).body.records.length,0);
 assert.equal((await call('/api/owner/overview','owner')).body.overview.draft_expenses,0);
});
test('failed synthetic transaction rolls back draft and idempotency claim',async()=>{
 const store=createSyntheticBusinessStore();
 await assert.rejects(()=>store.withTransaction(async tx=>{
  await tx.create({operation:'create',kind:'expense',identity:{organization_id:i.org},data:draft});
  throw Error('synthetic failure');
 }));
 assert.equal((await store.overview(i.org)).draft_expenses,0);
});
test('explicit configuration fails closed, no implicit credentials or invalid listener',async()=>{
 await assert.rejects(()=>startLocalBackend({sessions:[]}));
 await assert.rejects(()=>startLocalBackend({sessions:[{token:'weak',user_id:i.owner,organization_id:i.org,expiresAt:now+1000,active:true,mfaVerified:true}]}));
 await assert.rejects(()=>startLocalBackend({port:65536,sessions:[]}));
});
