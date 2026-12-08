-- Synthetic membership demonstration only. Never deploy as production authentication.
-- No real email, names, billing credentials, clinical data or active subscriptions.
CREATE TABLE IF NOT EXISTS oa_private.fixture_member_accounts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 username text NOT NULL UNIQUE CHECK(username ~ '^demo-[a-z0-9-]{3,30}$'),
 password_salt bytea NOT NULL CHECK(octet_length(password_salt)=16),
 password_hash bytea NOT NULL CHECK(octet_length(password_hash)=32),
 plan_interest text NOT NULL CHECK(plan_interest IN ('undecided','wellness','performance','elite')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS oa_private.fixture_member_sessions (
 member_id uuid PRIMARY KEY REFERENCES oa_private.fixture_member_accounts(id) ON DELETE CASCADE,
 token_hash bytea NOT NULL UNIQUE CHECK(octet_length(token_hash)=32),
 expires_at timestamptz NOT NULL
);
ALTER TABLE oa_private.fixture_member_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_member_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON SCHEMA oa_private FROM PUBLIC, anon, authenticated;
REVOKE ALL ON oa_private.fixture_member_accounts,oa_private.fixture_member_sessions FROM PUBLIC, anon, authenticated;
