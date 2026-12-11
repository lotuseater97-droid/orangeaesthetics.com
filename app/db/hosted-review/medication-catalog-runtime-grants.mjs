// Restricted disposable product evidence and independently reviewed barcode mappings.
// Supplier references alone are never eligible. No stock or clinical write paths.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function medicationCatalogGrantPlan({roleName,organizationId,allowSyntheticMedicationCatalog=false}={}){
 if(allowSyntheticMedicationCatalog!==true||!/^oa_fixture_medcatalog_[a-f0-9]{24}$/.test(roleName??'')||!uuid.test(organizationId??''))throw TypeError('Explicit disposable medication catalog login and clinic required');
 const role='"'+roleName+'"',org="'"+organizationId+"'::uuid",database='oa_fixture_db_'+roleName.slice(-24);
 return [
 `DO $med$ BEGIN
 IF current_database()<>'${database}' OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='${roleName}' AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls AND NOT rolreplication AND NOT rolinherit)
 OR EXISTS(SELECT 1 FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.member WHERE r.rolname='${roleName}')
 OR NOT EXISTS(SELECT 1 FROM public.oa_organizations WHERE id=${org})
 OR has_any_column_privilege('${roleName}','public.oa_inventory_items','SELECT,UPDATE')
 OR has_any_column_privilege('${roleName}','public.oa_inventory_movements','SELECT,INSERT')
 OR has_any_column_privilege('${roleName}','public.oa_vendors','SELECT,UPDATE')
 THEN RAISE EXCEPTION 'Unsafe disposable medication catalog login'; END IF;
 END $med$;`,
 `CREATE TABLE oa_private.medication_catalog_revisions (
 organization_id uuid NOT NULL CHECK(organization_id=${org}),item_id uuid NOT NULL,revision integer NOT NULL CHECK(revision>0),
 request_id uuid NOT NULL,actor_id uuid NOT NULL,proposer_id uuid NOT NULL,vendor_id uuid NOT NULL,
 action text NOT NULL CHECK(action IN ('propose','approve','reject','retire')),
 status text NOT NULL CHECK(status IN ('pending','approved','rejected','retired')),
 sku text NOT NULL CHECK(sku ~ '^FIXTURE-MED-[A-Z0-9_-]{1,60}$'),
 evidence jsonb NOT NULL CHECK(jsonb_typeof(evidence)='object'),request_evidence jsonb NOT NULL CHECK(jsonb_typeof(request_evidence)='object'),
 expected_revision integer NOT NULL CHECK(expected_revision=revision-1),occurred_at timestamptz NOT NULL CHECK(isfinite(occurred_at)),
 PRIMARY KEY(organization_id,item_id,revision),UNIQUE(organization_id,request_id),
 FOREIGN KEY(organization_id,item_id) REFERENCES public.oa_inventory_items(organization_id,id),
 FOREIGN KEY(organization_id,vendor_id) REFERENCES public.oa_vendors(organization_id,id),
 FOREIGN KEY(organization_id,actor_id) REFERENCES public.oa_team_members(organization_id,user_id),
 FOREIGN KEY(organization_id,proposer_id) REFERENCES public.oa_team_members(organization_id,user_id)
 );`,
 `CREATE VIEW oa_private.medication_catalog_current WITH(security_barrier=true) AS
 SELECT DISTINCT ON (item_id) organization_id,item_id,revision,request_id,actor_id,proposer_id,vendor_id,action,status,sku,evidence,occurred_at
 FROM oa_private.medication_catalog_revisions WHERE organization_id=${org} ORDER BY item_id,revision DESC;`,
 `CREATE VIEW oa_private.medication_catalog_staff WITH(security_barrier=true) AS
 SELECT m.organization_id,m.user_id AS staff_id,m.role,(m.active AND i.active) AS active
 FROM public.oa_team_members m JOIN oa_private.workforce_identities i ON i.id=m.user_id WHERE m.organization_id=${org};`,
 `CREATE FUNCTION oa_private.apply_medication_catalog_review(p_actor uuid,p_item uuid,p_request uuid,p_expected integer,p_action text,p_evidence jsonb,p_at timestamptz)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $med$
 DECLARE clinic constant uuid:=${org}; prior record; current_record record; actor_role text; item_sku text; vendor uuid; proposer uuid; details jsonb; new_status text; gtin text; sum_digits integer:=0; idx integer; output jsonb;
 BEGIN
 IF current_database()<>'${database}' THEN RAISE EXCEPTION 'Disposable medication catalog required'; END IF;
 IF p_actor IS NULL OR p_item IS NULL OR p_request IS NULL OR p_expected IS NULL OR p_expected<0 OR p_expected>=2147483647
 OR p_action IS NULL OR p_action NOT IN ('propose','approve','reject','retire') OR p_evidence IS NULL OR jsonb_typeof(p_evidence)<>'object'
 OR p_at IS NULL OR NOT isfinite(p_at) THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-medication-catalog:'||clinic::text,0));
 SELECT m.role INTO actor_role FROM public.oa_team_members m JOIN oa_private.workforce_identities i ON i.id=m.user_id
 WHERE m.organization_id=clinic AND m.user_id=p_actor AND m.active AND i.active AND m.role IN ('owner','manager') FOR SHARE OF m,i;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 SELECT * INTO prior FROM oa_private.medication_catalog_revisions r WHERE r.organization_id=clinic AND r.request_id=p_request;
 IF FOUND THEN
  IF prior.actor_id<>p_actor OR prior.item_id<>p_item OR prior.expected_revision<>p_expected OR prior.action<>p_action OR prior.request_evidence IS DISTINCT FROM p_evidence THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  RETURN jsonb_build_object('item_id',prior.item_id,'revision',prior.revision,'request_id',prior.request_id,'status',prior.status,'sku',prior.sku,'evidence',prior.evidence,'mode','synthetic_test','stock_enabled',false,'clinical_use_enabled',false);
 END IF;
 SELECT * INTO current_record FROM oa_private.medication_catalog_current r WHERE r.organization_id=clinic AND r.item_id=p_item;
 IF COALESCE(current_record.revision,0)<>p_expected THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 IF p_action='propose' THEN
  IF current_record.revision IS NOT NULL AND current_record.status NOT IN ('retired','rejected') THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  IF NOT (p_evidence ?& ARRAY['vendor_id','label_ref','supplier_code','gtin','container_type','unit','quantity_units'])
   OR (SELECT count(*) FROM jsonb_object_keys(p_evidence))<>7
   OR jsonb_typeof(p_evidence->'vendor_id') IS DISTINCT FROM 'string'
   OR COALESCE(p_evidence->>'vendor_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
   OR jsonb_typeof(p_evidence->'label_ref') IS DISTINCT FROM 'string' OR COALESCE(p_evidence->>'label_ref','') !~ '^fixture-label-[a-z0-9_-]{1,60}$'
   OR jsonb_typeof(p_evidence->'supplier_code') IS DISTINCT FROM 'string' OR COALESCE(p_evidence->>'supplier_code','') !~ '^FIXTURE-MED-[A-Z0-9_-]{1,60}$'
   OR jsonb_typeof(p_evidence->'gtin') NOT IN ('string','null')
   OR jsonb_typeof(p_evidence->'container_type') IS DISTINCT FROM 'string' OR COALESCE(p_evidence->>'container_type','') NOT IN ('sdv','mdv')
   OR jsonb_typeof(p_evidence->'unit') IS DISTINCT FROM 'string' OR COALESCE(p_evidence->>'unit','') NOT IN ('microliter','each')
   OR jsonb_typeof(p_evidence->'quantity_units') IS DISTINCT FROM 'number' OR COALESCE(p_evidence->>'quantity_units','') !~ '^[1-9][0-9]{0,8}$'
  THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
  gtin:=p_evidence->>'gtin';
  IF gtin IS NOT NULL THEN
   IF gtin !~ '^[0-9]{14}$' THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
   FOR idx IN 1..13 LOOP sum_digits:=sum_digits+substring(gtin,idx,1)::integer*(CASE WHEN idx%2=1 THEN 3 ELSE 1 END); END LOOP;
   IF (10-sum_digits%10)%10<>substring(gtin,14,1)::integer THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
  END IF;
  vendor:=(p_evidence->>'vendor_id')::uuid;
  SELECT i.sku INTO item_sku FROM public.oa_inventory_items i WHERE i.organization_id=clinic AND i.id=p_item FOR SHARE;
  IF NOT FOUND OR item_sku !~ '^FIXTURE-MED-[A-Z0-9_-]{1,60}$' OR NOT EXISTS(SELECT 1 FROM public.oa_vendors v WHERE v.organization_id=clinic AND v.id=vendor)
  THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
  IF EXISTS(SELECT 1 FROM oa_private.medication_catalog_revisions r WHERE r.organization_id=clinic AND r.item_id<>p_item AND
   (r.evidence->>'supplier_code'=p_evidence->>'supplier_code' OR (gtin IS NOT NULL AND r.evidence->>'gtin'=gtin)))
  THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  details:=p_evidence;proposer:=p_actor;new_status:='pending';
 ELSE
  IF p_evidence<>'{}'::jsonb THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
  IF current_record.revision IS NULL THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
  IF p_action IN ('approve','reject') THEN
   IF current_record.proposer_id=p_actor THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
   IF current_record.status<>'pending' THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
   new_status:=CASE WHEN p_action='approve' THEN 'approved' ELSE 'rejected' END;
  ELSE
   IF current_record.status<>'approved' THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
   new_status:='retired';
  END IF;
  details:=current_record.evidence;proposer:=current_record.proposer_id;vendor:=current_record.vendor_id;item_sku:=current_record.sku;
 END IF;
 INSERT INTO oa_private.medication_catalog_revisions(organization_id,item_id,revision,request_id,actor_id,proposer_id,vendor_id,action,status,sku,evidence,request_evidence,expected_revision,occurred_at)
 VALUES(clinic,p_item,p_expected+1,p_request,p_actor,proposer,vendor,p_action,new_status,item_sku,details,p_evidence,p_expected,p_at);
 RETURN jsonb_build_object('item_id',p_item,'revision',p_expected+1,'request_id',p_request,'status',new_status,'sku',item_sku,'evidence',details,'mode','synthetic_test','stock_enabled',false,'clinical_use_enabled',false);
 END $med$;`,
 `ALTER TABLE oa_private.medication_catalog_revisions ENABLE ROW LEVEL SECURITY;`,
 `REVOKE ALL ON oa_private.medication_catalog_revisions,oa_private.medication_catalog_current,oa_private.medication_catalog_staff FROM PUBLIC,anon,authenticated;`,
 `REVOKE ALL ON FUNCTION oa_private.apply_medication_catalog_review(uuid,uuid,uuid,integer,text,jsonb,timestamptz) FROM PUBLIC,anon,authenticated;`,
 `CREATE POLICY medication_catalog_read ON oa_private.medication_catalog_revisions FOR SELECT TO ${role} USING(organization_id=${org});`,
 `GRANT USAGE ON SCHEMA oa_private TO ${role};`,
 `GRANT SELECT ON oa_private.medication_catalog_revisions,oa_private.medication_catalog_current,oa_private.medication_catalog_staff TO ${role};`,
 `GRANT EXECUTE ON FUNCTION oa_private.apply_medication_catalog_review(uuid,uuid,uuid,integer,text,jsonb,timestamptz) TO ${role};`
 ];
}
