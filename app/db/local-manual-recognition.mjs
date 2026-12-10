// Documentary recognition and dated refund evidence over existing non-commerce receipts.
import {BusinessError} from '../lib/business-api.mjs';
import {syntheticIds as ids} from '../lib/synthetic-business-store.mjs';
export async function manualRecognition(query,{start=null,end=null,at}){
 const r=(await query(`WITH boundaries AS (
 SELECT 'opening' AS b,COALESCE($2::date::timestamp AT TIME ZONE 'America/Los_Angeles','-infinity'::timestamptz) AS cutoff
 UNION ALL SELECT 'closing',LEAST(COALESCE(($3::date+1)::timestamp AT TIME ZONE 'America/Los_Angeles','infinity'::timestamptz),$4::timestamptz+interval '1 microsecond')
 ), eligible AS (
 SELECT b.b,p.id,p.amount_cents,t.refunded_cents,
 CASE WHEN a.result IS NOT NULL AND (a.result->>'expected_amount_cents')::bigint=p.amount_cents AND (a.result->>'invoice_id')::uuid=p.invoice_id
 AND COALESCE((a.result->>'refunded_cents')::bigint,0)=t.refunded_cents
 AND EXISTS(SELECT 1 FROM oa_private.fixture_business_record_actions x WHERE x.organization_id=p.organization_id AND x.request_id=p.id AND x.kind='invoice_receipt')
 AND i.status IN ('issued','partially_paid','paid') AND i.total_cents-i.balance_cents=(SELECT COALESCE(sum(z.amount_cents),0) FROM public.oa_payments z WHERE z.organization_id=i.organization_id AND z.invoice_id=i.id AND z.status='succeeded')-COALESCE((SELECT sum(x.refunded_cents) FROM oa_private.fixture_manual_refund_totals x WHERE x.organization_id=i.organization_id AND x.invoice_id=i.id),0)
 AND NOT EXISTS(SELECT 1 FROM public.oa_payments z WHERE z.organization_id=i.organization_id AND z.invoice_id=i.id AND z.status='refunded')
 THEN (a.result->>'earned_cents')::bigint ELSE NULL END AS earned
 FROM boundaries b JOIN public.oa_payments p ON p.organization_id=$1 AND p.status='succeeded' AND p.created_at<b.cutoff
 JOIN public.oa_invoices i ON i.organization_id=p.organization_id AND i.id=p.invoice_id
 CROSS JOIN LATERAL (SELECT COALESCE(sum((x.result->>'refund_amount_cents')::bigint),0) AS refunded_cents FROM oa_private.fixture_business_record_actions x WHERE x.organization_id=p.organization_id AND x.kind='manual_receipt_refund' AND x.result->>'id'=p.id::text AND x.result->>'invoice_id'=p.invoice_id::text AND x.recorded_at<b.cutoff) t
 LEFT JOIN LATERAL (SELECT x.result FROM oa_private.fixture_business_record_actions x WHERE x.organization_id=p.organization_id AND x.kind IN ('manual_receipt_review','manual_receipt_refund') AND x.result->>'id'=p.id::text AND x.recorded_at<b.cutoff ORDER BY (x.result->>'revision')::int DESC LIMIT 1) a ON true
 WHERE NOT EXISTS(SELECT 1 FROM oa_private.fixture_commerce_invoice_links l WHERE l.organization_id=p.organization_id AND l.payment_id=p.id)
 ), totals AS (
 SELECT b.b,COALESCE(sum(e.amount_cents),0) AS collected_cents,COALESCE(sum(e.refunded_cents),0) AS refunded_cents,COALESCE(sum(e.earned),0) AS earned_cents,
 COALESCE(sum(e.amount_cents-e.refunded_cents-e.earned),0) AS reviewed_deferred_cents,COALESCE(sum(e.amount_cents-e.refunded_cents) FILTER(WHERE e.earned IS NULL),0) AS unreviewed_cents
 FROM boundaries b LEFT JOIN eligible e ON e.b=b.b GROUP BY b.b
 ) SELECT jsonb_object_agg(b,to_jsonb(t)-'b') AS balances FROM totals t`,[ids.org,start,end,at])).rows[0].balances;
 for(const x of Object.values(r)){if(Object.values(x).some(n=>!Number.isSafeInteger(n)||n<0)||x.collected_cents-x.refunded_cents!==x.earned_cents+x.reviewed_deferred_cents+x.unreviewed_cents)throw new BusinessError('INTERNAL','Invalid manual recognition balances');}
 return {...r,movement:Object.fromEntries(Object.keys(r.opening).map(k=>[k,r.closing[k]-r.opening[k]])),basis:'Separate non-commerce receipt recognition and reviewed refund outflows by recorded evidence cutoff, using current valid invoice evidence. Original cash receipts remain gross. No actual accounting policy approval.'};
}
