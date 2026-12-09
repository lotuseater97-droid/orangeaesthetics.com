// Transaction-scoped FIFO cost attribution; null means unresolved, never zero by assumption.
import {BusinessError} from '../lib/business-api.mjs';
const fail=message=>{throw new BusinessError('CONFLICT',message);};
// Caller holds the inventory item's row lock and has verified physical stock.
export async function allocateRetailCost(q,{purchase_id,item_id,organization_id,quantity}){
 const layers=(await q(`SELECT r.request_id,r.unit_cost_cents,
  (r.quantity-COALESCE((SELECT sum(a.quantity) FROM oa_private.fixture_retail_cost_allocations a WHERE a.receipt_id=r.request_id),0)
    +COALESCE((SELECT sum(a.quantity) FROM oa_private.fixture_retail_return_allocations a JOIN oa_private.fixture_retail_cost_allocations c ON c.id=a.allocation_id JOIN oa_private.fixture_retail_returns t ON t.request_id=a.request_id WHERE c.receipt_id=r.request_id AND t.disposition='resellable'),0))::int AS remaining
  FROM oa_private.fixture_retail_receipts r WHERE r.organization_id=$1 AND r.item_id=$2 ORDER BY r.received_at,r.request_id`,[organization_id,item_id])).rows;
 let left=quantity;
 for(const layer of layers){
  if(layer.remaining<0)fail('Receipt allocation discrepancy requires review');
  const units=Math.min(left,layer.remaining);
  if(units>0)await q('INSERT INTO oa_private.fixture_retail_cost_allocations(purchase_id,item_id,receipt_id,quantity,unit_cost_cents) VALUES($1,$2,$3,$4,$5)',[purchase_id,item_id,layer.request_id,units,layer.unit_cost_cents]);
  left-=units;if(!left)break;
 }
 // Existing stock without a receipt cost remains explicitly unresolved.
 if(left)await q('INSERT INTO oa_private.fixture_retail_cost_allocations(purchase_id,item_id,quantity) VALUES($1,$2,$3)',[purchase_id,item_id,left]);
}
export async function allocateRetailReturn(q,{request_id,purchase_id,item_id,quantity}){
 const rows=(await q(`SELECT a.id,a.quantity-COALESCE((SELECT sum(t.quantity) FROM oa_private.fixture_retail_return_allocations t WHERE t.allocation_id=a.id),0)::int AS remaining
 FROM oa_private.fixture_retail_cost_allocations a LEFT JOIN oa_private.fixture_retail_receipts r ON r.request_id=a.receipt_id
 WHERE a.purchase_id=$1 AND a.item_id=$2 ORDER BY r.received_at NULLS LAST,r.request_id,a.id`,[purchase_id,item_id])).rows;
 let left=quantity;
 for(const row of rows){if(row.remaining<0)fail('Return allocation discrepancy');const n=Math.min(left,row.remaining);if(n)await q('INSERT INTO oa_private.fixture_retail_return_allocations(request_id,allocation_id,quantity) VALUES($1,$2,$3)',[request_id,row.id,n]);left-=n;if(!left)break;}
 if(left)fail('Return exceeds retained sale allocations');
}
