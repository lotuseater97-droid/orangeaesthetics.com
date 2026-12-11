-- REVIEW CANDIDATE ONLY: persistent reference selections for existing linked members.
-- Additive disposable schema; no order, charge, reserve, benefit, consent or treatment.
CREATE TABLE oa_private.member_draft_carts (
 organization_id uuid NOT NULL,
 member_id uuid NOT NULL,
 revision integer NOT NULL DEFAULT 0 CHECK(revision>=0),
 items jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(items)='array' AND jsonb_array_length(items)<=15),
 PRIMARY KEY(organization_id,member_id),
 FOREIGN KEY(organization_id,member_id) REFERENCES oa_private.member_business_links(organization_id,member_id)
);
ALTER TABLE oa_private.member_draft_carts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.member_draft_carts FROM PUBLIC,anon,authenticated;
