// Actual disposable PostgreSQL consolidated medication evidence and reviewed thresholds.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {startDisposablePostgres} from '../../db/local-postgres-fixture.mjs';
import {medicationCatalogGrantPlan} from '../../db/hosted-review/medication-catalog-runtime-grants.mjs';
import {medicationReceivingGrantPlan} from '../../db/hosted-review/medication-receiving-runtime-grants.mjs';
import {medicationLifecycleGrantPlan} from '../../db/hosted-review/medication-lifecycle-runtime-grants.mjs';
import {medicationLotRecallGrantPlan} from '../../db/hosted-review/medication-lot-recall-runtime-grants.mjs';
import {medicationCorrectionGrantPlan} from '../../db/hosted-review/medication-correction-runtime-grants.mjs';
import {medicationPhysicalCountGrantPlan} from '../../db/hosted-review/medication-physical-count-runtime-grants.mjs';
import {medicationValuationGrantPlan} from '../../db/hosted-review/medication-valuation-runtime-grants.mjs';
import {medicationSupplierMatchGrantPlan} from '../../db/hosted-review/medication-supplier-match-runtime-grants.mjs';
import {medicationInventoryOverviewGrantPlan} from '../../db/hosted-review/medication-inventory-overview-runtime-grants.mjs';
import {createHostedMedicationCatalog} from '../../lib/hosted-medication-catalog.mjs';
import {createHostedMedicationReceiving} from '../../lib/hosted-medication-receiving.mjs';
import {createHostedMedicationLotRecall} from '../../lib/hosted-medication-lot-recall.mjs';
import {createHostedMedicationSupplierMatch} from '../../lib/hosted-medication-supplier-match.mjs';
import {createHostedMedicationInventoryOverview} from '../../lib/hosted-medication-inventory-overview.mjs';
import {createHostedFinancialReport} from '../../lib/hosted-financial-report.mjs';
import {createPostgresTransactionRunner} from '../../lib/postgres-transaction-runner.mjs';
import {createHostedOperationalApplication} from '../../server/hosted-operational-application.mjs';
import {seedHostedOperationalFixture} from './hosted-operational-fixture.mjs';
async function installMedicationPlans(db,org){
 await createPostgresTransactionRunner({pool:db.pool})(async({query})=>{
  for(const [plan,flag] of [[medicationCatalogGrantPlan,'allowSyntheticMedicationCatalog'],[medicationReceivingGrantPlan,'allowSyntheticMedicationReceiving'],[medicationLifecycleGrantPlan,'allowSyntheticMedicationLifecycle'],[medicationLotRecallGrantPlan,'allowSyntheticMedicationLotRecall'],[medicationCorrectionGrantPlan,'allowSyntheticMedicationCorrection'],[medicationPhysicalCountGrantPlan,'allowSyntheticMedicationPhysicalCount'],[medicationValuationGrantPlan,'allowSyntheticMedicationValuation'],[medicationSupplierMatchGrantPlan,'allowSyntheticMedicationSupplierMatch'],[medicationInventoryOverviewGrantPlan,'allowSyntheticMedicationInventoryOverview']])
   for(const sql of plan({roleName:db.medicationCatalogRole,organizationId:org,[flag]:true}))await query(sql);
 });
}
test('clinic-wide medication overview aggregates conservative evidence and changes canonical reorder thresholds only after independent approval',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-operational-candidate',medicationCatalog:true});t.after(()=>db.close());
 const f=await seedHostedOperationalFixture({db,allowedOrigin:'https://clinic.example.invalid'}),q=db.query,org=f.ids.org,now=Date.now(),config={db,organizationId:org,now:()=>now};
 assert.throws(()=>createHostedMedicationInventoryOverview(config),TypeError);
 assert.throws(()=>medicationInventoryOverviewGrantPlan({roleName:db.medicationCatalogRole,organizationId:org}),TypeError);
 assert.throws(()=>createHostedFinancialReport({pool:db.businessWritePool,organizationId:org,medicationInventory:{read:async()=>({})}}),TypeError);
 await installMedicationPlans(db,org);
 const owner={organization_id:org,user_id:f.ids.owner,role:'owner',active:true,mfaVerified:true},manager={...owner,user_id:f.ids.ma,role:'manager'},clinician={...owner,user_id:f.ids.clinician,role:'clinician'},employee={...owner,user_id:f.ids.medicalAssistant,role:'ma'};
 const vendor=randomUUID(),a=randomUUID(),b=randomUUID(),empty=randomUUID(),ordinary=randomUUID(),expense=randomUUID();
 await q("INSERT INTO public.oa_vendors(id,organization_id,name) VALUES($1,$2,'Invented overview supplier')",[vendor,org]);
 await q("INSERT INTO public.oa_inventory_items(id,organization_id,sku,description,reorder_threshold) VALUES($1,$2,'FIXTURE-MED-OV-A','Invented A',0),($3,$2,'FIXTURE-MED-OV-B','Invented B',1),($4,$2,'FIXTURE-MED-OV-C','Invented C',0),($5,$2,'FIXTURE-ORDINARY','Unrelated stock',5)",[a,org,b,empty,ordinary]);
 await q("INSERT INTO public.oa_expenses(id,organization_id,vendor_id,category,amount_cents,incurred_on,status) VALUES($1,$2,$3,'iv_inventory',1001,CURRENT_DATE,'approved')",[expense,org,vendor]);
 const catalog=createHostedMedicationCatalog({...config,allowSyntheticMedicationCatalog:true}),receiving=createHostedMedicationReceiving({...config,allowSyntheticMedicationReceiving:true}),recall=createHostedMedicationLotRecall({...config,allowSyntheticMedicationLotRecall:true}),supplier=createHostedMedicationSupplierMatch({...config,allowSyntheticMedicationSupplierMatch:true}),service=createHostedMedicationInventoryOverview({...config,allowSyntheticMedicationInventoryOverview:true});
 for(const [id,suffix,unit] of [[a,'A','microliter'],[b,'B','each'],[empty,'C','each']]){
  await catalog.change(owner,{item_id:id,request_id:randomUUID(),expected_revision:0,action:'propose',evidence:{vendor_id:vendor,label_ref:'fixture-label-overview-'+suffix.toLowerCase(),supplier_code:'FIXTURE-MED-OV-'+suffix,gtin:null,container_type:'sdv',unit,quantity_units:unit==='each'?1:10000},reviewed:true});
  await catalog.change(manager,{item_id:id,request_id:randomUUID(),expected_revision:1,action:'approve',evidence:{},reviewed:true});
 }
 const receipt=(id,lot,amount,qty)=>receiving.receive(owner,{item_id:id,request_id:randomUUID(),catalog_revision:2,receipt_ref:'fixture-receipt-'+randomUUID(),lot,expires_on:new Date(now+90*86400000).toISOString().slice(0,10),bud_at:new Date(now+5*86400000).toISOString(),storage_ref:'fixture-storage-a',serials:Array(qty).fill(null),total_cost_cents:amount,expense_id:null,reviewed:true});
 const x=await receipt(a,'FIXTURE-LOT-A',1001,2);await receipt(b,'FIXTURE-LOT-B',null,1);
 await recall.record(owner,{item_id:b,request_id:randomUUID(),catalog_revision:2,lot:'FIXTURE-LOT-B',source_ref:'fixture-recall-overview',reviewed:true});
 const m={expense_id:expense,request_id:randomUUID(),expected_revision:0,action:'propose',receipt_ids:[x.receipt_id],reason_ref:'fixture-supplier-match-overview',reviewed:true};
 await supplier.change(owner,m);await supplier.change(manager,{...m,request_id:randomUUID(),expected_revision:1,action:'approve'});
 const report=await service.read(owner);
 assert.equal(report.integrity_ok,true);assert.equal(report.counts.product_count,3);assert.equal(report.counts.physical_remaining_count,3);assert.equal(report.counts.unheld_unopened_count,2);assert.equal(report.counts.held_count,1);
 assert.equal(report.alerts.reorder_product_count,2);assert.equal(report.alerts.expiry_review_count,3);assert.equal(report.alerts.recalled_physical_count,1);
 assert.equal(report.valuation.known_acquisition_cents,1001);assert.equal(report.valuation.known_remaining_cents,1001);assert.equal(report.valuation.acquisition_cents,null);assert.equal(report.valuation.remaining_cents,null);assert.equal(report.valuation.used_cents,0);
 assert.equal(report.supplier_coverage.matched_expense_cents,1001);assert.equal(report.additional_expense_cents,0);
 assert.equal(report.products.find(r=>r.item_id===b).quantity_groups[0].unit,'each');assert.equal(report.products.find(r=>r.item_id===a).quantity_groups[0].unit,'microliter');assert.equal(Object.hasOwn(report.counts,'remaining_units'),false);
 for(const actor of [employee,clinician]){const v=await service.read(actor);assert.equal(Object.hasOwn(v,'valuation'),false);assert.equal(Object.hasOwn(v,'supplier_coverage'),false);assert.ok(v.products.every(r=>!Object.hasOwn(r,'valuation')&&!Object.hasOwn(r,'threshold_review')));}
 const p={item_id:a,request_id:randomUUID(),expected_revision:0,action:'propose',old_threshold:0,new_threshold:3,reason_ref:'fixture-threshold-review',reviewed:true};
 for(const actor of [employee,clinician,{...owner,mfaVerified:false},{...owner,organization_id:f.ids.other}])await assert.rejects(()=>service.changeThreshold(actor,p),{code:'FORBIDDEN'});
 await assert.rejects(()=>service.changeThreshold(owner,{...p,new_threshold:-1}),{code:'VALIDATION'});
 await assert.rejects(()=>service.changeThreshold(owner,{...p,item_id:ordinary}),{code:'NOT_FOUND'});
 const pending=await service.changeThreshold(owner,p);assert.deepEqual(await service.changeThreshold(owner,p),pending);assert.equal(pending.status,'pending');
 let current=await service.read(owner);assert.equal(current.alerts.pending_threshold_count,1);assert.equal(current.products.find(r=>r.item_id===a).alerts.reorder_threshold,0);
 const approve={...p,action:'approve',expected_revision:1,request_id:randomUUID()};
 await assert.rejects(()=>service.changeThreshold(owner,approve),{code:'FORBIDDEN'});
 const result=await service.changeThreshold(manager,approve);assert.equal(result.canonical_threshold_changed,true);assert.deepEqual(await service.changeThreshold(manager,approve),result);
 current=await service.read(owner);assert.equal(current.products.find(r=>r.item_id===a).alerts.reorder_threshold,3);assert.equal(current.alerts.reorder_product_count,3);assert.equal(current.alerts.pending_threshold_count,0);
 const again={...p,request_id:randomUUID(),expected_revision:2,old_threshold:3,new_threshold:4};await service.changeThreshold(owner,again);
 await q('UPDATE public.oa_inventory_items SET reorder_threshold=5 WHERE organization_id=$1 AND id=$2',[org,a]);
 await assert.rejects(()=>service.changeThreshold(manager,{...again,action:'approve',expected_revision:3,request_id:randomUUID()}),{code:'CONFLICT'});
 await service.changeThreshold(manager,{...again,action:'reject',expected_revision:3,request_id:randomUUID()});assert.equal((await service.thresholdHistory(owner,a)).records.length,4);
 assert.equal((await q('SELECT reorder_threshold FROM public.oa_inventory_items WHERE organization_id=$1 AND id=$2',[org,a])).rows[0].reorder_threshold,5);
 assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_inventory_movements')).rows[0].n,2);
 assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_expenses')).rows[0].n,1);assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_payments')).rows[0].n,0);
 await q("INSERT INTO public.oa_inventory_movements(organization_id,item_id,quantity_delta,reason) VALUES($1,$2,1,'fixture-unlinked')",[org,a]);
 current=await service.read(owner);assert.equal(current.integrity_ok,false);assert.equal(current.valuation,null);assert.equal(current.alerts.discrepancy_product_count,1);assert.equal(current.products.find(r=>r.item_id===a).alerts.reorder_review_needed,false);
 const fn='oa_private.review_medication_threshold(uuid,uuid,uuid,integer,text,integer,integer,text,timestamptz)',oids=(await q("SELECT 'oa_private.medication_threshold_revisions'::regclass::oid AS t,$1::regprocedure::oid AS f,'oa_private.read_medication_inventory_overview(uuid,timestamptz)'::regprocedure::oid AS r",[fn])).rows[0];
 for(const pool of [db.runtimePool,db.checkinPool,db.historyPool,db.retailPool,db.timePool,db.businessPool,db.businessWritePool]){
  assert.deepEqual((await pool.query("SELECT has_table_privilege(current_user,$1::oid,'SELECT,INSERT,UPDATE,DELETE') AS t,has_function_privilege(current_user,$2::oid,'EXECUTE') AS w,has_function_privilege(current_user,$3::oid,'EXECUTE') AS r",[oids.t,oids.f,oids.r])).rows[0],{t:false,w:false,r:false});
 }
 for(const role of ['anon','authenticated'])await assert.rejects(()=>db.asBrowserRole(role,run=>run('SELECT * FROM oa_private.medication_threshold_revisions')),{code:'42501'});
 await assert.rejects(()=>db.medicationCatalogPool.query('UPDATE public.oa_inventory_items SET reorder_threshold=0'),{code:'42501'});
 await q("UPDATE public.oa_team_members SET active=false WHERE organization_id=$1 AND user_id=$2",[org,manager.user_id]);await assert.rejects(()=>service.read(manager),{code:'FORBIDDEN'});
});

test('disposable medication startup verifies complete dedicated ACLs and denies cross-role or default-off privilege drift',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-operational-candidate',medicationCatalog:true,registeredIv:true,workforceRoster:true,workforceCalendar:true});t.after(()=>db.close());
 const f=await seedHostedOperationalFixture({db,allowedOrigin:'https://clinic.example.invalid',businessRecords:true,businessDrafts:true,invoiceReview:true,memberCart:true,memberOrders:true,registeredIv:true,workforceRoster:true,workforceCoverage:true});
 const config=f.configuration,enabled={...config,allowSyntheticMedicationStartup:true,medicationFixture:db},q=db.query;
 const start=c=>createHostedOperationalApplication(c);
 assert.equal((await start(config)).medicationStartupVerified,false);
 for(const bad of [{...config,allowSyntheticMedicationStartup:true},{...config,medicationFixture:db},{...enabled,medicationFixture:{...db}},{...enabled,allowSyntheticMedicationStartup:'true'},{...enabled,database:'other'}])await assert.rejects(()=>start(bad),TypeError);
 await assert.rejects(()=>start(enabled),/Unsafe medication startup privileges/);
 await installMedicationPlans(db,f.ids.org);
 assert.equal((await start(enabled)).medicationStartupVerified,true);
 assert.equal((await start(config)).medicationStartupVerified,false);
 await assert.rejects(()=>start({...enabled,organizationId:f.ids.other}));
 const med='"'+db.medicationCatalogRole+'"',callback='"'+db.runtimeRole+'"',history='"'+db.historyRole+'"';
 async function drift(grant,revoke,configuration=enabled){
  await q(grant);
  try{await assert.rejects(()=>start(configuration),/Unsafe medication startup privileges/);}
  finally{await q(revoke);}
 }
 await drift('GRANT UPDATE ON oa_private.medication_catalog_revisions TO '+med,'REVOKE UPDATE ON oa_private.medication_catalog_revisions FROM '+med);
 await drift('GRANT SELECT ON public.oa_expenses TO '+med,'REVOKE SELECT ON public.oa_expenses FROM '+med);
 await drift('GRANT EXECUTE ON FUNCTION oa_private.medication_item_ledger_matches(uuid,uuid) TO '+med,'REVOKE EXECUTE ON FUNCTION oa_private.medication_item_ledger_matches(uuid,uuid) FROM '+med);
 await drift('REVOKE SELECT ON oa_private.medication_threshold_current FROM '+med,'GRANT SELECT ON oa_private.medication_threshold_current TO '+med);
 await drift('REVOKE EXECUTE ON FUNCTION oa_private.read_medication_inventory_overview(uuid,timestamptz) FROM '+med,'GRANT EXECUTE ON FUNCTION oa_private.read_medication_inventory_overview(uuid,timestamptz) TO '+med);
 await drift('GRANT SELECT (status) ON oa_private.medication_catalog_revisions TO '+callback,'REVOKE SELECT (status) ON oa_private.medication_catalog_revisions FROM '+callback,config);
 await drift('GRANT EXECUTE ON FUNCTION oa_private.read_medication_supplier_coverage(uuid) TO '+history,'REVOKE EXECUTE ON FUNCTION oa_private.read_medication_supplier_coverage(uuid) FROM '+history);
 await drift('GRANT EXECUTE ON FUNCTION oa_private.read_medication_record_directory(uuid,text,uuid,text) TO '+history,'REVOKE EXECUTE ON FUNCTION oa_private.read_medication_record_directory(uuid,text,uuid,text) FROM '+history);
 await drift('REVOKE EXECUTE ON FUNCTION oa_private.read_medication_record_directory(uuid,text,uuid,text) FROM '+med,'GRANT EXECUTE ON FUNCTION oa_private.read_medication_record_directory(uuid,text,uuid,text) TO '+med);
 await drift('GRANT SELECT ON oa_private.medication_catalog_current TO authenticated','REVOKE SELECT ON oa_private.medication_catalog_current FROM authenticated');
 await drift('ALTER TABLE oa_private.medication_threshold_revisions DISABLE ROW LEVEL SECURITY','ALTER TABLE oa_private.medication_threshold_revisions ENABLE ROW LEVEL SECURITY');
 assert.equal((await start(enabled)).medicationStartupVerified,true);
});

test('protected medication HTTP transport uses canonical services, reviewed operations and nonadditive owner reporting',async t=>{
 const origin='https://clinic.example.invalid',at=Date.now(),root='/api/staff/medications/';
 const db=await startDisposablePostgres({schemaMode:'hosted-operational-candidate',medicationCatalog:true});t.after(()=>db.close());
 const f=await seedHostedOperationalFixture({db,allowedOrigin:origin,at,businessRecords:true,businessDrafts:true,invoiceReview:true}),org=f.ids.org,q=db.query;
 await installMedicationPlans(db,org);
 const off=await createHostedOperationalApplication(f.configuration);
 const app=await createHostedOperationalApplication({...f.configuration,allowSyntheticMedicationStartup:true,medicationFixture:db});
 const [owner,manager,clinician,ma,member,weak,foreign]=await Promise.all([f.issue('owner'),f.issue('manager'),f.issue('clinician'),f.issue('ma'),f.issue('member','member',false,'session-a'),f.issue('clinician','workforce',false),f.issue('foreign-workforce')]);
 const call=async(path,token,body,target=app,opts={})=>{
  const r=await target.handle(new Request(origin+path,{method:opts.method??(body===undefined?'GET':'POST'),headers:{...(token?{authorization:'Bearer '+token}:{}),...(body===undefined?{}:{origin:opts.origin??origin,'content-type':'application/json'}),...opts.headers},...(body===undefined?{}:{body:typeof body==='string'?body:JSON.stringify(body)})}));
  assert.equal(r.headers.get('cache-control'),'no-store');return {status:r.status,json:await r.json()};
 };
 const get=async(path,token=owner,target=app)=>{const r=await call(root+path,token,undefined,target);assert.equal(r.status,200,JSON.stringify(r));return r.json;};
 const post=async(path,token,body)=>{const r=await call(root+path,token,body);assert.equal(r.status,200,JSON.stringify(r));return r.json;};
 for(const token of [null,member,weak,foreign])assert.equal((await call(root+'overview',token)).status,401);
 assert.equal((await call(root+'overview',owner,undefined,off)).status,404);
 assert.equal((await call('/api/private/session',owner,undefined,off)).json.medicationInventoryEnabled,undefined);
 for(const token of [owner,manager,clinician,ma])assert.equal((await call('/api/private/session',token)).json.medicationInventoryEnabled,true);
 assert.equal((await call('/api/private/session',member)).json.medicationInventoryEnabled,undefined);
 assert.equal((await call(root+'overview?organization_id='+f.ids.other,owner)).status,400);
 assert.equal((await call(root+'identify',owner,{code:'x',actor_id:f.ids.owner})).status,400);
 assert.equal((await call(root+'identify',owner,'{')).status,400);
 assert.equal((await call(root+'identify',owner,{code:'x'},app,{origin:'https://foreign.example.invalid'})).status,403);
 assert.equal((await call(root+'identify',owner,{code:'x'},app,{headers:{'sec-fetch-site':'cross-site'}})).status,403);
 assert.equal((await call(root+'identify',owner,{code:'x'},app,{headers:{'content-type':'text/plain'}})).status,415);
 assert.equal((await call(root+'identify',owner,{code:'x'.repeat(5000)})).status,413);
 assert.equal((await call(root+'identify',owner)).status,405);
 assert.equal((await call(root+'unknown',owner)).status,404);
 const vendor=randomUUID(),sdv=randomUUID(),mdv=randomUUID(),expense=randomUUID();
 await q("INSERT INTO public.oa_vendors(id,organization_id,name) VALUES($1,$2,'Invented transport supplier')",[vendor,org]);
 await q("INSERT INTO public.oa_inventory_items(id,organization_id,sku,description,reorder_threshold) VALUES($1,$2,'FIXTURE-MED-HTTP-S','Invented SDV',0),($3,$2,'FIXTURE-MED-HTTP-M','Invented MDV',0)",[sdv,org,mdv]);
 await q("INSERT INTO public.oa_expenses(id,organization_id,vendor_id,category,amount_cents,incurred_on,status) VALUES($1,$2,$3,'iv_inventory',1801,CURRENT_DATE,'approved')",[expense,org,vendor]);
 for(const [id,type,suffix] of [[sdv,'sdv','S'],[mdv,'mdv','M']]){
  const p={item_id:id,request_id:randomUUID(),expected_revision:0,action:'propose',evidence:{vendor_id:vendor,label_ref:'fixture-label-http-'+suffix.toLowerCase(),supplier_code:'FIXTURE-MED-HTTP-'+suffix,gtin:null,container_type:type,unit:'microliter',quantity_units:10000},reviewed:true};
  assert.equal((await call(root+'catalog/change',clinician,p)).status,403);
  const proposed=await post('catalog/change',owner,p);assert.equal(proposed.status,'pending');
  assert.equal((await get('catalog',ma)).records.some(r=>r.item_id===id),false);
  const a={...p,request_id:randomUUID(),expected_revision:1,action:'approve',evidence:{}};
  assert.equal((await call(root+'catalog/change',owner,a)).status,403);assert.equal((await post('catalog/change',manager,a)).status,'approved');
  assert.equal((await get('catalog/history?item_id='+id)).records.length,2);
  assert.equal((await call(root+'catalog/history?item_id='+id,ma)).status,403);
  const identified=await post('identify',ma,{code:p.evidence.supplier_code});assert.equal(identified.item_id,id);assert.equal(identified.clinical_use_enabled,false);
 }
 assert.equal((await get('catalog',clinician)).records.length,2);
 assert.equal((await post('identify',ma,{code:'https://example.invalid/patient'})).status,'unresolved');
 const receive=(item,lot,cost)=>({item_id:item,request_id:randomUUID(),catalog_revision:2,receipt_ref:'fixture-receipt-'+randomUUID(),lot,expires_on:new Date(at+90*86400000).toISOString().slice(0,10),bud_at:new Date(at+5*86400000).toISOString(),storage_ref:'fixture-storage-http',serials:[null,null],total_cost_cents:cost,expense_id:null,reviewed:true});
 const rp=receive(sdv,'FIXTURE-LOT-S',1001),mp=receive(mdv,'FIXTURE-LOT-M',800);
 assert.equal((await call(root+'receive',ma,rp)).status,403);
 const s=await post('receive',owner,rp),m=await post('receive',manager,mp);assert.deepEqual(await post('receive',owner,rp),s);
 const [single,quarantine]=s.containers.map(v=>v.qr),[multi,held]=m.containers.map(v=>v.qr);assert.equal(new Set([single,quarantine,multi,held]).size,4);
 const stock=await post('container',ma,{qr:single});assert.equal(stock.container.remaining_units,10000);assert.equal(stock.clinical_use_enabled,false);assert.equal(Object.hasOwn(stock.container,'acquisition_cost_cents'),false);
 assert.equal(Object.hasOwn(stock.container,'qr_matrix'),false);assert.equal(Object.hasOwn((await post('container',clinician,{qr:single})).container,'qr_matrix'),false);
 for(const c of [...s.containers,...m.containers]){assert.equal(c.qr_matrix.length,33);assert.ok(c.qr_matrix.every(row=>/^[01]{33}$/.test(row)));assert.deepEqual((await post('container',owner,{qr:c.qr})).container.qr_matrix,c.qr_matrix);assert.deepEqual((await post('identify',manager,{code:c.qr})).container.qr_matrix,c.qr_matrix);}
 assert.equal(new Set([...s.containers,...m.containers].map(c=>c.qr_matrix.join(''))).size,4);
 assert.equal((await post('identify',clinician,{code:single})).status,'container_found');
 const ev=(qr,action,revision,patch={})=>({qr,action,expected_revision:revision,request_id:randomUUID(),quantity_units:null,unit:null,discard_at:null,policy_ref:null,session_ref:null,reason_ref:'fixture-event-http',reviewed:true,...patch});
 const open=qr=>ev(qr,'open',0,{discard_at:new Date(at+60000).toISOString(),policy_ref:'fixture-policy-http',session_ref:'fixture-session-http'});
 const use=(qr,qty)=>ev(qr,'use',1,{quantity_units:qty,unit:'microliter',session_ref:'fixture-session-http'});
 assert.equal((await call(root+'container/change',owner,open(single))).status,403);
 assert.equal((await post('container/change',clinician,open(single))).state,'opened');
 const up=use(single,3000),used=await post('container/change',clinician,up);assert.equal(used.administration_confirmed,false);assert.equal(used.waste_delta,7000);assert.deepEqual(await post('container/change',clinician,up),used);
 const history=await post('container/history',ma,{qr:single});assert.equal(history.records.length,2);assert.equal(Object.hasOwn(history.records[1],'used_cost_cents'),false);
 const cp={qr:single,correction_id:randomUUID(),request_id:randomUUID(),target_revision:2,expected_container_revision:2,action:'propose',corrected_used:2500,corrected_wasted:7500,unit:'microliter',reason_ref:'fixture-correction-http',reviewed:true};
 assert.equal((await call(root+'correction',clinician,cp)).status,403);assert.equal((await post('correction',owner,cp)).status,'pending');
 const ca={...cp,request_id:randomUUID(),action:'approve'};assert.equal((await call(root+'correction',owner,ca)).status,403);assert.equal((await post('correction',manager,ca)).status,'approved');
 assert.equal((await post('correction/history',owner,{qr:single})).records.length,2);
 await post('container/change',clinician,open(multi));await post('container/change',clinician,use(multi,2500));
 const countBeforeHold={qr:multi,count_id:randomUUID(),request_id:randomUUID(),expected_container_revision:2,action:'propose',observed_remaining:5000,unit:'microliter',source_ref:'fixture-count-http',reviewed:true};
 assert.equal((await call(root+'physical-count',owner,countBeforeHold)).status,409);
 assert.equal((await post('container',clinician,{qr:multi})).container.remaining_units,7500);
 const countHold=await post('container/change',manager,ev(multi,'quarantine',2));assert.equal(countHold.state,'quarantined');assert.equal(countHold.revision,3);
 const pc={...countBeforeHold,count_id:randomUUID(),request_id:randomUUID(),expected_container_revision:countHold.revision};
 assert.equal((await post('physical-count',owner,pc)).status,'pending');
 assert.equal((await post('physical-count',manager,{...pc,request_id:randomUUID(),action:'approve'})).status,'approved');
 assert.equal((await post('physical-count/history',owner,{qr:multi})).records.length,2);
 assert.equal((await call(root+'physical-count/history',ma,{qr:multi})).status,403);
 assert.equal((await post('container',clinician,{qr:multi})).container.remaining_units,5000);
 // Physical shortage evidence remains intact; nested costs are administrative-only.
 for(const token of [owner,manager]){
  const loss=(await post('container/history',token,{qr:multi})).records.find(r=>r.action==='physical_count');
  assert.ok(loss);assert.equal(loss.result.inventory_loss_delta,2500);assert.equal(loss.result.inventory_loss_cost_cents,100);
 }
 for(const token of [clinician,ma]){
  const loss=(await post('container/history',token,{qr:multi})).records.find(r=>r.action==='physical_count');
  assert.ok(loss);assert.equal(loss.result.inventory_loss_delta,2500);assert.equal(loss.result.remaining_units,5000);
  for(const key of ['used_cost_cents','wasted_cost_cents','inventory_loss_cost_cents']){
   assert.equal(Object.hasOwn(loss,key),false);assert.equal(Object.hasOwn(loss.result,key),false);
  }
 }
 assert.equal((await post('container/change',manager,ev(quarantine,'quarantine',0))).state,'quarantined');
 const recall={item_id:mdv,request_id:randomUUID(),catalog_revision:2,lot:'FIXTURE-LOT-M',source_ref:'fixture-recall-http',reviewed:true};
 const rr=await post('recalls/record',owner,recall);assert.equal((await get('recalls',ma)).records.length,1);
 assert.equal((await post('recalls/affected',ma,{recall_id:rr.recall_id,after:null})).records.length,2);
 assert.equal((await post('container',ma,{qr:held})).container.hold_reason,'lot_recalled');
 assert.equal((await call(root+'container/change',clinician,open(held))).status,409);
 const match={expense_id:expense,request_id:randomUUID(),expected_revision:0,action:'propose',receipt_ids:[s.receipt_id,m.receipt_id],reason_ref:'fixture-supplier-match-http',reviewed:true};
 assert.equal((await post('supplier/change',owner,match)).status,'pending');
 assert.equal((await post('supplier/change',manager,{...match,request_id:randomUUID(),expected_revision:1,action:'approve'})).status,'approved');
 assert.equal((await get('supplier/coverage',manager)).matched_expense_cents,1801);
 assert.equal((await get('supplier/history?expense_id='+expense)).records.length,2);assert.equal((await call(root+'supplier/coverage',ma)).status,403);
 const threshold={item_id:sdv,request_id:randomUUID(),expected_revision:0,action:'propose',old_threshold:0,new_threshold:2,reason_ref:'fixture-threshold-http',reviewed:true};
 assert.equal((await post('threshold/change',owner,threshold)).status,'pending');
 assert.equal((await post('threshold/change',manager,{...threshold,request_id:randomUUID(),expected_revision:1,action:'approve'})).status,'approved');
 assert.equal((await get('threshold/history?item_id='+sdv)).records.length,2);
 const overview=await get('overview');assert.equal(overview.integrity_ok,true);assert.equal(overview.valuation.known_acquisition_cents,1801);
 assert.equal(Object.hasOwn(await get('overview',ma),'valuation'),false);
 assert.equal(Object.hasOwn(await get('valuation?item_id='+sdv,clinician),'valuation'),false);
 assert.equal((await get('valuation?item_id='+sdv)).clinical_use_enabled,false);
 const before=await call('/api/owner/financial-report',owner,undefined,off),after=await call('/api/owner/financial-report',owner);
 assert.equal(before.status,200);assert.equal(after.status,200);const {medication_inventory,...base}=after.json.report;
 // Independent read transactions intentionally have different PostgreSQL CURRENT_TIMESTAMP cutoffs.
 // Verify both timestamps, their order, and exact equality of every other report field.
 const {as_of:beforeAt,...beforeEvidence}=before.json.report,{as_of:afterAt,...afterEvidence}=base;
 assert.ok(Number.isFinite(Date.parse(beforeAt)));assert.ok(Number.isFinite(Date.parse(afterAt)));assert.ok(Date.parse(afterAt)>=Date.parse(beforeAt));
 assert.deepEqual(afterEvidence,beforeEvidence);assert.equal(medication_inventory.additional_expense_cents,0);assert.equal(medication_inventory.valuation.known_acquisition_cents,1801);
 assert.equal((await call('/api/owner/financial-report',manager)).status,403);
 assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_expenses')).rows[0].n,1);
 assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_payments')).rows[0].n,0);
 assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_inventory_movements')).rows[0].n,3);
 // Directory reads remain administrative, bounded and tenant fixed; no public-table grants.
 const directory=(kind,search='',after=null)=>({kind,search,after});
 for(const token of [null,member,weak,foreign])assert.equal((await call(root+'directory',token,directory('expenses'))).status,401);
 for(const token of [clinician,ma])assert.equal((await call(root+'directory',token,directory('receipts'))).status,403);
 assert.equal((await call(root+'directory',owner,directory('products'),off)).status,404);
 for(const p of [directory('patients'),directory('products','x'.repeat(81)),directory('products','x','bad-cursor'),{...directory('products'),organization_id:f.ids.other}])assert.equal((await call(root+'directory',owner,p)).status,400);
 const otherVendor=randomUUID(),extraVendors=Array.from({length:52},()=>randomUUID());
 await q("INSERT INTO public.oa_vendors(id,organization_id,name) VALUES($1,$2,'Directory pagination foreign supplier')",[otherVendor,f.ids.other]);
 await q("INSERT INTO public.oa_vendors(id,organization_id,name) SELECT id,$1,'Directory pagination supplier' FROM unnest($2::uuid[]) x(id)",[org,extraVendors]);
 const page1=await post('directory',owner,directory('suppliers','Directory pagination'));assert.equal(page1.records.length,50);assert.ok(page1.next_cursor);
 const page2=await post('directory',manager,directory('suppliers','Directory pagination',page1.next_cursor));assert.equal(page2.records.length,2);assert.equal(page2.next_cursor,null);
 assert.deepEqual([...page1.records,...page2.records].map(r=>r.id).sort(),extraVendors.slice().sort());assert.ok(![...page1.records,...page2.records].some(r=>r.id===otherVendor));
 assert.deepEqual((await post('directory',owner,directory('suppliers','%'))).records,[]);
 const products=await post('directory',owner,directory('products','FIXTURE-MED-HTTP'));assert.deepEqual(products.records.map(r=>r.id).sort(),[sdv,mdv].sort());assert.ok(products.records.every(r=>r.catalog_status==='approved'&&r.catalog_revision===2));
 const expenseEvidence=(await post('directory',manager,directory('expenses',expense))).records;assert.equal(expenseEvidence.length,1);assert.equal(expenseEvidence[0].amount_cents,1801);assert.equal(expenseEvidence[0].match_status,'approved');assert.equal(expenseEvidence[0].eligible_expense_evidence,true);
 const receiptEvidence=(await post('directory',manager,directory('receipts','FIXTURE-MED-HTTP'))).records;assert.deepEqual(receiptEvidence.map(r=>r.id).sort(),[s.receipt_id,m.receipt_id].sort());assert.ok(receiptEvidence.every(r=>r.reserved_expense_id===expense&&r.match_status==='approved'&&r.vendor_id===vendor));assert.equal(receiptEvidence.reduce((n,r)=>n+r.total_cost_cents,0),1801);
 assert.equal((await db.medicationCatalogPool.query("SELECT has_any_column_privilege(current_user,'public.oa_expenses','SELECT') AS readable")).rows[0].readable,false);
 for(const pool of [db.runtimePool,db.historyPool,db.businessPool,db.businessWritePool])await assert.rejects(()=>pool.query('SELECT oa_private.read_medication_record_directory($1,$2,$3,$4)',[f.ids.owner,'expenses',null,'']),{code:'42501'});
 assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_expenses')).rows[0].n,1);assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_payments')).rows[0].n,0);assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_inventory_movements')).rows[0].n,3);
 await q('UPDATE public.oa_team_members SET active=false WHERE organization_id=$1 AND user_id=$2',[org,f.ids.ma]);
 assert.equal((await call(root+'directory',manager,directory('expenses'))).status,401);
 assert.equal((await call(root+'overview',manager)).status,401);
});
