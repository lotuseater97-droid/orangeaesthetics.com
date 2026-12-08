-- Disposable member check-in credential and scan evidence only.
-- Never deploy as a production identity, eligibility, clinical clearance or redemption system.
CREATE TABLE IF NOT EXISTS oa_private.fixture_checkin_credentials (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 member_id uuid NOT NULL REFERENCES oa_private.fixture_member_accounts(id),
 organization_id uuid NOT NULL,
 token_hash text NOT NULL UNIQUE CHECK(token_hash ~ '^[a-f0-9]{64}$'),
 session_hash bytea NOT NULL CHECK(octet_length(session_hash)=32),
 issued_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL CHECK(expires_at>issued_at AND expires_at<=issued_at+interval '60 seconds'),
 revoked_at timestamptz,
 consumed_at timestamptz,
 CHECK(revoked_at IS NULL OR consumed_at IS NULL),
 UNIQUE(organization_id,member_id,id)
);
CREATE INDEX IF NOT EXISTS fixture_checkin_member_idx ON oa_private.fixture_checkin_credentials(organization_id,member_id,issued_at);
CREATE TABLE IF NOT EXISTS oa_private.fixture_checkin_stations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL,
 token_hash text NOT NULL UNIQUE CHECK(token_hash ~ '^[a-f0-9]{64}$'),
 created_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL CHECK(expires_at>created_at AND expires_at<=created_at+interval '8 hours'),
 revoked_at timestamptz,
 UNIQUE(organization_id,id)
);
CREATE TABLE IF NOT EXISTS oa_private.fixture_checkin_scans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL,
 member_id uuid NOT NULL,
 credential_id uuid NOT NULL UNIQUE,
 scanned_by uuid NOT NULL,
 station_id uuid,
 scanned_at timestamptz NOT NULL,
 status text NOT NULL DEFAULT 'scanned' CHECK(status='scanned'),
 CHECK(station_id IS NULL OR station_id=scanned_by),
 FOREIGN KEY(organization_id,station_id) REFERENCES oa_private.fixture_checkin_stations(organization_id,id),
 FOREIGN KEY(organization_id,member_id,credential_id) REFERENCES oa_private.fixture_checkin_credentials(organization_id,member_id,id)
);
CREATE INDEX IF NOT EXISTS fixture_checkin_staff_idx ON oa_private.fixture_checkin_scans(organization_id,scanned_by,scanned_at);
ALTER TABLE oa_private.fixture_checkin_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_checkin_scans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_checkin_credentials,oa_private.fixture_checkin_scans FROM PUBLIC,anon,authenticated;

ALTER TABLE oa_private.fixture_checkin_stations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_checkin_stations FROM PUBLIC,anon,authenticated;
