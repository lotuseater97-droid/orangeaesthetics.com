-- Disposable candidate only. Cancellation is retained, not a provider operation or forfeiture.
CREATE TABLE oa_private.member_period_cancellations (
 organization_id uuid NOT NULL,
 member_id uuid NOT NULL,
 membership_id uuid NOT NULL REFERENCES orange_app.memberships(id),
 evidence_id uuid NOT NULL REFERENCES public.oa_idempotency_keys(id),
 requested_at timestamptz NOT NULL,
 effective_at timestamptz NOT NULL CHECK(effective_at>=requested_at),
 PRIMARY KEY(organization_id,membership_id),
 FOREIGN KEY(organization_id,member_id) REFERENCES oa_private.member_business_links(organization_id,member_id)
);
ALTER TABLE oa_private.member_period_cancellations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.member_period_cancellations FROM PUBLIC,anon,authenticated;
