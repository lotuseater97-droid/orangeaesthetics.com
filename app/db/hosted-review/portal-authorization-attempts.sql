-- REVIEW CANDIDATE: first fresh hosted authorization-transaction migration.
-- Apply atomically in a dedicated disposable rehearsal only until actual staging approval.
-- No account creation, login token issuance, passwords, secrets, provider setup or seeds.
-- This store does not implement cryptography or authorize deployment.
CREATE SCHEMA oa_portal_auth;
REVOKE ALL ON SCHEMA oa_portal_auth FROM PUBLIC;
CREATE TABLE oa_portal_auth.runtime_scope (
 login_name name PRIMARY KEY,
 organization_id uuid NOT NULL REFERENCES public.oa_organizations(id)
);
CREATE TABLE oa_portal_auth.authorization_attempts (
 organization_id uuid NOT NULL REFERENCES public.oa_organizations(id),
 state_hash bytea NOT NULL CHECK(octet_length(state_hash)=32),
 binding_hash bytea NOT NULL CHECK(octet_length(binding_hash)=32),
 nonce_hash bytea NOT NULL CHECK(octet_length(nonce_hash)=32),
 context_hash bytea NOT NULL CHECK(octet_length(context_hash)=32),
 pkce_ciphertext bytea CHECK(octet_length(pkce_ciphertext) BETWEEN 32 AND 4096),
 created_at timestamptz NOT NULL CHECK(isfinite(created_at)),
 expires_at timestamptz NOT NULL CHECK(isfinite(expires_at) AND expires_at>created_at AND expires_at<=created_at+interval '10 minutes'),
 consumed_at timestamptz CHECK(consumed_at IS NULL OR (consumed_at>=created_at AND consumed_at<expires_at)),
 CHECK((consumed_at IS NULL AND pkce_ciphertext IS NOT NULL) OR (consumed_at IS NOT NULL AND pkce_ciphertext IS NULL)),
 PRIMARY KEY(organization_id,state_hash)
);
CREATE INDEX oa_authorization_attempt_expiry ON oa_portal_auth.authorization_attempts(organization_id,expires_at);
ALTER TABLE oa_portal_auth.runtime_scope ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_portal_auth.authorization_attempts ENABLE ROW LEVEL SECURITY;

-- The migration owner alone owns these routines and tables. The restricted
-- authenticated SQL login, not a request parameter or current_user (the definer),
-- determines the fixed organization. No runtime role gets direct table access.
CREATE FUNCTION oa_portal_auth.issue_authorization_attempt(
 p_state_hash bytea,p_binding_hash bytea,p_nonce_hash bytea,p_context_hash bytea,
 p_pkce_ciphertext bytea,p_lifetime_seconds integer
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $attempt$
DECLARE v_org uuid; v_now timestamptz; v_rows integer;
BEGIN
 SELECT s.organization_id INTO v_org FROM oa_portal_auth.runtime_scope s WHERE s.login_name=session_user;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Authorization service login not permitted'; END IF;
 IF octet_length(p_state_hash) IS DISTINCT FROM 32 OR octet_length(p_binding_hash) IS DISTINCT FROM 32
 OR octet_length(p_nonce_hash) IS DISTINCT FROM 32 OR octet_length(p_context_hash) IS DISTINCT FROM 32
 OR p_pkce_ciphertext IS NULL OR octet_length(p_pkce_ciphertext) NOT BETWEEN 32 AND 4096
 OR p_lifetime_seconds IS NULL OR p_lifetime_seconds NOT BETWEEN 1 AND 600
 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid authorization attempt'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-portal-auth-attempts:'||v_org::text,0));
 v_now:=clock_timestamp();
 -- Expired attempts contain no usable state. Retain consumed tombstones only
 -- until their original expiration; this is transient protocol state, not a business ledger.
 DELETE FROM oa_portal_auth.authorization_attempts a WHERE a.organization_id=v_org AND a.expires_at<=v_now;
 IF (SELECT count(*) FROM oa_portal_auth.authorization_attempts a WHERE a.organization_id=v_org)>=128 THEN RETURN false; END IF;
 INSERT INTO oa_portal_auth.authorization_attempts(organization_id,state_hash,binding_hash,nonce_hash,context_hash,pkce_ciphertext,created_at,expires_at)
 VALUES(v_org,p_state_hash,p_binding_hash,p_nonce_hash,p_context_hash,p_pkce_ciphertext,v_now,v_now+make_interval(secs=>p_lifetime_seconds))
 ON CONFLICT(organization_id,state_hash) DO NOTHING;
 GET DIAGNOSTICS v_rows=ROW_COUNT;
 RETURN v_rows=1;
END
$attempt$;

CREATE FUNCTION oa_portal_auth.consume_authorization_attempt(p_state_hash bytea,p_binding_hash bytea,p_context_hash bytea)
RETURNS TABLE(nonce_hash bytea,pkce_ciphertext bytea,created_at timestamptz,expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $attempt$
DECLARE v_org uuid; v_now timestamptz; v_attempt oa_portal_auth.authorization_attempts%ROWTYPE;
BEGIN
 SELECT s.organization_id INTO v_org FROM oa_portal_auth.runtime_scope s WHERE s.login_name=session_user;
 IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Authorization service login not permitted'; END IF;
 IF octet_length(p_state_hash) IS DISTINCT FROM 32 OR octet_length(p_binding_hash) IS DISTINCT FROM 32
 OR octet_length(p_context_hash) IS DISTINCT FROM 32
 THEN RAISE EXCEPTION USING ERRCODE='22023',MESSAGE='Invalid authorization attempt'; END IF;
 SELECT a.* INTO v_attempt FROM oa_portal_auth.authorization_attempts a
 WHERE a.organization_id=v_org AND a.state_hash=p_state_hash AND a.binding_hash=p_binding_hash AND a.context_hash=p_context_hash
 FOR UPDATE;
 IF NOT FOUND THEN RETURN; END IF;
 v_now:=clock_timestamp();
 IF v_attempt.expires_at<=v_now THEN
  DELETE FROM oa_portal_auth.authorization_attempts a WHERE a.organization_id=v_org AND a.state_hash=p_state_hash;
  RETURN;
 END IF;
 IF v_attempt.consumed_at IS NOT NULL THEN RETURN; END IF;
 UPDATE oa_portal_auth.authorization_attempts a SET consumed_at=v_now,pkce_ciphertext=NULL
 WHERE a.organization_id=v_org AND a.state_hash=p_state_hash;
 RETURN QUERY SELECT v_attempt.nonce_hash,v_attempt.pkce_ciphertext,v_attempt.created_at,v_attempt.expires_at;
END
$attempt$;
REVOKE ALL ON ALL TABLES IN SCHEMA oa_portal_auth FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA oa_portal_auth FROM PUBLIC;
DO $review$ DECLARE r text; BEGIN
 FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
  EXECUTE format('REVOKE ALL ON SCHEMA oa_portal_auth FROM %I',r);
  EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA oa_portal_auth FROM %I',r);
  EXECUTE format('REVOKE ALL ON ALL FUNCTIONS IN SCHEMA oa_portal_auth FROM %I',r);
 END LOOP;
END $review$;
