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

// Read existing canonical allocation and physical return evidence without modifying stock.
export async function hostedRetailPeriodCosts(q,{organization_id,start,end,as_of}){
 const {rows}=await q(`WITH handoffs AS (
 SELECT h.invoice_id,z.item_id,z.quantity,h.fulfilled_at,
 COALESCE(sum(a.quantity),0) AS allocated,
 COALESCE(sum(a.quantity) FILTER(WHERE a.unit_cost_cents IS NOT NULL),0) AS known_units,
 COALESCE(sum(a.quantity::bigint*a.unit_cost_cents),0) AS known_cents
 FROM oa_private.retail_handoffs h JOIN oa_private.retail_reserved_items z ON z.organization_id=h.organization_id AND z.invoice_id=h.invoice_id
 LEFT JOIN oa_private.retail_cost_allocations a ON a.organization_id=z.organization_id AND a.invoice_id=z.invoice_id AND a.item_id=z.item_id
 WHERE h.organization_id=$1 AND h.fulfilled_at<=$4::timestamptz GROUP BY h.invoice_id,z.item_id,z.quantity,h.fulfilled_at
 ), returns AS (
 SELECT t.request_id,t.quantity,t.recorded_at,t.disposition,COALESCE(sum(z.quantity),0) AS allocated,
 COALESCE(sum(z.quantity) FILTER(WHERE a.unit_cost_cents IS NOT NULL),0) AS known_units,
 COALESCE(sum(z.quantity::bigint*a.unit_cost_cents),0) AS known_cents
 FROM oa_private.retail_returns t LEFT JOIN oa_private.retail_return_allocations z ON z.organization_id=t.organization_id AND z.request_id=t.request_id
 LEFT JOIN oa_private.retail_cost_allocations a ON a.organization_id=z.organization_id AND a.id=z.allocation_id
 WHERE t.organization_id=$1 AND t.recorded_at<=$4::timestamptz GROUP BY t.request_id,t.quantity,t.recorded_at,t.disposition
 ), hp AS (SELECT * FROM handoffs WHERE (fulfilled_at AT TIME ZONE 'America/Los_Angeles')::date BETWEEN $2::date AND $3::date),
 rp AS (SELECT * FROM returns WHERE (recorded_at AT TIME ZONE 'America/Los_Angeles')::date BETWEEN $2::date AND $3::date)
 SELECT
 (SELECT COALESCE(sum(known_cents),0) FROM hp) AS known_fulfilled_cents,
 (SELECT COALESCE(sum(known_cents),0) FROM rp WHERE disposition='resellable') AS known_resellable_return_cents,
 (SELECT COALESCE(sum(quantity-known_units),0) FROM hp) AS unknown_fulfilled_units,
 (SELECT COALESCE(sum(quantity-known_units),0) FROM rp WHERE disposition='resellable') AS unknown_resellable_return_units,
 (SELECT COALESCE(sum(quantity),0) FROM rp WHERE disposition='not_resellable') AS not_resellable_return_units,
 (SELECT count(*) FROM hp WHERE allocated<>quantity)+(SELECT count(*) FROM rp WHERE allocated<>quantity) AS incomplete_allocation_count,
 (SELECT count(*) FROM handoffs WHERE allocated>quantity)+(SELECT count(*) FROM returns WHERE allocated>quantity) AS overallocated_count,
 (SELECT COALESCE(sum(r.quantity::bigint*r.unit_cost_cents),0) FROM oa_private.retail_stock_receipts r WHERE r.organization_id=$1 AND r.received_at<=$4::timestamptz) AS current_known_receipt_cents,
 (SELECT COALESCE(sum(r.quantity),0) FROM oa_private.retail_stock_receipts r WHERE r.organization_id=$1 AND r.received_at<=$4::timestamptz AND r.unit_cost_cents IS NULL) AS current_unknown_receipt_units,
 (SELECT COALESCE(sum(r.quantity::bigint*r.unit_cost_cents),0) FROM oa_private.retail_stock_receipts r WHERE r.organization_id=$1 AND r.received_at<=$4::timestamptz AND (r.received_at AT TIME ZONE 'America/Los_Angeles')::date BETWEEN $2::date AND $3::date) AS period_known_receipt_cents
 `,[organization_id,start,end,as_of]);
 const result=Object.fromEntries(Object.entries(rows[0]??{}).map(([k,v])=>[k,Number(v)]));
 if(Object.keys(result).length!==10||Object.values(result).some(n=>!Number.isSafeInteger(n)||n<0)||result.overallocated_count!==0)fail('Invalid retained retail cost evidence');
 const known_net_cost_cents=result.known_fulfilled_cents-result.known_resellable_return_cents;
 if(!Number.isSafeInteger(known_net_cost_cents))fail('Invalid retained retail cost movement');
 return {...result,known_net_cost_cents,period_cost_complete:result.unknown_fulfilled_units===0&&result.unknown_resellable_return_units===0&&result.incomplete_allocation_count===0,basis:'Retained FIFO handoffs by fulfillment date less only resellable return allocations by recorded date. Damaged/nonresellable returns do not reverse cost; unknown costs are not zero. Purchase receipts are separate evidence, not another cost deduction.'};
}
