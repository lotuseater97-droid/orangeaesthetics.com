// Disposable review only: canonical business register access and restricted synthetic evidence.
import {manualRefundTotalSql,manualInvoiceNetSql} from '../../lib/hosted-manual-refund-evidence.mjs';
import {manualPickupExclusionSql} from '../../lib/hosted-manual-recognition.mjs';
import {hostedExpensePaymentProofSql} from '../../lib/hosted-expense-review.mjs';
import {applyMembershipPeriodSql,membershipSourceSql} from '../../lib/hosted-membership-periods.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function hostedBusinessReadGrantPlan({roleName,organizationId}={}){
 if(typeof roleName!=='string'||!/^oa_fixture_business_[a-f0-9]{24}$/.test(roleName)||!uuid.test(organizationId??''))throw TypeError('Explicit disposable business login and clinic required');
 const role='"'+roleName+'"',org="'"+organizationId+"'::uuid",scope='organization_id='+org;
 return [
 `DO $review$ BEGIN
 IF current_database() !~ '^oa_fixture_db_[a-f0-9]{24}$' OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='${roleName}' AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls AND NOT rolreplication AND NOT rolinherit) OR EXISTS (SELECT 1 FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.member WHERE r.rolname='${roleName}') THEN RAISE EXCEPTION 'Disposable unprivileged business login required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.oa_organizations WHERE id=${org}) THEN RAISE EXCEPTION 'Unknown clinic'; END IF;
 END $review$;`,
 `GRANT USAGE ON SCHEMA oa_private,public TO ${role};`,
 `GRANT SELECT (id,issuer,subject,active) ON oa_private.workforce_identities TO ${role};`,
 `CREATE POLICY oa_business_identity_read ON oa_private.workforce_identities FOR SELECT TO ${role} USING (EXISTS (SELECT 1 FROM public.oa_team_members m WHERE m.organization_id=${org} AND m.user_id=workforce_identities.id AND m.active));`,
 `GRANT SELECT (organization_id,user_id,role,active) ON public.oa_team_members TO ${role};`,
 `CREATE POLICY oa_business_read ON public.oa_team_members FOR SELECT TO ${role} USING (${scope});`,
 ...['oa_tasks','oa_invoices','oa_expenses','oa_contacts','oa_vendors','oa_service_prices'].flatMap(table=>[
 `GRANT SELECT ON public.${table} TO ${role};`,
 `CREATE POLICY oa_business_read ON public.${table} FOR SELECT TO ${role} USING (${scope});`
 ]),
 `GRANT SELECT (id,organization_id,invoice_id,amount_cents,method,status,deposited_at,created_at) ON public.oa_payments TO ${role};`,
 `CREATE POLICY oa_business_read ON public.oa_payments FOR SELECT TO ${role} USING (${scope});`
 ];
}

// Explicit disposable-only grants for existing draft/review and operational register adapters.
// Keep these column lists shared with startup privilege validation. No payment, catalog, payroll,
// appointment, workforce or customer writes. No invoice status changes in this slice.
export const businessDraftInsertColumns=Object.freeze({
 oa_expenses:['organization_id','vendor_id','category','amount_cents','incurred_on','status'],
 oa_invoices:['organization_id','contact_id','status','currency','total_cents','balance_cents','due_at'],
 oa_invoice_lines:['organization_id','invoice_id','line_number','service_code','description','quantity','unit_price_cents','total_cents'],
 oa_idempotency_keys:['organization_id','key','request_hash','status'],
 oa_audit_events:['organization_id','actor_id','entity_type','entity_id','action'],
 oa_vendors:['organization_id','name'],
 oa_tasks:['organization_id','title','status','assigned_to','due_at']
});
export const businessDraftUpdateColumns=Object.freeze({oa_expenses:['status'],oa_idempotency_keys:['status','result_ref','result_json'],oa_tasks:['status','assigned_to']});
export function hostedBusinessDraftGrantPlan({roleName,organizationId,includeInvoiceReview=false,includeGuestOrders=false,includeMembershipPeriods=false,includeMemberOrders=false}={}){
 if(typeof includeMemberOrders!=='boolean'||includeMemberOrders&&!includeInvoiceReview)throw TypeError('Registered order evidence requires invoice review');
 if(typeof includeMembershipPeriods!=='boolean'||includeMembershipPeriods&&!includeInvoiceReview)throw TypeError('Membership period review requires invoice review');
 if(typeof includeGuestOrders!=='boolean'||includeGuestOrders&&!includeInvoiceReview)throw TypeError('Guest order evidence requires invoice review');
 if(typeof includeInvoiceReview!=='boolean')throw TypeError('Explicit invoice review flag required');
 if(typeof roleName!=='string'||!/^oa_fixture_businesswrite_[a-f0-9]{24}$/.test(roleName)||!uuid.test(organizationId??''))throw TypeError('Explicit disposable draft login and clinic required');
 const role='"'+roleName+'"',org="'"+organizationId+"'::uuid",scope='organization_id='+org;
 // Existing draft transaction evidence and absence of retail linkage are required, not inferred from status.
 const manualProof=(invoice,allowRegistered=false)=>"EXISTS(SELECT 1 FROM public.oa_idempotency_keys k WHERE k.organization_id="+invoice+".organization_id AND k.result_ref="+invoice+".id::text AND k.status='committed' AND k.result_json->>'status'='draft' AND k.result_json->>'currency'='USD') AND EXISTS(SELECT 1 FROM public.oa_audit_events a WHERE a.organization_id="+invoice+".organization_id AND a.entity_id="+invoice+".id AND a.entity_type='invoice' AND a.action='create') AND "+manualPickupExclusionSql(invoice,allowRegistered&&includeMemberOrders);
 const retainedRefunds=manualRefundTotalSql('oa_invoices'),netReceipt=manualInvoiceNetSql('oa_invoices'),expensePaidProof=hostedExpensePaymentProofSql('oa_expenses');
 const insertChecks={
  oa_expenses:scope+" AND status='draft'",
  oa_invoices:scope+" AND status='draft' AND balance_cents=total_cents",
  oa_invoice_lines:scope+" AND EXISTS(SELECT 1 FROM public.oa_invoices i WHERE i.organization_id=oa_invoice_lines.organization_id AND i.id=oa_invoice_lines.invoice_id AND i.status='draft')",
  oa_idempotency_keys:scope+" AND status='pending'",
  oa_audit_events:scope+" AND ((entity_type IN ('invoice','vendor') AND action='create') OR (entity_type='expense' AND action IN ('create','transition')) OR (entity_type='task' AND action IN ('create','transition','reassign'))"+(includeInvoiceReview?" OR (entity_type='invoice' AND action IN ('reviewed_transition'"+(includeGuestOrders?",'reviewed_guest_order'":"")+(includeMembershipPeriods?",'reviewed_membership_period'":"")+(includeMemberOrders?",'reviewed_member_order'":"")+")) OR (entity_type='payment' AND action IN ('recorded_manual_receipt','reviewed_manual_recognition','reviewed_manual_refund')) OR (entity_type='expense' AND action IN ('reviewed_expense_payment','reviewed_expense_date','reviewed_expense_classification','reviewed_supplier_match','reviewed_supplier_release','reviewed_payroll_match'))":"")+")",
  oa_vendors:scope+" AND name LIKE 'Demo: %'",
  oa_tasks:scope+" AND status='open' AND title LIKE 'Demo: %' AND (assigned_to IS NULL OR EXISTS(SELECT 1 FROM public.oa_team_members m WHERE m.organization_id=oa_tasks.organization_id AND m.user_id=oa_tasks.assigned_to AND m.active AND m.role IN ('manager','clinician','ma')))"
 };
 return [
 `DO $review$ BEGIN
 IF current_database() !~ '^oa_fixture_db_[a-f0-9]{24}$' OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='${roleName}' AND rolcanlogin AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole AND NOT rolbypassrls AND NOT rolreplication AND NOT rolinherit) OR EXISTS (SELECT 1 FROM pg_auth_members a JOIN pg_roles r ON r.oid=a.member WHERE r.rolname='${roleName}') THEN RAISE EXCEPTION 'Disposable unprivileged draft login required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.oa_organizations WHERE id=${org}) THEN RAISE EXCEPTION 'Unknown clinic'; END IF;
 END $review$;`,
 `GRANT USAGE ON SCHEMA public TO ${role};`,
 `GRANT SELECT (organization_id,user_id,role,active) ON public.oa_team_members TO ${role};`,
 `CREATE POLICY oa_business_draft_team_read ON public.oa_team_members FOR SELECT TO ${role} USING (${scope});`,
 ...['oa_expenses','oa_invoices','oa_invoice_lines','oa_service_prices','oa_idempotency_keys','oa_audit_events','oa_vendors','oa_tasks'].flatMap(table=>[
 `GRANT SELECT ON public.${table} TO ${role};`,
 `CREATE POLICY oa_business_draft_read ON public.${table} FOR SELECT TO ${role} USING (${scope});`
 ]),
 ...Object.entries(businessDraftInsertColumns).flatMap(([table,columns])=>[
 `GRANT INSERT (${columns.join(',')}) ON public.${table} TO ${role};`,
 `CREATE POLICY oa_business_draft_insert ON public.${table} FOR INSERT TO ${role} WITH CHECK (${insertChecks[table]});`
 ]),
 ...Object.entries(businessDraftUpdateColumns).map(([table,columns])=>`GRANT UPDATE (${columns.join(',')}) ON public.${table} TO ${role};`),
 `CREATE POLICY oa_business_draft_expense_update ON public.oa_expenses FOR UPDATE TO ${role} USING (${scope} AND (status IN ('draft','submitted','rejected')${includeInvoiceReview?` OR (status='approved' AND ${expensePaidProof})`:''})) WITH CHECK (${scope} AND ${includeInvoiceReview?`((status IN ('draft','submitted','approved','rejected') AND NOT ${expensePaidProof}) OR (status='paid' AND ${expensePaidProof}))`:"status IN ('draft','submitted','approved','rejected')"});`,
 `CREATE POLICY oa_business_draft_idempotency_finish ON public.oa_idempotency_keys FOR UPDATE TO ${role} USING (${scope} AND status='pending') WITH CHECK (${scope} AND status='committed');`,
 `CREATE POLICY oa_business_task_update ON public.oa_tasks FOR UPDATE TO ${role} USING (${scope} AND status IN ('open','in_progress')) WITH CHECK (${scope} AND status IN ('open','in_progress','done','cancelled') AND (assigned_to IS NULL OR EXISTS(SELECT 1 FROM public.oa_team_members m WHERE m.organization_id=oa_tasks.organization_id AND m.user_id=oa_tasks.assigned_to AND m.role IN ('manager','clinician','ma'))));`,
 ...(includeMemberOrders?[
 `CREATE VIEW oa_private.member_order_source WITH (security_barrier=true) AS SELECT l.organization_id,l.member_id,l.contact_id,c.revision,c.items FROM oa_private.member_business_links l JOIN orange_app.members m ON m.id=l.member_id JOIN oa_private.member_draft_carts c ON c.organization_id=l.organization_id AND c.member_id=l.member_id WHERE l.organization_id=${org} AND l.active AND m.status='active';`,
 `REVOKE ALL ON oa_private.member_order_source FROM PUBLIC,anon,authenticated;`,
 `GRANT SELECT ON oa_private.member_order_source TO ${role};`
 ]:[]),
 ...(includeMembershipPeriods?[
 `CREATE VIEW oa_private.membership_period_source WITH (security_barrier=true) AS ${membershipSourceSql(organizationId)};`,
 `REVOKE ALL ON oa_private.membership_period_source FROM PUBLIC;`,
 `GRANT SELECT ON oa_private.membership_period_source,oa_private.membership_paid_periods TO ${role};`,
 ...(includeMemberOrders?[`GRANT SELECT ON oa_private.member_order_history TO ${role};`]:[]),
 applyMembershipPeriodSql(organizationId,roleName,{includeMemberOrders}),
 `REVOKE ALL ON FUNCTION oa_private.apply_synthetic_membership_period(uuid) FROM PUBLIC,anon,authenticated;`,
 `GRANT EXECUTE ON FUNCTION oa_private.apply_synthetic_membership_period(uuid) TO ${role};`
 ]:[]),
 ...(includeGuestOrders?[
 `CREATE VIEW oa_private.guest_order_source WITH (security_barrier=true) AS SELECT organization_id,id,contact_id,items,subtotal_cents FROM oa_private.guest_retail_drafts WHERE organization_id=${org};`,
 `REVOKE ALL ON oa_private.guest_order_source FROM PUBLIC;`,
 `GRANT SELECT ON oa_private.guest_order_source TO ${role};`
 ]:[]),
 ...(includeInvoiceReview?[
 `GRANT USAGE ON SCHEMA oa_private TO ${role};`,
 `GRANT SELECT (organization_id,invoice_id${includeMemberOrders?',order_evidence_id,member_id,contact_id,order_id':''}) ON oa_private.retail_pickups TO ${role};`,
 `CREATE POLICY oa_manual_review_pickup_read ON oa_private.retail_pickups FOR SELECT TO ${role} USING (${scope});`,
 `GRANT SELECT (id,organization_id,invoice_id,status,amount_cents,method,deposited_at,created_at) ON public.oa_payments TO ${role};`,
 `CREATE POLICY oa_manual_review_payment_read ON public.oa_payments FOR SELECT TO ${role} USING (${scope});`,
 `GRANT INSERT (organization_id,invoice_id,amount_cents,method,status) ON public.oa_payments TO ${role};`,
 `CREATE POLICY oa_manual_review_payment_insert ON public.oa_payments FOR INSERT TO ${role} WITH CHECK (${scope} AND status='succeeded' AND method IN ('cash','check','other') AND deposited_at IS NULL AND external_reference IS NULL AND EXISTS(SELECT 1 FROM public.oa_invoices i WHERE i.organization_id=oa_payments.organization_id AND i.id=oa_payments.invoice_id AND i.status IN ('issued','partially_paid') AND i.balance_cents>=oa_payments.amount_cents AND (${manualProof('i')})));`,
 `GRANT UPDATE (status,balance_cents) ON public.oa_invoices TO ${role};`,
 `CREATE POLICY oa_manual_review_invoice_update ON public.oa_invoices FOR UPDATE TO ${role} USING (${scope} AND (status IN ('draft','issued','partially_paid') OR (status='paid' AND ${retainedRefunds}>0 AND ${netReceipt}<total_cents)) AND (${manualProof('oa_invoices',true)})) WITH CHECK (${scope} AND (${manualProof('oa_invoices',true)}) AND ((status IN ('issued','void') AND balance_cents=total_cents) OR (status='partially_paid' AND balance_cents>0 AND balance_cents<total_cents) OR (status='paid' AND balance_cents=0)) AND (${retainedRefunds}=0 OR (balance_cents=total_cents-${netReceipt} AND status=CASE WHEN ${netReceipt}=0 THEN 'issued' WHEN balance_cents=0 THEN 'paid' ELSE 'partially_paid' END)));`
 ]:[])
 ];
}
