-- REVIEW CANDIDATE: canonical administrative scheduling and arrival evidence.
-- No real roster, rooms, credential issuance, clinical authorization or seed records.
CREATE TABLE oa_private.schedule_actions (
 organization_id uuid NOT NULL,
 request_id uuid NOT NULL,
 actor_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('appointment_reschedule','appointment_handoff')),
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 result jsonb NOT NULL CHECK(jsonb_typeof(result)='object'),
 appointment_id uuid GENERATED ALWAYS AS ((result->>'id')::uuid) STORED NOT NULL,
 evidence jsonb NOT NULL CHECK(jsonb_typeof(evidence)='object'),
 recorded_at timestamptz NOT NULL,
 PRIMARY KEY(organization_id,request_id),
 FOREIGN KEY(organization_id,appointment_id) REFERENCES oa_private.appointment_requests(organization_id,appointment_id),
 FOREIGN KEY(organization_id,actor_id) REFERENCES public.oa_team_members(organization_id,user_id)
);
CREATE INDEX oa_schedule_action_appointment_idx ON oa_private.schedule_actions(organization_id,appointment_id,kind,recorded_at);
-- QR provenance is intentionally not writable by the schedule runtime.
-- Approved session-bound QR issuance and consumption must be connected separately.
CREATE TABLE oa_private.checkin_credentials (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL,
 member_id uuid NOT NULL,
 token_hash text NOT NULL UNIQUE CHECK(token_hash ~ '^[a-f0-9]{64}$'),
 session_hash bytea NOT NULL CHECK(octet_length(session_hash)=32),
 issued_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL CHECK(expires_at>issued_at AND expires_at<=issued_at+interval '60 seconds'),
 revoked_at timestamptz,
 consumed_at timestamptz,
 CHECK(revoked_at IS NULL OR consumed_at IS NULL),
 CHECK(consumed_at IS NULL OR (consumed_at>=issued_at AND consumed_at<expires_at)),
 UNIQUE(organization_id,member_id,id),
 FOREIGN KEY(organization_id,member_id) REFERENCES oa_private.member_business_links(organization_id,member_id)
);
CREATE TABLE oa_private.checkin_scans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL,
 member_id uuid NOT NULL,
 credential_id uuid NOT NULL UNIQUE,
 scanned_by uuid NOT NULL,
 scanned_at timestamptz NOT NULL,
 UNIQUE(organization_id,member_id,id),
 FOREIGN KEY(organization_id,member_id,credential_id) REFERENCES oa_private.checkin_credentials(organization_id,member_id,id),
 FOREIGN KEY(organization_id,scanned_by) REFERENCES public.oa_team_members(organization_id,user_id)
);
CREATE INDEX oa_hosted_scan_day_idx ON oa_private.checkin_scans(organization_id,scanned_at);
CREATE TABLE oa_private.appointment_arrivals (
 organization_id uuid NOT NULL,
 appointment_id uuid NOT NULL,
 member_id uuid,
 scan_id uuid UNIQUE,
 is_guest boolean GENERATED ALWAYS AS (member_id IS NULL) STORED,
 recorded_by uuid NOT NULL,
 recorded_at timestamptz NOT NULL,
 CHECK((member_id IS NULL AND scan_id IS NULL) OR (member_id IS NOT NULL AND scan_id IS NOT NULL)),
 PRIMARY KEY(organization_id,appointment_id),
 FOREIGN KEY(organization_id,appointment_id,is_guest) REFERENCES oa_private.appointment_requests(organization_id,appointment_id,is_guest),
 FOREIGN KEY(organization_id,appointment_id,member_id) REFERENCES oa_private.appointment_requests(organization_id,appointment_id,member_id),
 FOREIGN KEY(organization_id,member_id,scan_id) REFERENCES oa_private.checkin_scans(organization_id,member_id,id),
 FOREIGN KEY(organization_id,recorded_by) REFERENCES public.oa_team_members(organization_id,user_id)
);
DO $review$
DECLARE t text; r text;
BEGIN
 FOREACH t IN ARRAY ARRAY['schedule_actions','checkin_credentials','checkin_scans','appointment_arrivals'] LOOP
  EXECUTE format('ALTER TABLE oa_private.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON oa_private.%I FROM PUBLIC',t);
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
   EXECUTE format('REVOKE ALL ON oa_private.%I FROM %I',t,r);
  END LOOP;
 END LOOP;
END
$review$;
