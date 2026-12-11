// Imported by the mandatory disposable PostgreSQL integration entrypoint; never an opt-out test.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {startDisposablePostgres} from '../../db/local-postgres-fixture.mjs';
import {registeredIvGrantPlan} from '../../db/hosted-review/registered-iv-runtime-grants.mjs';
import {createHostedRegisteredIvReview} from '../../lib/hosted-registered-iv-review.mjs';
import {createPostgresTransactionRunner} from '../../lib/postgres-transaction-runner.mjs';
import {seedHostedOperationalFixture} from './hosted-operational-fixture.mjs';
import {createHostedOperationalApplication} from '../../server/hosted-operational-application.mjs';
const checks=()=>({contraindicationsCleared:true,medicationsReviewed:true,labsReviewed:true,clinicianOrderVerified:true});
test('canonical restricted registered IV review retains independent review and simulated completion with no live effects',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-operational-candidate',registeredIv:true});t.after(()=>db.close());
 const at=Date.now()+60000,f=await seedHostedOperationalFixture({db,at,allowedOrigin:'https://clinic.example.invalid',businessRecords:true,businessDrafts:true,invoiceReview:true,memberCart:true,memberOrders:true}),q=db.query,org=f.ids.org,origin=f.configuration.allowedOrigin,ivServiceCode='fixture_iv_visit';
 const config={db,organizationId:org,ivServiceCode,allowSyntheticIvReview:true};
 assert.throws(()=>createHostedRegisteredIvReview({...config,allowSyntheticIvReview:false}),TypeError);
 assert.throws(()=>createHostedRegisteredIvReview({...config,db:{...db}}),TypeError);
 assert.throws(()=>registeredIvGrantPlan({roleName:db.ivReviewRole,organizationId:org}),TypeError);
 await createPostgresTransactionRunner({pool:db.pool})(async({query})=>{
  for(const sql of registeredIvGrantPlan({roleName:db.ivReviewRole,organizationId:org,allowSyntheticIvReview:true}))await query(sql);
 });
 await q('UPDATE public.oa_appointments SET service_code=$3 WHERE organization_id=$1 AND id=$2',[org,f.ids.a1,ivServiceCode]);
 const app=await createHostedOperationalApplication(f.configuration);
 const ivSchedule={...f.configuration.schedulePolicy,services:[...f.configuration.schedulePolicy.services,{code:ivServiceCode,label:'Synthetic IV visit',duration_minutes:60,callback_codes:['iv_wellness']}],resources:f.configuration.schedulePolicy.resources.map(r=>({...r,service_codes:[...r.service_codes,ivServiceCode]}))};
 const enabled={...f.configuration,schedulePolicy:ivSchedule,allowSyntheticIvReview:true,registeredIvFixture:db};
 const transport=await createHostedOperationalApplication(enabled);
 await assert.rejects(()=>createHostedOperationalApplication({...enabled,allowSyntheticIvReview:false}));
 await assert.rejects(()=>createHostedOperationalApplication({...enabled,registeredIvFixture:{...db}}));
 await q('GRANT SELECT ON oa_private.registered_iv_reviews TO "'+db.runtimeRole+'"');
 try{await assert.rejects(()=>createHostedOperationalApplication(enabled),/Unsafe registered IV evidence privileges/);}finally{await q('REVOKE SELECT ON oa_private.registered_iv_reviews FROM "'+db.runtimeRole+'"');}
 const owner=await f.issue('owner'),manager=await f.issue('manager'),member=await f.issue('member','member',false,'session-a'),ma=await f.issue('ma'),clinician=await f.issue('clinician');
 const endpoint='/api/clinician/registered-iv';
 const read=(app,token)=>app.handle(new Request(origin+endpoint,{headers:{authorization:'Bearer '+token}}));
 assert.equal((await read(app,clinician)).status,404);
 for(const token of [owner,manager,ma])assert.equal((await read(transport,token)).status,403);
 assert.equal((await read(transport,member)).status,401);
 assert.equal((await read(transport,clinician)).status,200);
 const call=async(path,token,body,key=randomUUID())=>{const response=await app.handle(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{authorization:'Bearer '+token,...(body===undefined?{}:{origin,'content-type':'application/json','idempotency-key':key})},...(body===undefined?{}:{body:JSON.stringify(body)})}));const result={status:response.status,json:await response.json()};assert.equal(result.status,200,JSON.stringify(result));return result.json;};
 const sku='neocutis_neo_cleanse_gentle_125ml',items=[[sku,2],['iv_basic_hydration',1]];
 await q("INSERT INTO public.oa_service_prices(organization_id,code,description,unit_price_cents,active) VALUES($1,$2,'Synthetic retail review',4000,true),($1,'iv_basic_hydration','Synthetic IV review',5000,true)",[org,sku]);
 await call('/api/member/cart/update',member,{operation:'replace',expected_revision:0,items});
 const base='/api/business/invoices',created=await call(base,owner,{customer_id:f.ids.contact,currency:'USD',line_items:items.map(([code,quantity])=>({code,quantity})),reviewed:true});
 const invoice=created.record.id;
 await call(base+'/'+invoice+'/transition',owner,{expected_status:'draft',to:'issued',review_note:'Reviewed invented invoice evidence',reviewed:true});
 const receipt=(await call(base+'/'+invoice+'/receipt',owner,{expected_balance_cents:13000,amount_cents:13000,method:'cash',review_note:'Already received invented funds',reviewed:true})).record.payment_id;
 const lines=Object.fromEntries((await q('SELECT id,service_code FROM public.oa_invoice_lines WHERE organization_id=$1 AND invoice_id=$2',[org,invoice])).rows.map(x=>[x.service_code,x.id]));
 const order=(await call('/api/business/members/'+f.memberId+'/order-evidence',owner,{invoice_id:invoice,expected_cart_revision:1,allocations:[[receipt,lines[sku],8000],[receipt,lines.iv_basic_hydration,5000]],review_note:'Reviewed exact invented line allocations',reviewed:true})).record;
 const actor={organization_id:org,user_id:f.ids.clinician,role:'clinician',active:true,mfaVerified:true};
 let now=at+1000;const service=createHostedRegisteredIvReview({...config,now:()=>now});
 const request={member_id:f.memberId,order_id:order.id,line_id:lines.iv_basic_hydration,appointment_id:f.ids.a1,identity_reviewed:true,clinical_reviewed:true,single_base_reviewed:true,clinical_checks:checks()},reviewId=randomUUID();
 const completion={member_id:request.member_id,order_id:request.order_id,line_id:request.line_id,appointment_id:request.appointment_id,review_id:reviewId,reviewed_completion:true};
 await assert.rejects(()=>service.record(actor,request,reviewId),{code:'CONFLICT'}); // paid but not arrived
 const qr=await call('/api/member/check-in/issue',member,{});
 const scan=await call('/api/staff/check-in/scan',ma,{token:qr.credential.token});
 await call('/api/staff/reception/arrive',manager,{appointment_id:f.ids.a1,scan_id:scan.checkin.id,reviewed:true});
 for(const bad of [{...actor,role:'owner',user_id:f.ids.owner},{...actor,role:'manager'},{...actor,role:'ma'},{...actor,organization_id:f.ids.other},{...actor,user_id:f.ids.owner},{...actor,mfaVerified:false}])await assert.rejects(()=>service.record(bad,request,reviewId),{code:'FORBIDDEN'});
 for(const bad of [{...request,member_id:randomUUID()},{...request,order_id:randomUUID()},{...request,line_id:lines[sku]},{...request,appointment_id:randomUUID()}])await assert.rejects(()=>service.record(actor,bad,reviewId),{code:'CONFLICT'});
 await assert.rejects(()=>service.record(actor,{...request,clinical_checks:{...checks(),labsReviewed:false}},reviewId),{code:'VALIDATION'});
 await assert.rejects(()=>service.complete(actor,completion),{code:'CONFLICT'});
 const protectedApp=await createHostedOperationalApplication({...enabled,now:()=>now});
 const post=(token,path,body)=>protectedApp.handle(new Request(origin+endpoint+path,{method:'POST',headers:{authorization:'Bearer '+token,origin,'content-type':'application/json'},body:JSON.stringify(body)}));
 const queue=await read(protectedApp,clinician);assert.equal(queue.status,200);assert.equal((await queue.json()).records[0].order_id,order.id);
 assert.equal((await post(owner,'/review',{...request,review_id:reviewId})).status,403);
 const recorded=await post(clinician,'/review',{...request,review_id:reviewId});assert.equal(recorded.status,200);const review=(await recorded.json()).review;
 const replay=await service.record(actor,request,reviewId);
 assert.deepEqual(review,replay);assert.equal(review.clinical_clearance,'not_granted');assert.equal(review.redemption,'disabled');
 await assert.rejects(()=>service.record(actor,request,randomUUID()),{code:'CONFLICT'});
 await assert.rejects(()=>service.complete(actor,{...completion,review_id:randomUUID()}),{code:'CONFLICT'});
 await q('UPDATE public.oa_team_members SET active=false WHERE organization_id=$1 AND user_id=$2',[org,f.ids.clinician]);
 await assert.rejects(()=>service.complete(actor,completion),{code:'FORBIDDEN'});
 await q('UPDATE public.oa_team_members SET active=true WHERE organization_id=$1 AND user_id=$2',[org,f.ids.clinician]);
 now=at+86400000;await assert.rejects(()=>service.complete(actor,completion),{code:'CONFLICT'});now=at+2000;
 const [completedResponse,doneReplay]=await Promise.all([post(clinician,'/complete',completion),service.complete(actor,completion)]);
 assert.equal(completedResponse.status,200);const done=(await completedResponse.json()).completion;
 assert.deepEqual(done,doneReplay);assert.equal(done.status,'completed_test');assert.equal(done.clinical_clearance,'not_granted');assert.equal(done.redemption,'disabled');
 assert.equal(done.review_id,review.review_id);assert.equal(done.evidence_digest,review.evidence_digest);
 const restarted=createHostedRegisteredIvReview({...config,now:()=>now});assert.deepEqual(await restarted.complete(actor,completion),done);
 const stored=(await q('SELECT review_json FROM oa_private.registered_iv_reviews')).rows;assert.deepEqual(stored,[{review_json:review}]);
 assert.deepEqual((await q('SELECT completion_json FROM oa_private.registered_iv_completions')).rows,[{completion_json:done}]);
 const recognition=await call('/api/business/receipts/'+receipt+'/recognition',owner,{expected_review_id:null,expected_amount_cents:13000,earned_cents:0,review_note:'Reviewed invented deferred funds',reviewed:true});
 await call('/api/business/receipts/'+receipt+'/refund-evidence',owner,{expected_review_id:recognition.record.review_id,expected_amount_cents:13000,expected_refunded_cents:0,amount_cents:1000,earned_refund_cents:0,receivable_reopened:true,review_note:'Reviewed already returned invented funds',reviewed:true});
 await assert.rejects(()=>service.complete(actor,completion),{code:'CONFLICT'});
 assert.equal((await post(clinician,'/complete',completion)).status,409);
 const held=(await (await read(protectedApp,clinician)).json()).records[0];assert.equal(held.hold,'settlement_review_required');assert.equal(held.can_complete,false);
 assert.deepEqual((await q('SELECT review_json FROM oa_private.registered_iv_reviews')).rows,stored);
 assert.deepEqual((await q('SELECT completion_json FROM oa_private.registered_iv_completions')).rows,[{completion_json:done}]);
 assert.equal(String((await q('SELECT amount_cents FROM public.oa_payments WHERE id=$1',[receipt])).rows[0].amount_cents),'13000');
 for(const table of ['orange_app.orders','orange_app.payment_events','orange_app.memberships','orange_app.benefit_grants','orange_app.redemptions','public.oa_inventory_movements'])assert.equal((await q('SELECT count(*)::int AS n FROM '+table)).rows[0].n,0);
 for(const pool of [db.runtimePool,db.historyPool,db.businessPool,db.businessWritePool,db.retailPool,db.timePool,db.checkinPool]){
  for(const table of ['registered_iv_order_source','registered_iv_appointment_source','registered_iv_reviews','registered_iv_completions'])await assert.rejects(()=>pool.query('SELECT * FROM oa_private.'+table),{code:'42501'});
  await assert.rejects(()=>pool.query('SELECT oa_private.lock_registered_iv_sources($1,$2,$3,$4)',[request.member_id,request.order_id,request.appointment_id,actor.user_id]),{code:'42501'});
 }
 for(const role of ['anon','authenticated'])await assert.rejects(()=>db.asBrowserRole(role,query=>query('SELECT * FROM oa_private.registered_iv_reviews')),{code:'42501'});
 for(const table of ['public.oa_payments','public.oa_invoices','public.oa_idempotency_keys','orange_app.redemptions','oa_private.checkin_credentials'])await assert.rejects(()=>db.ivReviewPool.query('SELECT * FROM '+table),{code:'42501'});
 for(const table of ['registered_iv_reviews','registered_iv_completions']){
  await assert.rejects(()=>db.ivReviewPool.query('DELETE FROM oa_private.'+table),{code:'42501'});
  await assert.rejects(()=>db.ivReviewPool.query('UPDATE oa_private.'+table+' SET organization_id=organization_id'),{code:'42501'});
 }
});
