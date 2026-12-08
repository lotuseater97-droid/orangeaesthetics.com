// Test-only seed: never imported into the HTTP runtime.
import {isDisposablePostgres} from '../../db/local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from '../../lib/postgres-transaction-runner.mjs';
import {syntheticIds} from '../../lib/synthetic-business-store.mjs';
export async function seedMemberDashboard(db,{memberId,now=Date.now(),variant='a'}={}){
 if(!isDisposablePostgres(db)||!['a','b'].includes(variant))throw TypeError('Disposable fixture only');
 const org=syntheticIds.org;
 const day=offset=>new Date(now+offset*86400000).toISOString();
 const run=createPostgresTransactionRunner({pool:db.pool});
 return run(async({query:q})=>{
  const select=async(sql,params)=>(await q(sql,params)).rows[0].id;
  await q("INSERT INTO public.oa_organizations(id,name) VALUES($1,'Member demo organization') ON CONFLICT(id) DO NOTHING",[org]);
  const contact=await select("INSERT INTO public.oa_contacts(organization_id,display_name) VALUES($1,$2) RETURNING id",[org,'Invented contact '+variant]);
  await q('INSERT INTO oa_private.fixture_member_contacts(member_id,organization_id,contact_id) VALUES($1,$2,$3)',[memberId,org,contact]);
  const plan=variant==='a'?'performance':'wellness',amount=variant==='a'?19900:9900;
  const current=await select("INSERT INTO oa_private.fixture_member_subscriptions(member_id,plan_code,state,payment_verified,period_start,period_end) VALUES($1,$2,'active',true,$3,$4) RETURNING id",[memberId,plan,day(-2),day(28)]);
  const old=await select("INSERT INTO oa_private.fixture_member_subscriptions(member_id,plan_code,state,payment_verified,period_start,period_end) VALUES($1,'elite','canceled',true,$2,$3) RETURNING id",[memberId,day(-130),day(-100)]);
  const grant=async(sub,quantity,status,start,end)=>select("INSERT INTO oa_private.fixture_member_grants(member_id,subscription_id,quantity,status,valid_from,expires_at) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",[memberId,sub,quantity,status,day(start),day(end)]);
  await grant(current,1,'paid',-2,88);
  const historical=await grant(old,2,'paid',-130,-40);
  await q("INSERT INTO oa_private.fixture_member_redemptions(member_id,grant_id,status,occurred_at) VALUES($1,$2,'confirmed',$3)",[memberId,historical,day(-120)]);
  await grant(old,1,'refunded',-130,-40);
  const appointment=await select("INSERT INTO public.oa_appointments(organization_id,contact_id,service_code,requested_at,status) VALUES($1,$2,$3,$4,'requested') RETURNING id",[org,contact,'fixture_visit_'+variant,day(3)]);
  const invoice=await select("INSERT INTO public.oa_invoices(organization_id,contact_id,status,total_cents,balance_cents) VALUES($1,$2,'paid',$3,0) RETURNING id",[org,contact,amount]);
  const receipt=await select("INSERT INTO public.oa_payments(organization_id,invoice_id,amount_cents,method,status,external_reference) VALUES($1,$2,$3,'cash','succeeded','private-fixture-reference') RETURNING id",[org,invoice,amount]);
  await q("INSERT INTO public.oa_invoices(organization_id,contact_id,status,total_cents,balance_cents) VALUES($1,$2,'draft',9999,9999)",[org,contact]);
  await q("INSERT INTO public.oa_payments(organization_id,invoice_id,amount_cents,method,status) VALUES($1,$2,100,'cash','pending')",[org,invoice]);
  return {contact,current,historical,appointment,invoice,receipt,amount};
 });
}
