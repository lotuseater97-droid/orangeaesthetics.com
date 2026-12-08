-- Disposable member draft carts. No order, payment or clinical authorization.
CREATE TABLE IF NOT EXISTS oa_private.fixture_member_carts (
 member_id uuid PRIMARY KEY REFERENCES oa_private.fixture_member_accounts(id) ON DELETE CASCADE,
 revision integer NOT NULL DEFAULT 0 CHECK(revision>=0),
 items jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(items)='array' AND jsonb_array_length(items)<=15)
);
ALTER TABLE oa_private.fixture_member_carts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_member_carts FROM PUBLIC,anon,authenticated;
