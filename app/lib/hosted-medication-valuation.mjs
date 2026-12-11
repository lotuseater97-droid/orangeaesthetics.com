// Disposable-only read model; alerts are review evidence, not clinical authorization.
import {isDisposableMedicationCatalogPostgres} from '../db/local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from './postgres-transaction-runner.mjs';
import {BusinessError} from './business-api.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const fail=(code,message)=>{throw new BusinessError(code,message);};
export function createHostedMedicationValuation({db,organizationId,allowSyntheticMedicationValuation=false,now=Date.now}={}){
 if(!isDisposableMedicationCatalogPostgres(db)||allowSyntheticMedicationValuation!==true||!uuid(organizationId)||typeof now!=='function'||!db.medicationCatalogPool||!/^oa_fixture_medcatalog_[a-f0-9]{24}$/.test(db.medicationCatalogRole)||db.medicationCatalogRole.slice(-24)!==db.database.slice(-24))throw TypeError('Explicit restricted disposable medication valuation required');
 const org=organizationId,run=createPostgresTransactionRunner({pool:db.medicationCatalogPool});
 async function read(actor,item){
  if(actor?.organization_id!==org||actor.active!==true||actor.mfaVerified!==true||!uuid(actor.user_id)||!['owner','manager','clinician','ma'].includes(actor.role))fail('FORBIDDEN','Current verified workforce access required');
  if(!uuid(item))fail('VALIDATION','Exact medication item required');
  return run(async({query:q})=>{
   const proof=(await q("SELECT current_database() AS db,current_user AS usr,session_user AS login,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolreplication,rolinherit,EXISTS(SELECT 1 FROM pg_auth_members a WHERE a.member=r.oid) AS member_of FROM pg_roles r WHERE rolname=current_user")).rows[0];
   if(!proof||proof.db!==db.database||proof.usr!==db.medicationCatalogRole||proof.login!==proof.usr||['rolsuper','rolbypassrls','rolcreatedb','rolcreaterole','rolreplication','rolinherit','member_of'].some(k=>proof[k]!==false))fail('FORBIDDEN','Restricted medication database required');
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))',['oa-medication-catalog:'+org]);
   const current=(await q('SELECT role,active FROM oa_private.medication_catalog_staff WHERE organization_id=$1 AND staff_id=$2',[org,actor.user_id])).rows[0];
   if(current?.role!==actor.role||current.active!==true)fail('FORBIDDEN','Current workforce access changed');
   const at=new Date(now());if(!Number.isFinite(+at))fail('VALIDATION','Valid review time required');
   const result=(await q('SELECT oa_private.read_medication_valuation($1,$2,$3) AS result',[actor.user_id,item,at])).rows[0]?.result;
   if(!result||typeof result!=='object')fail('INTERNAL','Medication valuation unavailable');
   if(result.error)fail(['VALIDATION','CONFLICT','FORBIDDEN','NOT_FOUND'].includes(result.error)?result.error:'INTERNAL','Medication valuation held for review');
   if(!['owner','manager'].includes(actor.role)){const {valuation,...safe}=result;return safe;}
   return result;
  });
 }
 return Object.freeze({read});
}
