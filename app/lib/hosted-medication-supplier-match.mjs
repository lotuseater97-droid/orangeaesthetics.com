// Disposable-only review of existing receipt and expense evidence.
import {isDisposableMedicationCatalogPostgres} from '../db/local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from './postgres-transaction-runner.mjs';
import {BusinessError} from './business-api.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const fail=(code,message)=>{throw new BusinessError(code,message);};
const fields=['expense_id','request_id','expected_revision','action','receipt_ids','reason_ref','reviewed'];
export function createHostedMedicationSupplierMatch({db,organizationId,allowSyntheticMedicationSupplierMatch=false,now=Date.now}={}){
 if(!isDisposableMedicationCatalogPostgres(db)||allowSyntheticMedicationSupplierMatch!==true||!uuid(organizationId)||typeof now!=='function'||!db.medicationCatalogPool||!/^oa_fixture_medcatalog_[a-f0-9]{24}$/.test(db.medicationCatalogRole)||db.medicationCatalogRole.slice(-24)!==db.database.slice(-24))throw TypeError('Explicit restricted disposable supplier matching required');
 const org=organizationId,run=createPostgresTransactionRunner({pool:db.medicationCatalogPool});
 function guard(actor){if(actor?.organization_id!==org||actor.active!==true||actor.mfaVerified!==true||!uuid(actor.user_id)||!['owner','manager'].includes(actor.role))fail('FORBIDDEN','Current verified administrative workforce access required');}
 async function authorize(q,actor){
  guard(actor);
  const proof=(await q("SELECT current_database() AS db,current_user AS usr,session_user AS login,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolreplication,rolinherit,EXISTS(SELECT 1 FROM pg_auth_members a WHERE a.member=r.oid) AS member_of FROM pg_roles r WHERE rolname=current_user")).rows[0];
  if(!proof||proof.db!==db.database||proof.usr!==db.medicationCatalogRole||proof.login!==proof.usr||['rolsuper','rolbypassrls','rolcreatedb','rolcreaterole','rolreplication','rolinherit','member_of'].some(k=>proof[k]!==false))fail('FORBIDDEN','Restricted medication database required');
  await q('SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))',['oa-medication-catalog:'+org]);
  const current=(await q('SELECT role,active FROM oa_private.medication_catalog_staff WHERE organization_id=$1 AND staff_id=$2',[org,actor.user_id])).rows[0];
  if(current?.role!==actor.role||current.active!==true)fail('FORBIDDEN','Current workforce access changed');
 }
 function checked(result){
  if(!result||typeof result!=='object')fail('INTERNAL','Medication supplier evidence unavailable');
  if(result.error)fail(['VALIDATION','CONFLICT','FORBIDDEN','NOT_FOUND'].includes(result.error)?result.error:'INTERNAL','Medication supplier evidence held');
  return result;
 }
 async function change(actor,p){
  guard(actor);
  if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).length!==fields.length||!fields.every(k=>Object.hasOwn(p,k))||!uuid(p.expense_id)||!uuid(p.request_id)||!Number.isSafeInteger(p.expected_revision)||p.expected_revision<0||p.expected_revision>=2147483647||!['propose','approve','reject','propose_release','approve_release','reject_release'].includes(p.action)||!Array.isArray(p.receipt_ids)||p.receipt_ids.length<1||p.receipt_ids.length>100||Array.from(p.receipt_ids).some(id=>!uuid(id))||new Set(p.receipt_ids.map(id=>id.toLowerCase())).size!==p.receipt_ids.length||typeof p.reason_ref!=='string'||!/^fixture-supplier-match-[a-z0-9_-]{1,60}$/.test(p.reason_ref)||p.reviewed!==true)fail('VALIDATION','Exact reviewed synthetic supplier match required');
  return run(async({query:q})=>{
   await authorize(q,actor);const at=new Date(now());if(!Number.isFinite(+at))fail('VALIDATION','Valid review time required');
   return checked((await q('SELECT oa_private.review_medication_supplier_match($1,$2,$3,$4,$5,$6::jsonb,$7,$8) AS result',[actor.user_id,p.expense_id,p.request_id,p.expected_revision,p.action,JSON.stringify(p.receipt_ids),p.reason_ref,at])).rows[0]?.result);
  });
 }
 async function coverage(actor){return run(async({query:q})=>{await authorize(q,actor);return checked((await q('SELECT oa_private.read_medication_supplier_coverage($1) AS result',[actor.user_id])).rows[0]?.result);});}
 async function history(actor,expense){
  guard(actor);if(!uuid(expense))fail('VALIDATION','Exact expense identity required');
  return run(async({query:q})=>{await authorize(q,actor);const rows=(await q('SELECT result FROM oa_private.medication_supplier_match_revisions WHERE organization_id=$1 AND expense_id=$2 ORDER BY revision LIMIT 501',[org,expense])).rows;if(rows.length>500)fail('CONFLICT','Supplier match history requires bounded review');return {records:rows.map(r=>r.result),mode:'synthetic_test'};});
 }
 async function directory(actor,p){
  guard(actor);
  if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).length!==3||!['kind','after','search'].every(k=>Object.hasOwn(p,k))||!['products','suppliers','expenses','receipts'].includes(p.kind)||!(p.after===null||uuid(p.after))||typeof p.search!=='string'||p.search.length>80||/[\u0000-\u001f\u007f-\u009f]/.test(p.search))fail('VALIDATION','Bounded exact directory request required');
  return run(async({query:q})=>{await authorize(q,actor);return checked((await q('SELECT oa_private.read_medication_record_directory($1,$2,$3,$4) AS result',[actor.user_id,p.kind,p.after,p.search])).rows[0]?.result);});
 }
 return Object.freeze({change,coverage,history,directory});
}
