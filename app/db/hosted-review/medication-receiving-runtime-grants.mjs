// Disposable-only receipt detail linked to the existing canonical inventory ledger.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function medicationReceivingGrantPlan({roleName,organizationId,allowSyntheticMedicationReceiving=false}={}){
 if(allowSyntheticMedicationReceiving!==true||!/^oa_fixture_medcatalog_[a-f0-9]{24}$/.test(roleName??'')||!uuid.test(organizationId??''))throw TypeError('Explicit disposable medication receiving login and clinic required');
 const role='"'+roleName+'"',org="'"+organizationId+"'::uuid",database='oa_fixture_db_'+roleName.slice(-24);
 return [
 `DO $med$ BEGIN
 IF current_database()<>'${database}' OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='${roleName}' AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls AND NOT rolreplication AND NOT rolinherit)
 OR EXISTS(SELECT 1 FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.member WHERE r.rolname='${roleName}')
 OR NOT EXISTS(SELECT 1 FROM public.oa_organizations WHERE id=${org})
 OR NOT EXISTS(SELECT 1 FROM oa_private.medication_catalog_staff WHERE organization_id=${org})
 OR NOT has_table_privilege('${roleName}','oa_private.medication_catalog_current','SELECT')
 OR has_any_column_privilege('${roleName}','public.oa_inventory_items','SELECT,INSERT,UPDATE')
 OR has_any_column_privilege('${roleName}','public.oa_inventory_movements','SELECT,INSERT,UPDATE')
 OR has_any_column_privilege('${roleName}','public.oa_expenses','SELECT,INSERT,UPDATE')
 THEN RAISE EXCEPTION 'Unsafe disposable medication receiving login'; END IF;
 END $med$;`,
 `CREATE TABLE oa_private.medication_lot_recalls (
 organization_id uuid NOT NULL CHECK(organization_id=${org}),item_id uuid NOT NULL,lot text NOT NULL CHECK(lot ~ '^FIXTURE-LOT-[A-Z0-9_-]{1,8}$'),
 recall_id uuid NOT NULL,actor_id uuid NOT NULL,catalog_revision integer NOT NULL,source_ref text NOT NULL CHECK(source_ref ~ '^fixture-recall-[a-z0-9_-]{1,70}$'),
 recorded_at timestamptz NOT NULL CHECK(isfinite(recorded_at)),request_evidence jsonb NOT NULL CHECK(jsonb_typeof(request_evidence)='object'),
 result jsonb NOT NULL CHECK(jsonb_typeof(result)='object'),
 PRIMARY KEY(organization_id,item_id,lot),UNIQUE(organization_id,recall_id),
 FOREIGN KEY(organization_id,item_id,catalog_revision) REFERENCES oa_private.medication_catalog_revisions(organization_id,item_id,revision),
 FOREIGN KEY(organization_id,actor_id) REFERENCES public.oa_team_members(organization_id,user_id)
 );`,
 `CREATE TABLE oa_private.medication_receipts (
 organization_id uuid NOT NULL CHECK(organization_id=${org}),receipt_id uuid NOT NULL,item_id uuid NOT NULL,catalog_revision integer NOT NULL,
 vendor_id uuid NOT NULL,actor_id uuid NOT NULL,movement_id uuid NOT NULL,receipt_ref text NOT NULL CHECK(receipt_ref ~ '^fixture-receipt-[a-z0-9_-]{1,70}$'),
 lot text NOT NULL CHECK(lot ~ '^FIXTURE-LOT-[A-Z0-9_-]{1,8}$'),expires_on date NOT NULL CHECK(isfinite(expires_on)),bud_at timestamptz NOT NULL CHECK(isfinite(bud_at)),storage_ref text NOT NULL CHECK(storage_ref ~ '^fixture-storage-[a-z0-9_-]{1,60}$'),
 received_at timestamptz NOT NULL CHECK(isfinite(received_at)),quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 100),unit text NOT NULL CHECK(unit IN ('microliter','each')),quantity_units integer NOT NULL CHECK(quantity_units BETWEEN 1 AND 999999999),
 total_cost_cents integer CHECK(total_cost_cents BETWEEN 0 AND 1000000000),expense_id uuid,request_evidence jsonb NOT NULL CHECK(jsonb_typeof(request_evidence)='object'),result jsonb NOT NULL CHECK(jsonb_typeof(result)='object'),
 PRIMARY KEY(organization_id,receipt_id),UNIQUE(organization_id,receipt_id,item_id),UNIQUE(organization_id,vendor_id,receipt_ref),UNIQUE(organization_id,movement_id),UNIQUE(organization_id,expense_id),
 CHECK(expense_id IS NULL OR total_cost_cents IS NOT NULL),
 CHECK(received_at<bud_at AND received_at<(expires_on::timestamp AT TIME ZONE 'America/Los_Angeles')),
 FOREIGN KEY(organization_id,item_id,catalog_revision) REFERENCES oa_private.medication_catalog_revisions(organization_id,item_id,revision),
 FOREIGN KEY(organization_id,vendor_id) REFERENCES public.oa_vendors(organization_id,id),
 FOREIGN KEY(organization_id,actor_id) REFERENCES public.oa_team_members(organization_id,user_id),
 FOREIGN KEY(organization_id,movement_id) REFERENCES public.oa_inventory_movements(organization_id,id),
 FOREIGN KEY(organization_id,expense_id) REFERENCES public.oa_expenses(organization_id,id)
 );`,
 `CREATE TABLE oa_private.medication_containers (
 organization_id uuid NOT NULL CHECK(organization_id=${org}),vial_id uuid NOT NULL CHECK(vial_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
 receipt_id uuid NOT NULL,item_id uuid NOT NULL,position integer NOT NULL CHECK(position BETWEEN 1 AND 100),
 serial text CHECK(serial ~ '^FIXTURE-SERIAL-[A-Z0-9_-]{1,5}$'),acquisition_cost_cents integer CHECK(acquisition_cost_cents BETWEEN 0 AND 1000000000),
 PRIMARY KEY(organization_id,vial_id),UNIQUE(organization_id,receipt_id,position),UNIQUE(organization_id,item_id,serial),
 FOREIGN KEY(organization_id,receipt_id,item_id) REFERENCES oa_private.medication_receipts(organization_id,receipt_id,item_id)
 );`,
 `CREATE VIEW oa_private.medication_received_containers WITH(security_barrier=true) AS
 SELECT c.organization_id,c.vial_id,c.receipt_id,c.item_id,c.position,c.serial,c.acquisition_cost_cents,
 r.catalog_revision,r.vendor_id,r.lot,r.expires_on,r.bud_at,r.received_at,r.storage_ref,r.unit,r.quantity_units,
 h.sku,h.evidence->>'container_type' AS container_type,h.evidence->>'label_ref' AS label_ref
 FROM oa_private.medication_containers c JOIN oa_private.medication_receipts r ON r.organization_id=c.organization_id AND r.receipt_id=c.receipt_id
 JOIN oa_private.medication_catalog_revisions h ON h.organization_id=r.organization_id AND h.item_id=r.item_id AND h.revision=r.catalog_revision
 WHERE c.organization_id=${org};`,
 `CREATE VIEW oa_private.medication_container_status WITH(security_barrier=true) AS
 SELECT v.organization_id,v.vial_id,0::integer AS revision,'received_unopened'::text AS state,v.quantity_units AS remaining_units,
 0::integer AS used_units,0::integer AS wasted_units,NULL::timestamptz AS opened_at,NULL::timestamptz AS discard_at,NULL::text AS policy_ref,NULL::text AS session_ref,
 CASE WHEN v.acquisition_cost_cents IS NULL THEN NULL::integer ELSE 0 END AS used_cost_cents,
 CASE WHEN v.acquisition_cost_cents IS NULL THEN NULL::integer ELSE 0 END AS wasted_cost_cents,
 LEAST(v.bud_at,v.expires_on::timestamp AT TIME ZONE 'America/Los_Angeles') AS hold_at
 FROM oa_private.medication_received_containers v;`,
 `CREATE FUNCTION oa_private.medication_item_ledger_matches(p_org uuid,p_item uuid) RETURNS boolean
 LANGUAGE sql SET search_path=pg_catalog,pg_temp AS $ledger$
 WITH expected AS (SELECT r.movement_id,r.quantity AS delta,'medication_receipt'::text AS reason FROM oa_private.medication_receipts r WHERE r.organization_id=p_org AND r.item_id=p_item), actual AS (SELECT m.id,m.quantity_delta,m.reason FROM public.oa_inventory_movements m WHERE m.organization_id=p_org AND m.item_id=p_item)
 SELECT NOT EXISTS(SELECT 1 FROM expected e FULL JOIN actual a ON a.id=e.movement_id WHERE e.movement_id IS NULL OR a.id IS NULL OR e.delta IS DISTINCT FROM a.quantity_delta OR e.reason IS DISTINCT FROM a.reason)
 AND NOT EXISTS(SELECT 1 FROM oa_private.medication_receipts r WHERE r.organization_id=p_org AND r.item_id=p_item AND
 ((SELECT count(*) FROM oa_private.medication_containers c WHERE c.organization_id=p_org AND c.receipt_id=r.receipt_id)<>r.quantity
 OR EXISTS(SELECT 1 FROM oa_private.medication_containers c WHERE c.organization_id=p_org AND c.receipt_id=r.receipt_id AND (c.acquisition_cost_cents IS NULL) IS DISTINCT FROM (r.total_cost_cents IS NULL))
 OR (SELECT sum(c.acquisition_cost_cents) FROM oa_private.medication_containers c WHERE c.organization_id=p_org AND c.receipt_id=r.receipt_id) IS DISTINCT FROM r.total_cost_cents::bigint))
 $ledger$;`,
 `REVOKE ALL ON FUNCTION oa_private.medication_item_ledger_matches(uuid,uuid) FROM PUBLIC,anon,authenticated;`,
 `CREATE FUNCTION oa_private.medication_expense_reserved(p_expense uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $reserve$ SELECT false $reserve$;`,
 `REVOKE ALL ON FUNCTION oa_private.medication_expense_reserved(uuid) FROM PUBLIC,anon,authenticated;`,
 `CREATE FUNCTION oa_private.receive_medication_containers(p_actor uuid,p_item uuid,p_request uuid,p_revision integer,p_receipt_ref text,p_lot text,p_expiry date,p_bud timestamptz,p_storage_ref text,p_serials jsonb,p_total integer,p_expense uuid,p_at timestamptz)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $med$
 DECLARE clinic constant uuid:=${org}; prior record; catalog record; vendor uuid; move_id uuid; vial uuid; qty integer; units integer; unit_name text; n integer; serial_text text; cents integer; body jsonb; containers jsonb:='[]'::jsonb; output jsonb;
 BEGIN
 IF current_database()<>'${database}' THEN RAISE EXCEPTION 'Disposable medication receiving required'; END IF;
 IF p_actor IS NULL OR p_item IS NULL OR p_request IS NULL OR p_revision IS NULL OR p_revision<1
 OR p_receipt_ref IS NULL OR p_receipt_ref !~ '^fixture-receipt-[a-z0-9_-]{1,70}$'
 OR p_lot IS NULL OR p_lot !~ '^FIXTURE-LOT-[A-Z0-9_-]{1,8}$'
 OR p_expiry IS NULL OR NOT isfinite(p_expiry) OR p_bud IS NULL OR NOT isfinite(p_bud)
 OR p_storage_ref IS NULL OR p_storage_ref !~ '^fixture-storage-[a-z0-9_-]{1,60}$'
 OR p_serials IS NULL OR jsonb_typeof(p_serials)<>'array'
 OR (p_total IS NOT NULL AND (p_total<0 OR p_total>1000000000)) OR (p_expense IS NOT NULL AND p_total IS NULL)
 OR p_at IS NULL OR NOT isfinite(p_at) THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
 qty:=jsonb_array_length(p_serials);
 IF qty NOT BETWEEN 1 AND 100 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_serials) x(value) WHERE jsonb_typeof(x.value)<>'null' AND (jsonb_typeof(x.value)<>'string' OR (x.value#>>'{}') !~ '^FIXTURE-SERIAL-[A-Z0-9_-]{1,5}$'))
 OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(p_serials) x(value) WHERE x.value IS NOT NULL GROUP BY x.value HAVING count(*)>1)
 THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-medication-catalog:'||clinic::text,0));
 PERFORM 1 FROM public.oa_team_members m JOIN oa_private.workforce_identities i ON i.id=m.user_id
 WHERE m.organization_id=clinic AND m.user_id=p_actor AND m.active AND i.active AND m.role IN ('owner','manager') FOR SHARE OF m,i;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 body:=jsonb_build_object('item_id',p_item,'catalog_revision',p_revision,'receipt_ref',p_receipt_ref,'lot',p_lot,'expires_on',p_expiry,'bud_at',to_char(p_bud AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'storage_ref',p_storage_ref,'serials',p_serials,'total_cost_cents',p_total,'expense_id',p_expense);
 SELECT * INTO prior FROM oa_private.medication_receipts r WHERE r.organization_id=clinic AND r.receipt_id=p_request;
 IF FOUND THEN
  IF prior.actor_id<>p_actor OR prior.request_evidence IS DISTINCT FROM body THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  RETURN prior.result;
 END IF;
 IF p_bud<=p_at OR (p_expiry::timestamp AT TIME ZONE 'America/Los_Angeles')<=p_at THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 SELECT * INTO catalog FROM oa_private.medication_catalog_current c WHERE c.organization_id=clinic AND c.item_id=p_item;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 IF catalog.status<>'approved' OR catalog.revision<>p_revision THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 -- Permanent hold across exact product revisions; historical request replay remains read-only.
 IF EXISTS(SELECT 1 FROM oa_private.medication_lot_recalls h WHERE h.organization_id=clinic AND h.item_id=p_item AND h.lot=p_lot) THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 vendor:=catalog.vendor_id;units:=(catalog.evidence->>'quantity_units')::integer;unit_name:=catalog.evidence->>'unit';
 PERFORM 1 FROM public.oa_inventory_items i WHERE i.organization_id=clinic AND i.id=p_item AND i.sku=catalog.sku FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 IF EXISTS(SELECT 1 FROM oa_private.medication_receipts r WHERE r.organization_id=clinic AND ((r.vendor_id=vendor AND r.receipt_ref=p_receipt_ref) OR (p_expense IS NOT NULL AND r.expense_id=p_expense)))
 OR EXISTS(SELECT 1 FROM oa_private.medication_containers c WHERE c.organization_id=clinic AND c.item_id=p_item AND c.serial IN (SELECT x.value FROM jsonb_array_elements_text(p_serials) x(value)))
 THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 -- Retained receipt and, when installed, terminal container movements must reconcile.
 IF NOT oa_private.medication_item_ledger_matches(clinic,p_item) THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 IF p_expense IS NOT NULL THEN
  IF oa_private.medication_expense_reserved(p_expense) THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  -- Explicit reference only. No payment, approval, classification or implied completed reconciliation.
  PERFORM 1 FROM public.oa_expenses e WHERE e.organization_id=clinic AND e.id=p_expense AND e.vendor_id=vendor AND e.category='iv_inventory' AND e.status IN ('approved','paid') AND e.amount_cents=p_total FOR SHARE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 END IF;
 INSERT INTO public.oa_inventory_movements(organization_id,item_id,quantity_delta,reason,created_at)
 VALUES(clinic,p_item,qty,'medication_receipt',p_at) RETURNING id INTO move_id;
 FOR n IN 1..qty LOOP
  vial:=gen_random_uuid();serial_text:=p_serials->>(n-1);
  cents:=CASE WHEN p_total IS NULL THEN NULL ELSE p_total/qty+CASE WHEN n<=p_total%qty THEN 1 ELSE 0 END END;
  containers:=containers||jsonb_build_array(jsonb_build_object('vial_id',vial,'qr','oam1_'||vial::text,'position',n,'serial',serial_text,'unit',unit_name,'quantity_units',units,'acquisition_cost_cents',cents));
 END LOOP;
 output:=jsonb_build_object('receipt_id',p_request,'movement_id',move_id,'item_id',p_item,'catalog_revision',p_revision,'vendor_id',vendor,'lot',p_lot,'expires_on',p_expiry,'bud_at',to_char(p_bud AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'quantity',qty,'total_cost_cents',p_total,'expense_id',p_expense,'expense_reconciled',false,'containers',containers,'mode','synthetic_test','clinical_use_enabled',false);
 INSERT INTO oa_private.medication_receipts(organization_id,receipt_id,item_id,catalog_revision,vendor_id,actor_id,movement_id,receipt_ref,lot,expires_on,bud_at,storage_ref,received_at,quantity,unit,quantity_units,total_cost_cents,expense_id,request_evidence,result)
 VALUES(clinic,p_request,p_item,p_revision,vendor,p_actor,move_id,p_receipt_ref,p_lot,p_expiry,p_bud,p_storage_ref,p_at,qty,unit_name,units,p_total,p_expense,body,output);
 INSERT INTO oa_private.medication_containers(organization_id,vial_id,receipt_id,item_id,position,serial,acquisition_cost_cents)
 SELECT clinic,(x.value->>'vial_id')::uuid,p_request,p_item,(x.value->>'position')::integer,x.value->>'serial',(x.value->>'acquisition_cost_cents')::integer FROM jsonb_array_elements(containers) x(value);
 RETURN output;
 END $med$;`,
 `ALTER TABLE oa_private.medication_lot_recalls ENABLE ROW LEVEL SECURITY;`,
 `REVOKE ALL ON oa_private.medication_lot_recalls FROM PUBLIC,anon,authenticated;`,
 `CREATE POLICY medication_lot_recalls_read ON oa_private.medication_lot_recalls FOR SELECT TO ${role} USING(organization_id=${org});`,
 `GRANT SELECT ON oa_private.medication_lot_recalls TO ${role};`,
 `ALTER TABLE oa_private.medication_receipts ENABLE ROW LEVEL SECURITY;`,
 `ALTER TABLE oa_private.medication_containers ENABLE ROW LEVEL SECURITY;`,
 `REVOKE ALL ON oa_private.medication_receipts,oa_private.medication_containers,oa_private.medication_received_containers,oa_private.medication_container_status FROM PUBLIC,anon,authenticated;`,
 `REVOKE ALL ON FUNCTION oa_private.receive_medication_containers(uuid,uuid,uuid,integer,text,text,date,timestamptz,text,jsonb,integer,uuid,timestamptz) FROM PUBLIC,anon,authenticated;`,
 `CREATE POLICY medication_receipts_read ON oa_private.medication_receipts FOR SELECT TO ${role} USING(organization_id=${org});`,
 `CREATE POLICY medication_containers_read ON oa_private.medication_containers FOR SELECT TO ${role} USING(organization_id=${org});`,
 `GRANT SELECT ON oa_private.medication_receipts,oa_private.medication_containers,oa_private.medication_received_containers,oa_private.medication_container_status TO ${role};`,
 `GRANT EXECUTE ON FUNCTION oa_private.receive_medication_containers(uuid,uuid,uuid,integer,text,text,date,timestamptz,text,jsonb,integer,uuid,timestamptz) TO ${role};`
 ];
}
