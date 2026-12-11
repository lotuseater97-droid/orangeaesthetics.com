// Internal disposable correction service. No HTTP/UI, actual administration or stock restoration.
import {isDisposableMedicationCatalogPostgres} from '../db/local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from './postgres-transaction-runner.mjs';
import {parseMedicationCode} from './medication-code.mjs';
import {BusinessError} from './business-api.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const fields=['qr','correction_id','request_id','target_revision','expected_container_revision','action','corrected_used','corrected_wasted','unit','reason_ref','reviewed'];
const invalid=()=>{throw new BusinessError('VALIDATION','Exact reviewed synthetic quantity correction required');};
const denied=()=>{throw new BusinessError('FORBIDDEN','Current verified administrative workforce access required');};
const bounded=v=>Number.isSafeInteger(v)&&v>=0&&v<=999999999;
export function createHostedMedicationCorrection({db,organizationId,allowSyntheticMedicationCorrection=false,now=Date.now}={}){
 if(!isDisposableMedicationCatalogPostgres(db)||allowSyntheticMedicationCorrection!==true||!uuid(organizationId)||typeof now!=='function'||!db.medicationCatalogPool||!/^oa_fixture_medcatalog_[a-f0-9]{24}$/.test(db.medicationCatalogRole)||db.medicationCatalogRole.slice(-24)!==db.database.slice(-24))throw TypeError('Explicit restricted disposable medication correction required');
 const org=organizationId,run=createPostgresTransactionRunner({pool:db.medicationCatalogPool});
 function guard(actor){
  if(actor?.organization_id!==org||actor.active!==true||actor.mfaVerified!==true||!uuid(actor.user_id)||!['owner','manager'].includes(actor.role))denied();
 }
 async function authorize(q,actor){
  guard(actor);
  const proof=(await q("SELECT current_database() AS db,current_user AS usr,session_user AS login,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolreplication,rolinherit,EXISTS(SELECT 1 FROM pg_auth_members a WHERE a.member=r.oid) AS member_of FROM pg_roles r WHERE rolname=current_user")).rows[0];
  if(!proof||proof.db!==db.database||proof.usr!==db.medicationCatalogRole||proof.login!==proof.usr||['rolsuper','rolbypassrls','rolcreatedb','rolcreaterole','rolreplication','rolinherit','member_of'].some(k=>proof[k]!==false))denied();
  await q('SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))',['oa-medication-catalog:'+org]);
  const current=(await q('SELECT role,active FROM oa_private.medication_catalog_staff WHERE organization_id=$1 AND staff_id=$2',[org,actor.user_id])).rows[0];
  if(current?.role!==actor.role||current.active!==true)denied();
 }
 async function change(actor,p){
  guard(actor);
  if(!exact(p,fields)||p.reviewed!==true||!uuid(p.correction_id)||!uuid(p.request_id)||!Number.isSafeInteger(p.target_revision)||p.target_revision<1||!Number.isSafeInteger(p.expected_container_revision)||p.expected_container_revision<p.target_revision||p.expected_container_revision>=2147483647||!['propose','approve','reject'].includes(p.action)||!bounded(p.corrected_used)||!bounded(p.corrected_wasted)||p.corrected_used+p.corrected_wasted>999999999||!['microliter','each'].includes(p.unit)||typeof p.reason_ref!=='string'||!/^fixture-correction-[a-z0-9_-]{1,70}$/.test(p.reason_ref))invalid();
  const parsed=parseMedicationCode(p.qr);if(parsed.kind!=='clinic_vial')invalid();
  return run(async({query:q})=>{
   await authorize(q,actor);
   const at=new Date(now());if(!Number.isFinite(+at))invalid();
   const result=(await q('SELECT oa_private.review_medication_quantity_correction($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) AS result',[actor.user_id,p.request_id,p.correction_id,parsed.vialId,p.target_revision,p.expected_container_revision,p.action,p.corrected_used,p.corrected_wasted,p.unit,p.reason_ref,at])).rows[0]?.result;
   if(!result||typeof result!=='object')throw new BusinessError('INTERNAL','Correction evidence unavailable');
   if(result.error)throw new BusinessError(['VALIDATION','CONFLICT','FORBIDDEN','NOT_FOUND'].includes(result.error)?result.error:'INTERNAL','Quantity correction held for review');
   return result;
  });
 }
 async function history(actor,qr){
  guard(actor);
  const parsed=parseMedicationCode(qr);if(parsed.kind!=='clinic_vial')invalid();
  return run(async({query:q})=>{
   await authorize(q,actor);
   if(!(await q('SELECT 1 FROM oa_private.medication_received_containers WHERE organization_id=$1 AND vial_id=$2',[org,parsed.vialId])).rows.length)throw new BusinessError('NOT_FOUND','Container unavailable');
   const rows=(await q('SELECT result FROM oa_private.medication_quantity_corrections WHERE organization_id=$1 AND vial_id=$2 ORDER BY correction_id,revision LIMIT 501',[org,parsed.vialId])).rows;
   if(rows.length>500)throw new BusinessError('CONFLICT','Correction history requires bounded review');
   return {records:rows.map(r=>r.result),mode:'synthetic_test'};
  });
 }
 return Object.freeze({change,history});
}
