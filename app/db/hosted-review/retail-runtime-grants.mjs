// Dedicated retail runtime for one clinic. Generates review SQL; does not connect or create roles.
import {manualRefundTotalSql} from '../../lib/hosted-manual-refund-evidence.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function hostedRetailGrantPlan({roleName,organizationId,includeMemberOrders=false}={}){
 if(typeof includeMemberOrders!=='boolean'||includeMemberOrders&&!/^oa_fixture_retail_[a-f0-9]{24}$/.test(roleName??''))throw TypeError('Disposable registered retail review required');
 if(typeof roleName!=='string'||!/^oa_[a-z0-9_]{3,59}$/.test(roleName)||!uuid.test(organizationId??''))throw TypeError('Dedicated retail login and clinic required');
 const role='"'+roleName+'"',org="'"+organizationId+"'::uuid",scope='organization_id='+org;
 const names=['retail_pickups','retail_reserved_items','retail_stock_receipts','retail_handoffs','retail_handoff_items','retail_releases','retail_returns','retail_cost_allocations','retail_return_allocations'];
 return [
 `DO $review$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='${roleName}' AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls AND NOT rolreplication AND NOT rolinherit)
 OR EXISTS(SELECT 1 FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.member WHERE r.rolname='${roleName}')
 OR NOT EXISTS(SELECT 1 FROM public.oa_organizations WHERE id=${org})
 OR has_table_privilege('${roleName}','orange_app.orders','SELECT')
 OR has_table_privilege('${roleName}','public.oa_payments','SELECT')
 OR has_table_privilege('${roleName}','oa_private.checkin_credentials','SELECT')
 OR has_table_privilege('${roleName}','public.oa_appointments','UPDATE')
 THEN RAISE EXCEPTION 'Unsafe retail runtime role'; END IF;
 END $review$;`,
 `CREATE VIEW oa_private.retail_catalog WITH (security_barrier=true) AS SELECT sku,name FROM orange_app.catalog_items WHERE kind='retail' AND active;`,
 ...(includeMemberOrders?[
 `DO $registered$ BEGIN IF current_database() !~ '^oa_fixture_db_[a-f0-9]{24}$' THEN RAISE EXCEPTION 'Disposable registered retail review required'; END IF; END $registered$;`,
 // The underlying projection is intentionally NOT granted to any runtime role.
 `CREATE VIEW oa_private.registered_retail_source WITH (security_barrier=true) AS
 SELECT o.organization_id,o.invoice_id,o.evidence_id AS order_evidence_id,o.member_id,i.contact_id,items.lines AS items,
 (l.active AND m.status='active' AND o.current_invoice_status='paid' AND o.current_balance_cents=0 AND o.current_refunded_cents=0 AND o.current_net_cents=o.total_cents
 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(o.lines) x WHERE x->>'kind'='retail' AND NOT EXISTS(SELECT 1 FROM oa_private.retail_catalog c WHERE c.sku=x->>'sku'))) AS settlement_recorded,
 (o.current_invoice_status='issued' AND o.current_balance_cents=o.total_cents AND o.current_refunded_cents=o.total_cents AND o.current_net_cents=0
 AND NOT EXISTS(SELECT 1 FROM public.oa_payments p WHERE p.organization_id=i.organization_id AND p.invoice_id=i.id AND ${manualRefundTotalSql('i','p')}<>p.amount_cents)) AS full_refund_recorded
 FROM oa_private.member_order_history o JOIN public.oa_invoices i ON i.organization_id=o.organization_id AND i.id=o.invoice_id
 JOIN oa_private.member_business_links l ON l.organization_id=o.organization_id AND l.member_id=o.member_id AND l.contact_id=i.contact_id
 JOIN orange_app.members m ON m.id=l.member_id
 CROSS JOIN LATERAL (SELECT jsonb_agg(jsonb_build_object('sku',x->>'sku','quantity',(x->>'quantity')::int) ORDER BY x->>'sku') AS lines FROM jsonb_array_elements(o.lines) x WHERE x->>'kind'='retail') items
 WHERE o.organization_id=${org} AND o.current_reconciled AND o.original_receipts_match
 AND items.lines IS NOT NULL AND jsonb_array_length(o.lines) BETWEEN 1 AND 15
 AND jsonb_array_length(o.lines)=(SELECT count(DISTINCT x->>'sku') FROM jsonb_array_elements(o.lines) x)
 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(o.lines) x WHERE x->>'kind'='retail' AND ((x->>'quantity')::int NOT BETWEEN 1 AND 100 OR NOT EXISTS(SELECT 1 FROM orange_app.catalog_items c WHERE c.sku=x->>'sku' AND c.kind='retail')))
 AND jsonb_array_length(o.lines)=(SELECT count(*) FROM public.oa_invoice_lines x WHERE x.organization_id=o.organization_id AND x.invoice_id=o.invoice_id)
 AND jsonb_array_length(o.lines)=(SELECT count(DISTINCT x->>'line_id') FROM jsonb_array_elements(o.lines) x)
 AND (SELECT COALESCE(sum((x->>'total_cents')::bigint),0) FROM jsonb_array_elements(o.lines) x)=o.total_cents
 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(o.lines) x WHERE NOT EXISTS(SELECT 1 FROM public.oa_invoice_lines cl WHERE cl.organization_id=o.organization_id AND cl.invoice_id=o.invoice_id AND cl.id::text=x->>'line_id' AND cl.service_code=x->>'sku' AND cl.description=x->>'description' AND cl.quantity::text=x->>'quantity' AND cl.unit_price_cents::text=x->>'unit_price_cents' AND cl.total_cents::text=x->>'total_cents'))
 AND jsonb_array_length(o.receipts) BETWEEN 1 AND 36 AND jsonb_array_length(o.receipts)=(SELECT count(DISTINCT r->>'payment_id') FROM jsonb_array_elements(o.receipts) r)
 AND (SELECT COALESCE(sum((r->>'amount_cents')::bigint),0) FROM jsonb_array_elements(o.receipts) r)=o.total_cents
 AND jsonb_array_length(o.allocations) BETWEEN 1 AND 36 AND jsonb_array_length(o.allocations)=(SELECT count(DISTINCT ROW(a->>'payment_id',a->>'line_id')) FROM jsonb_array_elements(o.allocations) a)
 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(o.allocations) a WHERE (a->>'amount_cents')::bigint<=0 OR a->>'amount_cents' IS NULL OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(o.lines) x WHERE x->>'line_id'=a->>'line_id') OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(o.receipts) r WHERE r->>'payment_id'=a->>'payment_id'))
 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(o.lines) x WHERE (x->>'total_cents')::bigint IS DISTINCT FROM (SELECT COALESCE(sum((a->>'amount_cents')::bigint),0) FROM jsonb_array_elements(o.allocations) a WHERE a->>'line_id'=x->>'line_id'))
 AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(o.receipts) r WHERE (r->>'amount_cents')::bigint IS DISTINCT FROM (SELECT COALESCE(sum((a->>'amount_cents')::bigint),0) FROM jsonb_array_elements(o.allocations) a WHERE a->>'payment_id'=r->>'payment_id'))
;`,
 'REVOKE ALL ON oa_private.registered_retail_source FROM PUBLIC,anon,authenticated;',
 `CREATE FUNCTION oa_private.lock_retail_member_order(p_invoice uuid,p_evidence uuid) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $registered$
 DECLARE e record;
 BEGIN
 IF current_database() !~ '^oa_fixture_db_[a-f0-9]{24}$' OR session_user<>'${roleName}' THEN RAISE EXCEPTION 'Disposable registered retail review required' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-manual-invoice-review:'||${org}::text||':'||p_invoice::text,0));
 PERFORM 1 FROM public.oa_invoices WHERE organization_id=${org} AND id=p_invoice FOR UPDATE;
 SELECT * INTO e FROM oa_private.registered_retail_source WHERE organization_id=${org} AND invoice_id=p_invoice AND order_evidence_id=p_evidence AND settlement_recorded;
 IF NOT FOUND THEN RETURN NULL; END IF;
 PERFORM 1 FROM oa_private.member_business_links l JOIN orange_app.members m ON m.id=l.member_id WHERE l.organization_id=${org} AND l.member_id=e.member_id AND l.contact_id=e.contact_id AND l.active AND m.status='active' FOR SHARE OF l,m;
 IF NOT FOUND THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('contact_id',e.contact_id,'member_id',e.member_id,'items',e.items);
 END $registered$;`,
 'REVOKE ALL ON FUNCTION oa_private.lock_retail_member_order(uuid,uuid) FROM PUBLIC,anon,authenticated;',
 `GRANT EXECUTE ON FUNCTION oa_private.lock_retail_member_order(uuid,uuid) TO ${role};`
 ]:[]),
 `CREATE VIEW oa_private.retail_pickup_status WITH (security_barrier=true) AS SELECT p.organization_id,p.invoice_id,p.order_id,p.member_id,${includeMemberOrders?'p.order_evidence_id':'NULL::uuid AS order_evidence_id'},p.admitted_at,c.display_name AS customer_label,h.fulfilled_at,z.released_at,
  ${includeMemberOrders?'CASE WHEN p.order_evidence_id IS NOT NULL THEN COALESCE(re.settlement_recorded,false) ELSE ':''}(i.status='paid' AND i.balance_cents=0 AND i.total_cents>0 AND
   (SELECT COALESCE(sum(y.amount_cents),0) FROM public.oa_payments y WHERE y.organization_id=p.organization_id AND y.invoice_id=p.invoice_id AND y.status='succeeded')=i.total_cents
   AND NOT EXISTS(SELECT 1 FROM public.oa_payments y WHERE y.organization_id=p.organization_id AND y.invoice_id=p.invoice_id AND y.status IN ('pending','refunded'))
   AND (p.order_id IS NULL OR (o.status='paid' AND EXISTS(SELECT 1 FROM orange_app.payment_events e WHERE e.order_id=o.id AND e.processor='stripe' AND e.event_type='checkout.session.completed'))))${includeMemberOrders?' END':''} AS settlement_recorded
 FROM oa_private.retail_pickups p JOIN public.oa_contacts c ON c.organization_id=p.organization_id AND c.id=p.contact_id
 JOIN public.oa_invoices i ON i.organization_id=p.organization_id AND i.id=p.invoice_id
 LEFT JOIN orange_app.orders o ON o.id=p.order_id LEFT JOIN oa_private.retail_handoffs h ON h.organization_id=p.organization_id AND h.invoice_id=p.invoice_id LEFT JOIN oa_private.retail_releases z ON z.organization_id=p.organization_id AND z.invoice_id=p.invoice_id ${includeMemberOrders?'LEFT JOIN oa_private.registered_retail_source re ON re.organization_id=p.organization_id AND re.invoice_id=p.invoice_id AND re.order_evidence_id=p.order_evidence_id AND re.member_id=p.member_id AND re.contact_id=p.contact_id':''} WHERE p.organization_id=${org};`,
 // The only privileged read/lock function: fixed clinic, safe search path, exact invoice and
 // optional already-recorded canonical order. No finance writes or arbitrary SQL.
 `CREATE FUNCTION oa_private.lock_retail_settlement(p_invoice uuid,p_order uuid) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $settlement$
 DECLARE v_org constant uuid:=${org}; inv public.oa_invoices%ROWTYPE; ord orange_app.orders%ROWTYPE;
 v_member uuid; v_contact uuid; v_total numeric; v_paid numeric; v_lines jsonb; v_order_lines jsonb;
 BEGIN
  ${includeMemberOrders?`PERFORM pg_advisory_xact_lock(hashtextextended('oa-manual-invoice-review:'||v_org::text||':'||p_invoice::text,0)); IF EXISTS(SELECT 1 FROM public.oa_idempotency_keys k WHERE k.organization_id=v_org AND k.status='committed' AND k.result_json->>'evidence_kind'='member_order_evidence' AND k.result_json->>'invoice_id'=p_invoice::text) THEN RETURN NULL; END IF;`:''}
  SELECT * INTO inv FROM public.oa_invoices WHERE organization_id=v_org AND id=p_invoice FOR UPDATE;
  IF NOT FOUND OR inv.status<>'paid' OR inv.balance_cents<>0 OR inv.total_cents<=0 OR inv.currency<>'USD' THEN RETURN NULL; END IF;
  PERFORM 1 FROM public.oa_contacts WHERE organization_id=v_org AND id=inv.contact_id FOR SHARE;
  PERFORM 1 FROM public.oa_payments WHERE organization_id=v_org AND invoice_id=p_invoice FOR UPDATE;
  PERFORM 1 FROM public.oa_invoice_lines WHERE organization_id=v_org AND invoice_id=p_invoice FOR UPDATE;
  SELECT COALESCE(sum(amount_cents),0) INTO v_paid FROM public.oa_payments WHERE organization_id=v_org AND invoice_id=p_invoice AND status='succeeded';
  IF v_paid<>inv.total_cents OR EXISTS(SELECT 1 FROM public.oa_payments WHERE organization_id=v_org AND invoice_id=p_invoice AND status IN ('pending','refunded')) THEN RETURN NULL; END IF;
  SELECT COALESCE(sum(total_cents),0) INTO v_total FROM public.oa_invoice_lines WHERE organization_id=v_org AND invoice_id=p_invoice;
  IF v_total<>inv.total_cents OR EXISTS(SELECT 1 FROM public.oa_invoice_lines l LEFT JOIN orange_app.catalog_items c ON c.sku=l.service_code WHERE l.organization_id=v_org AND l.invoice_id=p_invoice AND (c.kind IS DISTINCT FROM 'retail' OR l.total_cents<>l.quantity::numeric*l.unit_price_cents)) THEN RETURN NULL; END IF;
  SELECT jsonb_agg(to_jsonb(x) ORDER BY x.sku) INTO v_lines FROM (
   SELECT service_code AS sku,sum(quantity)::int AS quantity FROM public.oa_invoice_lines WHERE organization_id=v_org AND invoice_id=p_invoice GROUP BY service_code) x;
  IF v_lines IS NULL OR jsonb_array_length(v_lines)>50 OR EXISTS(SELECT 1 FROM jsonb_to_recordset(v_lines) x(sku text,quantity int) WHERE x.quantity NOT BETWEEN 1 AND 100) THEN RETURN NULL; END IF;
  IF p_order IS NULL THEN
   IF EXISTS(SELECT 1 FROM oa_private.member_business_links WHERE organization_id=v_org AND contact_id=inv.contact_id) THEN RETURN NULL; END IF;
  ELSE
   SELECT * INTO ord FROM orange_app.orders WHERE id=p_order FOR UPDATE;
   IF NOT FOUND OR ord.status<>'paid' OR ord.currency<>'USD' OR ord.total_cents<>inv.total_cents THEN RETURN NULL; END IF;
   SELECT l.member_id,l.contact_id INTO v_member,v_contact FROM oa_private.member_business_links l JOIN orange_app.members m ON m.id=l.member_id
    WHERE l.organization_id=v_org AND l.member_id=ord.member_id AND l.active AND m.status='active' FOR SHARE OF l,m;
   IF NOT FOUND OR v_contact IS DISTINCT FROM inv.contact_id THEN RETURN NULL; END IF;
   PERFORM 1 FROM orange_app.order_items WHERE order_id=p_order FOR UPDATE;
   PERFORM 1 FROM orange_app.payment_events WHERE order_id=p_order FOR SHARE;
   IF NOT EXISTS(SELECT 1 FROM orange_app.payment_events WHERE order_id=p_order AND processor='stripe' AND event_type='checkout.session.completed') OR
    EXISTS(SELECT 1 FROM orange_app.order_items l JOIN orange_app.catalog_items c ON c.id=l.catalog_item_id WHERE l.order_id=p_order AND c.kind<>'retail') THEN RETURN NULL; END IF;
   SELECT COALESCE(sum(quantity::numeric*unit_price_cents),0) INTO v_total FROM orange_app.order_items WHERE order_id=p_order;
   IF v_total<>ord.total_cents THEN RETURN NULL; END IF;
   SELECT jsonb_agg(to_jsonb(x) ORDER BY x.sku) INTO v_order_lines FROM (
    SELECT c.sku,sum(l.quantity)::int AS quantity FROM orange_app.order_items l JOIN orange_app.catalog_items c ON c.id=l.catalog_item_id WHERE l.order_id=p_order GROUP BY c.sku) x;
   IF v_order_lines IS DISTINCT FROM v_lines THEN RETURN NULL; END IF;
   -- Equal aggregate quantities and total are insufficient if per-SKU prices differ.
   IF EXISTS(
    (SELECT service_code,unit_price_cents,sum(quantity) FROM public.oa_invoice_lines WHERE organization_id=v_org AND invoice_id=p_invoice GROUP BY service_code,unit_price_cents
     EXCEPT SELECT c.sku,l.unit_price_cents,sum(l.quantity) FROM orange_app.order_items l JOIN orange_app.catalog_items c ON c.id=l.catalog_item_id WHERE l.order_id=p_order GROUP BY c.sku,l.unit_price_cents)
    UNION ALL
    (SELECT c.sku,l.unit_price_cents,sum(l.quantity) FROM orange_app.order_items l JOIN orange_app.catalog_items c ON c.id=l.catalog_item_id WHERE l.order_id=p_order GROUP BY c.sku,l.unit_price_cents
     EXCEPT SELECT service_code,unit_price_cents,sum(quantity) FROM public.oa_invoice_lines WHERE organization_id=v_org AND invoice_id=p_invoice GROUP BY service_code,unit_price_cents)
   ) THEN RETURN NULL; END IF;
  END IF;
  RETURN jsonb_build_object('contact_id',inv.contact_id,'member_id',v_member,'items',v_lines);
 END $settlement$;`,
 'REVOKE ALL ON FUNCTION oa_private.lock_retail_settlement(uuid,uuid) FROM PUBLIC;',
 `CREATE FUNCTION oa_private.lock_retail_refund(p_invoice uuid) RETURNS boolean
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $refund$
 DECLARE v_org constant uuid:=${org}; inv public.oa_invoices%ROWTYPE; p oa_private.retail_pickups%ROWTYPE; refunded numeric;
 BEGIN
  SELECT * INTO p FROM oa_private.retail_pickups WHERE organization_id=v_org AND invoice_id=p_invoice;
  IF NOT FOUND THEN RETURN false; END IF;
  ${includeMemberOrders?`IF p.order_evidence_id IS NOT NULL THEN
   IF current_database() !~ '^oa_fixture_db_[a-f0-9]{24}$' OR session_user<>'${roleName}' THEN RAISE EXCEPTION 'Disposable registered refund review required' USING ERRCODE='42501'; END IF;
   PERFORM pg_advisory_xact_lock(hashtextextended('oa-manual-invoice-review:'||v_org::text||':'||p_invoice::text,0));
   PERFORM 1 FROM public.oa_invoices WHERE organization_id=v_org AND id=p_invoice FOR UPDATE;
   RETURN EXISTS(SELECT 1 FROM oa_private.registered_retail_source e WHERE e.organization_id=v_org AND e.invoice_id=p_invoice AND e.order_evidence_id=p.order_evidence_id AND e.member_id=p.member_id AND e.contact_id=p.contact_id AND e.full_refund_recorded
    AND NOT EXISTS(SELECT 1 FROM oa_private.retail_handoffs h WHERE h.organization_id=v_org AND h.invoice_id=p_invoice)
    AND e.items=(SELECT jsonb_agg(jsonb_build_object('sku',ri.sku,'quantity',r.quantity) ORDER BY ri.sku) FROM oa_private.retail_reserved_items r JOIN public.oa_inventory_items ri ON ri.organization_id=r.organization_id AND ri.id=r.item_id WHERE r.organization_id=v_org AND r.invoice_id=p_invoice));
  END IF;`:''}
  SELECT * INTO inv FROM public.oa_invoices WHERE organization_id=v_org AND id=p_invoice FOR UPDATE;
  IF NOT FOUND OR inv.status<>'refunded' OR inv.contact_id<>p.contact_id OR inv.balance_cents<>0 OR inv.total_cents<=0 THEN RETURN false; END IF;
  PERFORM 1 FROM public.oa_payments WHERE organization_id=v_org AND invoice_id=p_invoice FOR UPDATE;
  SELECT COALESCE(sum(amount_cents),0) INTO refunded FROM public.oa_payments WHERE organization_id=v_org AND invoice_id=p_invoice AND status='refunded';
  IF refunded<>inv.total_cents OR EXISTS(SELECT 1 FROM public.oa_payments WHERE organization_id=v_org AND invoice_id=p_invoice AND status IN ('succeeded','pending')) THEN RETURN false; END IF;
  IF p.order_id IS NOT NULL THEN
   PERFORM 1 FROM orange_app.orders WHERE id=p.order_id AND member_id=p.member_id AND status='refunded' AND total_cents=inv.total_cents FOR UPDATE;
   IF NOT FOUND THEN RETURN false; END IF;
  END IF;
  RETURN true;
 END $refund$;`,
 'REVOKE ALL ON FUNCTION oa_private.lock_retail_refund(uuid) FROM PUBLIC;',
 `GRANT EXECUTE ON FUNCTION oa_private.lock_retail_refund(uuid) TO ${role};`,

 'REVOKE ALL ON oa_private.retail_catalog,oa_private.retail_pickup_status FROM PUBLIC;',
 `GRANT USAGE ON SCHEMA oa_private,public TO ${role};`,
 `GRANT SELECT ON oa_private.callback_staff_directory,oa_private.retail_catalog,oa_private.retail_pickup_status TO ${role};`,
 `GRANT EXECUTE ON FUNCTION oa_private.lock_retail_settlement(uuid,uuid) TO ${role};`,
 ...names.flatMap(name=>[
  ...(name==='retail_pickups'?[`GRANT SELECT ON oa_private.${name} TO ${role};`,`GRANT INSERT (organization_id,invoice_id,contact_id,order_id,member_id,admitted_by,admitted_at${includeMemberOrders?',order_evidence_id':''}) ON oa_private.${name} TO ${role};`]:[`GRANT SELECT,INSERT ON oa_private.${name} TO ${role};`]),
  `CREATE POLICY oa_retail_select ON oa_private.${name} FOR SELECT TO ${role} USING (${scope});`,
  `CREATE POLICY oa_retail_insert ON oa_private.${name} FOR INSERT TO ${role} WITH CHECK (${scope}${includeMemberOrders&&name==='retail_pickups'?` AND (order_evidence_id IS NULL OR (oa_private.lock_retail_member_order(invoice_id,order_evidence_id)->>'member_id'=member_id::text AND oa_private.lock_retail_member_order(invoice_id,order_evidence_id)->>'contact_id'=contact_id::text))`:''});`
 ]),
 `GRANT SELECT ON public.oa_inventory_items,public.oa_inventory_movements TO ${role};`,
 `GRANT INSERT (organization_id,sku,description) ON public.oa_inventory_items TO ${role};`,
 `GRANT INSERT (organization_id,item_id,quantity_delta,reason,created_at) ON public.oa_inventory_movements TO ${role};`,
 `CREATE POLICY oa_retail_select ON public.oa_inventory_items FOR SELECT TO ${role} USING (${scope});`,
 `CREATE POLICY oa_retail_insert ON public.oa_inventory_items FOR INSERT TO ${role} WITH CHECK (${scope} AND EXISTS(SELECT 1 FROM oa_private.retail_catalog c WHERE c.sku=oa_inventory_items.sku));`,
 `CREATE POLICY oa_retail_select ON public.oa_inventory_movements FOR SELECT TO ${role} USING (${scope});`,
 `CREATE POLICY oa_retail_insert ON public.oa_inventory_movements FOR INSERT TO ${role} WITH CHECK (${scope} AND ((reason='retail_receipt' AND quantity_delta>0) OR (reason='retail_handoff' AND quantity_delta<0) OR (reason='retail_return' AND quantity_delta>0)));`
 ];
}
