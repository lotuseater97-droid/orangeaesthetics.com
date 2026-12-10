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
 if(actor?.role!=='owner'||actor.active!==true||actor.user_id!==syntheticIds.owner||actor.mfaVerified!==true||actor.organization_id!==syntheticIds.org||!uuid.test(actor.user_id??''))fail('FORBIDDEN','Verified fixture owner required');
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
 const searchArgs=({search='',offset=0}={})=>{if(typeof search!=='string'||search.length>80||/[^ -~]/.test(search)||!Number.isSafeInteger(offset)||offset<0||offset>100000)invalid();return {search:search.trim().toLowerCase(),offset};};
 async function list(actor,options={}){
  const org=ownerScope(actor),{search,offset}=searchArgs(options);
  const rows=(await db.query("SELECT d.id,d.first_name,d.last_name,d.email,d.subtotal_cents,d.created_at,p.requested,p.disclosure_version,p.recorded_at,(s.email IS NOT NULL) AS suppressed,o.id AS order_id,o.state AS order_state,l.invoice_id,COALESCE((SELECT sum(r.amount_cents)::int FROM oa_private.fixture_test_purchase_refunds r WHERE r.purchase_id=o.id),0) AS refunded_cents FROM oa_private.fixture_guest_retail_drafts d JOIN oa_private.fixture_guest_email_preferences p ON p.organization_id=d.organization_id AND p.draft_id=d.id LEFT JOIN oa_private.fixture_guest_email_suppressions s ON s.organization_id=d.organization_id AND s.email=d.email LEFT JOIN oa_private.fixture_member_test_purchases o ON o.guest_draft_id=d.id LEFT JOIN oa_private.fixture_commerce_invoice_links l ON l.purchase_id=o.id AND l.organization_id=d.organization_id WHERE d.organization_id=$1 AND ($2='' OR strpos(lower(d.email),$2)>0 OR strpos(lower(d.first_name||' '||d.last_name),$2)>0 OR strpos(d.id::text,$2)>0 OR strpos(COALESCE(o.id::text,''),$2)>0 OR strpos(COALESCE(l.invoice_id::text,''),$2)>0) ORDER BY d.created_at DESC,d.id LIMIT 101 OFFSET $3",[org,search,offset])).rows;
  return {records:rows.slice(0,100).map(r=>({id:r.id,first_name:r.first_name,last_name:r.last_name,email:r.email,reference_subtotal_cents:r.subtotal_cents,created_at:r.created_at.toISOString(),source:'guest_retail_checkout',status:r.order_state==='paid'&&r.refunded_cents>0?'partially_refunded':r.order_state??'draft_only',order_id:r.order_id,invoice_id:r.invoice_id,refunded_cents:r.refunded_cents,email_verified:false,email_preference:r.suppressed?'suppressed':r.requested?'requested_pending_verification':'not_requested',requested:r.requested,disclosure_version:r.disclosure_version,preference_recorded_at:r.recorded_at.toISOString(),marketing_eligible:false})),eligible_recipients:0,delivery:'disabled',limit:100,complete:rows.length<=100,search,offset,next_offset:rows.length>100?offset+100:null};
 }
 // Owner's administrative account lookup stays separate from the guest marketing list.
 // No inferred identity matching; only the registered order owner or a retained explicit guest history grant.
 const retailScope=`(p.member_id=a.id OR EXISTS(SELECT 1 FROM oa_private.fixture_guest_purchase_claims c WHERE c.organization_id=$1 AND c.purchase_id=p.id AND c.member_id=a.id)) AND p.state IN ('paid','refunded') AND EXISTS(SELECT 1 FROM jsonb_array_elements(p.lines) x WHERE x->>'kind'='retail')`;
 async function accounts(actor,options={}){
  const org=ownerScope(actor),{search,offset}=searchArgs(options);
  const rows=(await db.query(`SELECT a.id,a.username,a.created_at,
   (SELECT count(*)::int FROM oa_private.fixture_member_test_purchases p WHERE ${retailScope}) AS retail_order_count
   FROM oa_private.fixture_member_accounts a WHERE $2='' OR strpos(a.username,$2)>0 OR strpos(a.id::text,$2)>0
   ORDER BY a.username,a.id LIMIT 51 OFFSET $3`,[org,search,offset])).rows;
  return {records:rows.slice(0,50),search,offset,next_offset:rows.length>50?offset+50:null,identity_verified:false,marketing_eligible:false,mode:'synthetic_test'};
 }
 async function accountHistory(actor,{member_id,offset=0}={}){
  const org=ownerScope(actor);searchArgs({offset});
  if(!uuid.test(member_id??''))invalid();
  const account=(await db.query('SELECT id,username FROM oa_private.fixture_member_accounts WHERE id=$1',[member_id])).rows[0];
  if(!account)fail('NOT_FOUND','Demo account unavailable');
  const rows=(await db.query(`SELECT p.id,p.state,p.created_at,p.paid_at,l.invoice_id,
    CASE WHEN p.member_id=a.id THEN 'registered_purchase' ELSE 'explicit_guest_history_link' END AS source,
    CASE WHEN p.state='refunded' THEN 'refunded' WHEN EXISTS(SELECT 1 FROM oa_private.fixture_test_purchase_refunds r WHERE r.purchase_id=p.id) THEN 'partial_refund_review' ELSE 'paid' END AS payment_status,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('sku',x->>'sku','quantity',(x->>'quantity')::int) ORDER BY x->>'sku') FROM jsonb_array_elements(p.lines) x WHERE x->>'kind'='retail'),'[]'::jsonb) AS items
    FROM oa_private.fixture_member_accounts a JOIN oa_private.fixture_member_test_purchases p ON ${retailScope}
    LEFT JOIN oa_private.fixture_commerce_invoice_links l ON l.organization_id=$1 AND l.purchase_id=p.id
    WHERE a.id=$2 ORDER BY p.paid_at DESC,p.id LIMIT 51 OFFSET $3`,[org,member_id,offset])).rows;
  return {account,records:rows.slice(0,50),offset,next_offset:rows.length>50?offset+50:null,identity_merged:false,identity_verified:false,mode:'synthetic_test'};
 }
 async function suppress(actor,{draft_id}){
  const org=ownerScope(actor);if(typeof draft_id!=='string'||!uuid.test(draft_id))invalid();
  const row=(await db.query('SELECT email FROM oa_private.fixture_guest_retail_drafts WHERE organization_id=$1 AND id=$2',[org,draft_id])).rows[0];
  if(!row)fail('NOT_FOUND','Demo contact unavailable');
  await db.query('INSERT INTO oa_private.fixture_guest_email_suppressions(organization_id,email,recorded_by,recorded_at) VALUES($1,$2,$3,$4) ON CONFLICT(organization_id,email) DO NOTHING',[org,row.email,actor.user_id,new Date(now()).toISOString()]);
  return {status:'suppressed'};
 }
 return Object.freeze({capture,list,accounts,accountHistory,suppress});
}
