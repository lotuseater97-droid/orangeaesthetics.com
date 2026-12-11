-- REVIEW CANDIDATE ONLY. Invented contacts linked to canonical contact IDs, no payment or order.
CREATE TABLE oa_private.guest_retail_drafts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL,
 contact_id uuid NOT NULL,
 request_id uuid NOT NULL,
 request_hash text NOT NULL CHECK(request_hash ~ '^[a-f0-9]{64}$'),
 proof_hash text NOT NULL CHECK(proof_hash ~ '^[a-f0-9]{64}$'),
 first_name text NOT NULL CHECK(first_name='Demo'),
 last_name text NOT NULL CHECK(last_name ~ '^Customer [A-Za-z0-9-]{1,32}$'),
 email text NOT NULL CHECK(email ~ '^demo-[a-z0-9-]{3,48}@example[.]invalid$'),
 items jsonb NOT NULL CHECK(jsonb_typeof(items)='array' AND jsonb_array_length(items) BETWEEN 1 AND 13),
 subtotal_cents integer NOT NULL CHECK(subtotal_cents>0),
 created_at timestamptz NOT NULL,
 UNIQUE(organization_id,id),
 UNIQUE(organization_id,request_id),
 UNIQUE(organization_id,contact_id),
 UNIQUE(organization_id,proof_hash),
 FOREIGN KEY(organization_id,contact_id) REFERENCES public.oa_contacts(organization_id,id)
);
CREATE TABLE oa_private.guest_retail_preferences (
 organization_id uuid NOT NULL,
 draft_id uuid NOT NULL,
 requested boolean NOT NULL,
 disclosure_version text NOT NULL CHECK(disclosure_version='guest-email-demo-v1'),
 recorded_at timestamptz NOT NULL,
 PRIMARY KEY(organization_id,draft_id),
 FOREIGN KEY(organization_id,draft_id) REFERENCES oa_private.guest_retail_drafts(organization_id,id)
);
CREATE TABLE oa_private.guest_retail_suppressions (
 organization_id uuid NOT NULL,
 email text NOT NULL CHECK(email ~ '^demo-[a-z0-9-]{3,48}@example[.]invalid$'),
 recorded_by uuid NOT NULL,
 recorded_at timestamptz NOT NULL,
 PRIMARY KEY(organization_id,email),
 FOREIGN KEY(organization_id,recorded_by) REFERENCES public.oa_team_members(organization_id,user_id)
);
-- Explicit draft history permission, not an identity merge, paid-order claim or verified email.
CREATE TABLE oa_private.guest_retail_links (
 organization_id uuid NOT NULL,
 draft_id uuid NOT NULL,
 member_id uuid NOT NULL,
 linked_at timestamptz NOT NULL,
 proof_method text NOT NULL CHECK(proof_method='authenticated_account_and_draft_code'),
 PRIMARY KEY(organization_id,draft_id),
 FOREIGN KEY(organization_id,draft_id) REFERENCES oa_private.guest_retail_drafts(organization_id,id),
 FOREIGN KEY(organization_id,member_id) REFERENCES oa_private.member_business_links(organization_id,member_id)
);
-- Separate explicit paid-history permission; no identity merge and no order or money write.
CREATE TABLE oa_private.guest_retail_paid_links (
 organization_id uuid NOT NULL,
 draft_id uuid NOT NULL,
 member_id uuid NOT NULL,
 evidence_id uuid NOT NULL REFERENCES public.oa_idempotency_keys(id),
 linked_at timestamptz NOT NULL,
 PRIMARY KEY(organization_id,draft_id),
 UNIQUE(organization_id,evidence_id),
 FOREIGN KEY(organization_id,draft_id) REFERENCES oa_private.guest_retail_links(organization_id,draft_id),
 FOREIGN KEY(organization_id,member_id) REFERENCES oa_private.member_business_links(organization_id,member_id)
);
DO $guest$
DECLARE name text;
BEGIN
 FOREACH name IN ARRAY ARRAY['guest_retail_drafts','guest_retail_preferences','guest_retail_suppressions','guest_retail_links','guest_retail_paid_links'] LOOP
  EXECUTE format('ALTER TABLE oa_private.%I ENABLE ROW LEVEL SECURITY',name);
  EXECUTE format('REVOKE ALL ON oa_private.%I FROM PUBLIC,anon,authenticated',name);
 END LOOP;
END $guest$;
