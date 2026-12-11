// Mandatory actual disposable PostgreSQL: independently reviewed quantity split, retained original and no stock restoration.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {startDisposablePostgres} from '../../db/local-postgres-fixture.mjs';
import {medicationCatalogGrantPlan} from '../../db/hosted-review/medication-catalog-runtime-grants.mjs';
import {medicationReceivingGrantPlan} from '../../db/hosted-review/medication-receiving-runtime-grants.mjs';
import {medicationLifecycleGrantPlan} from '../../db/hosted-review/medication-lifecycle-runtime-grants.mjs';
import {medicationCorrectionGrantPlan} from '../../db/hosted-review/medication-correction-runtime-grants.mjs';
import {createHostedMedicationCatalog} from '../../lib/hosted-medication-catalog.mjs';
import {createHostedMedicationReceiving} from '../../lib/hosted-medication-receiving.mjs';
import {createHostedMedicationLifecycle} from '../../lib/hosted-medication-lifecycle.mjs';
import {createHostedMedicationCorrection} from '../../lib/hosted-medication-correction.mjs';
import {createPostgresTransactionRunner} from '../../lib/postgres-transaction-runner.mjs';
import {seedHostedOperationalFixture} from './hosted-operational-fixture.mjs';
test('independent medication quantity corrections conserve physical stock and exact cents with retained original evidence',async t=>{
 const db=await startDisposablePostgres({schemaMode:'hosted-operational-candidate',medicationCatalog:true});t.after(()=>db.close());
 const f=await seedHostedOperationalFixture({db,allowedOrigin:'https://clinic.example.invalid'}),q=db.query,org=f.ids.org,config={db,organizationId:org,allowSyntheticMedicationCorrection:true};
 assert.throws(()=>createHostedMedicationCorrection({...config,allowSyntheticMedicationCorrection:false}),TypeError);
 assert.throws(()=>createHostedMedicationCorrection({...config,db:{...db}}),TypeError);
 assert.throws(()=>medicationCorrectionGrantPlan({roleName:db.medicationCatalogRole,organizationId:org}),TypeError);
 await createPostgresTransactionRunner({pool:db.pool})(async({query})=>{
  for(const [plan,flag] of [[medicationCatalogGrantPlan,'allowSyntheticMedicationCatalog'],[medicationReceivingGrantPlan,'allowSyntheticMedicationReceiving'],[medicationLifecycleGrantPlan,'allowSyntheticMedicationLifecycle'],[medicationCorrectionGrantPlan,'allowSyntheticMedicationCorrection']])
   for(const sql of plan({roleName:db.medicationCatalogRole,organizationId:org,[flag]:true}))await query(sql);
 });
 const owner={organization_id:org,user_id:f.ids.owner,role:'owner',active:true,mfaVerified:true},manager={...owner,user_id:f.ids.ma,role:'manager'},clinician={...owner,user_id:f.ids.clinician,role:'clinician'},employee={...owner,user_id:f.ids.medicalAssistant,role:'ma'};
 const sdv=randomUUID(),mdv=randomUUID(),vendor=randomUUID();
 await q("INSERT INTO public.oa_vendors(id,organization_id,name) VALUES($1,$2,'Invented correction vendor')",[vendor,org]);
 await q("INSERT INTO public.oa_inventory_items(id,organization_id,sku,description) VALUES($1,$2,'FIXTURE-MED-CORR-SDV','Invented SDV'),($3,$2,'FIXTURE-MED-CORR-MDV','Invented MDV')",[sdv,org,mdv]);
 let now=Date.now();const catalog=createHostedMedicationCatalog({db,organizationId:org,allowSyntheticMedicationCatalog:true,now:()=>now}),receiving=createHostedMedicationReceiving({db,organizationId:org,allowSyntheticMedicationReceiving:true,now:()=>now}),lifecycle=createHostedMedicationLifecycle({db,organizationId:org,allowSyntheticMedicationLifecycle:true,now:()=>now}),correction=createHostedMedicationCorrection({...config,now:()=>now});
 for(const [id,type] of [[sdv,'sdv'],[mdv,'mdv']]){
  await catalog.change(owner,{item_id:id,request_id:randomUUID(),expected_revision:0,action:'propose',evidence:{vendor_id:vendor,label_ref:'fixture-label-correction-'+type,supplier_code:'FIXTURE-MED-CORR-'+type.toUpperCase(),gtin:null,container_type:type,unit:'microliter',quantity_units:10000},reviewed:true});
  await catalog.change(manager,{item_id:id,request_id:randomUUID(),expected_revision:1,action:'approve',evidence:{},reviewed:true});
 }
 const receipt=(id,total)=>receiving.receive(owner,{item_id:id,request_id:randomUUID(),catalog_revision:2,receipt_ref:'fixture-receipt-'+randomUUID(),lot:'FIXTURE-LOT-C',expires_on:new Date(now+90*86400000).toISOString().slice(0,10),bud_at:new Date(now+30*86400000).toISOString(),storage_ref:'fixture-storage-a',serials:[null],total_cost_cents:total,expense_id:null,reviewed:true});
 const single=(await receipt(sdv,333)).containers[0].qr,multi=(await receipt(mdv,1001)).containers[0].qr,unknown=(await receipt(sdv,null)).containers[0].qr;
 const event=(qr,action,expected_revision,patch={})=>({qr,action,expected_revision,request_id:randomUUID(),quantity_units:null,unit:null,discard_at:null,policy_ref:null,session_ref:null,reason_ref:'fixture-event-review',reviewed:true,...patch});
 const open=qr=>event(qr,'open',0,{discard_at:new Date(now+60000).toISOString(),policy_ref:'fixture-policy-invented',session_ref:'fixture-session-invented'});
 const use=(qr,rev,qty)=>event(qr,'use',rev,{quantity_units:qty,unit:'microliter',session_ref:'fixture-session-invented'});
 for(const [qr,qty] of [[single,3000],[multi,4000],[unknown,5000]]){await lifecycle.change(clinician,open(qr));await lifecycle.change(clinician,use(qr,1,qty));}
 const lookup=async qr=>(await receiving.lookupContainer(owner,qr)).container;
 const count=async table=>(await q('SELECT count(*)::int AS n FROM '+table)).rows[0].n;
 const stock=await count('public.oa_inventory_movements');
 const original=(await lifecycle.history(owner,single)).records;
 const propose=(qr,rev,used,wasted,target=2)=>({qr,correction_id:randomUUID(),request_id:randomUUID(),target_revision:target,expected_container_revision:rev,action:'propose',corrected_used:used,corrected_wasted:wasted,unit:'microliter',reason_ref:'fixture-correction-reviewed-count',reviewed:true});
 const decision=(p,action)=>({...p,request_id:randomUUID(),action});
 const p=propose(single,2,2500,7500);
 for(const actor of [clinician,employee,{...owner,mfaVerified:false},{...owner,organization_id:f.ids.other}])await assert.rejects(()=>correction.change(actor,p),{code:'FORBIDDEN'});
 await assert.rejects(()=>correction.change(owner,{...p,corrected_wasted:7400}),{code:'CONFLICT'});
 await assert.rejects(()=>correction.change(owner,{...p,unit:'each'}),{code:'CONFLICT'});
 await assert.rejects(()=>correction.change(owner,{...p,target_revision:1}),{code:'NOT_FOUND'});
 await assert.rejects(()=>correction.change(owner,{...p,corrected_used:-1}),{code:'VALIDATION'});
 const pending=await correction.change(owner,p);assert.equal(pending.status,'pending');assert.deepEqual(await correction.change(owner,p),pending);
 assert.equal((await lookup(single)).used_units,3000);assert.deepEqual((await lifecycle.history(owner,single)).records,original);
 await assert.rejects(()=>correction.change(owner,decision(p,'approve')),{code:'FORBIDDEN'});
 await assert.rejects(()=>correction.change(manager,{...decision(p,'approve'),corrected_used:2000,corrected_wasted:8000}),{code:'CONFLICT'});
 await assert.rejects(()=>correction.change(owner,propose(single,2,2000,8000)),{code:'CONFLICT'});
 const approve=decision(p,'approve'),race=await Promise.allSettled([correction.change(manager,approve),correction.change(manager,decision(p,'reject'))]);
 assert.equal(race.filter(r=>r.status==='fulfilled').length,1);assert.equal(race.filter(r=>r.status==='rejected'&&r.reason.code==='CONFLICT').length,1);
 let accepted=race.find(r=>r.status==='fulfilled').value,approvedRequest=approve;
 if(accepted.status==='rejected'){const again=propose(single,2,2500,7500);await correction.change(owner,again);approvedRequest=decision(again,'approve');accepted=await correction.change(manager,approvedRequest);}
 assert.equal(accepted.applied_revision,3);assert.equal(accepted.administration_confirmed,false);assert.deepEqual(await correction.change(manager,approvedRequest),accepted);
 const current=await lookup(single);assert.equal(current.state,'discarded');assert.equal(current.remaining_units,0);assert.equal(current.used_units,2500);assert.equal(current.wasted_units,7500);assert.equal(current.used_cost_cents,83);assert.equal(current.wasted_cost_cents,250);
 assert.equal(await count('public.oa_inventory_movements'),stock);
 const retained=(await lifecycle.history(owner,single)).records;assert.deepEqual(retained.slice(0,2),original);assert.equal(retained[2].action,'quantity_correction');assert.equal(retained[2].result.administration_confirmed,false);
 await assert.rejects(()=>lifecycle.change(clinician,use(single,3,1000)),{code:'CONFLICT'});
 await assert.rejects(()=>lifecycle.change(owner,event(single,'quantity_correction',3)),{code:'VALIDATION'});
 await assert.rejects(()=>correction.change(owner,propose(single,3,2000,8000)),{code:'CONFLICT'});
 const stale=propose(multi,2,3000,1000);await correction.change(owner,stale);
 await lifecycle.change(clinician,use(multi,2,2000));
 await assert.rejects(()=>correction.change(manager,decision(stale,'approve')),{code:'CONFLICT'});
 assert.equal((await correction.change(manager,decision(stale,'reject'))).status,'rejected');
 const revised=propose(multi,3,3000,1000);await correction.change(owner,revised);await correction.change(manager,decision(revised,'approve'));
 let m=await lookup(multi);assert.equal(m.remaining_units,4000);assert.equal(m.used_units,5000);assert.equal(m.wasted_units,1000);assert.equal(m.used_cost_cents,500);assert.equal(m.wasted_cost_cents,100);
 await lifecycle.change(clinician,use(multi,4,4000));m=await lookup(multi);assert.equal(m.remaining_units,0);assert.equal(m.used_cost_cents+m.wasted_cost_cents,1001);assert.equal(await count('public.oa_inventory_movements'),stock+1);
 const u=propose(unknown,2,1000,9000);await correction.change(owner,u);await correction.change(manager,decision(u,'approve'));assert.equal((await lookup(unknown)).used_cost_cents,null);assert.equal((await lookup(unknown)).wasted_cost_cents,null);
 const again=createHostedMedicationCorrection({...config,now:()=>now});
 assert.equal((await again.history(owner,single)).records.filter(r=>r.status==='approved').length,1);
 await assert.rejects(()=>again.history(employee,single),{code:'FORBIDDEN'});
 assert.equal(await count('public.oa_expenses'),0);assert.equal(await count('public.oa_payments'),0);
 const fn='oa_private.review_medication_quantity_correction(uuid,uuid,uuid,uuid,integer,integer,text,integer,integer,text,text,timestamptz)',oids=(await q("SELECT 'oa_private.medication_quantity_corrections'::regclass::oid AS t,'oa_private.medication_quantity_correction_current'::regclass::oid AS v,$1::regprocedure::oid AS f",[fn])).rows[0];
 for(const pool of [db.runtimePool,db.checkinPool,db.historyPool,db.retailPool,db.timePool,db.businessPool,db.businessWritePool]){
  assert.deepEqual((await pool.query("SELECT has_table_privilege(current_user,$1::oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE') AS t,has_any_column_privilege(current_user,$1::oid,'SELECT,INSERT,UPDATE') AS tc,has_table_privilege(current_user,$2::oid,'SELECT') AS v,has_function_privilege(current_user,$3::oid,'EXECUTE') AS w",[oids.t,oids.v,oids.f])).rows[0],{t:false,tc:false,v:false,w:false});
  await assert.rejects(()=>pool.query('SELECT * FROM oa_private.medication_quantity_corrections'),{code:'42501'});
 }
 for(const role of ['anon','authenticated'])await assert.rejects(()=>db.asBrowserRole(role,run=>run('SELECT * FROM oa_private.medication_quantity_corrections')),{code:'42501'});
 await assert.rejects(()=>db.medicationCatalogPool.query('UPDATE oa_private.medication_quantity_corrections SET status=status'),{code:'42501'});
 await assert.rejects(()=>db.medicationCatalogPool.query('DELETE FROM oa_private.medication_container_events'),{code:'42501'});
 await q("UPDATE public.oa_team_members SET active=false WHERE organization_id=$1 AND user_id=$2",[org,manager.user_id]);await assert.rejects(()=>again.history(manager,single),{code:'FORBIDDEN'});
});
