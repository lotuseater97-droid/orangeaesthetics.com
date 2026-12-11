// Protected read-only dashboard over canonical, clinic-scoped Neon history views.
import {BusinessError} from './business-api.mjs';
import {createPostgresTransactionRunner} from './postgres-transaction-runner.mjs';
import {membershipOverview} from './membership-operations.mjs';
import {projectRecordedGrant} from './benefit-history.mjs';
import {projectCart,validateCartCommand,nextCartSelections} from './member-cart-policy.mjs';
import {guestProofHash} from './guest-retail-policy.mjs';
import {manualInvoiceReviewLockKey} from './business-register-policy.mjs';
import {membershipPeriodLockKey} from './hosted-membership-periods.mjs';
import {projectMemberOrderHistory} from './hosted-member-order-evidence.mjs';
import {timingSafeEqual} from 'node:crypto';
import {readFileSync} from 'node:fs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,message)=>{throw new BusinessError(code,message);};
const iso=v=>v instanceof Date?v.toISOString():v;
const cents=v=>{if(typeof v==='string'&&/^(0|[1-9]\d*)$/.test(v))v=Number(v);if(!Number.isSafeInteger(v)||v<0)throw Error('Invalid recorded amount');return v;};
const names={wellness:'Wellness',performance:'Performance',elite:'Elite'};
const plans=JSON.parse(readFileSync(new URL('../catalog.json',import.meta.url),'utf8')).memberships.map(({code,price_cents,credits,discount_percent})=>Object.freeze({code,name:names[code],price_cents,credits,discount_percent}));
const viewQueries=Object.freeze({
 subscriptions:'SELECT id,member_id,plan_code,state,period_start,period_end,created_at FROM oa_private.history_subscriptions WHERE organization_id=$1 AND member_id=$2 ORDER BY created_at DESC,id LIMIT 51',
 grants:'SELECT id,membership_id,order_item_id,catalog_name,catalog_kind,plan_code,quantity,valid_from,expires_at,completed_quantity,reversed_quantity,source_review,payment_state FROM oa_private.history_grants WHERE organization_id=$1 AND member_id=$2 ORDER BY expires_at NULLS LAST,id LIMIT 51',
 redemptions:'SELECT id,grant_id,quantity,status,redeemed_at FROM oa_private.history_redemptions WHERE organization_id=$1 AND member_id=$2 ORDER BY redeemed_at DESC,id LIMIT 51',
 orders:'SELECT id,status,currency,total_cents,created_at,payment_event_recorded,line_count,lines FROM oa_private.history_orders WHERE organization_id=$1 AND member_id=$2 ORDER BY created_at DESC,id LIMIT 51',
 appointments:'SELECT id,service_code,requested_at,status,starts_at,ends_at FROM oa_private.history_appointments WHERE organization_id=$1 AND member_id=$2 ORDER BY requested_at DESC,id LIMIT 51',
 invoices:'SELECT id,status,total_cents,balance_cents,currency,created_at FROM oa_private.history_invoices WHERE organization_id=$1 AND member_id=$2 ORDER BY created_at DESC,id LIMIT 51',
 receipts:'SELECT id,invoice_id,amount_cents,status,created_at FROM oa_private.history_receipts WHERE organization_id=$1 AND member_id=$2 ORDER BY created_at DESC,id LIMIT 51'
});
export function createHostedMemberHistory({pool,organizationId,now=Date.now,allowSyntheticMemberCart=false,allowSyntheticGuestRetail=false,allowSyntheticGuestOrders=false,allowSyntheticMembershipPeriods=false,allowSyntheticMemberOrders=false}={}){
 if(typeof allowSyntheticMemberOrders!=='boolean'||allowSyntheticMemberOrders&&!allowSyntheticMemberCart)throw TypeError('Registered order history requires explicit cart review');
 if(typeof allowSyntheticMembershipPeriods!=='boolean')throw TypeError('Explicit membership period review flag required');
 if(typeof allowSyntheticGuestOrders!=='boolean'||allowSyntheticGuestOrders&&!allowSyntheticGuestRetail)throw TypeError('Explicit paid guest history review requires guest draft review');
 if(typeof allowSyntheticGuestRetail!=='boolean')throw TypeError('Explicit guest history review flag required');
 if(typeof allowSyntheticMemberCart!=='boolean')throw TypeError('Explicit draft cart review flag required');
 const org=organizationId;
 if(typeof org!=='string'||!uuid.test(org)||typeof pool?.query!=='function'||typeof pool?.connect!=='function'||typeof now!=='function')throw TypeError('Dedicated member history database required');
 const tx=createPostgresTransactionRunner({pool,repeatableRead:true}),cartTx=createPostgresTransactionRunner({pool});
 function scoped(actor,role){if(actor?.role!==role||actor.active!==true||actor.organization_id!==org||!uuid.test(actor.user_id??''))fail('FORBIDDEN','Verified scoped identity required');return actor.user_id;}
 async function load(q,id,at,full){
  const keys=full?Object.keys(viewQueries):['subscriptions','grants'];
  const records={};for(const key of keys)records[key]=(await q(viewQueries[key],[org,id])).rows;
  const complete=Object.fromEntries(keys.map(key=>[key,records[key].length<=50]));
  for(const key of keys)records[key]=records[key].slice(0,50);
  // Legacy period bounds may be absent. Keep such subscriptions visible for review.
  const subs=records.subscriptions.map(s=>({...s,period_start:iso(s.period_start),period_end:iso(s.period_end),payment_verified:false}));
  const valid=subs.filter(s=>Number.isFinite(Date.parse(s.period_start))&&Number.isFinite(Date.parse(s.period_end))&&Date.parse(s.period_end)>Date.parse(s.period_start));
  const review=membershipOverview({member_id:id,subscriptions:valid,grants:[],redemptions:[],now:at,expirationApproved:false});
  const byId=new Map(review.subscriptions.map(s=>[s.id,s]));
  const subscriptions=subs.map(s=>({id:s.id,plan:s.plan_code,state:s.state,period_start:s.period_start,period_end:s.period_end,payment_verified:false,period_review:!byId.has(s.id),eligible:false}));
  const periodRows=allowSyntheticMembershipPeriods?(await q('SELECT evidence_id,membership_id,grant_id,invoice_id,plan_code,period_start,period_end,total_cents,quantity,line,receipts,order_evidence_id,recorded_at,current_invoice_status,current_balance_cents,current_settlement_verified,cancellation_requested_at,cancellation_effective_at FROM oa_private.membership_paid_periods WHERE organization_id=$1 AND member_id=$2 ORDER BY period_end DESC,evidence_id LIMIT 51',[org,id])).rows:[];
  const periods=periodRows.slice(0,50).map(p=>({...p,period_start:iso(p.period_start),period_end:iso(p.period_end),total_cents:cents(p.total_cents),current_balance_cents:cents(p.current_balance_cents),cancellation_requested_at:iso(p.cancellation_requested_at),cancellation_effective_at:iso(p.cancellation_effective_at),synthetic:true,billing:'disabled',redemption:'disabled'}));
  const byGrant=new Map(periods.map(p=>[p.grant_id,p]));
  const grants=records.grants.map(g=>{
   const period=byGrant.get(g.id);
   return projectRecordedGrant({...g,...(period?{payment_state:period.current_settlement_verified?'synthetic_membership_paid_period':'synthetic_membership_refund_review'}:{}),valid_from:iso(g.valid_from),expires_at:iso(g.expires_at)},at);
  });
  const known=grants.filter(g=>!g.source_review&&g.remaining!==null);
  const total=complete.grants&&known.length===grants.length?known.reduce((sum,g)=>sum+g.remaining,0):null;
  if(total!==null&&!Number.isSafeInteger(total))throw Error('Invalid total grant balance');
  const paid=complete.grants&&known.length===grants.length?known.filter(g=>g.payment_state==='paid_order_recorded').reduce((sum,g)=>sum+g.remaining,0):null;
  const orderRows=allowSyntheticMemberOrders?(await q('SELECT evidence_id,invoice_id,cart_revision,total_cents,lines,receipts,allocations,recorded_at,current_invoice_status,current_balance_cents,current_refunded_cents,current_net_cents,current_reconciled,original_receipts_match FROM oa_private.member_order_history WHERE organization_id=$1 AND member_id=$2 ORDER BY recorded_at DESC,evidence_id LIMIT 51',[org,id])).rows:[];
  if(allowSyntheticMemberOrders)complete.registered_orders=orderRows.length<=50;
  const result={registered_order_history_enabled:allowSyntheticMemberOrders,registered_order_history:orderRows.slice(0,50).map(projectMemberOrderHistory),registered_order_history_complete:orderRows.length<=50,subscriptions,grants,synthetic_membership_periods_enabled:allowSyntheticMembershipPeriods,synthetic_membership_periods:periods,synthetic_membership_periods_complete:periodRows.length<=50,recorded_unused_quantity:total,recorded_paid_order_unused_quantity:paid,available_credits:0,
   payment_review:review.requires_payment_review||subscriptions.some(s=>s.period_review||s.state==='active')||grants.some(g=>g.source_review||g.payment_state!=='paid_order_recorded'),
   history_complete:Object.values(complete).every(Boolean),complete_sections:complete,history_limit:50};
  if(allowSyntheticMembershipPeriods&&allowSyntheticMemberOrders){
   const byOrder=new Map(periods.filter(p=>p.order_evidence_id).map(p=>[p.order_evidence_id,p]));
   for(const order of result.registered_order_history){const period=byOrder.get(order.evidence_id);order.retained_membership_period_id=period?.evidence_id??null;order.retained_membership_period_status=period?(period.current_settlement_verified?'recorded':'refund_or_settlement_review'):'not_recorded_in_displayed_history';}
  }
  if(allowSyntheticMembershipPeriods&&!full){
   const candidates=(await q('SELECT invoice_id,plan,total_cents,created_at FROM oa_private.membership_invoice_candidates WHERE organization_id=$1 AND member_id=$2 ORDER BY created_at DESC,invoice_id LIMIT 21',[org,id])).rows;
   result.membership_invoice_candidates=candidates.slice(0,20).map(v=>({...v,total_cents:cents(v.total_cents),created_at:iso(v.created_at)}));result.membership_invoice_candidates_complete=candidates.length<=20;
   if(allowSyntheticMemberOrders)result.mixed_membership_candidates=result.synthetic_membership_periods_complete&&result.registered_order_history_complete?result.registered_order_history.filter(o=>o.current_settlement_verified&&!o.retained_membership_period_id&&o.lines.filter(l=>l.kind==='membership').length===1).map(o=>({order_evidence_id:o.evidence_id,invoice_id:o.invoice_id,plan:o.lines.find(l=>l.kind==='membership').sku,total_cents:o.lines.find(l=>l.kind==='membership').total_cents})).slice(0,20):[];
  }
  if(full)Object.assign(result,{
   redemptions:records.redemptions.map(r=>({...r,redeemed_at:iso(r.redeemed_at)})),
   orders:records.orders.map(o=>({...o,total_cents:cents(o.total_cents),created_at:iso(o.created_at),lines_complete:o.line_count<=100,lines:o.lines.map(l=>({...l,unit_price_cents:cents(l.unit_price_cents)}))})),
   appointments:records.appointments.map(a=>({...a,requested_at:iso(a.requested_at),starts_at:iso(a.starts_at),ends_at:iso(a.ends_at),managed:false})),
   invoices:records.invoices.map(a=>({...a,total_cents:cents(a.total_cents),balance_cents:cents(a.balance_cents),created_at:iso(a.created_at)})),
   receipts:records.receipts.map(a=>({...a,amount_cents:cents(a.amount_cents),created_at:iso(a.created_at),manual_refunded_cents:null}))
  });
  return result;
 }
 async function activeSession(q,actor){
  const id=scoped(actor,'member');
  if(actor.hostedMember!==true||!Buffer.isBuffer(actor.sessionHash)||actor.sessionHash.length!==32||!Number.isSafeInteger(actor.sessionExpiresAt))fail('UNAUTHENTICATED','Active member session required');
  const at=now(),stamp=new Date(at);
   if(actor.sessionExpiresAt<=at||!(await q("SELECT m.member_id FROM oa_private.history_members m JOIN oa_private.history_sessions s ON s.organization_id=m.organization_id AND s.member_id=m.member_id WHERE m.organization_id=$1 AND m.member_id=$2 AND m.active AND m.status='active' AND s.session_hash=$3 AND s.revoked_at IS NULL AND s.issued_at<=$4 AND s.expires_at>$4",[org,id,actor.sessionHash,stamp])).rows.length)fail('UNAUTHENTICATED','Active member session required');
  return {id,stamp};
 }
 async function verifySession(actor){return tx(async({query:q})=>{await activeSession(q,actor);return true;});}
 async function dashboard(actor){
  return tx(async({query:q})=>{
   const {id,stamp}=await activeSession(q,actor);
   return {mode:'hosted_candidate',plans,billing:'disabled',redemption:'disabled',expirationApproved:false,...await load(q,id,stamp.toISOString(),true)};
  });
 }
 async function review(actor){
  const id=scoped(actor,'owner');if(actor.mfaVerified!==true)fail('FORBIDDEN','Verified owner required');
  return tx(async({query:q})=>{
   if(!(await q("SELECT user_id FROM oa_private.callback_staff_directory WHERE organization_id=$1 AND user_id=$2 AND role='owner'",[org,id])).rows.length)fail('FORBIDDEN','Owner access changed');
   const rows=(await q('SELECT member_id,display_name,active,status FROM oa_private.history_members WHERE organization_id=$1 ORDER BY display_name,member_id LIMIT 51',[org])).rows;
   const at=new Date(now()).toISOString(),records=[];
   for(const m of rows.slice(0,50))records.push({member_id:m.member_id,username:m.display_name,active:m.active,status:m.status,...await load(q,m.member_id,at,false)});
   return {mode:'hosted_candidate',records,complete:rows.length<=50&&records.every(r=>r.history_complete),limit:50,billing:'disabled',redemption:'disabled',expirationApproved:false};
  });
 }
 async function withMemberWrite(actor,work){
  const id=scoped(actor,'member');
  return cartTx(async({query:q})=>{
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))',['oa-hosted-checkin:'+org+':'+id]);
   const {stamp}=await activeSession(q,actor);
   return work(q,id,stamp);
  });
 }
 async function withCart(actor,work){if(!allowSyntheticMemberCart)fail('NOT_FOUND','Draft cart unavailable');return withMemberWrite(actor,work);}
 async function cartRead(actor){
  return withCart(actor,async(q,id)=>projectCart((await q('SELECT revision,items FROM oa_private.member_draft_carts WHERE organization_id=$1 AND member_id=$2',[org,id])).rows[0]));
 }
 async function cartChange(actor,command){
  return withCart(actor,async(q,id)=>{
   const requested=validateCartCommand(command),{operation,expected_revision}=command;
   await q('INSERT INTO oa_private.member_draft_carts(organization_id,member_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[org,id]);
   const current=(await q('SELECT revision,items FROM oa_private.member_draft_carts WHERE organization_id=$1 AND member_id=$2 FOR UPDATE',[org,id])).rows[0];
   if(!current)fail('CONFLICT','Cart unavailable');
   const next=nextCartSelections(current,operation,requested);
   if(JSON.stringify(current.items)===JSON.stringify(next))return projectCart(current);
   if(current.revision!==expected_revision)fail('CONFLICT','Cart changed; refresh and review');
   const updated=(await q('UPDATE oa_private.member_draft_carts SET items=$3::jsonb,revision=revision+1 WHERE organization_id=$1 AND member_id=$2 AND revision=$4 RETURNING revision,items',[org,id,JSON.stringify(next),expected_revision])).rows;
   if(updated.length!==1)fail('CONFLICT','Cart changed; refresh and review');
   return projectCart(updated[0]);
  });
 }
 async function cancelMembershipPeriod(actor,{membership_id,reviewed}={}){
  if(!allowSyntheticMembershipPeriods)fail('NOT_FOUND','Synthetic membership cancellation unavailable');
  if(!uuid.test(membership_id??'')||reviewed!==true)fail('VALIDATION','Explicit membership cancellation request required');
  return withMemberWrite(actor,async(q,id)=>{
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[membershipPeriodLockKey(org,id)]);
   const {stamp}=await activeSession(q,actor);
   const latest=(await q('SELECT evidence_id,period_end,cancellation_requested_at,cancellation_effective_at FROM oa_private.membership_paid_periods WHERE organization_id=$1 AND member_id=$2 AND membership_id=$3 ORDER BY period_end DESC,evidence_id LIMIT 1',[org,id,membership_id])).rows[0];
   if(!latest)fail('NOT_FOUND','Own reviewed membership unavailable');
   if(latest.cancellation_requested_at!==null)return {membership_id,requested_at:iso(latest.cancellation_requested_at),effective_at:iso(latest.cancellation_effective_at),synthetic:true,billing:'disabled'};
   const effective=new Date(Math.max(+stamp,+latest.period_end));
   const inserted=(await q('INSERT INTO oa_private.member_period_cancellations(organization_id,member_id,membership_id,evidence_id,requested_at,effective_at) VALUES($1,$2,$3,$4,$5,$6) RETURNING requested_at,effective_at',[org,id,membership_id,latest.evidence_id,stamp,effective])).rows[0];
   if(!inserted)fail('CONFLICT','Cancellation could not be retained');
   return {membership_id,requested_at:iso(inserted.requested_at),effective_at:iso(inserted.effective_at),synthetic:true,billing:'disabled'};
  });
 }
 async function guestLink(actor,{draft_id,checkout_token,reviewed}={}){
  if(!allowSyntheticGuestRetail)fail('NOT_FOUND','Guest history unavailable');
  if(!uuid.test(draft_id??'')||reviewed!==true)fail('VALIDATION','Reviewed private draft code required');
  const proof=guestProofHash(checkout_token);
  return withMemberWrite(actor,async(q,id,stamp)=>{
   const row=(await q('SELECT id,proof_hash FROM oa_private.guest_retail_drafts WHERE organization_id=$1 AND id=$2',[org,draft_id])).rows[0];
   if(!row||!timingSafeEqual(Buffer.from(proof,'hex'),Buffer.from(row.proof_hash,'hex')))fail('NOT_FOUND','Guest draft unavailable');
   await q("INSERT INTO oa_private.guest_retail_links(organization_id,draft_id,member_id,linked_at,proof_method) VALUES($1,$2,$3,$4,'authenticated_account_and_draft_code') ON CONFLICT(organization_id,draft_id) DO NOTHING",[org,draft_id,id,stamp]);
   const link=(await q('SELECT member_id,linked_at FROM oa_private.guest_retail_links WHERE organization_id=$1 AND draft_id=$2',[org,draft_id])).rows[0];
   if(!link||link.member_id!==id)fail('CONFLICT','Guest draft already linked');
   return {draft_id,linked_at:iso(link.linked_at),status:'linked_draft_only',identity_merged:false,email_verified:false,marketing_eligible:false,payment:'disabled'};
  });
 }
 async function guestPaidLink(actor,{draft_id,checkout_token,reviewed}={}){
  if(!allowSyntheticGuestOrders)fail('NOT_FOUND','Paid guest history unavailable');
  if(!uuid.test(draft_id??'')||reviewed!==true)fail('VALIDATION','Explicit paid guest purchase review required');
  const proof=guestProofHash(checkout_token);
  return withMemberWrite(actor,async(q,id,stamp)=>{
   const draft=(await q('SELECT proof_hash FROM oa_private.guest_retail_drafts WHERE organization_id=$1 AND id=$2',[org,draft_id])).rows[0];
   if(!draft||!timingSafeEqual(Buffer.from(proof,'hex'),Buffer.from(draft.proof_hash,'hex')))fail('NOT_FOUND','Guest draft unavailable');
   const link=(await q('SELECT member_id FROM oa_private.guest_retail_links WHERE organization_id=$1 AND draft_id=$2',[org,draft_id])).rows[0];
   if(!link||link.member_id!==id)fail('CONFLICT','Explicit own draft history link required first');
   const current=(await q('SELECT evidence_id,invoice_id FROM oa_private.guest_order_claimable WHERE organization_id=$1 AND draft_id=$2 AND member_id=$3',[org,draft_id,id])).rows;
   if(current.length!==1)fail('CONFLICT','Verified guest purchase unavailable');
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[manualInvoiceReviewLockKey(org,current[0].invoice_id)]);
   const prior=(await q('SELECT member_id,evidence_id,linked_at FROM oa_private.guest_retail_paid_links WHERE organization_id=$1 AND draft_id=$2',[org,draft_id])).rows[0];
   if(prior){
    if(prior.member_id!==id||prior.evidence_id!==current[0].evidence_id)fail('CONFLICT','Paid history already attributed');
    return {draft_id,evidence_id:prior.evidence_id,linked_at:iso(prior.linked_at),status:'linked_paid_history',payment:'disabled',email_verified:false,identity_merged:false,marketing_eligible:false};
   }
   const proofRows=(await q('SELECT evidence_id,claimable FROM oa_private.guest_order_claimable WHERE organization_id=$1 AND draft_id=$2 AND member_id=$3',[org,draft_id,id])).rows;
   if(proofRows.length!==1||proofRows[0].evidence_id!==current[0].evidence_id||proofRows[0].claimable!==true)fail('CONFLICT','Current complete retained settlement required');
   await q('INSERT INTO oa_private.guest_retail_paid_links(organization_id,draft_id,member_id,evidence_id,linked_at) VALUES($1,$2,$3,$4,$5)',[org,draft_id,id,current[0].evidence_id,stamp]);
   return {draft_id,evidence_id:current[0].evidence_id,linked_at:iso(stamp),status:'linked_paid_history',payment:'disabled',email_verified:false,identity_merged:false,marketing_eligible:false};
  });
 }
 async function guestHistory(actor){
  if(!allowSyntheticGuestRetail)fail('NOT_FOUND','Guest history unavailable');
  return tx(async({query:q})=>{
   const {id}=await activeSession(q,actor);
   const {rows}=await q('SELECT d.id,d.items,d.subtotal_cents,d.created_at,l.linked_at FROM oa_private.guest_retail_links l JOIN oa_private.guest_retail_drafts d ON d.organization_id=l.organization_id AND d.id=l.draft_id WHERE l.organization_id=$1 AND l.member_id=$2 ORDER BY l.linked_at DESC,d.id LIMIT 51',[org,id]);
   const purchases=allowSyntheticGuestOrders?(await q('SELECT draft_id,evidence_id,invoice_id,total_cents,lines,receipts,recorded_at,current_invoice_status,current_balance_cents,claimable,purchase_linked_at FROM oa_private.guest_paid_history WHERE organization_id=$1 AND member_id=$2 ORDER BY purchase_linked_at DESC,evidence_id LIMIT 51',[org,id])).rows:[];
   return {records:rows.slice(0,50).map(r=>({id:r.id,items:r.items,reference_subtotal_cents:r.subtotal_cents,created_at:iso(r.created_at),linked_at:iso(r.linked_at),status:'draft_only'})),complete:rows.length<=50,paid_history_enabled:allowSyntheticGuestOrders,purchases:purchases.slice(0,50).map(r=>({draft_id:r.draft_id,evidence_id:r.evidence_id,invoice_id:r.invoice_id,currency:'USD',status:'paid_at_review',total_cents:cents(r.total_cents),lines:r.lines,receipts:r.receipts,recorded_at:r.recorded_at,purchase_linked_at:iso(r.purchase_linked_at),current_invoice_status:r.current_invoice_status,current_balance_cents:cents(r.current_balance_cents),current_settlement_verified:r.claimable===true,synthetic:true})),purchase_history_complete:purchases.length<=50,identity_merged:false,email_verified:false,marketing_eligible:false,payment:'disabled'};
  });
 }
 return Object.freeze({dashboard,review,verifySession,cartRead,cartChange,guestLink,guestPaidLink,guestHistory,cancelMembershipPeriod});
}
