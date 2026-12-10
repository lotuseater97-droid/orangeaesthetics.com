// Read-only dashboard over a verified disposable fixture. No real enrollment or redemption.
import {readFileSync} from 'node:fs';
import {isDisposablePostgres} from './local-postgres-fixture.mjs';
import {syntheticIds} from '../lib/synthetic-business-store.mjs';
import {membershipOverview} from '../lib/membership-operations.mjs';
import {BusinessError} from '../lib/business-api.mjs';
const names={wellness:'Wellness',performance:'Performance',elite:'Elite'};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const cents=value=>{if(typeof value!=='string'||!/^(0|[1-9]\d*)$/.test(value)||!Number.isSafeInteger(Number(value)))throw Error('Invalid fixture amount');return Number(value);};
export function createLocalMemberDashboard({db,now=()=>Date.now()}={}){
 if(!isDisposablePostgres(db)||typeof now!=='function')throw TypeError('Verified disposable fixture required');
 const catalog=JSON.parse(readFileSync(new URL('../catalog.json',import.meta.url),'utf8'));
 const plans=catalog.memberships.map(({code,price_cents,credits,discount_percent})=>{
  if(!Object.hasOwn(names,code)||!Number.isSafeInteger(price_cents)||price_cents<=0||!Number.isSafeInteger(credits)||credits<1||!Number.isInteger(discount_percent)||discount_percent<0||discount_percent>100)throw Error('Invalid membership catalog');
  return Object.freeze({code,name:names[code],price_cents,credits,discount_percent});
 });
 if(plans.length!==3||new Set(plans.map(p=>p.code)).size!==3)throw Error('Invalid membership catalog');
 // One SQL statement = consistent snapshot. Account/tenant scope is server-derived.
 const sql=`WITH invoice_scope AS (
  SELECT i.id FROM oa_private.fixture_member_contacts c JOIN public.oa_invoices i ON i.organization_id=c.organization_id AND i.contact_id=c.contact_id WHERE c.member_id=$1 AND c.organization_id=$2
  UNION
  SELECT l.invoice_id FROM oa_private.fixture_guest_purchase_claims c JOIN oa_private.fixture_commerce_invoice_links l ON l.purchase_id=c.purchase_id AND l.organization_id=c.organization_id WHERE c.member_id=$1 AND c.organization_id=$2
 ) SELECT a.plan_interest,
  COALESCE((SELECT jsonb_agg(to_jsonb(s) ORDER BY s.period_start DESC,s.id) FROM oa_private.fixture_member_subscriptions s WHERE s.member_id=a.id),'[]'::jsonb) AS subscriptions,
  COALESCE((SELECT jsonb_agg(to_jsonb(g) ORDER BY g.valid_from,g.id) FROM oa_private.fixture_member_grants g WHERE g.member_id=a.id),'[]'::jsonb) AS grants,
  COALESCE((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.occurred_at,r.id) FROM oa_private.fixture_member_redemptions r WHERE r.member_id=a.id),'[]'::jsonb) AS redemptions,
  COALESCE((SELECT jsonb_agg(to_jsonb(v)) FROM (
    SELECT p.id,p.service_code,p.requested_at,p.status,(f.appointment_id IS NOT NULL) AS managed,r.starts_at,r.ends_at FROM oa_private.fixture_member_contacts c
    JOIN public.oa_appointments p ON p.organization_id=c.organization_id AND p.contact_id=c.contact_id
    LEFT JOIN oa_private.fixture_appointment_requests f ON f.organization_id=p.organization_id AND f.appointment_id=p.id AND f.member_id=c.member_id
    LEFT JOIN public.oa_resource_reservations r ON r.organization_id=p.organization_id AND r.appointment_id=p.id
    WHERE c.member_id=a.id AND c.organization_id=$2 ORDER BY p.requested_at DESC,p.id LIMIT 50
  ) v),'[]'::jsonb) AS appointments,
  COALESCE((SELECT jsonb_agg(to_jsonb(v)) FROM (
    SELECT i.id,i.status,i.total_cents::text AS total_cents,i.balance_cents::text AS balance_cents,i.currency,i.created_at
    FROM invoice_scope s JOIN public.oa_invoices i ON i.id=s.id AND i.organization_id=$2
    WHERE i.status<>'draft' ORDER BY i.created_at DESC,i.id LIMIT 50
  ) v),'[]'::jsonb) AS invoices,
  COALESCE((SELECT jsonb_agg(to_jsonb(v)) FROM (
    SELECT p.id,p.invoice_id,p.amount_cents::text AS amount_cents,p.status,p.created_at,(SELECT r.refunded_cents::text FROM oa_private.fixture_manual_refund_totals r WHERE r.organization_id=p.organization_id AND r.payment_id=p.id AND r.invoice_id=p.invoice_id) AS manual_refunded_cents
    FROM invoice_scope s JOIN public.oa_invoices i ON i.id=s.id AND i.organization_id=$2
    JOIN public.oa_payments p ON p.organization_id=i.organization_id AND p.invoice_id=i.id
    WHERE i.status<>'draft' AND p.status IN ('succeeded','refunded')
    ORDER BY p.created_at DESC,p.id LIMIT 50
  ) v),'[]'::jsonb) AS receipts
 FROM oa_private.fixture_member_accounts a WHERE a.id=$1`;
 return async function dashboard({user_id,organization_id,localMember}={}){
  if(localMember!==true||organization_id!==syntheticIds.org||!uuid.test(user_id??''))throw new BusinessError('FORBIDDEN','Registered demo member required');
  const row=(await db.query(sql,[user_id,organization_id])).rows[0];
  if(!row)throw new BusinessError('NOT_FOUND','Demo account unavailable');
  const projection=membershipOverview({member_id:user_id,subscriptions:row.subscriptions,grants:row.grants,redemptions:row.redemptions,now:new Date(now()).toISOString(),expirationApproved:false});
  const planBySubscription=new Map(row.subscriptions.map(s=>[s.id,s.plan_code]));
  const subscriptionByGrant=new Map(row.grants.map(g=>[g.id,g.subscription_id]));
  const grantStatus=new Map(row.grants.map(g=>[g.id,g.status]));
  return {
   plan_interest:row.plan_interest,plans,
   enrollment:'pending_enrollment',billing:'disabled',redemption:'disabled',expirationApproved:false,
   sample_subscriptions:projection.subscriptions.map(s=>({plan:planBySubscription.get(s.id),state:s.state,period_start:s.period_start,period_end:s.period_end,payment_verified:s.payment_verified})),
   // Historical unused value remains visible even when the current subscription is ineligible.
   sample_credit_balance:projection.available_credits,
   sample_paid_remaining:projection.credits.filter(g=>grantStatus.get(g.id)==='paid').reduce((sum,g)=>sum+g.remaining,0),
   sample_grants:projection.credits.map(g=>({id:g.id,plan:planBySubscription.get(subscriptionByGrant.get(g.id)),status:grantStatus.get(g.id),quantity:g.quantity,redeemed:g.redeemed,remaining:g.remaining,valid_from:g.valid_from,proposed_expiry:g.expires_at,expired:g.expired})),
   appointments:row.appointments,
   invoices:row.invoices.map(i=>({...i,total_cents:cents(i.total_cents),balance_cents:cents(i.balance_cents)})),
   receipts:row.receipts.map(r=>({...r,amount_cents:cents(r.amount_cents),manual_refunded_cents:r.manual_refunded_cents===null?null:cents(r.manual_refunded_cents)})),
   history_limit:50,history_complete:false
  };
 };
}

 // Owner-only administrative review. Existing disposable ledger remains authoritative; no write or billing capability.
 export function createLocalMembershipReview({db,now=()=>Date.now()}={}){
  if(!isDisposablePostgres(db)||typeof now!=='function')throw TypeError('Verified disposable fixture required');
  const sql=`SELECT a.username,a.id,a.plan_interest,
   (SELECT replace(item->>0,'membership_','') FROM jsonb_array_elements(COALESCE(c.items,'[]'::jsonb)) item WHERE item->>0 IN ('membership_wellness','membership_performance','membership_elite') LIMIT 1) AS draft_plan,
   COALESCE((SELECT jsonb_agg(to_jsonb(s) ORDER BY s.period_start DESC,s.id) FROM oa_private.fixture_member_subscriptions s WHERE s.member_id=a.id),'[]'::jsonb) AS subscriptions,
   COALESCE((SELECT jsonb_agg(to_jsonb(g) ORDER BY g.valid_from,g.id) FROM oa_private.fixture_member_grants g WHERE g.member_id=a.id),'[]'::jsonb) AS grants,
   COALESCE((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.occurred_at,r.id) FROM oa_private.fixture_member_redemptions r WHERE r.member_id=a.id),'[]'::jsonb) AS redemptions
   FROM oa_private.fixture_member_accounts a LEFT JOIN oa_private.fixture_member_carts c ON c.member_id=a.id ORDER BY a.username,a.id LIMIT 51`;
  return async function review(actor){
   if(actor?.role!=='owner'||actor.active!==true||actor.mfaVerified!==true||actor.organization_id!==syntheticIds.org||!uuid.test(actor.user_id??''))throw new BusinessError('FORBIDDEN','Verified demo owner required');
   const rows=(await db.query(sql)).rows,at=new Date(now()).toISOString();
   const records=rows.slice(0,50).map(row=>{
    const projection=membershipOverview({member_id:row.id,subscriptions:row.subscriptions,grants:row.grants,redemptions:row.redemptions,now:at,expirationApproved:false});
    const subscription=new Map(row.subscriptions.map(s=>[s.id,s.plan_code])),grant=new Map(row.grants.map(g=>[g.id,g]));
    const active=projection.subscriptions.filter(s=>s.eligible);
    return {username:row.username,plan_interest:row.plan_interest,draft_plan:row.draft_plan??null,
     eligible_plans:active.map(s=>subscription.get(s.id)),
     payment_review:projection.requires_payment_review||active.length>1,
     current_sample_credits:projection.available_credits,
     retained_paid_credits:projection.credits.filter(g=>grant.get(g.id).status==='paid').reduce((sum,g)=>sum+g.remaining,0),
     subscriptions:projection.subscriptions.map(s=>({plan:subscription.get(s.id),state:s.state,period_start:s.period_start,period_end:s.period_end,payment_verified:s.payment_verified})),
     grants:projection.credits.map(g=>({plan:subscription.get(grant.get(g.id).subscription_id),status:grant.get(g.id).status,quantity:g.quantity,used:g.redeemed,remaining:g.remaining,valid_from:g.valid_from,proposed_expiry:g.expires_at,expired:g.expired}))};
   });
   return {records,complete:rows.length<=50,limit:50,expirationApproved:false,billing:'disabled',redemption:'disabled'};
  };
 }
