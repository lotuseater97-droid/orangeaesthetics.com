-- REVIEW CANDIDATE: authoritative member-session binding for short-lived QR.
-- No identity provider setup, credentials, or seeds. Never invent historical sessions.
CREATE TABLE oa_private.checkin_sessions (
 organization_id uuid NOT NULL,
 member_id uuid NOT NULL,
 session_hash bytea NOT NULL CHECK(octet_length(session_hash)=32),
 issued_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL CHECK(expires_at>issued_at),
 revoked_at timestamptz CHECK(revoked_at IS NULL OR revoked_at>=issued_at),
 PRIMARY KEY(organization_id,member_id,session_hash),
 FOREIGN KEY(organization_id,member_id) REFERENCES oa_private.member_business_links(organization_id,member_id)
);
ALTER TABLE oa_private.checkin_credentials ADD CONSTRAINT oa_checkin_authoritative_session
 FOREIGN KEY(organization_id,member_id,session_hash)
 REFERENCES oa_private.checkin_sessions(organization_id,member_id,session_hash);
CREATE FUNCTION oa_private.retain_checkin_session() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $session$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Retain member session evidence'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-hosted-checkin:'||NEW.organization_id::text||':'||NEW.member_id::text,0));
 IF TG_OP='UPDATE' AND (NEW.organization_id IS DISTINCT FROM OLD.organization_id OR NEW.member_id IS DISTINCT FROM OLD.member_id OR NEW.session_hash IS DISTINCT FROM OLD.session_hash OR NEW.issued_at IS DISTINCT FROM OLD.issued_at OR NEW.expires_at>OLD.expires_at OR (OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at)) THEN
  RAISE EXCEPTION 'Session history cannot be replaced or reactivated';
 END IF;
 RETURN NEW;
END
$session$;
CREATE TRIGGER oa_checkin_session_retention BEFORE INSERT OR UPDATE OR DELETE ON oa_private.checkin_sessions
 FOR EACH ROW EXECUTE FUNCTION oa_private.retain_checkin_session();
ALTER TABLE oa_private.checkin_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.checkin_sessions FROM PUBLIC;
REVOKE ALL ON FUNCTION oa_private.retain_checkin_session() FROM PUBLIC;
DO $review$ DECLARE r text; BEGIN
 FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
  EXECUTE format('REVOKE ALL ON oa_private.checkin_sessions FROM %I',r);
  EXECUTE format('REVOKE ALL ON FUNCTION oa_private.retain_checkin_session() FROM %I',r);
 END LOOP;
END $review$;
CREATE INDEX oa_checkin_member_issuance_idx ON oa_private.checkin_credentials(organization_id,member_id,issued_at);
CREATE INDEX oa_checkin_staff_history_idx ON oa_private.checkin_scans(organization_id,scanned_by,scanned_at);
