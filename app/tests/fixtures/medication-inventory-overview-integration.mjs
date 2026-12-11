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
 await drift('GRANT SELECT ON oa_private.medication_catalog_current TO authenticated','REVOKE SELECT ON oa_private.medication_catalog_current FROM authenticated');
 await drift('ALTER TABLE oa_private.medication_threshold_revisions DISABLE ROW LEVEL SECURITY','ALTER TABLE oa_private.medication_threshold_revisions ENABLE ROW LEVEL SECURITY');
 assert.equal((await start(enabled)).medicationStartupVerified,true);
});
