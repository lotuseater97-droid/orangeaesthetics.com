// Read-only current inventory purchase reconciliation. No second cost deduction.
import {BusinessError} from '../lib/business-api.mjs';
import {syntheticIds as ids} from '../lib/synthetic-business-store.mjs';
export async function localSupplierCoverage(query){
 const r=(await query(`SELECT jsonb_build_object(
  'matched_receipt_cents',COALESCE((SELECT sum(r.quantity*r.unit_cost_cents::bigint) FROM oa_private.fixture_retail_receipts r JOIN oa_private.fixture_supplier_receipt_matches m ON m.receipt_id=r.request_id AND m.organization_id=r.organization_id WHERE r.organization_id=$1),0),
  'unmatched_known_receipt_cents',COALESCE((SELECT sum(r.quantity*r.unit_cost_cents::bigint) FROM oa_private.fixture_retail_receipts r WHERE r.organization_id=$1 AND r.unit_cost_cents IS NOT NULL AND NOT EXISTS(SELECT 1 FROM oa_private.fixture_supplier_receipt_matches m WHERE m.receipt_id=r.request_id)),0),
  'unknown_receipt_units',COALESCE((SELECT sum(r.quantity) FROM oa_private.fixture_retail_receipts r WHERE r.organization_id=$1 AND r.unit_cost_cents IS NULL),0),
  'unmatched_inventory_expense_cents',COALESCE((SELECT sum(e.amount_cents) FROM public.oa_expenses e WHERE e.organization_id=$1 AND e.category='skincare_inventory' AND e.status IN ('approved','paid') AND NOT EXISTS(SELECT 1 FROM oa_private.fixture_supplier_receipt_matches m WHERE m.expense_id=e.id AND m.organization_id=e.organization_id)),0),
  'matched_supplier_expense_cents',COALESCE((SELECT sum(e.amount_cents) FROM public.oa_expenses e WHERE e.organization_id=$1 AND e.category='skincare_inventory' AND e.status IN ('approved','paid') AND EXISTS(SELECT 1 FROM oa_private.fixture_supplier_receipt_matches m WHERE m.expense_id=e.id AND m.organization_id=e.organization_id)),0)
 ) AS coverage`,[ids.org])).rows[0].coverage;
 for(const n of Object.values(r))if(!Number.isSafeInteger(n)||n<0)throw new BusinessError('INTERNAL','Invalid inventory purchase reconciliation totals');
 return {...r,balanced:r.matched_receipt_cents===r.matched_supplier_expense_cents,complete:r.matched_receipt_cents===r.matched_supplier_expense_cents&&r.unmatched_known_receipt_cents===0&&r.unknown_receipt_units===0&&r.unmatched_inventory_expense_cents===0,basis:'Current supplier evidence coverage, not historical expense or inventory valuation. Matched receipts are already represented in FIFO cost when delivered.'};
}
