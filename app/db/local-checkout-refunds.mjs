// Disposable incremental refund reconciliation, never a provider refund initiation.
import {createHash} from 'node:crypto';
import {isDisposablePostgres} from './local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from '../lib/postgres-transaction-runner.mjs';
import {parseVerifiedStripeEvent} from '../lib/webhook-signature.mjs';
import {BusinessError} from '../lib/business-api.mjs';
import {syntheticIds} from '../lib/synthetic-business-store.mjs';
import {markCommerceFullyRefunded} from './local-commerce-posting.mjs';
const fail=(code,message)=>{throw new BusinessError(code,message);};
const safeCents=n=>Number.isSafeInteger(n)&&n>0&&n<=99999999;
const mapping={
 membership:{orders:'fixture_membership_checkouts',events:'fixture_membership_payment_events',refunds:'fixture_membership_incremental_refunds',reference:'invoice_ref',foreign:'checkout_id'},
 purchase:{orders:'fixture_member_test_purchases',events:'fixture_test_purchase_events',refunds:'fixture_test_purchase_refunds',reference:'checkout_ref',foreign:'purchase_id'}
};
export function createLocalCheckoutRefunds({db,secret,now=()=>Date.now()}={}){
 if(!isDisposablePostgres(db)||typeof secret!=='string'||!/^fixture_[a-f0-9]{64}$/.test(secret)||typeof now!=='function')throw TypeError('Explicit disposable refund configuration required');
 const tx=createPostgresTransactionRunner({pool:db.pool});
 async function reconcile({rawBody,signature,ownerAction=null}={}){
  if(typeof rawBody!=='string'||Buffer.byteLength(rawBody,'utf8')>16384)fail('VALIDATION','Invalid test refund event');
  let event;
  try{event=parseVerifiedStripeEvent(rawBody,signature,secret,Math.floor(now()/1000));}catch{fail('VALIDATION','Invalid test refund signature');}
  const r=event.data.object;
  if(event.livemode!==false||event.type!=='refund.updated'||r.object!=='refund'||r.status!=='succeeded'||!/^re_fixture_[a-f0-9]{32}$/.test(r.id??'')||r.currency!=='usd'||!safeCents(r.amount))fail('VALIDATION','Verified succeeded synthetic refund required');
  const kind=/^in_fixture_[a-f0-9]{32}$/.test(r.invoice??'')&&r.checkout_session===undefined&&/^evt_fixture_[a-f0-9]{32}$/.test(event.id)?'membership':
   /^cs_test_fixture_[a-f0-9]{32}$/.test(r.checkout_session??'')&&r.invoice===undefined&&/^evt_fixture[a-f0-9]{32}$/.test(event.id)?'purchase':null;
  if(!kind)fail('VALIDATION','Invalid synthetic refund reference');
  if(ownerAction!==null&&(ownerAction.actor_id!==syntheticIds.owner||!['customer_request','test_correction','stock_unavailable'].includes(ownerAction.reason)||!Number.isSafeInteger(ownerAction.expected_refunded_cents)||ownerAction.expected_refunded_cents<0))fail('VALIDATION','Invalid fixture owner refund evidence');
  const m=mapping[kind],reference=kind==='membership'?r.invoice:r.checkout_session;
  const fingerprint=createHash('sha256').update(JSON.stringify([event.type,r.id,kind,reference,r.amount,r.currency])).digest('hex');
  return tx(async({query:q})=>{
   // Namespaced refund identity across both disposable purchase categories.
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['oa-refund:'+r.id]);
   const initial=(await q('SELECT member_id FROM oa_private.'+m.orders+' WHERE '+m.reference+'=$1',[reference])).rows[0];
   if(!initial)fail('NOT_FOUND','Test order unavailable');
   await q('SELECT id FROM oa_private.fixture_member_accounts WHERE id=$1 FOR UPDATE',[initial.member_id]);
   const order=(await q('SELECT * FROM oa_private.'+m.orders+' WHERE '+m.reference+'=$1 FOR UPDATE',[reference])).rows[0];
   if(kind==='membership'&&order.payment_source!=='fixture')fail('CONFLICT','Provider-bound refund requires provider reconciliation');
   if(!['paid','refunded'].includes(order.state))fail('CONFLICT','Paid test order required');
   const prior=(await q('SELECT '+m.foreign+' AS order_id,fingerprint FROM oa_private.'+m.events+' WHERE event_id=$1',[event.id])).rows[0];
   if(prior&&(prior.order_id!==order.id||prior.fingerprint!==fingerprint))fail('CONFLICT','Refund event identity mismatch');
   const other=mapping[kind==='membership'?'purchase':'membership'];
   if((await q('SELECT 1 FROM oa_private.'+other.refunds+' WHERE refund_ref=$1',[r.id])).rows.length)fail('CONFLICT','Refund identity belongs to another order type');
   if(kind==='membership'&&(await q('SELECT 1 FROM oa_private.fixture_membership_refunds WHERE checkout_id=$1 OR refund_ref=$2',[order.id,r.id])).rows.length)fail('CONFLICT','Legacy full refund already recorded');
   if(kind==='purchase'&&(await q('SELECT 1 FROM oa_private.fixture_membership_refunds WHERE refund_ref=$1',[r.id])).rows.length)fail('CONFLICT','Refund identity already recorded');
   const existing=(await q('SELECT '+m.foreign+' AS order_id,amount_cents FROM oa_private.'+m.refunds+' WHERE refund_ref=$1',[r.id])).rows[0];
   if(existing&&(existing.order_id!==order.id||existing.amount_cents!==r.amount))fail('CONFLICT','Refund identity mismatch');
   if(prior&&!existing)fail('CONFLICT','Inconsistent refund event history');
   const total=Number((await q('SELECT COALESCE(sum(amount_cents),0) AS amount FROM oa_private.'+m.refunds+' WHERE '+m.foreign+'=$1',[order.id])).rows[0].amount);
   if(!Number.isSafeInteger(total)||total<0||total>order.amount_cents)fail('INTERNAL','Invalid retained refund balance');
   if(ownerAction){
    const action=(await q('SELECT * FROM oa_private.fixture_owner_refund_actions WHERE refund_ref=$1',[r.id])).rows[0];
    if(existing&&(!action||action.order_id!==order.id||action.kind!==kind||action.actor_id!==ownerAction.actor_id||action.reason!==ownerAction.reason||action.expected_refunded_cents!==ownerAction.expected_refunded_cents||action.amount_cents!==r.amount))fail('CONFLICT','Owner refund action identity mismatch');
    if(!existing&&(action||total!==ownerAction.expected_refunded_cents))fail('CONFLICT','Refund balance changed; refresh and review');
   }
   const next=total+(existing?0:r.amount);
   if(next>order.amount_cents||(!existing&&order.state==='refunded'))fail('CONFLICT','Refund exceeds remaining paid balance');
   const at=new Date(now()).toISOString();
   if(!prior)await q('INSERT INTO oa_private.'+m.events+'(event_id,'+m.foreign+',fingerprint,recorded_at) VALUES($1,$2,$3,$4)',[event.id,order.id,fingerprint,at]);
   if(!existing){
    if(kind==='membership'){
     const consumed=(await q("SELECT count(*)::int AS n FROM oa_private.fixture_member_redemptions WHERE member_id=$1 AND grant_id=$2 AND status='confirmed'",[order.member_id,order.grant_id])).rows[0].n;
     await q('INSERT INTO oa_private.fixture_membership_incremental_refunds(refund_ref,checkout_id,event_id,amount_cents,consumed_credits,refunded_at) VALUES($1,$2,$3,$4,$5,$6)',[r.id,order.id,event.id,r.amount,consumed,at]);
     // Never invent a proportional service-entitlement forfeiture. Hold only the matching current period for review.
     await q("UPDATE oa_private.fixture_member_subscriptions SET state='past_due',payment_verified=false WHERE member_id=$1 AND id=$2 AND period_start=$3 AND period_end=$4",[order.member_id,order.subscription_id,order.period_start,order.period_end]);
     const changed=(await q("UPDATE oa_private.fixture_member_grants SET status=$3 WHERE id=$1 AND member_id=$2 AND status IN ('paid','review') RETURNING id",[order.grant_id,order.member_id,next===order.amount_cents?'refunded':'review'])).rows[0];
     if(!changed)fail('CONFLICT','Paid grant unavailable');
    }else await q('INSERT INTO oa_private.fixture_test_purchase_refunds(refund_ref,purchase_id,event_id,amount_cents,refunded_at) VALUES($1,$2,$3,$4,$5)',[r.id,order.id,event.id,r.amount,at]);
    if(next===order.amount_cents){await q("UPDATE oa_private."+m.orders+" SET state='refunded' WHERE id=$1",[order.id]);await markCommerceFullyRefunded(q,{kind,order});}
    if(ownerAction)await q('INSERT INTO oa_private.fixture_owner_refund_actions(refund_ref,order_id,kind,actor_id,reason,expected_refunded_cents,amount_cents,recorded_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[r.id,order.id,kind,ownerAction.actor_id,ownerAction.reason,ownerAction.expected_refunded_cents,r.amount,at]);
   }
   return {order_id:order.id,kind,refund_cents:next,net_cents:order.amount_cents-next,state:next===order.amount_cents?'refunded':'partially_refunded',requires_review:kind==='membership',mode:'synthetic_test'};
  });
 }
 return Object.freeze({reconcile});
}
