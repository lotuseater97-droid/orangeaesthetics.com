// Internal disposable receiving and read-only lookup; no HTTP/UI or clinical authorization.
import {isDisposableMedicationCatalogPostgres} from '../db/local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from './postgres-transaction-runner.mjs';
import {parseMedicationCode} from './medication-code.mjs';
import {encodeMedicationVialQr} from './local-checkin-qr.mjs';
import {BusinessError} from './business-api.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const admin=['owner','manager'],roles=[...admin,'clinician','ma'];
const denied=()=>{throw new BusinessError('FORBIDDEN','Current verified workforce access required');};
const invalid=()=>{throw new BusinessError('VALIDATION','Exact reviewed synthetic receipt required');};
const fields=['item_id','request_id','catalog_revision','receipt_ref','lot','expires_on','bud_at','storage_ref','serials','total_cost_cents','expense_id','reviewed'];
export function createHostedMedicationReceiving({db,organizationId,allowSyntheticMedicationReceiving=false,now=Date.now}={}){
 if(!isDisposableMedicationCatalogPostgres(db)||allowSyntheticMedicationReceiving!==true||!uuid(organizationId)||typeof now!=='function'||!db.medicationCatalogPool||!/^oa_fixture_medcatalog_[a-f0-9]{24}$/.test(db.medicationCatalogRole)||db.medicationCatalogRole.slice(-24)!==db.database.slice(-24))throw TypeError('Explicit restricted disposable medication receiving required');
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
 async function receive(actor,p){
  guard(actor,true);
  if(!exact(p,fields)||!uuid(p.item_id)||!uuid(p.request_id)||!Number.isSafeInteger(p.catalog_revision)||p.catalog_revision<1||p.catalog_revision>=2147483647||p.reviewed!==true||typeof p.receipt_ref!=='string'||!/^fixture-receipt-[a-z0-9_-]{1,70}$/.test(p.receipt_ref)||typeof p.lot!=='string'||!/^FIXTURE-LOT-[A-Z0-9_-]{1,8}$/.test(p.lot)||!date(p.expires_on)||!stamp(p.bud_at)||typeof p.storage_ref!=='string'||!/^fixture-storage-[a-z0-9_-]{1,60}$/.test(p.storage_ref)||!Array.isArray(p.serials)||p.serials.length<1||p.serials.length>100||Array.from(p.serials).some(v=>v!==null&&(typeof v!=='string'||!/^FIXTURE-SERIAL-[A-Z0-9_-]{1,5}$/.test(v)))||new Set(p.serials.filter(v=>v!==null)).size!==p.serials.filter(v=>v!==null).length||!(p.total_cost_cents===null||Number.isSafeInteger(p.total_cost_cents)&&p.total_cost_cents>=0&&p.total_cost_cents<=1000000000)||!(p.expense_id===null||uuid(p.expense_id)&&p.total_cost_cents!==null))invalid();
  return run(async({query:q})=>{
   await authorize(q,actor,true);
   const at=new Date(now());if(!Number.isFinite(+at))invalid();
   const result=(await q('SELECT oa_private.receive_medication_containers($1,$2,$3,$4,$5,$6,$7::date,$8::timestamptz,$9,$10::jsonb,$11,$12,$13) AS result',[actor.user_id,p.item_id,p.request_id,p.catalog_revision,p.receipt_ref,p.lot,p.expires_on,p.bud_at,p.storage_ref,JSON.stringify(p.serials),p.total_cost_cents,p.expense_id,at])).rows[0]?.result;
   if(!result||typeof result!=='object')throw new BusinessError('INTERNAL','Medication receipt unavailable');
   if(result.error)throw new BusinessError(['VALIDATION','CONFLICT','FORBIDDEN','NOT_FOUND'].includes(result.error)?result.error:'INTERNAL','Medication receipt held for review');
   // Presentation evidence only, derived deterministically from each retained identity.
   return {...result,containers:result.containers.map(v=>({...v,qr_matrix:encodeMedicationVialQr(v.qr)}))};
  });
 }
 async function lookupContainer(actor,raw){
  const parsed=parseMedicationCode(raw);
  return run(async({query:q})=>{
   await authorize(q,actor);
   if(parsed.kind!=='clinic_vial')return {status:'unresolved'};
   const rows=(await q("SELECT v.vial_id,v.receipt_id,v.item_id,v.catalog_revision,v.sku,v.label_ref,v.lot,v.serial,v.expires_on::text AS expires_on,v.bud_at,v.received_at,v.storage_ref,v.unit,v.quantity_units,v.container_type,v.acquisition_cost_cents,s.revision,s.state,s.remaining_units,s.used_units,s.wasted_units,s.opened_at,s.discard_at,s.policy_ref,s.used_cost_cents,s.wasted_cost_cents,s.hold_at,h.recall_id AS lot_recall_id,h.recorded_at AS lot_recalled_at,(h.recall_id IS NOT NULL) AS lot_recalled,(c.status='approved' AND c.revision=v.catalog_revision) AS catalog_current FROM oa_private.medication_received_containers v JOIN oa_private.medication_container_status s ON s.organization_id=v.organization_id AND s.vial_id=v.vial_id LEFT JOIN oa_private.medication_catalog_current c ON c.organization_id=v.organization_id AND c.item_id=v.item_id LEFT JOIN oa_private.medication_lot_recalls h ON h.organization_id=v.organization_id AND h.item_id=v.item_id AND h.lot=v.lot WHERE v.organization_id=$1 AND v.vial_id=$2",[org,parsed.vialId])).rows;
   if(rows.length!==1)return {status:'unresolved'};
   const {acquisition_cost_cents,used_cost_cents,wasted_cost_cents,...v}=rows[0],at=new Date(now());if(!Number.isFinite(+at))invalid();
   const expired=Date.parse(v.hold_at)<=+at;
   return {status:'container_found',container:{...v,...(admin.includes(actor.role)?{acquisition_cost_cents,used_cost_cents,wasted_cost_cents,qr_matrix:encodeMedicationVialQr('oam1_'+v.vial_id)}:{}),hold_reason:['depleted','discarded','missing'].includes(v.state)?v.state:v.lot_recalled?'lot_recalled':['expired','quarantined','recalled'].includes(v.state)?v.state:expired?(v.opened_at?'expiry_bud_or_in_use':'expiry_or_bud'):v.catalog_current!==true?'catalog_changed':'clinical_use_disabled'},mode:'synthetic_test',clinical_use_enabled:false};
  });
 }
 return Object.freeze({receive,lookupContainer});
}
