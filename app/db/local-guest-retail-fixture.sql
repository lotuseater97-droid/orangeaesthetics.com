-- Disposable checkout contacts, not actual customers, orders or marketing authorizations.
CREATE TABLE IF NOT EXISTS oa_private.fixture_guest_retail_drafts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL,
 request_id uuid NOT NULL,
 request_hash text NOT NULL CHECK(request_hash ~ '^[a-f0-9]{64}$'),
 first_name text NOT NULL CHECK(first_name='Demo'),
 last_name text NOT NULL CHECK(last_name ~ '^Customer [A-Za-z0-9-]{1,32}$'),
 email text NOT NULL CHECK(email ~ '^demo-[a-z0-9-]{3,48}@example[.]invalid$'),
 items jsonb NOT NULL CHECK(jsonb_typeof(items)='array' AND jsonb_array_length(items) BETWEEN 1 AND 13),
 subtotal_cents integer NOT NULL CHECK(subtotal_cents>0),
 created_at timestamptz NOT NULL,
 UNIQUE(organization_id,request_id),
 UNIQUE(organization_id,id)
);
CREATE TABLE IF NOT EXISTS oa_private.fixture_guest_email_preferences (
 organization_id uuid NOT NULL,
 draft_id uuid NOT NULL,
 requested boolean NOT NULL,
 disclosure_version text NOT NULL CHECK(disclosure_version='guest-email-demo-v1'),
 recorded_at timestamptz NOT NULL,
 PRIMARY KEY(organization_id,draft_id),
 FOREIGN KEY(organization_id,draft_id) REFERENCES oa_private.fixture_guest_retail_drafts(organization_id,id)
);
CREATE TABLE IF NOT EXISTS oa_private.fixture_guest_email_suppressions (
 organization_id uuid NOT NULL,
 email text NOT NULL,
 recorded_by uuid NOT NULL,
 recorded_at timestamptz NOT NULL,
 PRIMARY KEY(organization_id,email)
);
ALTER TABLE oa_private.fixture_guest_retail_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_guest_email_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_guest_email_suppressions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_guest_retail_drafts,oa_private.fixture_guest_email_preferences,oa_private.fixture_guest_email_suppressions FROM PUBLIC,anon,authenticated;
