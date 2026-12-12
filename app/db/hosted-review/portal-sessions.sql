-- REVIEW CANDIDATE: durable private portal sessions. Fresh installation after
-- portal-authorization-attempts.sql and the existing business check-in schema.
-- This is NOT an identity verifier: only the reviewed server-side OIDC adapter
-- may supply previously verified issuer, subject, credential expiry and sid digest.
-- Ciphertext here is an opaque envelope; AEAD and keys belong to that adapter.
-- Never apply this candidate to a hosted database without separate approval.
CREATE TABLE oa_portal_auth.portal_sessions (
 organization_id uuid NOT NULL REFERENCES public.oa_organizations(id),
 session_hash bytea NOT NULL CHECK(octet_length(session_hash)=32),
 context_hash bytea NOT NULL CHECK(octet_length(context_hash)=32),
 identity_kind text NOT NULL CHECK(identity_kind IN ('workforce','member')),
 principal_id uuid NOT NULL,
 identity_issuer text NOT NULL CHECK(length(identity_issuer) BETWEEN 1 AND 512),
 identity_subject text NOT NULL CHECK(length(identity_subject) BETWEEN 1 AND 255),
 role_at_login text NOT NULL,
 member_session_hash bytea,
 token_ciphertext bytea CHECK(octet_length(token_ciphertext) BETWEEN 32 AND 16384),
 created_at timestamptz NOT NULL CHECK(isfinite(created_at)),
 last_seen_at timestamptz NOT NULL,
 idle_seconds integer NOT NULL CHECK(idle_seconds BETWEEN 1 AND 1800),
 expires_at timestamptz NOT NULL CHECK(isfinite(expires_at) AND expires_at>created_at AND expires_at<=created_at+interval '8 hours'),
 revoked_at timestamptz CHECK(revoked_at IS NULL OR (isfinite(revoked_at) AND revoked_at>=created_at)),
 revocation_reason text CHECK(revocation_reason IN ('logout','rotation','expired','identity_changed','member_session_invalid')),
 CHECK(last_seen_at>=created_at AND last_seen_at<expires_at),
 CHECK((revoked_at IS NULL AND revocation_reason IS NULL AND token_ciphertext IS NOT NULL) OR
       (revoked_at IS NOT NULL AND revocation_reason IS NOT NULL AND token_ciphertext IS NULL)),
 CHECK((identity_kind='member' AND role_at_login='member' AND member_session_hash IS NOT NULL AND octet_length(member_session_hash)=32
        AND expires_at<=created_at+make_interval(secs=>idle_seconds))
    OR (identity_kind='workforce' AND role_at_login IN ('owner','manager','clinician','ma','receptionist') AND member_session_hash IS NULL)),
 PRIMARY KEY(organization_id,session_hash)
);
CREATE UNIQUE INDEX oa_portal_single_active_session ON oa_portal_auth.portal_sessions(organization_id,identity_kind,principal_id) WHERE revoked_at IS NULL;
CREATE INDEX oa_portal_session_deadline ON oa_portal_auth.portal_sessions(organization_id,expires_at) WHERE revoked_at IS NULL;
ALTER TABLE oa_portal_auth.portal_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_portal_auth.portal_sessions FROM PUBLIC;

-- Private helper. No execute grant to the service login. Canonical database
-- mapping is the only role source; the calling adapter must verify the token.
CREATE FUNCTION oa_portal_auth.mapped_principal(p_org uuid,p_kind text,p_issuer text,p_subject text)
RETURNS TABLE(principal_id uuid,mapped_role text) LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $map$
 SELECT t.user_id,t.role FROM public.oa_team_members t JOIN oa_private.workforce_identities i ON i.id=t.user_id
 WHERE p_kind='workforce' AND t.organization_id=p_org AND i.issuer=p_issuer AND i.subject=p_subject AND t.active AND i.active
 UNION ALL
 SELECT l.member_id,'member'::text FROM oa_private.member_business_links l JOIN orange_app.members m ON m.id=l.member_id
 WHERE p_kind='member' AND l.organization_id=p_org AND l.issuer=p_issuer AND m.auth_subject=p_subject AND l.active AND m.status='active'
$map$;

-- Private helper. All service entrypoints hold the same per-clinic portal
-- advisory lock before calling this helper. Preserve the existing check-in
-- member lock order before touching canonical session or QR rows.
CREATE FUNCTION oa_portal_auth.retire_portal_session(p_org uuid,p_hash bytea,p_reason text,p_now timestamptz)
RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $retire$
DECLARE v_row oa_portal_auth.portal_sessions%ROWTYPE;
BEGIN
 SELECT s.* INTO v_row FROM oa_portal_auth.portal_sessions s WHERE s.organization_id=p_org AND s.session_hash=p_hash FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 IF v_row.revoked_at IS NOT NULL THEN RETURN true; END IF;
 IF v_row.identity_kind='member' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('oa-hosted-checkin:'||p_org::text||':'||v_row.principal_id::text,0));
  UPDATE oa_private.checkin_sessions c SET revoked_at=GREATEST(c.issued_at,p_now)
  WHERE c.organization_id=p_org AND c.member_id=v_row.principal_id AND c.session_hash=v_row.member_session_hash AND c.revoked_at IS NULL;
  UPDATE oa_private.checkin_credentials c SET revoked_at=GREATEST(c.issued_at,p_now)
  WHERE c.organization_id=p_org AND c.member_id=v_row.principal_id AND c.session_hash=v_row.member_session_hash AND c.revoked_at IS NULL AND c.consumed_at IS NULL;
 END IF;
 UPDATE oa_portal_auth.portal_sessions s SET revoked_at=GREATEST(s.created_at,p_now),revocation_reason=p_reason,token_ciphertext=NULL
 WHERE s.organization_id=p_org AND s.session_hash=p_hash;
 RETURN true;
END
$retire$;

CREATE FUNCTION oa_portal_auth.create_portal_session(
 p_session_hash bytea,p_context_hash bytea,p_kind text,p_issuer text,p_subject text,
 p_token_expires_at timestamptz,p_member_session_hash bytea,p_token_ciphertext bytea,p_idle_seconds integer
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $create$
DECLARE v_org uuid; v_now timestamptz; v_exp timestamptz; v_id uuid; v_role text; v_old bytea;
BEGIN
 SELECT s.organization_id INTO v_org FROM oa_portal_auth.runtime_scope s WHERE s.login_name=session_user;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Portal session service login not permitted'; END IF;
 IF octet_length(p_session_hash) IS DISTINCT FROM 32 OR octet_length(p_context_hash) IS DISTINCT FROM 32
 OR p_kind IS NULL OR p_kind NOT IN ('workforce','member')
 OR p_issuer IS NULL OR length(p_issuer) NOT BETWEEN 1 AND 512 OR p_subject IS NULL OR length(p_subject) NOT BETWEEN 1 AND 255
 OR p_token_expires_at IS NULL OR NOT isfinite(p_token_expires_at)
 OR p_idle_seconds IS NULL OR p_idle_seconds NOT BETWEEN 1 AND 1800
 OR p_token_ciphertext IS NULL OR octet_length(p_token_ciphertext) NOT BETWEEN 32 AND 16384
 OR (p_kind='member' AND octet_length(p_member_session_hash) IS DISTINCT FROM 32)
 OR (p_kind='workforce' AND p_member_session_hash IS NOT NULL)
 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid portal session'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-portal-sessions:'||v_org::text,0));
 SELECT m.principal_id,m.mapped_role INTO v_id,v_role FROM oa_portal_auth.mapped_principal(v_org,p_kind,p_issuer,p_subject) m;
 IF NOT FOUND THEN RETURN false; END IF;
 IF p_kind='member' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('oa-hosted-checkin:'||v_org::text||':'||v_id::text,0));
  -- A consumed/revoked/reused provider member sid is never resurrected.
  IF EXISTS(SELECT 1 FROM oa_private.checkin_sessions c WHERE c.organization_id=v_org AND c.member_id=v_id AND c.session_hash=p_member_session_hash) THEN RETURN false; END IF;
 END IF;
 v_now:=clock_timestamp();
 IF p_token_expires_at<=v_now OR EXISTS(SELECT 1 FROM oa_portal_auth.portal_sessions s WHERE s.organization_id=v_org AND s.session_hash=p_session_hash) THEN RETURN false; END IF;
 v_exp:=LEAST(p_token_expires_at,v_now+interval '8 hours');
 -- Canonical check-in session expiry is deliberately non-extendable.
 -- Initial member sessions are hard-capped by the configured idle interval;
 -- a fresh provider sid and fresh authentication are required to renew.
 IF p_kind='member' THEN v_exp:=LEAST(v_exp,v_now+make_interval(secs=>p_idle_seconds)); END IF;
 FOR v_old IN SELECT s.session_hash FROM oa_portal_auth.portal_sessions s
 WHERE s.organization_id=v_org AND s.identity_kind=p_kind AND s.principal_id=v_id AND s.revoked_at IS NULL LOOP
  PERFORM oa_portal_auth.retire_portal_session(v_org,v_old,'rotation',v_now);
 END LOOP;
 IF p_kind='member' THEN
  INSERT INTO oa_private.checkin_sessions(organization_id,member_id,session_hash,issued_at,expires_at)
  VALUES(v_org,v_id,p_member_session_hash,v_now,v_exp);
 END IF;
 INSERT INTO oa_portal_auth.portal_sessions(organization_id,session_hash,context_hash,identity_kind,principal_id,identity_issuer,identity_subject,role_at_login,member_session_hash,token_ciphertext,created_at,last_seen_at,idle_seconds,expires_at)
 VALUES(v_org,p_session_hash,p_context_hash,p_kind,v_id,p_issuer,p_subject,v_role,p_member_session_hash,p_token_ciphertext,v_now,v_now,p_idle_seconds,v_exp);
 RETURN true;
END
$create$;

CREATE FUNCTION oa_portal_auth.resolve_portal_session(p_session_hash bytea,p_context_hash bytea)
RETURNS TABLE(identity_kind text,principal_id uuid,identity_issuer text,identity_subject text,mapped_role text,member_session_hash bytea,token_ciphertext bytea,expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $resolve$
DECLARE v_org uuid; v_row oa_portal_auth.portal_sessions%ROWTYPE; v_now timestamptz; v_id uuid; v_role text;
BEGIN
 SELECT s.organization_id INTO v_org FROM oa_portal_auth.runtime_scope s WHERE s.login_name=session_user;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Portal session service login not permitted'; END IF;
 IF octet_length(p_session_hash) IS DISTINCT FROM 32 OR octet_length(p_context_hash) IS DISTINCT FROM 32 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid portal session'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-portal-sessions:'||v_org::text,0));
 SELECT s.* INTO v_row FROM oa_portal_auth.portal_sessions s
 WHERE s.organization_id=v_org AND s.session_hash=p_session_hash AND s.context_hash=p_context_hash FOR UPDATE;
 IF NOT FOUND OR v_row.revoked_at IS NOT NULL THEN RETURN; END IF;
 IF v_row.identity_kind='member' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended('oa-hosted-checkin:'||v_org::text||':'||v_row.principal_id::text,0));
 END IF;
 v_now:=clock_timestamp();
 IF v_now<v_row.last_seen_at OR v_now>=v_row.expires_at OR v_now>=v_row.last_seen_at+make_interval(secs=>v_row.idle_seconds) THEN
  PERFORM oa_portal_auth.retire_portal_session(v_org,p_session_hash,'expired',v_now);
  RETURN;
 END IF;
 SELECT m.principal_id,m.mapped_role INTO v_id,v_role
 FROM oa_portal_auth.mapped_principal(v_org,v_row.identity_kind,v_row.identity_issuer,v_row.identity_subject) m;
 IF v_id IS DISTINCT FROM v_row.principal_id OR v_role IS DISTINCT FROM v_row.role_at_login THEN
  PERFORM oa_portal_auth.retire_portal_session(v_org,p_session_hash,'identity_changed',v_now);
  RETURN;
 END IF;
 IF v_row.identity_kind='member' AND NOT EXISTS(
  SELECT 1 FROM oa_private.checkin_sessions c WHERE c.organization_id=v_org AND c.member_id=v_row.principal_id
  AND c.session_hash=v_row.member_session_hash AND c.revoked_at IS NULL AND c.issued_at<=v_now AND c.expires_at>v_now
 ) THEN
  PERFORM oa_portal_auth.retire_portal_session(v_org,p_session_hash,'member_session_invalid',v_now);
  RETURN;
 END IF;
 UPDATE oa_portal_auth.portal_sessions s SET last_seen_at=v_now WHERE s.organization_id=v_org AND s.session_hash=p_session_hash;
 RETURN QUERY SELECT v_row.identity_kind,v_row.principal_id,v_row.identity_issuer,v_row.identity_subject,v_role,v_row.member_session_hash,v_row.token_ciphertext,v_row.expires_at;
END
$resolve$;

CREATE FUNCTION oa_portal_auth.end_portal_session(p_session_hash bytea,p_context_hash bytea)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $end$
DECLARE v_org uuid;
BEGIN
 SELECT s.organization_id INTO v_org FROM oa_portal_auth.runtime_scope s WHERE s.login_name=session_user;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Portal session service login not permitted'; END IF;
 IF octet_length(p_session_hash) IS DISTINCT FROM 32 OR octet_length(p_context_hash) IS DISTINCT FROM 32 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid portal session'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-portal-sessions:'||v_org::text,0));
 IF NOT EXISTS(SELECT 1 FROM oa_portal_auth.portal_sessions s WHERE s.organization_id=v_org AND s.session_hash=p_session_hash AND s.context_hash=p_context_hash) THEN RETURN false; END IF;
 RETURN oa_portal_auth.retire_portal_session(v_org,p_session_hash,'logout',clock_timestamp());
END
$end$;

-- Revoke only the new functions, preserving the preceding migration's explicit
-- ACLs. Installation must occur before granting the combined fresh-login plan.
REVOKE ALL ON FUNCTION oa_portal_auth.mapped_principal(uuid,text,text,text),oa_portal_auth.retire_portal_session(uuid,bytea,text,timestamptz),oa_portal_auth.create_portal_session(bytea,bytea,text,text,text,timestamptz,bytea,bytea,integer),oa_portal_auth.resolve_portal_session(bytea,bytea),oa_portal_auth.end_portal_session(bytea,bytea) FROM PUBLIC;
DO $review$ DECLARE r text; BEGIN
 FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
  EXECUTE format('REVOKE ALL ON oa_portal_auth.portal_sessions FROM %I',r);
  EXECUTE format('REVOKE ALL ON FUNCTION oa_portal_auth.mapped_principal(uuid,text,text,text),oa_portal_auth.retire_portal_session(uuid,bytea,text,timestamptz),oa_portal_auth.create_portal_session(bytea,bytea,text,text,text,timestamptz,bytea,bytea,integer),oa_portal_auth.resolve_portal_session(bytea,bytea),oa_portal_auth.end_portal_session(bytea,bytea) FROM %I',r);
 END LOOP;
END $review$;
