-- Additive review candidate: retained physical returns, release evidence and FIFO costs.
-- No automatic refund, revenue adjustment, actual payments, or guest identity inference.
ALTER TABLE oa_private.retail_stock_receipts ADD UNIQUE(organization_id,item_id,request_id);
CREATE TABLE oa_private.retail_releases (
 organization_id uuid NOT NULL,
 invoice_id uuid NOT NULL,
 actor_id uuid NOT NULL,
 released_at timestamptz NOT NULL,
 PRIMARY KEY(organization_id,invoice_id),
 FOREIGN KEY(organization_id,invoice_id) REFERENCES oa_private.retail_pickups(organization_id,invoice_id),
 FOREIGN KEY(organization_id,actor_id) REFERENCES public.oa_team_members(organization_id,user_id)
);
CREATE TABLE oa_private.retail_returns (
 organization_id uuid NOT NULL,
 request_id uuid NOT NULL,
 invoice_id uuid NOT NULL,
 item_id uuid NOT NULL,
 quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 100),
 disposition text NOT NULL CHECK(disposition IN ('resellable','not_resellable')),
 reason text NOT NULL CHECK(reason IN ('customer_return','wrong_item','damaged','record_correction')),
 movement_id uuid UNIQUE,
 actor_id uuid NOT NULL,
 recorded_at timestamptz NOT NULL,
 PRIMARY KEY(organization_id,request_id),
 UNIQUE(organization_id,request_id,invoice_id,item_id),
 CHECK((disposition='resellable')=(movement_id IS NOT NULL)),
 CHECK(reason<>'damaged' OR disposition='not_resellable'),
 FOREIGN KEY(organization_id,invoice_id,item_id) REFERENCES oa_private.retail_handoff_items(organization_id,invoice_id,item_id),
 FOREIGN KEY(organization_id,movement_id) REFERENCES public.oa_inventory_movements(organization_id,id),
 FOREIGN KEY(organization_id,actor_id) REFERENCES public.oa_team_members(organization_id,user_id)
);
CREATE TABLE oa_private.retail_cost_allocations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL,
 invoice_id uuid NOT NULL,
 item_id uuid NOT NULL,
 receipt_id uuid,
 quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 100),
 unit_cost_cents integer CHECK(unit_cost_cents BETWEEN 0 AND 99999999),
 UNIQUE(organization_id,id,invoice_id,item_id),
 CHECK(receipt_id IS NOT NULL OR unit_cost_cents IS NULL),
 FOREIGN KEY(organization_id,invoice_id,item_id) REFERENCES oa_private.retail_handoff_items(organization_id,invoice_id,item_id),
 FOREIGN KEY(organization_id,item_id,receipt_id) REFERENCES oa_private.retail_stock_receipts(organization_id,item_id,request_id)
);
CREATE INDEX oa_retail_cost_receipt_idx ON oa_private.retail_cost_allocations(organization_id,receipt_id);
CREATE TABLE oa_private.retail_return_allocations (
 organization_id uuid NOT NULL,
 request_id uuid NOT NULL,
 allocation_id uuid NOT NULL,
 invoice_id uuid NOT NULL,
 item_id uuid NOT NULL,
 quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 100),
 PRIMARY KEY(organization_id,request_id,allocation_id),
 FOREIGN KEY(organization_id,request_id,invoice_id,item_id) REFERENCES oa_private.retail_returns(organization_id,request_id,invoice_id,item_id),
 FOREIGN KEY(organization_id,allocation_id,invoice_id,item_id) REFERENCES oa_private.retail_cost_allocations(organization_id,id,invoice_id,item_id)
);
CREATE INDEX oa_retail_return_allocation_idx ON oa_private.retail_return_allocations(organization_id,allocation_id);
CREATE FUNCTION oa_private.retail_terminal_exclusion() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $terminal$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-hosted-retail:'||NEW.organization_id::text,0));
 IF TG_TABLE_NAME='retail_releases' THEN
  IF EXISTS(SELECT 1 FROM oa_private.retail_handoffs WHERE organization_id=NEW.organization_id AND invoice_id=NEW.invoice_id) THEN RAISE EXCEPTION 'Already handed off'; END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM oa_private.retail_releases WHERE organization_id=NEW.organization_id AND invoice_id=NEW.invoice_id) THEN RAISE EXCEPTION 'Already released'; END IF;
 END IF;
 RETURN NEW;
END
$terminal$;
CREATE TRIGGER oa_retail_release_terminal BEFORE INSERT ON oa_private.retail_releases FOR EACH ROW EXECUTE FUNCTION oa_private.retail_terminal_exclusion();
CREATE TRIGGER oa_retail_handoff_terminal BEFORE INSERT ON oa_private.retail_handoffs FOR EACH ROW EXECUTE FUNCTION oa_private.retail_terminal_exclusion();
CREATE FUNCTION oa_private.retail_return_integrity() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $returns$
DECLARE allowed_quantity integer; previously_returned bigint; movement public.oa_inventory_movements%ROWTYPE;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-hosted-retail:'||NEW.organization_id::text,0));
 SELECT quantity INTO allowed_quantity FROM oa_private.retail_reserved_items WHERE organization_id=NEW.organization_id AND invoice_id=NEW.invoice_id AND item_id=NEW.item_id;
 SELECT COALESCE(sum(quantity),0) INTO previously_returned FROM oa_private.retail_returns WHERE organization_id=NEW.organization_id AND invoice_id=NEW.invoice_id AND item_id=NEW.item_id;
 IF allowed_quantity IS NULL OR previously_returned+NEW.quantity>allowed_quantity THEN RAISE EXCEPTION 'Return exceeds fulfilled quantity'; END IF;
 IF NEW.movement_id IS NOT NULL THEN
  SELECT * INTO movement FROM public.oa_inventory_movements WHERE organization_id=NEW.organization_id AND id=NEW.movement_id;
  IF NOT FOUND OR movement.item_id<>NEW.item_id OR movement.quantity_delta<>NEW.quantity OR movement.reason<>'retail_return' THEN RAISE EXCEPTION 'Return movement mismatch'; END IF;
 END IF;
 RETURN NEW;
END
$returns$;
CREATE TRIGGER oa_retail_return_integrity BEFORE INSERT ON oa_private.retail_returns FOR EACH ROW EXECUTE FUNCTION oa_private.retail_return_integrity();
REVOKE ALL ON FUNCTION oa_private.retail_terminal_exclusion(),oa_private.retail_return_integrity() FROM PUBLIC;
DO $review$ DECLARE t text; r text; BEGIN
 FOREACH t IN ARRAY ARRAY['retail_releases','retail_returns','retail_cost_allocations','retail_return_allocations'] LOOP
  EXECUTE format('ALTER TABLE oa_private.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON oa_private.%I FROM PUBLIC',t);
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
   EXECUTE format('REVOKE ALL ON oa_private.%I FROM %I',t,r);
  END LOOP;
 END LOOP;
END $review$;
-- No historical cost backfill: existing handed-off records without complete allocations require review.
