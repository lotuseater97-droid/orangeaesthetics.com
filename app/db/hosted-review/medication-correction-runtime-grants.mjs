// Independent synthetic correction of an original use event's used/waste split.
 // No restoration, treatment confirmation, change to physical remaining quantity or new stock/expense posting.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function medicationCorrectionGrantPlan({roleName,organizationId,allowSyntheticMedicationCorrection=false}={}){
 if(allowSyntheticMedicationCorrection!==true||!/^oa_fixture_medcatalog_[a-f0-9]{24}$/.test(roleName??'')||!uuid.test(organizationId??''))throw TypeError('Explicit disposable medication correction login and clinic required');
 const role='"'+roleName+'"',org="'"+organizationId+"'::uuid",database='oa_fixture_db_'+roleName.slice(-24);
 return [
 `DO $med$ BEGIN
 IF current_database()<>'${database}' OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='${roleName}' AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls AND NOT rolreplication AND NOT rolinherit)
 OR EXISTS(SELECT 1 FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.member WHERE r.rolname='${roleName}')
 OR NOT EXISTS(SELECT 1 FROM oa_private.medication_catalog_staff WHERE organization_id=${org})
 OR NOT has_table_privilege('${roleName}','oa_private.medication_container_events','SELECT')
 OR has_any_column_privilege('${roleName}','oa_private.medication_container_events','INSERT,UPDATE,REFERENCES')
 OR has_table_privilege('${roleName}','oa_private.medication_container_events','DELETE,TRUNCATE,TRIGGER')
 OR has_any_column_privilege('${roleName}','public.oa_inventory_movements','SELECT,INSERT,UPDATE,REFERENCES')
 OR has_any_column_privilege('${roleName}','public.oa_expenses','SELECT,INSERT,UPDATE,REFERENCES')
 THEN RAISE EXCEPTION 'Unsafe disposable medication correction login'; END IF;
 END $med$;`,
 `CREATE TABLE oa_private.medication_quantity_corrections (
 organization_id uuid NOT NULL CHECK(organization_id=${org}),correction_id uuid NOT NULL,revision integer NOT NULL CHECK(revision IN (1,2)),request_id uuid NOT NULL,
 actor_id uuid NOT NULL,proposer_id uuid NOT NULL,vial_id uuid NOT NULL,target_revision integer NOT NULL,expected_container_revision integer NOT NULL,
 status text NOT NULL CHECK(status IN ('pending','approved','rejected')),original_used integer NOT NULL CHECK(original_used>0),original_wasted integer NOT NULL CHECK(original_wasted>=0),
 corrected_used integer NOT NULL CHECK(corrected_used>=0),corrected_wasted integer NOT NULL CHECK(corrected_wasted>=0),unit text NOT NULL CHECK(unit IN ('microliter','each')),
 reason_ref text NOT NULL CHECK(reason_ref ~ '^fixture-correction-[a-z0-9_-]{1,70}$'),occurred_at timestamptz NOT NULL CHECK(isfinite(occurred_at)),
 applied_revision integer,request_evidence jsonb NOT NULL CHECK(jsonb_typeof(request_evidence)='object'),result jsonb NOT NULL CHECK(jsonb_typeof(result)='object'),
 PRIMARY KEY(organization_id,correction_id,revision),UNIQUE(organization_id,request_id),
 CHECK(target_revision>0 AND target_revision<=expected_container_revision),
 CHECK(original_used::bigint+original_wasted=corrected_used::bigint+corrected_wasted AND original_used<>corrected_used),
 CHECK((revision=1 AND status='pending' AND actor_id=proposer_id) OR (revision=2 AND status IN ('approved','rejected') AND actor_id<>proposer_id)),
 CHECK((status='approved')=(applied_revision IS NOT NULL)),
 FOREIGN KEY(organization_id,vial_id,target_revision) REFERENCES oa_private.medication_container_events(organization_id,vial_id,revision),
 FOREIGN KEY(organization_id,vial_id,applied_revision) REFERENCES oa_private.medication_container_events(organization_id,vial_id,revision),
 FOREIGN KEY(organization_id,actor_id) REFERENCES public.oa_team_members(organization_id,user_id),
 FOREIGN KEY(organization_id,proposer_id) REFERENCES public.oa_team_members(organization_id,user_id)
 );`,
 `CREATE UNIQUE INDEX medication_one_approved_quantity_correction ON oa_private.medication_quantity_corrections(organization_id,vial_id,target_revision) WHERE status='approved';`,
 `CREATE VIEW oa_private.medication_quantity_correction_current WITH(security_barrier=true) AS
 SELECT DISTINCT ON(correction_id) * FROM oa_private.medication_quantity_corrections WHERE organization_id=${org} ORDER BY correction_id,revision DESC;`,
 `CREATE FUNCTION oa_private.review_medication_quantity_correction(p_actor uuid,p_request uuid,p_correction uuid,p_vial uuid,p_target integer,p_expected integer,p_action text,p_used integer,p_wasted integer,p_unit text,p_reason text,p_at timestamptz)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $med$
 DECLARE clinic constant uuid:=${org}; replay record; proposal record; original record; v record; s record; before_event record; old_used integer; old_wasted integer; change_used integer; used_cents integer; waste_cents integer; before_consumed bigint; old_use_cost integer; new_use_cost integer; status_value text; proposer uuid; applied integer; rev integer; event_request uuid; body jsonb; output jsonb; event_result jsonb; latest_at timestamptz;
 BEGIN
 IF current_database()<>'${database}' THEN RAISE EXCEPTION 'Disposable medication correction required'; END IF;
 IF p_actor IS NULL OR p_request IS NULL OR p_correction IS NULL OR p_vial IS NULL OR p_target IS NULL OR p_target<1 OR p_expected IS NULL OR p_expected<p_target OR p_expected>=2147483647
 OR p_action IS NULL OR p_action NOT IN ('propose','approve','reject') OR p_used IS NULL OR p_wasted IS NULL OR p_used<0 OR p_wasted<0 OR p_used::bigint+p_wasted>999999999
 OR p_unit IS NULL OR p_unit NOT IN ('microliter','each') OR p_reason IS NULL OR p_reason !~ '^fixture-correction-[a-z0-9_-]{1,70}$' OR p_at IS NULL OR NOT isfinite(p_at)
 THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-medication-catalog:'||clinic::text,0));
 PERFORM 1 FROM public.oa_team_members m JOIN oa_private.workforce_identities i ON i.id=m.user_id
 WHERE m.organization_id=clinic AND m.user_id=p_actor AND m.active AND i.active AND m.role IN ('owner','manager') FOR SHARE OF m,i;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 body:=jsonb_build_object('correction_id',p_correction,'vial_id',p_vial,'target_revision',p_target,'expected_container_revision',p_expected,'action',p_action,'corrected_used',p_used,'corrected_wasted',p_wasted,'unit',p_unit,'reason_ref',p_reason);
 SELECT * INTO replay FROM oa_private.medication_quantity_corrections c WHERE c.organization_id=clinic AND c.request_id=p_request;
 IF FOUND THEN
  IF replay.actor_id<>p_actor OR replay.request_evidence IS DISTINCT FROM body THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  RETURN replay.result;
 END IF;
 SELECT * INTO proposal FROM oa_private.medication_quantity_correction_current c WHERE c.organization_id=clinic AND c.correction_id=p_correction;
 IF p_action='propose' THEN
  IF FOUND THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  rev:=1;proposer:=p_actor;status_value:='pending';
 ELSE
  IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
  IF proposal.proposer_id=p_actor THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
  IF proposal.status<>'pending' OR proposal.vial_id<>p_vial OR proposal.target_revision<>p_target OR proposal.expected_container_revision<>p_expected
   OR proposal.corrected_used<>p_used OR proposal.corrected_wasted<>p_wasted OR proposal.unit<>p_unit OR proposal.reason_ref<>p_reason OR p_at<proposal.occurred_at
  THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  rev:=2;proposer:=proposal.proposer_id;status_value:=CASE WHEN p_action='approve' THEN 'approved' ELSE 'rejected' END;
 END IF;
 SELECT * INTO v FROM oa_private.medication_received_containers c WHERE c.organization_id=clinic AND c.vial_id=p_vial;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 SELECT * INTO s FROM oa_private.medication_container_status c WHERE c.organization_id=clinic AND c.vial_id=p_vial;
 SELECT * INTO original FROM oa_private.medication_container_events e WHERE e.organization_id=clinic AND e.vial_id=p_vial AND e.revision=p_target AND e.action='use';
 IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 old_used:=(original.result->>'used_delta')::integer;old_wasted:=(original.result->>'waste_delta')::integer;
 IF old_used IS NULL OR old_used<1 OR old_wasted IS NULL OR old_wasted<0 OR p_unit<>v.unit
 OR p_used::bigint+p_wasted<>old_used::bigint+old_wasted OR p_used=old_used
 THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 -- Rejection must remain possible when a proposal becomes stale. Approvals never silently rebase.
 IF p_action<>'reject' THEN
  IF s.revision<>p_expected OR p_at<v.received_at OR s.used_units::bigint+s.wasted_units+s.remaining_units<>v.quantity_units
  OR EXISTS(SELECT 1 FROM oa_private.medication_quantity_correction_current c WHERE c.organization_id=clinic AND c.vial_id=p_vial AND c.target_revision=p_target AND (c.status='approved' OR (c.status='pending' AND c.correction_id<>p_correction)))
  THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  SELECT max(e.occurred_at) INTO latest_at FROM oa_private.medication_container_events e WHERE e.organization_id=clinic AND e.vial_id=p_vial;
  IF p_at<latest_at THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  PERFORM 1 FROM public.oa_inventory_items i WHERE i.organization_id=clinic AND i.id=v.item_id AND i.sku=v.sku FOR UPDATE;
  IF NOT FOUND OR NOT oa_private.medication_item_ledger_matches(clinic,v.item_id) THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 END IF;
 IF p_action='approve' THEN
  change_used:=p_used-old_used;
  IF s.used_units::bigint+change_used<0 OR s.wasted_units::bigint-change_used<0 THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  IF v.acquisition_cost_cents IS NOT NULL THEN
   SELECT * INTO before_event FROM oa_private.medication_container_events e WHERE e.organization_id=clinic AND e.vial_id=p_vial AND e.revision=p_target-1;
   IF NOT FOUND THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
   before_consumed:=before_event.used_units::bigint+before_event.wasted_units;
   old_use_cost:=((before_consumed+old_used)*v.acquisition_cost_cents::bigint/v.quantity_units-before_consumed*v.acquisition_cost_cents::bigint/v.quantity_units)::integer;
   new_use_cost:=((before_consumed+p_used)*v.acquisition_cost_cents::bigint/v.quantity_units-before_consumed*v.acquisition_cost_cents::bigint/v.quantity_units)::integer;
   used_cents:=s.used_cost_cents+new_use_cost-old_use_cost;waste_cents:=s.wasted_cost_cents-new_use_cost+old_use_cost;
   IF used_cents<0 OR waste_cents<0 OR used_cents::bigint+waste_cents<>((s.used_units::bigint+s.wasted_units)*v.acquisition_cost_cents::bigint/v.quantity_units) THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  END IF;
  applied:=s.revision+1;event_request:=gen_random_uuid();
  event_result:=jsonb_build_object('vial_id',p_vial,'request_id',event_request,'revision',applied,'action','quantity_correction','correction_id',p_correction,'target_revision',p_target,'original_used',old_used,'original_wasted',old_wasted,'corrected_used',p_used,'corrected_wasted',p_wasted,
   'state',s.state,'remaining_units',s.remaining_units,'used_units',s.used_units+change_used,'wasted_units',s.wasted_units-change_used,'unit',v.unit,'used_delta',change_used,'waste_delta',-change_used,'movement_id',NULL,'occurred_at',p_at,'mode','synthetic_test','clinical_use_enabled',false,'administration_confirmed',false);
  INSERT INTO oa_private.medication_container_events(organization_id,vial_id,revision,request_id,actor_id,action,state,occurred_at,opened_at,discard_at,policy_ref,session_ref,remaining_units,used_units,wasted_units,used_cost_cents,wasted_cost_cents,movement_id,reason_ref,request_evidence,result)
  VALUES(clinic,p_vial,applied,event_request,p_actor,'quantity_correction',s.state,p_at,s.opened_at,s.discard_at,s.policy_ref,s.session_ref,s.remaining_units,s.used_units+change_used,s.wasted_units-change_used,used_cents,waste_cents,NULL,'fixture-event-quantity-correction',body,event_result);
 END IF;
 output:=jsonb_build_object('correction_id',p_correction,'request_id',p_request,'revision',rev,'status',status_value,'vial_id',p_vial,'target_revision',p_target,'expected_container_revision',p_expected,'applied_revision',applied,'original_used',old_used,'original_wasted',old_wasted,'corrected_used',p_used,'corrected_wasted',p_wasted,'unit',p_unit,'reason_ref',p_reason,'proposer_id',proposer,'actor_id',p_actor,'occurred_at',p_at,'physical_stock_changed',false,'clinical_use_enabled',false,'administration_confirmed',false,'mode','synthetic_test');
 INSERT INTO oa_private.medication_quantity_corrections(organization_id,correction_id,revision,request_id,actor_id,proposer_id,vial_id,target_revision,expected_container_revision,status,original_used,original_wasted,corrected_used,corrected_wasted,unit,reason_ref,occurred_at,applied_revision,request_evidence,result)
 VALUES(clinic,p_correction,rev,p_request,p_actor,proposer,p_vial,p_target,p_expected,status_value,old_used,old_wasted,p_used,p_wasted,p_unit,p_reason,p_at,applied,body,output);
 RETURN output;
 END $med$;`,
 `ALTER TABLE oa_private.medication_quantity_corrections ENABLE ROW LEVEL SECURITY;`,
 `REVOKE ALL ON oa_private.medication_quantity_corrections,oa_private.medication_quantity_correction_current FROM PUBLIC,anon,authenticated;`,
 `REVOKE ALL ON FUNCTION oa_private.review_medication_quantity_correction(uuid,uuid,uuid,uuid,integer,integer,text,integer,integer,text,text,timestamptz) FROM PUBLIC,anon,authenticated;`,
 `CREATE POLICY medication_correction_read ON oa_private.medication_quantity_corrections FOR SELECT TO ${role} USING(organization_id=${org});`,
 `GRANT SELECT ON oa_private.medication_quantity_corrections,oa_private.medication_quantity_correction_current TO ${role};`,
 `GRANT EXECUTE ON FUNCTION oa_private.review_medication_quantity_correction(uuid,uuid,uuid,uuid,integer,integer,text,integer,integer,text,text,timestamptz) TO ${role};`
 ];
}
