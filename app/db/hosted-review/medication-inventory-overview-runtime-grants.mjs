// Disposable clinic-wide stock review and independently reviewed canonical thresholds.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function medicationInventoryOverviewGrantPlan({roleName,organizationId,allowSyntheticMedicationInventoryOverview=false}={}){
 if(allowSyntheticMedicationInventoryOverview!==true||!/^oa_fixture_medcatalog_[a-f0-9]{24}$/.test(roleName??'')||!uuid.test(organizationId??''))throw TypeError('Explicit disposable medication overview login and clinic required');
 const role='"'+roleName+'"',org="'"+organizationId+"'::uuid",database='oa_fixture_db_'+roleName.slice(-24);
 return [
 `DO $med$ BEGIN
 IF current_database()<>'${database}' OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='${roleName}' AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls AND NOT rolreplication AND NOT rolinherit)
 OR EXISTS(SELECT 1 FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.member WHERE r.rolname='${roleName}')
 OR NOT EXISTS(SELECT 1 FROM oa_private.medication_catalog_staff WHERE organization_id=${org})
 OR NOT has_function_privilege('${roleName}','oa_private.read_medication_valuation(uuid,uuid,timestamptz)','EXECUTE')
 OR NOT has_function_privilege('${roleName}','oa_private.read_medication_supplier_coverage(uuid)','EXECUTE')
 OR has_any_column_privilege('${roleName}','public.oa_inventory_items','SELECT,INSERT,UPDATE,REFERENCES')
 OR has_any_column_privilege('${roleName}','public.oa_inventory_movements','SELECT,INSERT,UPDATE,REFERENCES')
 OR has_any_column_privilege('${roleName}','public.oa_expenses','SELECT,INSERT,UPDATE,REFERENCES')
 THEN RAISE EXCEPTION 'Unsafe disposable medication overview login'; END IF; END $med$;`,
 `CREATE TABLE oa_private.medication_threshold_revisions (
 organization_id uuid NOT NULL CHECK(organization_id=${org}),item_id uuid NOT NULL,revision integer NOT NULL CHECK(revision>0),request_id uuid NOT NULL,
 actor_id uuid NOT NULL,proposer_id uuid NOT NULL,action text NOT NULL CHECK(action IN ('propose','approve','reject')),status text NOT NULL CHECK(status IN ('pending','approved','rejected')),
 old_threshold integer NOT NULL CHECK(old_threshold>=0),new_threshold integer NOT NULL CHECK(new_threshold BETWEEN 0 AND 100000),catalog_revision integer NOT NULL CHECK(catalog_revision>0),
 reason_ref text NOT NULL CHECK(reason_ref ~ '^fixture-threshold-[a-z0-9_-]{1,60}$'),occurred_at timestamptz NOT NULL CHECK(isfinite(occurred_at)),request_evidence jsonb NOT NULL CHECK(jsonb_typeof(request_evidence)='object'),result jsonb NOT NULL CHECK(jsonb_typeof(result)='object'),
 PRIMARY KEY(organization_id,item_id,revision),UNIQUE(organization_id,request_id),
 CHECK(old_threshold<>new_threshold),CHECK((action='propose' AND status='pending' AND actor_id=proposer_id) OR (action='approve' AND status='approved' AND actor_id<>proposer_id) OR (action='reject' AND status='rejected' AND actor_id<>proposer_id)),
 FOREIGN KEY(organization_id,item_id,catalog_revision) REFERENCES oa_private.medication_catalog_revisions(organization_id,item_id,revision),
 FOREIGN KEY(organization_id,actor_id) REFERENCES public.oa_team_members(organization_id,user_id),
 FOREIGN KEY(organization_id,proposer_id) REFERENCES public.oa_team_members(organization_id,user_id)
 );`,
 `CREATE VIEW oa_private.medication_threshold_current WITH(security_barrier=true) AS
 SELECT DISTINCT ON(item_id) * FROM oa_private.medication_threshold_revisions WHERE organization_id=${org} ORDER BY item_id,revision DESC;`,
 `CREATE FUNCTION oa_private.review_medication_threshold(p_actor uuid,p_item uuid,p_request uuid,p_expected integer,p_action text,p_old integer,p_new integer,p_reason text,p_at timestamptz)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $med$
 DECLARE clinic constant uuid:=${org}; replay record; prior record; product record; current_revision integer:=0; catalog_rev integer; next_status text; proposer uuid; body jsonb; output jsonb;
 BEGIN
 IF current_database()<>'${database}' THEN RAISE EXCEPTION 'Disposable medication threshold review required'; END IF;
 IF p_actor IS NULL OR p_item IS NULL OR p_request IS NULL OR p_expected IS NULL OR p_expected<0 OR p_expected>=2147483647
 OR p_action IS NULL OR p_action NOT IN ('propose','approve','reject') OR p_old IS NULL OR p_old<0 OR p_new IS NULL OR p_new NOT BETWEEN 0 AND 100000 OR p_old=p_new
 OR p_reason IS NULL OR p_reason !~ '^fixture-threshold-[a-z0-9_-]{1,60}$' OR p_at IS NULL OR NOT isfinite(p_at)
 THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-medication-catalog:'||clinic::text,0));
 PERFORM 1 FROM public.oa_team_members m JOIN oa_private.workforce_identities i ON i.id=m.user_id WHERE m.organization_id=clinic AND m.user_id=p_actor AND m.active AND i.active AND m.role IN ('owner','manager') FOR SHARE OF m,i;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 body:=jsonb_build_object('item_id',p_item,'expected_revision',p_expected,'action',p_action,'old_threshold',p_old,'new_threshold',p_new,'reason_ref',p_reason);
 SELECT * INTO replay FROM oa_private.medication_threshold_revisions r WHERE r.organization_id=clinic AND r.request_id=p_request;
 IF FOUND THEN IF replay.actor_id<>p_actor OR replay.request_evidence IS DISTINCT FROM body THEN RETURN jsonb_build_object('error','CONFLICT'); END IF; RETURN replay.result; END IF;
 SELECT * INTO prior FROM oa_private.medication_threshold_current r WHERE r.organization_id=clinic AND r.item_id=p_item;
 IF FOUND THEN current_revision:=prior.revision; END IF;
 IF current_revision<>p_expected OR (current_revision>0 AND p_at<prior.occurred_at) THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 IF p_action='propose' THEN
  IF current_revision>0 AND prior.status='pending' THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  proposer:=p_actor;next_status:='pending';
 ELSE
  IF current_revision=0 OR prior.status<>'pending' OR prior.old_threshold<>p_old OR prior.new_threshold<>p_new OR prior.reason_ref<>p_reason THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  IF prior.proposer_id=p_actor THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
  proposer:=prior.proposer_id;next_status:=CASE WHEN p_action='approve' THEN 'approved' ELSE 'rejected' END;catalog_rev:=prior.catalog_revision;
 END IF;
 IF p_action<>'reject' THEN
  SELECT i.id,i.reorder_threshold,c.revision INTO product FROM public.oa_inventory_items i JOIN oa_private.medication_catalog_current c ON c.organization_id=i.organization_id AND c.item_id=i.id
  WHERE i.organization_id=clinic AND i.id=p_item AND i.sku ~ '^FIXTURE-MED-' AND c.status='approved' FOR UPDATE OF i;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
  IF product.reorder_threshold<>p_old OR (p_action='approve' AND catalog_rev<>product.revision) THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  catalog_rev:=product.revision;
 END IF;
 IF p_action='approve' THEN
  PERFORM 1 FROM public.oa_team_members m JOIN oa_private.workforce_identities i ON i.id=m.user_id WHERE m.organization_id=clinic AND m.user_id=proposer AND m.active AND i.active AND m.role IN ('owner','manager') FOR SHARE OF m,i;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  UPDATE public.oa_inventory_items i SET reorder_threshold=p_new WHERE i.organization_id=clinic AND i.id=p_item AND i.reorder_threshold=p_old;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 END IF;
 output:=jsonb_build_object('item_id',p_item,'request_id',p_request,'revision',p_expected+1,'action',p_action,'status',next_status,'old_threshold',p_old,'new_threshold',p_new,'catalog_revision',catalog_rev,'reason_ref',p_reason,'actor_id',p_actor,'proposer_id',proposer,'occurred_at',p_at,'canonical_threshold_changed',p_action='approve','automatic_purchase',false,'clinical_use_enabled',false,'mode','synthetic_test');
 INSERT INTO oa_private.medication_threshold_revisions(organization_id,item_id,revision,request_id,actor_id,proposer_id,action,status,old_threshold,new_threshold,catalog_revision,reason_ref,occurred_at,request_evidence,result)
 VALUES(clinic,p_item,p_expected+1,p_request,p_actor,proposer,p_action,next_status,p_old,p_new,catalog_rev,p_reason,p_at,body,output);
 RETURN output; END $med$;`,
 `CREATE FUNCTION oa_private.read_medication_inventory_overview(p_actor uuid,p_at timestamptz) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $med$
 DECLARE clinic constant uuid:=${org}; actor_role text; product record; threshold record; row_data jsonb; rows jsonb:='[]'::jsonb; financial jsonb; key_name text; known_value bigint; complete_value bigint; totals jsonb; alerts jsonb; supplier jsonb; integrity boolean:=true; pending_threshold boolean;
 BEGIN
 IF current_database()<>'${database}' THEN RAISE EXCEPTION 'Disposable medication inventory overview required'; END IF;
 IF p_actor IS NULL OR p_at IS NULL OR NOT isfinite(p_at) THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-medication-catalog:'||clinic::text,0));
 SELECT m.role INTO actor_role FROM public.oa_team_members m JOIN oa_private.workforce_identities i ON i.id=m.user_id WHERE m.organization_id=clinic AND m.user_id=p_actor AND m.active AND i.active AND m.role IN ('owner','manager','clinician','ma') FOR SHARE OF m,i;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 IF (SELECT count(DISTINCT c.item_id) FROM oa_private.medication_catalog_revisions c WHERE c.organization_id=clinic AND c.status='approved')>200 OR (SELECT count(*) FROM oa_private.medication_containers c WHERE c.organization_id=clinic)>10000
 THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 FOR product IN SELECT i.id,i.description FROM public.oa_inventory_items i WHERE i.organization_id=clinic AND EXISTS(SELECT 1 FROM oa_private.medication_catalog_revisions c WHERE c.organization_id=clinic AND c.item_id=i.id AND c.status='approved') ORDER BY i.id LOOP
  row_data:=oa_private.read_medication_valuation(p_actor,product.id,p_at);
  IF row_data?'error' THEN RETURN row_data; END IF;
  SELECT * INTO threshold FROM oa_private.medication_threshold_current r WHERE r.organization_id=clinic AND r.item_id=product.id;
  pending_threshold:=FOUND AND threshold.status='pending';
  row_data:=row_data||jsonb_build_object('description',product.description,'threshold_revision',COALESCE(threshold.revision,0),'threshold_review_pending',pending_threshold,
   'threshold_review',CASE WHEN actor_role IN ('owner','manager') THEN threshold.result ELSE NULL END);
  IF pending_threshold THEN row_data:=jsonb_set(row_data,'{alerts,reorder_review_needed}','false'::jsonb); END IF;
  IF actor_role NOT IN ('owner','manager') THEN row_data:=row_data-'valuation'-'threshold_review'; END IF;
  integrity:=integrity AND (row_data->>'integrity_ok')::boolean;
  rows:=rows||jsonb_build_array(row_data);
 END LOOP;
 SELECT jsonb_build_object('product_count',count(*),'canonical_stock_count',COALESCE(sum((r->>'canonical_stock_count')::bigint),0),'physical_remaining_count',COALESCE(sum((r->>'physical_remaining_count')::bigint),0),
 'unheld_unopened_count',COALESCE(sum((r->>'unheld_unopened_count')::bigint),0),'held_count',COALESCE(sum((r->>'held_count')::bigint),0),'received_containers',COALESCE(sum((r->'counts'->>'received_containers')::bigint),0),'missing_containers',COALESCE(sum((r->'counts'->>'missing_containers')::bigint),0)),
 jsonb_build_object('reorder_product_count',count(*) FILTER(WHERE (r->'alerts'->>'reorder_review_needed')::boolean),'discrepancy_product_count',count(*) FILTER(WHERE NOT (r->>'integrity_ok')::boolean),'catalog_review_product_count',count(*) FILTER(WHERE (r->'alerts'->>'catalog_review_needed')::boolean),
 'pending_threshold_count',count(*) FILTER(WHERE (r->>'threshold_review_pending')::boolean),'pending_inventory_review_count',COALESCE(sum((r->'alerts'->>'pending_review_count')::bigint),0),'expiry_review_count',COALESCE(sum((r->'alerts'->>'expiry_review_count')::bigint),0),'deadline_passed_count',COALESCE(sum((r->'alerts'->>'deadline_passed_count')::bigint),0),'recalled_physical_count',COALESCE(sum((r->'alerts'->>'recalled_physical_count')::bigint),0),'automatic_purchase',false,'notification_sent',false)
 INTO totals,alerts FROM jsonb_array_elements(rows) x(r);
 IF actor_role IN ('owner','manager') THEN
  supplier:=oa_private.read_medication_supplier_coverage(p_actor);
  IF supplier?'error' THEN RETURN supplier; END IF;
  -- Do not publish incomplete clinic totals when any product fails canonical conservation.
  IF integrity THEN
   financial:='{}'::jsonb;
   FOREACH key_name IN ARRAY ARRAY['acquisition_cents','used_cents','physical_waste_cents','shortage_cents','remaining_cents'] LOOP
    SELECT COALESCE(sum((r->'valuation'->>('known_'||key_name))::bigint),0),CASE WHEN count(*) FILTER(WHERE r->'valuation'->>key_name IS NULL)=0 THEN COALESCE(sum((r->'valuation'->>key_name)::bigint),0) END
    INTO known_value,complete_value FROM jsonb_array_elements(rows) x(r);
    financial:=financial||jsonb_build_object('known_'||key_name,known_value,key_name,complete_value);
   END LOOP;
   SELECT financial||jsonb_build_object('unknown_cost_containers',COALESCE(sum((r->'valuation'->>'unknown_cost_containers')::bigint),0),'unknown_remaining_cost_containers',COALESCE(sum((r->'valuation'->>'unknown_remaining_cost_containers')::bigint),0)) INTO financial FROM jsonb_array_elements(rows) x(r);
  END IF;
 END IF;
 RETURN jsonb_build_object('as_of',p_at,'products',rows,'counts',totals,'alerts',alerts,'integrity_ok',integrity,'valuation',financial,'supplier_coverage',supplier,'additional_expense_cents',0,'profitability_established',false,'clinical_use_enabled',false,'mode','synthetic_test');
 END $med$;`,
 `ALTER TABLE oa_private.medication_threshold_revisions ENABLE ROW LEVEL SECURITY;`,
 `REVOKE ALL ON oa_private.medication_threshold_revisions,oa_private.medication_threshold_current FROM PUBLIC,anon,authenticated;`,
 `REVOKE ALL ON FUNCTION oa_private.review_medication_threshold(uuid,uuid,uuid,integer,text,integer,integer,text,timestamptz),oa_private.read_medication_inventory_overview(uuid,timestamptz) FROM PUBLIC,anon,authenticated;`,
 `CREATE POLICY medication_threshold_read ON oa_private.medication_threshold_revisions FOR SELECT TO ${role} USING(organization_id=${org});`,
 `GRANT SELECT ON oa_private.medication_threshold_revisions,oa_private.medication_threshold_current TO ${role};`,
 `GRANT EXECUTE ON FUNCTION oa_private.review_medication_threshold(uuid,uuid,uuid,integer,text,integer,integer,text,timestamptz),oa_private.read_medication_inventory_overview(uuid,timestamptz) TO ${role};`
 ];
}
