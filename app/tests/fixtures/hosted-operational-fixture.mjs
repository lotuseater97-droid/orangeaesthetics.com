// Shared synthetic seed from the verified combined database/request integration.
// Only usable with the isolated disposable candidate, never with real data/credentials.
import {generateKeyPair,SignJWT} from 'jose';
import {hostedBusinessReadGrantPlan,hostedBusinessDraftGrantPlan} from '../../db/hosted-review/business-runtime-grants.mjs';
import {hostedCallbackGrantPlan} from '../../db/hosted-review/callback-runtime-grants.mjs';
import {hostedCheckinGrantPlan} from '../../db/hosted-review/checkin-runtime-grants.mjs';
import {hostedMemberHistoryGrantPlan} from '../../db/hosted-review/member-history-runtime-grants.mjs';
import {workforceCalendarGrantPlan} from '../../db/hosted-review/workforce-calendar-runtime-grants.mjs';
import {workforceCoverageGrantPlan} from '../../db/hosted-review/workforce-coverage-runtime-grants.mjs';
import {workforceRosterGrantPlan} from '../../db/hosted-review/workforce-roster-runtime-grants.mjs';
import {registeredIvGrantPlan} from '../../db/hosted-review/registered-iv-runtime-grants.mjs';
import {hostedRetailGrantPlan} from '../../db/hosted-review/retail-runtime-grants.mjs';
import {hostedStaffTimeGrantPlan} from '../../db/hosted-review/staff-time-runtime-grants.mjs';
import {hashHostedSession} from '../../lib/hosted-subject-verifier.mjs';
import {createPostgresTransactionRunner} from '../../lib/postgres-transaction-runner.mjs';
import {businessLocalTime} from '../../lib/business-local-time.mjs';
const u=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const i=Object.freeze({org:u(1),other:u(2),owner:u(3),clinician:u(5),ma:u(6),contact:u(10),a1:u(50),room:u(60)});
export async function seedHostedOperationalFixture({db,allowedOrigin,at=Date.now(),browserWindows=false,publicIntake=false,businessRecords=false,businessDrafts=false,invoiceReview=false,memberCart=false,guestRetail=false,membershipPeriods=false,memberOrders=false,registeredIv=false,workforceRoster=false,workforceCoverage=false,browserIdentityOrigin=null}={}){
 if(typeof workforceCoverage!=='boolean'||workforceCoverage&&(!workforceRoster||!db?.calendarRole))throw Error('Dedicated combined workforce coverage fixture required');
 if(typeof workforceRoster!=='boolean'||workforceRoster&&!db?.rosterRole)throw Error('Dedicated workforce roster fixture required');
 if(typeof registeredIv!=='boolean'||registeredIv&&(!memberOrders||!db?.ivReviewRole))throw Error('Dedicated registered IV review fixture required');
 if(memberOrders&&(!invoiceReview||!memberCart||!businessDrafts))throw Error('Registered orders require disposable cart and invoice review');
 if(membershipPeriods&&!invoiceReview)throw Error('Membership periods require synthetic invoice review');
 if(invoiceReview&&!businessDrafts)throw Error('Invoice review requires draft writer');
 if(db?.mode!=='disposable-postgres'||db.schemaMode!=='hosted-operational-candidate'||!/^oa_fixture_[a-z0-9_]+$/.test(db.database??''))throw Error('Dedicated disposable combined fixture required');
 if(businessDrafts&&!businessRecords)throw Error('Draft review requires business records');
 // The optional browser-only issuer uses the same dedicated disposable auth
 // fixture and an exact fictional HTTPS host with a valid nondefault port.
 // It must never be used to seed an external provider or existing database.
 if(browserIdentityOrigin!==null){
  if(!db.portalAuthPool||!/^https:\/\/identity\.example\.invalid:[1-9]\d{0,4}$/.test(browserIdentityOrigin))throw Error('Dedicated fictional browser issuer required');
  const u=new URL(browserIdentityOrigin);
  if(u.origin!==browserIdentityOrigin||!u.port)throw Error('Dedicated fictional browser issuer required');
 }
 const q=db.query,issuer=browserIdentityOrigin??'https://identity.example.invalid',memberId=u(300),catalog=u(301),sku='neocutis_bio_serum_firm_30ml';
 const {publicKey,privateKey}=await generateKeyPair('RS256');
 const issue=(sub,aud='workforce',mfa=true,sid)=>new SignJWT({amr:mfa?['pwd','mfa']:['pwd'],...(sid?{sid}:{}),role:'owner',organization_id:i.other}).setProtectedHeader({alg:'RS256'}).setSubject(sub).setIssuer(issuer).setAudience(aud).setIssuedAt().setExpirationTime('10m').sign(privateKey);
 await q("INSERT INTO public.oa_organizations(id,name) VALUES($1,'Synthetic clinic'),($2,'Other clinic')",[i.org,i.other]);
 await q("INSERT INTO public.oa_contacts(id,organization_id,display_name) VALUES($1,$2,'Synthetic member')",[i.contact,i.org]);
 await q("INSERT INTO orange_app.members(id,auth_subject,display_name,status) VALUES($1,'member','Synthetic member','active')",[memberId]);
 await q("INSERT INTO oa_private.member_business_links(organization_id,member_id,contact_id,issuer,active) VALUES($1,$2,$3,$4,true)",[i.org,memberId,i.contact,issuer]);
 await q("INSERT INTO oa_private.checkin_sessions(organization_id,member_id,session_hash,issued_at,expires_at) VALUES($1,$2,$3,$4,$5)",[i.org,memberId,hashHostedSession({issuer,audience:'member',subject:'member',sid:'session-a'}),new Date(at-1000),new Date(at+300000)]);
 for(const [id,subject,role] of [[i.owner,'owner','owner'],[i.ma,'manager','manager'],[i.clinician,'clinician','clinician'],[u(302),'ma','ma']]){
  await q("INSERT INTO oa_private.workforce_identities(id,issuer,subject,active) VALUES($1,$2,$3,true)",[id,issuer,subject]);
  await q("INSERT INTO public.oa_team_members(organization_id,user_id,role) VALUES($1,$2,$3)",[i.org,id,role]);
  if(role!=='owner')await q("INSERT INTO oa_private.staff_time_profiles(organization_id,staff_id,workweek_policy) VALUES($1,$2,'standard_hourly_pacific_monday')",[i.org,id]);
 }
 await q("INSERT INTO orange_app.catalog_items(id,sku,name,kind,price_cents) VALUES($1,$2,'Synthetic skincare','retail',29000)",[catalog,sku]);
 await q("INSERT INTO public.oa_appointments(id,organization_id,contact_id,service_code,requested_at,status,assigned_to) VALUES($1,$2,$3,$4,$5,'confirmed',$6)",[i.a1,i.org,i.contact,registeredIv?'fixture_iv_visit':'consult',new Date(at),i.clinician]);
 await q("INSERT INTO oa_private.appointment_requests(organization_id,appointment_id,member_id,request_id) VALUES($1,$2,$3,gen_random_uuid())",[i.org,i.a1,memberId]);
 await q("INSERT INTO public.oa_resource_reservations(organization_id,appointment_id,provider_id,room_id,starts_at,ends_at,status) VALUES($1,$2,$3,$4,$5,$6,'confirmed')",[i.org,i.a1,i.clinician,i.room,new Date(at),new Date(at+3600000)]);
 await createPostgresTransactionRunner({pool:db.pool})(async({query})=>{
  for(const sql of hostedCallbackGrantPlan({roleName:db.runtimeRole,organizationId:i.org,includeScheduling:true,includePublicIntake:publicIntake,includeGuestRetail:guestRetail,includeGuestOrders:guestRetail&&invoiceReview}))await query(sql);
  for(const sql of hostedCheckinGrantPlan({roleName:db.checkinRole,scheduleRoleName:db.runtimeRole,organizationId:i.org}))await query(sql);
  for(const sql of hostedMemberHistoryGrantPlan({roleName:db.historyRole,organizationId:i.org,includeCart:memberCart,includeGuestRetail:guestRetail,includeGuestOrders:guestRetail&&invoiceReview,includeMembershipPeriods:membershipPeriods,includeMemberOrders:memberOrders}))await query(sql);
  for(const sql of hostedRetailGrantPlan({roleName:db.retailRole,organizationId:i.org,includeMemberOrders:memberOrders}))await query(sql);
  for(const sql of hostedStaffTimeGrantPlan({roleName:db.timeRole,organizationId:i.org}))await query(sql);
  if(businessRecords)for(const sql of hostedBusinessReadGrantPlan({roleName:db.businessRole,organizationId:i.org}))await query(sql);
  if(workforceRoster)for(const sql of workforceRosterGrantPlan({roleName:db.rosterRole,organizationId:i.org,allowSyntheticWorkforceRoster:true}))await query(sql);
  if(workforceCoverage){
   for(const sql of workforceCalendarGrantPlan({roleName:db.calendarRole,organizationId:i.org,allowSyntheticWorkforceCalendar:true}))await query(sql);
   for(const sql of workforceCoverageGrantPlan({roleName:db.runtimeRole,organizationId:i.org,allowSyntheticWorkforceCoverage:true}))await query(sql);
  }
  if(registeredIv)for(const sql of registeredIvGrantPlan({roleName:db.ivReviewRole,organizationId:i.org,allowSyntheticIvReview:true}))await query(sql);
  if(businessDrafts)for(const sql of hostedBusinessDraftGrantPlan({roleName:db.businessWriteRole,organizationId:i.org,includeInvoiceReview:invoiceReview,includeGuestOrders:guestRetail&&invoiceReview,includeMembershipPeriods:membershipPeriods,includeMemberOrders:memberOrders}))await query(sql);
 });
 const databases={callback:{pool:db.runtimePool,roleName:db.runtimeRole},checkin:{pool:db.checkinPool,roleName:db.checkinRole},history:{pool:db.historyPool,roleName:db.historyRole},retail:{pool:db.retailPool,roleName:db.retailRole},time:{pool:db.timePool,roleName:db.timeRole},...(businessRecords?{business:{pool:db.businessPool,roleName:db.businessRole}}:{}),...(businessDrafts?{businessWrite:{pool:db.businessWritePool,roleName:db.businessWriteRole}}:{})};
 const bookDate=businessLocalTime(at+86400000).slice(0,10);
 const schedulePolicy={services:[{code:'consult',label:'Consultation',duration_minutes:60,callback_codes:['laser']},...(registeredIv?[{code:'fixture_iv_visit',label:'Synthetic IV visit',duration_minutes:60,callback_codes:['iv_wellness']}]:[])],resources:[{code:'room_a',label:'Provider A / Room A',provider_id:i.clinician,room_id:i.room,service_codes:['consult',...(registeredIv?['fixture_iv_visit']:[])],windows:browserWindows?[{date:bookDate,start:'09:00',end:'16:00'}]:[]}]};
 const configuration={mode:'review_candidate',database:db.database,databases,organizationId:i.org,allowedOrigin,workforce:{issuer,audience:'workforce',jwksUrl:issuer+'/jwks',keySet:publicKey},member:{issuer,audience:'member',jwksUrl:issuer+'/jwks',keySet:publicKey},schedulePolicy,now:()=>at,allowSyntheticPublicIntake:publicIntake,allowSyntheticInvoiceReview:invoiceReview,allowSyntheticMemberCart:memberCart,allowSyntheticGuestRetail:guestRetail,allowSyntheticMembershipPeriods:membershipPeriods,allowSyntheticMemberOrders:memberOrders,...(registeredIv?{allowSyntheticIvReview:true,registeredIvFixture:db}:{}),...(workforceRoster?{allowSyntheticWorkforceRoster:true,workforceRosterFixture:db}:{}),...(workforceCoverage?{allowSyntheticWorkforceCoverage:true,workforceCoverageFixture:db}:{})};

 return {configuration,databases,issue,memberId,catalog,sku,at,bookDate,issuer,ids:{...i,medicalAssistant:u(302)}};
}
