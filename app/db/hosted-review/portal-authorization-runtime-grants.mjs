// SQL design only; never creates a role, connects to a database, or authorizes deployment.
// Rehearsal naming is confined to a new independent disposable fixture. Do not
// use a callback login with existing grants or rename a hosted DB as a fixture.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const stageDb=/^oa_staging_[a-z0-9_]{2,48}$/;
const stageRole=/^oa_staging_sessions(?:_[a-z0-9]{2,24})?$/;
const disposableDb=/^oa_fixture_db_([a-f0-9]{24})$/;
export function portalAuthorizationGrantPlan({mode,database,roleName,organizationId}={}){
 const suffix=typeof database==='string'?disposableDb.exec(database)?.[1]:null;
 const rehearsal=mode==='disposable_rehearsal'&&!!suffix&&roleName==='oa_fixture_runtime_'+suffix;
 const composition=mode==='disposable_composition_rehearsal'&&!!suffix&&roleName==='oa_fixture_portalauth_'+suffix;
 const staging=mode==='staging_design'&&typeof database==='string'&&stageDb.test(database)&&typeof roleName==='string'&&stageRole.test(roleName);
 if(!(rehearsal||composition||staging)||typeof organizationId!=='string'||!uuid.test(organizationId))throw TypeError('Explicit dedicated authorization database, service login and clinic required');
 const role='"'+roleName+'"',org="'"+organizationId+"'::uuid";
 return [
  "DO $review$ BEGIN\n"+
  " IF current_database()<>'"+database+"' OR NOT EXISTS(SELECT 1 FROM public.oa_organizations WHERE id="+org+")\n"+
  " OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='"+roleName+"' AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls AND NOT rolreplication AND NOT rolinherit)\n"+
  " OR EXISTS(SELECT 1 FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member OR r.oid=m.roleid WHERE r.rolname='"+roleName+"')\n"+
  " OR has_database_privilege('"+roleName+"',current_database(),'CREATE')\n"+
  " OR EXISTS(SELECT 1 FROM pg_namespace n WHERE n.nspname IN ('public','oa_private','orange_app','oa_portal_auth') AND has_schema_privilege('"+roleName+"',n.oid,'CREATE'))\n"+
  " OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN ('r','p','v','m','f') AND (n.nspname IN ('oa_private','orange_app','oa_portal_auth') OR (n.nspname='public' AND left(c.relname,3)='oa_')) AND (has_any_column_privilege('"+roleName+"',c.oid,'SELECT,INSERT,UPDATE,REFERENCES') OR has_table_privilege('"+roleName+"',c.oid,'DELETE,TRUNCATE,TRIGGER')))\n"+
  " OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE (n.nspname IN ('oa_private','orange_app','oa_portal_auth') OR (n.nspname='public' AND left(p.proname,3)='oa_')) AND has_schema_privilege('"+roleName+"',n.oid,'USAGE') AND has_function_privilege('"+roleName+"',p.oid,'EXECUTE'))\n"+
  " OR EXISTS(SELECT 1 FROM oa_portal_auth.runtime_scope WHERE login_name='"+roleName+"')\n"+
  " THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Unsafe authorization service login boundary'; END IF;\n END $review$;",
  "INSERT INTO oa_portal_auth.runtime_scope(login_name,organization_id) VALUES('"+roleName+"',"+org+");",
  "GRANT USAGE ON SCHEMA oa_portal_auth TO "+role+";",
  "GRANT EXECUTE ON FUNCTION oa_portal_auth.issue_authorization_attempt(bytea,bytea,bytea,bytea,bytea,integer),oa_portal_auth.consume_authorization_attempt(bytea,bytea,bytea) TO "+role+";"
 ];
}
