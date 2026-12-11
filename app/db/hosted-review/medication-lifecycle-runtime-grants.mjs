// Additive disposable medication lifecycle rehearsal. No actual treatment or clinical clearance.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function medicationLifecycleGrantPlan({roleName,organizationId,allowSyntheticMedicationLifecycle=false}={}){
 if(allowSyntheticMedicationLifecycle!==true||!/^oa_fixture_medcatalog_[a-f0-9]{24}$/.test(roleName??'')||!uuid.test(organizationId??''))throw TypeError('Explicit disposable medication lifecycle login and clinic required');
 const role='"'+roleName+'"',org="'"+organizationId+"'::uuid",database='oa_fixture_db_'+roleName.slice(-24);
 return [
 `DO $med$ BEGIN
 IF current_database()<>'${database}' OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='${roleName}' AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls AND NOT rolreplication AND NOT rolinherit)
 OR EXISTS(SELECT 1 FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.member WHERE r.rolname='${roleName}')
 OR NOT EXISTS(SELECT 1 FROM oa_private.medication_catalog_staff WHERE organization_id=${org})
 OR NOT has_table_privilege('${roleName}','oa_private.medication_container_status','SELECT')
 OR has_any_column_privilege('${roleName}','public.oa_inventory_movements','SELECT,INSERT,UPDATE,REFERENCES')
 OR has_any_column_privilege('${roleName}','public.oa_expenses','SELECT,INSERT,UPDATE')
 THEN RAISE EXCEPTION 'Unsafe disposable medication lifecycle login'; END IF;
 END $med$;`,
 `CREATE TABLE oa_private.medication_container_events (
 organization_id uuid NOT NULL CHECK(organization_id=${org}),vial_id uuid NOT NULL,revision integer NOT NULL CHECK(revision>0),request_id uuid NOT NULL,actor_id uuid NOT NULL,
 action text NOT NULL CHECK(action IN ('open','use','waste','discard','expire','quarantine','recall','addendum','quantity_correction','physical_count')),state text NOT NULL CHECK(state IN ('received_unopened','opened','depleted','discarded','expired','quarantined','recalled','missing')),
 occurred_at timestamptz NOT NULL CHECK(isfinite(occurred_at)),opened_at timestamptz,discard_at timestamptz,policy_ref text,session_ref text,
 remaining_units integer NOT NULL CHECK(remaining_units>=0),used_units integer NOT NULL CHECK(used_units>=0),wasted_units integer NOT NULL CHECK(wasted_units>=0),
 used_cost_cents integer CHECK(used_cost_cents>=0),wasted_cost_cents integer CHECK(wasted_cost_cents>=0),
 movement_id uuid,reason_ref text NOT NULL CHECK(reason_ref ~ '^fixture-event-[a-z0-9_-]{1,70}$'),request_evidence jsonb NOT NULL CHECK(jsonb_typeof(request_evidence)='object'),result jsonb NOT NULL CHECK(jsonb_typeof(result)='object'),
 PRIMARY KEY(organization_id,vial_id,revision),UNIQUE(organization_id,request_id),UNIQUE(organization_id,movement_id),
 CHECK((opened_at IS NULL AND discard_at IS NULL AND policy_ref IS NULL AND session_ref IS NULL) OR (opened_at IS NOT NULL AND discard_at IS NOT NULL AND opened_at<discard_at AND policy_ref IS NOT NULL AND session_ref IS NOT NULL)),
 CHECK((state IN ('depleted','discarded','missing'))=(remaining_units=0)),CHECK(movement_id IS NULL OR state IN ('depleted','discarded','missing')),
 CHECK((used_cost_cents IS NULL)=(wasted_cost_cents IS NULL)),
 FOREIGN KEY(organization_id,vial_id) REFERENCES oa_private.medication_containers(organization_id,vial_id),
 FOREIGN KEY(organization_id,actor_id) REFERENCES public.oa_team_members(organization_id,user_id),
 FOREIGN KEY(organization_id,movement_id) REFERENCES public.oa_inventory_movements(organization_id,id)
 );`,
 `CREATE OR REPLACE VIEW oa_private.medication_container_status WITH(security_barrier=true) AS
 SELECT v.organization_id,v.vial_id,COALESCE(e.revision,0)::integer AS revision,COALESCE(e.state,'received_unopened')::text AS state,
 COALESCE(e.remaining_units,v.quantity_units)::integer AS remaining_units,COALESCE(e.used_units,0)::integer AS used_units,COALESCE(e.wasted_units,0)::integer AS wasted_units,
 e.opened_at,e.discard_at,e.policy_ref,e.session_ref,
 CASE WHEN v.acquisition_cost_cents IS NULL THEN NULL::integer ELSE COALESCE(e.used_cost_cents,0) END AS used_cost_cents,
 CASE WHEN v.acquisition_cost_cents IS NULL THEN NULL::integer ELSE COALESCE(e.wasted_cost_cents,0) END AS wasted_cost_cents,
 LEAST(v.bud_at,v.expires_on::timestamp AT TIME ZONE 'America/Los_Angeles',e.discard_at) AS hold_at
 FROM oa_private.medication_received_containers v LEFT JOIN LATERAL
 (SELECT x.* FROM oa_private.medication_container_events x WHERE x.organization_id=v.organization_id AND x.vial_id=v.vial_id ORDER BY x.revision DESC LIMIT 1) e ON true;`,
 `CREATE OR REPLACE FUNCTION oa_private.medication_item_ledger_matches(p_org uuid,p_item uuid) RETURNS boolean
 LANGUAGE sql SET search_path=pg_catalog,pg_temp AS $ledger$
 WITH expected AS (SELECT r.movement_id,r.quantity AS delta,'medication_receipt'::text AS reason FROM oa_private.medication_receipts r WHERE r.organization_id=p_org AND r.item_id=p_item UNION ALL SELECT e.movement_id,-1 AS delta,'medication_terminal'::text AS reason FROM oa_private.medication_container_events e JOIN oa_private.medication_containers c ON c.organization_id=e.organization_id AND c.vial_id=e.vial_id WHERE e.organization_id=p_org AND c.item_id=p_item AND e.movement_id IS NOT NULL), actual AS (SELECT m.id,m.quantity_delta,m.reason FROM public.oa_inventory_movements m WHERE m.organization_id=p_org AND m.item_id=p_item)
 SELECT NOT EXISTS(SELECT 1 FROM expected e FULL JOIN actual a ON a.id=e.movement_id WHERE e.movement_id IS NULL OR a.id IS NULL OR e.delta IS DISTINCT FROM a.quantity_delta OR e.reason IS DISTINCT FROM a.reason)
 AND NOT EXISTS(SELECT 1 FROM oa_private.medication_receipts r WHERE r.organization_id=p_org AND r.item_id=p_item AND
 ((SELECT count(*) FROM oa_private.medication_containers c WHERE c.organization_id=p_org AND c.receipt_id=r.receipt_id)<>r.quantity
 OR EXISTS(SELECT 1 FROM oa_private.medication_containers c WHERE c.organization_id=p_org AND c.receipt_id=r.receipt_id AND (c.acquisition_cost_cents IS NULL) IS DISTINCT FROM (r.total_cost_cents IS NULL))
 OR (SELECT sum(c.acquisition_cost_cents) FROM oa_private.medication_containers c WHERE c.organization_id=p_org AND c.receipt_id=r.receipt_id) IS DISTINCT FROM r.total_cost_cents::bigint))
 $ledger$;`,
 `CREATE FUNCTION oa_private.apply_medication_container_event(p_actor uuid,p_vial uuid,p_request uuid,p_revision integer,p_action text,p_quantity integer,p_unit text,p_discard timestamptz,p_policy text,p_session text,p_reason text,p_at timestamptz)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $med$
 DECLARE clinic constant uuid:=${org}; actor_role text; prior record; v record; s record; latest_at timestamptz; new_state text; remaining integer; used integer; wasted integer; opened timestamptz; discard_at_value timestamptz; policy text; session_id text; use_delta integer:=0; waste_delta integer:=0; used_cents integer; waste_cents integer; consumed_before bigint; use_cost integer; waste_cost integer; move_id uuid; body jsonb; output jsonb;
 BEGIN
 IF current_database()<>'${database}' THEN RAISE EXCEPTION 'Disposable medication lifecycle required'; END IF;
 IF p_actor IS NULL OR p_vial IS NULL OR p_request IS NULL OR p_revision IS NULL OR p_revision<0 OR p_revision>=2147483647
 OR p_action IS NULL OR p_action NOT IN ('open','use','waste','discard','expire','quarantine','recall','addendum')
 OR p_reason IS NULL OR p_reason !~ '^fixture-event-[a-z0-9_-]{1,70}$' OR p_at IS NULL OR NOT isfinite(p_at)
 OR (p_action IN ('use','waste') AND (p_quantity IS NULL OR p_quantity<1 OR p_unit IS NULL OR p_unit NOT IN ('microliter','each')))
 OR (p_action NOT IN ('use','waste') AND (p_quantity IS NOT NULL OR p_unit IS NOT NULL))
 OR (p_action='open' AND (p_discard IS NULL OR NOT isfinite(p_discard) OR p_policy IS NULL OR p_policy !~ '^fixture-policy-[a-z0-9_-]{1,60}$'))
 OR (p_action<>'open' AND (p_discard IS NOT NULL OR p_policy IS NOT NULL))
 OR (p_action IN ('open','use') AND (p_session IS NULL OR p_session !~ '^fixture-session-[a-z0-9_-]{1,60}$'))
 OR (p_action NOT IN ('open','use') AND p_session IS NOT NULL)
 THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-medication-catalog:'||clinic::text,0));
 SELECT m.role INTO actor_role FROM public.oa_team_members m JOIN oa_private.workforce_identities i ON i.id=m.user_id WHERE m.organization_id=clinic AND m.user_id=p_actor AND m.active AND i.active FOR SHARE OF m,i;
 IF NOT FOUND OR (p_action IN ('open','use') AND actor_role<>'clinician') OR (p_action IN ('waste','discard','expire','quarantine','recall') AND actor_role NOT IN ('owner','manager','clinician')) OR (p_action IN ('recall','addendum') AND actor_role NOT IN ('owner','manager'))
 THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 body:=jsonb_build_object('vial_id',p_vial,'expected_revision',p_revision,'action',p_action,'quantity_units',p_quantity,'unit',p_unit,'discard_at',CASE WHEN p_discard IS NULL THEN NULL ELSE to_char(p_discard AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,'policy_ref',p_policy,'session_ref',p_session,'reason_ref',p_reason);
 SELECT * INTO prior FROM oa_private.medication_container_events e WHERE e.organization_id=clinic AND e.request_id=p_request;
 IF FOUND THEN
  IF prior.actor_id<>p_actor OR prior.request_evidence IS DISTINCT FROM body THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  RETURN prior.result;
 END IF;
 SELECT * INTO v FROM oa_private.medication_received_containers c WHERE c.organization_id=clinic AND c.vial_id=p_vial;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 SELECT * INTO s FROM oa_private.medication_container_status c WHERE c.organization_id=clinic AND c.vial_id=p_vial;
 SELECT max(e.occurred_at) INTO latest_at FROM oa_private.medication_container_events e WHERE e.organization_id=clinic AND e.vial_id=p_vial;
 IF s.revision<>p_revision OR p_at<v.received_at OR p_at<COALESCE(latest_at,v.received_at) THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 PERFORM 1 FROM public.oa_inventory_items i WHERE i.organization_id=clinic AND i.id=v.item_id AND i.sku=v.sku FOR UPDATE;
 IF NOT FOUND OR NOT oa_private.medication_item_ledger_matches(clinic,v.item_id) THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 IF s.remaining_units+s.used_units+s.wasted_units<>v.quantity_units THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 -- Lot hold is independent of physical state and cannot be bypassed by an earlier event time.
 IF p_action IN ('open','use','waste') AND EXISTS(SELECT 1 FROM oa_private.medication_lot_recalls h WHERE h.organization_id=clinic AND h.item_id=v.item_id AND h.lot=v.lot) THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 IF p_action<>'addendum' AND s.state IN ('depleted','discarded','missing') THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 IF p_action IN ('open','use') AND (p_at>=s.hold_at OR s.state NOT IN ('received_unopened','opened') OR NOT EXISTS(SELECT 1 FROM oa_private.medication_catalog_current c WHERE c.organization_id=clinic AND c.item_id=v.item_id AND c.revision=v.catalog_revision AND c.status='approved'))
 THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 new_state:=s.state;remaining:=s.remaining_units;used:=s.used_units;wasted:=s.wasted_units;opened:=s.opened_at;discard_at_value:=s.discard_at;policy:=s.policy_ref;session_id:=s.session_ref;used_cents:=s.used_cost_cents;waste_cents:=s.wasted_cost_cents;
 IF p_action='open' THEN
  IF s.state<>'received_unopened' OR p_discard<=p_at OR p_discard>s.hold_at THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  new_state:='opened';opened:=p_at;discard_at_value:=p_discard;policy:=p_policy;session_id:=p_session;
 ELSIF p_action='use' THEN
  -- A synthetic use rehearsal, not actual administered medication or a clinical authorization.
  -- SDV: one use consumes the requested quantity and immediately accounts for every leftover as waste.
  -- MDV: synthetic partial use only within the same invented session, never implied patient reuse.
  IF s.state<>'opened' OR p_session IS DISTINCT FROM s.session_ref OR p_unit<>v.unit OR p_quantity>remaining THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  use_delta:=p_quantity;
  IF v.container_type='sdv' THEN waste_delta:=remaining-p_quantity; END IF;
 ELSIF p_action='waste' THEN
  IF p_unit<>v.unit OR p_quantity>remaining OR s.state<>'opened' OR p_at>=s.hold_at OR (v.container_type='sdv' AND p_quantity<>remaining)
  THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  waste_delta:=p_quantity;
 ELSIF p_action='discard' THEN
  waste_delta:=remaining;
 ELSIF p_action='expire' THEN
  IF s.state NOT IN ('received_unopened','opened') OR p_at<s.hold_at THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  new_state:='expired';
 ELSIF p_action='quarantine' THEN
  IF s.state NOT IN ('received_unopened','opened','expired') THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  new_state:='quarantined';
 ELSIF p_action='recall' THEN
  IF s.state='recalled' THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  new_state:='recalled';
 ELSIF p_action='addendum' THEN
  IF s.revision=0 THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  -- Retained reason-only annotation, never restores a terminal vial or alters stock.
 END IF;
 IF use_delta+waste_delta>0 THEN
  remaining:=remaining-use_delta-waste_delta;used:=used+use_delta;wasted:=wasted+waste_delta;
  IF v.acquisition_cost_cents IS NOT NULL THEN
   consumed_before:=s.used_units::bigint+s.wasted_units;
   use_cost:=((consumed_before+use_delta)*v.acquisition_cost_cents::bigint/v.quantity_units-consumed_before*v.acquisition_cost_cents::bigint/v.quantity_units)::integer;
   waste_cost:=((consumed_before+use_delta+waste_delta)*v.acquisition_cost_cents::bigint/v.quantity_units-(consumed_before+use_delta)*v.acquisition_cost_cents::bigint/v.quantity_units)::integer;
   used_cents:=used_cents+use_cost;waste_cents:=waste_cents+waste_cost;
  END IF;
  IF remaining=0 THEN
   new_state:=CASE WHEN waste_delta>0 THEN 'discarded' ELSE 'depleted' END;
   INSERT INTO public.oa_inventory_movements(organization_id,item_id,quantity_delta,reason,created_at) VALUES(clinic,v.item_id,-1,'medication_terminal',p_at) RETURNING id INTO move_id;
  END IF;
 END IF;
 output:=jsonb_build_object('vial_id',p_vial,'request_id',p_request,'revision',p_revision+1,'action',p_action,'state',new_state,'remaining_units',remaining,'used_units',used,'wasted_units',wasted,'unit',v.unit,'used_delta',use_delta,'waste_delta',waste_delta,'opened_at',opened,'discard_at',discard_at_value,'policy_ref',policy,'movement_id',move_id,'occurred_at',p_at,'reason_ref',p_reason,'mode','synthetic_test','clinical_use_enabled',false,'administration_confirmed',false);
 INSERT INTO oa_private.medication_container_events(organization_id,vial_id,revision,request_id,actor_id,action,state,occurred_at,opened_at,discard_at,policy_ref,session_ref,remaining_units,used_units,wasted_units,used_cost_cents,wasted_cost_cents,movement_id,reason_ref,request_evidence,result)
 VALUES(clinic,p_vial,p_revision+1,p_request,p_actor,p_action,new_state,p_at,opened,discard_at_value,policy,session_id,remaining,used,wasted,used_cents,waste_cents,move_id,p_reason,body,output);
 RETURN output;
 END $med$;`,
 `ALTER TABLE oa_private.medication_container_events ENABLE ROW LEVEL SECURITY;`,
 `REVOKE ALL ON oa_private.medication_container_events FROM PUBLIC,anon,authenticated;`,
 `REVOKE ALL ON FUNCTION oa_private.apply_medication_container_event(uuid,uuid,uuid,integer,text,integer,text,timestamptz,text,text,text,timestamptz) FROM PUBLIC,anon,authenticated;`,
 `CREATE POLICY medication_events_read ON oa_private.medication_container_events FOR SELECT TO ${role} USING(organization_id=${org});`,
 `GRANT SELECT ON oa_private.medication_container_events TO ${role};`,
 `GRANT EXECUTE ON FUNCTION oa_private.apply_medication_container_event(uuid,uuid,uuid,integer,text,integer,text,timestamptz,text,text,text,timestamptz) TO ${role};`
 ];
}
