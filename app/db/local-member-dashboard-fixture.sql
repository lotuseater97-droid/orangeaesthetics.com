-- Disposable-only sample membership ledger. No application write/activation route.
-- Link invented accounts to existing staged business records, not a second invoice/appointment schema.
CREATE TABLE IF NOT EXISTS oa_private.fixture_member_contacts (
 member_id uuid PRIMARY KEY REFERENCES oa_private.fixture_member_accounts(id),
 organization_id uuid NOT NULL,
 contact_id uuid NOT NULL,
 UNIQUE(organization_id,contact_id),
 FOREIGN KEY(organization_id,contact_id) REFERENCES public.oa_contacts(organization_id,id)
);
CREATE TABLE IF NOT EXISTS oa_private.fixture_member_subscriptions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 member_id uuid NOT NULL REFERENCES oa_private.fixture_member_accounts(id),
 plan_code text NOT NULL CHECK(plan_code IN ('wellness','performance','elite')),
 state text NOT NULL CHECK(state IN ('trialing','active','past_due','paused','canceled','incomplete')),
 payment_verified boolean NOT NULL,
 period_start timestamptz NOT NULL,
 period_end timestamptz NOT NULL CHECK(period_end>period_start),
 UNIQUE(member_id,id)
);
CREATE TABLE IF NOT EXISTS oa_private.fixture_member_grants (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 member_id uuid NOT NULL,
 subscription_id uuid NOT NULL,
 quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 100),
 status text NOT NULL CHECK(status IN ('paid','pending','refunded')),
 valid_from timestamptz NOT NULL,
 expires_at timestamptz NOT NULL CHECK(expires_at>valid_from),
 UNIQUE(member_id,id),
 FOREIGN KEY(member_id,subscription_id) REFERENCES oa_private.fixture_member_subscriptions(member_id,id)
);
CREATE TABLE IF NOT EXISTS oa_private.fixture_member_redemptions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 member_id uuid NOT NULL,
 grant_id uuid NOT NULL,
 status text NOT NULL CHECK(status IN ('confirmed','reversed')),
 occurred_at timestamptz NOT NULL,
 FOREIGN KEY(member_id,grant_id) REFERENCES oa_private.fixture_member_grants(member_id,id)
);
ALTER TABLE oa_private.fixture_member_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_member_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_member_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_member_redemptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_member_contacts,oa_private.fixture_member_subscriptions,oa_private.fixture_member_grants,oa_private.fixture_member_redemptions FROM PUBLIC,anon,authenticated;


-- Explicit disposable signed membership test checkout. Never deploy.
CREATE TABLE IF NOT EXISTS oa_private.fixture_membership_checkouts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 member_id uuid NOT NULL REFERENCES oa_private.fixture_member_accounts(id),
 cart_revision integer NOT NULL CHECK(cart_revision>=0),
 invoice_ref text NOT NULL UNIQUE CHECK(invoice_ref ~ '^in_fixture_[a-f0-9]{32}$'),
 plan_code text NOT NULL CHECK(plan_code IN ('wellness','performance','elite')),
 amount_cents integer NOT NULL CHECK(amount_cents>0),
 credit_quantity integer NOT NULL CHECK(credit_quantity BETWEEN 1 AND 100),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','paid')),
 created_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL CHECK(expires_at>created_at),
 subscription_id uuid,
 grant_id uuid UNIQUE,
 period_start timestamptz,
 period_end timestamptz,
 UNIQUE(member_id,cart_revision),
 FOREIGN KEY(member_id,subscription_id) REFERENCES oa_private.fixture_member_subscriptions(member_id,id),
 FOREIGN KEY(member_id,grant_id) REFERENCES oa_private.fixture_member_grants(member_id,id),
 CHECK((state='pending' AND subscription_id IS NULL AND grant_id IS NULL AND period_start IS NULL AND period_end IS NULL)
 OR (state='paid' AND subscription_id IS NOT NULL AND grant_id IS NOT NULL AND period_start IS NOT NULL AND period_end IS NOT NULL AND period_end>period_start))
);
CREATE TABLE IF NOT EXISTS oa_private.fixture_membership_payment_events (
 event_id text PRIMARY KEY CHECK(event_id ~ '^evt_fixture_[a-f0-9]{32}$'),
 checkout_id uuid NOT NULL REFERENCES oa_private.fixture_membership_checkouts(id),
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 recorded_at timestamptz NOT NULL
);
ALTER TABLE oa_private.fixture_membership_checkouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_membership_payment_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_membership_checkouts,oa_private.fixture_membership_payment_events FROM PUBLIC,anon,authenticated;
