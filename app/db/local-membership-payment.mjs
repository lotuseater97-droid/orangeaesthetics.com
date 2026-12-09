// Local-only payment lifecycle. No Stripe network, no production credentials.
import {randomBytes,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {isDisposablePostgres} from './local-postgres-fixture.mjs';
import {createLocalMembershipLedger} from './local-membership-ledger.mjs';
import {postCommerceSettlement,markCommerceFullyRefunded} from './local-commerce-posting.mjs';
import {createPostgresTransactionRunner} from '../lib/postgres-transaction-runner.mjs';
import {parseVerifiedStripeEvent} from '../lib/webhook-signature.mjs';
import {mayGrantMembershipCredit} from '../lib/stripe-events.mjs';
import {BusinessError} from '../lib/business-api.mjs';
import {syntheticIds} from '../lib/synthetic-business-store.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,message)=>{throw new BusinessError(code,message);};
const plans=new Map(JSON.parse(readFileSync(new URL('../catalog.json',import.meta.url),'utf8')).memberships.map(p=>[p.code,p]));
const day=86400000;
function nextMonth(ms){
 const a=new Date(ms),d=a.getUTCDate();a.setUTCDate(1);a.setUTCMonth(a.getUTCMonth()+1);
 const end=new Date(a);end.setUTCMonth(end.getUTCMonth()+1);end.setUTCDate(0);
 a.setUTCDate(Math.min(d,end.getUTCDate()));return a.toISOString();
}
const view=o=>({id:o.id,invoice_ref:o.invoice_ref,plan:o.plan_code,amount_cents:o.amount_cents,credit_quantity:o.credit_quantity,state:o.state,payment_source:o.payment_source,period_start:o.period_start,period_end:o.period_end,mode:'synthetic_test',clinical_clearance:'not_granted'});
export function createLocalMembershipPayment({db,secret,now=()=>Date.now()}={}){
 if(!isDisposablePostgres(db)||typeof secret!=='string'||!/^fixture_[a-f0-9]{64}$/.test(secret)||typeof now!=='function')throw TypeError('Explicit disposable membership payment configuration required');
 const transaction=createPostgresTransactionRunner({pool:db.pool});
 const time=()=>{const t=now();if(!Number.isSafeInteger(t)||!Number.isFinite(new Date(t).getTime()))throw Error('Invalid fixture clock');return t;};
 const cancelled=async(q,member)=> (await q('SELECT 1 FROM oa_private.fixture_membership_cancellations c JOIN oa_private.fixture_member_subscriptions s ON s.id=c.subscription_id AND s.member_id=c.member_id WHERE c.member_id=$1',[member])).rows.length>0;
 const lock=async(q,member)=>{if((await q('SELECT id FROM oa_private.fixture_member_accounts WHERE id=$1 FOR UPDATE',[member])).rows.length!==1)fail('NOT_FOUND','Demo account unavailable');};
 async function reserve(actor,{expected_revision,separate=false,payment_source='fixture'}={}){
  if(actor?.localMember!==true||actor.organization_id!==syntheticIds.org||!uuid.test(actor.user_id??''))fail('FORBIDDEN','Registered demo member required');
  if(!['fixture','stripe_test'].includes(payment_source)||typeof separate!=='boolean'||!Number.isSafeInteger(expected_revision)||expected_revision<0||expected_revision>2147483647)fail('VALIDATION','Invalid cart revision');
  return transaction(async({query:q})=>{
   const member=actor.user_id,t=time(),at=new Date(t).toISOString();
   await lock(q,member);
   const replay=(await q('SELECT * FROM oa_private.fixture_membership_checkouts WHERE member_id=$1 AND cart_revision=$2',[member,expected_revision])).rows[0];
   if(replay){if(replay.payment_source!==payment_source)fail('CONFLICT','Checkout source mismatch');if(replay.state==='cancelled')fail('CONFLICT','Test invoice cancelled');if(replay.state==='pending'&&payment_source==='fixture'&&+replay.expires_at<=t)fail('CONFLICT','Test invoice expired; update cart');return view(replay);}
   if(await cancelled(q,member))fail('CONFLICT','Future renewal cancelled; new enrollment requires review');
   const cart=(await q('SELECT revision,items FROM oa_private.fixture_member_carts WHERE member_id=$1 FOR UPDATE',[member])).rows[0];
   if(!cart||cart.revision!==expected_revision)fail('CONFLICT','Cart changed; refresh and review');
   const membership=cart.items.filter(item=>Array.isArray(item)&&typeof item[0]==='string'&&item[0].startsWith('membership_'));
   if((!separate&&cart.items.length!==1)||membership.length!==1||membership[0][1]!==1)fail('VALIDATION','Select exactly one membership in a separate test checkout');
   const plan=plans.get(membership[0][0].slice(11));
   if(!plan||!Number.isSafeInteger(plan.price_cents)||plan.price_cents<=0||!Number.isSafeInteger(plan.credits)||plan.credits<1)fail('VALIDATION','Invalid test plan');
   if((await q("SELECT 1 FROM oa_private.fixture_member_subscriptions WHERE member_id=$1 AND state='active' AND period_end>$2",[member,at])).rows.length)fail('CONFLICT','Current membership period still open');
   if((await q("SELECT 1 FROM oa_private.fixture_membership_checkouts WHERE member_id=$1 AND state='pending' AND (expires_at>$2 OR payment_source='stripe_test')",[member,at])).rows.length)fail('CONFLICT','Existing test invoice pending');
   if((await q("SELECT 1 FROM oa_private.fixture_member_test_purchases WHERE member_id=$1 AND state='pending' AND expires_at>$2",[member,at])).rows.length)fail('CONFLICT','Existing one-time test checkout pending');
   const previous=(await q("SELECT c.plan_code,c.state,c.payment_source,g.status AS grant_status FROM oa_private.fixture_membership_checkouts c JOIN oa_private.fixture_member_grants g ON g.id=c.grant_id AND g.member_id=c.member_id WHERE c.member_id=$1 AND c.state IN ('paid','refunded') ORDER BY c.period_end DESC LIMIT 1",[member])).rows[0];
   if(previous&&(payment_source==='stripe_test'||previous.payment_source==='stripe_test'))fail('CONFLICT','Provider renewal requires its bound subscription');
   if(previous?.state==='refunded'||previous?.grant_status==='review')fail('CONFLICT','Refunded membership requires review');
   if(previous&&previous.plan_code!==plan.code)fail('CONFLICT','Plan change requires separate review');
   const row=(await q('INSERT INTO oa_private.fixture_membership_checkouts(member_id,cart_revision,invoice_ref,plan_code,amount_cents,credit_quantity,created_at,expires_at,payment_source) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *',[member,expected_revision,'in_fixture_'+randomBytes(16).toString('hex'),plan.code,plan.price_cents,plan.credits,at,new Date(t+30*60000).toISOString(),payment_source])).rows[0];
   return view(row);
  });
 }
 // Server-only reconciliation. No browser route can generate a paid event.
 async function reconcile({rawBody,signature}={}){
  if(typeof rawBody!=='string'||Buffer.byteLength(rawBody,'utf8')>16384)fail('VALIDATION','Invalid test invoice event');
  let event;
  try{event=parseVerifiedStripeEvent(rawBody,signature,secret,Math.floor(time()/1000));}catch{fail('VALIDATION','Invalid test invoice signature');}
  const inv=event.data.object;
  if(event.livemode!==false||event.type!=='invoice.paid'||!/^evt_fixture_[a-f0-9]{32}$/.test(event.id)||inv.object!=='invoice'||!/^in_fixture_[a-f0-9]{32}$/.test(inv.id??'')||inv.status!=='paid'||inv.paid!==true||inv.currency!=='usd'||!Number.isSafeInteger(inv.amount_paid)||inv.amount_paid<=0||inv.amount_due!==inv.amount_paid)fail('VALIDATION','Unverified test invoice');
  const fingerprint=createHash('sha256').update(JSON.stringify([event.type,inv.id,inv.amount_paid,inv.currency])).digest('hex');
  return transaction(async({query:q})=>{
   const initial=(await q('SELECT member_id FROM oa_private.fixture_membership_checkouts WHERE invoice_ref=$1',[inv.id])).rows[0];
   if(!initial)fail('NOT_FOUND','Test invoice unavailable');
   await lock(q,initial.member_id);
   const order=(await q('SELECT * FROM oa_private.fixture_membership_checkouts WHERE invoice_ref=$1 FOR UPDATE',[inv.id])).rows[0];
   if(order.payment_source!=='fixture')fail('CONFLICT','Provider-bound invoice requires provider reconciliation');
   if(order.state==='cancelled')fail('CONFLICT','Cancelled test invoice cannot activate membership');
   if(order.amount_cents!==inv.amount_paid)fail('CONFLICT','Test invoice amount mismatch');
   const replay=(await q('SELECT * FROM oa_private.fixture_membership_payment_events WHERE event_id=$1',[event.id])).rows[0];
   if(replay){if(replay.checkout_id!==order.id||replay.fingerprint!==fingerprint)fail('CONFLICT','Payment event identity mismatch');return view(order);}
   const t=time(),at=new Date(t).toISOString();
   let result=order;
   if(order.state==='pending'){
    if(await cancelled(q,order.member_id))fail('CONFLICT','Future renewal cancelled');
    if(+order.expires_at<=t)fail('CONFLICT','Test invoice expired');
    if((await q("SELECT 1 FROM oa_private.fixture_member_subscriptions WHERE member_id=$1 AND state='active' AND period_end>$2",[order.member_id,at])).rows.length)fail('CONFLICT','Current membership period still open');
    const previous=(await q("SELECT subscription_id,plan_code,state,grant_id FROM oa_private.fixture_membership_checkouts WHERE member_id=$1 AND state IN ('paid','refunded') ORDER BY period_end DESC LIMIT 1",[order.member_id])).rows[0];
    if(previous?.state==='refunded')fail('CONFLICT','Refunded membership requires review');
    if(previous&&previous.plan_code!==order.plan_code)fail('CONFLICT','Plan change requires separate review');
    if(!mayGrantMembershipCredit({eventType:event.type,invoicePaid:true,subscriptionActive:true,periodKey:order.id,alreadyGranted:false}))fail('CONFLICT','Test credit grant not allowed');
    const end=nextMonth(t);
    let subscription;
    if(previous){
     subscription=(await q("UPDATE oa_private.fixture_member_subscriptions s SET period_start=$3,period_end=$4,state='active',payment_verified=true WHERE member_id=$1 AND id=$2 AND plan_code=$5 AND period_end<=$3 AND (state='active' OR (state='past_due' AND EXISTS(SELECT 1 FROM oa_private.fixture_membership_payment_failures f WHERE f.subscription_id=s.id AND f.applied=true AND f.failed_at>=s.period_end) AND EXISTS(SELECT 1 FROM oa_private.fixture_member_grants g WHERE g.id=$6 AND g.member_id=s.member_id AND g.status='paid'))) RETURNING id",[order.member_id,previous.subscription_id,at,end,order.plan_code,previous.grant_id])).rows[0];
     if(!subscription)fail('CONFLICT','Prior membership requires review');
    }else{
     subscription=(await q("INSERT INTO oa_private.fixture_member_subscriptions(member_id,plan_code,state,payment_verified,period_start,period_end) VALUES($1,$2,'active',true,$3,$4) RETURNING id",[order.member_id,order.plan_code,at,end])).rows[0];
    }
    const grant=(await q("INSERT INTO oa_private.fixture_member_grants(member_id,subscription_id,quantity,status,valid_from,expires_at) VALUES($1,$2,$3,'paid',$4,$5) RETURNING id",[order.member_id,subscription.id,order.credit_quantity,at,new Date(t+90*day).toISOString()])).rows[0];
    result=(await q("UPDATE oa_private.fixture_membership_checkouts SET state='paid',subscription_id=$2,grant_id=$3,period_start=$4,period_end=$5 WHERE id=$1 RETURNING *",[order.id,subscription.id,grant.id,at,end])).rows[0];
    await postCommerceSettlement(q,{kind:'membership',order:result,at});
    await q("UPDATE oa_private.fixture_member_carts SET items=(SELECT COALESCE(jsonb_agg(item ORDER BY ord),'[]'::jsonb) FROM jsonb_array_elements(items) WITH ORDINALITY AS x(item,ord) WHERE item->>0<>$3),revision=revision+1 WHERE member_id=$1 AND revision=$2",[order.member_id,order.cart_revision,'membership_'+order.plan_code]);
   }
   await q('INSERT INTO oa_private.fixture_membership_payment_events(event_id,checkout_id,fingerprint,recorded_at) VALUES($1,$2,$3,$4)',[event.id,order.id,fingerprint,at]);
   return view(result);
  });
 }
 // Signed full-refund fixture only. No provider-side refund is initiated.
 async function reconcileRefund({rawBody,signature}={}){
  if(typeof rawBody!=='string'||Buffer.byteLength(rawBody,'utf8')>16384)fail('VALIDATION','Invalid test refund event');
  let event;
  try{event=parseVerifiedStripeEvent(rawBody,signature,secret,Math.floor(time()/1000));}catch{fail('VALIDATION','Invalid test refund signature');}
  const c=event.data.object;
  if(event.livemode!==false||event.type!=='charge.refunded'||!/^evt_fixture_[a-f0-9]{32}$/.test(event.id)||c.object!=='charge'||!/^in_fixture_[a-f0-9]{32}$/.test(c.invoice??'')||!/^re_fixture_[a-f0-9]{32}$/.test(c.refund_id??'')||c.refunded!==true||c.currency!=='usd'||!Number.isSafeInteger(c.amount_refunded)||c.amount_refunded<=0||c.amount!==c.amount_refunded)fail('VALIDATION','Only verified full synthetic refunds are supported');
  const fingerprint=createHash('sha256').update(JSON.stringify([event.type,c.invoice,c.refund_id,c.amount_refunded,c.currency])).digest('hex');
  return transaction(async({query:q})=>{
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['oa-refund:'+c.refund_id]);
   const initial=(await q('SELECT member_id FROM oa_private.fixture_membership_checkouts WHERE invoice_ref=$1',[c.invoice])).rows[0];
   if(!initial)fail('NOT_FOUND','Test invoice unavailable');
   await lock(q,initial.member_id);
   const order=(await q('SELECT * FROM oa_private.fixture_membership_checkouts WHERE invoice_ref=$1 FOR UPDATE',[c.invoice])).rows[0];
   if(order.payment_source!=='fixture')fail('CONFLICT','Provider-bound refund requires provider reconciliation');
   if(order.amount_cents!==c.amount_refunded||!['paid','refunded'].includes(order.state))fail('CONFLICT','Refund does not match paid test invoice');
   const replay=(await q('SELECT * FROM oa_private.fixture_membership_payment_events WHERE event_id=$1',[event.id])).rows[0];
   if(replay&&(replay.checkout_id!==order.id||replay.fingerprint!==fingerprint))fail('CONFLICT','Payment event identity mismatch');
   if((await q('SELECT 1 FROM oa_private.fixture_membership_incremental_refunds WHERE checkout_id=$1 OR refund_ref=$2',[order.id,c.refund_id])).rows.length||(await q('SELECT 1 FROM oa_private.fixture_test_purchase_refunds WHERE refund_ref=$1',[c.refund_id])).rows.length)fail('CONFLICT','Incremental refund history requires incremental reconciliation');
   const existing=(await q('SELECT * FROM oa_private.fixture_membership_refunds WHERE checkout_id=$1',[order.id])).rows[0];
   if(existing&&(existing.refund_ref!==c.refund_id||existing.amount_cents!==c.amount_refunded))fail('CONFLICT','Different refund already recorded');
   const at=new Date(time()).toISOString();
   if(!replay)await q('INSERT INTO oa_private.fixture_membership_payment_events(event_id,checkout_id,fingerprint,recorded_at) VALUES($1,$2,$3,$4)',[event.id,order.id,fingerprint,at]);
   if(existing)return {checkout_id:order.id,state:'refunded',consumed_credits:existing.consumed_credits,requires_review:existing.consumed_credits>0,mode:'synthetic_test'};
   if(order.state!=='paid')fail('CONFLICT','Paid invoice required');
   const consumed=(await q("SELECT count(*)::int AS n FROM oa_private.fixture_member_redemptions WHERE member_id=$1 AND grant_id=$2 AND status='confirmed'",[order.member_id,order.grant_id])).rows[0].n;
   const changed=(await q("UPDATE oa_private.fixture_member_grants SET status='refunded' WHERE id=$1 AND member_id=$2 AND status='paid' RETURNING id",[order.grant_id,order.member_id])).rows[0];
   if(!changed)fail('CONFLICT','Paid grant unavailable');
   await q("UPDATE oa_private.fixture_membership_checkouts SET state='refunded' WHERE id=$1",[order.id]);
   await markCommerceFullyRefunded(q,{kind:'membership',order});
   // Historical refund must not suspend a subsequently renewed paid period.
   await q("UPDATE oa_private.fixture_member_subscriptions SET state='past_due',payment_verified=false WHERE member_id=$1 AND id=$2 AND period_start=$3 AND period_end=$4",[order.member_id,order.subscription_id,order.period_start,order.period_end]);
   await q('INSERT INTO oa_private.fixture_membership_refunds(checkout_id,event_id,refund_ref,amount_cents,consumed_credits,refunded_at) VALUES($1,$2,$3,$4,$5,$6)',[order.id,event.id,c.refund_id,c.amount_refunded,consumed,at]);
   return {checkout_id:order.id,state:'refunded',consumed_credits:consumed,requires_review:consumed>0,mode:'synthetic_test'};
  });
 }
 // Own-account cancellation stops future simulated renewals. The already paid period and grant history are unchanged.
 async function cancel(actor,{subscription_id}={}){
  if(actor?.localMember!==true||actor.organization_id!==syntheticIds.org||!uuid.test(actor.user_id??''))fail('FORBIDDEN','Registered demo member required');
  if(!uuid.test(subscription_id??''))fail('VALIDATION','Invalid subscription');
  return transaction(async({query:q})=>{
   await lock(q,actor.user_id);
   const s=(await q("SELECT s.id,s.period_end FROM oa_private.fixture_member_subscriptions s WHERE s.member_id=$1 AND s.id=$2 AND EXISTS(SELECT 1 FROM oa_private.fixture_membership_checkouts c WHERE c.member_id=s.member_id AND c.subscription_id=s.id AND c.state IN ('paid','refunded'))",[actor.user_id,subscription_id])).rows[0];
   if(!s)fail('NOT_FOUND','Own paid test subscription unavailable');
   if((await q("SELECT 1 FROM oa_private.fixture_membership_checkouts WHERE subscription_id=$1 AND payment_source='stripe_test'",[s.id])).rows.length)fail('CONFLICT','Provider subscription cancellation requires verified provider handling');
   const existing=(await q('SELECT subscription_id,requested_at,effective_at FROM oa_private.fixture_membership_cancellations WHERE subscription_id=$1',[s.id])).rows[0];
   if(existing)return {...existing,mode:'synthetic_test'};
   const t=time(),at=new Date(t).toISOString();
   const row=(await q('INSERT INTO oa_private.fixture_membership_cancellations(subscription_id,member_id,requested_at,effective_at) VALUES($1,$2,$3,$4) RETURNING subscription_id,requested_at,effective_at',[s.id,actor.user_id,at,new Date(Math.max(t,+s.period_end)).toISOString()])).rows[0];
   await q("UPDATE oa_private.fixture_membership_checkouts SET state='cancelled' WHERE member_id=$1 AND state='pending'",[actor.user_id]);
   return {...row,mode:'synthetic_test'};
  });
 }
 // Signed fixture payment failure cannot grant credits. Stale failure after settlement is retained without downgrading.
 async function reconcileFailed({rawBody,signature}={}){
  if(typeof rawBody!=='string'||Buffer.byteLength(rawBody,'utf8')>16384)fail('VALIDATION','Invalid test invoice failure');
  let event;
  try{event=parseVerifiedStripeEvent(rawBody,signature,secret,Math.floor(time()/1000));}catch{fail('VALIDATION','Invalid test invoice signature');}
  const inv=event.data.object;
  if(event.livemode!==false||event.type!=='invoice.payment_failed'||!/^evt_fixture_[a-f0-9]{32}$/.test(event.id)||inv.object!=='invoice'||!/^in_fixture_[a-f0-9]{32}$/.test(inv.id??'')||inv.status!=='open'||inv.paid!==false||inv.currency!=='usd'||inv.amount_paid!==0||!Number.isSafeInteger(inv.amount_due)||inv.amount_due<=0)fail('VALIDATION','Unverified test invoice failure');
  const fingerprint=createHash('sha256').update(JSON.stringify([event.type,inv.id,inv.amount_due,inv.currency])).digest('hex');
  return transaction(async({query:q})=>{
   const initial=(await q('SELECT member_id FROM oa_private.fixture_membership_checkouts WHERE invoice_ref=$1',[inv.id])).rows[0];
   if(!initial)fail('NOT_FOUND','Test invoice unavailable');
   await lock(q,initial.member_id);
   const order=(await q('SELECT * FROM oa_private.fixture_membership_checkouts WHERE invoice_ref=$1 FOR UPDATE',[inv.id])).rows[0];
   if(order.payment_source!=='fixture')fail('CONFLICT','Provider-bound failure requires provider reconciliation');
   if(order.amount_cents!==inv.amount_due)fail('CONFLICT','Test invoice amount mismatch');
   const replay=(await q('SELECT * FROM oa_private.fixture_membership_payment_events WHERE event_id=$1',[event.id])).rows[0];
   if(replay){
    if(replay.checkout_id!==order.id||replay.fingerprint!==fingerprint)fail('CONFLICT','Payment event identity mismatch');
    const f=(await q('SELECT applied FROM oa_private.fixture_membership_payment_failures WHERE event_id=$1',[event.id])).rows[0];
    if(!f)fail('CONFLICT','Missing test failure evidence');return {checkout_id:order.id,applied:f.applied,state:order.state,mode:'synthetic_test'};
   }
   const t=time(),at=new Date(t).toISOString();let sub=null,applied=false;
   if(order.state==='pending'&&+order.expires_at>t&&!await cancelled(q,order.member_id)){
    const prior=(await q("SELECT c.subscription_id,c.period_end FROM oa_private.fixture_membership_checkouts c JOIN oa_private.fixture_member_grants g ON g.id=c.grant_id AND g.member_id=c.member_id WHERE c.member_id=$1 AND c.state='paid' AND g.status='paid' ORDER BY c.period_end DESC LIMIT 1",[order.member_id])).rows[0];
    if(prior&&+prior.period_end<=+order.created_at){
     const changed=(await q("UPDATE oa_private.fixture_member_subscriptions SET state='past_due',payment_verified=false WHERE id=$1 AND member_id=$2 AND period_end=$3 AND state IN ('active','past_due') RETURNING id",[prior.subscription_id,order.member_id,prior.period_end])).rows[0];
     if(changed){sub=changed.id;applied=true;}
    }
   }
   await q('INSERT INTO oa_private.fixture_membership_payment_events(event_id,checkout_id,fingerprint,recorded_at) VALUES($1,$2,$3,$4)',[event.id,order.id,fingerprint,at]);
   await q('INSERT INTO oa_private.fixture_membership_payment_failures(event_id,checkout_id,subscription_id,applied,failed_at) VALUES($1,$2,$3,$4,$5)',[event.id,order.id,sub,applied,at]);
   return {checkout_id:order.id,applied,state:order.state,mode:'synthetic_test'};
  });
 }
 return Object.freeze({reserve,reconcile,reconcileRefund,reconcileFailed,cancel,...createLocalMembershipLedger({db,now})});
}
