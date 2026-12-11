// Canonical synthetic membership periods anchored to existing reviewed invoice/receipt records.
// Real billing, redemption and forfeiture are never enabled by these records.
import {BusinessError} from './business-api.mjs';
import {createPostgresTransactionRunner} from './postgres-transaction-runner.mjs';
import {createPostgresIdempotencyAdapter} from './postgres-idempotency.mjs';
import {inspectHostedManualInvoice,manualInvoiceNetSql,manualRefundTotalSql} from './hosted-manual-refund-evidence.mjs';
import {manualReceiptProofSql} from './hosted-manual-recognition.mjs';
import {isReviewNote,manualInvoiceReviewLockKey} from './business-register-policy.mjs';
import {membershipPeriodPlans,nextMonth} from './membership-period-policy.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,message)=>{throw new BusinessError(code,message);};
const plans=new Map(membershipPeriodPlans.map(p=>['membership_'+p.code,p]));
const cents=v=>{const n=Number(v);if(!Number.isSafeInteger(n)||n<0)fail('INTERNAL','Invalid canonical cents');return n;};
const sum=rows=>rows.reduce((a,b)=>cents(a+cents(b)),0);
const safe=v=>{const {review_note,actor_id,audit_id,evidence_kind,...result}=v;return result;};
const literalOrg=id=>{if(!uuid.test(id??''))throw TypeError('Scoped membership review required');return "'"+id+"'::uuid";};
const planValues=membershipPeriodPlans.map(p=>{
 if(!/^[a-z]+$/.test(p.code)||!Number.isSafeInteger(p.price_cents)||p.price_cents<=0||!Number.isSafeInteger(p.credits)||p.credits<1)throw Error('Invalid membership catalog');
 return "('"+p.code+"',"+p.price_cents+","+p.credits+")";
}).join(',');
const creationProof=`EXISTS(SELECT 1 FROM public.oa_idempotency_keys k WHERE k.organization_id=i.organization_id AND k.status='committed' AND k.result_ref=i.id::text AND k.result_json->>'status'='draft' AND k.result_json->>'currency'='USD' AND k.result_json->>'total_cents'=i.total_cents::text) AND EXISTS(SELECT 1 FROM public.oa_audit_events a WHERE a.organization_id=i.organization_id AND a.entity_type='invoice' AND a.entity_id=i.id AND a.action='create')`;
const settlementProof=`i.status='paid' AND i.balance_cents=0 AND i.currency='USD' AND ${manualRefundTotalSql('i')}=0 AND ${manualInvoiceNetSql('i')}=i.total_cents AND EXISTS(SELECT 1 FROM public.oa_payments p WHERE p.organization_id=i.organization_id AND p.invoice_id=i.id) AND NOT EXISTS(SELECT 1 FROM public.oa_payments p WHERE p.organization_id=i.organization_id AND p.invoice_id=i.id AND NOT ${manualReceiptProofSql()})`;
export const membershipPeriodLockKey=(org,member)=>'oa-synthetic-membership:'+org+':'+member;
export function membershipPeriodProjectionSql(organizationId){
 const org=literalOrg(organizationId);
 return `SELECT l.organization_id,l.member_id,k.id AS evidence_id,s.id AS membership_id,g.id AS grant_id,i.id AS invoice_id,s.plan_code,
 (k.result_json->>'period_start')::timestamptz AS period_start,(k.result_json->>'period_end')::timestamptz AS period_end,
 (k.result_json->>'total_cents')::bigint AS total_cents,g.quantity,k.result_json->'line' AS line,k.result_json->'receipts' AS receipts,
 k.result_json->>'recorded_at' AS recorded_at,i.status AS current_invoice_status,i.balance_cents AS current_balance_cents,
 (${settlementProof} AND i.total_cents=(k.result_json->>'total_cents')::bigint) AS current_settlement_verified,
 c.requested_at AS cancellation_requested_at,c.effective_at AS cancellation_effective_at
 FROM oa_private.member_business_links l
 JOIN public.oa_idempotency_keys k ON k.organization_id=l.organization_id AND k.status='committed' AND k.result_ref=k.id::text AND k.result_json->>'evidence_kind'='membership_paid_period' AND k.result_json->>'member_id'=l.member_id::text AND k.result_json->>'id'=k.id::text
 JOIN public.oa_invoices i ON i.organization_id=l.organization_id AND i.contact_id=l.contact_id AND i.id::text=k.result_json->>'invoice_id'
 JOIN orange_app.memberships s ON s.member_id=l.member_id AND s.id::text=k.result_json->>'membership_id' AND s.plan_code=k.result_json->>'plan'
 JOIN orange_app.benefit_grants g ON g.member_id=l.member_id AND g.membership_id=s.id AND g.id=k.id AND g.quantity=(k.result_json->>'credit_quantity')::int
 JOIN public.oa_audit_events a ON a.organization_id=k.organization_id AND a.id::text=k.result_json->>'audit_id' AND a.entity_type='invoice' AND a.entity_id=i.id AND a.action='reviewed_membership_period' AND a.actor_id::text=k.result_json->>'actor_id'
 LEFT JOIN oa_private.member_period_cancellations c ON c.organization_id=l.organization_id AND c.member_id=l.member_id AND c.membership_id=s.id
 WHERE l.organization_id=${org} AND k.result_json->>'synthetic'='true'`;
}
export function membershipInvoiceCandidatesSql(organizationId){
 const org=literalOrg(organizationId);
 return `SELECT l.organization_id,l.member_id,i.id AS invoice_id,p.code AS plan,i.total_cents,i.created_at
 FROM oa_private.member_business_links l JOIN public.oa_invoices i ON i.organization_id=l.organization_id AND i.contact_id=l.contact_id
 JOIN public.oa_invoice_lines il ON il.organization_id=i.organization_id AND il.invoice_id=i.id
 JOIN (VALUES ${planValues}) p(code,price,credits) ON il.service_code='membership_'||p.code AND il.quantity=1 AND il.unit_price_cents=p.price AND il.total_cents=p.price AND i.total_cents=p.price
 WHERE l.organization_id=${org} AND l.active AND i.status='paid' AND i.balance_cents=0 AND i.currency='USD'
 AND (SELECT count(*) FROM public.oa_invoice_lines x WHERE x.organization_id=i.organization_id AND x.invoice_id=i.id)=1
 AND NOT EXISTS(SELECT 1 FROM public.oa_idempotency_keys k WHERE k.organization_id=i.organization_id AND k.status='committed' AND k.result_json->>'invoice_id'=i.id::text AND k.result_json->>'evidence_kind' IN ('membership_paid_period','guest_order_evidence','member_order_evidence'))`;
}
export function membershipSourceSql(organizationId){
 const org=literalOrg(organizationId);
 return `SELECT l.organization_id,l.member_id,l.contact_id,l.active,m.status,
 (SELECT count(*)::int FROM orange_app.memberships s WHERE s.member_id=l.member_id) AS membership_count
 FROM oa_private.member_business_links l JOIN orange_app.members m ON m.id=l.member_id WHERE l.organization_id=${org}`;
}
// Only a committed exact evidence identity in the caller's transaction can be applied.
// No runtime role receives raw writes on orange_app.
export function applyMembershipPeriodSql(organizationId,roleName){
 const org=literalOrg(organizationId);
 if(!/^oa_fixture_businesswrite_[a-f0-9]{24}$/.test(roleName))throw TypeError('Dedicated disposable membership writer required');
 return `CREATE FUNCTION oa_private.apply_synthetic_membership_period(p_evidence uuid)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $period$
 DECLARE v jsonb; v_member uuid; v_invoice uuid; v_sub uuid; v_plan text; v_start timestamptz; v_end timestamptz; v_qty int; v_price bigint; prior record; source record; previous_invoice uuid;
 BEGIN
 IF current_database() !~ '^oa_fixture_db_[a-f0-9]{24}$' OR session_user<>'${roleName}' THEN RAISE EXCEPTION 'Disposable membership review required' USING ERRCODE='42501'; END IF;
 SELECT k.result_json INTO v FROM public.oa_idempotency_keys k JOIN public.oa_audit_events a ON a.organization_id=k.organization_id AND a.id::text=k.result_json->>'audit_id' AND a.entity_type='invoice' AND a.action='reviewed_membership_period' AND a.entity_id::text=k.result_json->>'invoice_id' AND a.actor_id::text=k.result_json->>'actor_id'
 JOIN public.oa_team_members t ON t.organization_id=k.organization_id AND t.user_id=a.actor_id AND t.active AND t.role='owner'
 WHERE k.organization_id=${org} AND k.id=p_evidence AND k.status='committed' AND k.result_ref=k.id::text AND k.result_json->>'id'=k.id::text AND k.result_json->>'evidence_kind'='membership_paid_period' AND k.result_json->>'synthetic'='true' AND k.result_json->>'grant_id'=k.id::text AND k.result_json->>'status'='paid_at_review' AND k.result_json->>'currency'='USD' AND k.result_json->>'billing'='disabled' AND k.result_json->>'redemption'='disabled';
 IF NOT FOUND THEN RAISE EXCEPTION 'Exact committed period evidence required' USING ERRCODE='42501'; END IF;
 v_member=(v->>'member_id')::uuid;v_invoice=(v->>'invoice_id')::uuid;v_sub=(v->>'membership_id')::uuid;v_plan=v->>'plan';v_start=(v->>'period_start')::timestamptz;v_end=(v->>'period_end')::timestamptz;
 SELECT p.price,p.credits INTO v_price,v_qty FROM (VALUES ${planValues}) p(code,price,credits) WHERE p.code=v_plan;
 IF NOT FOUND OR v_member IS NULL OR v_invoice IS NULL OR v_sub IS NULL OR v_start IS NULL OR v_end IS NULL OR v_end<>v_start+interval '1 month' OR (v->>'total_cents')::bigint IS DISTINCT FROM v_price OR (v->>'credit_quantity')::int IS DISTINCT FROM v_qty THEN RAISE EXCEPTION 'Invalid period evidence' USING ERRCODE='23514'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-synthetic-membership:'||${org}::text||':'||v_member::text,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('oa-manual-invoice-review:'||${org}::text||':'||v_invoice::text,0));
 SELECT * INTO source FROM oa_private.membership_period_source x WHERE x.organization_id=${org} AND x.member_id=v_member AND x.active AND x.status='active';
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.oa_invoices i JOIN public.oa_invoice_lines il ON il.organization_id=i.organization_id AND il.invoice_id=i.id WHERE i.organization_id=${org} AND i.id=v_invoice AND i.contact_id=source.contact_id AND i.total_cents=v_price AND il.service_code='membership_'||v_plan AND il.quantity=1 AND il.unit_price_cents=v_price AND il.total_cents=v_price AND (SELECT count(*) FROM public.oa_invoice_lines x WHERE x.organization_id=i.organization_id AND x.invoice_id=i.id)=1 AND ${creationProof} AND ${settlementProof}) THEN RAISE EXCEPTION 'Exact membership settlement required' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM public.oa_idempotency_keys k WHERE k.organization_id=${org} AND k.status='committed' AND k.id<>p_evidence AND k.result_json->>'invoice_id'=v_invoice::text AND k.result_json->>'evidence_kind' IN ('membership_paid_period','guest_order_evidence','member_order_evidence')) THEN RAISE EXCEPTION 'Invoice already attributed' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM orange_app.benefit_grants WHERE id=p_evidence) THEN RAISE EXCEPTION 'Period already applied' USING ERRCODE='23514'; END IF;
 FOR previous_invoice IN SELECT x.invoice_id FROM oa_private.membership_paid_periods x WHERE x.organization_id=${org} AND x.member_id=v_member ORDER BY x.invoice_id LOOP
  PERFORM pg_advisory_xact_lock(hashtextextended('oa-manual-invoice-review:'||${org}::text||':'||previous_invoice::text,0));
 END LOOP;
 SELECT * INTO prior FROM oa_private.membership_paid_periods x WHERE x.organization_id=${org} AND x.member_id=v_member ORDER BY x.period_end DESC,x.evidence_id LIMIT 1;
 IF FOUND THEN
 IF source.membership_count<>1 OR prior.membership_id<>v_sub OR prior.plan_code<>v_plan OR prior.period_end>v_start OR EXISTS(SELECT 1 FROM oa_private.member_period_cancellations c WHERE c.organization_id=${org} AND c.membership_id=v_sub) OR EXISTS(SELECT 1 FROM oa_private.membership_paid_periods x WHERE x.organization_id=${org} AND x.member_id=v_member AND NOT x.current_settlement_verified) THEN RAISE EXCEPTION 'Prior period requires review' USING ERRCODE='23514'; END IF;
 UPDATE orange_app.memberships SET period_start=v_start,period_end=v_end WHERE id=v_sub AND member_id=v_member AND status='active' AND plan_code=v_plan AND processor_subscription_id IS NULL AND period_end=prior.period_end;
 IF NOT FOUND THEN RAISE EXCEPTION 'Membership changed' USING ERRCODE='23514'; END IF;
 ELSE
 IF source.membership_count<>0 OR v_sub<>p_evidence THEN RAISE EXCEPTION 'Existing membership requires review' USING ERRCODE='23514'; END IF;
 INSERT INTO orange_app.memberships(id,member_id,plan_code,status,period_start,period_end,created_at) VALUES(v_sub,v_member,v_plan,'active',v_start,v_end,v_start);
 END IF;
 INSERT INTO orange_app.benefit_grants(id,member_id,membership_id,quantity,expires_at,created_at) VALUES(p_evidence,v_member,v_sub,v_qty,v_start+interval '90 days',v_start);
 RETURN true;
 END $period$;`;
}
export function createHostedMembershipPeriods({pool,organizationId:org,now=Date.now}={}){
 if(!uuid.test(org??'')||typeof now!=='function')throw TypeError('Explicit scoped membership review required');
 const run=createPostgresTransactionRunner({pool});
 return async({actor,id,payload,key})=>{
 if(actor?.active!==true||actor.role!=='owner'||actor.organization_id!==org||!uuid.test(actor.user_id??''))fail('FORBIDDEN','Verified owner required');
 if(!uuid.test(id??'')||!payload||Array.isArray(payload)||Object.keys(payload).length!==2||!uuid.test(payload.invoice_id??'')||!isReviewNote(payload.review_note))fail('VALIDATION','Reviewed member and invoice required');
 const invoice=payload.invoice_id;
 return run(async({query:q})=>{
 const owner=(await q('SELECT role,active FROM public.oa_team_members WHERE organization_id=$1 AND user_id=$2',[org,actor.user_id])).rows[0];
 if(owner?.role!=='owner'||owner.active!==true)fail('FORBIDDEN','Owner access changed');
 const claims=createPostgresIdempotencyAdapter({query:q}),claim=await claims.claimIdempotency({organization_id:org,key,operation:'review',kind:'invoice',payload:{action:'membership_paid_period',actor_id:actor.user_id,id,payload}});
 if(claim.replayed)return safe(claim.result);if(!claim.claimed)fail('CONFLICT','Review identity unavailable');
 await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[membershipPeriodLockKey(org,id)]);
 await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[manualInvoiceReviewLockKey(org,invoice)]);
 const source=(await q('SELECT * FROM oa_private.membership_period_source WHERE organization_id=$1 AND member_id=$2',[org,id])).rows[0];
 const inv=(await q('SELECT id,contact_id,status,currency,total_cents,balance_cents FROM public.oa_invoices WHERE organization_id=$1 AND id=$2',[org,invoice])).rows[0];
 if(!source||!inv)fail('NOT_FOUND','Member or invoice unavailable');
 if(!source.active||source.status!=='active'||inv.contact_id!==source.contact_id||inv.status!=='paid'||inv.currency!=='USD'||cents(inv.balance_cents)!==0)fail('CONFLICT','Exact active member settlement required');
 if((await q("SELECT 1 FROM public.oa_idempotency_keys WHERE organization_id=$1 AND status='committed' AND result_json->>'invoice_id'=$2 AND result_json->>'evidence_kind' IN ('membership_paid_period','guest_order_evidence','member_order_evidence') LIMIT 1",[org,invoice])).rows.length)fail('CONFLICT','Invoice already attributed');
 const rows=(await q('SELECT id,service_code,description,quantity,unit_price_cents,total_cents FROM public.oa_invoice_lines WHERE organization_id=$1 AND invoice_id=$2 ORDER BY line_number,id LIMIT 2',[org,invoice])).rows;
 const line=rows[0],plan=plans.get(line?.service_code);
 if(rows.length!==1||!plan||line.quantity!==1||cents(line.unit_price_cents)!==plan.price_cents||cents(line.total_cents)!==plan.price_cents||cents(inv.total_cents)!==plan.price_cents)fail('CONFLICT','Exact membership-only reference line required');
 if((await q('SELECT 1 FROM public.oa_invoices i WHERE i.organization_id=$1 AND i.id=$2 AND '+creationProof,[org,invoice])).rows.length!==1)fail('CONFLICT','Original canonical invoice evidence required');
 const inspection=await inspectHostedManualInvoice({query:q,organization_id:org,invoice_id:invoice});
 if(!inspection.balanced||inspection.refunded_cents!==0||inspection.net_cents!==plan.price_cents)fail('CONFLICT','Complete original settlement required');
 const receipts=(await q("SELECT p.id,p.amount_cents,p.method,p.created_at,"+manualReceiptProofSql()+" AS proven FROM public.oa_payments p WHERE p.organization_id=$1 AND p.invoice_id=$2 ORDER BY p.id LIMIT 101",[org,invoice])).rows;
 if(!receipts.length||receipts.length>100||receipts.some(p=>p.proven!==true)||sum(receipts.map(p=>p.amount_cents))!==plan.price_cents)fail('CONFLICT','Unproved or incomplete receipt evidence');
 const at=now();if(!Number.isSafeInteger(at)||!Number.isFinite(new Date(at).getTime()))fail('INTERNAL','Invalid review clock');
 const previousInvoices=(await q('SELECT invoice_id FROM oa_private.membership_paid_periods WHERE organization_id=$1 AND member_id=$2 ORDER BY invoice_id LIMIT 501',[org,id])).rows;
 if(previousInvoices.length>500)fail('CONFLICT','Complete membership history review required');
 for(const previous of previousInvoices)await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[manualInvoiceReviewLockKey(org,previous.invoice_id)]);
 const periods=(await q('SELECT * FROM oa_private.membership_paid_periods WHERE organization_id=$1 AND member_id=$2 ORDER BY period_end DESC,evidence_id LIMIT 501',[org,id])).rows,prior=periods[0];
 if(periods.length>500||source.membership_count!==(prior?1:0)||prior&&(prior.plan_code!==plan.code||+prior.period_end>at||prior.cancellation_requested_at!==null||periods.some(p=>p.current_settlement_verified!==true)))fail('CONFLICT','Prior membership, refund or cancellation requires review');
 const identity=(await q("SELECT id,clock_timestamp() AS recorded_at FROM public.oa_idempotency_keys WHERE organization_id=$1 AND key=$2 AND status='pending'",[org,key])).rows[0];
 const audit=(await q("INSERT INTO public.oa_audit_events(organization_id,actor_id,entity_type,entity_id,action) VALUES($1,$2,'invoice',$3,'reviewed_membership_period') RETURNING id",[org,actor.user_id,invoice])).rows[0];
 if(!uuid.test(identity?.id??'')||!uuid.test(audit?.id??''))fail('INTERNAL','Membership evidence persistence failed');
 const result={id:identity.id,member_id:id,membership_id:prior?.membership_id??identity.id,grant_id:identity.id,invoice_id:invoice,plan:plan.code,status:'paid_at_review',currency:'USD',total_cents:plan.price_cents,credit_quantity:plan.credits,period_start:new Date(at).toISOString(),period_end:nextMonth(at),line:{id:line.id,sku:line.service_code,description:line.description,quantity:line.quantity,unit_price_cents:plan.price_cents},receipts:receipts.map(p=>({payment_id:p.id,amount_cents:cents(p.amount_cents),method:p.method,recorded_at:new Date(p.created_at).toISOString()})),recorded_at:new Date(identity.recorded_at).toISOString(),synthetic:true,billing:'disabled',redemption:'disabled',clinical_clearance:'not_granted',expirationApproved:false,actor_id:actor.user_id,audit_id:audit.id,evidence_kind:'membership_paid_period',review_note:payload.review_note};
 await claims.finishIdempotency({organization_id:org,key,result});
 if((await q('SELECT oa_private.apply_synthetic_membership_period($1) AS applied',[identity.id])).rows[0]?.applied!==true)fail('INTERNAL','Canonical period not applied');
 return safe(result);
 });
 };
}
