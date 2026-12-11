// Read-only, tenant-scoped projections over canonical records. No duplicate ledger or merchant writes.
// Apply only to a distinct, approved, non-inheriting server login in an authorized candidate.
import {guestOrderProjectionSql} from '../../lib/hosted-guest-order-evidence.mjs';
import {membershipPeriodProjectionSql,membershipInvoiceCandidatesSql} from '../../lib/hosted-membership-periods.mjs';
import {memberOrderHistorySql} from '../../lib/hosted-member-order-evidence.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function hostedMemberHistoryGrantPlan({roleName,organizationId,includeCart=false,includeGuestRetail=false,includeGuestOrders=false,includeMembershipPeriods=false,includeMemberOrders=false}={}){
 if(typeof includeMemberOrders!=='boolean'||includeMemberOrders&&(!includeCart||!/^oa_fixture_history_[a-f0-9]{24}$/.test(roleName??'')))throw TypeError('Explicit disposable registered order history required');
 if(typeof includeMembershipPeriods!=='boolean'||includeMembershipPeriods&&!/^oa_fixture_history_[a-f0-9]{24}$/.test(roleName??''))throw TypeError('Explicit disposable membership history required');
 if(typeof includeGuestOrders!=='boolean'||includeGuestOrders&&!includeGuestRetail)throw TypeError('Paid history requires guest retail');
 if(typeof includeGuestRetail!=='boolean'||includeGuestRetail&&!/^oa_fixture_history_[a-f0-9]{24}$/.test(roleName??''))throw TypeError('Explicit disposable guest history login required');
 if(typeof includeCart!=='boolean'||includeCart&&!/^oa_fixture_history_[a-f0-9]{24}$/.test(roleName??''))throw TypeError('Explicit disposable cart review login required');
 if(typeof roleName!=='string'||!/^oa_[a-z0-9_]{3,59}$/.test(roleName)||typeof organizationId!=='string'||!uuid.test(organizationId))throw TypeError('Dedicated member history login and clinic required');
 const role='"'+roleName+'"',org="'"+organizationId+"'::uuid";
 const scoped='l.organization_id='+org;
 const definitions=[
  ['history_members',`SELECT l.organization_id,l.member_id,m.display_name,l.active,m.status FROM oa_private.member_business_links l JOIN orange_app.members m ON m.id=l.member_id WHERE ${scoped}`],
  ['history_sessions',`SELECT s.organization_id,s.member_id,s.session_hash,s.issued_at,s.expires_at,s.revoked_at FROM oa_private.checkin_sessions s JOIN oa_private.member_business_links l ON l.organization_id=s.organization_id AND l.member_id=s.member_id WHERE ${scoped}`],
  ['history_subscriptions',`SELECT l.organization_id,s.member_id,s.id,s.plan_code,s.status AS state,s.period_start,s.period_end,s.created_at FROM oa_private.member_business_links l JOIN orange_app.memberships s ON s.member_id=l.member_id WHERE ${scoped}`],
  ['history_grants',`SELECT l.organization_id,g.member_id,g.id,g.membership_id,g.order_item_id,c.name AS catalog_name,c.kind AS catalog_kind,s.plan_code,g.quantity,g.created_at AS valid_from,g.expires_at,
   COALESCE(usage.completed,0)::text AS completed_quantity,COALESCE(usage.reversed,0)::text AS reversed_quantity,
   (COALESCE(usage.mismatched,0)>0 OR
     (g.membership_id IS NULL)=(g.order_item_id IS NULL) OR
     (g.membership_id IS NOT NULL AND s.id IS NULL) OR
     (g.order_item_id IS NOT NULL AND (o.id IS NULL OR oi.catalog_item_id IS DISTINCT FROM g.catalog_item_id))) AS source_review,
   CASE WHEN g.membership_id IS NOT NULL THEN 'membership_payment_unverified'
    WHEN o.status='paid' AND o.currency='USD' AND EXISTS(SELECT 1 FROM orange_app.payment_events e WHERE e.order_id=o.id AND e.processor='stripe' AND e.event_type='checkout.session.completed')
      AND o.total_cents=(SELECT COALESCE(sum(ol.quantity::numeric*ol.unit_price_cents),0) FROM orange_app.order_items ol WHERE ol.order_id=o.id)
      THEN 'paid_order_recorded'
    WHEN o.status IN ('refunded','partially_refunded') THEN 'refund_review'
    ELSE 'payment_unverified' END AS payment_state
   FROM oa_private.member_business_links l JOIN orange_app.benefit_grants g ON g.member_id=l.member_id
   LEFT JOIN orange_app.memberships s ON s.id=g.membership_id AND s.member_id=g.member_id
   LEFT JOIN orange_app.order_items oi ON oi.id=g.order_item_id
   LEFT JOIN orange_app.orders o ON o.id=oi.order_id AND o.member_id=g.member_id
   LEFT JOIN orange_app.catalog_items c ON c.id=g.catalog_item_id
   LEFT JOIN LATERAL (SELECT sum(r.quantity) FILTER(WHERE r.status='completed' AND r.member_id=g.member_id) AS completed,
    sum(r.quantity) FILTER(WHERE r.status='reversed' AND r.member_id=g.member_id) AS reversed,
    count(*) FILTER(WHERE r.member_id<>g.member_id) AS mismatched FROM orange_app.redemptions r WHERE r.grant_id=g.id) usage ON TRUE
   WHERE ${scoped}`],
  ['history_redemptions',`SELECT l.organization_id,r.member_id,r.id,r.grant_id,r.quantity,r.status,r.redeemed_at FROM oa_private.member_business_links l JOIN orange_app.redemptions r ON r.member_id=l.member_id JOIN orange_app.benefit_grants g ON g.id=r.grant_id AND g.member_id=l.member_id WHERE ${scoped}`],
  ['history_orders',`SELECT l.organization_id,o.member_id,o.id,o.status,o.currency,o.total_cents::text AS total_cents,o.created_at,
   EXISTS(SELECT 1 FROM orange_app.payment_events e WHERE e.order_id=o.id AND e.processor='stripe' AND e.event_type='checkout.session.completed') AS payment_event_recorded,
   (SELECT count(*)::int FROM orange_app.order_items oi WHERE oi.order_id=o.id) AS line_count,
   COALESCE((SELECT jsonb_agg(to_jsonb(line) ORDER BY line.id) FROM (SELECT oi.id,c.name,c.kind,c.sku,oi.quantity,oi.unit_price_cents::text AS unit_price_cents FROM orange_app.order_items oi JOIN orange_app.catalog_items c ON c.id=oi.catalog_item_id WHERE oi.order_id=o.id ORDER BY oi.id LIMIT 100) line),'[]'::jsonb) AS lines
   FROM oa_private.member_business_links l JOIN orange_app.orders o ON o.member_id=l.member_id WHERE ${scoped}`],
  ['history_appointments',`SELECT l.organization_id,l.member_id,a.id,a.service_code,a.requested_at,a.status,r.starts_at,r.ends_at FROM oa_private.member_business_links l JOIN oa_private.appointment_requests f ON f.organization_id=l.organization_id AND f.member_id=l.member_id JOIN public.oa_appointments a ON a.organization_id=f.organization_id AND a.id=f.appointment_id AND a.contact_id=l.contact_id LEFT JOIN public.oa_resource_reservations r ON r.organization_id=a.organization_id AND r.appointment_id=a.id WHERE ${scoped}`],
  ['history_invoices',`SELECT l.organization_id,l.member_id,i.id,i.status,i.total_cents::text AS total_cents,i.balance_cents::text AS balance_cents,i.currency,i.created_at FROM oa_private.member_business_links l JOIN public.oa_invoices i ON i.organization_id=l.organization_id AND i.contact_id=l.contact_id WHERE ${scoped} AND i.status<>'draft'`],
  ['history_receipts',`SELECT l.organization_id,l.member_id,p.id,p.invoice_id,p.amount_cents::text AS amount_cents,p.status,p.created_at FROM oa_private.member_business_links l JOIN public.oa_invoices i ON i.organization_id=l.organization_id AND i.contact_id=l.contact_id JOIN public.oa_payments p ON p.organization_id=i.organization_id AND p.invoice_id=i.id WHERE ${scoped} AND i.status<>'draft' AND p.status IN ('succeeded','refunded')`]
 ];
 return [
  ...(includeMembershipPeriods?[`DO $period$ BEGIN IF current_database() !~ '^oa_fixture_db_[a-f0-9]{24}$' THEN RAISE EXCEPTION 'Disposable membership history required'; END IF; END $period$;`]:[]),
  ...(includeGuestRetail?[`DO $guest$ BEGIN IF current_database() !~ '^oa_fixture_db_[a-f0-9]{24}$' THEN RAISE EXCEPTION 'Disposable guest history required'; END IF; END $guest$;`]:[]),
  ...(includeCart?[`DO $cart$ BEGIN IF current_database() !~ '^oa_fixture_db_[a-f0-9]{24}$' THEN RAISE EXCEPTION 'Disposable member draft cart required'; END IF; END $cart$;`]:[]),
  `DO $review$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='${roleName}' AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls AND NOT rolreplication AND NOT rolinherit)
 OR EXISTS(SELECT 1 FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.member WHERE r.rolname='${roleName}')
 OR NOT EXISTS(SELECT 1 FROM public.oa_organizations WHERE id=${org})
 OR has_table_privilege('${roleName}','orange_app.members','SELECT')
 OR has_table_privilege('${roleName}','orange_app.orders','SELECT')
 OR has_table_privilege('${roleName}','oa_private.checkin_sessions','SELECT')
 OR has_table_privilege('${roleName}','oa_private.checkin_credentials','SELECT')
 OR has_table_privilege('${roleName}','oa_private.service_requests','UPDATE')
 THEN RAISE EXCEPTION 'Unsafe member history login'; END IF;
 END $review$;`,
  `GRANT USAGE ON SCHEMA oa_private TO ${role};`,
  `GRANT SELECT ON oa_private.callback_staff_directory TO ${role};`,
  ...definitions.flatMap(([name,sql])=>[
   `CREATE VIEW oa_private.${name} WITH (security_barrier=true) AS ${sql};`,
   `REVOKE ALL ON oa_private.${name} FROM PUBLIC;`,
   `GRANT SELECT ON oa_private.${name} TO ${role};`
  ]),
  ...(includeGuestRetail?[
   `GRANT SELECT (organization_id,id,proof_hash,items,subtotal_cents,created_at) ON oa_private.guest_retail_drafts TO ${role};`,
   `CREATE POLICY oa_guest_history_select ON oa_private.guest_retail_drafts FOR SELECT TO ${role} USING (organization_id=${org});`,
   `GRANT SELECT,INSERT ON oa_private.guest_retail_links TO ${role};`,
   `CREATE POLICY oa_guest_history_select ON oa_private.guest_retail_links FOR SELECT TO ${role} USING (organization_id=${org});`,
   `CREATE POLICY oa_guest_history_insert ON oa_private.guest_retail_links FOR INSERT TO ${role} WITH CHECK (organization_id=${org} AND EXISTS(SELECT 1 FROM oa_private.history_members m WHERE m.organization_id=guest_retail_links.organization_id AND m.member_id=guest_retail_links.member_id AND m.active AND m.status='active'));`
  ]:[]),
  ...(includeGuestOrders?[
   `CREATE VIEW oa_private.guest_order_claimable WITH (security_barrier=true) AS SELECT organization_id,draft_id,evidence_id,invoice_id,member_id,claimable FROM (${guestOrderProjectionSql(organizationId,{history:true})}) e;`,
   `CREATE VIEW oa_private.guest_paid_history WITH (security_barrier=true) AS ${guestOrderProjectionSql(organizationId,{history:true,claimed:true})};`,
   `REVOKE ALL ON oa_private.guest_order_claimable,oa_private.guest_paid_history FROM PUBLIC;`,
   `GRANT SELECT ON oa_private.guest_order_claimable,oa_private.guest_paid_history TO ${role};`,
   `GRANT SELECT,INSERT ON oa_private.guest_retail_paid_links TO ${role};`,
   `CREATE POLICY oa_guest_paid_read ON oa_private.guest_retail_paid_links FOR SELECT TO ${role} USING (organization_id=${org});`,
   `CREATE POLICY oa_guest_paid_insert ON oa_private.guest_retail_paid_links FOR INSERT TO ${role} WITH CHECK (organization_id=${org} AND EXISTS(SELECT 1 FROM oa_private.guest_order_claimable e WHERE e.organization_id=guest_retail_paid_links.organization_id AND e.draft_id=guest_retail_paid_links.draft_id AND e.member_id=guest_retail_paid_links.member_id AND e.evidence_id=guest_retail_paid_links.evidence_id AND e.claimable) AND EXISTS(SELECT 1 FROM oa_private.history_members m WHERE m.organization_id=guest_retail_paid_links.organization_id AND m.member_id=guest_retail_paid_links.member_id AND m.active AND m.status='active'));`
  ]:[]),
  ...(includeMemberOrders?[
   `CREATE VIEW oa_private.member_order_history WITH (security_barrier=true) AS ${memberOrderHistorySql(organizationId)};`,
   `REVOKE ALL ON oa_private.member_order_history FROM PUBLIC,anon,authenticated;`,
   `GRANT SELECT ON oa_private.member_order_history TO ${role};`
  ]:[]),
  ...(includeMembershipPeriods?[
   `CREATE VIEW oa_private.membership_paid_periods WITH (security_barrier=true) AS ${membershipPeriodProjectionSql(organizationId,{includeMemberOrders})};`,
   `CREATE VIEW oa_private.membership_invoice_candidates WITH (security_barrier=true) AS ${membershipInvoiceCandidatesSql(organizationId)};`,
   `REVOKE ALL ON oa_private.membership_paid_periods,oa_private.membership_invoice_candidates FROM PUBLIC;`,
   `GRANT SELECT ON oa_private.membership_paid_periods,oa_private.membership_invoice_candidates TO ${role};`,
   `GRANT SELECT,INSERT ON oa_private.member_period_cancellations TO ${role};`,
   `CREATE POLICY oa_membership_cancel_read ON oa_private.member_period_cancellations FOR SELECT TO ${role} USING (organization_id=${org});`,
   `CREATE POLICY oa_membership_cancel_insert ON oa_private.member_period_cancellations FOR INSERT TO ${role} WITH CHECK (organization_id=${org} AND EXISTS(SELECT 1 FROM oa_private.history_members m WHERE m.organization_id=member_period_cancellations.organization_id AND m.member_id=member_period_cancellations.member_id AND m.active AND m.status='active') AND EXISTS(SELECT 1 FROM oa_private.membership_paid_periods p WHERE p.organization_id=member_period_cancellations.organization_id AND p.member_id=member_period_cancellations.member_id AND p.membership_id=member_period_cancellations.membership_id AND p.evidence_id=member_period_cancellations.evidence_id AND p.cancellation_requested_at IS NULL AND member_period_cancellations.effective_at=GREATEST(p.period_end,member_period_cancellations.requested_at) AND NOT EXISTS(SELECT 1 FROM oa_private.membership_paid_periods later WHERE later.organization_id=p.organization_id AND later.membership_id=p.membership_id AND later.period_end>p.period_end)));`
  ]:[]),
  ...(includeCart?[
   `GRANT SELECT ON oa_private.member_draft_carts TO ${role};`,
   `GRANT INSERT (organization_id,member_id),UPDATE (revision,items) ON oa_private.member_draft_carts TO ${role};`,
   `CREATE POLICY oa_member_cart_read ON oa_private.member_draft_carts FOR SELECT TO ${role} USING (organization_id=${org});`,
   `CREATE POLICY oa_member_cart_insert ON oa_private.member_draft_carts FOR INSERT TO ${role} WITH CHECK (organization_id=${org} AND EXISTS(SELECT 1 FROM oa_private.history_members m WHERE m.organization_id=member_draft_carts.organization_id AND m.member_id=member_draft_carts.member_id AND m.active AND m.status='active'));`,
   `CREATE POLICY oa_member_cart_update ON oa_private.member_draft_carts FOR UPDATE TO ${role} USING (organization_id=${org}) WITH CHECK (organization_id=${org} AND EXISTS(SELECT 1 FROM oa_private.history_members m WHERE m.organization_id=member_draft_carts.organization_id AND m.member_id=member_draft_carts.member_id AND m.active AND m.status='active'));`
  ]:[])
 ];
}
