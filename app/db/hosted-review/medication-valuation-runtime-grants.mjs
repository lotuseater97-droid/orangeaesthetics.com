// Read-only disposable medication valuation and physical-stock alerts.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function medicationValuationGrantPlan({roleName,organizationId,allowSyntheticMedicationValuation=false}={}){
 if(allowSyntheticMedicationValuation!==true||!/^oa_fixture_medcatalog_[a-f0-9]{24}$/.test(roleName??'')||!uuid.test(organizationId??''))throw TypeError('Explicit disposable medication valuation login and clinic required');
 const role='"'+roleName+'"',org="'"+organizationId+"'::uuid",database='oa_fixture_db_'+roleName.slice(-24);
 return [
 `DO $med$ BEGIN
 IF current_database()<>'${database}' OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='${roleName}' AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls AND NOT rolreplication AND NOT rolinherit)
 OR EXISTS(SELECT 1 FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.member WHERE r.rolname='${roleName}')
 OR NOT EXISTS(SELECT 1 FROM oa_private.medication_catalog_staff WHERE organization_id=${org})
 OR NOT has_table_privilege('${roleName}','oa_private.medication_container_status','SELECT')
 OR NOT has_table_privilege('${roleName}','oa_private.medication_physical_count_current','SELECT')
 OR NOT has_table_privilege('${roleName}','oa_private.medication_quantity_correction_current','SELECT')
 OR has_any_column_privilege('${roleName}','public.oa_inventory_items','SELECT,INSERT,UPDATE,REFERENCES')
 OR has_any_column_privilege('${roleName}','public.oa_inventory_movements','SELECT,INSERT,UPDATE,REFERENCES')
 OR has_any_column_privilege('${roleName}','public.oa_expenses','SELECT,INSERT,UPDATE,REFERENCES')
 THEN RAISE EXCEPTION 'Unsafe disposable medication valuation login'; END IF;
 END $med$;`,
 `CREATE FUNCTION oa_private.read_medication_valuation(p_actor uuid,p_item uuid,p_at timestamptz) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $med$
 DECLARE clinic constant uuid:=${org}; actor_role text; product record; totals jsonb; groups jsonb; lots jsonb; valuation jsonb; alerts jsonb;
 physical_count bigint; canonical_count bigint; unopened_count bigint; held_count bigint; expiring_count bigint; expired_count bigint; recalled_count bigint; pending_count bigint; integrity boolean; current_approved boolean;
 BEGIN
 IF current_database()<>'${database}' THEN RAISE EXCEPTION 'Disposable medication valuation required'; END IF;
 IF p_actor IS NULL OR p_item IS NULL OR p_at IS NULL OR NOT isfinite(p_at) THEN RETURN jsonb_build_object('error','VALIDATION'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-medication-catalog:'||clinic::text,0));
 SELECT m.role INTO actor_role FROM public.oa_team_members m JOIN oa_private.workforce_identities i ON i.id=m.user_id
 WHERE m.organization_id=clinic AND m.user_id=p_actor AND m.active AND i.active AND m.role IN ('owner','manager','clinician','ma') FOR SHARE OF m,i;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','FORBIDDEN'); END IF;
 SELECT i.id,i.sku,i.reorder_threshold INTO product FROM public.oa_inventory_items i WHERE i.organization_id=clinic AND i.id=p_item AND i.sku ~ '^FIXTURE-MED-' AND EXISTS(SELECT 1 FROM oa_private.medication_catalog_revisions c WHERE c.organization_id=clinic AND c.item_id=i.id AND c.status='approved') FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','NOT_FOUND'); END IF;
 IF (SELECT count(*) FROM oa_private.medication_containers c WHERE c.organization_id=clinic AND c.item_id=p_item)>10000 THEN RETURN jsonb_build_object('error','CONFLICT'); END IF;
 current_approved:=EXISTS(SELECT 1 FROM oa_private.medication_catalog_current c WHERE c.organization_id=clinic AND c.item_id=p_item AND c.status='approved');
 -- Separate physical shortage from the existing canonical non-use loss bucket using retained events.
 -- Do not count a shortage as physical waste, or infer treatment from synthetic usage.
 WITH loss AS (
 SELECT e.vial_id,sum((e.result->>'inventory_loss_delta')::bigint) AS lost_units,sum((e.result->>'inventory_loss_cost_cents')::bigint) AS lost_cents,
 count(*) FILTER(WHERE NOT (e.result ?& ARRAY['inventory_loss_delta','inventory_loss_cost_cents']) OR e.result->>'inventory_loss_delta' IS NULL OR (e.result->>'inventory_loss_delta')::bigint<=0) AS invalid,
 count(*) AS event_count,count(e.result->>'inventory_loss_cost_cents') AS known_cost_events
 FROM oa_private.medication_container_events e JOIN oa_private.medication_containers c ON c.organization_id=e.organization_id AND c.vial_id=e.vial_id
 WHERE e.organization_id=clinic AND c.item_id=p_item AND e.action='physical_count' GROUP BY e.vial_id
 ), evidence AS (
 SELECT v.vial_id,v.catalog_revision,v.unit,v.quantity_units,v.lot,s.state,s.remaining_units,s.used_units,
 COALESCE(l.lost_units,0) AS lost_units,s.wasted_units::bigint-COALESCE(l.lost_units,0) AS physical_waste_units,
 v.acquisition_cost_cents,s.used_cost_cents,
 CASE WHEN v.acquisition_cost_cents IS NOT NULL THEN COALESCE(l.lost_cents,0) END AS lost_cents,
 CASE WHEN v.acquisition_cost_cents IS NOT NULL THEN s.wasted_cost_cents::bigint-COALESCE(l.lost_cents,0) END AS physical_waste_cents,
 CASE WHEN v.acquisition_cost_cents IS NOT NULL THEN v.acquisition_cost_cents::bigint-s.used_cost_cents-s.wasted_cost_cents END AS remaining_cents,
 s.wasted_units,s.wasted_cost_cents,s.hold_at,(h.recall_id IS NOT NULL OR s.state='recalled') AS recalled,
 (s.remaining_units>0 AND s.hold_at<=p_at) AS deadline_passed,
 (s.remaining_units>0 AND s.state='received_unopened' AND s.hold_at>p_at AND h.recall_id IS NULL AND cc.status='approved' AND cc.revision=v.catalog_revision) IS TRUE AS unheld_unopened,
 (s.remaining_units>0 AND (s.state NOT IN ('received_unopened','opened') OR s.hold_at<=p_at OR h.recall_id IS NOT NULL OR cc.status IS DISTINCT FROM 'approved' OR cc.revision IS DISTINCT FROM v.catalog_revision)) AS held,
 COALESCE(l.invalid,0)=0 AND COALESCE(l.known_cost_events,0)=CASE WHEN v.acquisition_cost_cents IS NULL THEN 0 ELSE COALESCE(l.event_count,0) END AS loss_valid,
 (SELECT count(*) FROM oa_private.medication_container_events e WHERE e.organization_id=v.organization_id AND e.vial_id=v.vial_id AND e.movement_id IS NOT NULL) AS terminal_movements
 FROM oa_private.medication_received_containers v JOIN oa_private.medication_container_status s ON s.organization_id=v.organization_id AND s.vial_id=v.vial_id
 LEFT JOIN loss l ON l.vial_id=v.vial_id LEFT JOIN oa_private.medication_lot_recalls h ON h.organization_id=v.organization_id AND h.item_id=v.item_id AND h.lot=v.lot
 LEFT JOIN oa_private.medication_catalog_current cc ON cc.organization_id=v.organization_id AND cc.item_id=v.item_id
 WHERE v.organization_id=clinic AND v.item_id=p_item
 )
 SELECT count(*) FILTER(WHERE remaining_units>0),count(*) FILTER(WHERE unheld_unopened),count(*) FILTER(WHERE held),
 count(*) FILTER(WHERE remaining_units>0 AND hold_at>p_at AND hold_at<=p_at+interval '30 days'),count(*) FILTER(WHERE deadline_passed),count(*) FILTER(WHERE remaining_units>0 AND recalled),
 COALESCE(bool_and(loss_valid AND physical_waste_units>=0 AND quantity_units::bigint=remaining_units::bigint+used_units+physical_waste_units+lost_units AND terminal_movements=CASE WHEN remaining_units=0 THEN 1 ELSE 0 END
 AND (acquisition_cost_cents IS NULL AND used_cost_cents IS NULL AND wasted_cost_cents IS NULL OR acquisition_cost_cents IS NOT NULL AND used_cost_cents IS NOT NULL AND wasted_cost_cents IS NOT NULL AND physical_waste_cents>=0 AND lost_cents>=0 AND remaining_cents>=0 AND used_cost_cents::bigint+wasted_cost_cents=(used_units::bigint+wasted_units)*acquisition_cost_cents::bigint/quantity_units)),true),
 jsonb_build_object('received_containers',count(*),'terminal_containers',count(*) FILTER(WHERE remaining_units=0),'missing_containers',count(*) FILTER(WHERE state='missing'),'opened_containers',count(*) FILTER(WHERE state='opened')),
 jsonb_build_object('known_acquisition_cents',COALESCE(sum(acquisition_cost_cents),0),'known_used_cents',COALESCE(sum(used_cost_cents),0),'known_physical_waste_cents',COALESCE(sum(physical_waste_cents),0),'known_shortage_cents',COALESCE(sum(lost_cents),0),'known_remaining_cents',COALESCE(sum(remaining_cents),0),
 'unknown_cost_containers',count(*) FILTER(WHERE acquisition_cost_cents IS NULL),
 'unknown_remaining_cost_containers',count(*) FILTER(WHERE acquisition_cost_cents IS NULL AND remaining_units>0),
 'acquisition_cents',CASE WHEN count(*) FILTER(WHERE acquisition_cost_cents IS NULL)=0 THEN COALESCE(sum(acquisition_cost_cents),0) END,
 'used_cents',CASE WHEN count(*) FILTER(WHERE acquisition_cost_cents IS NULL AND used_units>0)=0 THEN COALESCE(sum(used_cost_cents),0) END,
 'physical_waste_cents',CASE WHEN count(*) FILTER(WHERE acquisition_cost_cents IS NULL AND physical_waste_units>0)=0 THEN COALESCE(sum(physical_waste_cents),0) END,
 'shortage_cents',CASE WHEN count(*) FILTER(WHERE acquisition_cost_cents IS NULL AND lost_units>0)=0 THEN COALESCE(sum(lost_cents),0) END,
 'remaining_cents',CASE WHEN count(*) FILTER(WHERE acquisition_cost_cents IS NULL AND remaining_units>0)=0 THEN COALESCE(sum(remaining_cents),0) END)
 INTO physical_count,unopened_count,held_count,expiring_count,expired_count,recalled_count,integrity,totals,valuation FROM evidence;
 SELECT COALESCE(sum(m.quantity_delta::bigint),0) INTO canonical_count FROM public.oa_inventory_movements m WHERE m.organization_id=clinic AND m.item_id=p_item;
 integrity:=integrity AND canonical_count=physical_count AND oa_private.medication_item_ledger_matches(clinic,p_item);
 SELECT (SELECT count(*) FROM oa_private.medication_physical_count_current c JOIN oa_private.medication_containers v ON v.organization_id=c.organization_id AND v.vial_id=c.vial_id WHERE c.organization_id=clinic AND v.item_id=p_item AND c.status='pending')+
 (SELECT count(*) FROM oa_private.medication_quantity_correction_current c JOIN oa_private.medication_containers v ON v.organization_id=c.organization_id AND v.vial_id=c.vial_id WHERE c.organization_id=clinic AND v.item_id=p_item AND c.status='pending') INTO pending_count;
 SELECT COALESCE(jsonb_agg(to_jsonb(g) ORDER BY g.catalog_revision,g.unit),'[]'::jsonb) INTO groups FROM (
 SELECT v.catalog_revision,v.unit,sum(v.quantity_units::bigint) AS received_units,sum(s.remaining_units::bigint) AS remaining_units,sum(s.used_units::bigint) AS used_units,
 sum(s.wasted_units::bigint-COALESCE(l.units,0)) AS physical_waste_units,sum(COALESCE(l.units,0)) AS shortage_units
 FROM oa_private.medication_received_containers v JOIN oa_private.medication_container_status s ON s.organization_id=v.organization_id AND s.vial_id=v.vial_id
 LEFT JOIN LATERAL (SELECT sum((e.result->>'inventory_loss_delta')::bigint) AS units FROM oa_private.medication_container_events e WHERE e.organization_id=v.organization_id AND e.vial_id=v.vial_id AND e.action='physical_count') l ON true
 WHERE v.organization_id=clinic AND v.item_id=p_item GROUP BY v.catalog_revision,v.unit) g;
 SELECT COALESCE(jsonb_agg(to_jsonb(g) ORDER BY g.lot),'[]'::jsonb) INTO lots FROM (
 SELECT v.lot,count(*) FILTER(WHERE s.remaining_units>0) AS physical_count,count(*) FILTER(WHERE s.remaining_units>0 AND s.hold_at<=p_at) AS expired_count,
 count(*) FILTER(WHERE s.remaining_units>0 AND s.hold_at>p_at AND s.hold_at<=p_at+interval '30 days') AS expiring_count,
 min(s.hold_at) FILTER(WHERE s.remaining_units>0) AS earliest_deadline,(h.recall_id IS NOT NULL) AS lot_recalled
 FROM oa_private.medication_received_containers v JOIN oa_private.medication_container_status s ON s.organization_id=v.organization_id AND s.vial_id=v.vial_id
 LEFT JOIN oa_private.medication_lot_recalls h ON h.organization_id=v.organization_id AND h.item_id=v.item_id AND h.lot=v.lot
 WHERE v.organization_id=clinic AND v.item_id=p_item GROUP BY v.lot,h.recall_id) g;
 alerts:=jsonb_build_object('reorder_threshold',product.reorder_threshold,'reorder_review_needed',current_approved AND integrity AND pending_count=0 AND unopened_count<=product.reorder_threshold,
 'inventory_discrepancy',NOT integrity,'pending_review_count',pending_count,'expiry_review_count',expiring_count,'deadline_passed_count',expired_count,'recalled_physical_count',recalled_count,'catalog_review_needed',NOT current_approved,'expiry_window_days',30,'automatic_purchase',false,'notification_sent',false);
 RETURN jsonb_build_object('item_id',p_item,'sku',product.sku,'as_of',p_at,'canonical_stock_count',canonical_count,'physical_remaining_count',physical_count,'unheld_unopened_count',unopened_count,
 'held_count',held_count,'integrity_ok',integrity,'stock_review_complete',integrity AND pending_count=0,'counts',totals,'quantity_groups',groups,'lots',lots,'alerts',alerts,
 'valuation',CASE WHEN actor_role IN ('owner','manager') AND integrity THEN valuation ELSE NULL END,'additional_expense_cents',0,'profitability_established',false,'clinical_use_enabled',false,'mode','synthetic_test');
 END $med$;`,
 `REVOKE ALL ON FUNCTION oa_private.read_medication_valuation(uuid,uuid,timestamptz) FROM PUBLIC,anon,authenticated;`,
 `GRANT EXECUTE ON FUNCTION oa_private.read_medication_valuation(uuid,uuid,timestamptz) TO ${role};`
 ];
}
