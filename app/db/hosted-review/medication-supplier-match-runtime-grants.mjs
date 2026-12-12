// Explicit disposable supplier expense review; no expense, payment or stock postings.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function medicationSupplierMatchGrantPlan({roleName,organizationId,allowSyntheticMedicationSupplierMatch=false}={}){
 if(allowSyntheticMedicationSupplierMatch!==true||!/^oa_fixture_medcatalog_[a-f0-9]{24}$/.test(roleName??'')||!uuid.test(organizationId??''))throw TypeError('Explicit disposable medication supplier match required');
 const role='"'+roleName+'"',org="'"+organizationId+"'::uuid",database='oa_fixture_db_'+roleName.slice(-24);
 return [
 `DO $med$ BEGIN
 IF current_database()<>'${database}' OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='${roleName}' AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls AND NOT rolreplication AND NOT rolinherit)
 OR EXISTS(SELECT 1 FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.member WHERE r.rolname='${roleName}')
 OR NOT EXISTS(SELECT 1 FROM oa_private.medication_catalog_staff WHERE organization_id=${org})
 OR to_regprocedure('oa_private.medication_expense_reserved(uuid)') IS NULL
 OR NOT has_table_privilege('${roleName}','oa_private.medication_receipts','SELECT')
 OR has_any_column_privilege('${roleName}','public.oa_expenses','SELECT,INSERT,UPDATE,REFERENCES')
 OR has_any_column_privilege('${roleName}','public.oa_inventory_movements','SELECT,INSERT,UPDATE,REFERENCES')
 THEN RAISE EXCEPTION 'Unsafe disposable supplier match login'; END IF; END $med$;`,
 `CREATE TABLE oa_private.medication_supplier_match_revisions (
 organization_id uuid NOT NULL CHECK(organization_id=${org}),expense_id uuid NOT NULL,revision integer NOT NULL CHECK(revision>0),request_id uuid NOT NULL,
 actor_id uuid NOT NULL,proposer_id uuid NOT NULL,action text NOT NULL CHECK(action IN ('propose','approve','reject','propose_release','approve_release','reject_release')),
 status text NOT NULL CHECK(status IN ('pending','approved','rejected','release_pending','released')),
 receipt_ids uuid[] NOT NULL CHECK(cardinality(receipt_ids) BETWEEN 1 AND 100),vendor_id uuid NOT NULL,amount_cents bigint NOT NULL CHECK(amount_cents>=0),
 reason_ref text NOT NULL CHECK(reason_ref ~ '^fixture-supplier-match-[a-z0-9_-]{1,60}$'),occurred_at timestamptz NOT NULL CHECK(isfinite(occurred_at)),
 request_evidence jsonb NOT NULL CHECK(jsonb_typeof(request_evidence)='object'),result jsonb NOT NULL CHECK(jsonb_typeof(result)='object'),
 PRIMARY KEY(organization_id,expense_id,revision),UNIQUE(organization_id,request_id),
 FOREIGN KEY(organization_id,expense_id) REFERENCES public.oa_expenses(organization_id,id),FOREIGN KEY(organization_id,vendor_id) REFERENCES public.oa_vendors(organization_id,id),
 FOREIGN KEY(organization_id,actor_id) REFERENCES public.oa_team_members(organization_id,user_id),FOREIGN KEY(organization_id,proposer_id) REFERENCES public.oa_team_members(organization_id,user_id),
 CHECK((action IN ('propose','propose_release'))=(actor_id=proposer_id)),
 CHECK((action='propose' AND status='pending') OR (action='approve' AND status='approved') OR (action='reject' AND status='rejected') OR (action='propose_release' AND status='release_pending') OR (action='approve_release' AND status='released') OR (action='reject_release' AND status='approved'))
 );`,
 `CREATE VIEW oa_private.medication_supplier_match_current WITH(security_barrier=true) AS
 SELECT DISTINCT ON(expense_id) * FROM oa_private.medication_supplier_match_revisions WHERE organization_id=${org} ORDER BY expense_id,revision DESC;`,
 `CREATE OR REPLACE FUNCTION oa_private.medication_expense_reserved(p_expense uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $reserve$
 SELECT EXISTS(SELECT 1 FROM oa_private.medication_supplier_match_current m WHERE m.organization_id=${org} AND m.expense_id=p_expense AND m.status IN ('pending','approved','release_pending')) $reserve$;`,
 `CREATE FUNCTION oa_private.review_medication_supplier_match(p_actor uuid,p_expense uuid,p_request uuid,p_expected integer,p_action text,p_receipts jsonb,p_reason text,p_at timestamptz)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $med$
 DECLARE clinic constant uuid:=${org}; replay record; prior record; exp record; ids uuid[]; found_count bigint; known_count bigint; total bigint; correct_vendor boolean; compatible_legacy boolean; current_revision integer:=0; next_status text; proposer uuid; vendor uuid; amount bigint; body jsonb; output jsonb;
 BEGIN
 IF current_database()<>'${database}' THEN RAISE EXCEPTION 'Disposable medication supplier match required'; END IF;
 IF p_actor IS NULL OR p_expense IS NULL OR p_request IS NULL OR p_expected IS NULL OR p_expected<0 OR p_expected>=2147483647
 OR p_action IS NULL OR p_action NOT IN ('propose','approve','reject','propose_release','approve_release','reject_release')
 OR p_receipts IS NULL OR jsonb_typeof(p_receipts)<>'array' OR p_reason IS NULL OR p_reason !~ '^fixture-supplier-match-[a-z0-9_-]{1,60}$' OR p_at IS NULL OR NOT isfinite(p_at)
 THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
 IF jsonb_array_length(p_receipts) NOT BETWEEN 1 AND 100 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_receipts) x(v) WHERE jsonb_typeof(v)<>'string' OR (v#>>'{}') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')
 THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
 SELECT array_agg(DISTINCT v::uuid ORDER BY v::uuid) INTO ids FROM jsonb_array_elements_text(p_receipts) x(v);
 IF cardinality(ids)<>jsonb_array_length(p_receipts) THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-medication-catalog:'||clinic::text,0));
 PERFORM 1 FROM public.oa_team_members m JOIN oa_private.workforce_identities i ON i.id=m.user_id WHERE m.organization_id=clinic AND m.user_id=p_actor AND m.active AND i.active AND m.role IN ('owner','manager') FOR SHARE OF m,i;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 body:=jsonb_build_object('expense_id',p_expense,'expected_revision',p_expected,'action',p_action,'receipt_ids',to_jsonb(ids),'reason_ref',p_reason);
 SELECT * INTO replay FROM oa_private.medication_supplier_match_revisions m WHERE m.organization_id=clinic AND m.request_id=p_request;
 IF FOUND THEN IF replay.actor_id<>p_actor OR replay.request_evidence IS DISTINCT FROM body THEN RETURN jsonb_build_object('error','CONFLICT'); END IF; RETURN replay.result; END IF;
 SELECT * INTO prior FROM oa_private.medication_supplier_match_current m WHERE m.organization_id=clinic AND m.expense_id=p_expense;
 IF FOUND THEN current_revision:=prior.revision; END IF;
 IF current_revision<>p_expected OR (current_revision>0 AND p_at<prior.occurred_at) THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 IF p_action='propose' THEN
  IF current_revision>0 AND prior.status NOT IN ('released','rejected') THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  next_status:='pending';proposer:=p_actor;
 ELSIF p_action='propose_release' THEN
  IF current_revision=0 OR prior.status<>'approved' OR prior.receipt_ids<>ids THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  next_status:='release_pending';proposer:=p_actor;
 ELSE
  IF current_revision=0 OR prior.receipt_ids<>ids OR (p_action IN ('approve','reject') AND prior.status<>'pending') OR (p_action IN ('approve_release','reject_release') AND prior.status<>'release_pending') THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  IF prior.proposer_id=p_actor THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
  proposer:=prior.proposer_id;next_status:=CASE p_action WHEN 'approve' THEN 'approved' WHEN 'reject' THEN 'rejected' WHEN 'approve_release' THEN 'released' ELSE 'approved' END;
 END IF;
 IF p_action IN ('propose','approve') THEN
  SELECT * INTO exp FROM public.oa_expenses e WHERE e.organization_id=clinic AND e.id=p_expense FOR SHARE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
  IF exp.vendor_id IS NULL OR exp.category<>'iv_inventory' OR exp.status NOT IN ('approved','paid') THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  SELECT count(*),count(r.total_cost_cents),sum(r.total_cost_cents::bigint),bool_and(r.vendor_id=exp.vendor_id),bool_and(r.expense_id IS NULL OR r.expense_id=p_expense)
  INTO found_count,known_count,total,correct_vendor,compatible_legacy FROM oa_private.medication_receipts r WHERE r.organization_id=clinic AND r.receipt_id=ANY(ids);
  IF found_count<>cardinality(ids) THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
  IF known_count<>found_count OR total IS DISTINCT FROM exp.amount_cents OR correct_vendor IS DISTINCT FROM true OR compatible_legacy IS DISTINCT FROM true
  OR EXISTS(SELECT 1 FROM oa_private.medication_receipts r WHERE r.organization_id=clinic AND r.expense_id=p_expense AND NOT(r.receipt_id=ANY(ids)))
  OR EXISTS(SELECT 1 FROM oa_private.medication_supplier_match_current m WHERE m.organization_id=clinic AND m.expense_id<>p_expense AND m.status IN ('pending','approved','release_pending') AND m.receipt_ids&&ids)
  OR EXISTS(SELECT 1 FROM oa_private.medication_receipts r WHERE r.organization_id=clinic AND r.receipt_id=ANY(ids) AND NOT oa_private.medication_item_ledger_matches(clinic,r.item_id))
  OR (p_action='approve' AND (prior.vendor_id<>exp.vendor_id OR prior.amount_cents<>exp.amount_cents))
  THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  vendor:=exp.vendor_id;amount:=exp.amount_cents;
 ELSE vendor:=prior.vendor_id;amount:=prior.amount_cents; END IF;
 IF p_action IN ('approve','approve_release') THEN
  PERFORM 1 FROM public.oa_team_members m JOIN oa_private.workforce_identities i ON i.id=m.user_id WHERE m.organization_id=clinic AND m.user_id=proposer AND m.active AND i.active AND m.role IN ('owner','manager') FOR SHARE OF m,i;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 END IF;
 output:=jsonb_build_object('expense_id',p_expense,'request_id',p_request,'revision',p_expected+1,'action',p_action,'status',next_status,'receipt_ids',to_jsonb(ids),'vendor_id',vendor,'amount_cents',amount,'actor_id',p_actor,'proposer_id',proposer,'reason_ref',p_reason,'occurred_at',p_at,'additional_expense_cents',0,'payment_execution',false,'clinical_use_enabled',false,'mode','synthetic_test');
 INSERT INTO oa_private.medication_supplier_match_revisions(organization_id,expense_id,revision,request_id,actor_id,proposer_id,action,status,receipt_ids,vendor_id,amount_cents,reason_ref,occurred_at,request_evidence,result)
 VALUES(clinic,p_expense,p_expected+1,p_request,p_actor,proposer,p_action,next_status,ids,vendor,amount,p_reason,p_at,body,output);
 RETURN output; END $med$;`,
 `CREATE FUNCTION oa_private.read_medication_supplier_coverage(p_actor uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $med$
 DECLARE clinic constant uuid:=${org}; output jsonb;
 BEGIN
 IF current_database()<>'${database}' THEN RAISE EXCEPTION 'Disposable medication supplier coverage required'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-medication-catalog:'||clinic::text,0));
 PERFORM 1 FROM public.oa_team_members m JOIN oa_private.workforce_identities i ON i.id=m.user_id WHERE m.organization_id=clinic AND m.user_id=p_actor AND m.active AND i.active AND m.role IN ('owner','manager') FOR SHARE OF m,i;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 WITH active_matches AS (
 SELECT m.*,EXISTS(SELECT 1 FROM public.oa_expenses e WHERE e.organization_id=clinic AND e.id=m.expense_id AND e.vendor_id=m.vendor_id AND e.category='iv_inventory' AND e.status IN ('approved','paid') AND e.amount_cents=m.amount_cents)
 AND (SELECT count(*) FROM oa_private.medication_receipts r WHERE r.organization_id=clinic AND r.receipt_id=ANY(m.receipt_ids) AND r.vendor_id=m.vendor_id AND r.total_cost_cents IS NOT NULL AND oa_private.medication_item_ledger_matches(clinic,r.item_id))=cardinality(m.receipt_ids)
 AND (SELECT sum(r.total_cost_cents::bigint) FROM oa_private.medication_receipts r WHERE r.organization_id=clinic AND r.receipt_id=ANY(m.receipt_ids))=m.amount_cents AS valid
 FROM oa_private.medication_supplier_match_current m WHERE m.organization_id=clinic AND m.status IN ('approved','release_pending')
 ), verified AS (SELECT * FROM active_matches WHERE valid IS TRUE)
 SELECT jsonb_build_object('matched_expense_cents',COALESCE((SELECT sum(amount_cents) FROM verified),0),
 'matched_receipt_cents',COALESCE((SELECT sum(r.total_cost_cents) FROM oa_private.medication_receipts r WHERE r.organization_id=clinic AND EXISTS(SELECT 1 FROM verified m WHERE r.receipt_id=ANY(m.receipt_ids))),0),
 'unmatched_known_receipt_cents',COALESCE((SELECT sum(r.total_cost_cents) FROM oa_private.medication_receipts r WHERE r.organization_id=clinic AND r.total_cost_cents IS NOT NULL AND NOT EXISTS(SELECT 1 FROM verified m WHERE r.receipt_id=ANY(m.receipt_ids))),0),
 'unknown_receipt_containers',COALESCE((SELECT sum(r.quantity) FROM oa_private.medication_receipts r WHERE r.organization_id=clinic AND r.total_cost_cents IS NULL),0),
 'unmatched_expense_cents',COALESCE((SELECT sum(e.amount_cents) FROM public.oa_expenses e WHERE e.organization_id=clinic AND e.category='iv_inventory' AND e.status IN ('approved','paid') AND NOT EXISTS(SELECT 1 FROM verified m WHERE m.expense_id=e.id)),0),
 'invalid_active_match_count',(SELECT count(*) FROM active_matches WHERE valid IS DISTINCT FROM true),
 'pending_review_count',(SELECT count(*) FROM oa_private.medication_supplier_match_current m WHERE m.organization_id=clinic AND m.status IN ('pending','release_pending')),
 'additional_expense_cents',0,'mode','synthetic_test','clinical_use_enabled',false) INTO output;
 RETURN output; END $med$;`,
 `CREATE FUNCTION oa_private.read_medication_record_directory(p_actor uuid,p_kind text,p_after uuid,p_search text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $med$
 DECLARE clinic constant uuid:=${org}; output jsonb;
 BEGIN
 IF current_database()<>'${database}' THEN RAISE EXCEPTION 'Disposable medication directory required'; END IF;
 IF p_actor IS NULL OR p_kind IS NULL OR p_kind NOT IN ('products','suppliers','expenses','receipts') OR p_search IS NULL OR char_length(p_search)>80 OR p_search ~ '[[:cntrl:]]' THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-medication-catalog:'||clinic::text,0));
 PERFORM 1 FROM public.oa_team_members m JOIN oa_private.workforce_identities i ON i.id=m.user_id WHERE m.organization_id=clinic AND m.user_id=p_actor AND m.active AND i.active AND m.role IN ('owner','manager') FOR SHARE OF m,i;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 WITH candidates AS (
 SELECT i.id,jsonb_build_object('id',i.id,'sku',i.sku,'description',left(i.description,160),'catalog_status',COALESCE(c.status,'unmapped'),'catalog_revision',COALESCE(c.revision,0)) AS data
 FROM public.oa_inventory_items i LEFT JOIN oa_private.medication_catalog_current c ON c.organization_id=i.organization_id AND c.item_id=i.id
 WHERE p_kind='products' AND i.organization_id=clinic AND i.sku ~ '^FIXTURE-MED-[A-Z0-9_-]{1,60}$' AND (p_after IS NULL OR i.id>p_after) AND strpos(lower(concat_ws(' ',i.id::text,i.sku,i.description)),lower(p_search))>0
 UNION ALL
 SELECT v.id,jsonb_build_object('id',v.id,'name',left(v.name,160)) FROM public.oa_vendors v
 WHERE p_kind='suppliers' AND v.organization_id=clinic AND (p_after IS NULL OR v.id>p_after) AND strpos(lower(concat_ws(' ',v.id::text,v.name)),lower(p_search))>0
 UNION ALL
 SELECT e.id,jsonb_build_object('id',e.id,'vendor_id',e.vendor_id,'vendor_name',left(v.name,160),'amount_cents',e.amount_cents,'incurred_on',e.incurred_on,'status',e.status,'match_status',COALESCE(m.status,'unmatched'),'match_revision',COALESCE(m.revision,0),'eligible_expense_evidence',COALESCE(e.category='iv_inventory' AND e.vendor_id IS NOT NULL AND e.status IN ('approved','paid'),false))
 FROM public.oa_expenses e LEFT JOIN public.oa_vendors v ON v.organization_id=e.organization_id AND v.id=e.vendor_id LEFT JOIN oa_private.medication_supplier_match_current m ON m.organization_id=e.organization_id AND m.expense_id=e.id
 WHERE p_kind='expenses' AND e.organization_id=clinic AND ((e.category='iv_inventory' AND e.vendor_id IS NOT NULL AND e.status IN ('approved','paid')) OR m.expense_id IS NOT NULL) AND (p_after IS NULL OR e.id>p_after) AND strpos(lower(concat_ws(' ',e.id::text,v.name,e.incurred_on::text,e.status,m.status)),lower(p_search))>0
 UNION ALL
 SELECT r.receipt_id,jsonb_build_object('id',r.receipt_id,'item_id',r.item_id,'sku',c.sku,'vendor_id',r.vendor_id,'vendor_name',left(v.name,160),'receipt_ref',r.receipt_ref,'lot',r.lot,'quantity',r.quantity,'total_cost_cents',r.total_cost_cents,'received_at',r.received_at,'legacy_expense_id',r.expense_id,'reserved_expense_id',m.expense_id,'match_status',COALESCE(m.status,'unmatched'))
 FROM oa_private.medication_receipts r JOIN oa_private.medication_catalog_revisions c ON c.organization_id=r.organization_id AND c.item_id=r.item_id AND c.revision=r.catalog_revision JOIN public.oa_vendors v ON v.organization_id=r.organization_id AND v.id=r.vendor_id
 LEFT JOIN oa_private.medication_supplier_match_current m ON m.organization_id=r.organization_id AND m.status IN ('pending','approved','release_pending') AND r.receipt_id=ANY(m.receipt_ids)
 WHERE p_kind='receipts' AND r.organization_id=clinic AND (p_after IS NULL OR r.receipt_id>p_after) AND strpos(lower(concat_ws(' ',r.receipt_id::text,r.receipt_ref,c.sku,v.name,r.lot)),lower(p_search))>0
 ), page AS (SELECT id,data FROM candidates ORDER BY id LIMIT 51), shown AS (SELECT id,data FROM page ORDER BY id LIMIT 50)
 SELECT jsonb_build_object('kind',p_kind,'records',COALESCE((SELECT jsonb_agg(data ORDER BY id) FROM shown),'[]'::jsonb),'next_cursor',CASE WHEN (SELECT count(*) FROM page)>50 THEN (SELECT id FROM shown ORDER BY id DESC LIMIT 1) ELSE NULL END,'mode','synthetic_test','clinical_use_enabled',false) INTO output;
 RETURN output; END $med$;`,
 `ALTER TABLE oa_private.medication_supplier_match_revisions ENABLE ROW LEVEL SECURITY;`,
 `REVOKE ALL ON oa_private.medication_supplier_match_revisions,oa_private.medication_supplier_match_current FROM PUBLIC,anon,authenticated;`,
 `REVOKE ALL ON FUNCTION oa_private.review_medication_supplier_match(uuid,uuid,uuid,integer,text,jsonb,text,timestamptz),oa_private.read_medication_supplier_coverage(uuid),oa_private.read_medication_record_directory(uuid,text,uuid,text),oa_private.medication_expense_reserved(uuid) FROM PUBLIC,anon,authenticated;`,
 `CREATE POLICY medication_supplier_match_read ON oa_private.medication_supplier_match_revisions FOR SELECT TO ${role} USING(organization_id=${org});`,
 `GRANT SELECT ON oa_private.medication_supplier_match_revisions,oa_private.medication_supplier_match_current TO ${role};`,
 `GRANT EXECUTE ON FUNCTION oa_private.review_medication_supplier_match(uuid,uuid,uuid,integer,text,jsonb,text,timestamptz),oa_private.read_medication_supplier_coverage(uuid),oa_private.read_medication_record_directory(uuid,text,uuid,text) TO ${role};`
 ];
}
