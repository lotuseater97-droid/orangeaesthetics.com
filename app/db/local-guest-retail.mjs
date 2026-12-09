// Disposable retail capture and optional simulated purchase. No verified email, account linking, PHI or real delivery.
import {createHash} from 'node:crypto';
import {isDisposablePostgres} from './local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from '../lib/postgres-transaction-runner.mjs';
import {referenceCartCatalog} from '../lib/reference-member-cart-catalog.mjs';
import {syntheticIds} from '../lib/synthetic-business-store.mjs';
import {BusinessError} from '../lib/business-api.mjs';
const catalog=new Map(referenceCartCatalog.filter(x=>x.kind==='retail').map(x=>[x.sku,x]));
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,message)=>{throw new BusinessError(code,message);};
const invalid=()=>fail('VALIDATION','Invented retail checkout fields required');
const disclosureVersion='guest-email-demo-v1';
const ownerScope=actor=>{
 if(actor?.role!=='owner'||actor.mfaVerified!==true||actor.organization_id!==syntheticIds.org||!uuid.test(actor.user_id??''))fail('FORBIDDEN','Verified fixture owner required');
 return actor.organization_id;
};
function validate({request_id,first_name,last_name,email,items,email_marketing}){
 if(typeof request_id!=='string'||!uuid.test(request_id)||first_name!=='Demo'||typeof last_name!=='string'||!/^Customer [A-Za-z0-9-]{1,32}$/.test(last_name)||typeof email!=='string'||!/^demo-[a-z0-9-]{3,48}@example\.invalid$/.test(email)||typeof email_marketing!=='boolean'||!Array.isArray(items)||items.length<1||items.length>13)invalid();
 const seen=new Set();
 const lines=items.map(row=>{
  if(!Array.isArray(row)||row.length!==2)invalid();
  const [sku,quantity]=row,product=catalog.get(sku);
  if(!product||seen.has(sku)||!Number.isSafeInteger(quantity)||quantity<1||quantity>product.max)invalid();
  seen.add(sku);
  return [sku,quantity];
 }).sort(([a],[b])=>a.localeCompare(b));
 const canonical={request_id,first_name,last_name,email,items:lines,email_marketing};
 return {...canonical,subtotal:lines.reduce((n,[sku,q])=>n+catalog.get(sku).cents*q,0),hash:createHash('sha256').update(JSON.stringify(canonical)).digest('hex')};
}
export function createLocalGuestRetail({db,now=()=>Date.now()}={}){
 if(!isDisposablePostgres(db)||typeof now!=='function')throw TypeError('Verified disposable fixture required');
 const run=createPostgresTransactionRunner({pool:db.pool}),attempts=[];
 async function capture(payload,{purchaseCheckout=null,checkout_token=null}={}){
  const d=validate(payload),at=now();
  if(purchaseCheckout!==null){
   if(typeof checkout_token!=='string'||!/^[a-f0-9]{64}$/.test(checkout_token))invalid();
   d.hash=createHash('sha256').update(d.hash+':'+checkout_token).digest('hex');
  }else if(checkout_token!==null)invalid();
  while(attempts.length&&attempts[0]<=at-60000)attempts.shift();
  if(attempts.length>=60)fail('RATE_LIMIT','Wait before another demo submission');
  attempts.push(at);
  const createdAt=new Date(at).toISOString(),org=syntheticIds.org;
  return run(async({query:q})=>{
   let row=(await q('INSERT INTO oa_private.fixture_guest_retail_drafts(organization_id,request_id,request_hash,first_name,last_name,email,items,subtotal_cents,created_at) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9) ON CONFLICT(organization_id,request_id) DO NOTHING RETURNING id,request_hash,subtotal_cents',[org,d.request_id,d.hash,d.first_name,d.last_name,d.email,JSON.stringify(d.items),d.subtotal,createdAt])).rows[0];
   if(row){
    await q('INSERT INTO oa_private.fixture_guest_email_preferences(organization_id,draft_id,requested,disclosure_version,recorded_at) VALUES($1,$2,$3,$4,$5)',[org,row.id,d.email_marketing,disclosureVersion,createdAt]);
   }else{
    row=(await q('SELECT id,request_hash,subtotal_cents FROM oa_private.fixture_guest_retail_drafts WHERE organization_id=$1 AND request_id=$2',[org,d.request_id])).rows[0];
    if(!row||row.request_hash!==d.hash)fail('CONFLICT','Request already used; review checkout');
   }
   const draft={id:row.id,subtotal_cents:row.subtotal_cents,status:'draft_only',account_created:false,payment:'disabled',email_verified:false,marketing_eligible:false};
   if(!purchaseCheckout)return draft;
   const checkout=await purchaseCheckout.reserveGuest(q,{draft_id:row.id,checkout_token});
   return {...draft,status:'test_purchase',payment:'simulation_only',checkout};
  });
 }
 async function list(actor){
  const org=ownerScope(actor);
  const rows=(await db.query("SELECT d.id,d.first_name,d.last_name,d.email,d.subtotal_cents,d.created_at,p.requested,p.disclosure_version,p.recorded_at,(s.email IS NOT NULL) AS suppressed,o.id AS order_id,o.state AS order_state,l.invoice_id,COALESCE((SELECT sum(r.amount_cents)::int FROM oa_private.fixture_test_purchase_refunds r WHERE r.purchase_id=o.id),0) AS refunded_cents FROM oa_private.fixture_guest_retail_drafts d JOIN oa_private.fixture_guest_email_preferences p ON p.organization_id=d.organization_id AND p.draft_id=d.id LEFT JOIN oa_private.fixture_guest_email_suppressions s ON s.organization_id=d.organization_id AND s.email=d.email LEFT JOIN oa_private.fixture_member_test_purchases o ON o.guest_draft_id=d.id LEFT JOIN oa_private.fixture_commerce_invoice_links l ON l.purchase_id=o.id AND l.organization_id=d.organization_id WHERE d.organization_id=$1 ORDER BY d.created_at DESC,d.id LIMIT 100",[org])).rows;
  return {records:rows.map(r=>({id:r.id,first_name:r.first_name,last_name:r.last_name,email:r.email,reference_subtotal_cents:r.subtotal_cents,created_at:r.created_at.toISOString(),source:'guest_retail_checkout',status:r.order_state==='paid'&&r.refunded_cents>0?'partially_refunded':r.order_state??'draft_only',order_id:r.order_id,invoice_id:r.invoice_id,refunded_cents:r.refunded_cents,email_verified:false,email_preference:r.suppressed?'suppressed':r.requested?'requested_pending_verification':'not_requested',requested:r.requested,disclosure_version:r.disclosure_version,preference_recorded_at:r.recorded_at.toISOString(),marketing_eligible:false})),eligible_recipients:0,delivery:'disabled',limit:100,complete:false};
 }
 async function suppress(actor,{draft_id}){
  const org=ownerScope(actor);if(typeof draft_id!=='string'||!uuid.test(draft_id))invalid();
  const row=(await db.query('SELECT email FROM oa_private.fixture_guest_retail_drafts WHERE organization_id=$1 AND id=$2',[org,draft_id])).rows[0];
  if(!row)fail('NOT_FOUND','Demo contact unavailable');
  await db.query('INSERT INTO oa_private.fixture_guest_email_suppressions(organization_id,email,recorded_by,recorded_at) VALUES($1,$2,$3,$4) ON CONFLICT(organization_id,email) DO NOTHING',[org,row.email,actor.user_id,new Date(now()).toISOString()]);
  return {status:'suppressed'};
 }
 return Object.freeze({capture,list,suppress});
}
