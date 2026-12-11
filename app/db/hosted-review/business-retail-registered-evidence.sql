-- Additive disposable review only. Preserve legacy linkage and all retained records.
DO $review$ BEGIN
 IF current_database() !~ '^oa_fixture_db_[a-f0-9]{24}$' THEN RAISE EXCEPTION 'Disposable registered retail review required'; END IF;
END $review$;
ALTER TABLE oa_private.retail_pickups ADD COLUMN order_evidence_id uuid UNIQUE REFERENCES public.oa_idempotency_keys(id);
ALTER TABLE oa_private.retail_pickups DROP CONSTRAINT retail_pickups_check;
ALTER TABLE oa_private.retail_pickups ADD CONSTRAINT oa_retail_pickup_source CHECK ((order_id IS NULL OR order_evidence_id IS NULL) AND ((order_id IS NOT NULL OR order_evidence_id IS NOT NULL)=(member_id IS NOT NULL)));
