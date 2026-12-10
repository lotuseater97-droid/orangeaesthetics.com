// Deterministic, side-effect-free benefit projection. Never use browser-supplied records as authority.
// Legal gate: caller must explicitly enable expiration after signed-off policy review.
const timestamp = value => { const t = Date.parse(value); if (!Number.isFinite(t)) throw new TypeError("Invalid timestamp"); return t; };
const integer = value => Number.isSafeInteger(value) && value >= 0;
const expiryTime=value=>value===null?Infinity:timestamp(value);
// Pure hypothetical legal review only. Unknown provenance and purchased value
// remain protected. No runtime enables forfeiture.
export function benefitExpiryApplies(grant,expirationApproved=false){
 if(typeof expirationApproved!=="boolean")throw new TypeError("Explicit boolean expiry review required");
 return expirationApproved===true&&grant?.expiry_class==="membership_promotional"&&grant?.order_item_id==null&&grant?.source!=="order"&&grant?.source!=="purchase"&&grant?.protected_paid_value!==true;
}
export function compareBenefitFifo(a,b){
 const first=timestamp(a.valid_from)-timestamp(b.valid_from);
 if(first!==0)return first;
 const ae=expiryTime(a.expires_at),be=expiryTime(b.expires_at);
 return (ae===be?0:ae<be?-1:1)||String(a.id).localeCompare(String(b.id));
}
export function projectBenefits({grants,redemptions=[],adjustments=[],now,expirationApproved=false}) {
 if (!Array.isArray(grants)||!Array.isArray(redemptions)||!Array.isArray(adjustments)||typeof expirationApproved!=="boolean") throw new TypeError("Invalid ledger");
 const time=timestamp(now), seen=new Set(), output=[];
 for (const g of grants) {
  if (!g||typeof g.id!=="string"||!g.id||seen.has(g.id)||!integer(g.quantity)||g.quantity===0) throw new TypeError("Invalid grant");
  seen.add(g.id);
  const issued=timestamp(g.valid_from), expiry=expiryTime(g.expires_at);
  if(expiry<=issued) throw new TypeError("Invalid grant window");
  const relevant=redemptions.filter(r=>r.grant_id===g.id&&r.status==="confirmed");
  const restored=adjustments.filter(a=>a.grant_id===g.id&&a.approved===true&&a.kind==="restore");
  const reversed=new Set(adjustments.filter(a=>a.grant_id===g.id&&a.approved===true&&a.kind==="reverse_redemption"&&typeof a.redemption_id==="string"&&a.redemption_id).map(a=>a.redemption_id));
  const redeemed=relevant.filter(r=>!reversed.has(r.id)).reduce((sum,r)=>{const quantity=r.quantity===undefined?1:r.quantity;if(!integer(quantity)||quantity===0||!Number.isSafeInteger(sum+quantity))throw new TypeError('Invalid redemption quantity');return sum+quantity;},0);
  const extra=restored.reduce((sum,a)=>sum+(integer(a.quantity)?a.quantity:0),0);
  const remaining=Math.max(0,g.quantity+extra-redeemed);
  const expired=benefitExpiryApplies(g,expirationApproved)&&time>=expiry&&remaining>0;
  output.push({id:g.id,quantity:g.quantity,redeemed,restored:extra,remaining,expired,available:time>=issued&&!expired&&g.status==="paid"?remaining:0,expires_at:g.expires_at,valid_from:g.valid_from});
 }
 return output.sort(compareBenefitFifo);
}
export function chooseOldestAvailableGrant(projection) {
 if(!Array.isArray(projection))throw new TypeError("Invalid projection");
 return projection.find(g=>g.available>0)?.id??null;
}
export function expirationImpact({grants,redemptions=[],adjustments=[],now}) {
 const p=projectBenefits({grants,redemptions,adjustments,now,expirationApproved:true});
 return {affected:p.filter(g=>g.expired).map(g=>({grant_id:g.id,quantity:g.remaining,expires_at:g.expires_at})),total:p.filter(g=>g.expired).reduce((s,g)=>s+g.remaining,0)};
}

// Canonical Neon history stores quantities, not one row per credit. Never grant redemption
// authority from this view; retain nullable expiry, reversals and ambiguous source evidence.
export function projectRecordedGrant(g,now){
 const current=timestamp(now),issued=timestamp(g.valid_from);
 const expiry=g.expires_at===null?null:timestamp(g.expires_at);
 const count=v=>{if(typeof v==='string'&&/^(0|[1-9]\d*)$/.test(v))v=Number(v);if(!integer(v))throw TypeError('Invalid recorded grant quantity');return v;};
 const quantity=count(g.quantity),used=count(g.completed_quantity),reversed=count(g.reversed_quantity);
 if(quantity===0||typeof g.id!=='string'||!g.id)throw TypeError('Invalid recorded grant');
 const review=g.source_review===true||used>quantity||(expiry!==null&&expiry<=issued);
 const remaining=review?null:quantity-used;
 return {id:g.id,source:g.membership_id!==null?'membership':'order',plan:g.plan_code??null,catalog_name:g.catalog_name??null,catalog_kind:g.catalog_kind??null,
  quantity,used,reversed,remaining,valid_from:g.valid_from,proposed_expiry:g.expires_at,
  expiry_passed:expiry!==null&&current>=expiry,source_review:review,payment_state:review?'source_review':g.payment_state,
  available:0,expired:false};
}
