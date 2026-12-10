// Disposable checkout presentation and owner reconciliation. No real merchant transport.
import {createHmac,createHash} from 'node:crypto';
import {manualRecognition} from './local-manual-recognition.mjs';
import {localSupplierCoverage} from './local-supplier-coverage.mjs';
import {localCostCoverage} from './local-cost-coverage.mjs';
import {isDisposablePostgres} from './local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from '../lib/postgres-transaction-runner.mjs';
import {BusinessError} from '../lib/business-api.mjs';
import {syntheticIds} from '../lib/synthetic-business-store.mjs';
import {summarizeMoney} from '../lib/owner-metrics.mjs';
import {expenseTreatment} from './local-expense-operations.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,message)=>{throw new BusinessError(code,message);};
const orders=`
 SELECT c.id,c.member_id,'membership' AS kind,c.plan_code AS label,c.state,c.amount_cents,c.amount_cents AS subtotal_cents,0 AS discount_cents,
  COALESCE(r.amount_cents,(SELECT sum(x.amount_cents)::int FROM oa_private.fixture_membership_incremental_refunds x WHERE x.checkout_id=c.id),0) AS refunded_cents,c.created_at,c.expires_at,c.period_start,c.period_end,c.credit_quantity,
  '[]'::jsonb AS lines,COALESCE(r.consumed_credits,(SELECT max(x.consumed_credits) FROM oa_private.fixture_membership_incremental_refunds x WHERE x.checkout_id=c.id),0) AS refunded_consumed_credits,
  ((SELECT count(*) FROM oa_private.fixture_membership_payment_events e WHERE e.checkout_id=c.id)+(SELECT count(*) FROM oa_private.fixture_stripe_membership_events e JOIN oa_private.fixture_stripe_membership_invoices i ON i.invoice_id=e.invoice_id WHERE i.checkout_id=c.id))::int AS event_count,c.subscription_id,
  (SELECT effective_at FROM oa_private.fixture_membership_cancellations x WHERE x.subscription_id=c.subscription_id) AS cancellation_effective_at,
  ((SELECT count(*) FROM oa_private.fixture_membership_payment_failures f WHERE f.checkout_id=c.id)+(SELECT count(*) FROM oa_private.fixture_stripe_membership_events e JOIN oa_private.fixture_stripe_membership_invoices i ON i.invoice_id=e.invoice_id WHERE i.checkout_id=c.id AND e.result='failed'))::int AS failure_count,c.payment_source,false AS stock_managed,'not_applicable'::text AS retail_status,false AS iv_pending,'not_applicable'::text AS iv_status
 FROM oa_private.fixture_membership_checkouts c LEFT JOIN oa_private.fixture_membership_refunds r ON r.checkout_id=c.id
 UNION ALL
 SELECT p.id,p.member_id,'purchase',COALESCE(p.discount_plan,'one-time'),p.state,p.amount_cents,p.subtotal_cents,p.discount_cents,
  COALESCE((SELECT sum(x.amount_cents)::int FROM oa_private.fixture_test_purchase_refunds x WHERE x.purchase_id=p.id),0),p.created_at,p.expires_at,NULL::timestamptz,NULL::timestamptz,0,p.lines,0,
  (SELECT count(*)::int FROM oa_private.fixture_test_purchase_events e WHERE e.purchase_id=p.id),NULL::uuid,NULL::timestamptz,0,'fixture'::text,p.stock_managed,
 CASE WHEN NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p.lines) l WHERE l->>'kind'='retail') THEN 'not_applicable'
 WHEN NOT p.stock_managed THEN 'not_managed'
 WHEN EXISTS(SELECT 1 FROM oa_private.fixture_retail_reservations r WHERE r.purchase_id=p.id) AND NOT EXISTS(SELECT 1 FROM oa_private.fixture_retail_reservations r WHERE r.purchase_id=p.id AND r.movement_id IS NULL) THEN 'fulfilled'
 WHEN p.state='refunded' THEN 'released'
 ELSE 'reserved' END,
 EXISTS(SELECT 1 FROM jsonb_array_elements(p.lines) l WHERE l->>'kind'='iv') AND NOT EXISTS(SELECT 1 FROM oa_private.fixture_paid_iv_fulfillment f WHERE f.purchase_id=p.id AND f.completed_at IS NOT NULL),
 CASE WHEN NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p.lines) l WHERE l->>'kind'='iv') THEN 'not_applicable'
 WHEN EXISTS(SELECT 1 FROM oa_private.fixture_paid_iv_fulfillment f WHERE f.purchase_id=p.id AND f.completed_at IS NOT NULL) THEN 'completed_test'
 WHEN EXISTS(SELECT 1 FROM oa_private.fixture_paid_iv_fulfillment f WHERE f.purchase_id=p.id) THEN 'clinician_review_recorded'
 ELSE 'clinical_review_pending' END
 FROM oa_private.fixture_member_test_purchases p`;
const decorate=(o,at)=>({...o,...(o.stock_managed&&o.retail_status==='reserved'&&o.state==='pending'&&new Date(o.expires_at).getTime()<=at?{retail_status:'released'}:{}),status:o.state==='pending'&&o.payment_source==='stripe_test'?'provider_pending':o.state==='pending'&&new Date(o.expires_at).getTime()<=at?'expired':o.state==='paid'&&o.refunded_cents>0?'partially_refunded':o.state,clinical_clearance:'not_granted',fulfillment:o.stock_managed?(o.refunded_cents>0?'refund_review':['fulfilled','not_applicable'].includes(o.retail_status)&&!o.iv_pending&&o.state==='paid'&&o.refunded_cents===0?'completed_test':o.iv_pending?'iv_review_pending':'retail_pending'):'disabled'});
export function createLocalCheckoutReview({db,secret,membershipPayment,purchaseCheckout,checkoutRefunds,staffTimekeeping=null,now=()=>Date.now()}={}){
 if(!isDisposablePostgres(db)||!/^fixture_[a-f0-9]{64}$/.test(secret??'')||!membershipPayment||!purchaseCheckout||!checkoutRefunds||typeof now!=='function')throw TypeError('Explicit disposable checkout configuration required');
 const tx=createPostgresTransactionRunner({pool:db.pool});
 const member=actor=>{
  if(actor?.localMember!==true||actor.organization_id!==syntheticIds.org||!uuid.test(actor.user_id??''))fail('FORBIDDEN','Registered demo member required');
  return actor.user_id;
 };
 async function own(actor){
  const id=member(actor),at=now();
  const rows=(await db.query('WITH orders AS ('+orders+') SELECT id,kind,label,state,amount_cents,subtotal_cents,discount_cents,refunded_cents,created_at,expires_at,period_start,period_end,credit_quantity,lines,subscription_id,cancellation_effective_at,failure_count,payment_source,stock_managed,retail_status,iv_pending,iv_status FROM orders o WHERE member_id=$1 OR (kind=\'purchase\' AND EXISTS(SELECT 1 FROM oa_private.fixture_guest_purchase_claims c WHERE c.purchase_id=o.id AND c.member_id=$1 AND c.organization_id=$2)) ORDER BY created_at DESC,id LIMIT 51',[id,syntheticIds.org])).rows;
  return {records:rows.slice(0,50).map(o=>decorate(o,at)),complete:rows.length<=50,mode:'synthetic_test'};
 }
 // A fixture-only simulator. Clients can confirm only a stored own-account quote, never supply a payment event.
 async function confirm(actor,{kind,order_id,expected_amount_cents}={}){
  const id=member(actor);
  if(!['membership','purchase'].includes(kind)||!uuid.test(order_id??'')||!Number.isSafeInteger(expected_amount_cents)||expected_amount_cents<1)fail('VALIDATION','Invalid synthetic checkout confirmation');
  const membership=kind==='membership';
  const sql=membership?"SELECT id,invoice_ref AS reference,state,amount_cents FROM oa_private.fixture_membership_checkouts WHERE id=$1 AND member_id=$2 AND payment_source='fixture'":'SELECT id,checkout_ref AS reference,state,amount_cents FROM oa_private.fixture_member_test_purchases WHERE id=$1 AND member_id=$2';
  const order=(await db.query(sql,[order_id,id])).rows[0];
  if(!order)fail('NOT_FOUND','Own test checkout unavailable');
  return settle(order,membership,expected_amount_cents);
 }
 const guestProofAttempts=[];
 function guestProof(order_id,checkout_token){
  if(!uuid.test(order_id??'')||typeof checkout_token!=='string'||!/^[a-f0-9]{64}$/.test(checkout_token))fail('VALIDATION','Invalid guest order proof');
  const t=now();
  while(guestProofAttempts.length&&guestProofAttempts[0]<=t-60000)guestProofAttempts.shift();
  if(guestProofAttempts.length>=60)fail('RATE_LIMIT','Wait before another demo order request');
  guestProofAttempts.push(t);
  return createHash('sha256').update(checkout_token).digest('hex');
 }
 async function recoverGuest({order_id,checkout_token}={}){
  const hash=guestProof(order_id,checkout_token),at=now();
  // Never return the guest email, name, preference, payment reference or proof.
  const row=(await db.query(`WITH orders AS (${orders})
   SELECT o.id,o.state,o.amount_cents,o.subtotal_cents,o.refunded_cents,o.created_at,o.expires_at,o.lines,o.stock_managed,o.retail_status,o.iv_pending,o.iv_status,o.payment_source,l.invoice_id
   FROM orders o JOIN oa_private.fixture_member_test_purchases p ON p.id=o.id AND o.kind='purchase'
   JOIN oa_private.fixture_guest_retail_drafts d ON d.id=p.guest_draft_id AND d.organization_id=$3
   LEFT JOIN oa_private.fixture_commerce_invoice_links l ON l.purchase_id=o.id AND l.organization_id=$3
   WHERE o.id=$1 AND p.member_id IS NULL AND p.guest_token_hash=$2`,[order_id,hash,syntheticIds.org])).rows[0];
  if(!row)fail('NOT_FOUND','Guest test checkout unavailable');
  const o=decorate(row,at);
  return {id:o.id,state:o.state,status:o.status,amount_cents:o.amount_cents,refunded_cents:o.refunded_cents,retail_status:o.retail_status,invoice_id:o.invoice_id,expires_at:o.expires_at,lines:o.lines,mode:'synthetic_test',email_verified:false};
 }
 // Possession of the private order code plus a logged-in account permits an explicit, order-scoped history grant.
 // It is not email verification or permission to merge customer/clinical identities.
 async function claimGuest(actor,{order_id,checkout_token,reviewed}={}){
  const id=member(actor);
  if(reviewed!==true)fail('VALIDATION','Explicit guest order linkage acknowledgement required');
  const hash=guestProof(order_id,checkout_token),org=syntheticIds.org;
  return tx(async({query:q})=>{
   const order=(await q("SELECT p.id,p.state FROM oa_private.fixture_member_test_purchases p JOIN oa_private.fixture_guest_retail_drafts d ON d.id=p.guest_draft_id AND d.organization_id=$3 JOIN oa_private.fixture_commerce_invoice_links l ON l.purchase_id=p.id AND l.organization_id=$3 WHERE p.id=$1 AND p.member_id IS NULL AND p.guest_token_hash=$2 FOR UPDATE OF p",[order_id,hash,org])).rows[0];
   if(!order)fail('NOT_FOUND','Eligible guest test order unavailable');
   if(!['paid','refunded'].includes(order.state))fail('CONFLICT','Only settled guest test orders can be linked');
   const prior=(await q('SELECT member_id FROM oa_private.fixture_guest_purchase_claims WHERE purchase_id=$1',[order_id])).rows[0];
   if(prior&&prior.member_id!==id)fail('CONFLICT','Guest order history already linked; owner review required');
   if(!prior)await q("INSERT INTO oa_private.fixture_guest_purchase_claims(purchase_id,organization_id,member_id,claimed_at,proof_method) VALUES($1,$2,$3,$4,'authenticated_account_and_order_code')",[order_id,org,id,new Date(now()).toISOString()]);
   return {order_id,status:'history_linked',email_verified:false,identity_merged:false,mode:'synthetic_test'};
  });
 }
 async function confirmGuest({order_id,checkout_token,expected_amount_cents}={}){
  if(!uuid.test(order_id??'')||typeof checkout_token!=='string'||!/^[a-f0-9]{64}$/.test(checkout_token)||!Number.isSafeInteger(expected_amount_cents)||expected_amount_cents<1)fail('VALIDATION','Invalid guest test confirmation');
  const hash=guestProof(order_id,checkout_token);
  const order=(await db.query('SELECT id,checkout_ref AS reference,state,amount_cents FROM oa_private.fixture_member_test_purchases WHERE id=$1 AND guest_draft_id IS NOT NULL AND member_id IS NULL AND guest_token_hash=$2',[order_id,hash])).rows[0];
  if(!order)fail('NOT_FOUND','Guest test checkout unavailable');
  return settle(order,false,expected_amount_cents);
 }
 async function settle(order,membership,expected_amount_cents){
  if(order.amount_cents!==expected_amount_cents||!['pending','paid'].includes(order.state))fail('CONFLICT','Test checkout changed');
  const suffix=order.id.replaceAll('-','');
  const event=membership?{id:'evt_fixture_'+suffix,type:'invoice.paid',livemode:false,data:{object:{object:'invoice',id:order.reference,status:'paid',paid:true,currency:'usd',amount_paid:order.amount_cents,amount_due:order.amount_cents}}}:{id:'evt_fixture'+suffix,type:'checkout.session.completed',livemode:false,data:{object:{object:'checkout.session',id:order.reference,mode:'payment',payment_status:'paid',status:'complete',currency:'usd',amount_total:order.amount_cents}}};
  const rawBody=JSON.stringify(event),ts=Math.floor(now()/1000),signature='t='+ts+',v1='+createHmac('sha256',secret).update(ts+'.'+rawBody).digest('hex');
  const settled=await (membership?membershipPayment:purchaseCheckout).reconcile({rawBody,signature});
  return {id:settled.id,state:settled.state,amount_cents:settled.amount_cents,clinical_clearance:'not_granted',mode:'synthetic_test'};
 }
 function requireOwner(actor){
  if(actor?.role!=='owner'||actor.user_id!==syntheticIds.owner||actor.organization_id!==syntheticIds.org||actor.active!==true||actor.mfaVerified!==true)fail('FORBIDDEN','Verified demo owner required');
 }
 async function refund(actor,{kind,order_id,request_id,amount_cents,expected_refunded_cents,reason}={}){
  requireOwner(actor);
  if(!['membership','purchase'].includes(kind)||!uuid.test(order_id??'')||!uuid.test(request_id??'')||!Number.isSafeInteger(amount_cents)||amount_cents<1||amount_cents>99999999||!Number.isSafeInteger(expected_refunded_cents)||expected_refunded_cents<0||!['customer_request','test_correction','stock_unavailable'].includes(reason))fail('VALIDATION','Invalid test refund request');
  const membership=kind==='membership';
  const sql=membership?"SELECT id,invoice_ref AS reference FROM oa_private.fixture_membership_checkouts WHERE id=$1 AND payment_source='fixture' AND state IN ('paid','refunded')":"SELECT id,checkout_ref AS reference FROM oa_private.fixture_member_test_purchases WHERE id=$1 AND state IN ('paid','refunded')";
  const order=(await db.query(sql,[order_id])).rows[0];if(!order)fail('NOT_FOUND','Eligible simulated paid order unavailable');
  const rid='re_fixture_'+request_id.replaceAll('-','').toLowerCase(),eid=createHash('sha256').update('owner-refund:'+rid).digest('hex').slice(0,32);
  const event={id:'evt_fixture'+(membership?'_':'')+eid,type:'refund.updated',livemode:false,data:{object:{object:'refund',id:rid,status:'succeeded',currency:'usd',amount:amount_cents,...(membership?{invoice:order.reference}:{checkout_session:order.reference})}}};
  const rawBody=JSON.stringify(event),ts=Math.floor(now()/1000),signature='t='+ts+',v1='+createHmac('sha256',secret).update(ts+'.'+rawBody).digest('hex');
  return checkoutRefunds.reconcile({rawBody,signature,ownerAction:{actor_id:actor.user_id,expected_refunded_cents,reason}});
 }
 async function owner(actor){
  requireOwner(actor);
  const at=now(),date=new Date(at).toISOString();
  const sql=`WITH orders AS (${orders}), listing AS (
   SELECT o.*,COALESCE(a.username,'Guest '||left(o.id::text,8)) AS username,l.invoice_id FROM orders o LEFT JOIN oa_private.fixture_member_accounts a ON a.id=o.member_id LEFT JOIN oa_private.fixture_commerce_invoice_links l ON l.organization_id=$2 AND ((o.kind='membership' AND l.membership_id=o.id) OR (o.kind='purchase' AND l.purchase_id=o.id)) ORDER BY o.created_at DESC,o.id LIMIT 101
  ), delivered AS (
   SELECT o.id,o.kind,o.amount_cents,o.refunded_cents,
    CASE WHEN o.kind='membership' THEN COALESCE((SELECT CASE WHEN m.expected_refunded_cents=o.refunded_cents THEN m.earned_cents ELSE 0 END FROM oa_private.fixture_membership_earned_reviews m WHERE m.checkout_id=o.id ORDER BY revision DESC LIMIT 1),0)
    ELSE COALESCE((SELECT sum((x->>'total_cents')::int) FROM jsonb_array_elements(o.lines) x WHERE (x->>'kind'='retail' AND o.retail_status='fulfilled') OR (x->>'kind'='iv' AND o.iv_status='completed_test')),0) END AS delivered_cents,
    COALESCE((SELECT sum(l.amount_cents) FROM oa_private.fixture_purchase_refund_lines l JOIN oa_private.fixture_current_purchase_refund_reviews v ON v.id=l.review_id JOIN oa_private.fixture_test_purchase_refunds f ON f.refund_ref=v.refund_ref WHERE f.purchase_id=o.id AND o.kind='purchase'),0) AS allocated_refunded,
    COALESCE((SELECT sum(l.amount_cents) FROM oa_private.fixture_purchase_refund_lines l JOIN oa_private.fixture_current_purchase_refund_reviews v ON v.id=l.review_id JOIN oa_private.fixture_test_purchase_refunds f ON f.refund_ref=v.refund_ref JOIN LATERAL jsonb_array_elements(o.lines) x ON x->>'sku'=l.sku WHERE f.purchase_id=o.id AND o.kind='purchase' AND ((x->>'kind'='retail' AND o.retail_status='fulfilled') OR (x->>'kind'='iv' AND o.iv_status='completed_test'))),0) AS allocated_delivered_refund
   FROM orders o WHERE o.state IN ('paid','refunded')
  ), recognized AS (
   SELECT d.*,CASE
    WHEN kind='membership' THEN delivered_cents
    WHEN refunded_cents=amount_cents THEN 0
    WHEN delivered_cents=amount_cents THEN amount_cents-refunded_cents
    WHEN delivered_cents=0 THEN 0
    WHEN allocated_refunded=refunded_cents THEN delivered_cents-allocated_delivered_refund
    ELSE 0 END AS earned_cents,
   CASE WHEN kind='purchase' AND delivered_cents>0 AND delivered_cents<amount_cents AND refunded_cents>0 AND refunded_cents<amount_cents AND allocated_refunded<>refunded_cents THEN amount_cents-refunded_cents ELSE 0 END AS unresolved_cents
   FROM delivered d
  ), allocated_cost AS (
   SELECT a.quantity,a.unit_cost_cents,COALESCE((SELECT sum(t.quantity) FROM oa_private.fixture_retail_return_allocations t JOIN oa_private.fixture_retail_returns x ON x.request_id=t.request_id WHERE t.allocation_id=a.id AND x.disposition='resellable'),0) AS returned
   FROM oa_private.fixture_retail_cost_allocations a JOIN oa_private.fixture_retail_reservations r ON r.purchase_id=a.purchase_id AND r.item_id=a.item_id WHERE r.organization_id=$2 AND r.movement_id IS NOT NULL
  ), credit_actions AS (
   SELECT a.username,x.kind,x.reason,x.occurred_at,x.actor_id,r.id AS redemption_id,r.grant_id,r.status
   FROM oa_private.fixture_credit_actions x JOIN oa_private.fixture_member_redemptions r ON r.id=x.redemption_id
   JOIN oa_private.fixture_member_accounts a ON a.id=r.member_id ORDER BY x.occurred_at DESC,x.id LIMIT 101
  )
  SELECT
   (SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY t.recorded_at DESC,t.request_id),'[]'::jsonb) FROM (SELECT r.request_id,r.purchase_id,i.sku,r.quantity,r.disposition,r.reason,r.recorded_at FROM oa_private.fixture_retail_returns r JOIN public.oa_inventory_items i ON i.organization_id=r.organization_id AND i.id=r.item_id WHERE r.organization_id=$2 ORDER BY r.recorded_at DESC,r.request_id LIMIT 101) t) AS returns,
   (SELECT jsonb_build_object(
     'delivered_gross_cents',COALESCE((SELECT sum(delivered_cents) FROM delivered WHERE kind='purchase'),0),
     'earned_net_known_cents',COALESCE((SELECT sum(earned_cents) FROM recognized),0),
     'deferred_net_known_cents',COALESCE((SELECT sum(amount_cents-refunded_cents-earned_cents-unresolved_cents) FROM recognized),0),
     'unallocated_refund_net_cents',COALESCE((SELECT sum(unresolved_cents) FROM recognized),0),
     'partial_delivery_refund_count',(SELECT count(*) FROM recognized WHERE unresolved_cents>0),
     'membership_net_unrecognized_cents',COALESCE((SELECT sum(amount_cents-refunded_cents-earned_cents) FROM recognized WHERE kind='membership'),0),
     'reviewed_membership_earned_cents',COALESCE((SELECT sum(earned_cents) FROM recognized WHERE kind='membership'),0),
     'known_iv_direct_cost_cents',COALESCE((SELECT sum(v.cost_cents) FROM oa_private.fixture_paid_iv_fulfillment f JOIN LATERAL (SELECT cost_cents FROM oa_private.fixture_iv_cost_reviews x WHERE x.purchase_id=f.purchase_id ORDER BY revision DESC LIMIT 1) v ON true WHERE f.organization_id=$2 AND f.completed_at IS NOT NULL),0),
     'unknown_iv_cost_count',(SELECT count(*) FROM oa_private.fixture_paid_iv_fulfillment f WHERE f.organization_id=$2 AND f.completed_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM oa_private.fixture_iv_cost_reviews x WHERE x.purchase_id=f.purchase_id)),
     'unlinked_physical_return_count',(SELECT count(*) FROM oa_private.fixture_retail_returns t WHERE t.organization_id=$2 AND NOT EXISTS(SELECT 1 FROM oa_private.fixture_purchase_refund_lines l JOIN oa_private.fixture_current_purchase_refund_reviews v ON v.id=l.review_id WHERE l.return_id=t.request_id)),
     'known_cogs_cents',COALESCE((SELECT sum((quantity-returned)*unit_cost_cents::bigint) FROM allocated_cost WHERE unit_cost_cents IS NOT NULL),0),
     'unknown_cost_units',COALESCE((SELECT sum(quantity-returned) FROM allocated_cost WHERE unit_cost_cents IS NULL),0),
     'unallocated_fulfilled_units',COALESCE((SELECT sum(r.quantity-COALESCE((SELECT sum(a.quantity) FROM oa_private.fixture_retail_cost_allocations a WHERE a.purchase_id=r.purchase_id AND a.item_id=r.item_id),0)) FROM oa_private.fixture_retail_reservations r WHERE r.organization_id=$2 AND r.movement_id IS NOT NULL),0)
   )) AS recognition,
   (SELECT jsonb_build_object(
     'outstanding_invoice_cents',COALESCE((SELECT sum(i.balance_cents) FROM public.oa_invoices i WHERE i.organization_id=$2 AND i.status IN ('issued','partially_paid')),0),
     'overdue_invoice_cents',COALESCE((SELECT sum(i.balance_cents) FROM public.oa_invoices i WHERE i.organization_id=$2 AND i.status IN ('issued','partially_paid') AND i.due_at<$1),0),
     'other_settled_receipts_cents',COALESCE((SELECT sum(p.amount_cents) FROM public.oa_payments p WHERE p.organization_id=$2 AND p.status='succeeded' AND NOT EXISTS(SELECT 1 FROM oa_private.fixture_commerce_invoice_links l WHERE l.organization_id=p.organization_id AND l.payment_id=p.id)),0),
     'other_refunded_payment_cents',COALESCE((SELECT sum(p.amount_cents) FROM public.oa_payments p WHERE p.organization_id=$2 AND p.status='refunded' AND NOT EXISTS(SELECT 1 FROM oa_private.fixture_commerce_invoice_links l WHERE l.organization_id=p.organization_id AND l.payment_id=p.id)),0),
     'paid_operating_expenses_cents',COALESCE((SELECT sum(e.amount_cents) FROM public.oa_expenses e WHERE e.organization_id=$2 AND e.status='paid'),0),
     'linked_orders', (SELECT count(*) FROM oa_private.fixture_commerce_invoice_links WHERE organization_id=$2)
   )) AS finance,
   (SELECT COALESCE(jsonb_agg(to_jsonb(c) ORDER BY c.amount_cents DESC,c.category),'[]'::jsonb) FROM (SELECT category,sum(amount_cents) AS amount_cents,count(*) AS count FROM oa_private.fixture_effective_expenses WHERE organization_id=$2 AND status='paid' GROUP BY category) c) AS paid_expense_categories,
   (SELECT COALESCE(jsonb_agg(to_jsonb(c) ORDER BY c.category),'[]'::jsonb) FROM (SELECT category,sum(amount_cents) AS amount_cents FROM oa_private.fixture_effective_expenses WHERE organization_id=$2 AND status IN ('approved','paid') GROUP BY category) c) AS incurred_expense_categories,
   (SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.recorded_at DESC,x.refund_ref),'[]'::jsonb) FROM (SELECT refund_ref,order_id,kind,reason,amount_cents,recorded_at FROM oa_private.fixture_owner_refund_actions ORDER BY recorded_at DESC,refund_ref LIMIT 101) x) AS refund_actions,
   (SELECT jsonb_build_object('gross_cents',COALESCE(sum(amount_cents) FILTER(WHERE state IN ('paid','refunded')),0),'refund_cents',COALESCE(sum(refunded_cents),0),'net_cents',COALESCE(sum(amount_cents-refunded_cents) FILTER(WHERE state IN ('paid','refunded')),0),'pending_cents',COALESCE(sum(amount_cents) FILTER(WHERE state='pending' AND (expires_at>$1 OR payment_source='stripe_test')),0),'expired_count',count(*) FILTER(WHERE state='pending' AND expires_at<=$1 AND payment_source='fixture'),'order_count',count(*)) FROM orders) AS totals,
   COALESCE((SELECT jsonb_agg(to_jsonb(l) ORDER BY l.created_at DESC,l.id) FROM listing l),'[]'::jsonb) AS records,
   COALESCE((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.occurred_at DESC,a.redemption_id) FROM credit_actions a),'[]'::jsonb) AS credit_actions`;
  const r=(await db.query(sql,[date,syntheticIds.org])).rows[0];
  for(const n of Object.values(r.totals))if(!Number.isSafeInteger(n)||n<0)fail('INTERNAL','Invalid fixture accounting totals');
  for(const n of Object.values(r.finance))if(!Number.isSafeInteger(n)||n<0)fail('INTERNAL','Invalid fixture financial totals');
  for(const n of Object.values(r.recognition))if(!Number.isSafeInteger(n)||n<0)fail('INTERNAL','Invalid recognition or cost totals');
  const manual_recognition=await manualRecognition(db.query,{at:date});
  const cash=summarizeMoney({charges:[{amount_cents:r.totals.gross_cents},{amount_cents:r.finance.other_settled_receipts_cents}],refunds:[{amount_cents:r.totals.refund_cents},{amount_cents:manual_recognition.closing.refunded_cents}],expenses:[{amount_cents:r.finance.paid_operating_expenses_cents}]});
  const recognition=r.recognition;
  if(recognition.earned_net_known_cents+recognition.deferred_net_known_cents+recognition.unallocated_refund_net_cents!==r.totals.net_cents)fail('INTERNAL','Collected and recognized test revenue do not reconcile');
  const labor=staffTimekeeping?await staffTimekeeping.laborSummary(actor):null;
  const supplier_coverage=await localSupplierCoverage(db.query),cost_coverage=await localCostCoverage(db.query);
  const payrollMatch=staffTimekeeping?await staffTimekeeping.payrollMatches(actor):null;
  const payroll_coverage=payrollMatch?{matched_gross_cents:payrollMatch.matched_gross_cents,unmatched_gross_expense_cents:payrollMatch.unmatched_gross_expense_cents,stale_match_count:payrollMatch.stale_match_count,basis:payrollMatch.basis}:null;
  const expense_breakdown={operating:0,inventory:0,wages:0,employer_cost:0,fee:0,capital_review:0,unclassified:0};
  for(const row of r.paid_expense_categories){const key=expenseTreatment(row.category);if(!Number.isSafeInteger(row.amount_cents)||row.amount_cents<0)fail('INTERNAL','Invalid expense category total');expense_breakdown[key]+=row.amount_cents;}
  if(Object.values(expense_breakdown).some(n=>!Number.isSafeInteger(n))||Object.values(expense_breakdown).reduce((a,b)=>a+b,0)!==r.finance.paid_operating_expenses_cents)fail('INTERNAL','Expense classification mismatch');
  const incurred_expense_breakdown=Object.fromEntries(Object.keys(expense_breakdown).map(k=>[k,0]));
  for(const row of r.incurred_expense_categories){if(!Number.isSafeInteger(row.amount_cents)||row.amount_cents<0)fail('INTERNAL','Invalid incurred cost');incurred_expense_breakdown[expenseTreatment(row.category)]+=row.amount_cents;}
  const known_cost_result=recognition.earned_net_known_cents+manual_recognition.closing.earned_cents-recognition.known_cogs_cents-recognition.known_iv_direct_cost_cents-incurred_expense_breakdown.operating-incurred_expense_breakdown.employer_cost-incurred_expense_breakdown.fee-(labor?.known_approved_gross_cents??0);
  if(Object.values(incurred_expense_breakdown).some(n=>!Number.isSafeInteger(n))||!Number.isSafeInteger(known_cost_result))fail('INTERNAL','Known cost subtotal exceeds safe range');
  return {finance:{...r.finance,...recognition,manual_recognition,labor,supplier_coverage,cost_coverage,payroll_coverage,expense_breakdown,incurred_expense_breakdown,known_result_after_recorded_costs_cents:known_cost_result,paid_expense_categories:r.paid_expense_categories.map(c=>({...c,treatment:expenseTreatment(c.category)})),net_recorded_cash_before_other_costs_cents:cash.net_cash_before_other_costs_cents,known_delivered_margin_before_other_costs_cents:recognition.earned_net_known_cents-recognition.known_cogs_cents,profitability_available:false,reason:'Partial cumulative test result; reviewed membership recognition and refund attribution are not accounting-policy approval. Unsubmitted time, unmatched payroll, returns, unknown costs, actual fees, capital items, taxes and other income may remain unreconciled.'},totals:r.totals,records:r.records.slice(0,100).map(o=>decorate(o,at)),credit_actions:r.credit_actions.slice(0,100),refund_actions:r.refund_actions.slice(0,100),refund_actions_complete:r.refund_actions.length<=100,returns:r.returns.slice(0,100),returns_complete:r.returns.length<=100,orders_complete:r.records.length<=100,credit_actions_complete:r.credit_actions.length<=100,mode:'synthetic_test',expirationApproved:false};
 }
 return Object.freeze({own,confirm,confirmGuest,recoverGuest,claimGuest,owner,refund});
}
