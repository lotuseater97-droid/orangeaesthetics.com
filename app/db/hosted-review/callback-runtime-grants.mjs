// Reviewed grant-plan candidate for one dedicated clinic callback runtime login.
 // Does not connect, create accounts or execute SQL. Apply only after approval, as schema owner.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function hostedCallbackGrantPlan({roleName,organizationId}={}){
 if(typeof roleName!=='string'||!/^oa_[a-z0-9_]{3,59}$/.test(roleName)||!uuid.test(organizationId??''))throw TypeError('Explicit dedicated callback login and clinic scope required');
 const role='"'+roleName+'"',org="'"+organizationId+"'::uuid";
 const scope='organization_id='+org;
 const readTables=['oa_private.service_requests','oa_private.appointment_requests','oa_private.callback_appointments'];
 return [
 `DO $review$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='${roleName}' AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls AND NOT rolreplication AND NOT rolinherit) OR
 EXISTS (SELECT 1 FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.member WHERE r.rolname='${roleName}')
 THEN RAISE EXCEPTION 'Dedicated unprivileged login required'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.oa_organizations WHERE id=${org}) THEN RAISE EXCEPTION 'Unknown clinic scope'; END IF;
 END $review$;`,
 `CREATE VIEW oa_private.callback_member_directory WITH (security_barrier=true) AS SELECT l.organization_id,l.member_id,l.issuer,l.active,m.auth_subject,m.status,m.display_name FROM oa_private.member_business_links l JOIN orange_app.members m ON m.id=l.member_id WHERE l.organization_id=${org};`,
 `CREATE VIEW oa_private.callback_staff_directory WITH (security_barrier=true) AS SELECT m.organization_id,m.user_id,i.issuer,i.subject,m.role FROM public.oa_team_members m JOIN oa_private.workforce_identities i ON i.id=m.user_id WHERE m.organization_id=${org} AND m.active AND i.active;`,
 'REVOKE ALL ON oa_private.callback_member_directory,oa_private.callback_staff_directory FROM PUBLIC;',
 `GRANT USAGE ON SCHEMA oa_private,public TO ${role};`,
 `GRANT SELECT ON oa_private.callback_member_directory,oa_private.callback_staff_directory TO ${role};`,
 ...readTables.flatMap(table=>[
  `GRANT SELECT ON ${table} TO ${role};`,
  `CREATE POLICY oa_callback_select ON ${table} FOR SELECT TO ${role} USING (${scope});`
 ]),
 `GRANT SELECT (id,organization_id,status,requested_at) ON public.oa_appointments TO ${role};`,
 `CREATE POLICY oa_callback_select ON public.oa_appointments FOR SELECT TO ${role} USING (${scope});`,
 `GRANT INSERT (organization_id,member_id,request_id,service_code,callback_phone,created_at), UPDATE (status) ON oa_private.service_requests TO ${role};`,
 `CREATE POLICY oa_callback_insert ON oa_private.service_requests FOR INSERT TO ${role} WITH CHECK (${scope} AND member_id IS NOT NULL AND status='new');`,
 `CREATE POLICY oa_callback_update ON oa_private.service_requests FOR UPDATE TO ${role} USING (${scope}) WITH CHECK (${scope});`,
 `GRANT INSERT (organization_id,service_request_id,actor_id,actor_type,from_status,to_status,occurred_at) ON oa_private.service_request_events TO ${role};`,
 `CREATE POLICY oa_callback_event_insert ON oa_private.service_request_events FOR INSERT TO ${role} WITH CHECK (${scope} AND actor_type IN ('member','staff'));`
 ];
}
