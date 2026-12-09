// Credential-free one-time checkout simulation. Reference prices and test discounts only.
import {randomBytes,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {isDisposablePostgres} from './local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from '../lib/postgres-transaction-runner.mjs';
import {postCommerceSettlement} from './local-commerce-posting.mjs';
import {parseVerifiedStripeEvent} from '../lib/webhook-signature.mjs';
import {paidCheckoutCandidate} from '../lib/paid-checkout-policy.mjs';
import {referenceCartCatalog} from '../lib/reference-member-cart-catalog.mjs';
import {BusinessError} from '../lib/business-api.mjs';
import {syntheticIds} from '../lib/synthetic-business-store.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,message)=>{throw new BusinessError(code,message);};
const catalog=new Map(referenceCartCatalog.map(i=>[i.sku,i]));
const plans=new Map(JSON.parse(readFileSync(new URL('../catalog.json',import.meta.url),'utf8')).memberships.map(p=>[p.code,p]));
// Explicit synthetic eligibility, not a final commercial exclusion schedule.
const discountedIV=new Set(['iv_basic_hydration','iv_mini_plenish','iv_full_plenish','iv_vitamin_c_zinc','iv_energy_recovery','iv_athlete_blend','iv_recovery_hydration','iv_glow','iv_luxe']);
const view=o=>({id:o.id,checkout_ref:o.checkout_ref,lines:o.lines,subtotal_cents:o.subtotal_cents,discount_cents:o.discount_cents,amount_cents:o.amount_cents,discount_plan:o.discount_plan,state:o.state,mode:'synthetic_test',clinical_clearance:'not_granted',tax_shipping:'not_calculated',fulfillment:'disabled'});
export function createLocalPurchaseCheckout({db,secret,now=()=>Date.now(),retailOperations=null}={}){
 if(!isDisposablePostgres(db)||typeof secret!=='string'||!/^fixture_[a-f0-9]{64}$/.test(secret)||typeof now!=='function')throw TypeError('Explicit disposable checkout required');
 const tx=createPostgresTransactionRunner({pool:db.pool});
 const time=()=>{const t=now();if(!Number.isSafeInteger(t)||!Number.isFinite(new Date(t).getTime()))throw Error('Invalid fixture clock');return t;};
 const lock=async(q,id)=>{if((await q('SELECT id FROM oa_private.fixture_member_accounts WHERE id=$1 FOR UPDATE',[id])).rows.length!==1)fail('NOT_FOUND','Demo member unavailable');};
 async function reserve(actor,{expected_revision}={}){
  if(actor?.localMember!==true||actor.organization_id!==syntheticIds.org||!uuid.test(actor.user_id??''))fail('FORBIDDEN','Registered demo member required');
  if(!Number.isSafeInteger(expected_revision)||expected_revision<0||expected_revision>2147483647)fail('VALIDATION','Invalid cart revision');
  return tx(async({query:q})=>{
   const member=actor.user_id,t=time(),at=new Date(t).toISOString();
   await lock(q,member);
   const prior=(await q('SELECT * FROM oa_private.fixture_member_test_purchases WHERE member_id=$1 AND cart_revision=$2',[member,expected_revision])).rows[0];
   if(prior){if(prior.state==='pending'&&+prior.expires_at<=t)fail('CONFLICT','Test session expired; update cart');return view(prior);}
   const cart=(await q('SELECT revision,items FROM oa_private.fixture_member_carts WHERE member_id=$1 FOR UPDATE',[member])).rows[0];
   if(!cart||cart.revision!==expected_revision)fail('CONFLICT','Cart changed; refresh and review');
   if(!Array.isArray(cart.items)||cart.items.length===0||cart.items.length>15)fail('VALIDATION','Select one-time test purchases');
   if((await q("SELECT 1 FROM oa_private.fixture_member_test_purchases WHERE member_id=$1 AND state='pending' AND expires_at>$2",[member,at])).rows.length)fail('CONFLICT','Existing test purchase pending');
   if((await q("SELECT 1 FROM oa_private.fixture_membership_checkouts WHERE member_id=$1 AND state='pending' AND (expires_at>$2 OR payment_source='stripe_test')",[member,at])).rows.length)fail('CONFLICT','Existing membership test checkout pending');
   const eligible=(await q(`SELECT DISTINCT s.plan_code FROM oa_private.fixture_member_subscriptions s
     JOIN oa_private.fixture_membership_checkouts c ON c.subscription_id=s.id AND c.member_id=s.member_id
     WHERE s.member_id=$1 AND s.state='active' AND s.payment_verified=true
     AND s.period_start<=$2 AND s.period_end>$2 AND c.state='paid'
     AND c.period_start=s.period_start AND c.period_end=s.period_end`,[member,at])).rows;
   if(eligible.length>1)fail('CONFLICT','Membership requires review');
   const plan=eligible.length?plans.get(eligible[0].plan_code):null;
   if(eligible.length&&(!plan||![15,20,25].includes(plan.discount_percent)))fail('CONFLICT','Membership discount requires review');
   const seen=new Set();let iv=0;
   const lines=cart.items.map(row=>{
    if(!Array.isArray(row)||row.length!==2)fail('VALIDATION','Invalid cart item');
    const [sku,quantity]=row,item=catalog.get(sku);
    if(!item||!['retail','iv'].includes(item.kind)||seen.has(sku)||!Number.isSafeInteger(quantity)||quantity<1||quantity>item.max||!Number.isSafeInteger(item.cents)||item.cents<1)fail('VALIDATION','Invalid one-time item; memberships require separate checkout');
    if(item.kind==='iv'&&++iv>1)fail('VALIDATION','One IV selection per test purchase');
    seen.add(sku);
    const subtotal_cents=item.cents*quantity,percent=plan&&(item.kind==='retail'||discountedIV.has(sku))?plan.discount_percent:0;
    const discount_cents=Math.floor((subtotal_cents*percent+50)/100);
    return {sku,kind:item.kind,quantity,unit_cents:item.cents,subtotal_cents,discount_percent:percent,discount_cents,total_cents:subtotal_cents-discount_cents,clinical_review_required:item.kind==='iv'};
   });
   const subtotal=lines.reduce((n,l)=>n+l.subtotal_cents,0),discount=lines.reduce((n,l)=>n+l.discount_cents,0),total=subtotal-discount;
   if(!Number.isSafeInteger(total)||total<1||total>99999999)fail('VALIDATION','Test total exceeds limit');
   const row=(await q('INSERT INTO oa_private.fixture_member_test_purchases(member_id,cart_revision,checkout_ref,lines,subtotal_cents,discount_cents,amount_cents,discount_plan,created_at,expires_at,stock_managed) VALUES($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10,$11) RETURNING *',[member,expected_revision,'cs_test_fixture_'+randomBytes(16).toString('hex'),JSON.stringify(lines),subtotal,discount,total,plan?.code??null,at,new Date(t+30*60000).toISOString(),!!retailOperations])).rows[0];
   if(retailOperations)await retailOperations.reserve(q,row.id,lines);
   return view(row);
  });
 }
 // The draft, quote and reservations commit together. The caller has already validated invented guest fields.
 async function reserveGuest(q,{draft_id,checkout_token}={}){
  if(!retailOperations||!uuid.test(draft_id??'')||typeof checkout_token!=='string'||!/^[a-f0-9]{64}$/.test(checkout_token))fail('VALIDATION','Explicit guest retail simulation required');
  const hash=createHash('sha256').update(checkout_token).digest('hex'),t=time(),at=new Date(t).toISOString();
  const draft=(await q('SELECT items,subtotal_cents FROM oa_private.fixture_guest_retail_drafts WHERE organization_id=$1 AND id=$2 FOR UPDATE',[syntheticIds.org,draft_id])).rows[0];
  if(!draft)fail('NOT_FOUND','Demo guest draft unavailable');
  const prior=(await q('SELECT * FROM oa_private.fixture_member_test_purchases WHERE guest_draft_id=$1',[draft_id])).rows[0];
  if(prior){
   if(prior.guest_token_hash!==hash||prior.state==='pending'&&+prior.expires_at<=t)fail('CONFLICT','Guest test checkout changed or expired');
   return {id:prior.id,state:prior.state,amount_cents:prior.amount_cents,expires_at:prior.expires_at,mode:'synthetic_test'};
  }
  const seen=new Set(),lines=draft.items.map(([sku,quantity])=>{
   const item=catalog.get(sku);
   if(!item||item.kind!=='retail'||seen.has(sku)||!Number.isSafeInteger(quantity)||quantity<1||quantity>item.max||!Number.isSafeInteger(item.cents)||item.cents<1)fail('VALIDATION','Invalid guest skincare item');
   seen.add(sku);
   const subtotal_cents=item.cents*quantity;
   return {sku,kind:'retail',quantity,unit_cents:item.cents,subtotal_cents,discount_percent:0,discount_cents:0,total_cents:subtotal_cents,clinical_review_required:false};
  });
  const total=lines.reduce((sum,l)=>sum+l.total_cents,0);
  if(!lines.length||!Number.isSafeInteger(total)||total<1||total>99999999||total!==draft.subtotal_cents)fail('CONFLICT','Guest quote requires review');
  const order=(await q('INSERT INTO oa_private.fixture_member_test_purchases(guest_draft_id,guest_token_hash,cart_revision,checkout_ref,lines,subtotal_cents,discount_cents,amount_cents,created_at,expires_at,stock_managed) VALUES($1,$2,0,$3,$4::jsonb,$5,0,$5,$6,$7,true) RETURNING *',[draft_id,hash,'cs_test_fixture_'+randomBytes(16).toString('hex'),JSON.stringify(lines),total,at,new Date(t+30*60000).toISOString()])).rows[0];
  await retailOperations.reserve(q,order.id,lines);
  return {id:order.id,state:order.state,amount_cents:order.amount_cents,expires_at:order.expires_at,mode:'synthetic_test'};
 }
 async function reconcile({rawBody,signature}={}){
  if(typeof rawBody!=='string'||Buffer.byteLength(rawBody,'utf8')>16384)fail('VALIDATION','Invalid test checkout event');
  let event;
  try{event=parseVerifiedStripeEvent(rawBody,signature,secret,Math.floor(time()/1000));}catch{fail('VALIDATION','Invalid test checkout signature');}
  const candidate=paidCheckoutCandidate(event);
  if(event.livemode!==false||!candidate||!/^evt_fixture[a-f0-9]{32}$/.test(candidate.eventId)||!/^cs_test_fixture_[a-f0-9]{32}$/.test(candidate.checkoutId))fail('VALIDATION','Unverified synthetic payment');
  const fingerprint=createHash('sha256').update(JSON.stringify([candidate.checkoutId,candidate.amountCents,candidate.currency])).digest('hex');
  return tx(async({query:q})=>{
   const initial=(await q('SELECT member_id FROM oa_private.fixture_member_test_purchases WHERE checkout_ref=$1',[candidate.checkoutId])).rows[0];
   if(!initial)fail('NOT_FOUND','Test purchase unavailable');
   if(initial.member_id!==null)await lock(q,initial.member_id);
   const order=(await q('SELECT * FROM oa_private.fixture_member_test_purchases WHERE checkout_ref=$1 FOR UPDATE',[candidate.checkoutId])).rows[0];
   if(order.amount_cents!==candidate.amountCents||candidate.currency!=='USD')fail('CONFLICT','Test purchase amount mismatch');
   const eventRow=(await q('SELECT * FROM oa_private.fixture_test_purchase_events WHERE event_id=$1',[candidate.eventId])).rows[0];
   if(eventRow){if(eventRow.purchase_id!==order.id||eventRow.fingerprint!==fingerprint)fail('CONFLICT','Payment event identity mismatch');return view(order);}
   const t=time(),at=new Date(t).toISOString();
   let result=order;
   if(order.state==='pending'){
    if(+order.expires_at<=t)fail('CONFLICT','Test checkout expired');
    if(order.stock_managed&&!retailOperations)fail('CONFLICT','Stock-managed payment requires stock operations');
    const settledAt=order.stock_managed?await retailOperations.verifyPayment(q,order):at;
    result=(await q("UPDATE oa_private.fixture_member_test_purchases SET state='paid',paid_at=$2 WHERE id=$1 RETURNING *",[order.id,settledAt])).rows[0];
    await postCommerceSettlement(q,{kind:'purchase',order:result,at:settledAt});
    if(order.member_id!==null)await q("UPDATE oa_private.fixture_member_carts SET items='[]'::jsonb,revision=revision+1 WHERE member_id=$1 AND revision=$2",[order.member_id,order.cart_revision]);
   }
   await q('INSERT INTO oa_private.fixture_test_purchase_events(event_id,purchase_id,fingerprint,recorded_at) VALUES($1,$2,$3,$4)',[candidate.eventId,order.id,fingerprint,at]);
   return view(result);
  });
 }
 return Object.freeze({reserve,reserveGuest,reconcile});
}
