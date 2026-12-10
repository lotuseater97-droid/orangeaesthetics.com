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
 status text NOT NULL CHECK(status IN ('paid','pending','review','refunded')),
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
 cart_revision integer CHECK(cart_revision>=0),
 payment_source text NOT NULL DEFAULT 'fixture' CHECK(payment_source IN ('fixture','stripe_test')),
 invoice_ref text NOT NULL UNIQUE CHECK(invoice_ref ~ '^in_fixture_[a-f0-9]{32}$'),
 plan_code text NOT NULL CHECK(plan_code IN ('wellness','performance','elite')),
 amount_cents integer NOT NULL CHECK(amount_cents>0),
 credit_quantity integer NOT NULL CHECK(credit_quantity BETWEEN 1 AND 100),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','paid','refunded','cancelled')),
 created_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL CHECK(expires_at>created_at),
 subscription_id uuid,
 grant_id uuid UNIQUE,
 period_start timestamptz,
 period_end timestamptz,
 UNIQUE(member_id,cart_revision),
 CHECK(cart_revision IS NOT NULL OR payment_source='stripe_test'),
 FOREIGN KEY(member_id,subscription_id) REFERENCES oa_private.fixture_member_subscriptions(member_id,id),
 FOREIGN KEY(member_id,grant_id) REFERENCES oa_private.fixture_member_grants(member_id,id),
 CHECK((state IN ('pending','cancelled') AND subscription_id IS NULL AND grant_id IS NULL AND period_start IS NULL AND period_end IS NULL)
 OR (state IN ('paid','refunded') AND subscription_id IS NOT NULL AND grant_id IS NOT NULL AND period_start IS NOT NULL AND period_end IS NOT NULL AND period_end>period_start))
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

-- Independent test clinical proof and append-only accounting evidence. No live treatment authority.
CREATE TABLE IF NOT EXISTS oa_private.fixture_credit_authorizations (
 id uuid PRIMARY KEY,
 member_id uuid NOT NULL REFERENCES oa_private.fixture_member_accounts(id),
 service_code text NOT NULL CHECK(service_code='iv_mini_plenish'),
 clinician_id uuid NOT NULL,
 created_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL CHECK(expires_at>created_at)
);
CREATE TABLE IF NOT EXISTS oa_private.fixture_credit_actions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 authorization_id uuid NOT NULL REFERENCES oa_private.fixture_credit_authorizations(id),
 redemption_id uuid NOT NULL REFERENCES oa_private.fixture_member_redemptions(id),
 kind text NOT NULL CHECK(kind IN ('redeem','reverse')),
 actor_id uuid NOT NULL,
 reason text NOT NULL CHECK(reason IN ('test_approved','duplicate_entry','test_correction')),
 occurred_at timestamptz NOT NULL,
 UNIQUE(authorization_id,kind),
 UNIQUE(redemption_id,kind),
 CHECK((kind='redeem' AND reason='test_approved') OR (kind='reverse' AND reason IN ('duplicate_entry','test_correction')))
);
CREATE TABLE IF NOT EXISTS oa_private.fixture_membership_refunds (
 checkout_id uuid PRIMARY KEY REFERENCES oa_private.fixture_membership_checkouts(id),
 event_id text NOT NULL UNIQUE REFERENCES oa_private.fixture_membership_payment_events(event_id),
 refund_ref text NOT NULL UNIQUE CHECK(refund_ref ~ '^re_fixture_[a-f0-9]{32}$'),
 amount_cents integer NOT NULL CHECK(amount_cents>0),
 consumed_credits integer NOT NULL CHECK(consumed_credits>=0),
 refunded_at timestamptz NOT NULL
);
ALTER TABLE oa_private.fixture_credit_authorizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_credit_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_membership_refunds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_credit_authorizations,oa_private.fixture_credit_actions,oa_private.fixture_membership_refunds FROM PUBLIC,anon,authenticated;

-- Separate one-time disposable purchases; reference prices, not production merchant orders.
CREATE TABLE IF NOT EXISTS oa_private.fixture_member_test_purchases (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 member_id uuid NOT NULL REFERENCES oa_private.fixture_member_accounts(id),
 cart_revision integer NOT NULL CHECK(cart_revision>=0),
 stock_managed boolean NOT NULL DEFAULT false,
 checkout_ref text NOT NULL UNIQUE CHECK(checkout_ref ~ '^cs_test_fixture_[a-f0-9]{32}$'),
 lines jsonb NOT NULL CHECK(jsonb_typeof(lines)='array' AND jsonb_array_length(lines) BETWEEN 1 AND 15),
 subtotal_cents integer NOT NULL CHECK(subtotal_cents>0),
 discount_cents integer NOT NULL CHECK(discount_cents>=0),
 amount_cents integer NOT NULL CHECK(amount_cents>0 AND amount_cents=subtotal_cents-discount_cents),
 discount_plan text CHECK(discount_plan IN ('wellness','performance','elite')),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','paid','refunded')),
 created_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL CHECK(expires_at>created_at),
 paid_at timestamptz,
 UNIQUE(member_id,cart_revision),
 CHECK((state='pending' AND paid_at IS NULL) OR (state IN ('paid','refunded') AND paid_at IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS oa_private.fixture_test_purchase_events (
 event_id text PRIMARY KEY CHECK(event_id ~ '^evt_fixture[a-f0-9]{32}$'),
 purchase_id uuid NOT NULL REFERENCES oa_private.fixture_member_test_purchases(id),
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 recorded_at timestamptz NOT NULL
);
ALTER TABLE oa_private.fixture_member_test_purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_test_purchase_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_member_test_purchases,oa_private.fixture_test_purchase_events FROM PUBLIC,anon,authenticated;

-- Incremental refunds, retained individually. Local simulated event records only.
CREATE TABLE IF NOT EXISTS oa_private.fixture_membership_incremental_refunds (
 refund_ref text PRIMARY KEY CHECK(refund_ref ~ '^re_fixture_[a-f0-9]{32}$'),
 checkout_id uuid NOT NULL REFERENCES oa_private.fixture_membership_checkouts(id),
 event_id text NOT NULL UNIQUE REFERENCES oa_private.fixture_membership_payment_events(event_id),
 amount_cents integer NOT NULL CHECK(amount_cents>0),
 consumed_credits integer NOT NULL CHECK(consumed_credits>=0),
 refunded_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS oa_private.fixture_test_purchase_refunds (
 refund_ref text PRIMARY KEY CHECK(refund_ref ~ '^re_fixture_[a-f0-9]{32}$'),
 purchase_id uuid NOT NULL REFERENCES oa_private.fixture_member_test_purchases(id),
 event_id text NOT NULL UNIQUE REFERENCES oa_private.fixture_test_purchase_events(event_id),
 amount_cents integer NOT NULL CHECK(amount_cents>0),
 refunded_at timestamptz NOT NULL
);
ALTER TABLE oa_private.fixture_membership_incremental_refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_test_purchase_refunds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_membership_incremental_refunds,oa_private.fixture_test_purchase_refunds FROM PUBLIC,anon,authenticated;

-- Local-only cancellation intent and failed invoice evidence; no provider subscription mutation.
CREATE TABLE IF NOT EXISTS oa_private.fixture_membership_cancellations (
 subscription_id uuid PRIMARY KEY,
 member_id uuid NOT NULL,
 requested_at timestamptz NOT NULL,
 effective_at timestamptz NOT NULL,
 FOREIGN KEY(member_id,subscription_id) REFERENCES oa_private.fixture_member_subscriptions(member_id,id)
);
CREATE TABLE IF NOT EXISTS oa_private.fixture_membership_payment_failures (
 event_id text PRIMARY KEY REFERENCES oa_private.fixture_membership_payment_events(event_id),
 checkout_id uuid NOT NULL REFERENCES oa_private.fixture_membership_checkouts(id),
 subscription_id uuid REFERENCES oa_private.fixture_member_subscriptions(id),
 applied boolean NOT NULL,
 failed_at timestamptz NOT NULL
);
ALTER TABLE oa_private.fixture_membership_cancellations ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_membership_payment_failures ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_membership_cancellations,oa_private.fixture_membership_payment_failures FROM PUBLIC,anon,authenticated;

-- Disposable provider correlation only. No hosted DB, live secrets or customer data.
CREATE TABLE IF NOT EXISTS oa_private.fixture_stripe_membership_bindings (
 checkout_id uuid PRIMARY KEY REFERENCES oa_private.fixture_membership_checkouts(id),
 session_id text NOT NULL UNIQUE CHECK(session_id ~ '^cs_test_[A-Za-z0-9_]+$' AND session_id NOT LIKE 'cs_test_fixture_%'),
 provider_subscription text UNIQUE CHECK(provider_subscription ~ '^sub_[A-Za-z0-9]+$'),
 cancelled_at timestamptz,
 attached_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS oa_private.fixture_stripe_membership_invoices (
 invoice_id text PRIMARY KEY CHECK(invoice_id ~ '^in_[A-Za-z0-9]+$'),
 binding_id uuid NOT NULL REFERENCES oa_private.fixture_stripe_membership_bindings(checkout_id),
 checkout_id uuid NOT NULL UNIQUE REFERENCES oa_private.fixture_membership_checkouts(id),
 period_start timestamptz NOT NULL,
 period_end timestamptz NOT NULL CHECK(period_end>period_start),
 UNIQUE(binding_id,period_start)
);
CREATE TABLE IF NOT EXISTS oa_private.fixture_stripe_membership_events (
 event_id text PRIMARY KEY CHECK(event_id ~ '^evt_[A-Za-z0-9]+$'),
 binding_id uuid NOT NULL REFERENCES oa_private.fixture_stripe_membership_bindings(checkout_id),
 invoice_id text REFERENCES oa_private.fixture_stripe_membership_invoices(invoice_id),
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 result text NOT NULL CHECK(result IN ('bound','paid','failed','ignored','cancelled')),
 recorded_at timestamptz NOT NULL
);
ALTER TABLE oa_private.fixture_stripe_membership_bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_stripe_membership_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_stripe_membership_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_stripe_membership_bindings,oa_private.fixture_stripe_membership_invoices,oa_private.fixture_stripe_membership_events FROM PUBLIC,anon,authenticated;

-- Owner-authorized synthetic refund actions, separate from provider events.
CREATE TABLE IF NOT EXISTS oa_private.fixture_owner_refund_actions (
 refund_ref text PRIMARY KEY CHECK(refund_ref ~ '^re_fixture_[a-f0-9]{32}$'),
 order_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('membership','purchase')),
 actor_id uuid NOT NULL,
 reason text NOT NULL CHECK(reason IN ('customer_request','test_correction','stock_unavailable')),
 expected_refunded_cents integer NOT NULL CHECK(expected_refunded_cents>=0),
 amount_cents integer NOT NULL CHECK(amount_cents>0),
 recorded_at timestamptz NOT NULL
);
ALTER TABLE oa_private.fixture_owner_refund_actions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_owner_refund_actions FROM PUBLIC,anon,authenticated;

-- Disposable retail operations use the existing organization inventory and movement ledger.
CREATE TABLE IF NOT EXISTS oa_private.fixture_retail_reservations (
 purchase_id uuid NOT NULL REFERENCES oa_private.fixture_member_test_purchases(id),
 organization_id uuid NOT NULL,
 item_id uuid NOT NULL,
 quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 10),
 movement_id uuid UNIQUE,
 fulfilled_at timestamptz,
 fulfilled_by uuid,
 PRIMARY KEY(purchase_id,item_id),
 FOREIGN KEY(organization_id,item_id) REFERENCES public.oa_inventory_items(organization_id,id),
 FOREIGN KEY(organization_id,movement_id) REFERENCES public.oa_inventory_movements(organization_id,id),
 CHECK((movement_id IS NULL AND fulfilled_at IS NULL AND fulfilled_by IS NULL) OR (movement_id IS NOT NULL AND fulfilled_at IS NOT NULL AND fulfilled_by IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS oa_private.fixture_retail_receipts (
 request_id uuid PRIMARY KEY,
 organization_id uuid NOT NULL,
 item_id uuid NOT NULL,
 movement_id uuid NOT NULL UNIQUE,
 quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 10000),
 unit_cost_cents integer CHECK(unit_cost_cents BETWEEN 0 AND 99999999),
 actor_id uuid NOT NULL,
 received_at timestamptz NOT NULL,
 FOREIGN KEY(organization_id,item_id) REFERENCES public.oa_inventory_items(organization_id,id),
 FOREIGN KEY(organization_id,movement_id) REFERENCES public.oa_inventory_movements(organization_id,id)
);
ALTER TABLE oa_private.fixture_retail_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_retail_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_retail_reservations,oa_private.fixture_retail_receipts FROM PUBLIC,anon,authenticated;

-- Link each verified disposable settlement to the existing business invoice/payment schema.
CREATE TABLE IF NOT EXISTS oa_private.fixture_commerce_invoice_links (
 organization_id uuid NOT NULL,
 member_id uuid NOT NULL REFERENCES oa_private.fixture_member_accounts(id),
 membership_id uuid UNIQUE REFERENCES oa_private.fixture_membership_checkouts(id),
 purchase_id uuid UNIQUE REFERENCES oa_private.fixture_member_test_purchases(id),
 invoice_id uuid PRIMARY KEY,
 payment_id uuid NOT NULL UNIQUE,
 posted_at timestamptz NOT NULL,
 FOREIGN KEY(organization_id,invoice_id) REFERENCES public.oa_invoices(organization_id,id),
 FOREIGN KEY(organization_id,payment_id) REFERENCES public.oa_payments(organization_id,id),
 CHECK((membership_id IS NULL)<>(purchase_id IS NULL))
);
ALTER TABLE oa_private.fixture_commerce_invoice_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_commerce_invoice_links FROM PUBLIC,anon,authenticated;

-- Retained FIFO cost allocations and separately reviewed physical returns. Disposable only.
CREATE TABLE IF NOT EXISTS oa_private.fixture_retail_cost_allocations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 purchase_id uuid NOT NULL,
 item_id uuid NOT NULL,
 receipt_id uuid REFERENCES oa_private.fixture_retail_receipts(request_id),
 quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 10),
 unit_cost_cents integer CHECK(unit_cost_cents BETWEEN 0 AND 99999999),
 FOREIGN KEY(purchase_id,item_id) REFERENCES oa_private.fixture_retail_reservations(purchase_id,item_id),
 CHECK(receipt_id IS NOT NULL OR unit_cost_cents IS NULL)
);
CREATE TABLE IF NOT EXISTS oa_private.fixture_retail_returns (
 request_id uuid PRIMARY KEY,
 purchase_id uuid NOT NULL,
 organization_id uuid NOT NULL,
 item_id uuid NOT NULL,
 quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 10),
 disposition text NOT NULL CHECK(disposition IN ('resellable','not_resellable')),
 reason text NOT NULL CHECK(reason IN ('customer_return','wrong_item','damaged','test_correction')),
 movement_id uuid UNIQUE,
 actor_id uuid NOT NULL,
 recorded_at timestamptz NOT NULL,
 FOREIGN KEY(purchase_id,item_id) REFERENCES oa_private.fixture_retail_reservations(purchase_id,item_id),
 FOREIGN KEY(organization_id,movement_id) REFERENCES public.oa_inventory_movements(organization_id,id),
 CHECK((disposition='resellable')=(movement_id IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS oa_private.fixture_retail_return_allocations (
 request_id uuid NOT NULL REFERENCES oa_private.fixture_retail_returns(request_id),
 allocation_id uuid NOT NULL REFERENCES oa_private.fixture_retail_cost_allocations(id),
 quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 10),
 PRIMARY KEY(request_id,allocation_id)
);
ALTER TABLE oa_private.fixture_retail_cost_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_retail_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_retail_return_allocations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_retail_cost_allocations,oa_private.fixture_retail_returns,oa_private.fixture_retail_return_allocations FROM PUBLIC,anon,authenticated;

-- Test-only expense evidence attached to the existing business expense register.
CREATE TABLE IF NOT EXISTS oa_private.fixture_expense_payment_evidence (
 expense_id uuid PRIMARY KEY,
 organization_id uuid NOT NULL,
 request_id uuid NOT NULL UNIQUE,
 paid_on date NOT NULL,
 review_note text NOT NULL CHECK(length(review_note) BETWEEN 1 AND 240),
 actor_id uuid NOT NULL,
 recorded_at timestamptz NOT NULL,
 FOREIGN KEY(organization_id,expense_id) REFERENCES public.oa_expenses(organization_id,id)
);
ALTER TABLE oa_private.fixture_expense_payment_evidence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_expense_payment_evidence FROM PUBLIC,anon,authenticated;

-- Explicit local bookkeeping and task actions. No production billing or employee data.
CREATE TABLE IF NOT EXISTS oa_private.fixture_business_record_actions (
 request_id uuid PRIMARY KEY,
 organization_id uuid NOT NULL REFERENCES public.oa_organizations(id),
 actor_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('task_create','task_change','invoice_create','invoice_change','invoice_receipt','supplier_match')),
 fingerprint text NOT NULL CHECK(fingerprint ~ '^[a-f0-9]{64}$'),
 result jsonb NOT NULL,
 evidence jsonb NOT NULL,
 recorded_at timestamptz NOT NULL
);
ALTER TABLE oa_private.fixture_business_record_actions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_business_record_actions FROM PUBLIC,anon,authenticated;

CREATE TABLE IF NOT EXISTS oa_private.fixture_supplier_receipt_matches (
 receipt_id uuid PRIMARY KEY REFERENCES oa_private.fixture_retail_receipts(request_id),
 organization_id uuid NOT NULL,
 expense_id uuid NOT NULL,
 action_id uuid NOT NULL REFERENCES oa_private.fixture_business_record_actions(request_id) DEFERRABLE INITIALLY DEFERRED,
 FOREIGN KEY(organization_id,expense_id) REFERENCES public.oa_expenses(organization_id,id)
);
ALTER TABLE oa_private.fixture_supplier_receipt_matches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_supplier_receipt_matches FROM PUBLIC,anon,authenticated;

-- Synthetic supplier procurement. Existing retail receipt/movement and expense registers remain authoritative.
ALTER TABLE oa_private.fixture_business_record_actions DROP CONSTRAINT IF EXISTS fixture_business_record_actions_kind_check;
ALTER TABLE oa_private.fixture_business_record_actions ADD CONSTRAINT fixture_business_record_actions_kind_check CHECK(kind IN ('task_create','task_change','invoice_create','invoice_change','invoice_receipt','supplier_match','purchase_create','purchase_change','purchase_receive','reorder_policy','purchase_reduce','supplier_release','cost_evidence_review','team_profile_review','vendor_create','team_access_revoke','task_reassign','manual_receipt_review','expense_date_review','expense_classification_review','merchant_deposit_review','appointment_handoff','manual_receipt_refund','cash_deposit_review','appointment_reschedule'));
CREATE TABLE IF NOT EXISTS oa_private.fixture_supplier_purchase_orders (
 id uuid PRIMARY KEY,
 organization_id uuid NOT NULL REFERENCES public.oa_organizations(id),
 vendor_id uuid NOT NULL,
 requested_by uuid NOT NULL,
 status text NOT NULL CHECK(status IN ('submitted','approved','ordered','received','cancelled')),
 total_cents integer NOT NULL CHECK(total_cents BETWEEN 1 AND 10000000),
 created_at timestamptz NOT NULL,
 approved_by uuid,
 approved_role text CHECK(approved_role IN ('owner','manager')),
 approved_at timestamptz,
 FOREIGN KEY(organization_id,vendor_id) REFERENCES public.oa_vendors(organization_id,id),
 UNIQUE(organization_id,id),
 CHECK((approved_by IS NULL AND approved_role IS NULL AND approved_at IS NULL) OR (approved_by IS NOT NULL AND approved_role IS NOT NULL AND approved_at IS NOT NULL AND approved_by<>requested_by)),
 CHECK(status NOT IN ('approved','ordered','received') OR approved_by IS NOT NULL)
);
CREATE TABLE IF NOT EXISTS oa_private.fixture_supplier_purchase_lines (
 purchase_id uuid NOT NULL,
 organization_id uuid NOT NULL,
 sku text NOT NULL,
 quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 10000),
 unit_cost_cents integer NOT NULL CHECK(unit_cost_cents BETWEEN 1 AND 10000000),
 PRIMARY KEY(purchase_id,sku),
 FOREIGN KEY(organization_id,purchase_id) REFERENCES oa_private.fixture_supplier_purchase_orders(organization_id,id)
);
CREATE TABLE IF NOT EXISTS oa_private.fixture_supplier_purchase_receipts (
 receipt_id uuid PRIMARY KEY REFERENCES oa_private.fixture_retail_receipts(request_id),
 purchase_id uuid NOT NULL,
 sku text NOT NULL,
 FOREIGN KEY(purchase_id,sku) REFERENCES oa_private.fixture_supplier_purchase_lines(purchase_id,sku)
);
CREATE TABLE IF NOT EXISTS oa_private.fixture_reorder_policies (
 organization_id uuid NOT NULL,
 item_id uuid NOT NULL,
 target_stock integer NOT NULL CHECK(target_stock BETWEEN 0 AND 100000),
 pack_size integer NOT NULL CHECK(pack_size BETWEEN 1 AND 10000),
 revision_id uuid NOT NULL REFERENCES oa_private.fixture_business_record_actions(request_id) DEFERRABLE INITIALLY DEFERRED,
 PRIMARY KEY(organization_id,item_id),
 FOREIGN KEY(organization_id,item_id) REFERENCES public.oa_inventory_items(organization_id,id)
);
ALTER TABLE oa_private.fixture_supplier_purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_supplier_purchase_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_supplier_purchase_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_reorder_policies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_supplier_purchase_orders,oa_private.fixture_supplier_purchase_lines,oa_private.fixture_supplier_purchase_receipts,oa_private.fixture_reorder_policies FROM PUBLIC,anon,authenticated;

-- Retained reviewed reductions only: never edit the approved original quantities or prior stock receipts.
CREATE TABLE IF NOT EXISTS oa_private.fixture_supplier_purchase_reductions (
 action_id uuid NOT NULL REFERENCES oa_private.fixture_business_record_actions(request_id) DEFERRABLE INITIALLY DEFERRED,
 purchase_id uuid NOT NULL,
 sku text NOT NULL,
 quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 10000),
 PRIMARY KEY(action_id,sku),
 FOREIGN KEY(purchase_id,sku) REFERENCES oa_private.fixture_supplier_purchase_lines(purchase_id,sku)
);
ALTER TABLE oa_private.fixture_supplier_purchase_reductions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_supplier_purchase_reductions FROM PUBLIC,anon,authenticated;

-- Retained cost evidence revisions, not additional expenses, payment events or inventory movements.
CREATE TABLE IF NOT EXISTS oa_private.fixture_cost_expense_reviews (
 action_id uuid PRIMARY KEY REFERENCES oa_private.fixture_business_record_actions(request_id) DEFERRABLE INITIALLY DEFERRED,
 organization_id uuid NOT NULL,
 expense_id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision>0),
 supersedes_id uuid UNIQUE REFERENCES oa_private.fixture_cost_expense_reviews(action_id),
 FOREIGN KEY(organization_id,expense_id) REFERENCES public.oa_expenses(organization_id,id),
 UNIQUE(organization_id,expense_id,revision)
);
CREATE TABLE IF NOT EXISTS oa_private.fixture_cost_expense_lines (
 review_id uuid NOT NULL REFERENCES oa_private.fixture_cost_expense_reviews(action_id),
 target_id uuid NOT NULL,
 amount_cents integer NOT NULL CHECK(amount_cents BETWEEN 1 AND 10000000),
 PRIMARY KEY(review_id,target_id)
);
ALTER TABLE oa_private.fixture_cost_expense_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_cost_expense_lines ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_cost_expense_reviews,oa_private.fixture_cost_expense_lines FROM PUBLIC,anon,authenticated;

-- Operational roster metadata only. Existing fixed fixture identities/role authorization remain authoritative.
CREATE TABLE IF NOT EXISTS oa_private.fixture_team_operations (
 team_id uuid PRIMARY KEY REFERENCES public.oa_team_members(id),
 organization_id uuid NOT NULL REFERENCES public.oa_organizations(id),
 availability text NOT NULL CHECK(availability IN ('available','not_scheduled','leave')),
 start_on date,
 revision_id uuid NOT NULL REFERENCES oa_private.fixture_business_record_actions(request_id) DEFERRABLE INITIALLY DEFERRED
);
ALTER TABLE oa_private.fixture_team_operations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_team_operations FROM PUBLIC,anon,authenticated;

-- Reviewed preparation snapshots only: no journal entries, period locking or final close approval.
CREATE TABLE IF NOT EXISTS oa_private.fixture_financial_close_preparations (
 id uuid PRIMARY KEY,
 organization_id uuid NOT NULL REFERENCES public.oa_organizations(id),
 start_on date NOT NULL,
 end_on date NOT NULL CHECK(end_on>=start_on AND end_on-start_on<=365),
 revision integer NOT NULL CHECK(revision>0),
 supersedes_id uuid UNIQUE REFERENCES oa_private.fixture_financial_close_preparations(id),
 evidence_digest text NOT NULL CHECK(evidence_digest ~ '^[a-f0-9]{64}$'),
 review_note text NOT NULL CHECK(length(review_note) BETWEEN 1 AND 240),
 snapshot jsonb NOT NULL CHECK(snapshot->'finalized'='false'::jsonb AND snapshot->'profitability_available'='false'::jsonb),
 actor_id uuid NOT NULL,
 recorded_at timestamptz NOT NULL,
 UNIQUE(organization_id,start_on,end_on,revision),
 CHECK((revision=1)=(supersedes_id IS NULL))
);
ALTER TABLE oa_private.fixture_financial_close_preparations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_financial_close_preparations FROM PUBLIC,anon,authenticated;

-- Current reporting projections over retained reviewed actions; original financial rows remain unchanged.
CREATE OR REPLACE VIEW oa_private.fixture_effective_expenses AS
 SELECT e.id,e.organization_id,e.vendor_id,e.category AS original_category,COALESCE(c.result->>'category',e.category) AS category,e.amount_cents,e.incurred_on,e.status,e.created_at,c.request_id AS classification_review_id,
 p.paid_on AS original_paid_on,COALESCE((d.result->>'paid_on')::date,p.paid_on) AS paid_on,COALESCE(d.recorded_at,p.recorded_at) AS payment_evidence_at,d.request_id AS date_review_id,COALESCE(d.request_id,p.request_id) AS payment_evidence_id
 FROM public.oa_expenses e LEFT JOIN oa_private.fixture_expense_payment_evidence p ON p.organization_id=e.organization_id AND p.expense_id=e.id
 LEFT JOIN LATERAL (SELECT a.request_id,a.result FROM oa_private.fixture_business_record_actions a WHERE a.organization_id=e.organization_id AND a.kind='expense_classification_review' AND a.result->>'id'=e.id::text ORDER BY (a.result->>'revision')::int DESC LIMIT 1) c ON true
 LEFT JOIN LATERAL (SELECT a.request_id,a.result,a.recorded_at FROM oa_private.fixture_business_record_actions a WHERE a.organization_id=e.organization_id AND a.kind='expense_date_review' AND a.result->>'id'=e.id::text ORDER BY (a.result->>'revision')::int DESC LIMIT 1) d ON true;
REVOKE ALL ON oa_private.fixture_effective_expenses FROM PUBLIC,anon,authenticated;
CREATE INDEX IF NOT EXISTS fixture_business_financial_review_idx ON oa_private.fixture_business_record_actions(organization_id,kind,(result->>'id'),((result->>'revision')::int)) WHERE kind IN ('expense_classification_review','expense_date_review','manual_receipt_review');

-- Refunds are retained reviewed actions against the original receipt, not another payment or expense.
CREATE OR REPLACE VIEW oa_private.fixture_manual_refund_totals AS
 SELECT organization_id,(result->>'id')::uuid AS payment_id,(result->>'invoice_id')::uuid AS invoice_id,sum((result->>'refund_amount_cents')::bigint) AS refunded_cents
 FROM oa_private.fixture_business_record_actions WHERE kind='manual_receipt_refund' GROUP BY organization_id,(result->>'id')::uuid,(result->>'invoice_id')::uuid;
REVOKE ALL ON oa_private.fixture_manual_refund_totals FROM PUBLIC,anon,authenticated;
CREATE INDEX IF NOT EXISTS fixture_manual_refund_review_idx ON oa_private.fixture_business_record_actions(organization_id,(result->>'id'),((result->>'revision')::int)) WHERE kind IN ('manual_receipt_review','manual_receipt_refund');
