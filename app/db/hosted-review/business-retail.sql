-- REVIEW CANDIDATE: paid-record skincare reservations and retained pickup evidence.
-- Uses the canonical invoice/contact, inventory movement and optional registered order.
-- Guest sales do not invent a member or write to the historical membership/payment schema.
CREATE TABLE oa_private.retail_pickups (
 organization_id uuid NOT NULL REFERENCES public.oa_organizations(id),
 invoice_id uuid NOT NULL,
 contact_id uuid NOT NULL,
 order_id uuid UNIQUE REFERENCES orange_app.orders(id),
 member_id uuid,
 admitted_by uuid NOT NULL,
 admitted_at timestamptz NOT NULL,
 PRIMARY KEY(organization_id,invoice_id),
 CHECK((order_id IS NULL)=(member_id IS NULL)),
 FOREIGN KEY(organization_id,invoice_id) REFERENCES public.oa_invoices(organization_id,id),
 FOREIGN KEY(organization_id,contact_id) REFERENCES public.oa_contacts(organization_id,id),
 FOREIGN KEY(organization_id,member_id) REFERENCES oa_private.member_business_links(organization_id,member_id),
 FOREIGN KEY(organization_id,admitted_by) REFERENCES public.oa_team_members(organization_id,user_id)
);
CREATE TABLE oa_private.retail_reserved_items (
 organization_id uuid NOT NULL,
 invoice_id uuid NOT NULL,
 item_id uuid NOT NULL,
 quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 100),
 PRIMARY KEY(organization_id,invoice_id,item_id),
 FOREIGN KEY(organization_id,invoice_id) REFERENCES oa_private.retail_pickups(organization_id,invoice_id),
 FOREIGN KEY(organization_id,item_id) REFERENCES public.oa_inventory_items(organization_id,id)
);
CREATE INDEX oa_retail_reserved_stock_idx ON oa_private.retail_reserved_items(organization_id,item_id);
CREATE TABLE oa_private.retail_stock_receipts (
 organization_id uuid NOT NULL,
 request_id uuid NOT NULL,
 item_id uuid NOT NULL,
 movement_id uuid NOT NULL UNIQUE,
 quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 10000),
 unit_cost_cents integer CHECK(unit_cost_cents BETWEEN 0 AND 99999999),
 actor_id uuid NOT NULL,
 received_at timestamptz NOT NULL,
 PRIMARY KEY(organization_id,request_id),
 FOREIGN KEY(organization_id,item_id) REFERENCES public.oa_inventory_items(organization_id,id),
 FOREIGN KEY(organization_id,movement_id) REFERENCES public.oa_inventory_movements(organization_id,id),
 FOREIGN KEY(organization_id,actor_id) REFERENCES public.oa_team_members(organization_id,user_id)
);
CREATE TABLE oa_private.retail_handoffs (
 organization_id uuid NOT NULL,
 invoice_id uuid NOT NULL,
 actor_id uuid NOT NULL,
 fulfilled_at timestamptz NOT NULL,
 PRIMARY KEY(organization_id,invoice_id),
 FOREIGN KEY(organization_id,invoice_id) REFERENCES oa_private.retail_pickups(organization_id,invoice_id),
 FOREIGN KEY(organization_id,actor_id) REFERENCES public.oa_team_members(organization_id,user_id)
);
CREATE TABLE oa_private.retail_handoff_items (
 organization_id uuid NOT NULL,
 invoice_id uuid NOT NULL,
 item_id uuid NOT NULL,
 movement_id uuid NOT NULL UNIQUE,
 PRIMARY KEY(organization_id,invoice_id,item_id),
 FOREIGN KEY(organization_id,invoice_id) REFERENCES oa_private.retail_handoffs(organization_id,invoice_id),
 FOREIGN KEY(organization_id,invoice_id,item_id) REFERENCES oa_private.retail_reserved_items(organization_id,invoice_id,item_id),
 FOREIGN KEY(organization_id,movement_id) REFERENCES public.oa_inventory_movements(organization_id,id)
);
-- Verify movement provenance even if a dedicated service makes an incorrect insert.
CREATE FUNCTION oa_private.verify_retail_movement() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $movement$
DECLARE expected integer; actual integer; movement_item uuid; why text; expected_reason text;
BEGIN
 IF TG_TABLE_NAME='retail_stock_receipts' THEN
  expected:=NEW.quantity;
  expected_reason:='retail_receipt';
 ELSE
  expected_reason:='retail_handoff';
  SELECT -quantity INTO expected FROM oa_private.retail_reserved_items
   WHERE organization_id=NEW.organization_id AND invoice_id=NEW.invoice_id AND item_id=NEW.item_id;
 END IF;
 SELECT quantity_delta,item_id,reason INTO actual,movement_item,why FROM public.oa_inventory_movements
  WHERE organization_id=NEW.organization_id AND id=NEW.movement_id;
 IF expected IS NULL OR actual IS DISTINCT FROM expected OR movement_item IS DISTINCT FROM NEW.item_id
  OR why IS DISTINCT FROM expected_reason THEN
  RAISE EXCEPTION 'Retail movement mismatch';
 END IF;
 RETURN NEW;
END
$movement$;
CREATE TRIGGER oa_retail_receipt_movement BEFORE INSERT ON oa_private.retail_stock_receipts FOR EACH ROW EXECUTE FUNCTION oa_private.verify_retail_movement();
CREATE TRIGGER oa_retail_handoff_movement BEFORE INSERT ON oa_private.retail_handoff_items FOR EACH ROW EXECUTE FUNCTION oa_private.verify_retail_movement();
REVOKE ALL ON FUNCTION oa_private.verify_retail_movement() FROM PUBLIC;
DO $review$ DECLARE t text; r text; BEGIN
 FOREACH t IN ARRAY ARRAY['retail_pickups','retail_reserved_items','retail_stock_receipts','retail_handoffs','retail_handoff_items'] LOOP
  EXECUTE format('ALTER TABLE oa_private.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON oa_private.%I FROM PUBLIC',t);
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
   EXECUTE format('REVOKE ALL ON oa_private.%I FROM %I',t,r);
  END LOOP;
 END LOOP;
END $review$;
-- No checkout, automatic guest claims, refunds, clinical fulfillment or data seeds.
