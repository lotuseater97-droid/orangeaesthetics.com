// Test-only password flow, bound to a verified disposable PostgreSQL fixture.
// Production will use the existing reviewed OIDC boundary, not these credentials.
import {randomBytes,createHash,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {isDisposablePostgres} from './local-postgres-fixture.mjs';
import {createLocalMemberDashboard,createLocalMembershipReview} from './local-member-dashboard.mjs';
import {createLocalMemberCart} from './local-member-cart.mjs';
import {createLocalMembershipPayment} from './local-membership-payment.mjs';
import {createLocalPurchaseCheckout} from './local-purchase-checkout.mjs';
import {createLocalCheckoutReview} from './local-checkout-review.mjs';
import {createLocalCheckoutRefunds} from './local-checkout-refunds.mjs';
import {createLocalRetailOperations} from './local-retail-operations.mjs';
import {createLocalPaidIvFulfillment} from './local-paid-iv-fulfillment.mjs';
import {createLocalBusinessRegisters} from './local-business-registers.mjs';
import {createLocalFinancialReport} from './local-financial-report.mjs';
import {createLocalFinancialReviews} from './local-financial-reviews.mjs';
import {createLocalExpenseOperations} from './local-expense-operations.mjs';
import {createLocalStaffTimekeeping} from './local-staff-timekeeping.mjs';
import {createLocalGuestRetail} from './local-guest-retail.mjs';
import {createLocalMemberCheckin} from './local-member-checkin.mjs';
import {createLocalAppointments} from './local-appointments.mjs';
import {createLocalServiceRequests} from './local-service-requests.mjs';
import {BusinessError} from '../lib/business-api.mjs';
import {syntheticIds} from '../lib/synthetic-business-store.mjs';
const derive=promisify(scrypt);
const usernamePattern=/^demo-[a-z0-9-]{3,30}$/;
const tokenPattern=/^[A-Za-z0-9_-]{43}$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const plans=new Set(['undecided','wellness','performance','elite']);
const digest=value=>createHash('sha256').update(value).digest();
const bad=()=>new BusinessError('VALIDATION','Use a demo username and a new test password');
const failLogin=()=>new BusinessError('UNAUTHENTICATED','Invalid demo credentials');
const valid=(name,password)=>typeof name==='string'&&usernamePattern.test(name)&&typeof password==='string'&&password.length>=12&&Buffer.byteLength(password,'utf8')<=128&&!/[\x00-\x1f\x7f]/.test(password);
import {brandLocalMemberAuth} from './local-member-auth-brand.mjs';
export function createLocalMemberAuth({db,now=()=>Date.now(),enableMemberTimeSelectionForTests=false,membershipTestSecret=null,enableCheckoutSimulationForTests=false,enableRetailOperationsForTests=false,enableStaffTimekeepingForTests=false,enableExpenseOperationsForTests=false}={}){
 if(!isDisposablePostgres(db)||typeof now!=='function')throw TypeError('Verified disposable fixture required');
 const query=db.query,dashboard=createLocalMemberDashboard({db,now}),cart=createLocalMemberCart({db}),guestRetail=createLocalGuestRetail({db,now}),checkin=createLocalMemberCheckin({db,now}),appointments=createLocalAppointments({db,now,enableMemberTimeSelectionForTests}),serviceRequests=createLocalServiceRequests({db,now}),membershipReview=createLocalMembershipReview({db,now});
 const membershipPayment=membershipTestSecret===null?null:createLocalMembershipPayment({db,secret:membershipTestSecret,now});
 if(typeof enableRetailOperationsForTests!=='boolean'||enableRetailOperationsForTests&&!enableCheckoutSimulationForTests)throw TypeError('Stock operations require explicit checkout simulation');
 const retailOperations=enableRetailOperationsForTests?createLocalRetailOperations({db,now}):null;
 if(typeof enableStaffTimekeepingForTests!=='boolean')throw TypeError('Explicit staff timekeeping flag required');
 if(typeof enableExpenseOperationsForTests!=='boolean')throw TypeError('Explicit expense flag required');
 const expenses=enableExpenseOperationsForTests?createLocalExpenseOperations({db,now}):null;
 const staffTimekeeping=enableStaffTimekeepingForTests?createLocalStaffTimekeeping({db,now}):null;
 const paidIvFulfillment=enableRetailOperationsForTests?createLocalPaidIvFulfillment({db,now}):null;
 const purchaseCheckout=membershipTestSecret===null?null:createLocalPurchaseCheckout({db,secret:membershipTestSecret,now,retailOperations});
 if(typeof enableCheckoutSimulationForTests!=='boolean'||enableCheckoutSimulationForTests&&membershipTestSecret===null)throw TypeError('Explicit checkout simulation requires a fixture secret');
 const checkoutRefunds=membershipTestSecret===null?null:createLocalCheckoutRefunds({db,secret:membershipTestSecret,now});
 const financialReviews=enableCheckoutSimulationForTests?createLocalFinancialReviews({db,now}):null;
 const checkoutReview=enableCheckoutSimulationForTests?createLocalCheckoutReview({db,secret:membershipTestSecret,membershipPayment,purchaseCheckout,checkoutRefunds,staffTimekeeping,now}):null;
 const businessRegisters=createLocalBusinessRegisters({db,now,retailOperations});
 const financialReport=createLocalFinancialReport({db,checkoutReview,staffTimekeeping,now});
 const dummySalt=randomBytes(16),dummyHash=randomBytes(32);
 const started=[];
 let running=0;
 // Runtime-wide bounded work; prevents unbounded KDF work in this local demo.
 async function limited(work){
  const at=now();
  while(started.length&&started[0]<=at-60000)started.shift();
  if(running>=2||started.length>=40)throw new BusinessError('RATE_LIMIT','Try again later');
  started.push(at);running++;try{return await work();}finally{running--;}
 }
 async function register({username,password,plan_interest}){
  if(!valid(username,password)||!plans.has(plan_interest))throw bad();
  return limited(async()=>{
   const salt=randomBytes(16),hash=await derive(password,salt,32);
   const rows=(await query("INSERT INTO oa_private.fixture_member_accounts(username,password_salt,password_hash,plan_interest) VALUES($1,$2,$3,$4) ON CONFLICT(username) DO NOTHING RETURNING id",[username,salt,hash,plan_interest])).rows;
   if(rows.length!==1)throw new BusinessError('CONFLICT','Unable to create demo account');
   return {status:'created',membership:'pending_enrollment',billing:'disabled'};
  });
 }
 async function login({username,password}){
  if(!valid(username,password))throw failLogin();
  return limited(async()=>{
   const row=(await query("SELECT id,password_salt,password_hash FROM oa_private.fixture_member_accounts WHERE username=$1",[username])).rows[0];
   const derived=await derive(password,row?.password_salt??dummySalt,32);
   if(!timingSafeEqual(derived,row?.password_hash??dummyHash)||!row)throw failLogin();
   const token=randomBytes(32).toString('base64url');
   const expiresAt=new Date(now()+30*60*1000).toISOString();
   await query("INSERT INTO oa_private.fixture_member_sessions(member_id,token_hash,expires_at) VALUES($1,$2,$3) ON CONFLICT(member_id) DO UPDATE SET token_hash=excluded.token_hash,expires_at=excluded.expires_at",[row.id,digest(token),expiresAt]);
   return {token,expiresAt};
  });
 }
 async function verify(token){
  if(typeof token!=='string'||!tokenPattern.test(token))return null;
  const result=await query("SELECT a.id FROM oa_private.fixture_member_sessions s JOIN oa_private.fixture_member_accounts a ON a.id=s.member_id WHERE s.token_hash=$1 AND s.expires_at>$2",[digest(token),new Date(now()).toISOString()]);
  return result.rows.length===1?{user_id:result.rows[0].id,organization_id:syntheticIds.org,active:true,mfaVerified:false,localMember:true,sessionHash:digest(token)}:null;
 }
 async function accountFor({user_id,organization_id}){
  if(organization_id!==syntheticIds.org||!uuid.test(user_id??''))return null;
  const rows=(await query("SELECT id,username,plan_interest FROM oa_private.fixture_member_accounts WHERE id=$1",[user_id])).rows;
  if(rows.length!==1)return null;
  const {id,username,plan_interest}=rows[0];
  return {id,username,plan_interest,status:'account_created',membership:'pending_enrollment',benefits:'unavailable_pending_policy',billing:'disabled'};
 }
 async function logout(token){
  if(typeof token==='string'&&tokenPattern.test(token))await query("DELETE FROM oa_private.fixture_member_sessions WHERE token_hash=$1",[digest(token)]);
 }
 const api=Object.freeze({register,login,verify,accountFor,logout,dashboard,cart,guestRetail,checkin,appointments,serviceRequests,membershipReview,membershipPayment,purchaseCheckout,checkoutReview,checkoutRefunds,retailOperations,paidIvFulfillment,staffTimekeeping,expenses,financialReviews,financialReport,businessRegisters,memberTimeSelection:enableMemberTimeSelectionForTests===true});
 return brandLocalMemberAuth(api);
}
