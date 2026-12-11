// Internal disposable lot hold and paginated affected-container evidence.
import {isDisposableMedicationCatalogPostgres} from '../db/local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from './postgres-transaction-runner.mjs';
import {BusinessError} from './business-api.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const admins=['owner','manager'],roles=[...admins,'clinician','ma'];
const fail=(code,message)=>{throw new BusinessError(code,message);};
const invalid=()=>fail('VALIDATION','Exact reviewed synthetic lot recall required');
const denied=()=>fail('FORBIDDEN','Current verified authorized workforce role required');
export function createHostedMedicationLotRecall({db,organizationId,allowSyntheticMedicationLotRecall=false,now=Date.now}={}){
 if(!isDisposableMedicationCatalogPostgres(db)||allowSyntheticMedicationLotRecall!==true||!uuid(organizationId)||typeof now!=='function'||!db.medicationCatalogPool||!/^oa_fixture_medcatalog_[a-f0-9]{24}$/.test(db.medicationCatalogRole)||db.medicationCatalogRole.slice(-24)!==db.database.slice(-24))throw TypeError('Explicit restricted disposable medication lot recall required');
 const org=organizationId,run=createPostgresTransactionRunner({pool:db.medicationCatalogPool});
 function guard(actor,write=false){
  if(actor?.organization_id!==org||actor.active!==true||actor.mfaVerified!==true||!uuid(actor.user_id)||!(write?admins:roles).includes(actor.role))denied();
 }
 async function authorize(q,actor,write=false){
  guard(actor,write);
  const proof=(await q("SELECT current_database() AS db,current_user AS usr,session_user AS login,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolreplication,rolinherit,EXISTS(SELECT 1 FROM pg_auth_members a WHERE a.member=r.oid) AS member_of FROM pg_roles r WHERE rolname=current_user")).rows[0];
  if(!proof||proof.db!==db.database||proof.usr!==db.medicationCatalogRole||proof.login!==proof.usr||['rolsuper','rolbypassrls','rolcreatedb','rolcreaterole','rolreplication','rolinherit','member_of'].some(k=>proof[k]!==false))denied();
  await q('SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))',['oa-medication-catalog:'+org]);
  const current=(await q('SELECT role,active FROM oa_private.medication_catalog_staff WHERE organization_id=$1 AND staff_id=$2',[org,actor.user_id])).rows[0];
  if(current?.role!==actor.role||current.active!==true)denied();
 }
 async function record(actor,p){
  guard(actor,true);
  if(!exact(p,['item_id','request_id','catalog_revision','lot','source_ref','reviewed'])||!uuid(p.item_id)||!uuid(p.request_id)||!Number.isSafeInteger(p.catalog_revision)||p.catalog_revision<1||p.catalog_revision>=2147483647||typeof p.lot!=='string'||!/^FIXTURE-LOT-[A-Z0-9_-]{1,8}$/.test(p.lot)||typeof p.source_ref!=='string'||!/^fixture-recall-[a-z0-9_-]{1,70}$/.test(p.source_ref)||p.reviewed!==true)invalid();
  return run(async({query:q})=>{
   await authorize(q,actor,true);
   const at=new Date(now());if(!Number.isFinite(+at))invalid();
   const result=(await q('SELECT oa_private.record_medication_lot_recall($1,$2,$3,$4,$5,$6,$7) AS result',[actor.user_id,p.request_id,p.item_id,p.catalog_revision,p.lot,p.source_ref,at])).rows[0]?.result;
   if(!result||typeof result!=='object')fail('INTERNAL','Lot recall unavailable');
   if(result.error)fail(['VALIDATION','CONFLICT','FORBIDDEN','NOT_FOUND'].includes(result.error)?result.error:'INTERNAL','Medication lot recall held for review');
   return result;
  });
 }
 async function list(actor,after=null){
  if(after!==null&&!uuid(after))invalid();
  return run(async({query:q})=>{
   await authorize(q,actor);
   const rows=(await q('SELECT recall_id,result FROM oa_private.medication_lot_recalls WHERE organization_id=$1 AND ($2::uuid IS NULL OR recall_id>$2::uuid) ORDER BY recall_id LIMIT 101',[org,after])).rows;
   const page=rows.slice(0,100);
   return {records:page.map(r=>r.result),next_cursor:rows.length>100?page.at(-1).recall_id:null,mode:'synthetic_test',clinical_use_enabled:false};
  });
 }
 async function affected(actor,recallId,after=null){
  if(!uuid(recallId)||after!==null&&!uuid(after))invalid();
  return run(async({query:q})=>{
   await authorize(q,actor);
   const h=(await q('SELECT item_id,lot,result FROM oa_private.medication_lot_recalls WHERE organization_id=$1 AND recall_id=$2',[org,recallId])).rows[0];
   if(!h)fail('NOT_FOUND','Lot recall unavailable');
   const rows=(await q("SELECT v.vial_id,v.receipt_id,v.catalog_revision,v.lot,v.serial,v.unit,v.quantity_units,s.revision,s.state,s.remaining_units,s.used_units,s.wasted_units,s.hold_at FROM oa_private.medication_received_containers v JOIN oa_private.medication_container_status s ON s.organization_id=v.organization_id AND s.vial_id=v.vial_id WHERE v.organization_id=$1 AND v.item_id=$2 AND v.lot=$3 AND ($4::uuid IS NULL OR v.vial_id>$4::uuid) ORDER BY v.vial_id LIMIT 101",[org,h.item_id,h.lot,after])).rows;
   const page=rows.slice(0,100);
   return {recall:h.result,records:page.map(v=>({...v,qr:'oam1_'+v.vial_id,lot_recalled:true,clinical_use_enabled:false})),next_cursor:rows.length>100?page.at(-1).vial_id:null,mode:'synthetic_test',clinical_use_enabled:false};
  });
 }
 return Object.freeze({record,list,affected});
}
