// Startup-only verification of the existing disposable medication grant plans.
// No HTTP routes, new grants, patient data, or clinical authorization.
import {isDisposableMedicationCatalogPostgres} from '../db/local-postgres-fixture.mjs';

const tables=['medication_catalog_revisions','medication_lot_recalls','medication_receipts','medication_containers','medication_container_events','medication_quantity_corrections','medication_physical_count_reviews','medication_supplier_match_revisions','medication_threshold_revisions'];
const views=['medication_catalog_current','medication_catalog_staff','medication_received_containers','medication_container_status','medication_quantity_correction_current','medication_physical_count_current','medication_supplier_match_current','medication_threshold_current'];
const relations=[...tables,...views];
const routines={
 apply_medication_catalog_review:'uuid, uuid, uuid, integer, text, jsonb, timestamp with time zone',
 receive_medication_containers:'uuid, uuid, uuid, integer, text, text, date, timestamp with time zone, text, jsonb, integer, uuid, timestamp with time zone',
 apply_medication_container_event:'uuid, uuid, uuid, integer, text, integer, text, timestamp with time zone, text, text, text, timestamp with time zone',
 record_medication_lot_recall:'uuid, uuid, uuid, integer, text, text, timestamp with time zone',
 review_medication_quantity_correction:'uuid, uuid, uuid, uuid, integer, integer, text, integer, integer, text, text, timestamp with time zone',
 review_medication_physical_count:'uuid, uuid, uuid, uuid, integer, text, integer, text, text, timestamp with time zone',
 read_medication_valuation:'uuid, uuid, timestamp with time zone',
 review_medication_supplier_match:'uuid, uuid, uuid, integer, text, jsonb, text, timestamp with time zone',
 read_medication_supplier_coverage:'uuid',
 read_medication_record_directory:'uuid, text, uuid, text',
 review_medication_threshold:'uuid, uuid, uuid, integer, text, integer, integer, text, timestamp with time zone',
 read_medication_inventory_overview:'uuid, timestamp with time zone',
 medication_item_ledger_matches:'uuid, uuid',
 medication_expense_reserved:'uuid'
};
const internal=['medication_item_ledger_matches','medication_expense_reserved'];
const fail=()=>{throw Error('Unsafe medication startup privileges');};
export function requireMedicationStartupConfiguration({enabled,fixture,database,databases}){
 if(typeof enabled!=='boolean'||enabled!==Boolean(fixture)||enabled&&(!isDisposableMedicationCatalogPostgres(fixture)||fixture.schemaMode!=='hosted-operational-candidate'||fixture.database!==database||!/^oa_fixture_db_[a-f0-9]{24}$/.test(database)||fixture.medicationCatalogRole!=='oa_fixture_medcatalog_'+database.slice(-24)||!fixture.medicationCatalogPool||fixture.runtimePool!==databases?.callback?.pool||fixture.runtimeRole!==databases?.callback?.roleName))throw TypeError('Explicit branded disposable medication startup required');
}
export async function verifyMedicationPrivileges(pool,enabled=false,role=null){
 const rows=(await pool.query(`SELECT c.relname AS name,c.relkind,c.relrowsecurity,c.reloptions,
 has_schema_privilege(COALESCE($1::name,current_user),n.oid,'USAGE') AS usage,
 has_table_privilege(COALESCE($1::name,current_user),c.oid,'SELECT') AS readable,
 has_any_column_privilege(COALESCE($1::name,current_user),c.oid,'SELECT') AS any_readable,
 has_any_column_privilege(COALESCE($1::name,current_user),c.oid,'INSERT,UPDATE,REFERENCES,SELECT WITH GRANT OPTION') OR has_table_privilege(COALESCE($1::name,current_user),c.oid,'DELETE,TRUNCATE,TRIGGER') AS excessive
 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='oa_private' AND left(c.relname,11)='medication_' AND c.relkind IN ('r','p','v','m','f')`,[role])).rows;
 if(enabled&&(rows.length!==relations.length||new Set(rows.map(r=>r.name)).size!==relations.length)||rows.some(r=>r.excessive||r.readable!==enabled||r.any_readable!==enabled||enabled&&(!r.usage||!relations.includes(r.name)||(tables.includes(r.name)?r.relkind!=='r'||!r.relrowsecurity:r.relkind!=='v'||!r.reloptions?.includes('security_barrier=true')))))fail();
 const functions=(await pool.query(`SELECT p.proname AS name,p.prokind,p.prosecdef,p.proconfig,oidvectortypes(p.proargtypes) AS args,
 p.prorettype='pg_catalog.jsonb'::regtype AS json_result,p.prorettype='pg_catalog.bool'::regtype AS bool_result,
 has_function_privilege(COALESCE($1::name,current_user),p.oid,'EXECUTE') AS executable,
 has_function_privilege(COALESCE($1::name,current_user),p.oid,'EXECUTE WITH GRANT OPTION') AS grantable
 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='oa_private' AND position('medication' in p.proname)>0`,[role])).rows;
 if(enabled&&(functions.length!==Object.keys(routines).length||new Set(functions.map(r=>r.name)).size!==Object.keys(routines).length)||functions.some(r=>r.grantable||r.executable!==(enabled&&!internal.includes(r.name))||enabled&&(!Object.hasOwn(routines,r.name)||r.args!==routines[r.name]||r.prokind!=='f'||r.prosecdef===internal.includes(r.name)||!(internal.includes(r.name)?r.bool_result:r.json_result)||r.proconfig?.length!==1||!r.proconfig.includes('search_path=pg_catalog, pg_temp'))))fail();
}
export async function verifyDedicatedMedicationStartup({fixture,database,organizationId,otherPools,otherRoles}){
 const pool=fixture.medicationCatalogPool,role=fixture.medicationCatalogRole;
 if(otherPools.includes(pool)||otherRoles.includes(role))fail();
 const proof=(await pool.query(`SELECT current_database() AS database,current_user AS role,session_user AS login,r.rolcanlogin,r.rolsuper,r.rolcreatedb,r.rolcreaterole,r.rolbypassrls,r.rolreplication,r.rolinherit,
 EXISTS(SELECT 1 FROM pg_auth_members a WHERE a.member=r.oid) AS member_of FROM pg_roles r WHERE r.rolname=current_user`)).rows;
 const identity=proof[0];
 if(proof.length!==1||identity.database!==database||identity.role!==role||identity.login!==role||identity.rolcanlogin!==true||['rolsuper','rolcreatedb','rolcreaterole','rolbypassrls','rolreplication','rolinherit','member_of'].some(k=>identity[k]!==false))fail();
 await verifyMedicationPrivileges(pool,true);
 // Other app relations, sequences, schema creation and privileged routines must remain inaccessible.
 const extra=(await pool.query(`SELECT
 EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','oa_private','orange_app') AND c.relkind IN ('r','p','v','m','f') AND NOT (n.nspname='oa_private' AND c.relname=ANY($1::text[])) AND (has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES') OR has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER'))) AS relations,
 EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','oa_private','orange_app') AND c.relkind='S' AND has_sequence_privilege(current_user,c.oid,'USAGE,SELECT,UPDATE')) AS sequences,
 EXISTS(SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','oa_private','orange_app') AND p.prosecdef AND NOT (n.nspname='oa_private' AND p.proname=ANY($2::text[])) AND has_function_privilege(current_user,p.oid,'EXECUTE')) AS routines,
 EXISTS(SELECT 1 FROM pg_catalog.pg_namespace n WHERE n.nspname IN ('public','oa_private','orange_app') AND has_schema_privilege(current_user,n.oid,'CREATE')) AS schema_create`,[relations,Object.keys(routines).filter(n=>!internal.includes(n))])).rows[0];
 if(!extra||Object.values(extra).some(v=>v!==false))fail();
 const clinic=(await pool.query('SELECT EXISTS(SELECT 1 FROM oa_private.medication_catalog_staff WHERE organization_id=$1::uuid) AS matches, EXISTS(SELECT 1 FROM oa_private.medication_catalog_staff WHERE organization_id<>$1::uuid) AS other',[organizationId])).rows[0];
 if(clinic?.matches!==true||clinic.other!==false)fail();
 // Browser roles and every other dedicated fixture role, including inactive domains.
 const denied=[...new Set(['anon','authenticated',...otherRoles,...['runtimeRole','checkinRole','historyRole','retailRole','timeRole','businessRole','businessWriteRole','ivReviewRole','rosterRole','calendarRole'].map(k=>fixture[k]).filter(Boolean)])];
 for(const other of denied)await verifyMedicationPrivileges(pool,false,other);
}
