// Mandatory real PostgreSQL: only synthetic catalog evidence, no stock posting.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {startDisposablePostgres} from '../../db/local-postgres-fixture.mjs';
import {medicationCatalogGrantPlan} from '../../db/hosted-review/medication-catalog-runtime-grants.mjs';
import {createHostedMedicationCatalog} from '../../lib/hosted-medication-catalog.mjs';
import {createPostgresTransactionRunner} from '../../lib/postgres-transaction-runner.mjs';
import {seedHostedOperationalFixture} from './hosted-operational-fixture.mjs';
test('canonical disposable medication catalog independently reviews exact mappings and retains revisions without stock or clinical effects',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-operational-candidate',medicationCatalog:true});t.after(()=>db.close());
 const f=await seedHostedOperationalFixture({db,allowedOrigin:'https://clinic.example.invalid'}),q=db.query,org=f.ids.org;
 const config={db,organizationId:org,allowSyntheticMedicationCatalog:true};
 assert.throws(()=>createHostedMedicationCatalog({...config,allowSyntheticMedicationCatalog:false}),TypeError);
 assert.throws(()=>createHostedMedicationCatalog({...config,db:{...db}}),TypeError);
 assert.throws(()=>medicationCatalogGrantPlan({roleName:db.medicationCatalogRole,organizationId:org}),TypeError);
 await createPostgresTransactionRunner({pool:db.pool})(async({query})=>{for(const sql of medicationCatalogGrantPlan({roleName:db.medicationCatalogRole,organizationId:org,allowSyntheticMedicationCatalog:true}))await query(sql);});
 const owner={organization_id:org,user_id:f.ids.owner,role:'owner',active:true,mfaVerified:true};
 const manager={...owner,user_id:f.ids.ma,role:'manager'},clinician={...owner,user_id:f.ids.clinician,role:'clinician'},employee={...owner,user_id:f.ids.medicalAssistant,role:'ma'};
 const item=randomUUID(),second=randomUUID(),otherItem=randomUUID(),vendor=randomUUID(),otherVendor=randomUUID();
 await q("INSERT INTO public.oa_vendors(id,organization_id,name) VALUES($1,$2,'Invented catalog vendor'),($3,$4,'Other invented vendor')",[vendor,org,otherVendor,f.ids.other]);
 await q("INSERT INTO public.oa_inventory_items(id,organization_id,sku,description) VALUES($1,$2,'FIXTURE-MED-A','Invented catalog item'),($3,$2,'FIXTURE-MED-B','Second invented item'),($4,$5,'FIXTURE-MED-OTHER','Foreign invented item')",[item,org,second,otherItem,f.ids.other]);
 let service=createHostedMedicationCatalog(config);
 const evidence={vendor_id:vendor,label_ref:'fixture-label-a',supplier_code:'FIXTURE-MED-CODE-A',gtin:'00012345600012',container_type:'sdv',unit:'microliter',quantity_units:10000};
 const body=(id,action,expected_revision,evidence={})=>({item_id:id,request_id:randomUUID(),action,expected_revision,evidence,reviewed:true});
 const proposal=body(item,'propose',0,evidence);
 for(const actor of [clinician,employee,{...owner,mfaVerified:false},{...owner,organization_id:f.ids.other}])await assert.rejects(()=>service.change(actor,proposal),{code:'FORBIDDEN'});
 await assert.rejects(()=>service.change(owner,{...proposal,evidence:{...evidence,label_ref:'real-reference'}}),{code:'VALIDATION'});
 await assert.rejects(()=>service.change(owner,{...proposal,evidence:{...evidence,vendor_id:otherVendor}}),{code:'NOT_FOUND'});
 await assert.rejects(()=>service.change(owner,{...proposal,item_id:otherItem}),{code:'NOT_FOUND'});
 assert.equal((await service.list(owner)).records.length,0);
 assert.deepEqual(await service.lookup(employee,evidence.supplier_code),{status:'unresolved'});
 const made=await service.change(owner,proposal);assert.equal(made.status,'pending');assert.equal(made.revision,1);assert.equal(made.stock_enabled,false);
 assert.deepEqual(await service.change(owner,proposal),made);
 await assert.rejects(()=>service.change(manager,proposal),{code:'CONFLICT'});
 assert.equal((await service.list(employee)).records.length,0);
 assert.deepEqual(await service.lookup(clinician,evidence.gtin),{status:'unresolved'});
 await assert.rejects(()=>service.change(owner,body(item,'approve',1)),{code:'FORBIDDEN'});
 const approval=body(item,'approve',1),rival=body(item,'reject',1);
 const race=await Promise.allSettled([service.change(manager,approval),service.change(manager,rival)]);
 assert.equal(race.filter(r=>r.status==='fulfilled').length,1);assert.equal(race.filter(r=>r.status==='rejected').length,1);
 let current=(await service.list(owner)).records[0];
 if(current.status==='rejected'){
  await service.change(owner,body(item,'propose',2,evidence));
  await service.change(manager,body(item,'approve',3));
  current=(await service.list(owner)).records[0];
 }
 assert.equal(current.status,'approved');assert.equal((await service.list(employee)).records.length,1);
 for(const code of [evidence.supplier_code,evidence.gtin,'(01)00012345600012(17)271231(10)DEMO']){
  const match=await service.lookup(employee,code);assert.equal(match.status,'mapped_for_review');assert.equal(match.item_id,item);assert.equal(match.revision,current.revision);assert.equal(match.stock_enabled,false);assert.equal(match.clinical_use_enabled,false);
 }
 for(const code of ['ref-plenishiv-50ml','https://example.invalid','oa1_fake','oam1_'+randomUUID()])assert.deepEqual(await service.lookup(employee,code),{status:'unresolved'});
 await assert.rejects(()=>service.change(owner,body(second,'propose',0,{...evidence,label_ref:'fixture-label-b'})),{code:'CONFLICT'});
 await assert.rejects(()=>service.history(employee,item),{code:'FORBIDDEN'});
 const prior=(await service.history(owner,item)).records;
 const retired=await service.change(owner,body(item,'retire',current.revision));assert.equal(retired.status,'retired');
 assert.deepEqual(await service.lookup(clinician,evidence.gtin),{status:'unresolved'});
 service=createHostedMedicationCatalog(config);
 const retained=(await service.history(manager,item)).records;assert.deepEqual(retained.slice(0,-1),prior);assert.equal(retained.at(-1).status,'retired');
 await assert.rejects(()=>service.change(owner,body(second,'propose',0,{...evidence,label_ref:'fixture-label-b'})),{code:'CONFLICT'});
 // Current membership is checked for every call; an inactive actor cannot read or approve.
 await q("UPDATE public.oa_team_members SET active=false WHERE organization_id=$1 AND user_id=$2",[org,manager.user_id]);
 await assert.rejects(()=>service.list(manager),{code:'FORBIDDEN'});
 const fn='oa_private.apply_medication_catalog_review(uuid,uuid,uuid,integer,text,jsonb,timestamptz)';
 const direct=await db.medicationCatalogPool.query('SELECT '+fn.split('(')[0]+'($1,$2,$3,$4,$5,$6,$7) AS r',[manager.user_id,item,randomUUID(),retired.revision,'propose',JSON.stringify(evidence),new Date()]);
 assert.equal(direct.rows[0].r.error,'FORBIDDEN');
 // Resolve object OIDs with the fixture owner: unrelated logins can lack schema USAGE,
 // so name-based privilege introspection itself is correctly denied (SQLSTATE 42501).
 // OID-based checks inspect the exact ACL without granting schema visibility.
 const objects=(await q("SELECT 'oa_private.medication_catalog_revisions'::regclass::oid AS revisions,'oa_private.medication_catalog_current'::regclass::oid AS current_view,'oa_private.medication_catalog_staff'::regclass::oid AS staff_view,$1::regprocedure::oid AS routine",[fn])).rows[0];
 for(const pool of [db.runtimePool,db.checkinPool,db.historyPool,db.retailPool,db.timePool,db.businessPool,db.businessWritePool]){
  const acl=(await pool.query("SELECT has_table_privilege(current_user,$1::oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS r,has_any_column_privilege(current_user,$1::oid,'SELECT,INSERT,UPDATE,REFERENCES') AS rc,has_table_privilege(current_user,$2::oid,'SELECT') AS c,has_any_column_privilege(current_user,$2::oid,'SELECT') AS cc,has_table_privilege(current_user,$3::oid,'SELECT') AS s,has_any_column_privilege(current_user,$3::oid,'SELECT') AS sc,has_function_privilege(current_user,$4::oid,'EXECUTE') AS w",[objects.revisions,objects.current_view,objects.staff_view,objects.routine])).rows[0];
  assert.deepEqual(acl,{r:false,rc:false,c:false,cc:false,s:false,sc:false,w:false});
  await assert.rejects(()=>pool.query('SELECT * FROM oa_private.medication_catalog_revisions'),{code:'42501'});
  await assert.rejects(()=>pool.query('SELECT * FROM oa_private.medication_catalog_current'),{code:'42501'});
  await assert.rejects(()=>pool.query('SELECT oa_private.apply_medication_catalog_review($1::uuid,$2::uuid,$3::uuid,$4::integer,$5::text,$6::jsonb,$7::timestamptz)',[owner.user_id,item,randomUUID(),retired.revision,'propose',JSON.stringify(evidence),new Date()]),{code:'42501'});
 }
 for(const role of ['anon','authenticated'])await assert.rejects(()=>db.asBrowserRole(role,run=>run('SELECT * FROM oa_private.medication_catalog_current')),{code:'42501'});
 await assert.rejects(()=>db.medicationCatalogPool.query('UPDATE oa_private.medication_catalog_revisions SET status=status'),{code:'42501'});
 await assert.rejects(()=>db.medicationCatalogPool.query('SELECT * FROM public.oa_inventory_items'),{code:'42501'});
 await assert.rejects(()=>db.medicationCatalogPool.query('SELECT * FROM public.oa_contacts'),{code:'42501'});
 assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_inventory_movements')).rows[0].n,0);
 assert.equal((await q('SELECT count(*)::int AS n FROM public.oa_payments')).rows[0].n,0);
});
