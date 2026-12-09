// Disposable provider integration contract. No public endpoint or actual credentials.
import {randomBytes,createHash} from 'node:crypto';
import {isDisposablePostgres} from './local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from '../lib/postgres-transaction-runner.mjs';
import {postCommerceSettlement} from './local-commerce-posting.mjs';
import {parseVerifiedStripeEvent} from '../lib/webhook-signature.mjs';
import {mayGrantMembershipCredit} from '../lib/stripe-events.mjs';
import {BusinessError} from '../lib/business-api.mjs';
import {syntheticIds} from '../lib/synthetic-business-store.mjs';
const fail=(code,message)=>{throw new BusinessError(code,message);};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const sessionId=/^cs_test_[A-Za-z0-9_]+$/,subId=/^sub_[A-Za-z0-9]+$/,invoiceId=/^in_[A-Za-z0-9]+$/;
const day=86400000,stamp=s=>new Date(s).toISOString(),digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const validCents=n=>Number.isSafeInteger(n)&&n>0&&n<=99999999;
const validTime=n=>Number.isSafeInteger(n)&&n>0&&n<4102444800;
const normalizeTime=n=>validTime(n)?n*1000:NaN;
function normalized(event){
 if(event.livemode!==false||event.api_version!=='2024-10-28.acacia'||!/^evt_[A-Za-z0-9]+$/.test(event.id)||event.account!==undefined)fail('VALIDATION','Expected pinned Stripe test account event');
 const o=event.data.object;
 if(event.type==='checkout.session.completed'){
  if(o.object!=='checkout.session'||!sessionId.test(o.id??'')||o.id.startsWith('cs_test_fixture_')||o.mode!=='subscription'||o.status!=='complete'||!subId.test(o.subscription??'')||o.currency!=='usd'||!validCents(o.amount_total))fail('VALIDATION','Invalid completed test subscription checkout');
  return {type:event.type,session:o.id,subscription:o.subscription,amount:o.amount_total};
 }
 if(event.type==='customer.subscription.deleted'){
  if(o.object!=='subscription'||!subId.test(o.id??'')||o.status!=='canceled'||!validTime(o.ended_at))fail('VALIDATION','Invalid test subscription deletion');
  return {type:event.type,subscription:o.id,ended:normalizeTime(o.ended_at)};
 }
 if(!['invoice.paid','invoice.payment_failed'].includes(event.type))fail('VALIDATION','Unsupported test event');
 const paid=event.type==='invoice.paid',line=o.lines?.data?.[0],start=normalizeTime(line?.period?.start),end=normalizeTime(line?.period?.end);
 // Only a single unprorated, fixed-price monthly subscription line; unsupported tax, credit or mixed invoices require review.
 if(o.object!=='invoice'||!invoiceId.test(o.id??'')||!subId.test(o.subscription??'')||o.currency!=='usd'||!validCents(o.amount_due)||o.total!==o.amount_due||o.collection_method!=='charge_automatically'||
 !['subscription_create','subscription_cycle'].includes(o.billing_reason)||o.lines?.has_more!==false||o.lines?.data?.length!==1||line?.type!=='subscription'||line.subscription!==o.subscription||line.proration!==false||line.quantity!==1||line.currency!=='usd'||line.amount!==o.amount_due||!(end-start>=27*day&&end-start<=32*day)||
 (paid?(o.status!=='paid'||o.paid!==true||o.paid_out_of_band!==false||o.amount_paid!==o.amount_due||o.amount_remaining!==0||!/^pi_[A-Za-z0-9]+$/.test(o.payment_intent??'')||!/^ch_[A-Za-z0-9]+$/.test(o.charge??'')):(o.status!=='open'||o.paid!==false||o.amount_paid!==0||o.amount_remaining!==o.amount_due)))fail('VALIDATION','Unsupported or unverified test invoice');
 return {type:event.type,subscription:o.subscription,invoice:o.id,amount:o.amount_due,start,end,reason:o.billing_reason};
}
export function createLocalStripeMembershipBridge({db,membershipPayment,createMembershipSession,webhookSecret,now=()=>Date.now()}={}){
 if(!isDisposablePostgres(db)||typeof membershipPayment?.reserve!=='function'||typeof createMembershipSession!=='function'||!/^whsec_[A-Za-z0-9]+$/.test(webhookSecret??'')||typeof now!=='function')throw TypeError('Explicit disposable Stripe bridge required');
 const tx=createPostgresTransactionRunner({pool:db.pool});
 const lock=async(q,member)=>{if((await q('SELECT id FROM oa_private.fixture_member_accounts WHERE id=$1 FOR UPDATE',[member])).rows.length!==1)fail('NOT_FOUND','Demo member unavailable');};
 async function start(actor,{expected_revision}={}){
  if(actor?.localMember!==true||actor.organization_id!==syntheticIds.org||!uuid.test(actor.user_id??''))fail('FORBIDDEN','Registered demo account required');
  const order=await membershipPayment.reserve(actor,{expected_revision,separate:true,payment_source:'stripe_test'});
  if(order.state!=='pending'||order.payment_source!=='stripe_test')fail('CONFLICT','Provider checkout already resolved');
  const session=await createMembershipSession({orderId:order.id,planCode:order.plan});
  let url;try{url=new URL(session?.url);}catch{fail('CONFLICT','Invalid provider checkout response');}
  if(!sessionId.test(session.id??'')||session.id.startsWith('cs_test_fixture_')||url.protocol!=='https:'||url.hostname!=='checkout.stripe.com'||url.username||url.password||url.port||url.pathname!=='/c/pay/'+session.id)fail('CONFLICT','Invalid provider checkout response');
  await tx(async({query:q})=>{
   await lock(q,actor.user_id);
   const current=(await q("SELECT id,state FROM oa_private.fixture_membership_checkouts WHERE id=$1 AND member_id=$2 AND payment_source='stripe_test' FOR UPDATE",[order.id,actor.user_id])).rows[0];
   if(!current||current.state!=='pending')fail('CONFLICT','Provider order changed');
   const prior=(await q('SELECT session_id FROM oa_private.fixture_stripe_membership_bindings WHERE checkout_id=$1',[order.id])).rows[0];
   if(prior&&prior.session_id!==session.id)fail('CONFLICT','Provider checkout identity changed');
   if(!prior)await q('INSERT INTO oa_private.fixture_stripe_membership_bindings(checkout_id,session_id,attached_at) VALUES($1,$2,$3)',[order.id,session.id,stamp(now())]);
  });
  return {order_id:order.id,session_id:session.id,url:session.url,mode:'stripe_test_contract'};
 }
 async function handle({rawBody,signature}={}){
  if(typeof rawBody!=='string'||Buffer.byteLength(rawBody,'utf8')>65536)fail('VALIDATION','Invalid provider event size');
  let event;try{event=parseVerifiedStripeEvent(rawBody,signature,webhookSecret,Math.floor(now()/1000));}catch{fail('VALIDATION','Invalid provider signature');}
  const data=normalized(event),fingerprint=digest(data);
  return tx(async({query:q})=>{
   const bySession=data.type==='checkout.session.completed';
   const column=bySession?'session_id':'provider_subscription';
   const ref=bySession?data.session:data.subscription;
   const initial=(await q('SELECT b.checkout_id,c.member_id FROM oa_private.fixture_stripe_membership_bindings b JOIN oa_private.fixture_membership_checkouts c ON c.id=b.checkout_id WHERE b.'+column+'=$1',[ref])).rows[0];
   if(!initial)fail('NOT_FOUND','Provider binding unavailable; retry after checkout correlation');
   await lock(q,initial.member_id);
   const binding=(await q('SELECT * FROM oa_private.fixture_stripe_membership_bindings WHERE checkout_id=$1 FOR UPDATE',[initial.checkout_id])).rows[0];
   const first=(await q("SELECT * FROM oa_private.fixture_membership_checkouts WHERE id=$1 AND payment_source='stripe_test' FOR UPDATE",[binding.checkout_id])).rows[0];
   if(!first||binding[column]!==ref)fail('CONFLICT','Provider binding changed');
   const replay=(await q('SELECT * FROM oa_private.fixture_stripe_membership_events WHERE event_id=$1',[event.id])).rows[0];
   if(replay){if(replay.binding_id!==binding.checkout_id||replay.fingerprint!==fingerprint)fail('CONFLICT','Provider event identity mismatch');return {result:replay.result,invoice_id:replay.invoice_id,mode:'stripe_test_contract'};}
   const at=now();let result,invoice=null;
   if(bySession){
    if(first.amount_cents!==data.amount||binding.provider_subscription&&binding.provider_subscription!==data.subscription)fail('CONFLICT','Provider subscription mismatch');
    if(!binding.provider_subscription)await q('UPDATE oa_private.fixture_stripe_membership_bindings SET provider_subscription=$2 WHERE checkout_id=$1',[binding.checkout_id,data.subscription]);
    result='bound';
   }else if(data.type==='customer.subscription.deleted'){
    if(data.ended>at+300000)fail('VALIDATION','Future subscription deletion');
    if(!binding.cancelled_at){
     await q('UPDATE oa_private.fixture_stripe_membership_bindings SET cancelled_at=$2 WHERE checkout_id=$1',[binding.checkout_id,stamp(data.ended)]);
     const sub=(await q("SELECT subscription_id FROM oa_private.fixture_membership_checkouts WHERE id=$1",[first.id])).rows[0].subscription_id;
     if(sub)await q("UPDATE oa_private.fixture_member_subscriptions SET state='canceled' WHERE id=$1 AND member_id=$2",[sub,first.member_id]);
     await q("UPDATE oa_private.fixture_membership_checkouts SET state='cancelled' WHERE member_id=$1 AND payment_source='stripe_test' AND state='pending'",[first.member_id]);
    }
    result='cancelled';
   }else{
    invoice=data.invoice;
    if(data.amount!==first.amount_cents||data.start>at+300000)fail('CONFLICT','Provider invoice amount or period mismatch');
    const known=(await q('SELECT * FROM oa_private.fixture_stripe_membership_invoices WHERE invoice_id=$1',[invoice])).rows[0];
    if(known&&(known.binding_id!==binding.checkout_id||+known.period_start!==data.start||+known.period_end!==data.end))fail('CONFLICT','Provider invoice identity mismatch');
    let order=known?(await q('SELECT * FROM oa_private.fixture_membership_checkouts WHERE id=$1 FOR UPDATE',[known.checkout_id])).rows[0]:null;
    if(order&&['paid','refunded'].includes(order.state)){result=data.type==='invoice.paid'?'paid':'ignored';}
    else{
     if(binding.cancelled_at||first.state==='cancelled'||order?.state==='cancelled')fail('CONFLICT','Cancelled provider subscription requires financial review');
     const previous=(await q("SELECT c.*,g.status AS grant_status FROM oa_private.fixture_membership_checkouts c JOIN oa_private.fixture_stripe_membership_invoices i ON i.checkout_id=c.id JOIN oa_private.fixture_member_grants g ON g.id=c.grant_id AND g.member_id=c.member_id WHERE i.binding_id=$1 AND c.state IN ('paid','refunded') ORDER BY c.period_end DESC LIMIT 1",[binding.checkout_id])).rows[0];
     if(previous&&(previous.state==='refunded'||previous.grant_status!=='paid'||data.reason!=='subscription_cycle'||+previous.period_end!==data.start))fail('CONFLICT','Provider renewal period requires review');
     if(!previous&&(data.reason!=='subscription_create'||first.state!=='pending'||data.start<+first.created_at-300000))fail('CONFLICT','Initial provider period requires review');
     if(!order){
      if((await q('SELECT 1 FROM oa_private.fixture_stripe_membership_invoices WHERE binding_id=$1 AND period_start=$2',[binding.checkout_id,stamp(data.start)])).rows.length)fail('CONFLICT','Provider period already has an invoice');
      if(!previous)order=first;
      else order=(await q("INSERT INTO oa_private.fixture_membership_checkouts(member_id,cart_revision,payment_source,invoice_ref,plan_code,amount_cents,credit_quantity,created_at,expires_at) VALUES($1,NULL,'stripe_test',$2,$3,$4,$5,$6,$7) RETURNING *",[first.member_id,'in_fixture_'+randomBytes(16).toString('hex'),first.plan_code,first.amount_cents,first.credit_quantity,stamp(at),stamp(at+30*60000)])).rows[0];
      await q('INSERT INTO oa_private.fixture_stripe_membership_invoices(invoice_id,binding_id,checkout_id,period_start,period_end) VALUES($1,$2,$3,$4,$5)',[invoice,binding.checkout_id,order.id,stamp(data.start),stamp(data.end)]);
     }
     if(data.type==='invoice.payment_failed'){
      if(previous)await q("UPDATE oa_private.fixture_member_subscriptions SET state='past_due',payment_verified=false WHERE id=$1 AND member_id=$2 AND period_end=$3 AND state IN ('active','past_due')",[previous.subscription_id,first.member_id,stamp(data.start)]);
      result='failed';
     }else{
      if(!mayGrantMembershipCredit({eventType:'invoice.paid',invoicePaid:true,subscriptionActive:true,periodKey:invoice,alreadyGranted:false}))fail('CONFLICT','Provider credit grant disallowed');
      let sub;
      if(previous){
       sub=(await q("UPDATE oa_private.fixture_member_subscriptions SET period_start=$3,period_end=$4,state='active',payment_verified=true WHERE id=$1 AND member_id=$2 AND period_end=$3 AND state IN ('active','past_due') RETURNING id",[previous.subscription_id,first.member_id,stamp(data.start),stamp(data.end)])).rows[0];
      }else{
       if((await q('SELECT 1 FROM oa_private.fixture_member_subscriptions WHERE member_id=$1',[first.member_id])).rows.length)fail('CONFLICT','Existing subscription requires review');
       sub=(await q("INSERT INTO oa_private.fixture_member_subscriptions(member_id,plan_code,state,payment_verified,period_start,period_end) VALUES($1,$2,'active',true,$3,$4) RETURNING id",[first.member_id,first.plan_code,stamp(data.start),stamp(data.end)])).rows[0];
      }
      if(!sub)fail('CONFLICT','Provider subscription period changed');
      const grant=(await q("INSERT INTO oa_private.fixture_member_grants(member_id,subscription_id,quantity,status,valid_from,expires_at) VALUES($1,$2,$3,'paid',$4,$5) RETURNING id",[first.member_id,sub.id,first.credit_quantity,stamp(data.start),stamp(data.start+90*day)])).rows[0];
      const settled=(await q("UPDATE oa_private.fixture_membership_checkouts SET state='paid',subscription_id=$2,grant_id=$3,period_start=$4,period_end=$5 WHERE id=$1 RETURNING *",[order.id,sub.id,grant.id,stamp(data.start),stamp(data.end)])).rows[0];
      await postCommerceSettlement(q,{kind:'membership',order:settled,at:stamp(at)});
      if(order.cart_revision!==null)await q("UPDATE oa_private.fixture_member_carts SET items=(SELECT COALESCE(jsonb_agg(item ORDER BY ord),'[]'::jsonb) FROM jsonb_array_elements(items) WITH ORDINALITY AS x(item,ord) WHERE item->>0<>$3),revision=revision+1 WHERE member_id=$1 AND revision=$2",[first.member_id,order.cart_revision,'membership_'+first.plan_code]);
      result='paid';
     }
    }
   }
   await q('INSERT INTO oa_private.fixture_stripe_membership_events(event_id,binding_id,invoice_id,fingerprint,result,recorded_at) VALUES($1,$2,$3,$4,$5,$6)',[event.id,binding.checkout_id,invoice,fingerprint,result,stamp(at)]);
   return {result,invoice_id:invoice,mode:'stripe_test_contract'};
  });
 }
 return Object.freeze({start,handle});
}
