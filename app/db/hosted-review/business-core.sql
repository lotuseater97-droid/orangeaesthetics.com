-- REVIEW CANDIDATE: fresh dedicated business-core schema only. Not a production migration.
-- Derived from existing reviewed staging SQL; no auth.users or fixture account tables.
-- Existing oa_private schema or business tables must fail rather than overwrite data.
-- Apply atomically only to a fresh disposable candidate; upgrade reconciliation is separate.
-- Source: app/business-schema.staging.sql @ 66a715bf0d41a6470efb2e89747e26cf7d0ac63e
-- Source: app/idempotency-migration.staging.sql @ 194e5f543890efee1f680daa5acc8c6ea01d4bbc
-- Source: app/invoice-pricing-migration.staging.sql @ 537240ff54d80e1ee0c0fbf097fa1b08a2b02894
-- Source: app/booking-reservations.staging.sql @ bf53e55037ded290bb9c3571a85eb16b61a6fe65

create extension if not exists pgcrypto;
CREATE SCHEMA oa_private;
REVOKE ALL ON SCHEMA oa_private FROM PUBLIC;
CREATE TABLE oa_private.workforce_identities (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 issuer text NOT NULL CHECK(length(issuer) BETWEEN 1 AND 512),
 subject text NOT NULL CHECK(length(subject) BETWEEN 1 AND 255),
 active boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(issuer,subject)
);
ALTER TABLE oa_private.workforce_identities ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON oa_private.workforce_identities FROM PUBLIC;
CREATE TABLE public.oa_organizations (
 id uuid primary key default gen_random_uuid(),
 name text not null,
 created_at timestamptz not null default now()
);
CREATE TABLE public.oa_team_members (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.oa_organizations(id),
 user_id uuid not null references oa_private.workforce_identities(id),
 role text not null check (role in ('owner','manager','clinician','ma','receptionist')),
 active boolean not null default true,
 created_at timestamptz not null default now(),
 unique(organization_id,user_id)
);
CREATE TABLE public.oa_contacts (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.oa_organizations(id),
 display_name text not null,
 email text,
 phone text,
 created_at timestamptz not null default now(),
 unique(organization_id,id)
);
CREATE TABLE public.oa_inquiries (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.oa_organizations(id),
 contact_id uuid,
 status text not null default 'new' check (status in ('new','contacted','qualified','converted','closed')),
 source text,
 assigned_to uuid,
 created_at timestamptz not null default now(),
 unique(organization_id,id),
 foreign key (organization_id,contact_id) references public.oa_contacts(organization_id,id)
);
CREATE TABLE public.oa_appointments (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.oa_organizations(id),
 contact_id uuid not null,
 service_code text not null,
 requested_at timestamptz not null,
 status text not null default 'requested' check(status in ('requested','under_review','confirmed','completed','cancelled','declined','no_show')),
 assigned_to uuid,
 created_at timestamptz not null default now(),
 unique(organization_id,id),
 foreign key (organization_id,contact_id) references public.oa_contacts(organization_id,id)
);
CREATE TABLE public.oa_vendors (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.oa_organizations(id),
 name text not null,
 created_at timestamptz not null default now(),
 unique(organization_id,id)
);
CREATE TABLE public.oa_invoices (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.oa_organizations(id),
 contact_id uuid not null,
 status text not null default 'draft' check(status in ('draft','issued','partially_paid','paid','refunded','void')),
 currency text not null default 'USD' check(currency='USD'),
 total_cents bigint not null check(total_cents>=0),
 balance_cents bigint not null check(balance_cents>=0 and balance_cents<=total_cents),
 due_at timestamptz,
 created_at timestamptz not null default now(),
 unique(organization_id,id),
 foreign key (organization_id,contact_id) references public.oa_contacts(organization_id,id)
);
CREATE TABLE public.oa_payments (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.oa_organizations(id),
 invoice_id uuid not null,
 amount_cents bigint not null check(amount_cents>0),
 method text not null check(method in ('card','cash','check','other')),
 status text not null check(status in ('pending','succeeded','failed','refunded')),
 external_reference text,
 deposited_at timestamptz,
 created_at timestamptz not null default now(),
 unique(organization_id,id),
 foreign key (organization_id,invoice_id) references public.oa_invoices(organization_id,id)
);
CREATE TABLE public.oa_expenses (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.oa_organizations(id),
 vendor_id uuid,
 category text not null,
 amount_cents bigint not null check(amount_cents>=0),
 incurred_on date not null,
 status text not null default 'draft' check(status in ('draft','submitted','approved','paid','rejected')),
 created_at timestamptz not null default now(),
 unique(organization_id,id),
 foreign key (organization_id,vendor_id) references public.oa_vendors(organization_id,id)
);
CREATE TABLE public.oa_inventory_items (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.oa_organizations(id),
 sku text not null,
 description text not null,
 reorder_threshold integer not null default 0 check(reorder_threshold>=0),
 created_at timestamptz not null default now(),
 unique(organization_id,id), unique(organization_id,sku)
);
CREATE TABLE public.oa_inventory_movements (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.oa_organizations(id),
 item_id uuid not null,
 quantity_delta integer not null check(quantity_delta<>0),
 reason text not null,
 created_at timestamptz not null default now(),
 unique(organization_id,id),
 foreign key (organization_id,item_id) references public.oa_inventory_items(organization_id,id)
);
CREATE TABLE public.oa_tasks (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.oa_organizations(id),
 title text not null,
 status text not null default 'open' check(status in ('open','in_progress','done','cancelled')),
 due_at timestamptz,
 assigned_to uuid,
 created_at timestamptz not null default now()
);
CREATE TABLE public.oa_idempotency_keys (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.oa_organizations(id),
 key text not null,
 request_hash text not null,
 result_ref text,
 created_at timestamptz not null default now(),
 unique(organization_id,key)
);
CREATE TABLE public.oa_audit_events (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.oa_organizations(id),
 actor_id uuid,
 entity_type text not null,
 entity_id uuid,
 action text not null,
 occurred_at timestamptz not null default now()
);
do $$ declare t text; begin
 foreach t in array array['oa_organizations','oa_team_members','oa_contacts','oa_inquiries','oa_appointments','oa_vendors','oa_invoices','oa_payments','oa_expenses','oa_inventory_items','oa_inventory_movements','oa_tasks','oa_idempotency_keys','oa_audit_events']
 loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from PUBLIC',t);
 end loop;
end $$;

ALTER TABLE public.oa_idempotency_keys
 ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'pending'
 CHECK (status IN ('pending','committed'));
ALTER TABLE public.oa_idempotency_keys
 ADD COLUMN IF NOT EXISTS result_json jsonb;

CREATE TABLE public.oa_service_prices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES public.oa_organizations(id),
 code text NOT NULL CHECK(code ~ '^[A-Za-z0-9_-]{1,64}$'),
 description text NOT NULL,
 unit_price_cents bigint NOT NULL CHECK(unit_price_cents>=0),
 active boolean NOT NULL DEFAULT true,
 UNIQUE(organization_id,code)
);
CREATE TABLE public.oa_invoice_lines (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES public.oa_organizations(id),
 invoice_id uuid NOT NULL,
 line_number integer NOT NULL CHECK(line_number>0),
 service_code text NOT NULL,
 description text NOT NULL,
 quantity integer NOT NULL CHECK(quantity>0),
 unit_price_cents bigint NOT NULL CHECK(unit_price_cents>=0),
 total_cents bigint NOT NULL CHECK(total_cents>=0),
 UNIQUE(organization_id,invoice_id,line_number),
 FOREIGN KEY(organization_id,invoice_id) REFERENCES public.oa_invoices(organization_id,id)
);
ALTER TABLE public.oa_service_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.oa_invoice_lines ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.oa_service_prices,public.oa_invoice_lines FROM PUBLIC;

CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE UNIQUE INDEX IF NOT EXISTS oa_appointments_organization_id_id_unique
 ON public.oa_appointments(organization_id,id);
CREATE TABLE public.oa_resource_reservations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES public.oa_organizations(id),
 appointment_id uuid NOT NULL,
 CONSTRAINT oa_one_reservation_per_appointment UNIQUE (organization_id,appointment_id),
 provider_id uuid NOT NULL,
 room_id uuid NOT NULL,
 starts_at timestamptz NOT NULL,
 ends_at timestamptz NOT NULL,
 status text NOT NULL CHECK (status IN ('under_review','confirmed','cancelled','declined','no_show','completed')),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK (ends_at > starts_at),
 CONSTRAINT oa_reservation_max_duration CHECK (ends_at <= starts_at + interval '8 hours'),
 FOREIGN KEY (organization_id, appointment_id) REFERENCES public.oa_appointments(organization_id,id)
);
DO $migration$
BEGIN
 IF NOT EXISTS (
  SELECT 1 FROM pg_constraint
  WHERE conrelid = 'public.oa_resource_reservations'::regclass
    AND conname = 'oa_provider_no_overlap'
 ) THEN
  ALTER TABLE public.oa_resource_reservations
 ADD CONSTRAINT oa_provider_no_overlap EXCLUDE USING gist (
 organization_id WITH =, provider_id WITH =,
 tstzrange(starts_at,ends_at,'[)') WITH &&
 ) WHERE (status IN ('under_review','confirmed'));
 END IF;
END
$migration$;
DO $migration$
BEGIN
 IF NOT EXISTS (
  SELECT 1 FROM pg_constraint
  WHERE conrelid = 'public.oa_resource_reservations'::regclass
    AND conname = 'oa_room_no_overlap'
 ) THEN
  ALTER TABLE public.oa_resource_reservations
 ADD CONSTRAINT oa_room_no_overlap EXCLUDE USING gist (
 organization_id WITH =, room_id WITH =,
 tstzrange(starts_at,ends_at,'[)') WITH &&
 ) WHERE (status IN ('under_review','confirmed'));
 END IF;
END
$migration$;
CREATE INDEX IF NOT EXISTS oa_reservations_by_appointment
 ON public.oa_resource_reservations(organization_id,appointment_id);
ALTER TABLE public.oa_resource_reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.oa_resource_reservations FROM PUBLIC;

-- If browser-role names exist in the hosting account, explicitly revoke default/direct grants
-- on these specific new objects. No role creation or unrelated-table changes.
DO $review$
DECLARE r text; t text;
BEGIN
 FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated') LOOP
  EXECUTE format('REVOKE ALL ON SCHEMA oa_private FROM %I',r);
  EXECUTE format('REVOKE ALL ON oa_private.workforce_identities FROM %I',r);
  FOREACH t IN ARRAY ARRAY['oa_organizations','oa_team_members','oa_contacts','oa_inquiries','oa_appointments','oa_vendors','oa_invoices','oa_payments','oa_expenses','oa_inventory_items','oa_inventory_movements','oa_tasks','oa_idempotency_keys','oa_audit_events','oa_service_prices','oa_invoice_lines','oa_resource_reservations'] LOOP
   EXECUTE format('REVOKE ALL ON public.%I FROM %I',t,r);
  END LOOP;
 END LOOP;
END
$review$;
-- No runtime grants, default accounts, roles, pricing, clinical rules or data.
-- The migration owner is NOT an approved production runtime role.
