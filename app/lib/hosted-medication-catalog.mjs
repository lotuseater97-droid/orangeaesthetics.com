// Restricted internal disposable catalog service. No HTTP/UI, receipt or clinical activation.
import {isDisposableMedicationCatalogPostgres} from '../db/local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from './postgres-transaction-runner.mjs';
import {parseMedicationCode,resolveMedicationCode} from './medication-code.mjs';
import {BusinessError} from './business-api.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const admin=['owner','manager'],roles=[...admin,'clinician','ma'];
const denied=()=>{throw new BusinessError('FORBIDDEN','Current verified workforce access required');};
const invalid=()=>{throw new BusinessError('VALIDATION','Exact reviewed synthetic medication evidence required');};
const fields=['item_id','request_id','expected_revision','action','evidence','reviewed'];
const evidenceFields=['vendor_id','label_ref','supplier_code','gtin','container_type','unit','quantity_units'];
export function createHostedMedicationCatalog({db,organizationId,allowSyntheticMedicationCatalog=false,now=Date.now}={}){
 if(!isDisposableMedicationCatalogPostgres(db)||allowSyntheticMedicationCatalog!==true||!uuid(organizationId)||typeof now!=='function'||!db.medicationCatalogPool||!/^oa_fixture_medcatalog_[a-f0-9]{24}$/.test(db.medicationCatalogRole)||db.medicationCatalogRole.slice(-24)!==db.database.slice(-24))throw TypeError('Explicit restricted disposable medication catalog required');
 const org=organizationId,run=createPostgresTransactionRunner({pool:db.medicationCatalogPool});
 function guard(actor,administrative=false){
  if(actor?.organization_id!==org||actor.active!==true||actor.mfaVerified!==true||!uuid(actor.user_id)||!(administrative?admin:roles).includes(actor.role))denied();
 }
 async function authorize(q,actor,administrative=false){
  guard(actor,administrative);
  const proof=(await q("SELECT current_database() AS db,current_user AS usr,session_user AS login,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolreplication,rolinherit,EXISTS(SELECT 1 FROM pg_auth_members a WHERE a.member=r.oid) AS member_of FROM pg_roles r WHERE rolname=current_user")).rows[0];
  if(!proof||proof.db!==db.database||proof.usr!==db.medicationCatalogRole||proof.login!==proof.usr||['rolsuper','rolbypassrls','rolcreatedb','rolcreaterole','rolreplication','rolinherit','member_of'].some(k=>proof[k]!==false))denied();
  await q('SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))',['oa-medication-catalog:'+org]);
  const current=(await q('SELECT role,active FROM oa_private.medication_catalog_staff WHERE organization_id=$1 AND staff_id=$2',[org,actor.user_id])).rows[0];
  if(current?.role!==actor.role||current.active!==true)denied();
 }
 async function change(actor,p){
  guard(actor,true);
  if(!exact(p,fields)||!uuid(p.item_id)||!uuid(p.request_id)||!Number.isSafeInteger(p.expected_revision)||p.expected_revision<0||p.expected_revision>=2147483647||!['propose','approve','reject','retire'].includes(p.action)||p.reviewed!==true)invalid();
  if(!exact(p.evidence,p.action==='propose'?evidenceFields:[]))invalid();
  if(p.action==='propose'){
   const e=p.evidence;
   if(!uuid(e.vendor_id)||typeof e.label_ref!=='string'||!/^fixture-label-[a-z0-9_-]{1,60}$/.test(e.label_ref)||typeof e.supplier_code!=='string'||!/^FIXTURE-MED-[A-Z0-9_-]{1,60}$/.test(e.supplier_code)||!(e.gtin===null||typeof e.gtin==='string'&&/^\d{14}$/.test(e.gtin)&&parseMedicationCode(e.gtin).kind==='gtin')||!['sdv','mdv'].includes(e.container_type)||!['microliter','each'].includes(e.unit)||!Number.isSafeInteger(e.quantity_units)||e.quantity_units<1||e.quantity_units>999999999)invalid();
  }
  return run(async({query:q})=>{
   await authorize(q,actor,true);
   const result=(await q('SELECT oa_private.apply_medication_catalog_review($1,$2,$3,$4,$5,$6::jsonb,$7) AS result',[actor.user_id,p.item_id,p.request_id,p.expected_revision,p.action,JSON.stringify(p.evidence),new Date(now())])).rows[0]?.result;
   if(!result||typeof result!=='object')throw new BusinessError('INTERNAL','Medication evidence unavailable');
   if(result.error)throw new BusinessError(['VALIDATION','CONFLICT','FORBIDDEN','NOT_FOUND'].includes(result.error)?result.error:'INTERNAL','Medication evidence review held');
   return result;
  });
 }
 async function list(actor){
  return run(async({query:q})=>{
   await authorize(q,actor);
   const rows=(await q("SELECT item_id,revision,status,sku,evidence FROM oa_private.medication_catalog_current WHERE organization_id=$1 AND ($2::boolean OR status='approved') ORDER BY sku LIMIT 501",[org,admin.includes(actor.role)])).rows;
   if(rows.length>500)throw new BusinessError('CONFLICT','Medication catalog requires bounded review');
   return {records:rows,mode:'synthetic_test',stock_enabled:false,clinical_use_enabled:false};
  });
 }
 async function history(actor,itemId){
  if(!uuid(itemId))invalid();
  return run(async({query:q})=>{
   await authorize(q,actor,true);
   const rows=(await q('SELECT revision,request_id,actor_id,proposer_id,action,status,sku,evidence,occurred_at FROM oa_private.medication_catalog_revisions WHERE organization_id=$1 AND item_id=$2 ORDER BY revision LIMIT 501',[org,itemId])).rows;
   if(!rows.length)throw new BusinessError('NOT_FOUND','Medication evidence unavailable');
   if(rows.length>500)throw new BusinessError('CONFLICT','Medication history requires bounded review');
   return {records:rows,mode:'synthetic_test'};
  });
 }
 async function lookup(actor,raw){
  const parsed=parseMedicationCode(raw);
  return run(async({query:q})=>{
   await authorize(q,actor);
   const key=['gtin','gs1'].includes(parsed.kind)?'gtin':parsed.kind==='supplier_code'?'supplier_code':null;
   if(!key)return {status:'unresolved'};
   const value=key==='gtin'?parsed.gtin:parsed.code;
   const rows=(await q("SELECT item_id,revision,sku,evidence FROM oa_private.medication_catalog_current WHERE organization_id=$1 AND status='approved' AND evidence->>$2=$3 LIMIT 2",[org,key,value])).rows;
   const maps=rows.map(r=>({sku:r.sku,verified:true,gtin:r.evidence.gtin,supplierCode:r.evidence.supplier_code}));
   const match=resolveMedicationCode(parsed,maps);
   if(match.status!=='mapped_for_review'||rows.length!==1)return {status:'unresolved'};
   return {...match,item_id:rows[0].item_id,revision:rows[0].revision,mode:'synthetic_test',stock_enabled:false,clinical_use_enabled:false};
  });
 }
 return Object.freeze({change,list,history,lookup});
}
