// Unpublished HTTP composition for callback-only member and workforce workflows.
 // No listener, external notifications, real guest intake, self-scheduling or merchant calls.
import {createHostedSubjectVerifier} from './hosted-subject-verifier.mjs';
import {createServiceRequestWorkflow} from './service-request-workflow.mjs';
import {BusinessError} from './business-api.mjs';
import {createHostedStaffSchedule} from './hosted-staff-schedule.mjs';
import {createHostedCheckin} from './hosted-checkin.mjs';
import {createHostedMemberHistory} from './hosted-member-history.mjs';
import {createHostedGuestRetail} from './hosted-guest-retail.mjs';
import {createHostedRetailOperations} from './hosted-retail-operations.mjs';
import {createHostedStaffTimekeeping} from './hosted-staff-timekeeping.mjs';
import {medicationRoutes,isHostedMedicationTransport} from './hosted-medication-transport.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,message)=>{throw new BusinessError(code,message);};
const routes=Object.freeze({
 ...medicationRoutes,
 '/api/private/session':{method:'GET',session:true},
 '/api/appointment-request':{method:'POST',publicIntake:true},
 '/api/guest-retail/checkout':{method:'POST',guestCapture:true,guestRetail:true,fields:['request_id','first_name','last_name','email','items','email_marketing','checkout_token']},
 '/api/owner/guest-retail':{method:'GET',kind:'staff',guestRetail:true,owner:true,action:'list',query:['search','offset'],optionalQuery:true,direct:true},
 '/api/owner/guest-retail/suppress':{method:'POST',kind:'staff',guestRetail:true,owner:true,action:'suppress',fields:['draft_id'],direct:true},
 '/api/member/guest-retail':{method:'GET',kind:'member',history:true,guestRetail:true,action:'guestHistory',response:'history'},
 '/api/member/guest-retail/link':{method:'POST',kind:'member',history:true,guestRetail:true,action:'guestLink',fields:['draft_id','checkout_token','reviewed'],response:'link'},
 '/api/member/membership/cancel-period':{method:'POST',kind:'member',history:true,membershipPeriods:true,action:'cancelMembershipPeriod',fields:['membership_id','reviewed'],response:'cancellation'},
 '/api/member/guest-retail/paid-link':{method:'POST',kind:'member',history:true,guestRetail:true,guestOrders:true,action:'guestPaidLink',fields:['draft_id','checkout_token','reviewed'],response:'link'},
 '/api/member/service-requests':{method:'GET',kind:'member',action:'own'},
 '/api/member/service-requests/create':{method:'POST',kind:'member',action:'request',fields:['service_code','callback_phone','request_id']},
 '/api/staff/service-requests':{receptionist:true,method:'GET',kind:'staff',action:'queue'},
 '/api/staff/service-requests/summary':{receptionist:true,method:'GET',kind:'staff',action:'summary'},
 '/api/staff/service-requests/change':{receptionist:true,method:'POST',kind:'staff',action:'change',fields:['id','from_status','to_status']},
 '/api/staff/service-requests/slots':{receptionist:true,method:'GET',kind:'staff',schedule:true,action:'callbackSlots',query:['id','date'],response:'options'},
 '/api/staff/service-requests/book':{receptionist:true,method:'POST',kind:'staff',schedule:true,action:'bookCallback',fields:['id','starts_at','resource','agreed'],response:'appointment'},
 '/api/staff/schedule':{receptionist:true,method:'GET',kind:'staff',schedule:true,action:'list',query:['date'],response:'schedule'},
 '/api/staff/schedule/reschedule-slots':{receptionist:true,method:'GET',kind:'staff',schedule:true,action:'rescheduleSlots',query:['appointment_id','date'],response:'options'},
 '/api/staff/schedule/reschedule':{receptionist:true,method:'POST',kind:'staff',schedule:true,action:'reschedule',fields:['request_id','appointment_id','expected_starts_at','expected_resource','expected_revision','starts_at','resource','review_note','reviewed','agreed'],response:'appointment'},
 '/api/staff/schedule/handoff':{receptionist:true,method:'POST',kind:'staff',schedule:true,action:'handoff',fields:['request_id','appointment_id','expected_status','expected_resource','resource','review_note','reviewed','agreed'],response:'appointment'},
 '/api/staff/schedule/change':{receptionist:true,method:'POST',kind:'staff',schedule:true,action:'change',fields:['appointment_id','from_status','to_status','resource'],response:'appointment'},
 '/api/staff/reception':{receptionist:true,method:'GET',kind:'staff',schedule:true,action:'reception',response:'reception'},
 '/api/staff/reception/arrive':{receptionist:true,method:'POST',kind:'staff',schedule:true,action:'arrive',fields:['appointment_id','scan_id','reviewed'],response:'arrival'},
 '/api/member/check-in/issue':{method:'POST',kind:'member',checkin:true,action:'issue',fields:[],response:'credential'},
 '/api/staff/check-in/scan':{receptionist:true,method:'POST',kind:'staff',checkin:true,action:'scan',fields:['token'],response:'checkin'},
 '/api/staff/check-in/history':{receptionist:true,method:'GET',kind:'staff',checkin:true,action:'list',direct:true},
 '/api/member/dashboard':{method:'GET',kind:'member',history:true,action:'dashboard',response:'dashboard'},
 '/api/member/cart':{method:'GET',kind:'member',history:true,cart:true,action:'cartRead',response:'cart'},
 '/api/member/cart/update':{method:'POST',kind:'member',history:true,cart:true,action:'cartChange',fields:['operation','items','expected_revision'],response:'cart'},
 '/api/owner/membership-review':{method:'GET',kind:'staff',history:true,action:'review',response:'review'},
 '/api/owner/retail/stock':{method:'GET',kind:'staff',retail:true,owner:true,action:'ownerStock',response:'stock'},
 '/api/owner/retail/receive':{method:'POST',kind:'staff',retail:true,owner:true,action:'receive',fields:['sku','quantity','request_id','unit_cost_cents'],response:'receipt'},
 '/api/owner/retail/admit-evidence':{method:'POST',kind:'staff',retail:true,memberOrders:true,owner:true,action:'admitEvidence',fields:['invoice_id','order_evidence_id','reviewed'],response:'pickup'},
 '/api/owner/retail/admit':{method:'POST',kind:'staff',retail:true,owner:true,action:'admit',fields:['invoice_id','order_id','reviewed'],response:'pickup'},
 '/api/staff/retail/pickups':{method:'GET',kind:'staff',retail:true,action:'pickups',query:['invoice_id','offset'],optionalQuery:true,response:'pickups'},
 '/api/staff/retail/handoff':{method:'POST',kind:'staff',retail:true,action:'handoff',fields:['invoice_id','reviewed'],response:'fulfillment'},
 '/api/owner/retail/release':{method:'POST',kind:'staff',retail:true,owner:true,action:'release',fields:['invoice_id','reviewed'],response:'release'},
 '/api/owner/retail/return':{method:'POST',kind:'staff',retail:true,owner:true,action:'recordReturn',fields:['invoice_id','sku','quantity','disposition','reason','request_id','reviewed'],response:'return'},
 '/api/staff/roster':{method:'GET',kind:'staff',roster:true,action:'list',direct:true},
 '/api/staff/workforce-calendar':{receptionist:true,method:'GET',kind:'staff',calendar:true,action:'list',query:['date','view'],direct:true},
 '/api/staff/workforce-calendar/shift':{method:'POST',kind:'staff',calendar:true,action:'change',fields:['staff_id','shift_id','request_id','expected_revision','action','local_start','local_end','review_note','reviewed'],response:'record'},
 '/api/staff/workforce-calendar/shift-history':{method:'GET',kind:'staff',calendar:true,action:'history',query:['shift_id'],direct:true},
 '/api/staff/workforce-calendar/planning':{receptionist:true,method:'POST',kind:'staff',calendar:true,action:'changePlanning',fields:['staff_id','record_id','request_id','expected_revision','action','state','review_note','reviewed'],response:'record'},
 '/api/staff/workforce-calendar/planning-history':{receptionist:true,method:'GET',kind:'staff',calendar:true,action:'planningHistory',query:['kind','record_id'],direct:true},
 '/api/owner/roster/change':{method:'POST',kind:'staff',roster:true,owner:true,action:'change',fields:['staff_id','request_id','expected_role','expected_active','expected_revision','to_role','to_active','review_note','reviewed'],response:'record'},
 '/api/clinician/registered-iv':{method:'GET',kind:'staff',ivReview:true,action:'list',direct:true},
 '/api/clinician/registered-iv/review':{method:'POST',kind:'staff',ivReview:true,action:'recordRequest',fields:['review_id','member_id','order_id','line_id','appointment_id','identity_reviewed','clinical_reviewed','single_base_reviewed','clinical_checks'],response:'review'},
 '/api/clinician/registered-iv/complete':{method:'POST',kind:'staff',ivReview:true,action:'complete',fields:['review_id','member_id','order_id','line_id','appointment_id','reviewed_completion'],response:'completion'},
 '/api/staff/time':{receptionist:true,method:'GET',kind:'staff',time:true,action:'own',direct:true},
 '/api/staff/time/clock':{receptionist:true,method:'POST',kind:'staff',time:true,action:'clock',fields:['action','request_id','off_duty_reviewed'],response:'clock'},
 '/api/staff/time/correction':{receptionist:true,method:'POST',kind:'staff',time:true,action:'requestCorrection',fields:['request_id','date','kind','reason'],response:'correction'},
 '/api/staff/time/week':{receptionist:true,method:'GET',kind:'staff',time:true,action:'preview',query:['staff_id','week_start'],response:'preview'},
 '/api/owner/time':{method:'GET',kind:'staff',time:true,owner:true,action:'owner',direct:true},
 '/api/owner/time/correction':{method:'POST',kind:'staff',time:true,owner:true,action:'decideCorrection',fields:['staff_id','request_id','correction_id','decision','note','operation','instant','start','end','original','replacement'],response:'correction'},
 '/api/owner/time/offboard-correction':{method:'POST',kind:'staff',time:true,owner:true,action:'offboardCorrectionRequest',fields:['staff_id','request_id','date','kind','reason','reviewed'],response:'correction'},
 '/api/owner/time/rate':{method:'POST',kind:'staff',time:true,owner:true,action:'rate',fields:['staff_id','request_id','effective_date','hourly_cents','reason'],response:'rate'},
 '/api/owner/time/rate-correction':{method:'POST',kind:'staff',time:true,owner:true,action:'rateCorrection',fields:['staff_id','request_id','effective_date','expected_rate_id','hourly_cents','review_note','reviewed'],response:'rate'},
 '/api/staff/time/submit':{receptionist:true,method:'POST',kind:'staff',time:true,action:'submit',fields:['week_start','request_id'],response:'sheet'},
 '/api/staff/time/sheets':{receptionist:true,method:'GET',kind:'staff',time:true,action:'sheets',direct:true},
 '/api/owner/time/offboard-submit':{method:'POST',kind:'staff',time:true,owner:true,action:'offboardSubmit',fields:['staff_id','week_start','request_id','expected_time_digest','review_note','reviewed'],response:'sheet'},
 '/api/owner/time/decide':{method:'POST',kind:'staff',time:true,owner:true,action:'decideSheet',fields:['id','request_id','decision','note','meal_premium_days','rest_premium_days','reviewed'],response:'sheet'},
 '/api/owner/time/overnight-review':{method:'POST',kind:'staff',time:true,owner:true,action:'reviewOvernight',fields:['staff_id','week_start','request_id','expected_review_id','evidence_digest','review_note','reviewed'],response:'review'},
 '/api/owner/time/weighted-rate-review':{method:'POST',kind:'staff',time:true,owner:true,action:'reviewWeightedRate',fields:['staff_id','week_start','request_id','expected_review_id','evidence_digest','review_note','reviewed','hourly_only_confirmed'],response:'review'},
 '/api/owner/time/reopen':{method:'POST',kind:'staff',time:true,owner:true,action:'reopenSheet',fields:['id','request_id','note','reviewed'],response:'sheet'},
 '/api/owner/time/export':{method:'GET',kind:'staff',time:true,owner:true,action:'exportWeek',query:['week_start'],response:'export'}
});
const response=(status,body)=>({status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'},body:JSON.stringify(body)});
const statuses={UNAUTHENTICATED:401,FORBIDDEN:403,VALIDATION:400,NOT_FOUND:404,CONFLICT:409,RATE_LIMIT:429};
export function createHostedCallbackCore({pool,organizationId,allowedOrigin,workforce,member,schedulePolicy,checkinPool,historyPool,retailPool,timePool,now=()=>Date.now(),allowSyntheticPublicIntake=false,businessRecordsEnabled=false,businessDraftsEnabled=false,businessInvoiceReviewEnabled=false,allowSyntheticMemberCart=false,allowSyntheticGuestRetail=false,allowSyntheticMembershipPeriods=false,allowSyntheticMemberOrders=false,registeredIvReview=null,workforceRoster=null,allowSyntheticWorkforceCoverage=false,workforceCalendar=null,medicationTransport=null}={}){
 if(medicationTransport!==null&&!isHostedMedicationTransport(medicationTransport,organizationId))throw TypeError('Explicit branded disposable medication transport required');
 if(workforceCalendar!==null&&(!allowSyntheticWorkforceCoverage||!['list','change','history','changePlanning','planningHistory'].every(k=>typeof workforceCalendar[k]==='function')))throw TypeError('Explicit restricted workforce calendar required');
 if(workforceRoster!==null&&!['list','change'].every(k=>typeof workforceRoster[k]==='function'))throw TypeError('Explicit restricted workforce roster required');
 if(registeredIvReview!==null&&(!allowSyntheticMemberOrders||!['list','recordRequest','complete'].every(k=>typeof registeredIvReview[k]==='function')))throw TypeError('Explicit restricted registered IV review required');
 if(typeof allowSyntheticMemberOrders!=='boolean'||allowSyntheticMemberOrders&&(!historyPool||!businessInvoiceReviewEnabled||!allowSyntheticMemberCart))throw TypeError('Explicit registered order history review required');
 if(typeof allowSyntheticMembershipPeriods!=='boolean'||allowSyntheticMembershipPeriods&&(!historyPool||!businessInvoiceReviewEnabled))throw TypeError('Explicit synthetic membership period review required');
 if(typeof allowSyntheticGuestRetail!=='boolean'||allowSyntheticGuestRetail&&historyPool===undefined)throw TypeError('Explicit guest retail review requires history pool');
 if(typeof allowSyntheticMemberCart!=='boolean'||allowSyntheticMemberCart&&historyPool===undefined)throw TypeError('Explicit member cart review requires history pool');
 if(typeof pool?.query!=='function'||typeof pool?.connect!=='function'||!uuid.test(organizationId??''))throw TypeError('Dedicated callback database pool and clinic required');
 const origin=new URL(allowedOrigin);if(origin.protocol!=='https:'||origin.origin!==allowedOrigin||origin.username||origin.password)throw Error('Explicit HTTPS origin required');
 if(!workforce||!member||(workforce.issuer===member.issuer&&workforce.audience===member.audience))throw Error('Distinct workforce and member OIDC audiences required');
 const verifyStaff=createHostedSubjectVerifier({...workforce,requireMfa:true}),verifyMember=createHostedSubjectVerifier({...member,requireMfa:false});
 const query=(sql,values)=>pool.query(sql,values);
 const service=createServiceRequestWorkflow({db:{pool,query},organizationId,mode:'hosted',now,allowSyntheticPublicIntake});
 const schedule=schedulePolicy===undefined?null:createHostedStaffSchedule({db:{pool,query},organizationId,policy:schedulePolicy,now,allowSyntheticWorkforceCoverage});
 const hasCheckin=checkinPool!==undefined;
 if(hasCheckin&&(!schedule||checkinPool===pool||typeof checkinPool?.query!=='function'||typeof checkinPool?.connect!=='function'))throw TypeError('Separate QR pool and schedule required');
 if(typeof now!=='function')throw TypeError('Server clock function required');
 // Bind methods to the dedicated pool explicitly; never fall back to the scheduling login.
 const qrDatabase=hasCheckin?Object.freeze({query:checkinPool.query.bind(checkinPool),connect:checkinPool.connect.bind(checkinPool)}):null;
 const checkin=qrDatabase?createHostedCheckin({pool:qrDatabase,organizationId:organizationId,now:now}):null;
 if(historyPool!==undefined&&(historyPool===pool||historyPool===checkinPool))throw TypeError('Separate member history pool required');
 const allowSyntheticGuestOrders=allowSyntheticGuestRetail&&businessInvoiceReviewEnabled;
 const history=historyPool===undefined?null:createHostedMemberHistory({pool:historyPool,organizationId,now,allowSyntheticMemberCart,allowSyntheticGuestRetail,allowSyntheticGuestOrders,allowSyntheticMembershipPeriods,allowSyntheticMemberOrders});
 const guest=allowSyntheticGuestRetail?createHostedGuestRetail({pool,organizationId,now,allowSyntheticGuestOrders}):null;
 if(retailPool!==undefined&&[pool,checkinPool,historyPool].includes(retailPool))throw TypeError('Separate retail pool required');
 const retail=retailPool===undefined?null:createHostedRetailOperations({pool:retailPool,organizationId,now,allowMemberOrders:allowSyntheticMemberOrders});
 if(timePool!==undefined&&[pool,checkinPool,historyPool,retailPool].includes(timePool))throw TypeError('Separate workforce time pool required');
 const time=timePool===undefined?null:createHostedStaffTimekeeping({pool:timePool,organizationId,now});
 const verifyCheckinMember=checkin||history?createHostedSubjectVerifier({...member,requireMfa:false,requireSession:true}):null;
 async function actor(kind,token,route){
  const identity=await (kind==='staff'?verifyStaff:(route.checkin||route.history||route.session)?verifyCheckinMember:verifyMember)(token);
  if(!identity)fail('UNAUTHENTICATED','Verified session required');
  const result=kind==='staff'?await query('SELECT user_id,organization_id,role FROM oa_private.callback_staff_directory WHERE organization_id=$1 AND issuer=$2 AND subject=$3',[organizationId,workforce.issuer,identity.subject]):
   await query("SELECT member_id AS user_id,organization_id FROM oa_private.callback_member_directory WHERE organization_id=$1 AND issuer=$2 AND auth_subject=$3 AND active AND status='active'",[organizationId,member.issuer,identity.subject]);
  if(result.rows.length!==1)fail('UNAUTHENTICATED','Active mapped identity required');
  const row=result.rows[0];
  if(row.organization_id!==organizationId||!uuid.test(row.user_id??''))fail('FORBIDDEN','Invalid clinic identity');
  // Reception never inherits manager or general staff capabilities; every route is explicitly opted in.
  if(kind==='staff'&&!(row.role==='receptionist'?(route.session===true||route.receptionist===true):(route.ivReview?['clinician']:(route.history||route.owner)?['owner']:(route.checkin||route.time||route.session||route.calendar||route.medication)?['owner','manager','clinician','ma']:['owner','manager']).includes(row.role)))fail('FORBIDDEN','Callback staff access required');
  return {user_id:row.user_id,organization_id:organizationId,role:kind==='staff'?row.role:'member',active:true,mfaVerified:kind==='staff',hostedMember:kind==='member',...((route.checkin||route.history||route.session)&&kind==='member'?{sessionHash:identity.sessionHash,sessionExpiresAt:identity.expiresAt}:{})};
 }
 return Object.freeze({async handle(request){
  try{
   let url;try{url=new URL(request?.url);}catch{return response(400,{error:'VALIDATION'});}
   if(url.origin!==allowedOrigin)return response(403,{error:'FORBIDDEN'});
   const route=Object.hasOwn(routes,url.pathname)?routes[url.pathname]:null;
   if(!route||(route.publicIntake&&!allowSyntheticPublicIntake)||(route.session&&(!history||!checkin||!schedule||!retail||!time))||(route.schedule&&!schedule)||(route.checkin&&!checkin)||(route.history&&!history)||(route.cart&&!allowSyntheticMemberCart)||(route.guestRetail&&!guest)||(route.guestOrders&&!allowSyntheticGuestOrders)||(route.membershipPeriods&&!allowSyntheticMembershipPeriods)||(route.retail&&!retail)||(route.memberOrders&&!allowSyntheticMemberOrders)||(route.time&&!time)||(route.ivReview&&!registeredIvReview)||(route.roster&&!workforceRoster)||(route.calendar&&!workforceCalendar)||(route.medication&&!medicationTransport))return response(404,{error:'NOT_FOUND'});
   if(request.method!==route.method)return response(405,{error:'METHOD_NOT_ALLOWED'});
   const header=name=>request.headers?.get?.(name)??request.headers?.[name]??null;
   const suppliedOrigin=header('origin'),site=header('sec-fetch-site');
   if((suppliedOrigin!==null&&suppliedOrigin!==allowedOrigin)||(site!==null&&!['same-origin','none'].includes(site))||(route.method==='POST'&&suppliedOrigin!==allowedOrigin))return response(403,{error:'FORBIDDEN'});
   const authorization=header('authorization');
   if(route.publicIntake||route.guestCapture){
    if(authorization!==null||header('cookie')!==null)return response(403,{error:'FORBIDDEN'});
    if(url.search)return response(400,{error:'VALIDATION'});
    if(!/^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?\s*$/i.test(header('content-type')??''))return response(415,{error:'VALIDATION'});
    const raw=request.rawBody;if(typeof raw!=='string')fail('VALIDATION','JSON body required');
    if(Buffer.byteLength(raw,'utf8')>4096)return response(413,{error:'VALIDATION'});
    let form;try{form=JSON.parse(raw);}catch{fail('VALIDATION','Invalid JSON');}
    if(route.guestCapture){
     if(!form||typeof form!=='object'||Array.isArray(form)||Object.keys(form).length!==route.fields.length||!route.fields.every(k=>Object.hasOwn(form,k)))fail('VALIDATION','Invalid retail draft fields');
     return response(200,{synthetic:true,draft:await guest.capture(form)});
    }
    if(!form||typeof form!=='object'||Array.isArray(form)||Object.keys(form).some(k=>!['name','email','phone','service','website'].includes(k))||!['name','email','phone','service'].every(k=>typeof form[k]==='string'))fail('VALIDATION','Invalid contact-only fields');
    await service.guestRequest({...form,website:Object.hasOwn(form,'website')?form.website:''});
    return response(200,{message:'Received'});
   }
   if(typeof authorization!=='string'||!authorization.startsWith('Bearer '))fail('UNAUTHENTICATED','Verified session required');
   const params=url.searchParams,keys=route.action==='queue'?['status','offset','search']:(route.query??[]);
   if([...params.keys()].some(k=>!keys.includes(k)||params.getAll(k).length!==1))fail('VALIDATION','Invalid request parameters');
   let payload;
   if(route.method==='POST'){
    if(!/^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?\s*$/i.test(header('content-type')??''))return response(415,{error:'VALIDATION'});
    const raw=request.rawBody;if(typeof raw!=='string')fail('VALIDATION','JSON body required');
    if(Buffer.byteLength(raw,'utf8')>4096)return response(413,{error:'VALIDATION'});
    try{payload=JSON.parse(raw);}catch{fail('VALIDATION','Invalid JSON');}
    if(!payload||typeof payload!=='object'||Array.isArray(payload)||Object.keys(payload).length!==route.fields.length||!route.fields.every(k=>Object.hasOwn(payload,k)))fail('VALIDATION','Invalid fields');
   }
   if(route.action==='queue'){
    const offset=params.get('offset')??'0';if(!/^\d{1,6}$/.test(offset))fail('VALIDATION','Invalid offset');
    payload={status:params.get('status')??'all',offset:Number(offset),search:params.get('search')??''};
   }
   if(route.query){if(!route.optionalQuery&&route.action!=='list'&&route.query.some(k=>!params.has(k)))fail('VALIDATION','Missing query field');payload=Object.fromEntries(route.query.map(k=>[k,params.get(k)??undefined]));}
   if(route.session){
    const credential=authorization.slice(7);
    let identity;
    try{identity=await actor('staff',credential,route);}
    catch(error){if(!(error instanceof BusinessError)||error.code!=='UNAUTHENTICATED')throw error;identity=await actor('member',credential,route);await history.verifySession(identity);}
    const staff=identity.role!=='member',administrative=['owner','manager'].includes(identity.role),reception=identity.role==='receptionist',owner=identity.role==='owner';
    let clock=owner;
    if(staff&&!owner){try{await time.own(identity);clock=true;}catch(error){if(!(error instanceof BusinessError)||error.code!=='FORBIDDEN')throw error;}}
    return response(200,{mode:'hosted_candidate',role:identity.role,registeredMember:!staff,...(staff&&!reception&&medicationTransport?{medicationInventoryEnabled:true}:{}),staffCheckinEnabled:staff,scheduleEnabled:administrative||reception,staffTimekeeping:clock,businessDraftsEnabled:owner&&businessDraftsEnabled,businessRegistersWriteEnabled:administrative&&businessDraftsEnabled,businessInvoiceReviewEnabled:owner&&businessInvoiceReviewEnabled,workspaces:staff?[...(administrative||reception?['callbacks','schedule','reception']:[]),...(administrative?['pickups']:[]),'staffCheckin',...(clock?['staffTime']:[]),...(workforceRoster&&administrative?['workforceRoster']:[]),...(workforceCalendar?['workforceCalendar']:[]),...(registeredIvReview&&identity.role==='clinician'?['paidIv']:[]),...(owner?['membershipReview','retailStock',...(guest?['customers']:[])]:[]),...(owner&&businessInvoiceReviewEnabled?['overview']:[]),...(businessRecordsEnabled&&owner?['businessContacts','businessCatalog','invoices','payments','expenses','vendors','tasks']:businessRecordsEnabled&&identity.role==='manager'?['tasks']:[])]:['membership','benefits','memberVisits','receipts','memberCheckin',...(allowSyntheticMemberCart?['cart']:[]),...(guest?['guestHistory']:[])]});
   }
   const identity=await actor(route.kind,authorization.slice(7),route);
   const value=await (route.medication?medicationTransport.actions:route.calendar?workforceCalendar:route.roster?workforceRoster:route.ivReview?registeredIvReview:route.time?time:route.retail?retail:route.history?history:route.guestRetail?guest:route.checkin?checkin:route.schedule?schedule:service)[route.action](identity,payload);
   if(route.direct)return response(200,value);
   return response(200,{[route.response??(route.action==='summary'?'summary':['own','queue'].includes(route.action)?'requests':'request')]:value});
  }catch(error){const code=error instanceof BusinessError?error.code:'INTERNAL';return response(statuses[code]??500,{error:statuses[code]?code:'INTERNAL'});}
 }});
}
