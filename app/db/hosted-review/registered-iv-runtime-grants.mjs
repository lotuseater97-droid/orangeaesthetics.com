// Generates isolated registered-IV rehearsal grants only. No hosted connection or clinical authority.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function registeredIvGrantPlan({roleName,organizationId,allowSyntheticIvReview=false}={}){
 if(allowSyntheticIvReview!==true||!/^oa_fixture_ivreview_[a-f0-9]{24}$/.test(roleName??'')||!uuid.test(organizationId??''))throw TypeError('Explicit disposable IV review login and clinic required');
 const role='"'+roleName+'"',org="'"+organizationId+"'::uuid",database='oa_fixture_db_'+roleName.slice(-24);
 return [
 `DO $iv$ BEGIN
 IF current_database()<>'${database}' OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='${roleName}' AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls AND NOT rolreplication AND NOT rolinherit)
 OR EXISTS(SELECT 1 FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.member WHERE r.rolname='${roleName}')
 OR NOT EXISTS(SELECT 1 FROM public.oa_organizations WHERE id=${org})
 OR has_table_privilege('${roleName}','public.oa_payments','SELECT')
 OR has_table_privilege('${roleName}','public.oa_invoices','SELECT')
 OR has_table_privilege('${roleName}','orange_app.redemptions','INSERT')
 THEN RAISE EXCEPTION 'Unsafe disposable IV review login'; END IF;
 END $iv$;`,
 `CREATE VIEW oa_private.registered_iv_order_source WITH (security_barrier=true) AS
 SELECT o.*,l.contact_id,l.active AS member_active,m.status AS member_status,a.actor_id AS financial_actor_id
 FROM oa_private.member_order_history o
 JOIN oa_private.member_business_links l ON l.organization_id=o.organization_id AND l.member_id=o.member_id
 JOIN orange_app.members m ON m.id=l.member_id
 JOIN public.oa_idempotency_keys k ON k.organization_id=o.organization_id AND k.id=o.evidence_id AND k.status='committed'
 JOIN public.oa_audit_events a ON a.organization_id=k.organization_id AND a.id::text=k.result_json->>'audit_id' AND a.entity_type='invoice' AND a.entity_id=o.invoice_id AND a.action='reviewed_member_order' AND a.actor_id::text=k.result_json->>'actor_id'
 WHERE o.organization_id=${org}
 AND jsonb_array_length(o.lines)=(SELECT count(*) FROM public.oa_invoice_lines cl WHERE cl.organization_id=o.organization_id AND cl.invoice_id=o.invoice_id)
 AND jsonb_array_length(o.lines)=(SELECT count(DISTINCT v->>'line_id') FROM jsonb_array_elements(o.lines) v)
 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(o.lines) v WHERE NOT EXISTS(
 SELECT 1 FROM public.oa_invoice_lines cl WHERE cl.organization_id=o.organization_id AND cl.invoice_id=o.invoice_id AND cl.id::text=v->>'line_id'
 AND cl.service_code=v->>'sku' AND cl.description=v->>'description' AND cl.quantity::text=v->>'quantity'
 AND cl.unit_price_cents::text=v->>'unit_price_cents' AND cl.total_cents::text=v->>'total_cents'));`,
 `CREATE VIEW oa_private.registered_iv_appointment_source WITH (security_barrier=true) AS
 SELECT f.organization_id,f.member_id,f.is_guest,a.id AS appointment_id,a.contact_id,a.service_code,a.status,a.assigned_to,a.requested_at,
 r.id AS reservation_id,r.provider_id,r.status AS reservation_status,r.starts_at,r.ends_at,
 h.member_id AS arrival_member_id,h.scan_id,h.recorded_at AS arrival_recorded_at,h.recorded_by AS arrival_recorded_by,
 s.member_id AS scan_member_id,s.scanned_at
 FROM oa_private.appointment_requests f
 JOIN public.oa_appointments a ON a.organization_id=f.organization_id AND a.id=f.appointment_id
 JOIN public.oa_resource_reservations r ON r.organization_id=a.organization_id AND r.appointment_id=a.id
 JOIN oa_private.appointment_arrivals h ON h.organization_id=f.organization_id AND h.appointment_id=f.appointment_id AND h.member_id=f.member_id
 JOIN oa_private.checkin_scans s ON s.organization_id=h.organization_id AND s.member_id=h.member_id AND s.id=h.scan_id
 WHERE f.organization_id=${org} AND NOT f.is_guest;`,
 `CREATE VIEW oa_private.registered_iv_clinicians WITH (security_barrier=true) AS
 SELECT tm.organization_id,tm.user_id FROM public.oa_team_members tm JOIN oa_private.workforce_identities w ON w.id=tm.user_id
 WHERE tm.organization_id=${org} AND tm.role='clinician' AND tm.active AND w.active;`,
 // Fixed clinic, no raw source grants; lock the same domain keys before a fresh read.
 `CREATE FUNCTION oa_private.lock_registered_iv_sources(p_member uuid,p_order uuid,p_appointment uuid,p_clinician uuid) RETURNS text
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $iv$
 DECLARE invoice uuid; clinic constant uuid:=${org};
 BEGIN
 IF current_database()<>'${database}' THEN RAISE EXCEPTION 'Disposable IV review required'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-hosted-schedule:'||clinic::text,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-hosted-checkin:'||clinic::text||':'||p_member::text,0));
 PERFORM 1 FROM public.oa_team_members tm JOIN oa_private.workforce_identities w ON w.id=tm.user_id
 WHERE tm.organization_id=clinic AND tm.user_id=p_clinician AND tm.role='clinician' AND tm.active AND w.active FOR SHARE OF tm,w;
 IF NOT FOUND THEN RETURN 'forbidden'; END IF;
 PERFORM 1 FROM oa_private.member_business_links l JOIN orange_app.members m ON m.id=l.member_id
 WHERE l.organization_id=clinic AND l.member_id=p_member AND l.active AND m.status='active' FOR SHARE OF l,m;
 IF NOT FOUND THEN RETURN 'unavailable'; END IF;
 SELECT invoice_id INTO invoice FROM oa_private.registered_iv_order_source WHERE organization_id=clinic AND member_id=p_member AND evidence_id=p_order;
 IF NOT FOUND THEN RETURN 'unavailable'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-manual-invoice-review:'||clinic::text||':'||invoice::text,0));
 PERFORM 1 FROM public.oa_invoices i JOIN public.oa_idempotency_keys k ON k.organization_id=i.organization_id AND k.id=p_order
 WHERE i.organization_id=clinic AND i.id=invoice FOR SHARE OF i,k;
 IF NOT FOUND THEN RETURN 'unavailable'; END IF;
 PERFORM 1 FROM oa_private.appointment_requests f
 JOIN public.oa_appointments a ON a.organization_id=f.organization_id AND a.id=f.appointment_id
 JOIN public.oa_resource_reservations r ON r.organization_id=a.organization_id AND r.appointment_id=a.id
 JOIN oa_private.appointment_arrivals h ON h.organization_id=f.organization_id AND h.appointment_id=f.appointment_id AND h.member_id=f.member_id
 JOIN oa_private.checkin_scans s ON s.organization_id=h.organization_id AND s.member_id=h.member_id AND s.id=h.scan_id
 WHERE f.organization_id=clinic AND f.member_id=p_member AND f.appointment_id=p_appointment AND NOT f.is_guest
 AND a.assigned_to=p_clinician AND r.provider_id=p_clinician FOR SHARE OF f,a,r,h,s;
 IF NOT FOUND THEN RETURN 'unavailable'; END IF;
 RETURN 'ok';
 END $iv$;`,
 `CREATE TABLE oa_private.registered_iv_reviews (
 organization_id uuid NOT NULL CHECK(organization_id=${org}),
 review_id uuid NOT NULL,member_id uuid NOT NULL,order_id uuid NOT NULL,line_id uuid NOT NULL,appointment_id uuid NOT NULL,clinician_id uuid NOT NULL,
 evidence_digest text NOT NULL CHECK(evidence_digest ~ '^[a-f0-9]{64}$'),review_json jsonb NOT NULL,
 PRIMARY KEY(organization_id,review_id),UNIQUE(organization_id,order_id),UNIQUE(organization_id,appointment_id),UNIQUE(organization_id,review_id,evidence_digest),
 FOREIGN KEY(organization_id,member_id) REFERENCES oa_private.member_business_links(organization_id,member_id),
 FOREIGN KEY(organization_id,appointment_id) REFERENCES oa_private.appointment_arrivals(organization_id,appointment_id),
 FOREIGN KEY(organization_id,clinician_id) REFERENCES public.oa_team_members(organization_id,user_id),
 FOREIGN KEY(order_id) REFERENCES public.oa_idempotency_keys(id),FOREIGN KEY(line_id) REFERENCES public.oa_invoice_lines(id),
 CHECK((jsonb_typeof(review_json)='object' AND review_json->>'organization_id'=organization_id::text
 AND review_json->>'review_id'=review_id::text AND review_json->>'member_id'=member_id::text AND review_json->>'order_id'=order_id::text AND review_json->>'line_id'=line_id::text
 AND review_json->>'appointment_id'=appointment_id::text AND review_json->>'clinician_id'=clinician_id::text AND review_json->>'evidence_digest'=evidence_digest
 AND review_json->>'status'='clinician_review_recorded' AND review_json->>'mode'='synthetic_test'
 AND review_json->>'clinical_clearance'='not_granted' AND review_json->>'redemption'='disabled' AND review_json->>'payment_execution'='disabled') IS TRUE)
 );`,
 `CREATE TABLE oa_private.registered_iv_completions (
 organization_id uuid NOT NULL CHECK(organization_id=${org}),review_id uuid NOT NULL,evidence_digest text NOT NULL,completion_json jsonb NOT NULL,
 PRIMARY KEY(organization_id,review_id),
 FOREIGN KEY(organization_id,review_id,evidence_digest) REFERENCES oa_private.registered_iv_reviews(organization_id,review_id,evidence_digest),
 CHECK((jsonb_typeof(completion_json)='object' AND completion_json->>'organization_id'=organization_id::text AND completion_json->>'review_id'=review_id::text
 AND completion_json->>'evidence_digest'=evidence_digest AND completion_json->>'status'='completed_test' AND completion_json->>'mode'='synthetic_test'
 AND completion_json->>'clinical_clearance'='not_granted' AND completion_json->>'redemption'='disabled' AND completion_json->>'payment_execution'='disabled') IS TRUE)
 );`,
 `REVOKE ALL ON oa_private.registered_iv_order_source,oa_private.registered_iv_appointment_source,oa_private.registered_iv_clinicians,oa_private.registered_iv_reviews,oa_private.registered_iv_completions FROM PUBLIC,anon,authenticated;`,
 `REVOKE ALL ON FUNCTION oa_private.lock_registered_iv_sources(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;`,
 `GRANT USAGE ON SCHEMA oa_private TO ${role};`,
 `GRANT SELECT ON oa_private.registered_iv_order_source,oa_private.registered_iv_appointment_source,oa_private.registered_iv_clinicians TO ${role};`,
 `GRANT EXECUTE ON FUNCTION oa_private.lock_registered_iv_sources(uuid,uuid,uuid,uuid) TO ${role};`,
 ...['registered_iv_reviews','registered_iv_completions'].flatMap(t=>[
 `ALTER TABLE oa_private.${t} ENABLE ROW LEVEL SECURITY;`,
 `CREATE POLICY iv_review_read ON oa_private.${t} FOR SELECT TO ${role} USING(organization_id=${org});`,
 `CREATE POLICY iv_review_append ON oa_private.${t} FOR INSERT TO ${role} WITH CHECK(organization_id=${org});`,
 `GRANT SELECT,INSERT ON oa_private.${t} TO ${role};`
 ])
 ];
}
