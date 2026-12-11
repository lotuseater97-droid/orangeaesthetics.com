// Reviewed grant-plan candidate for one dedicated clinic callback runtime login.
 // Does not connect, create accounts or execute SQL. Apply only after approval, as schema owner.
import {guestOrderProjectionSql} from '../../lib/hosted-guest-order-evidence.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function hostedCallbackGrantPlan({roleName,organizationId,includeScheduling=false,includePublicIntake=false,includeGuestRetail=false,includeGuestOrders=false}={}){
 if(typeof includeGuestOrders!=='boolean'||includeGuestOrders&&!includeGuestRetail)throw TypeError('Guest order review requires guest retail');
 if(typeof includeGuestRetail!=='boolean'||includeGuestRetail&&(!includeScheduling||!/^oa_fixture_runtime_[a-f0-9]{24}$/.test(roleName??'')))throw TypeError('Explicit disposable guest retail login required');
 if(typeof includePublicIntake!=='boolean'||(includePublicIntake&&!includeScheduling))throw TypeError('Explicit scheduled synthetic intake grant required');
 if(typeof includeScheduling!=='boolean')throw TypeError('Explicit scheduling grant flag required');
 if(typeof roleName!=='string'||!/^oa_[a-z0-9_]{3,59}$/.test(roleName)||!uuid.test(organizationId??''))throw TypeError('Explicit dedicated callback login and clinic scope required');
 const role='"'+roleName+'"',org="'"+organizationId+"'::uuid";
 const scope='organization_id='+org;
 const readTables=['oa_private.service_requests','oa_private.appointment_requests','oa_private.callback_appointments'];
 return [
 ...(includeGuestRetail?[`DO $guest$ BEGIN IF current_database() !~ '^oa_fixture_db_[a-f0-9]{24}$' THEN RAISE EXCEPTION 'Disposable guest retail required'; END IF; END $guest$;`]:[]),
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
,
 // Additional privileges only when the caller deliberately selects the scheduling candidate.
 ...(includePublicIntake?[
  `GRANT INSERT (email,phone) ON public.oa_contacts TO ${role};`,
  `GRANT INSERT (guest_name,guest_email,guest_contact_id) ON oa_private.service_requests TO ${role};`,
  `CREATE POLICY oa_callback_guest_insert ON oa_private.service_requests FOR INSERT TO ${role} WITH CHECK (${scope} AND member_id IS NULL AND guest_contact_id IS NOT NULL AND status='new');`,
  `CREATE POLICY oa_callback_guest_event_insert ON oa_private.service_request_events FOR INSERT TO ${role} WITH CHECK (${scope} AND actor_type='guest' AND actor_id=service_request_id AND from_status IS NULL AND to_status='new');`,
  `GRANT INSERT (organization_id,service_request_id,created_at) ON oa_private.callback_notification_outbox TO ${role};`,
  `CREATE POLICY oa_callback_held_notice_insert ON oa_private.callback_notification_outbox FOR INSERT TO ${role} WITH CHECK (${scope} AND status='held' AND notification_type='appointment_review_needed' AND EXISTS (SELECT 1 FROM oa_private.service_requests r WHERE r.organization_id=callback_notification_outbox.organization_id AND r.id=callback_notification_outbox.service_request_id AND r.is_guest AND r.guest_contact_id IS NOT NULL AND r.status='new'));`
 ]:[]),
 ...(includeGuestOrders?[
  `CREATE VIEW oa_private.guest_order_review WITH (security_barrier=true) AS ${guestOrderProjectionSql(organizationId)};`,
  `CREATE VIEW oa_private.guest_order_invoice_candidates WITH (security_barrier=true) AS SELECT d.organization_id,d.id AS draft_id,i.id AS invoice_id,i.total_cents,i.created_at FROM oa_private.guest_retail_drafts d JOIN public.oa_invoices i ON i.organization_id=d.organization_id AND i.contact_id=d.contact_id WHERE d.organization_id=${org} AND i.status='paid' AND i.balance_cents=0 AND i.currency='USD' AND i.total_cents=d.subtotal_cents;`,
  `REVOKE ALL ON oa_private.guest_order_review,oa_private.guest_order_invoice_candidates FROM PUBLIC;`,
  `GRANT SELECT ON oa_private.guest_order_review,oa_private.guest_order_invoice_candidates TO ${role};`
 ]:[]),
 ...(includeGuestRetail?[
  `GRANT INSERT (email) ON public.oa_contacts TO ${role};`,
  ...['guest_retail_drafts','guest_retail_preferences','guest_retail_suppressions'].flatMap(name=>[
   `GRANT SELECT,INSERT ON oa_private.${name} TO ${role};`,
   `CREATE POLICY oa_guest_retail_select ON oa_private.${name} FOR SELECT TO ${role} USING (${scope});`,
   `CREATE POLICY oa_guest_retail_insert ON oa_private.${name} FOR INSERT TO ${role} WITH CHECK (${scope});`
  ]),
  `GRANT SELECT ON oa_private.guest_retail_links TO ${role};`,
  `CREATE POLICY oa_guest_retail_select ON oa_private.guest_retail_links FOR SELECT TO ${role} USING (${scope});`
 ]:[]),
 ...(includeScheduling?[
  `CREATE VIEW oa_private.schedule_member_directory WITH (security_barrier=true) AS SELECT l.organization_id,l.member_id,l.contact_id,l.active,m.status,m.display_name FROM oa_private.member_business_links l JOIN orange_app.members m ON m.id=l.member_id WHERE l.organization_id=${org};`,
  `CREATE VIEW oa_private.reception_scan_evidence WITH (security_barrier=true) AS SELECT s.organization_id,s.id,s.member_id,s.scanned_at FROM oa_private.checkin_scans s JOIN oa_private.checkin_credentials c ON c.organization_id=s.organization_id AND c.member_id=s.member_id AND c.id=s.credential_id WHERE s.organization_id=${org} AND c.consumed_at=s.scanned_at AND c.revoked_at IS NULL;`,
  'REVOKE ALL ON oa_private.schedule_member_directory,oa_private.reception_scan_evidence FROM PUBLIC;',
  `GRANT SELECT ON oa_private.schedule_member_directory,oa_private.reception_scan_evidence TO ${role};`,
  `GRANT SELECT (id,organization_id), INSERT (organization_id,display_name) ON public.oa_contacts TO ${role};`,
  `CREATE POLICY oa_schedule_select ON public.oa_contacts FOR SELECT TO ${role} USING (${scope});`,
  `CREATE POLICY oa_schedule_insert ON public.oa_contacts FOR INSERT TO ${role} WITH CHECK (${scope});`,
  `GRANT SELECT (contact_id,service_code,assigned_to), INSERT (organization_id,contact_id,service_code,requested_at,status,assigned_to), UPDATE (requested_at,assigned_to,status) ON public.oa_appointments TO ${role};`,
  `CREATE POLICY oa_schedule_insert ON public.oa_appointments FOR INSERT TO ${role} WITH CHECK (${scope} AND status='confirmed');`,
  `CREATE POLICY oa_schedule_update ON public.oa_appointments FOR UPDATE TO ${role} USING (${scope}) WITH CHECK (${scope} AND status IN ('confirmed','cancelled'));`,
  `GRANT SELECT, INSERT (organization_id,appointment_id,provider_id,room_id,starts_at,ends_at,status), UPDATE (provider_id,room_id,starts_at,ends_at,status) ON public.oa_resource_reservations TO ${role};`,
  `CREATE POLICY oa_schedule_select ON public.oa_resource_reservations FOR SELECT TO ${role} USING (${scope});`,
  `CREATE POLICY oa_schedule_insert ON public.oa_resource_reservations FOR INSERT TO ${role} WITH CHECK (${scope} AND status='confirmed');`,
  `CREATE POLICY oa_schedule_update ON public.oa_resource_reservations FOR UPDATE TO ${role} USING (${scope}) WITH CHECK (${scope} AND status IN ('confirmed','under_review','cancelled'));`,
  ...['appointment_requests','callback_appointments','appointment_events','schedule_actions','appointment_arrivals'].flatMap(table=>[
   `GRANT INSERT ON oa_private.${table} TO ${role};`,
   `CREATE POLICY oa_schedule_insert ON oa_private.${table} FOR INSERT TO ${role} WITH CHECK (${scope});`
  ]),
  ...['schedule_actions','appointment_arrivals'].flatMap(table=>[
   `GRANT SELECT ON oa_private.${table} TO ${role};`,
   `CREATE POLICY oa_schedule_select ON oa_private.${table} FOR SELECT TO ${role} USING (${scope});`
  ])
 ]:[])
 ];
}
