-- REVIEW CANDIDATE: nonclinical callback and staff appointment linkage.
-- Requires the recovered orange_app baseline and business-core.sql. No fixture accounts,
-- automatic booking, payment, marketing consent, credentials or seed records.
-- Original staged booking tables and canonical orange_app.members are reused.
CREATE TABLE oa_private.member_business_links (
 organization_id uuid NOT NULL REFERENCES public.oa_organizations(id),
 member_id uuid NOT NULL REFERENCES orange_app.members(id),
 contact_id uuid NOT NULL,
 issuer text NOT NULL CHECK(length(issuer) BETWEEN 1 AND 512),
 active boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(organization_id,member_id),
 UNIQUE(member_id),
 UNIQUE(organization_id,contact_id),
 FOREIGN KEY(organization_id,contact_id) REFERENCES public.oa_contacts(organization_id,id)
);
CREATE TABLE oa_private.service_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES public.oa_organizations(id),
 member_id uuid,
 guest_name text,
 guest_email text,
 -- Nullable for historical unlinked guest requests. Never link by unverified email.
 guest_contact_id uuid,
 CHECK (member_id IS NULL OR guest_contact_id IS NULL),
 FOREIGN KEY(organization_id,guest_contact_id) REFERENCES public.oa_contacts(organization_id,id),
 is_guest boolean GENERATED ALWAYS AS (member_id IS NULL) STORED,
 CHECK ((member_id IS NOT NULL AND guest_name IS NULL AND guest_email IS NULL) OR
        (member_id IS NULL AND guest_name IS NOT NULL AND length(guest_name) BETWEEN 2 AND 100
         AND guest_email IS NOT NULL AND length(guest_email) BETWEEN 3 AND 200
         AND guest_email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$')),
 request_id uuid NOT NULL,
 service_code text NOT NULL CHECK(service_code IN ('injectables','skin_rejuvenation','laser','iv_wellness','membership','other_consultation')),
 callback_phone text NOT NULL CHECK(length(callback_phone) BETWEEN 7 AND 35 AND callback_phone ~ '^[+0-9(). -]+$' AND length(regexp_replace(callback_phone,'[^0-9]','','g')) BETWEEN 7 AND 15),
 status text NOT NULL DEFAULT 'new' CHECK(status IN ('new','contacted','closed')),
 created_at timestamptz NOT NULL,
 UNIQUE(organization_id,id),
 UNIQUE(organization_id,id,is_guest),
 UNIQUE(organization_id,member_id,request_id),
 UNIQUE(organization_id,id,member_id),
 FOREIGN KEY(organization_id,member_id) REFERENCES oa_private.member_business_links(organization_id,member_id)
);
CREATE UNIQUE INDEX oa_service_request_guest_open_exact ON oa_private.service_requests(organization_id,guest_name,guest_email,callback_phone,service_code)
 WHERE member_id IS NULL AND status IN ('new','contacted');
CREATE UNIQUE INDEX oa_service_request_member_open_exact ON oa_private.service_requests(organization_id,member_id,service_code)
 WHERE member_id IS NOT NULL AND status IN ('new','contacted');
CREATE INDEX oa_service_request_queue_idx ON oa_private.service_requests(organization_id,status,created_at);
CREATE TABLE oa_private.service_request_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL,
 service_request_id uuid NOT NULL,
 actor_id uuid NOT NULL,
 actor_type text NOT NULL CHECK(actor_type IN ('member','staff','guest')),
 from_status text,
 to_status text NOT NULL CHECK(to_status IN ('new','contacted','closed')),
 occurred_at timestamptz NOT NULL,
 CHECK ((from_status IS NULL AND to_status='new' AND actor_type IN ('member','guest')) OR
        (from_status IS NOT NULL AND actor_type='staff' AND ((from_status='new' AND to_status IN ('contacted','closed')) OR (from_status='contacted' AND to_status='closed')))),
 FOREIGN KEY(organization_id,service_request_id) REFERENCES oa_private.service_requests(organization_id,id)
);
-- Held staff notification intent only. No destination, payload, send/dispatch state or delivery capability.
CREATE TABLE oa_private.callback_notification_outbox (
 organization_id uuid NOT NULL,
 service_request_id uuid NOT NULL,
 notification_type text NOT NULL DEFAULT 'appointment_review_needed' CHECK(notification_type='appointment_review_needed'),
 status text NOT NULL DEFAULT 'held' CHECK(status='held'),
 created_at timestamptz NOT NULL,
 PRIMARY KEY(organization_id,service_request_id,notification_type),
 FOREIGN KEY(organization_id,service_request_id) REFERENCES oa_private.service_requests(organization_id,id)
);
-- Staff-arranged appointment links only; no public or member slot allocation.
CREATE TABLE oa_private.appointment_requests (
 organization_id uuid NOT NULL,
 appointment_id uuid NOT NULL,
 member_id uuid,
 guest_service_request_id uuid,
 is_guest boolean GENERATED ALWAYS AS (member_id IS NULL) STORED,
 CHECK ((member_id IS NOT NULL AND guest_service_request_id IS NULL) OR
        (member_id IS NULL AND guest_service_request_id IS NOT NULL)),
 request_id uuid NOT NULL,
 PRIMARY KEY(organization_id,appointment_id),
 UNIQUE(organization_id,member_id,request_id),
 UNIQUE(organization_id,guest_service_request_id),
 UNIQUE(organization_id,appointment_id,member_id),
 UNIQUE(organization_id,appointment_id,is_guest),
 FOREIGN KEY(organization_id,appointment_id) REFERENCES public.oa_appointments(organization_id,id),
 FOREIGN KEY(organization_id,member_id) REFERENCES oa_private.member_business_links(organization_id,member_id),
 FOREIGN KEY(organization_id,guest_service_request_id,is_guest) REFERENCES oa_private.service_requests(organization_id,id,is_guest)
);
CREATE TABLE oa_private.callback_appointments (
 organization_id uuid NOT NULL,
 service_request_id uuid NOT NULL,
 appointment_id uuid NOT NULL,
 member_id uuid NOT NULL,
 PRIMARY KEY(organization_id,service_request_id),
 UNIQUE(organization_id,appointment_id),
 FOREIGN KEY(organization_id,service_request_id,member_id) REFERENCES oa_private.service_requests(organization_id,id,member_id),
 FOREIGN KEY(organization_id,appointment_id,member_id) REFERENCES oa_private.appointment_requests(organization_id,appointment_id,member_id)
);
CREATE TABLE oa_private.appointment_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL,
 appointment_id uuid NOT NULL,
 actor_id uuid NOT NULL,
 actor_type text NOT NULL CHECK(actor_type='staff'),
 from_status text,
 to_status text NOT NULL CHECK(to_status IN ('requested','under_review','confirmed','declined','cancelled')),
 occurred_at timestamptz NOT NULL,
 FOREIGN KEY(organization_id,appointment_id) REFERENCES oa_private.appointment_requests(organization_id,appointment_id),
 FOREIGN KEY(organization_id,actor_id) REFERENCES public.oa_team_members(organization_id,user_id)
);
DO $review$
DECLARE t text; r text;
BEGIN
 FOREACH t IN ARRAY ARRAY['member_business_links','service_requests','service_request_events','callback_notification_outbox','appointment_requests','callback_appointments','appointment_events'] LOOP
  EXECUTE format('ALTER TABLE oa_private.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON oa_private.%I FROM PUBLIC',t);
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
   EXECUTE format('REVOKE ALL ON oa_private.%I FROM %I',t,r);
  END LOOP;
 END LOOP;
END
$review$;
-- No role grants or actual identity mapping. Explicit review of hosted upgrade remains required.
