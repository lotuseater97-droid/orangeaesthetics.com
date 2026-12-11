// Fixed-clinic disposable lot recall; never sends a notice or authorizes clinical use.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function medicationLotRecallGrantPlan({roleName,organizationId,allowSyntheticMedicationLotRecall=false}={}){
 if(allowSyntheticMedicationLotRecall!==true||!/^oa_fixture_medcatalog_[a-f0-9]{24}$/.test(roleName??'')||!uuid.test(organizationId??''))throw TypeError('Explicit disposable medication lot recall login and clinic required');
 const role='"'+roleName+'"',org="'"+organizationId+"'::uuid",database='oa_fixture_db_'+roleName.slice(-24);
 return [
 `DO $med$ BEGIN
 IF current_database()<>'${database}' OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='${roleName}' AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls AND NOT rolreplication AND NOT rolinherit)
 OR EXISTS(SELECT 1 FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.member WHERE r.rolname='${roleName}')
 OR NOT EXISTS(SELECT 1 FROM oa_private.medication_catalog_staff WHERE organization_id=${org})
 OR NOT has_table_privilege('${roleName}','oa_private.medication_lot_recalls','SELECT')
 OR has_any_column_privilege('${roleName}','oa_private.medication_lot_recalls','INSERT,UPDATE,REFERENCES')
 OR has_table_privilege('${roleName}','oa_private.medication_lot_recalls','DELETE,TRUNCATE,TRIGGER')
 OR NOT has_table_privilege('${roleName}','oa_private.medication_container_status','SELECT')
 OR has_any_column_privilege('${roleName}','public.oa_inventory_movements','SELECT,INSERT,UPDATE,REFERENCES')
 THEN RAISE EXCEPTION 'Unsafe disposable medication lot recall login'; END IF;
 END $med$;`,
 `CREATE FUNCTION oa_private.record_medication_lot_recall(p_actor uuid,p_request uuid,p_item uuid,p_revision integer,p_lot text,p_source text,p_at timestamptz)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $med$
 DECLARE clinic constant uuid:=${org}; prior record; summary record; body jsonb; output jsonb;
 BEGIN
 IF current_database()<>'${database}' THEN RAISE EXCEPTION 'Disposable medication lot recall required'; END IF;
 IF p_actor IS NULL OR p_request IS NULL OR p_item IS NULL OR p_revision IS NULL OR p_revision<1
 OR p_lot IS NULL OR p_lot !~ '^FIXTURE-LOT-[A-Z0-9_-]{1,8}$'
 OR p_source IS NULL OR p_source !~ '^fixture-recall-[a-z0-9_-]{1,70}$'
 OR p_at IS NULL OR NOT isfinite(p_at) THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-medication-catalog:'||clinic::text,0));
 PERFORM 1 FROM public.oa_team_members m JOIN oa_private.workforce_identities i ON i.id=m.user_id
 WHERE m.organization_id=clinic AND m.user_id=p_actor AND m.active AND i.active AND m.role IN ('owner','manager') FOR SHARE OF m,i;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 body:=jsonb_build_object('item_id',p_item,'catalog_revision',p_revision,'lot',p_lot,'source_ref',p_source);
 SELECT * INTO prior FROM oa_private.medication_lot_recalls h WHERE h.organization_id=clinic AND h.recall_id=p_request;
 IF FOUND THEN
  IF prior.actor_id<>p_actor OR prior.request_evidence IS DISTINCT FROM body THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
  RETURN prior.result;
 END IF;
 IF EXISTS(SELECT 1 FROM oa_private.medication_lot_recalls h WHERE h.organization_id=clinic AND h.item_id=p_item AND h.lot=p_lot)
 THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 -- Previously approved evidence remains eligible for a hold even after retirement.
 IF NOT EXISTS(SELECT 1 FROM oa_private.medication_catalog_revisions h WHERE h.organization_id=clinic AND h.item_id=p_item AND h.revision=p_revision AND h.status='approved')
 THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 -- Financial or stock reconciliation must never be a prerequisite for a safety hold.
 SELECT count(*) AS affected,count(*) FILTER(WHERE s.remaining_units>0) AS remaining_containers,
 count(*) FILTER(WHERE s.remaining_units=0) AS terminal_containers,count(*) FILTER(WHERE s.used_units>0) AS previously_used_containers
 INTO summary FROM oa_private.medication_received_containers v JOIN oa_private.medication_container_status s ON s.organization_id=v.organization_id AND s.vial_id=v.vial_id
 WHERE v.organization_id=clinic AND v.item_id=p_item AND v.lot=p_lot;
 output:=jsonb_build_object('recall_id',p_request,'item_id',p_item,'catalog_revision',p_revision,'lot',p_lot,'source_ref',p_source,'recorded_at',p_at,
 'affected_count',summary.affected,'remaining_container_count',summary.remaining_containers,'terminal_container_count',summary.terminal_containers,'previously_used_container_count',summary.previously_used_containers,
 'hold_active',true,'future_receiving_blocked',true,'physical_disposal_confirmed',false,'clinical_use_enabled',false,'mode','synthetic_test');
 INSERT INTO oa_private.medication_lot_recalls(organization_id,item_id,lot,recall_id,actor_id,catalog_revision,source_ref,recorded_at,request_evidence,result)
 VALUES(clinic,p_item,p_lot,p_request,p_actor,p_revision,p_source,p_at,body,output);
 RETURN output;
 END $med$;`,
 `REVOKE ALL ON FUNCTION oa_private.record_medication_lot_recall(uuid,uuid,uuid,integer,text,text,timestamptz) FROM PUBLIC,anon,authenticated;`,
 `GRANT EXECUTE ON FUNCTION oa_private.record_medication_lot_recall(uuid,uuid,uuid,integer,text,text,timestamptz) TO ${role};`
 ];
}
