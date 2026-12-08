// Explicit disposable accounting only. A synthetic clinical proof never authorizes actual treatment.
import {isDisposablePostgres} from './local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from '../lib/postgres-transaction-runner.mjs';
import {BusinessError} from '../lib/business-api.mjs';
import {syntheticIds} from '../lib/synthetic-business-store.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,message)=>{throw new BusinessError(code,message);};
const staff=(actor,roles)=>{
 if(actor?.organization_id!==syntheticIds.org||actor.active!==true||actor.mfaVerified!==true||
 !roles.includes(actor.role)||actor.user_id!==syntheticIds[actor.role])fail('FORBIDDEN','Verified fixture workforce required');
};
export function createLocalMembershipLedger({db,now=()=>Date.now()}={}){
 if(!isDisposablePostgres(db)||typeof now!=='function')throw TypeError('Explicit disposable ledger required');
 const transaction=createPostgresTransactionRunner({pool:db.pool});
 const clock=()=>{const t=now();if(!Number.isSafeInteger(t)||!Number.isFinite(new Date(t).getTime()))throw Error('Invalid fixture clock');return t;};
 const lock=async(q,member)=>{
  if(!uuid.test(member??''))fail('VALIDATION','Invalid demo member');
  if((await q('SELECT id FROM oa_private.fixture_member_accounts WHERE id=$1 FOR UPDATE',[member])).rows.length!==1)fail('NOT_FOUND','Demo member unavailable');
 };
 // Mini Plenish is the only test redemption SKU until the full qualifying-drip policy is approved.
 async function authorizeTestRedemption(actor,{member_id,service_code,encounter_id}={}){
  staff(actor,['clinician']);
  if(service_code!=='iv_mini_plenish'||!uuid.test(encounter_id??''))fail('VALIDATION','Unsupported synthetic encounter');
  return transaction(async({query:q})=>{
   await lock(q,member_id);
   const existing=(await q('SELECT * FROM oa_private.fixture_credit_authorizations WHERE id=$1',[encounter_id])).rows[0];
   if(existing){
    if(existing.member_id!==member_id||existing.service_code!==service_code||existing.clinician_id!==actor.user_id)fail('CONFLICT','Encounter identity mismatch');
    return {id:existing.id,expires_at:existing.expires_at,mode:'synthetic_test'};
   }
   const t=clock(),expiry=new Date(t+30*60000).toISOString();
   const record=(await q('INSERT INTO oa_private.fixture_credit_authorizations(id,member_id,service_code,clinician_id,created_at,expires_at) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,expires_at',[encounter_id,member_id,service_code,actor.user_id,new Date(t).toISOString(),expiry])).rows[0];
   return {...record,mode:'synthetic_test'};
  });
 }
 async function redeem(actor,{member_id,authorization_id}={}){
  staff(actor,['owner','manager','clinician']);
  if(!uuid.test(authorization_id??''))fail('VALIDATION','Invalid synthetic authorization');
  return transaction(async({query:q})=>{
   await lock(q,member_id);
   const proof=(await q('SELECT * FROM oa_private.fixture_credit_authorizations WHERE id=$1 AND member_id=$2',[authorization_id,member_id])).rows[0];
   if(!proof)fail('FORBIDDEN','Separate synthetic clinical proof required');
   const existing=(await q("SELECT r.id,r.grant_id,r.status FROM oa_private.fixture_credit_actions a JOIN oa_private.fixture_member_redemptions r ON r.id=a.redemption_id WHERE a.authorization_id=$1 AND a.kind='redeem' AND r.member_id=$2",[authorization_id,member_id])).rows[0];
   if(existing)return {...existing,mode:'synthetic_test'};
   const t=clock(),at=new Date(t).toISOString();
   if(+proof.expires_at<=t)fail('CONFLICT','Synthetic proof expired');
   // Serialize on the same member row as payment reconciliation. Never filter on proposed expiry.
   const selected=(await q(`SELECT g.id FROM oa_private.fixture_member_grants g
    JOIN oa_private.fixture_member_subscriptions s ON s.id=g.subscription_id AND s.member_id=g.member_id
    JOIN oa_private.fixture_membership_checkouts c ON c.grant_id=g.id AND c.member_id=g.member_id
    WHERE g.member_id=$1 AND c.state='paid' AND g.status='paid' AND g.valid_from<=$2
      AND s.state='active' AND s.payment_verified=true AND s.period_start<=$2 AND s.period_end>$2
      AND s.plan_code IN ('wellness','performance','elite')
      AND g.quantity>(SELECT count(*) FROM oa_private.fixture_member_redemptions r WHERE r.grant_id=g.id AND r.member_id=g.member_id AND r.status='confirmed')
    ORDER BY g.valid_from,g.id LIMIT 1`,[member_id,at])).rows[0];
   if(!selected)fail('CONFLICT','No eligible paid credit');
   const row=(await q("INSERT INTO oa_private.fixture_member_redemptions(member_id,grant_id,status,occurred_at) VALUES($1,$2,'confirmed',$3) RETURNING id,grant_id,status",[member_id,selected.id,at])).rows[0];
   await q("INSERT INTO oa_private.fixture_credit_actions(authorization_id,redemption_id,kind,actor_id,reason,occurred_at) VALUES($1,$2,'redeem',$3,'test_approved',$4)",[authorization_id,row.id,actor.user_id,at]);
   return {...row,mode:'synthetic_test'};
  });
 }
 async function reverse(actor,{member_id,redemption_id,reason}={}){
  staff(actor,['owner']);
  if(!uuid.test(redemption_id??'')||!['duplicate_entry','test_correction'].includes(reason))fail('VALIDATION','Invalid reversal request');
  return transaction(async({query:q})=>{
   await lock(q,member_id);
   const row=(await q("SELECT r.id,r.grant_id,r.status,a.authorization_id FROM oa_private.fixture_member_redemptions r JOIN oa_private.fixture_credit_actions a ON a.redemption_id=r.id AND a.kind='redeem' WHERE r.id=$1 AND r.member_id=$2",[redemption_id,member_id])).rows[0];
   if(!row)fail('NOT_FOUND','Test redemption unavailable');
   if(row.status==='reversed'){
    const previous=(await q("SELECT reason FROM oa_private.fixture_credit_actions WHERE redemption_id=$1 AND kind='reverse'",[redemption_id])).rows[0];
    if(previous?.reason!==reason)fail('CONFLICT','Reversal already recorded');
    return {id:row.id,grant_id:row.grant_id,status:row.status,mode:'synthetic_test'};
   }
   const at=new Date(clock()).toISOString();
   const updated=(await q("UPDATE oa_private.fixture_member_redemptions SET status='reversed' WHERE id=$1 AND status='confirmed' RETURNING id,grant_id,status",[redemption_id])).rows[0];
   if(!updated)fail('CONFLICT','Redemption cannot be reversed');
   await q("INSERT INTO oa_private.fixture_credit_actions(authorization_id,redemption_id,kind,actor_id,reason,occurred_at) VALUES($1,$2,'reverse',$3,$4,$5)",[row.authorization_id,redemption_id,actor.user_id,reason,at]);
   return {...updated,mode:'synthetic_test'};
  });
 }
 return Object.freeze({authorizeTestRedemption,redeem,reverse});
}
