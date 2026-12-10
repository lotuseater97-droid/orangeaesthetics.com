// Private synthetic API composition. Not a production authentication provider.
import {createHash,timingSafeEqual} from 'node:crypto';
import {BusinessError} from '../lib/business-api.mjs';
import {createOwnerReadService} from '../lib/owner-read-service.mjs';
import {createTransactionalBusinessService} from '../lib/transactional-business-service.mjs';
import {visibleWorkspaces} from '../lib/business-navigation.mjs';
import {allowedNext,requireIdempotencyKey} from '../lib/workflow-rules.mjs';
import {isLocalMemberAuth} from '../db/local-member-auth-brand.mjs';
import {syntheticIds} from '../lib/synthetic-business-store.mjs';

const tokenPattern=/^[A-Za-z0-9_-]{43,128}$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const exact=(obj,keys)=>obj&&Object.getPrototypeOf(obj)===Object.prototype&&Object.keys(obj).sort().join('|')===keys.slice().sort().join('|');
const hash=token=>createHash('sha256').update(token).digest();
const statuses={UNAUTHENTICATED:401,FORBIDDEN:403,VALIDATION:400,NOT_FOUND:404,CONFLICT:409,TOO_LARGE:413,MEDIA_TYPE:415,METHOD:405,RATE_LIMIT:429,INTERNAL:503};
const fail=(code,message)=>{throw new BusinessError(code,message);};
const json=(status,value,headers={})=>({status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY','content-security-policy':"default-src 'none'; frame-ancestors 'none'",...headers},body:JSON.stringify({synthetic:true,...value})});
const singleHeaders=['host','authorization','origin','sec-fetch-site','content-type','content-length','transfer-encoding','idempotency-key'];
const routeDefs=Object.freeze([
 {method:'GET',path:'/api/health',access:'loopback, no data'},
 {method:'GET',path:'/api/private/session',access:'verified synthetic member or MFA workforce'},
 {method:'GET',path:'/api/member/me',access:'own synthetic member account'},
 {method:'GET',path:'/api/owner/records',access:'MFA staff; financial registers owner only; assigned clinician/MA records'},
 {method:'GET',path:'/api/owner/overview',access:'MFA owner'},
 {method:'GET',path:'/api/owner/audit',access:'MFA owner'},
 {method:'GET',path:'/api/owner/expense-options',access:'MFA owner; synthetic categories and vendors'},
 {method:'POST',path:'/api/business/expenses',access:'MFA owner; synthetic draft only'},
 {method:'POST',path:'/api/business/expenses/:id/transition',access:'MFA owner; draft review only'}
]);
const registrationRoutes=Object.freeze([
 {method:'POST',path:'/api/demo-member/signup',access:'explicit disposable fixture; fake credentials only'},
 {method:'POST',path:'/api/demo-member/login',access:'explicit disposable fixture; fake credentials only'},
 {method:'POST',path:'/api/demo-member/logout',access:'own synthetic session'},
 {method:'GET',path:'/api/member/dashboard',access:'own registered demo member; read only'},
 {method:'GET',path:'/api/member/cart',access:'own registered demo member; draft only'},
 {method:'POST',path:'/api/member/cart/update',access:'own registered demo member; draft only'},
 {method:'POST',path:'/api/demo-guest-retail/checkout',access:'same-origin disposable retail-only draft'},
 {method:'GET',path:'/api/owner/guest-retail',access:'MFA fixture owner; demo contacts only'},
 {method:'GET',path:'/api/owner/test-customer-accounts',access:'MFA fixture owner; registered administrative retail lookup'},
 {method:'GET',path:'/api/owner/test-customer-history',access:'MFA fixture owner; exact account and explicit retail history links'},
 {method:'GET',path:'/api/owner/membership-review',access:'MFA fixture owner; disposable plan and retained ledger review'},
 {method:'POST',path:'/api/owner/guest-retail/suppress',access:'MFA fixture owner; suppress only'},
 {method:'POST',path:'/api/member/check-in/issue',access:'own registered demo member; opaque short-lived code'},
 {method:'POST',path:'/api/staff/check-in/scan',access:'MFA fixture staff; scan only'},
 {method:'GET',path:'/api/staff/check-in/history',access:'MFA fixture staff; own scan history and station arrival queue'},
 {method:'POST',path:'/api/demo-station/check-in',access:'expiring arrival-only station credential; native local client'},
 {method:'POST',path:'/api/appointment-request',access:'disposable public callback only; fictional data'},
 {method:'GET',path:'/api/member/service-requests',access:'own callback requests; no scheduling'},
 {method:'POST',path:'/api/member/service-requests/create',access:'own service interest and callback number'},
 {method:'GET',path:'/api/staff/service-requests',access:'MFA owner/manager callback queue'},
 {method:'GET',path:'/api/staff/service-requests/summary',access:'MFA owner/manager aggregate active callback counts'},
 {method:'POST',path:'/api/staff/service-requests/change',access:'MFA owner/manager callback lifecycle'},
 {method:'GET',path:'/api/staff/service-requests/slots',access:'MFA owner/manager; contacted callback internal availability'},
 {method:'POST',path:'/api/staff/service-requests/book',access:'MFA owner/manager; agreed callback appointment only'},
 {method:'GET',path:'/api/member/appointment-options',access:'test opt-in only; future time selection'},
 {method:'POST',path:'/api/member/appointment-request',access:'own demo account; administrative request'},
 {method:'POST',path:'/api/member/appointment-cancel',access:'own demo appointment; cancel only'},
 {method:'GET',path:'/api/staff/reception',access:'MFA owner/manager; current clinic-day appointments and unlinked scans'},
 {method:'POST',path:'/api/staff/reception/arrive',access:'MFA owner/manager; explicitly reviewed appointment arrival only'},
 {method:'GET',path:'/api/staff/schedule',access:'MFA owner/manager; local scheduling'},
 {method:'POST',path:'/api/staff/schedule/change',access:'MFA owner/manager; local reservation lifecycle'},
 {method:'POST',path:'/api/staff/schedule/handoff',access:'MFA owner/manager; reviewed same-time inactive provider handoff'},
 {method:'GET',path:'/api/staff/schedule/reschedule-slots',access:'MFA owner/manager; internal replacement time lookup'},
 {method:'POST',path:'/api/staff/schedule/reschedule',access:'MFA owner/manager; reviewed confirmed callback reschedule'}
]);
export const backendRoutes=({memberRegistration=false}={})=>structuredClone(memberRegistration?[...routeDefs,...registrationRoutes]:routeDefs);
function uniqueHeaders(req){
 const seen=new Set();
 for(let k=0;k<req.rawHeaders.length;k+=2){const name=req.rawHeaders[k].toLowerCase();if(singleHeaders.includes(name)){if(seen.has(name))fail('VALIDATION','Duplicate header');seen.add(name);}}
}
function parseTarget(req,origin){
 uniqueHeaders(req);
 const base=new URL(origin);
 if(req.headers.host!==base.host)fail('FORBIDDEN','Host not allowed');
 if(req.headers.origin!==undefined&&req.headers.origin!==origin)fail('FORBIDDEN','Origin not allowed');
 if(req.headers['sec-fetch-site']!==undefined&&!['same-origin','none'].includes(req.headers['sec-fetch-site']))fail('FORBIDDEN','Cross-site request');
 const raw=req.url;
 if(typeof raw!=='string'||raw.length>2048||!raw.startsWith('/')||raw.startsWith('//')||raw.includes('\\')||raw.includes('#'))fail('VALIDATION','Invalid target');
 const url=new URL(raw,origin),path=raw.split('?')[0];
 if(url.origin!==origin||url.pathname!==path||path.includes('%'))fail('VALIDATION','Invalid path');
 return url;
}
function readJson(req){
 if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type']??''))fail('MEDIA_TYPE','JSON required');
 const size=req.headers['content-length'];
 if(size!==undefined&&(!/^\d+$/.test(size)||!Number.isSafeInteger(Number(size))))fail('VALIDATION','Invalid body length');
 if(Number(size)>4096)fail('TOO_LARGE','Body too large');
 return new Promise((resolve,reject)=>{
  let n=0,large=false;const chunks=[];
  req.on('data',chunk=>{n+=chunk.length;if(n>4096){large=true;chunks.length=0;}else if(!large)chunks.push(chunk);});
  req.on('error',()=>reject(new BusinessError('VALIDATION','Invalid body')));
  req.on('end',()=>{
   if(large){reject(new BusinessError('TOO_LARGE','Body too large'));return;}
   try{const text=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks));resolve(JSON.parse(text));}
   catch{reject(new BusinessError('VALIDATION','Invalid JSON'));}
  });
 });
}
function queryParams(url,keys){
 if([...url.searchParams.keys()].some(k=>!keys.includes(k))||keys.some(k=>url.searchParams.getAll(k).length>1))fail('VALIDATION','Invalid query');
}
function offsetValue(url){const v=url.searchParams.get('offset');if(v===null)return 0;if(!/^(0|[1-9]\d{0,5})$/.test(v)||Number(v)>100000)fail('VALIDATION','Invalid page offset');return Number(v);}
function limitValue(url){
 const v=url.searchParams.get('limit');
 if(v===null)return 50;
 if(!/^[1-9]\d{0,2}$/.test(v)||Number(v)>100)fail('VALIDATION','Invalid limit');
 return Number(v);
}
export function createSyntheticRouter({store,sessions,memberAuth=null,now=()=>Date.now()}){
 if(store?.mode!=='synthetic'||!Array.isArray(sessions)||(!sessions.length&&!memberAuth)||typeof now!=='function'||(memberAuth!==null&&!isLocalMemberAuth(memberAuth)))throw TypeError('Explicit synthetic adapters required');
 const routes=backendRoutes({memberRegistration:!!memberAuth});
 if(memberAuth?.membershipPayment)routes.push({method:'POST',path:'/api/member/test-membership-checkout',access:'explicit disposable test only; own cart'});
 if(memberAuth?.checkoutReview&&memberAuth?.retailOperations)routes.push({method:'POST',path:'/api/demo-guest-retail/test-reserve',access:'same-origin synthetic retail reservation only'},{method:'POST',path:'/api/demo-guest-retail/test-confirm',access:'same-origin synthetic guest capability confirmation'},{method:'POST',path:'/api/demo-guest-retail/test-recover',access:'same-origin synthetic guest capability recovery'},{method:'POST',path:'/api/member/test-guest-order-link',access:'authenticated fixture member and private guest order code; history only'});
 if(memberAuth?.purchaseCheckout)routes.push({method:'POST',path:'/api/member/test-purchase-checkout',access:'explicit disposable test only; own cart'});
 if(memberAuth?.checkoutReview)routes.push({method:'GET',path:'/api/member/test-orders',access:'own disposable test orders'},{method:'POST',path:'/api/member/test-checkout-confirm',access:'explicit local simulator only'},{method:'GET',path:'/api/owner/test-commerce',access:'MFA owner disposable accounting'},{method:'POST',path:'/api/owner/test-refund',access:'MFA owner explicit synthetic refund'},{method:'POST',path:'/api/member/test-membership-cancel',access:'own disposable renewal cancellation'});
 if(memberAuth?.retailOperations)routes.push({method:'GET',path:'/api/member/test-stock',access:'own demo member stock availability'},{method:'GET',path:'/api/owner/test-retail',access:'MFA owner retail stock'},{method:'POST',path:'/api/owner/test-retail-receive',access:'MFA owner test stock receipt'},{method:'POST',path:'/api/owner/test-retail-return',access:'MFA owner reviewed physical return'},{method:'POST',path:'/api/staff/test-retail-fulfill',access:'MFA owner or manager test skincare handoff'},{method:'GET',path:'/api/staff/test-retail-pickups',access:'MFA owner or manager minimal skincare pickup queue'});
 if(memberAuth?.retailOperations)routes.push({method:'GET',path:'/api/staff/test-purchasing',access:'MFA owner/manager disposable procurement'},{method:'POST',path:'/api/staff/test-purchase-create',access:'MFA owner/manager reviewed purchase request'},{method:'POST',path:'/api/staff/test-purchase-change',access:'independent approved purchase transition'},{method:'POST',path:'/api/owner/test-purchase-receive',access:'reviewed partial supplier receipt'},{method:'POST',path:'/api/owner/test-reorder-policy',access:'MFA owner inventory reorder policy'},{method:'POST',path:'/api/owner/test-purchase-reduce',access:'MFA owner reviewed undelivered quantity reduction'});
 if(memberAuth?.paidIvFulfillment)routes.push({method:'GET',path:'/api/staff/test-paid-iv',access:'verified test staff IV workflow'},{method:'POST',path:'/api/staff/test-paid-iv/authorize',access:'fixture clinician separate review'},{method:'POST',path:'/api/staff/test-paid-iv/complete',access:'fixture clinician separate completion'});
 if(memberAuth?.staffTimekeeping)routes.push({method:'GET',path:'/api/staff/test-time',access:'own staff time records'},{method:'POST',path:'/api/staff/test-time/clock',access:'own server-time punch'},{method:'POST',path:'/api/staff/test-time/correction',access:'own correction request'},{method:'GET',path:'/api/owner/test-time',access:'owner workforce time review'},{method:'POST',path:'/api/owner/test-time/correction',access:'owner reviewed correction'},{method:'POST',path:'/api/owner/test-time/rate',access:'owner fixture pay rate'},{method:'GET',path:'/api/staff/test-time/week',access:'own or owner weekly wage preview'},{method:'POST',path:'/api/staff/test-time/submit',access:'own weekly submission'},{method:'POST',path:'/api/owner/test-time/offboard-submit',access:'owner reviewed preparation for revoked staff'},{method:'POST',path:'/api/owner/test-time/offboard-correction',access:'owner reviewed correction request for revoked staff'},{method:'GET',path:'/api/staff/test-time/sheets',access:'own or owner timesheet review'},{method:'POST',path:'/api/owner/test-time/decide',access:'owner timesheet and premium review'},{method:'GET',path:'/api/owner/test-time/export',access:'owner current approved payroll preparation'});
 if(memberAuth?.expenses)routes.push({method:'GET',path:'/api/owner/test-expenses/report',access:'MFA owner dated synthetic expense report'},{method:'POST',path:'/api/owner/test-expenses/paid',access:'MFA owner records invented paid expense evidence'});
 if(memberAuth?.financialReviews)routes.push({method:'GET',path:'/api/owner/test-finance-reviews',access:'MFA owner disposable accounting evidence'},{method:'POST',path:'/api/owner/test-finance-reviews/refund',access:'allocate existing verified test refund'},{method:'POST',path:'/api/owner/test-finance-reviews/membership',access:'review test membership earned amount'},{method:'POST',path:'/api/owner/test-finance-reviews/iv-cost',access:'review completed synthetic IV direct cost'});
 if(memberAuth?.financialReport)routes.push({method:'GET',path:'/api/owner/test-financial-report',access:'MFA owner persistent dated test reporting'},{method:'GET',path:'/api/owner/test-close-preparation',access:'MFA owner financial close evidence preview'},{method:'POST',path:'/api/owner/test-close-preparation/review',access:'MFA owner retained close preparation only'});
 if(memberAuth?.businessRegisters)routes.push({method:'GET',path:'/api/owner/test-cash-deposit-evidence',access:'MFA owner gross cash/check deposit evidence'},{method:'POST',path:'/api/owner/test-cash-deposit-review',access:'MFA owner retained gross deposit evidence'},{method:'GET',path:'/api/owner/test-merchant-evidence',access:'MFA owner synthetic deposit evidence'},{method:'POST',path:'/api/owner/test-merchant-deposit-review',access:'MFA owner retained synthetic net settlement review'},{method:'GET',path:'/api/owner/test-accounting-options',access:'MFA owner reviewed accounting exceptions'},{method:'POST',path:'/api/owner/test-manual-recognition',access:'MFA owner retained manual receipt recognition'},{method:'POST',path:'/api/owner/test-manual-refund',access:'MFA owner retained already-returned receipt evidence'},{method:'POST',path:'/api/owner/test-expense-date-review',access:'MFA owner retained paid expense date review'},{method:'POST',path:'/api/owner/test-expense-classification-review',access:'MFA owner retained ordinary expense classification'},{method:'GET',path:'/api/staff/test-team',access:'MFA owner or manager persistent roster'},{method:'POST',path:'/api/owner/test-team-review',access:'MFA owner reviewed roster metadata'},{method:'POST',path:'/api/owner/test-team-revoke',access:'MFA owner reviewed permanent fixture revocation'},{method:'POST',path:'/api/staff/test-task-reassign',access:'MFA owner or manager reviewed task handoff'},{method:'GET',path:'/api/staff/test-vendors',access:'MFA owner or manager vendor directory'},{method:'POST',path:'/api/owner/test-vendor-create',access:'MFA owner reviewed invented vendor'},{method:'GET',path:'/api/owner/test-invoice-options',access:'MFA owner invented invoice options'},{method:'POST',path:'/api/owner/test-invoice-create',access:'MFA owner invented invoice draft'},{method:'POST',path:'/api/owner/test-invoice-change',access:'MFA owner non-commerce invoice review'},{method:'POST',path:'/api/owner/test-invoice-receipt',access:'MFA owner records already received synthetic payment'},{method:'POST',path:'/api/staff/test-task-create',access:'MFA owner/manager invented task'},{method:'POST',path:'/api/staff/test-task-change',access:'MFA authorized task transition'},{method:'GET',path:'/api/owner/test-supplier-options',access:'MFA owner supplier matching evidence'},{method:'POST',path:'/api/owner/test-supplier-match',access:'MFA owner reviewed exact inventory expense match'},{method:'POST',path:'/api/owner/test-supplier-release',access:'MFA owner retained supplier evidence correction'},{method:'GET',path:'/api/owner/test-cost-evidence',access:'MFA owner current cost evidence'},{method:'POST',path:'/api/owner/test-cost-evidence/review',access:'MFA owner reviewed IV cost or fee evidence allocation'});
 if(memberAuth?.staffTimekeeping)routes.push({method:'POST',path:'/api/owner/test-time/reopen',access:'MFA owner retained premium approval correction'},{method:'POST',path:'/api/owner/test-time/overnight-review',access:'MFA owner reviewed ordinary overnight allocation'},{method:'POST',path:'/api/owner/test-time/rate-correction',access:'MFA owner retained rate correction'},{method:'POST',path:'/api/owner/test-time/weighted-rate-review',access:'MFA owner reviewed hourly-only weighted rate'},{method:'GET',path:'/api/owner/test-time/payroll-matches',access:'MFA owner current reviewed payroll expense evidence'},{method:'POST',path:'/api/owner/test-time/payroll-match',access:'MFA owner matches gross payroll expense to approved week'});
 const trusted=sessions.map(s=>{
  if(!tokenPattern.test(s.token??'')||!uuid.test(s.user_id??'')||!uuid.test(s.organization_id??'')||!Number.isSafeInteger(s.expiresAt)||typeof s.mfaVerified!=='boolean'||typeof s.active!=='boolean')throw TypeError('Invalid synthetic session');
  return {digest:hash(s.token),user_id:s.user_id,organization_id:s.organization_id,expiresAt:s.expiresAt,mfaVerified:s.mfaVerified,active:s.active};
 });
 if(new Set(trusted.map(s=>s.digest.toString('hex'))).size!==trusted.length)throw TypeError('Duplicate synthetic session token');
 async function verify(token){
  if(typeof token!=='string'||!tokenPattern.test(token))return null;
  const digest=hash(token),s=trusted.find(x=>timingSafeEqual(x.digest,digest));
  if(!s)return memberAuth?memberAuth.verify(token):null;
  if(!s.active||s.expiresAt<=now())return null;
  return {user_id:s.user_id,organization_id:s.organization_id,mfaVerified:s.mfaVerified,active:true};
 }
 async function identity(token){
  const s=await verify(token);
  if(!s)fail('UNAUTHENTICATED','Verified session required');
  if(s.localMember===true){
   const account=await memberAuth.accountFor(s);
   if(!account)fail('FORBIDDEN','Active demo account required');
   return {...s,role:'member',permissions:[],account};
  }
  const staff=await store.findStaff(s);
  if(staff?.active===true){
   if(s.mfaVerified!==true)fail('FORBIDDEN','Verified workforce MFA required');
   if(memberAuth?.businessRegisters&&s.organization_id===syntheticIds.org&&!await memberAuth.businessRegisters.staffAccess(s,staff.role))fail('FORBIDDEN','Fixture workforce access revoked');
   return {...s,role:staff.role,permissions:[]};
  }
  const member=await store.findMember(s);
  if(member?.active===true)return {...s,role:'member',permissions:[]};
  fail('FORBIDDEN','Active organization membership required');
 }
 async function workforce(token){
  const a=await identity(token);if(a.role==='member')fail('FORBIDDEN','Workforce required');return a;
 }
 async function owner(token){
  const a=await workforce(token);if(a.role!=='owner')fail('FORBIDDEN','Owner required');return a;
 }
 const read=createOwnerReadService({resolveActor:workforce,listRecords:store.listRecords});
 const writes=createTransactionalBusinessService({
  verifySession:async token=>{const a=await owner(token);return {user_id:a.user_id,organization_id:a.organization_id,active:true};},
  lookupStaff:store.findStaff,withTransaction:store.withTransaction
 });
 const getToken=req=>{const m=/^Bearer ([A-Za-z0-9_-]{43,128})$/.exec(req.headers.authorization??'');if(!m)fail('UNAUTHENTICATED','Bearer required');return m[1];};
 return async function handle(req,origin){
  try{
   const url=parseTarget(req,origin),path=url.pathname,method=req.method;
   const transition=/^\/api\/business\/expenses\/([0-9a-f-]{36})\/transition$/i.exec(path);
   const route=routes.find(r=>r.path===path||(transition&&r.path.endsWith('/:id/transition')));
   if(!route)fail('NOT_FOUND','Route unavailable');
   if(method!==route.method)return json(405,{error:'METHOD'},{allow:route.method});
   if(method==='GET'&&((req.headers['content-length']!==undefined&&req.headers['content-length']!=='0')||req.headers['transfer-encoding']!==undefined))fail('VALIDATION','GET body prohibited');
   if(path==='/api/health'){queryParams(url,[]);return json(200,{status:'ready',mode:'synthetic',production:false,memberRegistration:!!memberAuth,fixtureTokenAccess:trusted.length>0,...(memberAuth?.checkoutReview&&memberAuth?.retailOperations?{guestPurchaseSimulation:true}:{})});}
   if(path==='/api/appointment-request'){
    queryParams(url,[]);
    if(req.headers.origin!==origin||req.headers.authorization!==undefined)fail('FORBIDDEN','Anonymous same-origin fixture required');
    const payload=await readJson(req);
    if(!exact(payload,['name','email','phone','service','website']))fail('VALIDATION','Invalid public callback fields');
    await memberAuth.serviceRequests.guestRequest(payload);
    return json(200,{message:'Received'});
   }
   if(path==='/api/demo-guest-retail/test-reserve'||path==='/api/demo-guest-retail/test-confirm'||path==='/api/demo-guest-retail/test-recover'){
    queryParams(url,[]);
    if(req.headers.origin!==origin||req.headers.authorization!==undefined)fail('FORBIDDEN','Anonymous same-origin fixture required');
    const payload=await readJson(req);
    if(path.endsWith('test-reserve')){
     if(!exact(payload,['request_id','first_name','last_name','email','items','email_marketing','checkout_token']))fail('VALIDATION','Invalid guest quote fields');
     return json(200,{draft:await memberAuth.guestRetail.capture(payload,{purchaseCheckout:memberAuth.purchaseCheckout,checkout_token:payload.checkout_token})});
    }
    if(path.endsWith('test-recover')){
     if(!exact(payload,['order_id','checkout_token']))fail('VALIDATION','Invalid guest recovery proof');
     return json(200,{checkout:await memberAuth.checkoutReview.recoverGuest(payload)});
    }
    if(!exact(payload,['order_id','checkout_token','expected_amount_cents']))fail('VALIDATION','Invalid guest payment confirmation');
    return json(200,{checkout:await memberAuth.checkoutReview.confirmGuest(payload)});
   }
   if(path==='/api/demo-guest-retail/checkout'){
    queryParams(url,[]);
    if(req.headers.origin!==origin||req.headers.authorization!==undefined)fail('FORBIDDEN','Anonymous same-origin fixture required');
    const payload=await readJson(req);
    if(!exact(payload,['request_id','first_name','last_name','email','items','email_marketing']))fail('VALIDATION','Invalid guest fields');
    return json(200,{draft:await memberAuth.guestRetail.capture(payload)});
   }
   if(path.startsWith('/api/demo-member/')){
    queryParams(url,[]);
    if(!memberAuth||req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');
    const payload=await readJson(req);
    if(path==='/api/demo-member/signup'){
     if(!exact(payload,['username','password'])&&!exact(payload,['username','password','plan_interest']))fail('VALIDATION','Invalid registration fields');
     return json(201,{account:await memberAuth.register({plan_interest:'undecided',...payload})});
    }
    if(path==='/api/demo-member/login'){
     if(!exact(payload,['username','password']))fail('VALIDATION','Invalid login fields');
     return json(200,await memberAuth.login(payload));
    }
    if(path==='/api/demo-member/logout'){
     if(!exact(payload,[]))fail('VALIDATION','Invalid logout fields');
     const token=getToken(req);if(!(await memberAuth.verify(token)))fail('UNAUTHENTICATED','Registered demo session required');await memberAuth.logout(token);return json(200,{signedOut:true});
    }
   }
   if(path==='/api/demo-station/check-in'){
    queryParams(url,[]);
    if(req.headers.origin!==undefined||req.headers['sec-fetch-site']!==undefined)fail('FORBIDDEN','Native station client required');
    const match=/^Bearer (oas1_[A-Za-z0-9_-]{43})$/.exec(req.headers.authorization??'');
    if(!match)fail('UNAUTHENTICATED','Station authorization required');
    const payload=await readJson(req);if(!exact(payload,['token']))fail('VALIDATION','Invalid station scan fields');
    return json(200,{arrival:await memberAuth.checkin.scanStation(match[1],payload)});
   }
   const token=getToken(req),actor=await identity(token);
   if(path==='/api/private/session'){queryParams(url,[]);return json(200,{role:actor.role,workspaces:actor.role==='member'?[]:visibleWorkspaces(actor.role),member:actor.role==='member',registeredMember:actor.localMember===true,persistentRegisters:!!memberAuth?.businessRegisters&&actor.organization_id===syntheticIds.org&&actor.role!=='member',guestRetailEnabled:!!memberAuth&&actor.role==='owner'&&actor.organization_id===syntheticIds.org,staffCheckinEnabled:!!memberAuth&&actor.organization_id===syntheticIds.org&&['owner','manager','clinician','ma'].includes(actor.role),scheduleEnabled:!!memberAuth&&actor.organization_id===syntheticIds.org&&['owner','manager'].includes(actor.role),memberTimeSelection:actor.localMember===true&&memberAuth?.memberTimeSelection===true,...(memberAuth?.checkoutReview?{checkoutSimulation:actor.localMember===true,commerceReview:actor.role==='owner'&&actor.organization_id===syntheticIds.org}:{}) ,...(memberAuth?.retailOperations?{retailOperations:actor.organization_id===syntheticIds.org&&(actor.localMember===true||actor.role==='owner'),procurementEnabled:actor.organization_id===syntheticIds.org&&['owner','manager'].includes(actor.role)}:{}) ,...(memberAuth?.paidIvFulfillment?{paidIvFulfillment:actor.organization_id===syntheticIds.org&&['owner','manager','clinician'].includes(actor.role)}:{}) ,...(memberAuth?.staffTimekeeping?{staffTimekeeping:actor.organization_id===syntheticIds.org&&['owner','manager','clinician','ma'].includes(actor.role)}:{}) ,...(memberAuth?.expenses?{persistentExpenses:actor.organization_id===syntheticIds.org&&actor.role==='owner'}:{})});}
   if(path==='/api/owner/membership-review'){
    queryParams(url,[]);await owner(token);return json(200,{review:await memberAuth.membershipReview(actor)});
   }
   if(path==='/api/owner/test-customer-accounts'||path==='/api/owner/test-customer-history'){
    await owner(token);
    if(path.endsWith('accounts')){queryParams(url,['search','offset']);return json(200,{directory:await memberAuth.guestRetail.accounts(actor,{search:url.searchParams.get('search')??'',offset:offsetValue(url)})});}
    queryParams(url,['member_id','offset']);return json(200,{history:await memberAuth.guestRetail.accountHistory(actor,{member_id:url.searchParams.get('member_id'),offset:offsetValue(url)})});
   }
   if(path==='/api/owner/guest-retail'||path==='/api/owner/guest-retail/suppress'){
    await owner(token);
    if(path==='/api/owner/guest-retail'){queryParams(url,['search','offset']);return json(200,await memberAuth.guestRetail.list(actor,{search:url.searchParams.get('search')??'',offset:offsetValue(url)}));}
    queryParams(url,[]);
    if(req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');
    const payload=await readJson(req);
    if(!exact(payload,['draft_id']))fail('VALIDATION','Invalid suppression fields');
    return json(200,await memberAuth.guestRetail.suppress(actor,payload));
   }
   if(path==='/api/member/me'){queryParams(url,[]);if(actor.role!=='member')fail('FORBIDDEN','Member required');return json(200,{account:actor.account??{id:actor.user_id,status:'synthetic',benefits:'unavailable_pending_policy',billing:'disabled'}});}
   if(path==='/api/member/check-in/issue'){
    queryParams(url,[]);if(actor.role!=='member'||actor.localMember!==true)fail('FORBIDDEN','Registered demo member required');
    if(req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');
    const payload=await readJson(req);if(!exact(payload,[]))fail('VALIDATION','Invalid issue fields');
    return json(200,{credential:await memberAuth.checkin.issue(actor)});
   }
   if(path==='/api/staff/check-in/scan'||path==='/api/staff/check-in/history'){
    queryParams(url,[]);await workforce(token);
    if(path.endsWith('/history'))return json(200,await memberAuth.checkin.list(actor));
    if(req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');
    const payload=await readJson(req);if(!exact(payload,['token']))fail('VALIDATION','Invalid scan fields');
    return json(200,{checkin:await memberAuth.checkin.scan(actor,payload)});
   }
   if(path.startsWith('/api/staff/test-time')||path.startsWith('/api/owner/test-time')){
    await workforce(token);const service=memberAuth.staffTimekeeping,isOwner=path.startsWith('/api/owner/');
    if(isOwner)await owner(token);
    if(path==='/api/staff/test-time/week'){queryParams(url,['staff_id','week_start']);return json(200,{week:await service.preview(actor,{staff_id:url.searchParams.get('staff_id'),week_start:url.searchParams.get('week_start')})});}
    if(path==='/api/owner/test-time/payroll-matches'){queryParams(url,[]);return json(200,{matches:await service.payrollMatches(actor)});}
    if(path==='/api/owner/test-time/export'){queryParams(url,['week_start']);return json(200,{export:await service.exportWeek(actor,{week_start:url.searchParams.get('week_start')})});}
    if(path==='/api/staff/test-time/sheets'){queryParams(url,[]);return json(200,{sheets:await service.sheets(actor)});}
    queryParams(url,[]);
    if(method==='GET')return json(200,{time:isOwner?await service.owner(actor):await service.own(actor)});
    if(req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');const body=await readJson(req);
    if(path==='/api/staff/test-time/clock'){if(!exact(body,['action','request_id','off_duty_reviewed']))fail('VALIDATION','Invalid clock fields');return json(200,{result:await service.clock(actor,body)});}
    if(path==='/api/staff/test-time/correction'){if(!exact(body,['request_id','date','kind','reason']))fail('VALIDATION','Invalid correction request');return json(200,{result:await service.requestCorrection(actor,body)});}
    if(path==='/api/owner/test-time/rate'){if(!exact(body,['staff_id','request_id','effective_date','hourly_cents','reason']))fail('VALIDATION','Invalid rate fields');return json(200,{result:await service.rate(actor,body)});}
    if(path==='/api/owner/test-time/correction'){if(!exact(body,['staff_id','request_id','correction_id','decision','note','operation','instant','start','end','original','replacement']))fail('VALIDATION','Invalid correction decision');return json(200,{result:await service.decideCorrection(actor,body)});}
    if(path==='/api/owner/test-time/offboard-submit'){if(!exact(body,['staff_id','week_start','request_id','expected_time_digest','review_note','reviewed']))fail('VALIDATION','Invalid owner payroll preparation');return json(200,{result:await service.offboardSubmit(actor,body)});}
    if(path==='/api/owner/test-time/offboard-correction'){if(!exact(body,['staff_id','request_id','date','kind','reason','reviewed']))fail('VALIDATION','Invalid owner correction request');return json(200,{result:await service.offboardCorrectionRequest(actor,body)});}
    if(path==='/api/staff/test-time/submit'){if(!exact(body,['week_start','request_id']))fail('VALIDATION','Invalid timesheet submission');return json(200,{result:await service.submit(actor,body)});}
    if(path==='/api/owner/test-time/rate-correction'){if(!exact(body,['staff_id','request_id','effective_date','expected_rate_id','hourly_cents','review_note','reviewed']))fail('VALIDATION','Invalid rate correction');return json(200,{result:await service.rateCorrection(actor,body)});}
    if(path==='/api/owner/test-time/weighted-rate-review'){if(!exact(body,['staff_id','week_start','request_id','expected_review_id','evidence_digest','review_note','reviewed','hourly_only_confirmed']))fail('VALIDATION','Invalid weighted rate review');return json(200,{result:await service.reviewWeightedRate(actor,body)});}
    if(path==='/api/owner/test-time/overnight-review'){if(!exact(body,['staff_id','week_start','request_id','expected_review_id','evidence_digest','review_note','reviewed']))fail('VALIDATION','Invalid overnight review');return json(200,{result:await service.reviewOvernight(actor,body)});}
    if(path==='/api/owner/test-time/reopen'){if(!exact(body,['id','request_id','note','reviewed']))fail('VALIDATION','Invalid approval correction');return json(200,{result:await service.reopenSheet(actor,body)});}
    if(path==='/api/owner/test-time/payroll-match'){if(!exact(body,['request_id','week_start','expense_id','expected_match_id','expected_approval_digest','review_note','reviewed']))fail('VALIDATION','Invalid payroll match');return json(200,{result:await service.matchPayroll(actor,body)});}
    if(path==='/api/owner/test-time/decide'){if(!exact(body,['id','request_id','decision','note','meal_premium_days','rest_premium_days','reviewed']))fail('VALIDATION','Invalid timesheet decision');return json(200,{result:await service.decideSheet(actor,body)});}
    fail('NOT_FOUND','Unknown timekeeping operation');
   }
   if(path==='/api/staff/test-paid-iv'||path==='/api/staff/test-paid-iv/authorize'||path==='/api/staff/test-paid-iv/complete'){
    queryParams(url,[]);await workforce(token);
    if(method==='GET')return json(200,{iv:await memberAuth.paidIvFulfillment.list(actor)});
    if(req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');const body=await readJson(req);
    if(path.endsWith('/authorize')){if(!exact(body,['order_id','appointment_id','identity_reviewed','clinical_reviewed','single_base_reviewed']))fail('VALIDATION','Invalid synthetic IV review');return json(200,{iv:await memberAuth.paidIvFulfillment.authorize(actor,body)});}
    if(!exact(body,['order_id','reviewed_completion']))fail('VALIDATION','Invalid synthetic IV completion');return json(200,{iv:await memberAuth.paidIvFulfillment.complete(actor,body)});
   }
   if(path==='/api/member/test-stock'){queryParams(url,[]);return json(200,{stock:await memberAuth.retailOperations.availability(actor)});}
   if(path==='/api/staff/test-retail-pickups'){queryParams(url,['order_id','offset']);await workforce(token);return json(200,{pickups:await memberAuth.retailOperations.pickupQueue(actor,{order_id:url.searchParams.get('order_id'),offset:offsetValue(url)})});}
   if(path==='/api/owner/test-retail'){queryParams(url,[]);await owner(token);return json(200,{stock:await memberAuth.retailOperations.owner(actor)});}
   if(path==='/api/owner/test-retail-return'){
    queryParams(url,[]);await owner(token);if(req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');const payload=await readJson(req);
    if(!exact(payload,['order_id','sku','quantity','disposition','reason','request_id','reviewed']))fail('VALIDATION','Invalid test return');return json(200,{return:await memberAuth.retailOperations.recordReturn(actor,payload)});
   }
   if(path==='/api/owner/test-retail-receive'||path==='/api/staff/test-retail-fulfill'){
    queryParams(url,[]);await workforce(token);if(req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');
    const payload=await readJson(req);
    if(path.endsWith('receive')){await owner(token);if(!exact(payload,['sku','quantity','request_id'])&&!exact(payload,['sku','quantity','request_id','unit_cost_cents']))fail('VALIDATION','Invalid stock receipt');return json(200,{receipt:await memberAuth.retailOperations.receive(actor,payload)});}
    if(!exact(payload,['order_id']))fail('VALIDATION','Invalid retail fulfillment');return json(200,{fulfillment:await memberAuth.retailOperations.fulfill(actor,payload)});
   }
   if(path==='/api/owner/test-refund'){
    queryParams(url,[]);await owner(token);if(req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');
    const payload=await readJson(req);if(!exact(payload,['kind','order_id','request_id','amount_cents','expected_refunded_cents','reason']))fail('VALIDATION','Invalid synthetic refund fields');
    return json(200,{refund:await memberAuth.checkoutReview.refund(actor,payload)});
   }
   if(path==='/api/owner/test-commerce'){queryParams(url,[]);await owner(token);return json(200,{commerce:await memberAuth.checkoutReview.owner(actor)});}
   if(path==='/api/member/test-membership-cancel'){
    queryParams(url,[]);if(actor.role!=='member'||actor.localMember!==true||req.headers.origin!==origin)fail('FORBIDDEN','Registered same-origin demo member required');
    const payload=await readJson(req);if(!exact(payload,['subscription_id']))fail('VALIDATION','Invalid test cancellation fields');
    return json(200,{cancellation:await memberAuth.membershipPayment.cancel(actor,payload)});
   }
   if(path==='/api/member/test-guest-order-link'){
    queryParams(url,[]);if(actor.role!=='member'||actor.localMember!==true||req.headers.origin!==origin)fail('FORBIDDEN','Registered same-origin demo member required');
    const payload=await readJson(req);if(!exact(payload,['order_id','checkout_token','reviewed']))fail('VALIDATION','Invalid guest history linkage fields');
    return json(200,{link:await memberAuth.checkoutReview.claimGuest(actor,payload)});
   }
   if(path==='/api/member/test-orders'||path==='/api/member/test-checkout-confirm'){
    queryParams(url,[]);if(actor.role!=='member'||actor.localMember!==true)fail('FORBIDDEN','Registered demo member required');
    if(path.endsWith('test-orders'))return json(200,{orders:await memberAuth.checkoutReview.own(actor)});
    if(req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');
    const payload=await readJson(req);if(!exact(payload,['kind','order_id','expected_amount_cents']))fail('VALIDATION','Invalid test confirmation');
    return json(200,{checkout:await memberAuth.checkoutReview.confirm(actor,payload)});
   }
   if(path==='/api/member/test-purchase-checkout'){
    queryParams(url,[]);if(actor.role!=='member'||actor.localMember!==true||req.headers.origin!==origin)fail('FORBIDDEN','Registered same-origin demo member required');
    const payload=await readJson(req);if(!exact(payload,['expected_revision']))fail('VALIDATION','Invalid test checkout fields');
    return json(200,{checkout:await memberAuth.purchaseCheckout.reserve(actor,payload)});
   }
   if(path==='/api/member/test-membership-checkout'){
    queryParams(url,[]);if(actor.role!=='member'||actor.localMember!==true||req.headers.origin!==origin)fail('FORBIDDEN','Registered same-origin demo member required');
    const payload=await readJson(req);if(!exact(payload,['expected_revision'])&&!(memberAuth.checkoutReview&&exact(payload,['expected_revision','separate'])&&payload.separate===true))fail('VALIDATION','Invalid test checkout fields');
    return json(200,{checkout:await memberAuth.membershipPayment.reserve(actor,payload)});
   }
   if(path==='/api/member/cart'||path==='/api/member/cart/update'){
    queryParams(url,[]);if(actor.role!=='member'||actor.localMember!==true)fail('FORBIDDEN','Registered demo member required');
    if(path==='/api/member/cart')return json(200,{cart:await memberAuth.cart.read(actor)});
    if(req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');
    const payload=await readJson(req);
    if(!exact(payload,['operation','items','expected_revision']))fail('VALIDATION','Invalid cart fields');
    return json(200,{cart:await memberAuth.cart.change(actor,payload)});
   }
   if(path==='/api/staff/service-requests/summary'){
    queryParams(url,[]);return json(200,{summary:await memberAuth.serviceRequests.summary(actor)});
   }
   if(path==='/api/staff/service-requests/slots'){
    queryParams(url,['id','date']);
    return json(200,{options:await memberAuth.appointments.callbackSlots(actor,{id:url.searchParams.get('id'),date:url.searchParams.get('date')})});
   }
   if(path==='/api/staff/service-requests/book'){
    queryParams(url,[]);if(req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');
    const payload=await readJson(req);
    if(!exact(payload,['id','starts_at','resource','agreed']))fail('VALIDATION','Invalid staff booking fields');
    return json(200,{appointment:await memberAuth.appointments.bookCallback(actor,payload)});
   }
   if(path==='/api/member/service-requests'||path==='/api/staff/service-requests'||path==='/api/member/service-requests/create'||path==='/api/staff/service-requests/change'){
    if(path==='/api/staff/service-requests'){queryParams(url,['status','offset','search']);return json(200,{requests:await memberAuth.serviceRequests.queue(actor,{status:url.searchParams.get('status')??'all',offset:offsetValue(url),search:url.searchParams.get('search')??''})});}
    queryParams(url,[]);
    if(path==='/api/member/service-requests')return json(200,{requests:await memberAuth.serviceRequests.own(actor)});
    if(req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');
    const payload=await readJson(req);
    if(path.endsWith('/create')){
     if(!exact(payload,['service_code','callback_phone','request_id']))fail('VALIDATION','Invalid callback fields');
     return json(200,{request:await memberAuth.serviceRequests.request(actor,payload)});
    }
    if(!exact(payload,['id','from_status','to_status']))fail('VALIDATION','Invalid callback status fields');
    return json(200,{request:await memberAuth.serviceRequests.change(actor,payload)});
   }
   if(path==='/api/member/appointment-options'){
    if(memberAuth.memberTimeSelection!==true)fail('FORBIDDEN','Online time selection disabled');
    if(actor.role!=='member'||actor.localMember!==true)fail('FORBIDDEN','Registered demo member required');
    if(url.search===''){return json(200,{options:memberAuth.appointments.options()});}
    queryParams(url,['date','service_code']);return json(200,{options:await memberAuth.appointments.available(actor,{date:url.searchParams.get('date'),service_code:url.searchParams.get('service_code')})});
   }
   if(path==='/api/staff/schedule/reschedule-slots'){queryParams(url,['appointment_id','date']);await workforce(token);return json(200,{options:await memberAuth.appointments.rescheduleSlots(actor,{appointment_id:url.searchParams.get('appointment_id'),date:url.searchParams.get('date')})});}
   if(path==='/api/staff/schedule/reschedule'){queryParams(url,[]);await workforce(token);if(req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');const payload=await readJson(req);if(!exact(payload,['request_id','appointment_id','expected_starts_at','expected_resource','expected_revision','starts_at','resource','review_note','reviewed','agreed']))fail('VALIDATION','Invalid reviewed reschedule');return json(200,{appointment:await memberAuth.appointments.reschedule(actor,payload)});}
   if(path==='/api/staff/schedule/handoff'){
    queryParams(url,[]);await workforce(token);if(req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');
    const payload=await readJson(req);if(!exact(payload,['request_id','appointment_id','expected_status','expected_resource','resource','review_note','reviewed','agreed']))fail('VALIDATION','Invalid reviewed appointment handoff');
    return json(200,{appointment:await memberAuth.appointments.handoff(actor,payload)});
   }
   if(path==='/api/member/appointment-request'||path==='/api/member/appointment-cancel'||path==='/api/staff/schedule/change'){
    queryParams(url,[]);if(req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');
    const payload=await readJson(req);
    if(path==='/api/member/appointment-request'){
     if(memberAuth.memberTimeSelection!==true)fail('FORBIDDEN','Online time selection disabled');
     if(!exact(payload,['service_code','requested_at','request_id']))fail('VALIDATION','Invalid appointment fields');
     return json(200,{appointment:await memberAuth.appointments.request(actor,payload)});
    }
    if(path==='/api/member/appointment-cancel'){
     if(!exact(payload,['appointment_id','from_status']))fail('VALIDATION','Invalid cancellation fields');
     return json(200,{appointment:await memberAuth.appointments.change(actor,{...payload,to_status:'cancelled'},true)});
    }
    if(!exact(payload,['appointment_id','from_status','to_status','resource']))fail('VALIDATION','Invalid schedule fields');
    return json(200,{appointment:await memberAuth.appointments.change(actor,payload)});
   }
   if(path==='/api/staff/reception'||path==='/api/staff/reception/arrive'){
    queryParams(url,[]);
    if(path==='/api/staff/reception')return json(200,{reception:await memberAuth.appointments.reception(actor)});
    if(req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');
    const payload=await readJson(req);
    if(!exact(payload,['appointment_id','scan_id','reviewed']))fail('VALIDATION','Invalid arrival fields');
    return json(200,{arrival:await memberAuth.appointments.arrive(actor,payload)});
   }
   if(path==='/api/staff/schedule'){
    queryParams(url,['date']);const date=url.searchParams.get('date')??memberAuth.appointments.options().today;
    return json(200,{schedule:await memberAuth.appointments.list(actor,{date})});
   }
   if(path==='/api/member/dashboard'){
    queryParams(url,[]);if(actor.role!=='member'||actor.localMember!==true)fail('FORBIDDEN','Registered demo member required');
    return json(200,{dashboard:await memberAuth.dashboard(actor)});
   }
   if(path==='/api/owner/records'){
    queryParams(url,['collection','limit']);await workforce(token);
    const collection=url.searchParams.get('collection'),limit=limitValue(url);
    if(['invoices','expenses','payments'].includes(collection))await owner(token);
    if(collection==='expenses'&&memberAuth?.expenses&&actor.organization_id===syntheticIds.org)return json(200,{collection,limit,...await memberAuth.expenses.list(actor,{limit})});
    if(memberAuth?.businessRegisters&&actor.organization_id===syntheticIds.org&&['appointments','tasks','inventory','invoices','payments'].includes(collection))return json(200,{collection,limit,...await memberAuth.businessRegisters.list(actor,{collection,limit})});
    const records=await read.list({sessionToken:token,collection,limit});
    return json(200,{collection,records,limit,complete:false});
   }
   if(path==='/api/staff/test-team'||path==='/api/staff/test-vendors'){
    queryParams(url,[]);await workforce(token);
    return json(200,{options:await memberAuth.businessRegisters[path.endsWith('test-team')?'teamOptions':'vendorOptions'](actor)});
   }
   if(path==='/api/owner/test-team-revoke'){queryParams(url,[]);await owner(token);if(req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');const body=await readJson(req);if(!exact(body,['request_id','staff_id','expected_active','review_note','reviewed','obligations_acknowledged']))fail('VALIDATION','Invalid access review');return json(200,{record:await memberAuth.businessRegisters.teamRevoke(actor,body)});}
   if(path==='/api/owner/test-team-review'||path==='/api/owner/test-vendor-create'){
    queryParams(url,[]);await owner(token);if(req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');
    const body=await readJson(req),team=path.endsWith('team-review');
    if(!exact(body,team?['request_id','staff_id','availability','start_on','expected_revision','review_note','reviewed']:['request_id','name','review_note','reviewed']))fail('VALIDATION','Invalid reviewed administration fields');
    return json(200,{record:await memberAuth.businessRegisters[team?'teamUpdate':'vendorCreate'](actor,body)});
   }
   if(path==='/api/staff/test-purchasing'){
    queryParams(url,[]);await workforce(token);return json(200,{options:await memberAuth.businessRegisters.purchaseOptions(actor)});
   }
   if(['/api/staff/test-purchase-create','/api/staff/test-purchase-change','/api/owner/test-purchase-receive','/api/owner/test-reorder-policy','/api/owner/test-purchase-reduce'].includes(path)){
    queryParams(url,[]);await workforce(token);if(req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');
    const body=await readJson(req),operations={
     '/api/staff/test-purchase-create':['purchaseCreate',['request_id','vendor_id','lines','review_note','reviewed']],
     '/api/staff/test-purchase-change':['purchaseChange',['request_id','id','expected_status','to','review_note','reviewed']],
     '/api/owner/test-purchase-receive':['purchaseReceive',['request_id','id','sku','quantity','expected_received','review_note','reviewed']],
     '/api/owner/test-purchase-reduce':['purchaseReduce',['request_id','id','expected_status','reductions','review_note','reviewed']],
     '/api/owner/test-reorder-policy':['reorderPolicy',['request_id','sku','reorder_threshold','target_stock','pack_size','expected_revision','review_note','reviewed']]
    },[fn,fields]=operations[path];
    if(!exact(body,fields))fail('VALIDATION','Invalid synthetic purchase action');
    return json(200,{record:await memberAuth.businessRegisters[fn](actor,body)});
   }
   if(path==='/api/owner/test-cost-evidence'||path==='/api/owner/test-cost-evidence/review'){
    queryParams(url,[]);await owner(token);
    if(method==='GET')return json(200,{options:await memberAuth.businessRegisters.costEvidenceOptions(actor)});
    if(req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');
    const body=await readJson(req);if(!exact(body,['request_id','expense_id','expected_review_id','allocations','review_note','reviewed']))fail('VALIDATION','Invalid cost evidence review');
    return json(200,{record:await memberAuth.businessRegisters.costEvidenceReview(actor,body)});
   }
   if(path==='/api/owner/test-invoice-options'||path==='/api/owner/test-supplier-options'){
    queryParams(url,[]);await owner(token);return json(200,{options:await memberAuth.businessRegisters[path.endsWith('invoice-options')?'invoiceOptions':'supplierOptions'](actor)});
   }
   if(['/api/owner/test-invoice-create','/api/owner/test-invoice-change','/api/owner/test-invoice-receipt','/api/staff/test-task-create','/api/staff/test-task-change','/api/staff/test-task-reassign','/api/owner/test-supplier-match','/api/owner/test-supplier-release'].includes(path)){
    queryParams(url,[]);await workforce(token);if(req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');
    const body=await readJson(req),operations={
     '/api/owner/test-invoice-create':['invoiceCreate',['request_id','member_id','quantity','due_on','review_note','reviewed']],
     '/api/owner/test-invoice-change':['invoiceChange',['request_id','id','expected_status','to','review_note','reviewed']],
     '/api/owner/test-invoice-receipt':['invoiceReceipt',['request_id','id','expected_balance_cents','amount_cents','method','review_note','reviewed']],
     '/api/staff/test-task-create':['taskCreate',['request_id','title','assignee','due_on']],
     '/api/staff/test-task-change':['taskChange',['request_id','id','expected_status','to']],
     '/api/staff/test-task-reassign':['taskReassign',['request_id','id','expected_assigned_to','assignee','review_note','reviewed']],
     '/api/owner/test-supplier-match':['supplierMatch',['request_id','expense_id','receipt_ids','review_note','reviewed']],
     '/api/owner/test-supplier-release':['supplierRelease',['request_id','expense_id','expected_action_id','review_note','reviewed']]
    },[fn,fields]=operations[path];
    if(!exact(body,fields))fail('VALIDATION','Invalid synthetic record action');
    return json(200,{record:await memberAuth.businessRegisters[fn](actor,body)});
   }
   if(path==='/api/owner/overview'){queryParams(url,[]);await owner(token);return json(200,{overview:memberAuth?.financialReport&&actor.organization_id===syntheticIds.org?await memberAuth.financialReport.overview(actor):await store.overview(actor.organization_id)});}
   if(path==='/api/owner/test-cash-deposit-evidence'){queryParams(url,[]);await owner(token);return json(200,{options:await memberAuth.businessRegisters.cashDepositOptions(actor)});}
   if(path==='/api/owner/test-cash-deposit-review'){queryParams(url,[]);await owner(token);if(req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');const body=await readJson(req);if(!exact(body,['request_id','operation','batch_id','expected_review_id','statement_ref','deposited_on','cash_cents','check_cents','lines','review_note','reviewed','gross_deposit_confirmed']))fail('VALIDATION','Invalid cash/check deposit review');return json(200,{record:await memberAuth.businessRegisters.cashDepositReview(actor,body)});}
   if(path==='/api/owner/test-merchant-evidence'){queryParams(url,[]);await owner(token);return json(200,{options:await memberAuth.businessRegisters.merchantOptions(actor)});}
   if(path==='/api/owner/test-merchant-deposit-review'){queryParams(url,[]);await owner(token);if(req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');const body=await readJson(req);if(!exact(body,['request_id','operation','batch_id','expected_review_id','statement_ref','deposited_on','net_cents','lines','review_note','reviewed']))fail('VALIDATION','Invalid deposit evidence review');return json(200,{record:await memberAuth.businessRegisters.merchantDepositReview(actor,body)});}
   if(path==='/api/owner/test-accounting-options'){queryParams(url,[]);await owner(token);return json(200,{options:await memberAuth.businessRegisters.accountingOptions(actor)});}
   if(['/api/owner/test-manual-refund','/api/owner/test-manual-recognition','/api/owner/test-expense-date-review','/api/owner/test-expense-classification-review'].includes(path)){
    queryParams(url,[]);await owner(token);if(req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');
    const body=await readJson(req),spec={
     '/api/owner/test-manual-recognition':['manualReceiptReview',['request_id','payment_id','expected_review_id','expected_amount_cents','earned_cents','review_note','reviewed']],
     '/api/owner/test-manual-refund':['manualReceiptRefund',['request_id','payment_id','expected_review_id','expected_amount_cents','expected_refunded_cents','amount_cents','earned_refund_cents','receivable_reopened','review_note','reviewed']],
     '/api/owner/test-expense-date-review':['expenseDateReview',['request_id','expense_id','expected_evidence_id','paid_on','review_note','reviewed']],
     '/api/owner/test-expense-classification-review':['expenseClassificationReview',['request_id','expense_id','expected_review_id','category','review_note','reviewed']]
    }[path];
    if(!exact(body,spec[1]))fail('VALIDATION','Invalid accounting review');
    return json(200,{record:await memberAuth.businessRegisters[spec[0]](actor,body)});
   }
   if(path==='/api/owner/test-close-preparation'){queryParams(url,['start','end']);await owner(token);return json(200,{preparation:await memberAuth.financialReport.closePreparation(actor,{start:url.searchParams.get('start'),end:url.searchParams.get('end')})});}
   if(path==='/api/owner/test-close-preparation/review'){queryParams(url,[]);await owner(token);if(req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');const body=await readJson(req);if(!exact(body,['request_id','start','end','expected_revision_id','evidence_digest','review_note','reviewed']))fail('VALIDATION','Invalid close preparation review');return json(200,{record:await memberAuth.financialReport.recordClosePreparation(actor,body)});}
   if(path==='/api/owner/test-financial-report'){queryParams(url,['period','anchor','start','end']);await owner(token);return json(200,{report:await memberAuth.financialReport.report(actor,{period:url.searchParams.get('period')??'month',anchor:url.searchParams.get('anchor'),start:url.searchParams.get('start'),end:url.searchParams.get('end')})});}
   if(path==='/api/owner/audit'){queryParams(url,['limit']);await owner(token);return json(200,memberAuth?.businessRegisters&&actor.organization_id===syntheticIds.org?await memberAuth.businessRegisters.audit(actor,{limit:limitValue(url)}):{records:await store.listAudit(actor.organization_id,limitValue(url)),persistent:false});}
   if(path==='/api/owner/expense-options'){queryParams(url,[]);await owner(token);return json(200,{options:memberAuth?.expenses&&actor.organization_id===syntheticIds.org?await memberAuth.expenses.options(actor):await store.expenseOptions(actor.organization_id)});}
   if(path.startsWith('/api/owner/test-finance-reviews')){
    await owner(token);queryParams(url,[]);const service=memberAuth.financialReviews;
    if(method==='GET')return json(200,{reviews:await service.list(actor)});
    if(req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');const body=await readJson(req);
    if(path.endsWith('/refund')){if(!exact(body,['request_id','refund_ref','allocations','review_note','reviewed'])&&!exact(body,['request_id','refund_ref','expected_review_id','allocations','review_note','reviewed']))fail('VALIDATION','Invalid refund allocation');return json(200,{review:await service.allocateRefund(actor,body)});}
    if(path.endsWith('/membership')){if(!exact(body,['request_id','checkout_id','expected_review_id','expected_refunded_cents','earned_cents','review_note','reviewed']))fail('VALIDATION','Invalid membership review');return json(200,{review:await service.membership(actor,body)});}
    if(path.endsWith('/iv-cost')){if(!exact(body,['request_id','purchase_id','expected_review_id','cost_cents','review_note','reviewed']))fail('VALIDATION','Invalid IV cost review');return json(200,{review:await service.ivCost(actor,body)});}
    fail('NOT_FOUND','Unknown financial review');
   }
   if(path==='/api/owner/test-expenses/report'){queryParams(url,['start','end']);await owner(token);return json(200,{report:await memberAuth.expenses.report(actor,{start:url.searchParams.get('start'),end:url.searchParams.get('end')})});}
   if(path==='/api/owner/test-expenses/paid'){queryParams(url,[]);await owner(token);if(req.headers.origin!==origin)fail('FORBIDDEN','Explicit same origin required');const body=await readJson(req);if(!exact(body,['id','request_id','paid_on','review_note','reviewed']))fail('VALIDATION','Invalid paid evidence');return json(200,{record:await memberAuth.expenses.recordPaid(actor,body)});}
   queryParams(url,[]);await owner(token);
   if(req.headers.origin!==origin)fail('FORBIDDEN','Mutation requires explicit same origin');
   const key=req.headers['idempotency-key'];try{requireIdempotencyKey(key);}catch{fail('VALIDATION','Idempotency key required');}
   const payload=await readJson(req);
   if(path==='/api/business/expenses'){
    if(!exact(payload,['vendor_id','category','amount_cents','incurred_on'])||!uuid.test(payload.vendor_id??''))fail('VALIDATION','Invalid draft fields');
    if(memberAuth?.expenses&&actor.organization_id===syntheticIds.org)return json(200,{record:await memberAuth.expenses.write(actor,{operation:'create',payload,key})});
    return json(200,{record:await writes.write({token,kind:'expense',operation:'create',payload,idempotency_key:key})});
   }
   if(transition){
    if(!uuid.test(transition[1])||!exact(payload,['to'])||!['submitted','approved','rejected',...(memberAuth?.expenses&&actor.organization_id===syntheticIds.org?['draft']:[])].includes(payload.to))fail('VALIDATION','Unsupported review action');
    // Existing workflow validates the actual state inside the transaction. A replay
    // with the same idempotency key returns the committed result without mutating again.
    if(memberAuth?.expenses&&actor.organization_id===syntheticIds.org)return json(200,{record:await memberAuth.expenses.write(actor,{operation:'transition',id:transition[1],to:payload.to,key})});
    return json(200,{record:await writes.write({token,kind:'expense',operation:'transition',id:transition[1],to:payload.to,idempotency_key:key})});
   }
   fail('NOT_FOUND','Unavailable');
  }catch(e){
   // Never disclose SQL, credentials, raw body, or internal exception details.
   const code=e instanceof BusinessError?e.code:e instanceof RangeError?'CONFLICT':e instanceof TypeError?'VALIDATION':'INTERNAL';
   return json(statuses[code]??503,{error:Object.hasOwn(statuses,code)?code:'INTERNAL'});
  }
 };
}
