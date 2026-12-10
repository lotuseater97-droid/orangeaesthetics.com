// Disposable review only: canonical business register reads, not financial writes.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function hostedBusinessReadGrantPlan({roleName,organizationId}={}){
 if(typeof roleName!=='string'||!/^oa_fixture_business_[a-f0-9]{24}$/.test(roleName)||!uuid.test(organizationId??''))throw TypeError('Explicit disposable business login and clinic required');
 const role='"'+roleName+'"',org="'"+organizationId+"'::uuid",scope='organization_id='+org;
 return [
 `DO $review$ BEGIN
 IF current_database() !~ '^oa_fixture_db_[a-f0-9]{24}$' OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='${roleName}' AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls AND NOT rolreplication AND NOT rolinherit) OR EXISTS (SELECT 1 FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.member WHERE r.rolname='${roleName}') THEN RAISE EXCEPTION 'Disposable unprivileged business login required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.oa_organizations WHERE id=${org}) THEN RAISE EXCEPTION 'Unknown clinic'; END IF;
 END $review$;`,
 `GRANT USAGE ON SCHEMA oa_private,public TO ${role};`,
 `GRANT SELECT (id,issuer,subject,active) ON oa_private.workforce_identities TO ${role};`,
 `CREATE POLICY oa_business_identity_read ON oa_private.workforce_identities FOR SELECT TO ${role} USING (EXISTS (SELECT 1 FROM public.oa_team_members m WHERE m.organization_id=${org} AND m.user_id=workforce_identities.id AND m.active));`,
 `GRANT SELECT (organization_id,user_id,role,active) ON public.oa_team_members TO ${role};`,
 `CREATE POLICY oa_business_read ON public.oa_team_members FOR SELECT TO ${role} USING (${scope});`,
 ...['oa_tasks','oa_invoices','oa_expenses','oa_contacts','oa_vendors','oa_service_prices'].flatMap(table=>[
 `GRANT SELECT ON public.${table} TO ${role};`,
 `CREATE POLICY oa_business_read ON public.${table} FOR SELECT TO ${role} USING (${scope});`
 ]),
 `GRANT SELECT (id,organization_id,invoice_id,amount_cents,method,status,deposited_at,created_at) ON public.oa_payments TO ${role};`,
 `CREATE POLICY oa_business_read ON public.oa_payments FOR SELECT TO ${role} USING (${scope});`
 ];
}
