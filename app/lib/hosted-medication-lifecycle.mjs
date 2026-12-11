// Disposable-only container event adapter; synthetic use is not confirmed administration.
import {isDisposableMedicationCatalogPostgres} from '../db/local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from './postgres-transaction-runner.mjs';
import {BusinessError} from './business-api.mjs';
import {parseMedicationCode} from './medication-code.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const fields=['qr','request_id','expected_revision','action','quantity_units','unit','discard_at','policy_ref','session_ref','reason_ref','reviewed'];
const admins=['owner','manager'],roles=[...admins,'clinician','ma'],actions=['open','use','waste','discard','expire','quarantine','recall','addendum'];
const denied=()=>{throw new BusinessError('FORBIDDEN','Current verified authorized workforce role required');};
const invalid=()=>{throw new BusinessError('VALIDATION','Exact reviewed synthetic container event required');};
export function createHostedMedicationLifecycle({db,organizationId,allowSyntheticMedicationLifecycle=false,now=Date.now}={}){
 if(!isDisposableMedicationCatalogPostgres(db)||allowSyntheticMedicationLifecycle!==true||!uuid(organizationId)||typeof now!=='function'||!db.medicationCatalogPool||!/^oa_fixture_medcatalog_[a-f0-9]{24}$/.test(db.medicationCatalogRole)||db.medicationCatalogRole.slice(-24)!==db.database.slice(-24))throw TypeError('Explicit restricted disposable medication lifecycle required');
 const org=organizationId,run=createPostgresTransactionRunner({pool:db.medicationCatalogPool});
 function guard(actor,action=null){
  if(actor?.organization_id!==org||actor.active!==true||actor.mfaVerified!==true||!uuid(actor.user_id)||!roles.includes(actor.role))denied();
  if(action!==null&&(!actions.includes(action)||(action==='open'||action==='use')&&actor.role!=='clinician'||['recall','addendum'].includes(action)&&!admins.includes(actor.role)||['waste','discard','expire','quarantine'].includes(action)&&!['owner','manager','clinician'].includes(actor.role)))denied();
 }
 async function authorize(q,actor,action=null){
  guard(actor,action);
  const proof=(await q("SELECT current_database() AS db,current_user AS usr,session_user AS login,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolreplication,rolinherit,EXISTS(SELECT 1 FROM pg_auth_members a WHERE a.member=r.oid) AS member_of FROM pg_roles r WHERE rolname=current_user")).rows[0];
  if(!proof||proof.db!==db.database||proof.usr!==db.medicationCatalogRole||proof.login!==proof.usr||['rolsuper','rolbypassrls','rolcreatedb','rolcreaterole','rolreplication','rolinherit','member_of'].some(k=>proof[k]!==false))denied();
  await q('SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))',['oa-medication-catalog:'+org]);
  const current=(await q('SELECT role,active FROM oa_private.medication_catalog_staff WHERE organization_id=$1 AND staff_id=$2',[org,actor.user_id])).rows[0];
  if(current?.role!==actor.role||current.active!==true)denied();
 }
 async function change(actor,p){
  guard(actor);
  if(!exact(p,fields)||!actions.includes(p.action)||p.reviewed!==true||!uuid(p.request_id)||!Number.isSafeInteger(p.expected_revision)||p.expected_revision<0||p.expected_revision>=2147483647||typeof p.reason_ref!=='string'||!/^fixture-event-[a-z0-9_-]{1,70}$/.test(p.reason_ref))invalid();
  const parsed=parseMedicationCode(p.qr);if(parsed.kind!=='clinic_vial')invalid();
  guard(actor,p.action);
  const amount=['use','waste'].includes(p.action),open=p.action==='open',session=open||p.action==='use';
  if(amount?(!Number.isSafeInteger(p.quantity_units)||p.quantity_units<1||p.quantity_units>999999999||!['microliter','each'].includes(p.unit)):p.quantity_units!==null||p.unit!==null)invalid();
  if(open?(!stamp(p.discard_at)||typeof p.policy_ref!=='string'||!/^fixture-policy-[a-z0-9_-]{1,60}$/.test(p.policy_ref)):p.discard_at!==null||p.policy_ref!==null)invalid();
  if(session?(typeof p.session_ref!=='string'||!/^fixture-session-[a-z0-9_-]{1,60}$/.test(p.session_ref)):p.session_ref!==null)invalid();
  return run(async({query:q})=>{
   await authorize(q,actor,p.action);
   const at=new Date(now());if(!Number.isFinite(+at))invalid();
   const result=(await q('SELECT oa_private.apply_medication_container_event($1,$2,$3,$4,$5,$6,$7,$8::timestamptz,$9,$10,$11,$12) AS result',[actor.user_id,parsed.vialId,p.request_id,p.expected_revision,p.action,p.quantity_units,p.unit,p.discard_at,p.policy_ref,p.session_ref,p.reason_ref,at])).rows[0]?.result;
   if(!result||typeof result!=='object')throw new BusinessError('INTERNAL','Container event unavailable');
   if(result.error)throw new BusinessError(['VALIDATION','CONFLICT','FORBIDDEN','NOT_FOUND'].includes(result.error)?result.error:'INTERNAL','Medication container event held for review');
   return result;
  });
 }
 async function history(actor,qr){
  const parsed=parseMedicationCode(qr);if(parsed.kind!=='clinic_vial')invalid();
  return run(async({query:q})=>{
   await authorize(q,actor);
   if(!(await q('SELECT 1 FROM oa_private.medication_received_containers WHERE organization_id=$1 AND vial_id=$2',[org,parsed.vialId])).rows.length)throw new BusinessError('NOT_FOUND','Container unavailable');
   const rows=(await q('SELECT revision,request_id,actor_id,action,state,occurred_at,reason_ref,result,used_cost_cents,wasted_cost_cents FROM oa_private.medication_container_events WHERE organization_id=$1 AND vial_id=$2 ORDER BY revision LIMIT 501',[org,parsed.vialId])).rows;
   if(rows.length>500)throw new BusinessError('CONFLICT','Container history requires bounded review');
   // Preserve retained administrator evidence; staff must not receive nested financial costs.
   return {records:rows.map(({used_cost_cents,wasted_cost_cents,result,...r})=>{
    if(admins.includes(actor.role))return {...r,result,used_cost_cents,wasted_cost_cents};
    const {inventory_loss_cost_cents,...safeResult}=result;
    return {...r,result:safeResult};
   }),mode:'synthetic_test',clinical_use_enabled:false};
  });
 }
 return Object.freeze({change,history});
}
