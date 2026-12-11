// Unpublished retail candidate. Reuses reference skincare SKUs, stock invariants and
// transactional reserve/handoff behavior. No provider calls, actual sales or treatment.
import {referenceCartCatalog} from './reference-member-cart-catalog.mjs';
import {retailStockCounts} from './retail-stock-counts.mjs';
import {allocateHostedRetailCost,allocateHostedRetailReturn,hostedRetailPeriodCosts} from './hosted-retail-costs.mjs';
import {createPostgresTransactionRunner} from './postgres-transaction-runner.mjs';
import {BusinessError} from './business-api.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,message)=>{throw new BusinessError(code,message);};
const allowed=new Map(referenceCartCatalog.filter(x=>x.kind==='retail').map(x=>[x.sku,x]));
const title=sku=>{const x=allowed.get(sku);return x?x.name+' '+x.size:sku;};
const balance=`SELECT COALESCE((SELECT sum(quantity_delta) FROM public.oa_inventory_movements WHERE organization_id=$1 AND item_id=$2),0)::text AS on_hand,
 COALESCE((SELECT sum(r.quantity) FROM oa_private.retail_reserved_items r LEFT JOIN oa_private.retail_handoffs h ON h.organization_id=r.organization_id AND h.invoice_id=r.invoice_id LEFT JOIN oa_private.retail_releases z ON z.organization_id=r.organization_id AND z.invoice_id=r.invoice_id WHERE r.organization_id=$1 AND r.item_id=$2 AND h.invoice_id IS NULL AND z.invoice_id IS NULL),0)::text AS reserved`;
export function createHostedRetailOperations({pool,organizationId:org,now=Date.now,allowMemberOrders=false}={}){
 if(typeof allowMemberOrders!=='boolean')throw TypeError('Explicit registered retail flag required');
 if(!uuid.test(org??'')||typeof pool?.query!=='function'||typeof pool?.connect!=='function'||typeof now!=='function')throw TypeError('Dedicated retail database required');
 const tx=createPostgresTransactionRunner({pool});
 const stamp=()=>new Date(now()).toISOString();
 function worker(actor,roles){
  if(actor?.organization_id!==org||actor.active!==true||actor.mfaVerified!==true||!roles.includes(actor.role)||!uuid.test(actor.user_id??''))fail('FORBIDDEN','Verified retail workforce required');
  return actor.user_id;
 }
 async function recheck(q,actor,roles){
  const id=worker(actor,roles);
  const row=(await q('SELECT role FROM oa_private.callback_staff_directory WHERE organization_id=$1 AND user_id=$2',[org,id])).rows[0];
  if(!row||row.role!==actor.role||!roles.includes(row.role))fail('FORBIDDEN','Staff access changed');
  return id;
 }
 // All hosted retail stock writers share this transaction lock. Future stock writers must
 // participate in the same protocol before staging; no direct external movement writer.
 async function lock(q){await q('SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))',['oa-hosted-retail:'+org]);}
 const stock=async(q,item)=>retailStockCounts((await q(balance,[org,item])).rows[0]);
 async function ownerStock(actor){
  return tx(async({query:q})=>{
   await recheck(q,actor,['owner']);await lock(q);
   const configured=(await q('SELECT sku FROM oa_private.retail_catalog ORDER BY sku')).rows.map(r=>r.sku).filter(s=>allowed.has(s));
   const rows=(await q('SELECT id,sku,reorder_threshold FROM public.oa_inventory_items WHERE organization_id=$1 AND sku=ANY($2::text[]) ORDER BY sku',[org,configured])).rows;
   const records=[];for(const sku of configured){const item=rows.find(r=>r.sku===sku),b=item?await stock(q,item.id):{on_hand:0,reserved:0,available:0};records.push({sku,name:title(sku),...b,configured:!!item,reorder_threshold:item?.reorder_threshold??0,low_stock:!!item&&b.available<=item.reorder_threshold});}
   return {mode:'hosted_candidate',records,...(allowMemberOrders?{registered_order_evidence_enabled:true}:{})};
  });
 }
 async function receive(actor,{sku,quantity,request_id,unit_cost_cents}={}){
  worker(actor,['owner']);
  if(!allowed.has(sku)||!Number.isSafeInteger(quantity)||quantity<1||quantity>10000||!uuid.test(request_id??'')||unit_cost_cents!==null&&(!Number.isSafeInteger(unit_cost_cents)||unit_cost_cents<0||unit_cost_cents>99999999))fail('VALIDATION','Valid reviewed stock receipt required');
  return tx(async({query:q})=>{
   await lock(q);const id=await recheck(q,actor,['owner']);
   const prior=(await q('SELECT r.quantity,r.unit_cost_cents,r.movement_id,i.sku FROM oa_private.retail_stock_receipts r JOIN public.oa_inventory_items i ON i.organization_id=r.organization_id AND i.id=r.item_id WHERE r.organization_id=$1 AND r.request_id=$2',[org,request_id])).rows[0];
   if(prior){if(prior.sku!==sku||prior.quantity!==quantity||prior.unit_cost_cents!==unit_cost_cents)fail('CONFLICT','Receipt identity mismatch');return {...prior,mode:'hosted_candidate'};}
   if(!(await q('SELECT 1 FROM oa_private.retail_catalog WHERE sku=$1',[sku])).rows.length)fail('CONFLICT','Canonical skincare catalog item not configured');
   await q('INSERT INTO public.oa_inventory_items(organization_id,sku,description) VALUES($1,$2,$3) ON CONFLICT(organization_id,sku) DO NOTHING',[org,sku,title(sku)]);
   const item=(await q('SELECT id FROM public.oa_inventory_items WHERE organization_id=$1 AND sku=$2',[org,sku])).rows[0].id;
   if((await stock(q,item)).on_hand+quantity>1000000)fail('CONFLICT','Stock quantity exceeds limit');
   const when=stamp(),movement=(await q("INSERT INTO public.oa_inventory_movements(organization_id,item_id,quantity_delta,reason,created_at) VALUES($1,$2,$3,'retail_receipt',$4) RETURNING id",[org,item,quantity,when])).rows[0].id;
   await q('INSERT INTO oa_private.retail_stock_receipts(organization_id,request_id,item_id,movement_id,quantity,unit_cost_cents,actor_id,received_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[org,request_id,item,movement,quantity,unit_cost_cents,id,when]);
   return {sku,quantity,unit_cost_cents,movement_id:movement,mode:'hosted_candidate'};
  });
 }
 async function evidence(q,invoice,order,orderEvidence=null){
  if(orderEvidence&&!allowMemberOrders)fail('CONFLICT','Registered pickup evidence disabled');
  const row=(await q(orderEvidence?'SELECT oa_private.lock_retail_member_order($1,$2) AS evidence':'SELECT oa_private.lock_retail_settlement($1,$2) AS evidence',[invoice,orderEvidence??order])).rows[0]?.evidence;
  if(!row||!Array.isArray(row.items)||!row.items.length||row.items.some(x=>!allowed.has(x.sku)||!Number.isSafeInteger(x.quantity)||x.quantity<1||x.quantity>100))fail('CONFLICT','Reconciled exact paid skincare evidence required');
  return row;
 }
 async function admit(actor,{invoice_id,order_id,reviewed}={}){return admitSource(actor,{invoice_id,order_id,order_evidence_id:null,reviewed});}
 async function admitEvidence(actor,{invoice_id,order_evidence_id,reviewed}={}){
  if(!allowMemberOrders)fail('NOT_FOUND','Registered pickup unavailable');
  if(!uuid.test(order_evidence_id??''))fail('VALIDATION','Exact retained order evidence required');
  return admitSource(actor,{invoice_id,order_id:null,order_evidence_id,reviewed});
 }
 async function admitSource(actor,{invoice_id,order_id,order_evidence_id,reviewed}){
  worker(actor,['owner']);if(!uuid.test(invoice_id??'')||order_id!==null&&!uuid.test(order_id??'')||reviewed!==true)fail('VALIDATION','Reviewed explicit invoice/order linkage required');
  return tx(async({query:q})=>{
   await lock(q);const actorId=await recheck(q,actor,['owner']);
   const prior=(await q('SELECT order_id'+(allowMemberOrders?',order_evidence_id':'')+' FROM oa_private.retail_pickups WHERE organization_id=$1 AND invoice_id=$2',[org,invoice_id])).rows[0];
   if(prior){if(prior.order_id!==order_id||(prior.order_evidence_id??null)!==order_evidence_id)fail('CONFLICT','Pickup source changed');return {id:invoice_id,mode:'hosted_candidate'};}
   if(order_id!==null&&(await q('SELECT 1 FROM oa_private.retail_pickups WHERE organization_id=$1 AND order_id=$2',[org,order_id])).rows.length)fail('CONFLICT','Canonical order already linked');
   if(order_evidence_id&&(await q('SELECT 1 FROM oa_private.retail_pickups WHERE organization_id=$1 AND order_evidence_id=$2',[org,order_evidence_id])).rows.length)fail('CONFLICT','Retained order already linked');
   const e=await evidence(q,invoice_id,order_id,order_evidence_id);
   const items=[];for(const line of e.items){const item=(await q('SELECT id FROM public.oa_inventory_items WHERE organization_id=$1 AND sku=$2',[org,line.sku])).rows[0];if(!item||(await stock(q,item.id)).available<line.quantity)fail('CONFLICT','Reserved stock unavailable');items.push({...line,item_id:item.id});}
   if(order_evidence_id)await q('INSERT INTO oa_private.retail_pickups(organization_id,invoice_id,contact_id,order_id,member_id,admitted_by,admitted_at,order_evidence_id) VALUES($1,$2,$3,NULL,$4,$5,$6,$7)',[org,invoice_id,e.contact_id,e.member_id,actorId,stamp(),order_evidence_id]);
   else await q('INSERT INTO oa_private.retail_pickups(organization_id,invoice_id,contact_id,order_id,member_id,admitted_by,admitted_at) VALUES($1,$2,$3,$4,$5,$6,$7)',[org,invoice_id,e.contact_id,order_id,e.member_id,actorId,stamp()]);
   for(const item of items)await q('INSERT INTO oa_private.retail_reserved_items(organization_id,invoice_id,item_id,quantity) VALUES($1,$2,$3,$4)',[org,invoice_id,item.item_id,item.quantity]);
   return {id:invoice_id,mode:'hosted_candidate'};
  });
 }
 async function pickups(actor,{invoice_id,offset}={}){
  worker(actor,['owner','manager']);const n=offset===undefined?0:Number(offset);
  if(invoice_id!==undefined&&!uuid.test(invoice_id)||offset!==undefined&&!/^\d{1,6}$/.test(String(offset))||!Number.isSafeInteger(n)||n>100000||invoice_id!==undefined&&n!==0)fail('VALIDATION','Invalid pickup lookup');
  return tx(async({query:q})=>{
   await recheck(q,actor,['owner','manager']);
   const rows=(await q(`SELECT p.*,COALESCE((SELECT jsonb_agg(jsonb_build_object('sku',i.sku,'quantity',r.quantity) ORDER BY i.sku) FROM oa_private.retail_reserved_items r JOIN public.oa_inventory_items i ON i.organization_id=r.organization_id AND i.id=r.item_id WHERE r.organization_id=p.organization_id AND r.invoice_id=p.invoice_id),'[]'::jsonb) AS items
    FROM oa_private.retail_pickup_status p WHERE p.organization_id=$1 AND (($2::uuid IS NOT NULL AND p.invoice_id=$2) OR ($2::uuid IS NULL AND p.fulfilled_at IS NULL AND p.released_at IS NULL)) ORDER BY p.admitted_at,p.invoice_id LIMIT 51 OFFSET $3`,[org,invoice_id??null,n])).rows;
   return {mode:'hosted_candidate',records:rows.slice(0,50).map(r=>({id:r.invoice_id,source:r.order_evidence_id?'registered_reviewed':r.order_id===null?'guest':'registered',customer_label:r.customer_label,admitted_at:r.admitted_at,fulfilled_at:r.fulfilled_at,items:r.items.map(x=>({...x,name:title(x.sku)})),released_at:r.released_at,status:r.fulfilled_at?'fulfilled':r.released_at?'released':!r.items.length?'inventory_review':!r.settlement_recorded?'settlement_review':'review_required',can_handoff:!r.fulfilled_at&&!r.released_at&&r.items.length>0&&r.settlement_recorded})),offset:n,next_offset:rows.length>50?n+50:null};
  });
 }
 async function handoff(actor,{invoice_id,reviewed}={}){
  worker(actor,['owner','manager']);if(!uuid.test(invoice_id??'')||reviewed!==true)fail('VALIDATION','Reviewed skincare handoff required');
  return tx(async({query:q})=>{
   await lock(q);const actorId=await recheck(q,actor,['owner','manager']);
   const p=(await q('SELECT * FROM oa_private.retail_pickups WHERE organization_id=$1 AND invoice_id=$2',[org,invoice_id])).rows[0];
   if(!p)fail('NOT_FOUND','Pickup unavailable');
   if((await q('SELECT 1 FROM oa_private.retail_releases WHERE organization_id=$1 AND invoice_id=$2',[org,invoice_id])).rows.length)fail('CONFLICT','Pickup reservation released');
   if((await q('SELECT 1 FROM oa_private.retail_handoffs WHERE organization_id=$1 AND invoice_id=$2',[org,invoice_id])).rows.length)return {id:invoice_id,retail_status:'fulfilled',mode:'hosted_candidate'};
   const e=await evidence(q,invoice_id,p.order_id,p.order_evidence_id??null);
   const items=(await q('SELECT r.item_id,r.quantity,i.sku FROM oa_private.retail_reserved_items r JOIN public.oa_inventory_items i ON i.organization_id=r.organization_id AND i.id=r.item_id WHERE r.organization_id=$1 AND r.invoice_id=$2 ORDER BY i.sku',[org,invoice_id])).rows;
   if(e.contact_id!==p.contact_id||e.member_id!==p.member_id||items.length!==e.items.length||items.some(x=>!e.items.some(y=>y.sku===x.sku&&y.quantity===x.quantity)))fail('CONFLICT','Retained pickup evidence changed');
   for(const item of items){const b=await stock(q,item.item_id);if(b.on_hand<item.quantity||b.reserved<item.quantity)fail('CONFLICT','Reserved stock unavailable');}
   const when=stamp();
   await q('INSERT INTO oa_private.retail_handoffs(organization_id,invoice_id,actor_id,fulfilled_at) VALUES($1,$2,$3,$4)',[org,invoice_id,actorId,when]);
   for(const item of items){
    const movement=(await q("INSERT INTO public.oa_inventory_movements(organization_id,item_id,quantity_delta,reason,created_at) VALUES($1,$2,$3,'retail_handoff',$4) RETURNING id",[org,item.item_id,-item.quantity,when])).rows[0].id;
    await q('INSERT INTO oa_private.retail_handoff_items(organization_id,invoice_id,item_id,movement_id) VALUES($1,$2,$3,$4)',[org,invoice_id,item.item_id,movement]);
    await allocateHostedRetailCost(q,{organization_id:org,invoice_id,item_id:item.item_id,quantity:item.quantity});
   }
   return {id:invoice_id,retail_status:'fulfilled',mode:'hosted_candidate'};
  });
 }

 async function release(actor,{invoice_id,reviewed}={}){
  worker(actor,['owner']);if(!uuid.test(invoice_id??'')||reviewed!==true)fail('VALIDATION','Reviewed refund release required');
  return tx(async({query:q})=>{
   await lock(q);const id=await recheck(q,actor,['owner']);
   const p=(await q('SELECT invoice_id FROM oa_private.retail_pickups WHERE organization_id=$1 AND invoice_id=$2',[org,invoice_id])).rows[0];
   if(!p)fail('NOT_FOUND','Pickup unavailable');
   if((await q('SELECT 1 FROM oa_private.retail_handoffs WHERE organization_id=$1 AND invoice_id=$2',[org,invoice_id])).rows.length)fail('CONFLICT','Already handed off; review physical return');
   if(!(await q('SELECT 1 FROM oa_private.retail_releases WHERE organization_id=$1 AND invoice_id=$2',[org,invoice_id])).rows.length){
    if((await q('SELECT oa_private.lock_retail_refund($1) AS verified',[invoice_id])).rows[0]?.verified!==true)fail('CONFLICT','Recorded full refund evidence required');
    await q('INSERT INTO oa_private.retail_releases(organization_id,invoice_id,actor_id,released_at) VALUES($1,$2,$3,$4)',[org,invoice_id,id,stamp()]);
   }
   return {id:invoice_id,retail_status:'released',mode:'hosted_candidate'};
  });
 }
 async function recordReturn(actor,{invoice_id,sku,quantity,disposition,reason,request_id,reviewed}={}){
  worker(actor,['owner']);if(!uuid.test(invoice_id??'')||!uuid.test(request_id??'')||!allowed.has(sku)||!Number.isSafeInteger(quantity)||quantity<1||quantity>100||!['resellable','not_resellable'].includes(disposition)||!['customer_return','wrong_item','damaged','record_correction'].includes(reason)||reason==='damaged'&&disposition==='resellable'||reviewed!==true)fail('VALIDATION','Reviewed physical return required');
  return tx(async({query:q})=>{
   await lock(q);const actorId=await recheck(q,actor,['owner']);
   const row=(await q('SELECT r.item_id,r.quantity FROM oa_private.retail_reserved_items r JOIN oa_private.retail_handoff_items h ON h.organization_id=r.organization_id AND h.invoice_id=r.invoice_id AND h.item_id=r.item_id JOIN public.oa_inventory_items i ON i.organization_id=r.organization_id AND i.id=r.item_id WHERE r.organization_id=$1 AND r.invoice_id=$2 AND i.sku=$3',[org,invoice_id,sku])).rows[0];
   if(!row)fail('CONFLICT','Previously fulfilled skincare required');
   const prior=(await q('SELECT * FROM oa_private.retail_returns WHERE organization_id=$1 AND request_id=$2',[org,request_id])).rows[0];
   if(prior){
    if(prior.invoice_id!==invoice_id||prior.item_id!==row.item_id||prior.quantity!==quantity||prior.disposition!==disposition||prior.reason!==reason)fail('CONFLICT','Return identity mismatch');
    return {invoice_id,sku,quantity,disposition,movement_id:prior.movement_id,request_id,mode:'hosted_candidate'};
   }
   const used=(await q('SELECT COALESCE(sum(quantity),0)::int AS n FROM oa_private.retail_returns WHERE organization_id=$1 AND invoice_id=$2 AND item_id=$3',[org,invoice_id,row.item_id])).rows[0].n;
   if(used+quantity>row.quantity)fail('CONFLICT','Return exceeds fulfilled quantity');
   const allocated=(await q('SELECT COALESCE(sum(quantity),0)::int AS n FROM oa_private.retail_cost_allocations WHERE organization_id=$1 AND invoice_id=$2 AND item_id=$3',[org,invoice_id,row.item_id])).rows[0].n;
   if(allocated!==row.quantity)fail('CONFLICT','Historical cost allocation requires review');
   let movement=null;const when=stamp();
   if(disposition==='resellable'){
    if((await stock(q,row.item_id)).on_hand+quantity>1000000)fail('CONFLICT','Stock quantity exceeds limit');
    movement=(await q("INSERT INTO public.oa_inventory_movements(organization_id,item_id,quantity_delta,reason,created_at) VALUES($1,$2,$3,'retail_return',$4) RETURNING id",[org,row.item_id,quantity,when])).rows[0].id;
   }
   await q('INSERT INTO oa_private.retail_returns(organization_id,request_id,invoice_id,item_id,quantity,disposition,reason,movement_id,actor_id,recorded_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[org,request_id,invoice_id,row.item_id,quantity,disposition,reason,movement,actorId,when]);
   await allocateHostedRetailReturn(q,{organization_id:org,request_id,invoice_id,item_id:row.item_id,quantity});
   return {invoice_id,sku,quantity,disposition,movement_id:movement,request_id,mode:'hosted_candidate'};
  });
 }
 async function reportCosts(actor,range){
  return createPostgresTransactionRunner({pool,repeatableRead:true})(async({query:q})=>{
   await q('SET TRANSACTION READ ONLY');await recheck(q,actor,['owner']);
   return hostedRetailPeriodCosts(q,{organization_id:org,start:range.start,end:range.end,as_of:range.as_of});
  });
 }
 async function receiptEvidence(actor){
  return createPostgresTransactionRunner({pool,repeatableRead:true})(async({query:q})=>{
   await q('SET TRANSACTION READ ONLY');await recheck(q,actor,['owner']);
   const {rows}=await q('SELECT r.request_id AS id,r.quantity,r.unit_cost_cents,r.received_at,i.sku FROM oa_private.retail_stock_receipts r JOIN public.oa_inventory_items i ON i.organization_id=r.organization_id AND i.id=r.item_id WHERE r.organization_id=$1 AND r.received_at<=CURRENT_TIMESTAMP ORDER BY r.received_at DESC,r.request_id LIMIT 10001',[org]);
   if(rows.length>10000)fail('CONFLICT','Complete stock receipt review required');
   return rows.map(r=>({...r,amount_cents:r.unit_cost_cents===null?null:r.quantity*r.unit_cost_cents}));
  });
 }
 return Object.freeze({ownerStock,receive,admit,admitEvidence,pickups,handoff,release,recordReturn,reportCosts,receiptEvidence});
}
