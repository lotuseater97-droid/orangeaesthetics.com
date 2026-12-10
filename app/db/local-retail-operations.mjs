// Local-only skincare stock and handoff. Never authorizes IV treatment, shipping or actual fulfillment.
import {isDisposablePostgres} from './local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from '../lib/postgres-transaction-runner.mjs';
import {referenceCartCatalog} from '../lib/reference-member-cart-catalog.mjs';
import {BusinessError} from '../lib/business-api.mjs';
import {syntheticIds} from '../lib/synthetic-business-store.mjs';
import {allocateRetailCost,allocateRetailReturn} from './local-retail-costs.mjs';
const fail=(code,message)=>{throw new BusinessError(code,message);};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const org=syntheticIds.org,retail=new Map(referenceCartCatalog.filter(x=>x.kind==='retail').map(x=>[x.sku,x]));
const worker=(actor,roles)=>{if(actor?.organization_id!==org||actor.active!==true||actor.mfaVerified!==true||!roles.includes(actor.role)||actor.user_id!==syntheticIds[actor.role])fail('FORBIDDEN','Verified fixture workforce required');};
const balanceSql=`SELECT COALESCE((SELECT sum(m.quantity_delta) FROM public.oa_inventory_movements m WHERE m.organization_id=$1 AND m.item_id=$2),0)::text AS on_hand,
 COALESCE((SELECT sum(r.quantity) FROM oa_private.fixture_retail_reservations r JOIN oa_private.fixture_member_test_purchases p ON p.id=r.purchase_id WHERE r.organization_id=$1 AND r.item_id=$2 AND r.movement_id IS NULL AND (p.state='paid' OR (p.state='pending' AND p.expires_at>$3))),0)::text AS reserved`;
const counts=r=>{const on_hand=Number(r.on_hand),reserved=Number(r.reserved);if(!Number.isSafeInteger(on_hand)||!Number.isSafeInteger(reserved)||on_hand<0||reserved<0||reserved>on_hand)fail('CONFLICT','Inventory discrepancy requires review');return {on_hand,reserved,available:on_hand-reserved};};
export function createLocalRetailOperations({db,now=()=>Date.now()}={}){
 if(!isDisposablePostgres(db)||typeof now!=='function')throw TypeError('Explicit disposable stock operations required');
 const tx=createPostgresTransactionRunner({pool:db.pool});
 const at=()=>new Date(now()).toISOString();
 async function stock(q,item,when){return counts((await q(balanceSql,[org,item,when])).rows[0]);}
 async function list(){
  const when=at();
  // One statement snapshot: quantities must not combine different movement/reservation versions.
  const rows=(await db.query(`SELECT i.sku,i.reorder_threshold,
   COALESCE((SELECT sum(m.quantity_delta) FROM public.oa_inventory_movements m WHERE m.organization_id=i.organization_id AND m.item_id=i.id),0)::text AS on_hand,
   COALESCE((SELECT sum(r.quantity) FROM oa_private.fixture_retail_reservations r JOIN oa_private.fixture_member_test_purchases p ON p.id=r.purchase_id WHERE r.organization_id=i.organization_id AND r.item_id=i.id AND r.movement_id IS NULL AND (p.state='paid' OR (p.state='pending' AND p.expires_at>$3))),0)::text AS reserved
   FROM public.oa_inventory_items i WHERE i.organization_id=$1 AND i.sku=ANY($2::text[]) ORDER BY i.sku`,[org,[...retail.keys()],when])).rows;
  const map=new Map(rows.map(r=>[r.sku,r]));
  return [...retail.values()].map(i=>{
   const stored=map.get(i.sku),b=stored?counts(stored):{on_hand:0,reserved:0,available:0};
   return {sku:i.sku,name:i.name+' '+i.size,...b,reorder_threshold:stored?.reorder_threshold??0,configured:!!stored,low_stock:!!stored&&b.available<=stored.reorder_threshold};
  });
 }
 async function availability(actor){
  if(actor?.localMember!==true||actor.organization_id!==org||!uuid.test(actor.user_id??''))fail('FORBIDDEN','Registered demo member required');
  return {records:(await list()).map(r=>({sku:r.sku,available:r.available})),mode:'synthetic_test'};
 }
 async function owner(actor){worker(actor,['owner']);return {records:await list(),mode:'synthetic_test'};}
 async function purchasingStock(actor){worker(actor,['owner','manager']);return list();}
 // Dedicated staff worklist: no amounts, emails, clinical selections, recovery secrets or marketing data.
 async function pickupQueue(actor,{order_id=null,offset=0}={}){
  worker(actor,['owner','manager']);
  if(order_id!==null&&!uuid.test(order_id)||!Number.isSafeInteger(offset)||offset<0||offset>100000||order_id!==null&&offset!==0)fail('VALIDATION','Invalid skincare pickup lookup');
  const rows=(await db.query(`SELECT p.id,p.state,p.paid_at,
    CASE WHEN p.member_id IS NULL THEN 'guest' ELSE 'registered' END AS source,
    COALESCE(a.username,d.first_name||' '||d.last_name,'Unavailable') AS customer_label,
    EXISTS(SELECT 1 FROM oa_private.fixture_test_purchase_refunds x WHERE x.purchase_id=p.id) AS refund_review,
    EXISTS(SELECT 1 FROM oa_private.fixture_commerce_invoice_links l JOIN public.oa_payments y ON y.organization_id=l.organization_id AND y.id=l.payment_id AND y.invoice_id=l.invoice_id JOIN public.oa_invoices i ON i.organization_id=l.organization_id AND i.id=l.invoice_id WHERE l.organization_id=$1 AND l.purchase_id=p.id AND l.member_id IS NOT DISTINCT FROM p.member_id AND l.guest_draft_id IS NOT DISTINCT FROM p.guest_draft_id AND y.amount_cents=p.amount_cents AND y.status='succeeded' AND i.total_cents=p.amount_cents AND i.balance_cents=0 AND i.status='paid') AS settlement_verified,
    (SELECT count(*)::int FROM oa_private.fixture_retail_reservations r WHERE r.organization_id=$1 AND r.purchase_id=p.id) AS reserved_rows,
    (SELECT count(*)::int FROM oa_private.fixture_retail_reservations r WHERE r.organization_id=$1 AND r.purchase_id=p.id AND r.movement_id IS NOT NULL) AS fulfilled_rows,
    (SELECT max(r.fulfilled_at) FROM oa_private.fixture_retail_reservations r WHERE r.organization_id=$1 AND r.purchase_id=p.id) AS fulfilled_at,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('sku',x->>'sku','quantity',(x->>'quantity')::int) ORDER BY x->>'sku') FROM jsonb_array_elements(p.lines) x WHERE x->>'kind'='retail'),'[]'::jsonb) AS items,
    (SELECT count(*)::int FROM oa_private.fixture_retail_reservations r JOIN public.oa_inventory_items i ON i.organization_id=r.organization_id AND i.id=r.item_id WHERE r.organization_id=$1 AND r.purchase_id=p.id AND EXISTS(SELECT 1 FROM jsonb_array_elements(p.lines) x WHERE x->>'kind'='retail' AND x->>'sku'=i.sku AND (x->>'quantity')::int=r.quantity)) AS matching_rows
    FROM oa_private.fixture_member_test_purchases p
    LEFT JOIN oa_private.fixture_member_accounts a ON a.id=p.member_id
    LEFT JOIN oa_private.fixture_guest_retail_drafts d ON d.id=p.guest_draft_id AND d.organization_id=$1
    WHERE p.stock_managed AND (p.member_id IS NOT NULL OR d.id IS NOT NULL)
     AND EXISTS(SELECT 1 FROM jsonb_array_elements(p.lines) x WHERE x->>'kind'='retail')
     AND (($2::uuid IS NOT NULL AND p.id=$2 AND p.state IN ('paid','refunded')) OR ($2::uuid IS NULL AND p.state='paid' AND (NOT EXISTS(SELECT 1 FROM oa_private.fixture_retail_reservations r WHERE r.organization_id=$1 AND r.purchase_id=p.id) OR EXISTS(SELECT 1 FROM oa_private.fixture_retail_reservations r WHERE r.organization_id=$1 AND r.purchase_id=p.id AND r.movement_id IS NULL))))
    ORDER BY p.paid_at,p.id LIMIT 51 OFFSET $3`,[org,order_id,offset])).rows;
  const records=rows.slice(0,50).map(r=>{
   const consistent=r.items.length===r.reserved_rows&&r.reserved_rows===r.matching_rows;
   const status=!consistent?'inventory_review':r.fulfilled_rows===r.reserved_rows?'fulfilled':r.state==='refunded'?'released':r.refund_review?'refund_review':!r.settlement_verified?'settlement_review':r.fulfilled_rows?'inventory_review':'ready';
   return {id:r.id,source:r.source,customer_label:r.customer_label,paid_at:r.paid_at,fulfilled_at:r.fulfilled_at,status,items:r.items.map(x=>({...x,name:retail.has(x.sku)?retail.get(x.sku).name+' '+retail.get(x.sku).size:x.sku})),can_handoff:status==='ready'};
  });
  return {records,offset,next_offset:rows.length>50?offset+50:null,order_id,mode:'synthetic_test'};
 }
 // Called INSIDE purchase reservation transaction, after member/cart lock. SKU locks are always ordered.
 async function reserve(query,order,lines){
  const items=lines.filter(x=>x.kind==='retail').sort((a,b)=>a.sku.localeCompare(b.sku));
  for(const line of items){
   if(!retail.has(line.sku)||!Number.isSafeInteger(line.quantity)||line.quantity<1||line.quantity>10)fail('VALIDATION','Invalid skincare reservation');
   const item=(await query('SELECT id FROM public.oa_inventory_items WHERE organization_id=$1 AND sku=$2 FOR UPDATE',[org,line.sku])).rows[0];
   if(!item||(await stock(query,item.id,at())).available<line.quantity)fail('CONFLICT','Requested skincare stock unavailable');
   await query('INSERT INTO oa_private.fixture_retail_reservations(purchase_id,organization_id,item_id,quantity) VALUES($1,$2,$3,$4)',[order,org,item.id,line.quantity]);
  }
 }
 async function verifyPayment(query,order){
  const requested=order.lines.filter(l=>l.kind==='retail');
  const rows=(await query('SELECT r.item_id,r.quantity,r.movement_id,i.sku FROM oa_private.fixture_retail_reservations r JOIN public.oa_inventory_items i ON i.organization_id=r.organization_id AND i.id=r.item_id WHERE r.purchase_id=$1 AND r.organization_id=$2 ORDER BY i.sku',[order.id,org])).rows;
  if(rows.length!==requested.length||rows.some(r=>r.movement_id||!requested.some(l=>l.sku===r.sku&&l.quantity===r.quantity)))fail('CONFLICT','Test stock reservation mismatch');
  // Lock the same SKUs as reserve before checking expiry; a paid order cannot resurrect an expired hold.
  for(const row of rows)await query('SELECT id FROM public.oa_inventory_items WHERE organization_id=$1 AND id=$2 FOR UPDATE',[org,row.item_id]);
  const when=at();if(+order.expires_at<=Date.parse(when))fail('CONFLICT','Test stock reservation expired');
  for(const row of rows){const b=await stock(query,row.item_id,when);if(b.reserved<row.quantity||b.on_hand<row.quantity)fail('CONFLICT','Test stock reservation unavailable');}
  return when;
 }
 async function receiveInTransaction(q,actor,{sku,quantity,request_id,unit_cost_cents=null}={},allowReplay=true){
  worker(actor,['owner']);
  if(!retail.has(sku)||!Number.isSafeInteger(quantity)||quantity<1||quantity>10000||!uuid.test(request_id??'')||unit_cost_cents!==null&&(!Number.isSafeInteger(unit_cost_cents)||unit_cost_cents<0||unit_cost_cents>99999999))fail('VALIDATION','Invalid test stock receipt');
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['oa-stock-receipt:'+request_id]);
   const existing=(await q('SELECT r.quantity,r.movement_id,r.unit_cost_cents,i.sku FROM oa_private.fixture_retail_receipts r JOIN public.oa_inventory_items i ON i.id=r.item_id AND i.organization_id=r.organization_id WHERE r.request_id=$1',[request_id])).rows[0];
   if(existing){if(!allowReplay||(await q('SELECT 1 FROM oa_private.fixture_supplier_purchase_receipts WHERE receipt_id=$1',[request_id])).rows.length||existing.sku!==sku||existing.quantity!==quantity||existing.unit_cost_cents!==unit_cost_cents)fail('CONFLICT','Stock receipt identity mismatch');return {...existing,mode:'synthetic_test'};}
   await q("INSERT INTO public.oa_organizations(id,name) VALUES($1,'Member demo organization') ON CONFLICT(id) DO NOTHING",[org]);
   const item=retail.get(sku);
   await q('INSERT INTO public.oa_inventory_items(organization_id,sku,description,reorder_threshold) VALUES($1,$2,$3,0) ON CONFLICT(organization_id,sku) DO NOTHING',[org,sku,item.name+' '+item.size]);
   const id=(await q('SELECT id FROM public.oa_inventory_items WHERE organization_id=$1 AND sku=$2 FOR UPDATE',[org,sku])).rows[0].id;
   const when=at(),b=await stock(q,id,when);if(b.on_hand+quantity>1000000)fail('CONFLICT','Test stock exceeds fixture limit');
   const movement=(await q("INSERT INTO public.oa_inventory_movements(organization_id,item_id,quantity_delta,reason,created_at) VALUES($1,$2,$3,'fixture_retail_receipt',$4) RETURNING id",[org,id,quantity,when])).rows[0].id;
   await q('INSERT INTO oa_private.fixture_retail_receipts(request_id,organization_id,item_id,movement_id,quantity,actor_id,received_at,unit_cost_cents) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[request_id,org,id,movement,quantity,actor.user_id,when,unit_cost_cents]);
   return {sku,quantity,unit_cost_cents,movement_id:movement,mode:'synthetic_test'};
 }
 async function receive(actor,payload){return tx(({query:q})=>receiveInTransaction(q,actor,payload));}
 async function fulfill(actor,{order_id}={}){
  worker(actor,['owner','manager']);
  if(!uuid.test(order_id??''))fail('VALIDATION','Invalid test purchase');
  return tx(async({query:q})=>{
   const initial=(await q('SELECT member_id FROM oa_private.fixture_member_test_purchases WHERE id=$1',[order_id])).rows[0];
   if(!initial)fail('NOT_FOUND','Test purchase unavailable');
   await q('SELECT id FROM oa_private.fixture_member_accounts WHERE id=$1 FOR UPDATE',[initial.member_id]);
   const order=(await q('SELECT * FROM oa_private.fixture_member_test_purchases WHERE id=$1 FOR UPDATE',[order_id])).rows[0];
   if(!order?.stock_managed)fail('CONFLICT','Stock-managed test purchase required');
   const requested=order.lines.filter(x=>x.kind==='retail');
   if(!requested.length)fail('CONFLICT','No skincare to fulfill');
   const rows=(await q('SELECT r.*,i.sku FROM oa_private.fixture_retail_reservations r JOIN public.oa_inventory_items i ON i.organization_id=r.organization_id AND i.id=r.item_id WHERE r.purchase_id=$1 AND r.organization_id=$2 ORDER BY i.sku',[order_id,org])).rows;
   if(rows.length!==requested.length||rows.some(r=>!requested.some(l=>l.sku===r.sku&&l.quantity===r.quantity)))fail('CONFLICT','Inventory reservation mismatch');
   if(rows.every(r=>r.movement_id))return {order_id,retail_status:'fulfilled',iv_pending:order.lines.some(l=>l.kind==='iv'),mode:'synthetic_test'};
   if(rows.some(r=>r.movement_id)||order.state!=='paid'||(await q('SELECT 1 FROM oa_private.fixture_test_purchase_refunds WHERE purchase_id=$1',[order_id])).rows.length)fail('CONFLICT','Refunded, unpaid or inconsistent order requires review');
   // Verify the already-posted settlement inside the existing fulfillment transaction before moving stock.
   const posted=(await q("SELECT 1 FROM oa_private.fixture_commerce_invoice_links l JOIN public.oa_payments y ON y.organization_id=l.organization_id AND y.id=l.payment_id AND y.invoice_id=l.invoice_id JOIN public.oa_invoices i ON i.organization_id=l.organization_id AND i.id=l.invoice_id WHERE l.organization_id=$1 AND l.purchase_id=$2 AND l.member_id IS NOT DISTINCT FROM $3::uuid AND l.guest_draft_id IS NOT DISTINCT FROM $4::uuid AND y.amount_cents=$5 AND y.status='succeeded' AND i.total_cents=$5 AND i.balance_cents=0 AND i.status='paid'",[org,order_id,order.member_id,order.guest_draft_id??null,order.amount_cents])).rows[0];
   if(!posted)fail('CONFLICT','Verified posted skincare settlement required');
   const when=at();
   for(const row of rows){
    await q('SELECT id FROM public.oa_inventory_items WHERE organization_id=$1 AND id=$2 FOR UPDATE',[org,row.item_id]);
    const b=await stock(q,row.item_id,when);if(b.on_hand<row.quantity||b.reserved<row.quantity)fail('CONFLICT','Reserved skincare stock unavailable');
    const movement=(await q("INSERT INTO public.oa_inventory_movements(organization_id,item_id,quantity_delta,reason,created_at) VALUES($1,$2,$3,'fixture_retail_fulfillment',$4) RETURNING id",[org,row.item_id,-row.quantity,when])).rows[0].id;
    await allocateRetailCost(q,{purchase_id:order_id,item_id:row.item_id,organization_id:org,quantity:row.quantity});
    await q('UPDATE oa_private.fixture_retail_reservations SET movement_id=$3,fulfilled_at=$4,fulfilled_by=$5 WHERE purchase_id=$1 AND item_id=$2 AND movement_id IS NULL',[order_id,row.item_id,movement,when,actor.user_id]);
   }
   return {order_id,retail_status:'fulfilled',iv_pending:order.lines.some(l=>l.kind==='iv'),mode:'synthetic_test'};
  });
 }
 // A physical return is not a refund; damaged/opened stock never re-enters sellable inventory.
 async function recordReturn(actor,{order_id,sku,quantity,disposition,reason,request_id,reviewed}={}){
  worker(actor,['owner']);
  if(!uuid.test(order_id??'')||!uuid.test(request_id??'')||!retail.has(sku)||!Number.isSafeInteger(quantity)||quantity<1||quantity>10||!['resellable','not_resellable'].includes(disposition)||!['customer_return','wrong_item','damaged','test_correction'].includes(reason)||reviewed!==true||reason==='damaged'&&disposition==='resellable')fail('VALIDATION','Reviewed synthetic return required');
  return tx(async({query:q})=>{
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['oa-retail-return:'+request_id]);
   const initial=(await q('SELECT member_id FROM oa_private.fixture_member_test_purchases WHERE id=$1',[order_id])).rows[0];if(!initial)fail('NOT_FOUND','Test purchase unavailable');
   await q('SELECT id FROM oa_private.fixture_member_accounts WHERE id=$1 FOR UPDATE',[initial.member_id]);
   const order=(await q('SELECT * FROM oa_private.fixture_member_test_purchases WHERE id=$1 FOR UPDATE',[order_id])).rows[0];
   const row=(await q('SELECT r.* FROM oa_private.fixture_retail_reservations r JOIN public.oa_inventory_items i ON i.id=r.item_id AND i.organization_id=r.organization_id WHERE r.purchase_id=$1 AND r.organization_id=$2 AND i.sku=$3',[order_id,org,sku])).rows[0];
   if(!order?.stock_managed||!['paid','refunded'].includes(order.state)||!row?.movement_id)fail('CONFLICT','Previously fulfilled test skincare required');
   await q('SELECT id FROM public.oa_inventory_items WHERE organization_id=$1 AND id=$2 FOR UPDATE',[org,row.item_id]);
   const prior=(await q('SELECT * FROM oa_private.fixture_retail_returns WHERE request_id=$1',[request_id])).rows[0];
   if(prior){if(prior.purchase_id!==order_id||prior.item_id!==row.item_id||prior.quantity!==quantity||prior.disposition!==disposition||prior.reason!==reason)fail('CONFLICT','Return request identity mismatch');return {request_id,order_id,sku,quantity,disposition,movement_id:prior.movement_id,mode:'synthetic_test'};}
   const used=(await q('SELECT COALESCE(sum(quantity),0)::int AS n FROM oa_private.fixture_retail_returns WHERE purchase_id=$1 AND item_id=$2',[order_id,row.item_id])).rows[0].n;
   if(used+quantity>row.quantity)fail('CONFLICT','Return exceeds fulfilled quantity');
   const when=at();let movement=null;
   if(disposition==='resellable'){
    const b=await stock(q,row.item_id,when);if(b.on_hand+quantity>1000000)fail('CONFLICT','Test stock exceeds fixture limit');
    movement=(await q("INSERT INTO public.oa_inventory_movements(organization_id,item_id,quantity_delta,reason,created_at) VALUES($1,$2,$3,'fixture_retail_return',$4) RETURNING id",[org,row.item_id,quantity,when])).rows[0].id;
   }
   await q('INSERT INTO oa_private.fixture_retail_returns(request_id,purchase_id,organization_id,item_id,quantity,disposition,reason,movement_id,actor_id,recorded_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[request_id,order_id,org,row.item_id,quantity,disposition,reason,movement,actor.user_id,when]);
   await allocateRetailReturn(q,{request_id,purchase_id:order_id,item_id:row.item_id,quantity});
   return {request_id,order_id,sku,quantity,disposition,movement_id:movement,mode:'synthetic_test'};
  });
 }
 return Object.freeze({availability,owner,purchasingStock,pickupQueue,reserve,verifyPayment,receive,receiveInTransaction,fulfill,recordReturn});
}
