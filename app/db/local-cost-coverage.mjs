// Current documentary cost coverage only; the existing IV direct-cost and expense ledgers still determine profit.
import {syntheticIds as ids} from '../lib/synthetic-business-store.mjs';
import {BusinessError} from '../lib/business-api.mjs';
export const costTargetsSql=`
 SELECT v.id AS target_id,f.purchase_id AS source_id,'iv_inventory'::text AS category,v.cost_cents::bigint AS amount_cents,f.completed_at AS occurred_at
 FROM oa_private.fixture_paid_iv_fulfillment f JOIN oa_private.fixture_iv_cost_reviews v ON v.purchase_id=f.purchase_id
 WHERE f.organization_id=$1 AND f.completed_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM oa_private.fixture_iv_cost_reviews n WHERE n.purchase_id=v.purchase_id AND n.revision>v.revision)
 UNION ALL
 SELECT p.id,l.invoice_id,'processing_fee'::text,p.amount_cents,p.created_at FROM oa_private.fixture_commerce_invoice_links l
 JOIN public.oa_payments p ON p.organization_id=l.organization_id AND p.id=l.payment_id AND p.invoice_id=l.invoice_id
 WHERE l.organization_id=$1 AND p.status IN ('succeeded','refunded')`;
export const currentCostReviewsSql=`
 SELECT DISTINCT ON (expense_id) action_id,expense_id,revision FROM oa_private.fixture_cost_expense_reviews WHERE organization_id=$1 ORDER BY expense_id,revision DESC`;
export const currentCostLinesSql=`
 SELECT r.action_id,r.expense_id,e.category,l.target_id,l.amount_cents FROM (${currentCostReviewsSql}) r
 JOIN public.oa_expenses e ON e.id=r.expense_id AND e.organization_id=$1 AND e.status IN ('approved','paid') AND e.category IN ('iv_inventory','processing_fee')
 JOIN oa_private.fixture_cost_expense_lines l ON l.review_id=r.action_id`;
export async function localCostCoverage(query){
 const result=(await query(`WITH targets AS (${costTargetsSql}), allocations AS (${currentCostLinesSql}), valid AS (
 SELECT a.* FROM allocations a JOIN targets t ON t.target_id=a.target_id AND t.category=a.category
 ), expenses AS (
 SELECT category,COALESCE(sum(amount_cents),0) AS amount FROM public.oa_expenses WHERE organization_id=$1 AND status IN ('approved','paid') AND category IN ('iv_inventory','processing_fee') GROUP BY category
 ) SELECT jsonb_build_object(
 'iv_inventory_expense_cents',COALESCE((SELECT amount FROM expenses WHERE category='iv_inventory'),0),
 'iv_matched_cents',COALESCE((SELECT sum(amount_cents) FROM valid WHERE category='iv_inventory'),0),
 'iv_reviewed_cost_cents',COALESCE((SELECT sum(amount_cents) FROM targets WHERE category='iv_inventory'),0),
 'fee_expense_cents',COALESCE((SELECT amount FROM expenses WHERE category='processing_fee'),0),
 'fee_matched_cents',COALESCE((SELECT sum(amount_cents) FROM valid WHERE category='processing_fee'),0),
 'stale_allocation_count',(SELECT count(*) FROM allocations a WHERE NOT EXISTS(SELECT 1 FROM targets t WHERE t.target_id=a.target_id AND t.category=a.category)),
 'unreviewed_completed_iv_count',(SELECT count(*) FROM oa_private.fixture_paid_iv_fulfillment f WHERE f.organization_id=$1 AND f.completed_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM targets t WHERE t.source_id=f.purchase_id AND t.category='iv_inventory'))
 ) AS coverage`,[ids.org])).rows[0].coverage;
 if(Object.values(result).some(n=>!Number.isSafeInteger(n)||n<0)||result.iv_matched_cents>result.iv_inventory_expense_cents||result.iv_matched_cents>result.iv_reviewed_cost_cents||result.fee_matched_cents>result.fee_expense_cents)throw new BusinessError('INTERNAL','Invalid current cost evidence totals');
 return {...result,iv_unallocated_inventory_cents:result.iv_inventory_expense_cents-result.iv_matched_cents,iv_unlinked_cost_cents:result.iv_reviewed_cost_cents-result.iv_matched_cents,fee_unallocated_cents:result.fee_expense_cents-result.fee_matched_cents,basis:'Current synthetic evidence allocation only. Inventory may remain unused. Fee allocation links recorded expenses to verified simulated settlements, not provider fee verification. No allocation adds a second expense or changes recognized cost.'};
}
