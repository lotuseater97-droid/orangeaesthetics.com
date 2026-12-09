-- Disposable administrative booking metadata, not a production migration.
-- Actual appointment and resource reservation records use the existing staging tables.
CREATE TABLE IF NOT EXISTS oa_private.fixture_appointment_requests (
 organization_id uuid NOT NULL,
 appointment_id uuid NOT NULL,
 member_id uuid REFERENCES oa_private.fixture_member_accounts(id),
 guest_service_request_id uuid,
 is_guest boolean GENERATED ALWAYS AS (member_id IS NULL) STORED,
 CHECK ((member_id IS NOT NULL AND guest_service_request_id IS NULL) OR (member_id IS NULL AND guest_service_request_id IS NOT NULL)),
 request_id uuid NOT NULL,
 PRIMARY KEY(organization_id,appointment_id),
 UNIQUE(member_id,request_id),
 UNIQUE(organization_id,guest_service_request_id),
 UNIQUE(organization_id,appointment_id,member_id),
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

-- Service interest and callback queue, deliberately separate from appointment reservations.
-- An unverified public guest is not an account, clinical contact, or marketing recipient.
CREATE TABLE IF NOT EXISTS oa_private.fixture_service_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL,
 member_id uuid REFERENCES oa_private.fixture_member_accounts(id),
 guest_name text,
 guest_email text,
 is_guest boolean GENERATED ALWAYS AS (member_id IS NULL) STORED,
 CHECK ((member_id IS NOT NULL AND guest_name IS NULL AND guest_email IS NULL) OR
        (member_id IS NULL AND guest_name IS NOT NULL AND guest_email IS NOT NULL
         AND guest_name ~ '^Demo Customer [A-Za-z0-9-]{1,32}$'
         AND guest_email ~ '^demo-[a-z0-9-]{3,48}@example[.]invalid$')),
 request_id uuid NOT NULL,
 service_code text NOT NULL CHECK(service_code IN ('injectables','skin_rejuvenation','laser','iv_wellness','membership','other_consultation')),
 callback_phone text NOT NULL CHECK(callback_phone ~ '^202-555-01[0-9]{2}$'),
 status text NOT NULL DEFAULT 'new' CHECK(status IN ('new','contacted','closed')),
 created_at timestamptz NOT NULL,
 UNIQUE(organization_id,id),
 UNIQUE(organization_id,id,is_guest),
 UNIQUE(organization_id,member_id,request_id),
 UNIQUE(organization_id,id,member_id)
);
CREATE TABLE IF NOT EXISTS oa_private.fixture_service_request_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL,
 service_request_id uuid NOT NULL,
 actor_id uuid NOT NULL,
 actor_type text NOT NULL CHECK(actor_type IN ('member','staff','guest')),
 from_status text,
 to_status text NOT NULL CHECK(to_status IN ('new','contacted','closed')),
 occurred_at timestamptz NOT NULL,
 FOREIGN KEY(organization_id,service_request_id) REFERENCES oa_private.fixture_service_requests(organization_id,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS fixture_public_callback_open_exact
 ON oa_private.fixture_service_requests(organization_id,guest_name,guest_email,callback_phone,service_code)
 WHERE member_id IS NULL AND status IN ('new','contacted');
CREATE INDEX IF NOT EXISTS fixture_service_request_queue_idx ON oa_private.fixture_service_requests(organization_id,status,created_at);
ALTER TABLE oa_private.fixture_service_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_service_request_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_service_requests,oa_private.fixture_service_request_events FROM PUBLIC,anon,authenticated;

-- Guest bookings must link to an actual guest request in the same organization.
DO $guest_constraint$
BEGIN
 IF NOT EXISTS (
  SELECT 1 FROM pg_constraint
  WHERE conrelid='oa_private.fixture_appointment_requests'::regclass
   AND conname='fixture_guest_appointment_source'
 ) THEN
  ALTER TABLE oa_private.fixture_appointment_requests ADD CONSTRAINT fixture_guest_appointment_source
   FOREIGN KEY(organization_id,guest_service_request_id,is_guest) REFERENCES oa_private.fixture_service_requests(organization_id,id,is_guest);
 END IF;
END $guest_constraint$;

-- One contacted member callback can produce at most one staff-arranged appointment.
-- Composite ownership prevents cross-member/organization linkage.
CREATE TABLE IF NOT EXISTS oa_private.fixture_callback_appointments (
 organization_id uuid NOT NULL,
 service_request_id uuid NOT NULL,
 appointment_id uuid NOT NULL,
 member_id uuid NOT NULL,
 PRIMARY KEY(organization_id,service_request_id),
 UNIQUE(organization_id,appointment_id),
 FOREIGN KEY(organization_id,service_request_id,member_id) REFERENCES oa_private.fixture_service_requests(organization_id,id,member_id),
 FOREIGN KEY(organization_id,appointment_id,member_id) REFERENCES oa_private.fixture_appointment_requests(organization_id,appointment_id,member_id)
);
ALTER TABLE oa_private.fixture_callback_appointments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_callback_appointments FROM PUBLIC,anon,authenticated;

-- Reception evidence is separate from the appointment lifecycle and clinical decisions.
CREATE UNIQUE INDEX IF NOT EXISTS fixture_appointment_guest_key ON oa_private.fixture_appointment_requests(organization_id,appointment_id,is_guest);
CREATE UNIQUE INDEX IF NOT EXISTS fixture_scan_member_key ON oa_private.fixture_checkin_scans(organization_id,member_id,id);
CREATE TABLE IF NOT EXISTS oa_private.fixture_appointment_arrivals (
 organization_id uuid NOT NULL,
 appointment_id uuid NOT NULL,
 member_id uuid,
 scan_id uuid UNIQUE,
 is_guest boolean GENERATED ALWAYS AS (member_id IS NULL) STORED,
 recorded_by uuid NOT NULL,
 recorded_at timestamptz NOT NULL,
 CHECK ((member_id IS NULL AND scan_id IS NULL) OR (member_id IS NOT NULL AND scan_id IS NOT NULL)),
 PRIMARY KEY(organization_id,appointment_id),
 FOREIGN KEY(organization_id,appointment_id,is_guest) REFERENCES oa_private.fixture_appointment_requests(organization_id,appointment_id,is_guest),
 FOREIGN KEY(organization_id,appointment_id,member_id) REFERENCES oa_private.fixture_appointment_requests(organization_id,appointment_id,member_id),
 FOREIGN KEY(organization_id,member_id,scan_id) REFERENCES oa_private.fixture_checkin_scans(organization_id,member_id,id)
);
ALTER TABLE oa_private.fixture_appointment_arrivals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_appointment_arrivals FROM PUBLIC,anon,authenticated;

-- Synthetic administrative completion evidence for a single paid IV selection.
-- No real clinical records, orders, prescriptions, formulations or treatment authorization.
CREATE TABLE IF NOT EXISTS oa_private.fixture_paid_iv_fulfillment (
 purchase_id uuid PRIMARY KEY REFERENCES oa_private.fixture_member_test_purchases(id),
 organization_id uuid NOT NULL,
 member_id uuid NOT NULL REFERENCES oa_private.fixture_member_accounts(id),
 appointment_id uuid NOT NULL UNIQUE,
 sku text NOT NULL CHECK(sku='iv_basic_hydration'),
 fixture_policy text NOT NULL CHECK(fixture_policy='synthetic_single_basic_v1'),
 authorized_by uuid NOT NULL,
 authorized_at timestamptz NOT NULL,
 completed_by uuid,
 completed_at timestamptz,
 FOREIGN KEY(organization_id,appointment_id,member_id) REFERENCES oa_private.fixture_appointment_requests(organization_id,appointment_id,member_id),
 FOREIGN KEY(organization_id,appointment_id) REFERENCES oa_private.fixture_appointment_arrivals(organization_id,appointment_id),
 CHECK((completed_by IS NULL AND completed_at IS NULL) OR (completed_by IS NOT NULL AND completed_at IS NOT NULL AND completed_at>=authorized_at))
);
ALTER TABLE oa_private.fixture_paid_iv_fulfillment ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_paid_iv_fulfillment FROM PUBLIC,anon,authenticated;

-- Accounting reviews only; cannot change clinical state, collected payments or credit grants.
CREATE TABLE IF NOT EXISTS oa_private.fixture_purchase_refund_reviews (
 id uuid PRIMARY KEY,
 refund_ref text NOT NULL REFERENCES oa_private.fixture_test_purchase_refunds(refund_ref),
 revision integer NOT NULL CHECK(revision>0),
 supersedes_id uuid UNIQUE REFERENCES oa_private.fixture_purchase_refund_reviews(id),
 review_note text NOT NULL CHECK(length(review_note) BETWEEN 1 AND 240),
 reviewed_by uuid NOT NULL,
 reviewed_at timestamptz NOT NULL,
 UNIQUE(refund_ref,revision),
 CHECK((revision=1)=(supersedes_id IS NULL))
);
CREATE TABLE IF NOT EXISTS oa_private.fixture_purchase_refund_lines (
 review_id uuid NOT NULL REFERENCES oa_private.fixture_purchase_refund_reviews(id),
 sku text NOT NULL,
 amount_cents integer NOT NULL CHECK(amount_cents>0),
 return_id uuid REFERENCES oa_private.fixture_retail_returns(request_id),
 PRIMARY KEY(review_id,sku),
 UNIQUE(review_id,return_id)
);
CREATE OR REPLACE VIEW oa_private.fixture_current_purchase_refund_reviews WITH (security_invoker=true) AS
 SELECT DISTINCT ON (refund_ref) * FROM oa_private.fixture_purchase_refund_reviews ORDER BY refund_ref,revision DESC;
REVOKE ALL ON oa_private.fixture_current_purchase_refund_reviews FROM PUBLIC,anon,authenticated;
CREATE TABLE IF NOT EXISTS oa_private.fixture_membership_earned_reviews (
 id uuid PRIMARY KEY,
 checkout_id uuid NOT NULL REFERENCES oa_private.fixture_membership_checkouts(id),
 revision integer NOT NULL CHECK(revision>0),
 expected_refunded_cents integer NOT NULL CHECK(expected_refunded_cents>=0),
 earned_cents integer NOT NULL CHECK(earned_cents>=0),
 review_note text NOT NULL CHECK(length(review_note) BETWEEN 1 AND 240),
 reviewed_by uuid NOT NULL,
 reviewed_at timestamptz NOT NULL,
 UNIQUE(checkout_id,revision)
);
CREATE TABLE IF NOT EXISTS oa_private.fixture_iv_cost_reviews (
 id uuid PRIMARY KEY,
 purchase_id uuid NOT NULL REFERENCES oa_private.fixture_paid_iv_fulfillment(purchase_id),
 revision integer NOT NULL CHECK(revision>0),
 cost_cents integer NOT NULL CHECK(cost_cents BETWEEN 0 AND 99999999),
 review_note text NOT NULL CHECK(length(review_note) BETWEEN 1 AND 240),
 reviewed_by uuid NOT NULL,
 reviewed_at timestamptz NOT NULL,
 UNIQUE(purchase_id,revision)
);
ALTER TABLE oa_private.fixture_purchase_refund_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_purchase_refund_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_membership_earned_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE oa_private.fixture_iv_cost_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.fixture_purchase_refund_reviews,oa_private.fixture_purchase_refund_lines,oa_private.fixture_membership_earned_reviews,oa_private.fixture_iv_cost_reviews FROM PUBLIC,anon,authenticated;
