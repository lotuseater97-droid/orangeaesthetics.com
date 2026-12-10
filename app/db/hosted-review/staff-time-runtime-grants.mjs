// Dedicated canonical workforce timekeeping runtime, separate from retail/history/check-in.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function hostedStaffTimeGrantPlan({roleName,organizationId}={}){
 if(typeof roleName!=='string'||!/^oa_[a-z0-9_]{3,59}$/.test(roleName)||!uuid.test(organizationId??''))throw TypeError('Dedicated staff time login and clinic required');
 const role='"'+roleName+'"',org="'"+organizationId+"'::uuid",scope='organization_id='+org;
 return [
 `DO $review$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='${roleName}' AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls AND NOT rolreplication AND NOT rolinherit)
 OR EXISTS(SELECT 1 FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.member WHERE r.rolname='${roleName}')
 OR NOT EXISTS(SELECT 1 FROM public.oa_organizations WHERE id=${org})
 OR has_table_privilege('${roleName}','orange_app.orders','SELECT')
 OR has_table_privilege('${roleName}','public.oa_payments','SELECT')
 OR has_table_privilege('${roleName}','oa_private.checkin_credentials','SELECT')
 OR has_table_privilege('${roleName}','public.oa_inventory_movements','INSERT')
 THEN RAISE EXCEPTION 'Unsafe staff time role'; END IF;
 END $review$;`,
 `CREATE VIEW oa_private.time_staff_directory WITH (security_barrier=true) AS SELECT p.organization_id,p.staff_id,p.workweek_policy,m.role,(m.active AND i.active) AS active FROM oa_private.staff_time_profiles p JOIN public.oa_team_members m ON m.organization_id=p.organization_id AND m.user_id=p.staff_id JOIN oa_private.workforce_identities i ON i.id=m.user_id WHERE p.organization_id=${org} ;`,
 'REVOKE ALL ON oa_private.time_staff_directory FROM PUBLIC;',
 `GRANT USAGE ON SCHEMA oa_private TO ${role};`,
 `GRANT SELECT ON oa_private.callback_staff_directory,oa_private.time_staff_directory TO ${role};`,
 ...['staff_time_states','staff_time_actions','staff_weekly_sheets','staff_sheet_reopens'].flatMap(t=>[
  `GRANT SELECT ON oa_private.${t} TO ${role};`,
  `CREATE POLICY oa_time_select ON oa_private.${t} FOR SELECT TO ${role} USING (${scope});`,
  `CREATE POLICY oa_time_insert ON oa_private.${t} FOR INSERT TO ${role} WITH CHECK (${scope});`
 ]),
 `GRANT INSERT (organization_id,staff_id),UPDATE (revision,events,corrections,rates,overnight_reviews,weighted_rate_reviews) ON oa_private.staff_time_states TO ${role};`,
 `CREATE POLICY oa_time_update ON oa_private.staff_time_states FOR UPDATE TO ${role} USING (${scope}) WITH CHECK (${scope});`,
 `GRANT INSERT ON oa_private.staff_time_actions,oa_private.staff_sheet_reopens TO ${role};`,
 `GRANT INSERT (organization_id,id,staff_id,week_start,time_digest,submitted_at,time_snapshot,submission_source,submitted_by,submission_note), UPDATE (status,decision_id,reviewed_at,reviewer_id,review_note,payroll_digest,payroll_snapshot) ON oa_private.staff_weekly_sheets TO ${role};`,
 `CREATE POLICY oa_time_update ON oa_private.staff_weekly_sheets FOR UPDATE TO ${role} USING (${scope}) WITH CHECK (${scope});`
 ];
}
