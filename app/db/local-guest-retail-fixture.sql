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

-- Guest ownership extends the existing purchase and settlement tables; never create a member account.
ALTER TABLE oa_private.fixture_member_test_purchases
 ALTER COLUMN member_id DROP NOT NULL,
 ADD COLUMN IF NOT EXISTS guest_draft_id uuid REFERENCES oa_private.fixture_guest_retail_drafts(id),
 ADD COLUMN IF NOT EXISTS guest_token_hash text;
CREATE UNIQUE INDEX IF NOT EXISTS fixture_purchase_guest_draft_uq ON oa_private.fixture_member_test_purchases(guest_draft_id) WHERE guest_draft_id IS NOT NULL;
ALTER TABLE oa_private.fixture_commerce_invoice_links
 ALTER COLUMN member_id DROP NOT NULL,
 ADD COLUMN IF NOT EXISTS guest_draft_id uuid REFERENCES oa_private.fixture_guest_retail_drafts(id);
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fixture_purchase_party_ck' AND conrelid='oa_private.fixture_member_test_purchases'::regclass) THEN
  ALTER TABLE oa_private.fixture_member_test_purchases ADD CONSTRAINT fixture_purchase_party_ck CHECK (
   (member_id IS NOT NULL AND guest_draft_id IS NULL AND guest_token_hash IS NULL)
   OR (member_id IS NULL AND guest_draft_id IS NOT NULL AND guest_token_hash IS NOT NULL AND guest_token_hash ~ '^[a-f0-9]{64}$' AND stock_managed AND discount_cents=0 AND discount_plan IS NULL AND cart_revision=0)
  );
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='fixture_commerce_party_ck' AND conrelid='oa_private.fixture_commerce_invoice_links'::regclass) THEN
  ALTER TABLE oa_private.fixture_commerce_invoice_links ADD CONSTRAINT fixture_commerce_party_ck CHECK (
   (member_id IS NOT NULL AND guest_draft_id IS NULL)
   OR (member_id IS NULL AND guest_draft_id IS NOT NULL AND purchase_id IS NOT NULL AND membership_id IS NULL)
  );
 END IF;
END $$;

-- Explicit demo account order-history access, not a customer/identity merge or payment ledger.
CREATE TABLE IF NOT EXISTS oa_private.fixture_guest_purchase_claims (
 purchase_id uuid PRIMARY KEY REFERENCES oa_private.fixture_member_test_purchases(id),
 organization_id uuid NOT NULL,
 member_id uuid NOT NULL REFERENCES oa_private.fixture_member_accounts(id),
 claimed_at timestamptz NOT NULL,
 proof_method text NOT NULL CHECK(proof_method='authenticated_account_and_order_code')
);
ALTER TABLE oa_private.fixture_guest_purchase_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_guest_purchase_claims FROM PUBLIC,anon,authenticated;
