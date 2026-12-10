-- REVIEW CANDIDATE: observed current orange_app development schema, not migration 001.

-- Fresh, isolated database only. No seed records, provider activity or production approval.

-- PostgreSQL 18 NOT NULL catalog entries represented by column NOT NULL for PG16 compatibility.

-- Ownership maps to the migration owner; original owner/ACL retained in the separate catalog snapshot.

-- No runtime grants. Existing orange_app schema must cause failure, never overwrite history.

CREATE SCHEMA orange_app;

REVOKE ALL ON SCHEMA orange_app FROM PUBLIC;

CREATE TABLE orange_app."audit_events" (
 "id" bigint GENERATED ALWAYS AS IDENTITY (SEQUENCE NAME orange_app."audit_events_id_seq" START WITH 1 INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 CACHE 1 NO CYCLE) NOT NULL,
 "actor_subject" text,
 "action" text NOT NULL,
 "target_type" text NOT NULL,
 "target_id" uuid,
 "happened_at" timestamp with time zone DEFAULT now() NOT NULL,
 "request_id" text
);

CREATE TABLE orange_app."benefit_grants" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "member_id" uuid NOT NULL,
 "membership_id" uuid,
 "order_item_id" uuid,
 "catalog_item_id" uuid,
 "quantity" integer NOT NULL,
 "expires_at" timestamp with time zone,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE orange_app."catalog_items" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "sku" text NOT NULL,
 "name" text NOT NULL,
 "kind" text NOT NULL,
 "price_cents" bigint NOT NULL,
 "active" boolean DEFAULT true NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL,
 "checkout_approved" boolean DEFAULT false NOT NULL,
 "requires_clinical_review" boolean DEFAULT true NOT NULL
);

CREATE TABLE orange_app."members" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "auth_subject" text,
 "display_name" text NOT NULL,
 "email" text,
 "status" text DEFAULT 'active'::text NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE orange_app."memberships" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "member_id" uuid NOT NULL,
 "plan_code" text NOT NULL,
 "status" text NOT NULL,
 "period_start" timestamp with time zone,
 "period_end" timestamp with time zone,
 "processor_subscription_id" text,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE orange_app."order_items" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "order_id" uuid NOT NULL,
 "catalog_item_id" uuid NOT NULL,
 "quantity" integer NOT NULL,
 "unit_price_cents" bigint NOT NULL
);

CREATE TABLE orange_app."orders" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "member_id" uuid NOT NULL,
 "status" text DEFAULT 'pending'::text NOT NULL,
 "currency" character(3) DEFAULT 'USD'::bpchar NOT NULL,
 "total_cents" bigint NOT NULL,
 "processor_checkout_id" text,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE orange_app."payment_events" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "processor" text NOT NULL,
 "event_id" text NOT NULL,
 "event_type" text NOT NULL,
 "order_id" uuid,
 "received_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE orange_app."redemptions" (
 "id" uuid DEFAULT gen_random_uuid() NOT NULL,
 "member_id" uuid NOT NULL,
 "grant_id" uuid NOT NULL,
 "quantity" integer NOT NULL,
 "status" text DEFAULT 'completed'::text NOT NULL,
 "staff_subject" text NOT NULL,
 "redeemed_at" timestamp with time zone DEFAULT now() NOT NULL,
 "idempotency_key" text
);

CREATE TABLE orange_app."staff_roles" (
 "auth_subject" text NOT NULL,
 "role" text NOT NULL,
 "active" boolean DEFAULT true NOT NULL,
 "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE orange_app."audit_events" ADD CONSTRAINT "audit_events_pkey" PRIMARY KEY (id);

ALTER TABLE orange_app."benefit_grants" ADD CONSTRAINT "benefit_grants_pkey" PRIMARY KEY (id);

ALTER TABLE orange_app."catalog_items" ADD CONSTRAINT "catalog_items_pkey" PRIMARY KEY (id);

ALTER TABLE orange_app."members" ADD CONSTRAINT "members_pkey" PRIMARY KEY (id);

ALTER TABLE orange_app."memberships" ADD CONSTRAINT "memberships_pkey" PRIMARY KEY (id);

ALTER TABLE orange_app."order_items" ADD CONSTRAINT "order_items_pkey" PRIMARY KEY (id);

ALTER TABLE orange_app."orders" ADD CONSTRAINT "orders_pkey" PRIMARY KEY (id);

ALTER TABLE orange_app."payment_events" ADD CONSTRAINT "payment_events_pkey" PRIMARY KEY (id);

ALTER TABLE orange_app."redemptions" ADD CONSTRAINT "redemptions_pkey" PRIMARY KEY (id);

ALTER TABLE orange_app."staff_roles" ADD CONSTRAINT "staff_roles_pkey" PRIMARY KEY (auth_subject);

ALTER TABLE orange_app."catalog_items" ADD CONSTRAINT "catalog_items_sku_key" UNIQUE (sku);

ALTER TABLE orange_app."members" ADD CONSTRAINT "members_auth_subject_key" UNIQUE (auth_subject);

ALTER TABLE orange_app."memberships" ADD CONSTRAINT "memberships_processor_subscription_id_key" UNIQUE (processor_subscription_id);

ALTER TABLE orange_app."orders" ADD CONSTRAINT "orders_processor_checkout_id_key" UNIQUE (processor_checkout_id);

ALTER TABLE orange_app."payment_events" ADD CONSTRAINT "payment_events_processor_event_id_key" UNIQUE (processor, event_id);

ALTER TABLE orange_app."benefit_grants" ADD CONSTRAINT "benefit_grants_check" CHECK (membership_id IS NOT NULL OR order_item_id IS NOT NULL);

ALTER TABLE orange_app."benefit_grants" ADD CONSTRAINT "benefit_grants_quantity_check" CHECK (quantity > 0);

ALTER TABLE orange_app."catalog_items" ADD CONSTRAINT "catalog_items_kind_check" CHECK (kind = ANY (ARRAY['service'::text, 'retail'::text, 'membership'::text, 'addon'::text]));

ALTER TABLE orange_app."catalog_items" ADD CONSTRAINT "catalog_items_price_cents_check" CHECK (price_cents >= 0);

ALTER TABLE orange_app."members" ADD CONSTRAINT "members_status_check" CHECK (status = ANY (ARRAY['active'::text, 'inactive'::text, 'blocked'::text]));

ALTER TABLE orange_app."memberships" ADD CONSTRAINT "memberships_status_check" CHECK (status = ANY (ARRAY['trialing'::text, 'active'::text, 'paused'::text, 'past_due'::text, 'canceled'::text]));

ALTER TABLE orange_app."order_items" ADD CONSTRAINT "order_items_quantity_check" CHECK (quantity > 0);

ALTER TABLE orange_app."order_items" ADD CONSTRAINT "order_items_unit_price_cents_check" CHECK (unit_price_cents >= 0);

ALTER TABLE orange_app."orders" ADD CONSTRAINT "orders_status_check" CHECK (status = ANY (ARRAY['pending'::text, 'paid'::text, 'refunded'::text, 'partially_refunded'::text, 'canceled'::text]));

ALTER TABLE orange_app."orders" ADD CONSTRAINT "orders_total_cents_check" CHECK (total_cents >= 0);

ALTER TABLE orange_app."redemptions" ADD CONSTRAINT "redemptions_quantity_check" CHECK (quantity > 0);

ALTER TABLE orange_app."redemptions" ADD CONSTRAINT "redemptions_status_check" CHECK (status = ANY (ARRAY['completed'::text, 'reversed'::text]));

ALTER TABLE orange_app."staff_roles" ADD CONSTRAINT "staff_roles_role_check" CHECK (role = ANY (ARRAY['ma'::text, 'clinician'::text, 'manager'::text, 'owner'::text]));

ALTER TABLE orange_app."benefit_grants" ADD CONSTRAINT "benefit_grants_catalog_item_id_fkey" FOREIGN KEY (catalog_item_id) REFERENCES orange_app.catalog_items(id);

ALTER TABLE orange_app."benefit_grants" ADD CONSTRAINT "benefit_grants_member_id_fkey" FOREIGN KEY (member_id) REFERENCES orange_app.members(id);

ALTER TABLE orange_app."benefit_grants" ADD CONSTRAINT "benefit_grants_membership_id_fkey" FOREIGN KEY (membership_id) REFERENCES orange_app.memberships(id);

ALTER TABLE orange_app."benefit_grants" ADD CONSTRAINT "benefit_grants_order_item_id_fkey" FOREIGN KEY (order_item_id) REFERENCES orange_app.order_items(id);

ALTER TABLE orange_app."memberships" ADD CONSTRAINT "memberships_member_id_fkey" FOREIGN KEY (member_id) REFERENCES orange_app.members(id);

ALTER TABLE orange_app."order_items" ADD CONSTRAINT "order_items_catalog_item_id_fkey" FOREIGN KEY (catalog_item_id) REFERENCES orange_app.catalog_items(id);

ALTER TABLE orange_app."order_items" ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orange_app.orders(id);

ALTER TABLE orange_app."orders" ADD CONSTRAINT "orders_member_id_fkey" FOREIGN KEY (member_id) REFERENCES orange_app.members(id);

ALTER TABLE orange_app."payment_events" ADD CONSTRAINT "payment_events_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orange_app.orders(id);

ALTER TABLE orange_app."redemptions" ADD CONSTRAINT "redemptions_grant_id_fkey" FOREIGN KEY (grant_id) REFERENCES orange_app.benefit_grants(id);

ALTER TABLE orange_app."redemptions" ADD CONSTRAINT "redemptions_member_id_fkey" FOREIGN KEY (member_id) REFERENCES orange_app.members(id);

CREATE INDEX idx_grants_member ON orange_app.benefit_grants USING btree (member_id, expires_at);

CREATE INDEX idx_grants_order_item ON orange_app.benefit_grants USING btree (order_item_id) WHERE (order_item_id IS NOT NULL);

CREATE UNIQUE INDEX idx_order_items_id_order ON orange_app.order_items USING btree (id, order_id);

CREATE INDEX idx_orders_member ON orange_app.orders USING btree (member_id, created_at DESC);

CREATE INDEX idx_redemptions_active_grant ON orange_app.redemptions USING btree (grant_id) WHERE (status = 'completed'::text);

CREATE INDEX idx_redemptions_grant ON orange_app.redemptions USING btree (grant_id);

CREATE UNIQUE INDEX uq_redemptions_idempotency ON orange_app.redemptions USING btree (idempotency_key) WHERE (idempotency_key IS NOT NULL);

CREATE OR REPLACE FUNCTION orange_app.attach_checkout_session(p_order uuid, p_member uuid, p_session text)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'orange_app'
AS $function$
DECLARE v_count integer;
BEGIN
 IF p_order IS NULL OR p_member IS NULL OR p_session IS NULL OR p_session !~ '^cs_test_[A-Za-z0-9_]+$' THEN RAISE EXCEPTION 'Invalid session'; END IF;
 UPDATE orange_app.orders SET processor_checkout_id=p_session WHERE id=p_order AND member_id=p_member AND status='pending' AND (processor_checkout_id IS NULL OR processor_checkout_id=p_session);
 GET DIAGNOSTICS v_count=ROW_COUNT;
 IF v_count<>1 THEN RAISE EXCEPTION 'Checkout attach conflict'; END IF;
 RETURN true;
END $function$;

CREATE OR REPLACE FUNCTION orange_app.confirm_paid_checkout(p_event_id text, p_checkout_id text, p_amount_cents bigint, p_currency text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'orange_app'
AS $function$
DECLARE v_order orange_app.orders%ROWTYPE;v_calculated bigint;v_existing uuid;v_item record;
BEGIN
 IF p_event_id IS NULL OR p_event_id !~ '^evt_[A-Za-z0-9]+$'
 OR p_checkout_id IS NULL OR p_checkout_id !~ '^cs_test_[A-Za-z0-9_]+$'
 OR p_amount_cents IS NULL OR p_amount_cents NOT BETWEEN 1 AND 99999999
 OR p_currency IS DISTINCT FROM 'USD' THEN RAISE EXCEPTION 'Invalid verified checkout'; END IF;
 SELECT order_id INTO v_existing FROM orange_app.payment_events WHERE processor='stripe' AND event_id=p_event_id;
 IF FOUND THEN
  SELECT * INTO v_order FROM orange_app.orders WHERE id=v_existing;
  IF NOT FOUND OR v_order.processor_checkout_id IS DISTINCT FROM p_checkout_id OR v_order.total_cents<>p_amount_cents OR v_order.currency<>'USD' OR v_order.status<>'paid'
  THEN RAISE EXCEPTION 'Conflicting duplicate event'; END IF;
  RETURN v_order.id;
 END IF;
 SELECT * INTO v_order FROM orange_app.orders WHERE processor_checkout_id=p_checkout_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown checkout session'; END IF;
 SELECT order_id INTO v_existing FROM orange_app.payment_events WHERE processor='stripe' AND event_id=p_event_id;
 IF FOUND THEN
  IF v_existing IS DISTINCT FROM v_order.id OR v_order.status<>'paid' OR v_order.total_cents<>p_amount_cents THEN RAISE EXCEPTION 'Conflicting duplicate event'; END IF;
  RETURN v_order.id;
 END IF;
 IF v_order.status NOT IN ('pending','paid') OR v_order.total_cents<>p_amount_cents OR v_order.currency<>'USD' THEN RAISE EXCEPTION 'Order mismatch'; END IF;
 SELECT coalesce(sum(oi.quantity*oi.unit_price_cents),0) INTO v_calculated FROM orange_app.order_items oi WHERE oi.order_id=v_order.id;
 IF v_calculated<>v_order.total_cents THEN RAISE EXCEPTION 'Line item total mismatch'; END IF;
 IF v_order.status='paid' THEN
  IF NOT EXISTS (SELECT 1 FROM orange_app.payment_events WHERE processor='stripe' AND order_id=v_order.id AND event_type='checkout.session.completed')
  THEN RAISE EXCEPTION 'Paid order without recorded payment'; END IF;
  RETURN v_order.id;
 END IF;
 UPDATE orange_app.orders SET status='paid' WHERE id=v_order.id;
 INSERT INTO orange_app.payment_events(processor,event_id,event_type,order_id) VALUES('stripe',p_event_id,'checkout.session.completed',v_order.id);
 FOR v_item IN SELECT oi.id,oi.catalog_item_id,oi.quantity FROM orange_app.order_items oi JOIN orange_app.catalog_items c ON c.id=oi.catalog_item_id WHERE oi.order_id=v_order.id AND c.kind IN ('service','addon') LOOP
  IF NOT EXISTS (SELECT 1 FROM orange_app.benefit_grants WHERE order_item_id=v_item.id) THEN
   INSERT INTO orange_app.benefit_grants(member_id,order_item_id,catalog_item_id,quantity)
   VALUES(v_order.member_id,v_item.id,v_item.catalog_item_id,v_item.quantity);
  END IF;
 END LOOP;
 INSERT INTO orange_app.audit_events(action,target_type,target_id) VALUES('checkout.paid','order',v_order.id);
 RETURN v_order.id;
END $function$;

CREATE OR REPLACE FUNCTION orange_app.redeem_credit(p_grant_id uuid, p_member_id uuid, p_quantity integer, p_staff_subject text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'orange_app'
AS $function$ DECLARE v_grant orange_app.benefit_grants%ROWTYPE; v_used bigint; v_staff_role text; v_id uuid; BEGIN IF p_quantity IS NULL OR p_quantity <= 0 OR nullif(trim(p_staff_subject),'') IS NULL THEN RAISE EXCEPTION 'Invalid redemption request'; END IF; SELECT role INTO v_staff_role FROM orange_app.staff_roles WHERE auth_subject=p_staff_subject AND active=true; IF v_staff_role IS NULL THEN RAISE EXCEPTION 'Staff not authorized'; END IF; SELECT * INTO v_grant FROM orange_app.benefit_grants WHERE id=p_grant_id AND member_id=p_member_id FOR UPDATE; IF NOT FOUND THEN RAISE EXCEPTION 'Credit not found for member'; END IF; IF v_grant.expires_at IS NOT NULL AND v_grant.expires_at <= now() THEN RAISE EXCEPTION 'Credit expired'; END IF; SELECT coalesce(sum(quantity),0) INTO v_used FROM orange_app.redemptions WHERE grant_id=p_grant_id AND status='completed'; IF v_used+p_quantity>v_grant.quantity THEN RAISE EXCEPTION 'Insufficient credit'; END IF; INSERT INTO orange_app.redemptions(member_id,grant_id,quantity,staff_subject) VALUES(p_member_id,p_grant_id,p_quantity,p_staff_subject) RETURNING id INTO v_id; INSERT INTO orange_app.audit_events(actor_subject,action,target_type,target_id) VALUES(p_staff_subject,'credit.redeemed','redemption',v_id); RETURN v_id; END $function$;

CREATE OR REPLACE FUNCTION orange_app.redeem_credit_v2(p_grant_id uuid, p_member_id uuid, p_quantity integer, p_staff_subject text, p_idempotency_key text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'orange_app'
AS $function$
DECLARE g orange_app.benefit_grants%ROWTYPE; existing orange_app.redemptions%ROWTYPE; used bigint; result_id uuid;
BEGIN
 IF p_quantity IS NULL OR p_quantity<=0 OR nullif(btrim(p_staff_subject),'') IS NULL OR nullif(btrim(p_idempotency_key),'') IS NULL OR length(p_idempotency_key)>128 THEN
  RAISE EXCEPTION 'Invalid redemption request';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM orange_app.staff_roles WHERE auth_subject=p_staff_subject AND active=true) THEN RAISE EXCEPTION 'Staff not authorized'; END IF;
 SELECT * INTO g FROM orange_app.benefit_grants WHERE id=p_grant_id AND member_id=p_member_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Credit not found for member'; END IF;
 SELECT * INTO existing FROM orange_app.redemptions WHERE idempotency_key=p_idempotency_key;
 IF FOUND THEN
  IF existing.grant_id<>p_grant_id OR existing.member_id<>p_member_id OR existing.quantity<>p_quantity OR existing.staff_subject<>p_staff_subject THEN RAISE EXCEPTION 'Idempotency key reused for different request'; END IF;
  RETURN existing.id;
 END IF;
 IF g.expires_at IS NOT NULL AND g.expires_at<=now() THEN RAISE EXCEPTION 'Credit expired'; END IF;
 IF g.order_item_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM orange_app.order_items oi JOIN orange_app.orders o ON o.id=oi.order_id
  WHERE oi.id=g.order_item_id AND o.member_id=p_member_id AND o.status='paid'
 ) THEN RAISE EXCEPTION 'Purchase not paid'; END IF;
 IF g.membership_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM orange_app.memberships m WHERE m.id=g.membership_id AND m.member_id=p_member_id
  AND m.status='active' AND (m.period_end IS NULL OR m.period_end>now())
 ) THEN RAISE EXCEPTION 'Membership not active'; END IF;
 SELECT coalesce(sum(quantity),0) INTO used FROM orange_app.redemptions WHERE grant_id=p_grant_id AND status='completed';
 IF used+p_quantity>g.quantity THEN RAISE EXCEPTION 'Insufficient credit'; END IF;
 INSERT INTO orange_app.redemptions(member_id,grant_id,quantity,staff_subject,idempotency_key)
 VALUES(p_member_id,p_grant_id,p_quantity,p_staff_subject,p_idempotency_key) RETURNING id INTO result_id;
 INSERT INTO orange_app.audit_events(actor_subject,action,target_type,target_id) VALUES(p_staff_subject,'credit.redeemed','redemption',result_id);
 RETURN result_id;
END $function$;

CREATE OR REPLACE FUNCTION orange_app.reserve_checkout_order(p_member uuid, p_sku text, p_quantity integer, p_expected_price bigint)
 RETURNS TABLE(id uuid, status text, member_id uuid, total_cents bigint, currency text)
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'orange_app'
AS $function$
DECLARE v_item orange_app.catalog_items%ROWTYPE;v_id uuid;
BEGIN
 IF p_member IS NULL OR p_sku IS NULL OR p_quantity NOT BETWEEN 1 AND 10 OR p_expected_price IS NULL OR p_expected_price<=0 THEN RAISE EXCEPTION 'Invalid checkout request'; END IF;
 IF p_expected_price > 99999999 / p_quantity THEN RAISE EXCEPTION 'Checkout total exceeds limit'; END IF;
 PERFORM 1 FROM orange_app.members m WHERE m.id=p_member AND m.status='active';
 IF NOT FOUND THEN RAISE EXCEPTION 'Inactive or unknown member'; END IF;
 SELECT * INTO v_item FROM orange_app.catalog_items c WHERE c.sku=p_sku AND c.active=true AND c.kind='addon' AND c.checkout_approved=true AND c.requires_clinical_review=false FOR SHARE;
 IF NOT FOUND OR v_item.price_cents<>p_expected_price THEN RAISE EXCEPTION 'Catalog mismatch'; END IF;
 INSERT INTO orange_app.orders(member_id,status,currency,total_cents) VALUES(p_member,'pending','USD',v_item.price_cents*p_quantity) RETURNING orange_app.orders.id INTO v_id;
 INSERT INTO orange_app.order_items(order_id,catalog_item_id,quantity,unit_price_cents) VALUES(v_id,v_item.id,p_quantity,v_item.price_cents);
 RETURN QUERY SELECT o.id,o.status,o.member_id,o.total_cents,o.currency::text FROM orange_app.orders o WHERE o.id=v_id;
END $function$;

CREATE OR REPLACE FUNCTION orange_app.set_catalog_checkout_approval(p_actor_subject text, p_item uuid, p_approved boolean, p_requires_clinical_review boolean, p_request_id text)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'orange_app'
AS $function$
DECLARE v_item orange_app.catalog_items%ROWTYPE;
BEGIN
 IF p_actor_subject IS NULL OR length(p_actor_subject)<3 OR p_item IS NULL OR p_approved IS NULL OR p_requires_clinical_review IS NULL OR p_request_id IS NULL OR length(p_request_id)<8 OR length(p_request_id)>128 THEN
  RAISE EXCEPTION 'Invalid approval request';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM orange_app.staff_roles WHERE auth_subject=p_actor_subject AND active=true AND role='owner') THEN
  RAISE EXCEPTION 'Owner authorization required';
 END IF;
 SELECT * INTO v_item FROM orange_app.catalog_items WHERE id=p_item FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown catalog item'; END IF;
 IF p_approved AND (v_item.kind<>'addon' OR NOT v_item.active OR p_requires_clinical_review) THEN
  RAISE EXCEPTION 'Ineligible catalog item';
 END IF;
 UPDATE orange_app.catalog_items SET checkout_approved=p_approved,requires_clinical_review=p_requires_clinical_review WHERE id=p_item;
 INSERT INTO orange_app.audit_events(actor_subject,action,target_type,target_id,request_id)
 VALUES(p_actor_subject,CASE WHEN p_approved THEN 'catalog_checkout_approved' ELSE 'catalog_checkout_revoked' END,'catalog_item',p_item,p_request_id);
 RETURN true;
END $function$;

CREATE OR REPLACE FUNCTION orange_app.validate_grant_source()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'orange_app'
AS $function$
DECLARE source_member uuid; source_catalog uuid; purchased_qty integer; granted_qty bigint;
BEGIN
 IF (NEW.membership_id IS NULL) = (NEW.order_item_id IS NULL) THEN RAISE EXCEPTION 'Grant must have exactly one source'; END IF;
 IF NEW.order_item_id IS NOT NULL THEN
  SELECT o.member_id,oi.catalog_item_id,oi.quantity INTO source_member,source_catalog,purchased_qty
  FROM orange_app.order_items oi JOIN orange_app.orders o ON o.id=oi.order_id
  WHERE oi.id=NEW.order_item_id AND o.status='paid' FOR UPDATE OF oi;
  IF NOT FOUND THEN RAISE EXCEPTION 'Grant requires paid order'; END IF;
  IF NEW.catalog_item_id IS DISTINCT FROM source_catalog THEN RAISE EXCEPTION 'Grant catalog item mismatch'; END IF;
  SELECT coalesce(sum(quantity),0) INTO granted_qty FROM orange_app.benefit_grants
  WHERE order_item_id=NEW.order_item_id AND id IS DISTINCT FROM NEW.id;
  IF granted_qty+NEW.quantity>purchased_qty THEN RAISE EXCEPTION 'Grant quantity exceeds paid purchase quantity'; END IF;
 ELSE
  SELECT member_id INTO source_member FROM orange_app.memberships
  WHERE id=NEW.membership_id AND status='active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Grant requires active membership'; END IF;
 END IF;
 IF source_member IS DISTINCT FROM NEW.member_id THEN RAISE EXCEPTION 'Grant member mismatch'; END IF;
 RETURN NEW;
END $function$;

CREATE TRIGGER check_grant_source BEFORE INSERT OR UPDATE OF member_id, membership_id, order_item_id, catalog_item_id ON orange_app.benefit_grants FOR EACH ROW EXECUTE FUNCTION orange_app.validate_grant_source();

REVOKE ALL ON ALL TABLES IN SCHEMA orange_app FROM PUBLIC;

REVOKE ALL ON ALL SEQUENCES IN SCHEMA orange_app FROM PUBLIC;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA orange_app FROM PUBLIC;
