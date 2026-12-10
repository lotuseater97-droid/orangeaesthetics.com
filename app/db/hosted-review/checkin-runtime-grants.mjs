// Separate, explicitly approved QR service login. Generates SQL only.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validRole=v=>typeof v==='string'&&/^oa_[a-z0-9_]{3,59}$/.test(v);
export function hostedCheckinGrantPlan({roleName,scheduleRoleName,organizationId}={}){
 if(!validRole(roleName)||!validRole(scheduleRoleName)||roleName===scheduleRoleName||!uuid.test(organizationId??''))throw TypeError('Separate dedicated check-in login required');
 const role='"'+roleName+'"',org="'"+organizationId+"'::uuid",scope='organization_id='+org;
 return [
 `DO $review$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='${roleName}' AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls AND NOT rolreplication AND NOT rolinherit)
 OR EXISTS(SELECT 1 FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.member WHERE r.rolname='${roleName}')
 OR NOT EXISTS(SELECT 1 FROM public.oa_organizations WHERE id=${org})
 OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='${scheduleRoleName}')
 OR has_table_privilege('${scheduleRoleName}','oa_private.checkin_sessions','SELECT')
 OR has_table_privilege('${scheduleRoleName}','oa_private.checkin_credentials','SELECT')
 OR has_table_privilege('${scheduleRoleName}','oa_private.checkin_scans','SELECT')
 OR has_table_privilege('${roleName}','public.oa_appointments','UPDATE')
 OR has_table_privilege('${roleName}','oa_private.checkin_sessions','INSERT')
 OR has_table_privilege('${roleName}','oa_private.checkin_sessions','UPDATE')
 THEN RAISE EXCEPTION 'Unsafe check-in role boundary'; END IF;
 END $review$;`,
 `GRANT USAGE ON SCHEMA oa_private TO ${role};`,
 `GRANT SELECT ON oa_private.callback_member_directory,oa_private.callback_staff_directory TO ${role};`,
 ...['checkin_sessions','checkin_credentials','checkin_scans'].flatMap(table=>[
  `GRANT SELECT ON oa_private.${table} TO ${role};`,
  `CREATE POLICY oa_checkin_select ON oa_private.${table} FOR SELECT TO ${role} USING (${scope});`
 ]),
 `GRANT INSERT (organization_id,member_id,token_hash,session_hash,issued_at,expires_at), UPDATE (revoked_at,consumed_at) ON oa_private.checkin_credentials TO ${role};`,
 `CREATE POLICY oa_checkin_insert ON oa_private.checkin_credentials FOR INSERT TO ${role} WITH CHECK (${scope} AND revoked_at IS NULL AND consumed_at IS NULL);`,
 `CREATE POLICY oa_checkin_update ON oa_private.checkin_credentials FOR UPDATE TO ${role} USING (${scope} AND consumed_at IS NULL AND revoked_at IS NULL) WITH CHECK (${scope});`,
 `GRANT INSERT (organization_id,member_id,credential_id,scanned_by,scanned_at) ON oa_private.checkin_scans TO ${role};`,
 `CREATE POLICY oa_checkin_insert ON oa_private.checkin_scans FOR INSERT TO ${role} WITH CHECK (${scope} AND EXISTS (SELECT 1 FROM oa_private.checkin_credentials c WHERE c.organization_id=checkin_scans.organization_id AND c.member_id=checkin_scans.member_id AND c.id=checkin_scans.credential_id AND c.consumed_at=checkin_scans.scanned_at AND c.revoked_at IS NULL));`
 ];
}
