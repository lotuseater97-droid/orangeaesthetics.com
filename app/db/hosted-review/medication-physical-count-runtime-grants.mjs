// Disposable reviewed shortage reconciliation. Does not authorize use, assert disposal or restore stock.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function medicationPhysicalCountGrantPlan({roleName,organizationId,allowSyntheticMedicationPhysicalCount=false}={}){
 if(allowSyntheticMedicationPhysicalCount!==true||!/^oa_fixture_medcatalog_[a-f0-9]{24}$/.test(roleName??'')||!uuid.test(organizationId??''))throw TypeError('Explicit disposable medication physical count required');
 const role='"'+roleName+'"',org="'"+organizationId+"'::uuid",database='oa_fixture_db_'+roleName.slice(-24);
 return [
 `DO $med$ BEGIN
 IF current_database()<>'${database}' OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='${roleName}' AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls AND NOT rolreplication AND NOT rolinherit)
 OR EXISTS(SELECT 1 FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.member WHERE r.rolname='${roleName}')
 OR NOT EXISTS(SELECT 1 FROM oa_private.medication_catalog_staff WHERE organization_id=${org})
 OR NOT has_table_privilege('${roleName}','oa_private.medication_container_events','SELECT')
 OR has_any_column_privilege('${roleName}','oa_private.medication_container_events','INSERT,UPDATE,REFERENCES')
 OR has_any_column_privilege('${roleName}','public.oa_inventory_movements','SELECT,INSERT,UPDATE,REFERENCES')
 THEN RAISE EXCEPTION 'Unsafe disposable medication count login'; END IF;
 END $med$;`,
 `CREATE TABLE oa_private.medication_physical_count_reviews (
 organization_id uuid NOT NULL CHECK(organization_id=${org}),count_id uuid NOT NULL,revision integer NOT NULL CHECK(revision IN (1,2)),request_id uuid NOT NULL,
 actor_id uuid NOT NULL,proposer_id uuid NOT NULL,vial_id uuid NOT NULL,expected_container_revision integer NOT NULL CHECK(expected_container_revision>=0),
 status text NOT NULL CHECK(status IN ('pending','approved','rejected')),prior_remaining integer NOT NULL CHECK(prior_remaining>0),observed_remaining integer NOT NULL CHECK(observed_remaining>=0 AND observed_remaining<prior_remaining),
 unit text NOT NULL CHECK(unit IN ('microliter','each')),source_ref text NOT NULL CHECK(source_ref ~ '^fixture-count-[a-z0-9_-]{1,70}$'),occurred_at timestamptz NOT NULL CHECK(isfinite(occurred_at)),
 applied_revision integer,request_evidence jsonb NOT NULL CHECK(jsonb_typeof(request_evidence)='object'),result jsonb NOT NULL CHECK(jsonb_typeof(result)='object'),
 PRIMARY KEY(organization_id,count_id,revision),UNIQUE(organization_id,request_id),UNIQUE(organization_id,vial_id,applied_revision),
 CHECK((revision=1 AND status='pending' AND actor_id=proposer_id) OR (revision=2 AND status IN ('approved','rejected') AND actor_id<>proposer_id)),CHECK((status='approved')=(applied_revision IS NOT NULL)),
 FOREIGN KEY(organization_id,vial_id) REFERENCES oa_private.medication_containers(organization_id,vial_id),
 FOREIGN KEY(organization_id,vial_id,applied_revision) REFERENCES oa_private.medication_container_events(organization_id,vial_id,revision),
 FOREIGN KEY(organization_id,actor_id) REFERENCES public.oa_team_members(organization_id,user_id),
 FOREIGN KEY(organization_id,proposer_id) REFERENCES public.oa_team_members(organization_id,user_id)
 );`,
 `CREATE VIEW oa_private.medication_physical_count_current WITH(security_barrier=true) AS
 SELECT DISTINCT ON(count_id) * FROM oa_private.medication_physical_count_reviews WHERE organization_id=${org} ORDER BY count_id,revision DESC;`,
 `CREATE FUNCTION oa_private.review_medication_physical_count(p_actor uuid,p_request uuid,p_count uuid,p_vial uuid,p_expected integer,p_action text,p_observed integer,p_unit text,p_source text,p_at timestamptz)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $med$
 DECLARE clinic constant uuid:=${org}; replay record; proposal record; v record; s record; prior_remaining integer; delta integer; rev integer; proposer uuid; status_value text; applied integer; movement uuid; event_id uuid; event_result jsonb; body jsonb; output jsonb; next_state text; loss_cost integer; next_waste_cost integer;
 BEGIN
 IF current_database()<>'${database}' THEN RAISE EXCEPTION 'Disposable medication count required'; END IF;
 IF p_actor IS NULL OR p_request IS NULL OR p_count IS NULL OR p_vial IS NULL OR p_expected IS NULL OR p_expected<0 OR p_expected>=2147483647
 OR p_action IS NULL OR p_action NOT IN ('propose','approve','reject') OR p_observed IS NULL OR p_observed<0 OR p_observed>999999999
 OR p_unit IS NULL OR p_unit NOT IN ('microliter','each') OR p_source IS NULL OR p_source !~ '^fixture-count-[a-z0-9_-]{1,70}$' OR p_at IS NULL OR NOT isfinite(p_at)
 THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-medication-catalog:'||clinic::text,0));
 PERFORM 1 FROM public.oa_team_members m JOIN oa_private.workforce_identities i ON i.id=m.user_id WHERE m.organization_id=clinic AND m.user_id=p_actor AND m.active AND i.active AND m.role IN ('owner','manager') FOR SHARE OF m,i;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 body:=jsonb_build_object('count_id',p_count,'vial_id',p_vial,'expected_container_revision',p_expected,'action',p_action,'observed_remaining',p_observed,'unit',p_unit,'source_ref',p_source);
 SELECT * INTO replay FROM oa_private.medication_physical_count_reviews WHERE organization_id=clinic AND request_id=p_request;
 IF FOUND THEN
  IF replay.actor_id<>p_actor OR replay.request_evidence IS DISTINCT FROM body THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  RETURN replay.result;
 END IF;
 SELECT * INTO proposal FROM oa_private.medication_physical_count_current WHERE organization_id=clinic AND count_id=p_count;
 IF p_action='propose' THEN
  IF FOUND THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  rev:=1;proposer:=p_actor;status_value:='pending';
 ELSE
  IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
  IF proposal.proposer_id=p_actor THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
  IF proposal.status<>'pending' OR proposal.vial_id<>p_vial OR proposal.expected_container_revision<>p_expected OR proposal.observed_remaining<>p_observed OR proposal.unit<>p_unit OR proposal.source_ref<>p_source OR p_at<proposal.occurred_at THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  rev:=2;proposer:=proposal.proposer_id;status_value:=CASE WHEN p_action='approve' THEN 'approved' ELSE 'rejected' END;
 END IF;
 SELECT * INTO v FROM oa_private.medication_received_containers WHERE organization_id=clinic AND vial_id=p_vial;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 SELECT * INTO s FROM oa_private.medication_container_status WHERE organization_id=clinic AND vial_id=p_vial;
 -- Require an existing retained safety hold before reviewing a shortage. No count
 -- operation can release a hold, create a new vial, or restore positive quantity.
 IF p_action<>'reject' THEN
  IF s.revision<>p_expected OR s.state NOT IN ('quarantined','recalled','expired') OR p_unit<>v.unit OR p_observed>=s.remaining_units OR s.remaining_units::bigint+s.used_units+s.wasted_units<>v.quantity_units
  OR p_at<v.received_at OR EXISTS(SELECT 1 FROM oa_private.medication_container_events e WHERE e.organization_id=clinic AND e.vial_id=p_vial AND e.occurred_at>p_at)
  OR EXISTS(SELECT 1 FROM oa_private.medication_physical_count_current c WHERE c.organization_id=clinic AND c.vial_id=p_vial AND c.status='pending' AND c.count_id<>p_count)
  THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  PERFORM 1 FROM public.oa_inventory_items i WHERE i.organization_id=clinic AND i.id=v.item_id AND i.sku=v.sku FOR UPDATE;
  IF NOT FOUND OR NOT oa_private.medication_item_ledger_matches(clinic,v.item_id) THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 END IF;
 prior_remaining:=CASE WHEN p_action='propose' THEN s.remaining_units ELSE proposal.prior_remaining END;
 IF p_action='approve' THEN
  IF prior_remaining<>s.remaining_units THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  PERFORM 1 FROM public.oa_team_members m JOIN oa_private.workforce_identities i ON i.id=m.user_id WHERE m.organization_id=clinic AND m.user_id=proposer AND m.active AND i.active AND m.role IN ('owner','manager') FOR SHARE OF m,i;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  delta:=prior_remaining-p_observed;next_state:=s.state;
  IF p_observed=0 THEN
   next_state:='missing';
   INSERT INTO public.oa_inventory_movements(organization_id,item_id,quantity_delta,reason,created_at) VALUES(clinic,v.item_id,-1,'medication_terminal',p_at) RETURNING id INTO movement;
  END IF;
  IF v.acquisition_cost_cents IS NOT NULL THEN
   loss_cost:=(((s.used_units::bigint+s.wasted_units+delta)*v.acquisition_cost_cents::bigint/v.quantity_units)-((s.used_units::bigint+s.wasted_units)*v.acquisition_cost_cents::bigint/v.quantity_units))::integer;
   next_waste_cost:=s.wasted_cost_cents+loss_cost;
  END IF;
  event_id:=gen_random_uuid();applied:=s.revision+1;
  -- Canonical non-use loss bucket includes count shortages for conservation.
  -- Explicit shortage delta/cost enables reporting separately from physical waste.
  event_result:=jsonb_build_object('vial_id',p_vial,'request_id',event_id,'revision',applied,'action','physical_count','count_id',p_count,'state',next_state,'remaining_units',p_observed,'used_units',s.used_units,'wasted_units',s.wasted_units+delta,'unit',v.unit,'used_delta',0,'waste_delta',0,'inventory_loss_delta',delta,'inventory_loss_cost_cents',loss_cost,'opened_at',s.opened_at,'discard_at',s.discard_at,'policy_ref',s.policy_ref,'movement_id',movement,'occurred_at',p_at,'physical_disposal_confirmed',false,'administration_confirmed',false,'clinical_use_enabled',false,'mode','synthetic_test');
  INSERT INTO oa_private.medication_container_events(organization_id,vial_id,revision,request_id,actor_id,action,state,occurred_at,opened_at,discard_at,policy_ref,session_ref,remaining_units,used_units,wasted_units,used_cost_cents,wasted_cost_cents,movement_id,reason_ref,request_evidence,result)
  VALUES(clinic,p_vial,applied,event_id,p_actor,'physical_count',next_state,p_at,s.opened_at,s.discard_at,s.policy_ref,s.session_ref,p_observed,s.used_units,s.wasted_units+delta,s.used_cost_cents,next_waste_cost,movement,'fixture-event-physical-count',body,event_result);
 END IF;
 output:=jsonb_build_object('count_id',p_count,'request_id',p_request,'revision',rev,'status',status_value,'vial_id',p_vial,'expected_container_revision',p_expected,'prior_remaining',prior_remaining,'observed_remaining',p_observed,'unit',p_unit,'source_ref',p_source,'proposer_id',proposer,'actor_id',p_actor,'occurred_at',p_at,'applied_revision',applied,'event',event_result,'physical_disposal_confirmed',false,'administration_confirmed',false,'clinical_use_enabled',false,'mode','synthetic_test');
 INSERT INTO oa_private.medication_physical_count_reviews(organization_id,count_id,revision,request_id,actor_id,proposer_id,vial_id,expected_container_revision,status,prior_remaining,observed_remaining,unit,source_ref,occurred_at,applied_revision,request_evidence,result)
 VALUES(clinic,p_count,rev,p_request,p_actor,proposer,p_vial,p_expected,status_value,prior_remaining,p_observed,p_unit,p_source,p_at,applied,body,output);
 RETURN output;
 END $med$;`,
 `ALTER TABLE oa_private.medication_physical_count_reviews ENABLE ROW LEVEL SECURITY;`,
 `REVOKE ALL ON oa_private.medication_physical_count_reviews,oa_private.medication_physical_count_current FROM PUBLIC,anon,authenticated;`,
 `REVOKE ALL ON FUNCTION oa_private.review_medication_physical_count(uuid,uuid,uuid,uuid,integer,text,integer,text,text,timestamptz) FROM PUBLIC,anon,authenticated;`,
 `CREATE POLICY medication_physical_count_read ON oa_private.medication_physical_count_reviews FOR SELECT TO ${role} USING(organization_id=${org});`,
 `GRANT SELECT ON oa_private.medication_physical_count_reviews,oa_private.medication_physical_count_current TO ${role};`,
 `GRANT EXECUTE ON FUNCTION oa_private.review_medication_physical_count(uuid,uuid,uuid,uuid,integer,text,integer,text,text,timestamptz) TO ${role};`
 ];
}
