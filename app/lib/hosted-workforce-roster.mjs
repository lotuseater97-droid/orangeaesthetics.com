// Internal restricted disposable workforce roster adapter. No route, IdP or payroll activation.
import {isDisposableWorkforceRosterPostgres} from '../db/local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from './postgres-transaction-runner.mjs';
import {BusinessError} from './business-api.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const roles=['manager','clinician','ma','receptionist'],fields=['staff_id','request_id','expected_role','expected_active','expected_revision','to_role','to_active','review_note','reviewed'];
const fail=(code,message)=>{throw new BusinessError(code,message);};
const denied=()=>fail('FORBIDDEN','Verified current authorized workforce role required');
const messages={VALIDATION:'Explicit reviewed workforce transition required',CONFLICT:'Roster evidence changed or request already used',NOT_FOUND:'Workforce record unavailable',FORBIDDEN:'Verified current owner required',OPEN_CLOCK:'Resolve the open clock session before offboarding',SHIFT_HOLD:'Resolve current or future planned shifts before offboarding',LEAVE_HOLD:'Resolve current or future pending leave before offboarding',SCHEDULE_HOLD:'Resolve current or future assigned appointments before changing provider access'};
export function createHostedWorkforceRoster({db,organizationId,allowSyntheticWorkforceRoster=false,now=Date.now}={}){
 if(!isDisposableWorkforceRosterPostgres(db)||allowSyntheticWorkforceRoster!==true||!uuid(organizationId)||typeof now!=='function'||!db.rosterPool||!/^oa_fixture_roster_[a-f0-9]{24}$/.test(db.rosterRole)||db.rosterRole.slice(-24)!==db.database.slice(-24))throw TypeError('Explicit restricted disposable workforce roster required');
 const org=organizationId,run=createPostgresTransactionRunner({pool:db.rosterPool});
 function guard(actor,owner=false){
  if(actor?.organization_id!==org||actor.active!==true||actor.mfaVerified!==true||!uuid(actor.user_id)||!(owner?['owner']:['owner','manager']).includes(actor.role))denied();
 }
 async function identity(q){
  const row=(await q("SELECT current_database() AS db,current_user AS usr,session_user AS login,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolreplication,rolinherit FROM pg_roles WHERE rolname=current_user")).rows[0];
  if(!row||row.db!==db.database||row.usr!==db.rosterRole||row.login!==row.usr||['rolsuper','rolbypassrls','rolcreatedb','rolcreaterole','rolreplication','rolinherit'].some(k=>row[k]!==false))denied();
 }
 async function list(actor){
  guard(actor);
  return run(async({query:q})=>{
   await identity(q);
   const own=(await q('SELECT role,access_active FROM oa_private.workforce_roster_directory WHERE organization_id=$1 AND staff_id=$2',[org,actor.user_id])).rows[0];
   if(own?.role!==actor.role||own.access_active!==true)denied();
   const rows=(await q('SELECT staff_id,role,roster_active,mapping_active,access_active,workweek_policy,revision FROM oa_private.workforce_roster_directory WHERE organization_id=$1 ORDER BY staff_id LIMIT 501',[org])).rows;
   const history=actor.role==='owner'?(await q('SELECT staff_id,request_id,revision,payload,result,occurred_at FROM oa_private.workforce_roster_actions WHERE organization_id=$1 ORDER BY occurred_at DESC,request_id LIMIT 101',[org])).rows:[];
   return {records:rows.slice(0,500),complete:rows.length<=500,history:history.slice(0,100),history_complete:history.length<=100,mode:'synthetic_test',payroll_execution:'disabled',identity_provisioning:'disabled'};
  });
 }
 async function change(actor,payload){
  guard(actor,true);
  if(!payload||Array.isArray(payload)||Object.keys(payload).length!==fields.length||!fields.every(k=>Object.hasOwn(payload,k))||!uuid(payload.staff_id)||!uuid(payload.request_id)||!roles.includes(payload.expected_role)||!roles.includes(payload.to_role)||payload.expected_active!==true||typeof payload.to_active!=='boolean'||!Number.isSafeInteger(payload.expected_revision)||payload.expected_revision<0||payload.expected_revision>=2147483647||payload.reviewed!==true||typeof payload.review_note!=='string'||!payload.review_note.trim()||payload.review_note.length>240||/[\x00-\x1f\x7f]/.test(payload.review_note)||payload.to_active===(payload.expected_role===payload.to_role))fail('VALIDATION',messages.VALIDATION);
  const p=payload;
  return run(async({query:q})=>{
   await identity(q);
   const result=(await q('SELECT oa_private.apply_workforce_roster_action($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS result',[actor.user_id,p.staff_id,p.request_id,p.expected_role,p.expected_active,p.expected_revision,p.to_role,p.to_active,p.review_note,new Date(now())])).rows[0]?.result;
   if(!result||typeof result!=='object')fail('INTERNAL','Roster transition unavailable');
   if(result.error)fail(['OPEN_CLOCK','SHIFT_HOLD','LEAVE_HOLD','SCHEDULE_HOLD'].includes(result.error)?'CONFLICT':Object.hasOwn(messages,result.error)?result.error:'INTERNAL',messages[result.error]??'Roster transition unavailable');
   return result;
  });
 }
 return Object.freeze({list,change});
}
