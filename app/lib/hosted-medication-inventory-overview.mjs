// Explicit disposable-only consolidated report and reviewed threshold changes.
import {isDisposableMedicationCatalogPostgres} from '../db/local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from './postgres-transaction-runner.mjs';
import {BusinessError} from './business-api.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const admins=['owner','manager'],roles=[...admins,'clinician','ma'];
const fail=(code,message)=>{throw new BusinessError(code,message);};
const fields=['item_id','request_id','expected_revision','action','old_threshold','new_threshold','reason_ref','reviewed'];
const brand=new WeakMap();
export const isDisposableMedicationInventoryOverview=(service,org)=>!!service&&brand.get(service)===org;
export function createHostedMedicationInventoryOverview({db,organizationId,allowSyntheticMedicationInventoryOverview=false,now=Date.now}={}){
 if(!isDisposableMedicationCatalogPostgres(db)||allowSyntheticMedicationInventoryOverview!==true||!uuid(organizationId)||typeof now!=='function'||!db.medicationCatalogPool||!/^oa_fixture_medcatalog_[a-f0-9]{24}$/.test(db.medicationCatalogRole)||db.medicationCatalogRole.slice(-24)!==db.database.slice(-24))throw TypeError('Explicit restricted disposable medication inventory overview required');
 const org=organizationId,run=createPostgresTransactionRunner({pool:db.medicationCatalogPool});
 function guard(actor,admin=false){if(actor?.organization_id!==org||actor.active!==true||actor.mfaVerified!==true||!uuid(actor.user_id)||!(admin?admins:roles).includes(actor.role))fail('FORBIDDEN','Current verified workforce access required');}
 async function authorize(q,actor,admin=false){
  guard(actor,admin);
  const proof=(await q("SELECT current_database() AS db,current_user AS usr,session_user AS login,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolreplication,rolinherit,EXISTS(SELECT 1 FROM pg_auth_members a WHERE a.member=r.oid) AS member_of FROM pg_roles r WHERE rolname=current_user")).rows[0];
  if(!proof||proof.db!==db.database||proof.usr!==db.medicationCatalogRole||proof.login!==proof.usr||['rolsuper','rolbypassrls','rolcreatedb','rolcreaterole','rolreplication','rolinherit','member_of'].some(k=>proof[k]!==false))fail('FORBIDDEN','Restricted medication database required');
  await q('SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))',['oa-medication-catalog:'+org]);
  const current=(await q('SELECT role,active FROM oa_private.medication_catalog_staff WHERE organization_id=$1 AND staff_id=$2',[org,actor.user_id])).rows[0];
  if(current?.role!==actor.role||current.active!==true)fail('FORBIDDEN','Current workforce access changed');
 }
 function checked(result){if(!result||typeof result!=='object')fail('INTERNAL','Medication overview unavailable');if(result.error)fail(['VALIDATION','CONFLICT','FORBIDDEN','NOT_FOUND'].includes(result.error)?result.error:'INTERNAL','Medication overview held for review');return result;}
 function time(){const at=new Date(now());if(!Number.isFinite(+at))fail('VALIDATION','Valid review time required');return at;}
 async function read(actor){return run(async({query:q})=>{await authorize(q,actor);const result=checked((await q('SELECT oa_private.read_medication_inventory_overview($1,$2) AS result',[actor.user_id,time()])).rows[0]?.result);if(!admins.includes(actor.role)){const {valuation,supplier_coverage,...safe}=result;return safe;}return result;});}
 async function changeThreshold(actor,p){
  guard(actor,true);
  if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).length!==fields.length||!fields.every(k=>Object.hasOwn(p,k))||!uuid(p.item_id)||!uuid(p.request_id)||!Number.isSafeInteger(p.expected_revision)||p.expected_revision<0||p.expected_revision>=2147483647||!['propose','approve','reject'].includes(p.action)||!Number.isInteger(p.old_threshold)||p.old_threshold<0||p.old_threshold>2147483647||!Number.isInteger(p.new_threshold)||p.new_threshold<0||p.new_threshold>100000||p.old_threshold===p.new_threshold||typeof p.reason_ref!=='string'||!/^fixture-threshold-[a-z0-9_-]{1,60}$/.test(p.reason_ref)||p.reviewed!==true)fail('VALIDATION','Exact reviewed synthetic threshold required');
  return run(async({query:q})=>{await authorize(q,actor,true);return checked((await q('SELECT oa_private.review_medication_threshold($1,$2,$3,$4,$5,$6,$7,$8,$9) AS result',[actor.user_id,p.item_id,p.request_id,p.expected_revision,p.action,p.old_threshold,p.new_threshold,p.reason_ref,time()])).rows[0]?.result);});
 }
 async function thresholdHistory(actor,item){guard(actor,true);if(!uuid(item))fail('VALIDATION','Exact product identity required');return run(async({query:q})=>{await authorize(q,actor,true);const rows=(await q('SELECT result FROM oa_private.medication_threshold_revisions WHERE organization_id=$1 AND item_id=$2 ORDER BY revision LIMIT 501',[org,item])).rows;if(rows.length>500)fail('CONFLICT','Threshold history requires bounded review');return {records:rows.map(r=>r.result),mode:'synthetic_test'};});}
 const service=Object.freeze({read,changeThreshold,thresholdHistory});brand.set(service,org);return service;
}
