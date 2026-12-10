// Same retained FIFO receipt/return algorithm as local-retail-costs, scoped to canonical
// hosted invoice/item keys. Caller holds the shared clinic stock transaction lock.
import {BusinessError} from './business-api.mjs';
const fail=message=>{throw new BusinessError('CONFLICT',message);};
export async function allocateHostedRetailCost(q,{invoice_id,item_id,organization_id,quantity}){
 const layers=(await q(`SELECT r.request_id,r.unit_cost_cents,
  (r.quantity-COALESCE((SELECT sum(a.quantity) FROM oa_private.retail_cost_allocations a WHERE a.organization_id=r.organization_id AND a.receipt_id=r.request_id),0)
    +COALESCE((SELECT sum(a.quantity) FROM oa_private.retail_return_allocations a JOIN oa_private.retail_cost_allocations c ON c.organization_id=a.organization_id AND c.id=a.allocation_id JOIN oa_private.retail_returns t ON t.organization_id=a.organization_id AND t.request_id=a.request_id WHERE c.organization_id=r.organization_id AND c.receipt_id=r.request_id AND t.disposition='resellable'),0))::int AS remaining
  FROM oa_private.retail_stock_receipts r WHERE r.organization_id=$1 AND r.item_id=$2 ORDER BY r.received_at,r.request_id`,[organization_id,item_id])).rows;
 let left=quantity;
 for(const layer of layers){
  if(layer.remaining<0)fail('Receipt allocation discrepancy requires review');
  const units=Math.min(left,layer.remaining);
  if(units>0)await q('INSERT INTO oa_private.retail_cost_allocations(organization_id,invoice_id,item_id,receipt_id,quantity,unit_cost_cents) VALUES($1,$2,$3,$4,$5,$6)',[organization_id,invoice_id,item_id,layer.request_id,units,layer.unit_cost_cents]);
  left-=units;if(!left)break;
 }
 if(left)await q('INSERT INTO oa_private.retail_cost_allocations(organization_id,invoice_id,item_id,quantity) VALUES($1,$2,$3,$4)',[organization_id,invoice_id,item_id,left]);
}
export async function allocateHostedRetailReturn(q,{organization_id,request_id,invoice_id,item_id,quantity}){
 const rows=(await q(`SELECT a.id,a.quantity-COALESCE((SELECT sum(t.quantity) FROM oa_private.retail_return_allocations t WHERE t.organization_id=a.organization_id AND t.allocation_id=a.id),0)::int AS remaining
 FROM oa_private.retail_cost_allocations a LEFT JOIN oa_private.retail_stock_receipts r ON r.organization_id=a.organization_id AND r.request_id=a.receipt_id
 WHERE a.organization_id=$1 AND a.invoice_id=$2 AND a.item_id=$3 ORDER BY r.received_at NULLS LAST,r.request_id,a.id`,[organization_id,invoice_id,item_id])).rows;
 let left=quantity;
 for(const row of rows){if(row.remaining<0)fail('Return allocation discrepancy');const n=Math.min(left,row.remaining);if(n)await q('INSERT INTO oa_private.retail_return_allocations(organization_id,request_id,allocation_id,invoice_id,item_id,quantity) VALUES($1,$2,$3,$4,$5,$6)',[organization_id,request_id,row.id,invoice_id,item_id,n]);left-=n;if(!left)break;}
 if(left)fail('Return exceeds retained sale allocations');
}
