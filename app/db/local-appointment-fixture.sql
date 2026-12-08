-- Disposable administrative booking metadata, not a production migration.
-- Actual appointment and resource reservation records use the existing staging tables.
CREATE TABLE IF NOT EXISTS oa_private.fixture_appointment_requests (
 organization_id uuid NOT NULL,
 appointment_id uuid NOT NULL,
 member_id uuid NOT NULL REFERENCES oa_private.fixture_member_accounts(id),
 request_id uuid NOT NULL,
 PRIMARY KEY(organization_id,appointment_id),
 UNIQUE(member_id,request_id),
 FOREIGN KEY(organization_id,appointment_id) REFERENCES public.oa_appointments(organization_id,id)
);
CREATE TABLE IF NOT EXISTS oa_private.fixture_appointment_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL,
 appointment_id uuid NOT NULL,
 actor_id uuid NOT NULL,
 actor_type text NOT NULL CHECK(actor_type IN ('member','staff')),
 from_status text,
 to_status text NOT NULL CHECK(to_status IN ('requested','under_review','confirmed','declined','cancelled')),
 occurred_at timestamptz NOT NULL,
 FOREIGN KEY(organization_id,appointment_id) REFERENCES oa_private.fixture_appointment_requests(organization_id,appointment_id)
);
ALTER TABLE oa_private.fixture_appointment_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_appointment_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_appointment_requests,oa_private.fixture_appointment_events FROM PUBLIC,anon,authenticated;
