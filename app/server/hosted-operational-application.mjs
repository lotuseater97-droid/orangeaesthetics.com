// One unpublished HTTP request composition for all verified operational candidates.
// No listener, credentials, synthetic browser login, real public intake, merchant or payroll provider.
// Server-owned configuration only. Validate actual database login identity before accepting requests.
import {createHostedCallbackCore} from '../lib/hosted-callback-core.mjs';
import {createHostedBusinessCore} from '../lib/hosted-business-core.mjs';
import {createHostedRegisteredIvReview} from '../lib/hosted-registered-iv-review.mjs';
import {isDisposableRegisteredIvPostgres,isDisposableWorkforceRosterPostgres,isDisposableWorkforceCalendarPostgres} from '../db/local-postgres-fixture.mjs';
import {createHostedWorkforceRoster} from '../lib/hosted-workforce-roster.mjs';
import {createHostedWorkforceCalendar} from '../lib/hosted-workforce-calendar.mjs';
import {requireMedicationStartupConfiguration,verifyMedicationPrivileges,verifyDedicatedMedicationStartup} from './medication-startup-privileges.mjs';
import {createHostedMedicationTransport} from '../lib/hosted-medication-transport.mjs';
import {createHostedSchedulePolicy} from '../lib/hosted-schedule-policy.mjs';
import {businessDraftInsertColumns,businessDraftUpdateColumns} from '../db/hosted-review/business-runtime-grants.mjs';
const domains=Object.freeze({
 callback:{required:'oa_private.service_requests',denied:['oa_private.checkin_credentials','oa_private.history_grants','oa_private.retail_cost_allocations','oa_private.staff_time_states']},
 checkin:{required:'oa_private.checkin_credentials',denied:['oa_private.service_requests','oa_private.history_grants','oa_private.retail_cost_allocations','oa_private.staff_time_states']},
 history:{required:'oa_private.history_grants',denied:['oa_private.checkin_credentials','oa_private.service_requests','oa_private.retail_cost_allocations','oa_private.staff_time_states']},
 retail:{required:'oa_private.retail_reserved_items',denied:['oa_private.checkin_credentials','oa_private.service_requests','oa_private.history_grants','oa_private.staff_time_states']},
 time:{required:'oa_private.staff_time_states',denied:['oa_private.checkin_credentials','oa_private.service_requests','oa_private.history_grants','oa_private.retail_cost_allocations']}
});
const businessDomain=Object.freeze({required:'public.oa_tasks',denied:['oa_private.service_requests','oa_private.callback_notification_outbox','oa_private.checkin_credentials','oa_private.history_grants','oa_private.retail_cost_allocations','oa_private.staff_time_states','orange_app.members']});
const businessWriteDomain=Object.freeze({required:'public.oa_expenses',denied:[...businessDomain.denied,'public.oa_contacts']});
const ivReadObjects=['registered_iv_order_source','registered_iv_appointment_source','registered_iv_clinicians'];
const ivWriteObjects=['registered_iv_reviews','registered_iv_completions'];
const ivObjects=[...ivReadObjects,...ivWriteObjects];
async function verifyIvObjects(pool,enabled=false){
 const rows=(await pool.query("SELECT c.relname AS name,has_schema_privilege(current_user,n.oid,'USAGE') AND has_table_privilege(current_user,c.oid,'SELECT') AS readable,has_any_column_privilege(current_user,c.oid,'SELECT') AS any_readable,has_table_privilege(current_user,c.oid,'INSERT') AS insertable,has_any_column_privilege(current_user,c.oid,'INSERT') AS any_insertable,has_any_column_privilege(current_user,c.oid,'UPDATE,REFERENCES') OR has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER') AS excessive,c.relrowsecurity,c.relkind,c.reloptions FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='oa_private' AND c.relname=ANY($1::text[])",[ivObjects])).rows;
 if(enabled&&rows.length!==ivObjects.length||rows.some(x=>x.excessive||x.readable!==enabled||x.any_readable!==enabled||x.insertable!==(enabled&&ivWriteObjects.includes(x.name))||x.any_insertable!==(enabled&&ivWriteObjects.includes(x.name))||ivWriteObjects.includes(x.name)&&(!x.relrowsecurity||x.relkind!=='r')||ivReadObjects.includes(x.name)&&(x.relkind!=='v'||!x.reloptions?.includes('security_barrier=true'))))throw Error('Unsafe registered IV evidence privileges');
 const functions=(await pool.query("SELECT p.prosecdef,p.proconfig,has_function_privilege(current_user,p.oid,'EXECUTE') AS executable,pg_get_function_identity_arguments(p.oid) AS args FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='oa_private' AND p.proname='lock_registered_iv_sources'")).rows;
 if(enabled&&functions.length!==1||functions.some(x=>!x.prosecdef||!x.proconfig?.includes('search_path=pg_catalog, pg_temp')||x.executable!==enabled||x.args!=='p_member uuid, p_order uuid, p_appointment uuid, p_clinician uuid'))throw Error('Unsafe registered IV evidence routine');
}
const rosterObjects=['workforce_roster_directory','workforce_roster_actions'];
async function verifyRosterObjects(pool,enabled=false){
 const rows=(await pool.query("SELECT c.relname AS name,has_schema_privilege(current_user,n.oid,'USAGE') AND has_table_privilege(current_user,c.oid,'SELECT') AS readable,has_any_column_privilege(current_user,c.oid,'SELECT') AS any_readable,has_any_column_privilege(current_user,c.oid,'INSERT,UPDATE,REFERENCES') OR has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER') AS excessive,c.relrowsecurity,c.relkind,c.reloptions FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='oa_private' AND c.relname=ANY($1::text[])",[rosterObjects])).rows;
 if(enabled&&rows.length!==rosterObjects.length||rows.some(x=>x.excessive||x.readable!==enabled||x.any_readable!==enabled||x.name==='workforce_roster_actions'&&(!x.relrowsecurity||x.relkind!=='r')||x.name==='workforce_roster_directory'&&(x.relkind!=='v'||!x.reloptions?.includes('security_barrier=true'))))throw Error('Unsafe workforce roster privileges');
 const functions=(await pool.query("SELECT p.prosecdef,p.proconfig,has_function_privilege(current_user,p.oid,'EXECUTE') AS executable,pg_get_function_identity_arguments(p.oid) AS args FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='oa_private' AND p.proname='apply_workforce_roster_action'")).rows;
 if(enabled&&functions.length!==1||functions.some(x=>!x.prosecdef||!x.proconfig?.includes('search_path=pg_catalog, pg_temp')||x.executable!==enabled||x.args!=='p_actor uuid, p_staff uuid, p_request uuid, p_expected_role text, p_expected_active boolean, p_expected_revision integer, p_to_role text, p_to_active boolean, p_note text, p_at timestamp with time zone'))throw Error('Unsafe workforce roster routine');
}
// No existing runtime may read or mutate raw calendar records. Only the enabled
// callback login can execute the narrow coverage predicate, never its trigger routine.
const calendarObjects=['workforce_shift_revisions','workforce_current_shifts','workforce_calendar_staff','workforce_planning_revisions','workforce_current_planning','workforce_planning_reservations'];
const calendarRoutines={
 apply_workforce_shift:'p_actor uuid, p_staff uuid, p_shift uuid, p_request uuid, p_expected integer, p_action text, p_start timestamp with time zone, p_end timestamp with time zone, p_note text, p_at timestamp with time zone',
 apply_workforce_planning:'p_actor uuid, p_staff uuid, p_record uuid, p_request uuid, p_expected integer, p_action text, p_state jsonb, p_note text, p_at timestamp with time zone',
 workforce_interval_compatible:'p_staff uuid, p_start timestamp with time zone, p_end timestamp with time zone'
};
async function verifyCalendarPrivileges(pool,enabled=false,installed=false){
 const relations=(await pool.query("SELECT c.relname AS name,has_schema_privilege(current_user,n.oid,'USAGE') AND has_table_privilege(current_user,c.oid,'SELECT') AS readable,has_any_column_privilege(current_user,c.oid,'SELECT') AS any_readable,has_any_column_privilege(current_user,c.oid,'INSERT,UPDATE,REFERENCES') OR has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER') AS excessive,c.relkind,c.relrowsecurity,c.reloptions FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='oa_private' AND c.relname=ANY($1::text[])",[calendarObjects])).rows;
 if(installed&&relations.length!==calendarObjects.length||relations.some(r=>r.excessive||r.readable!==enabled||r.any_readable!==enabled||(r.name.endsWith('_revisions')?(r.relkind!=='r'||!r.relrowsecurity):(r.relkind!=='v'||!r.reloptions?.includes('security_barrier=true')))))throw Error('Unsafe workforce calendar relation privileges');
 const routines=(await pool.query("SELECT p.proname AS name,p.prosecdef,p.proconfig,pg_get_function_identity_arguments(p.oid) AS args,has_function_privilege(current_user,p.oid,'EXECUTE') AS executable FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='oa_private' AND p.proname=ANY($1::text[])",[Object.keys(calendarRoutines)])).rows;
 if(installed&&routines.length!==3||new Set(routines.map(r=>r.name)).size!==routines.length||routines.some(r=>r.args!==calendarRoutines[r.name]||r.prosecdef!==(r.name!=='workforce_interval_compatible')||!r.proconfig?.includes('search_path=pg_catalog, pg_temp')||r.executable!==(enabled&&r.name!=='workforce_interval_compatible')))throw Error('Unsafe workforce calendar routine privileges');
}
async function verifyCoverageObjects(pool,installed=false,callback=false,calendar=false){
 const relations=(await pool.query("SELECT c.relname AS name,has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES') OR has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER') AS accessible FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='oa_private' AND c.relname=ANY($1::text[])",[calendarObjects])).rows;
 if(installed&&relations.length!==calendarObjects.length||!calendar&&relations.some(r=>r.accessible))throw Error('Unsafe workforce coverage source privileges');
 const routines=(await pool.query("SELECT p.proname AS name,p.prosecdef,p.proconfig,pg_get_function_identity_arguments(p.oid) AS args,has_function_privilege(current_user,p.oid,'EXECUTE') AS executable FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='oa_private' AND p.proname IN ('workforce_appointment_covered','guard_workforce_appointment_coverage')")).rows;
 const signatures={workforce_appointment_covered:'p_org uuid, p_staff uuid, p_start timestamp with time zone, p_end timestamp with time zone',guard_workforce_appointment_coverage:''};
 if(routines.length!==(installed?2:0)||new Set(routines.map(r=>r.name)).size!==routines.length||routines.some(r=>!r.prosecdef||!r.proconfig?.includes('search_path=pg_catalog, pg_temp')||r.args!==signatures[r.name]||r.executable!==(installed&&callback&&r.name==='workforce_appointment_covered')))throw Error('Unsafe workforce coverage routines');
 const triggers=(await pool.query("SELECT t.tgenabled,t.tgtype,p.proname,n.nspname FROM pg_catalog.pg_trigger t JOIN pg_catalog.pg_proc p ON p.oid=t.tgfoid JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE t.tgrelid=to_regclass('public.oa_resource_reservations') AND NOT t.tgisinternal AND t.tgname='oa_workforce_coverage_required'")).rows;
 if(triggers.length!==(installed?1:0)||triggers.some(t=>t.tgenabled!=='O'||Number(t.tgtype)!==23||t.proname!=='guard_workforce_appointment_coverage'||t.nspname!=='oa_private'))throw Error('Unsafe workforce coverage trigger');
}
const response=(status,error)=>new Response(JSON.stringify({error}),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-frame-options':'DENY'}});
export async function createHostedOperationalApplication({mode,database,databases,organizationId,allowedOrigin,workforce,member,schedulePolicy,now=Date.now,allowSyntheticPublicIntake=false,allowSyntheticInvoiceReview=false,allowSyntheticMemberCart=false,allowSyntheticGuestRetail=false,allowSyntheticMembershipPeriods=false,allowSyntheticMemberOrders=false,allowSyntheticIvReview=false,registeredIvFixture,allowSyntheticWorkforceRoster=false,workforceRosterFixture,allowSyntheticWorkforceCoverage=false,workforceCoverageFixture,allowSyntheticMedicationStartup=false,medicationFixture}={}){
 requireMedicationStartupConfiguration({enabled:allowSyntheticMedicationStartup,fixture:medicationFixture,database,databases});
 if(typeof allowSyntheticWorkforceCoverage!=='boolean'||allowSyntheticWorkforceCoverage!==Boolean(workforceCoverageFixture)||allowSyntheticWorkforceCoverage&&(!allowSyntheticWorkforceRoster||workforceCoverageFixture!==workforceRosterFixture||!isDisposableWorkforceCalendarPostgres(workforceCoverageFixture)||workforceCoverageFixture.database!==database||workforceCoverageFixture.runtimePool!==databases?.callback?.pool||workforceCoverageFixture.runtimeRole!==databases?.callback?.roleName))throw TypeError('Explicit combined disposable workforce coverage required');
 if(typeof allowSyntheticWorkforceRoster!=='boolean'||allowSyntheticWorkforceRoster!==Boolean(workforceRosterFixture)||allowSyntheticWorkforceRoster&&(!isDisposableWorkforceRosterPostgres(workforceRosterFixture)||workforceRosterFixture.database!==database))throw TypeError('Explicit disposable workforce roster required');
 if(typeof allowSyntheticIvReview!=='boolean'||allowSyntheticIvReview!==Boolean(registeredIvFixture)||allowSyntheticIvReview&&(!allowSyntheticMemberOrders||!isDisposableRegisteredIvPostgres(registeredIvFixture)||registeredIvFixture.database!==database))throw TypeError('Explicit disposable registered IV review required');
 if(typeof allowSyntheticMemberOrders!=='boolean'||allowSyntheticMemberOrders&&(!allowSyntheticInvoiceReview||!allowSyntheticMemberCart||!/^oa_fixture_db_[a-f0-9]{24}$/.test(database)))throw TypeError('Registered order evidence requires disposable cart and invoice review');
 if(typeof allowSyntheticMembershipPeriods!=='boolean'||allowSyntheticMembershipPeriods&&(!allowSyntheticInvoiceReview||!/^oa_fixture_db_[a-f0-9]{24}$/.test(database)))throw TypeError('Synthetic membership periods require disposable invoice review');
 if(mode!=='review_candidate'||typeof database!=='string'||!database||typeof databases!=='object'||databases===null||Object.keys(databases).length!==5+(Object.hasOwn(databases,'business')?1:0)+(Object.hasOwn(databases,'businessWrite')?1:0)||schedulePolicy===undefined)throw TypeError('Explicit complete hosted review configuration required');
 if(typeof allowSyntheticPublicIntake!=='boolean'||(allowSyntheticPublicIntake&&!/^oa_fixture_[a-z0-9_]+$/.test(database)))throw TypeError('Synthetic intake requires a disposable database');
 if(typeof allowSyntheticMemberCart!=='boolean'||allowSyntheticMemberCart&&!/^oa_fixture_db_[a-f0-9]{24}$/.test(database))throw TypeError('Member cart review requires disposable database');
 if(typeof allowSyntheticGuestRetail!=='boolean'||allowSyntheticGuestRetail&&!/^oa_fixture_db_[a-f0-9]{24}$/.test(database))throw TypeError('Guest retail requires disposable database');
 const hasBusiness=Object.hasOwn(databases,'business'),hasBusinessWrite=Object.hasOwn(databases,'businessWrite');
 if(typeof allowSyntheticInvoiceReview!=='boolean'||allowSyntheticInvoiceReview&&!hasBusinessWrite)throw TypeError('Synthetic invoice review requires separate business writer');
 if(hasBusinessWrite&&!hasBusiness)throw TypeError('Draft writer requires separate business reader');
 if(hasBusiness&&!/^oa_fixture_db_[a-f0-9]{24}$/.test(database))throw TypeError('Business register review requires disposable database');
 const actualRoles=new Set(),pools={};
 const allowSyntheticGuestOrders=allowSyntheticGuestRetail&&allowSyntheticInvoiceReview;
 const guestOrderByRole={callback:['oa_private.guest_order_review','oa_private.guest_order_invoice_candidates'],history:['oa_private.guest_order_claimable','oa_private.guest_paid_history','oa_private.guest_retail_paid_links'],businessWrite:['oa_private.guest_order_source']};
 const guestOrderObjects=Object.values(guestOrderByRole).flat();
 const periodByRole={history:['oa_private.membership_paid_periods','oa_private.membership_invoice_candidates','oa_private.member_period_cancellations'],businessWrite:['oa_private.membership_paid_periods','oa_private.membership_period_source']};
 const periodObjects=[...new Set(Object.values(periodByRole).flat())];
 const guestTables=['oa_private.guest_retail_drafts','oa_private.guest_retail_preferences','oa_private.guest_retail_suppressions','oa_private.guest_retail_links'];
 for(const [name,domain] of Object.entries({...domains,...(hasBusiness?{business:businessDomain}:{}),...(hasBusinessWrite?{businessWrite:businessWriteDomain}:{})})){
  const config=databases[name];
  if(typeof config?.roleName!=='string'||!/^oa_[a-z0-9_]{3,59}$/.test(config.roleName)||typeof config.pool?.query!=='function'||typeof config.pool?.connect!=='function'||Object.values(pools).includes(config.pool))throw TypeError('Separate dedicated operational database pools required');
  const proof=(await config.pool.query(`SELECT current_database() AS database,current_user AS role,session_user AS login,r.rolcanlogin,r.rolsuper,r.rolcreatedb,r.rolcreaterole,r.rolbypassrls,r.rolreplication,r.rolinherit,
   EXISTS(SELECT 1 FROM pg_auth_members a WHERE a.member=r.oid) AS member_of
   FROM pg_roles r WHERE r.rolname=current_user`)).rows;
  const identity=proof[0];
  if(proof.length!==1||identity.database!==database||identity.role!==config.roleName||identity.login!==identity.role||identity.rolcanlogin!==true||['rolsuper','rolcreatedb','rolcreaterole','rolbypassrls','rolreplication','rolinherit','member_of'].some(k=>identity[k]!==false)||actualRoles.has(identity.role))throw Error('Unexpected operational database login');
  const access=(await config.pool.query("SELECT COALESCE((SELECT has_schema_privilege(current_user,n.oid,'USAGE') AND has_table_privilege(current_user,c.oid,'SELECT') FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname||'.'||c.relname=$1),false) AS required, EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname||'.'||c.relname=ANY($2::text[]) AND (has_table_privilege(current_user,c.oid,'SELECT') OR has_any_column_privilege(current_user,c.oid,'SELECT'))) AS forbidden",[domain.required,[...domain.denied,...guestOrderObjects.filter(table=>!allowSyntheticGuestOrders||!(guestOrderByRole[name]??[]).includes(table)),...guestTables.filter(table=>!allowSyntheticGuestRetail||name!=='callback'&&(name!=='history'||!['oa_private.guest_retail_drafts','oa_private.guest_retail_links'].includes(table))),...(name==='history'&&allowSyntheticMemberCart?[]:['oa_private.member_draft_carts']),'orange_app.orders',...(name==='business'||name==='businessWrite'&&allowSyntheticInvoiceReview?[]:['public.oa_payments'])]])).rows[0];
  if(access?.required!==true||access.forbidden!==false)throw Error('Unsafe operational database privileges');
  const memberOrderAccess=(await config.pool.query("SELECT c.relname AS name,has_schema_privilege(current_user,n.oid,'USAGE') AND has_table_privilege(current_user,c.oid,'SELECT') AS readable,has_any_column_privilege(current_user,c.oid,'SELECT') AS any_readable,has_any_column_privilege(current_user,c.oid,'INSERT,UPDATE,REFERENCES') OR has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER') AS excessive FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='oa_private' AND c.relname IN ('member_order_source','member_order_history')")).rows;
  const retailEvidenceFunction=(await config.pool.query("SELECT p.prosecdef,has_function_privilege(current_user,p.oid,'EXECUTE') AS executable FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='oa_private' AND p.proname='lock_retail_member_order'")).rows;
  if(allowSyntheticMemberOrders&&retailEvidenceFunction.length!==1||retailEvidenceFunction.some(p=>!p.prosecdef||p.executable!==(allowSyntheticMemberOrders&&name==='retail')))throw Error('Unsafe registered retail evidence routine');
  const retailEvidenceView=(await config.pool.query("SELECT has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES') OR has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER') AS accessible FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='oa_private' AND c.relname='registered_retail_source'")).rows;
  if(allowSyntheticMemberOrders&&retailEvidenceView.length!==1||retailEvidenceView.some(x=>x.accessible))throw Error('Unsafe registered retail evidence view');
  const memberOrderExpected=allowSyntheticMemberOrders?(name==='businessWrite'?['member_order_source',...(allowSyntheticMembershipPeriods?['member_order_history']:[])]:name==='history'?['member_order_history']:[]):[];
  if(memberOrderExpected.some(table=>!memberOrderAccess.some(x=>x.name===table&&x.readable))||memberOrderAccess.some(x=>x.excessive||x.readable!==memberOrderExpected.includes(x.name)||x.any_readable!==memberOrderExpected.includes(x.name)))throw Error('Unsafe registered order source or history privileges');
  const periodAccess=await config.pool.query("SELECT n.nspname||'.'||c.relname AS name,has_table_privilege(current_user,c.oid,'SELECT') AS readable,has_any_column_privilege(current_user,c.oid,'SELECT') AS any_readable,has_any_column_privilege(current_user,c.oid,'INSERT') AS insertable,has_any_column_privilege(current_user,c.oid,'UPDATE,REFERENCES') OR has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER') AS excessive,c.relrowsecurity FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname||'.'||c.relname=ANY($1::text[])",[[...periodObjects,'orange_app.memberships','orange_app.benefit_grants']]);
  const expectedPeriod=allowSyntheticMembershipPeriods?(periodByRole[name]??[]):[];
  if(expectedPeriod.some(table=>!periodAccess.rows.some(x=>x.name===table&&x.readable))||periodAccess.rows.some(x=>x.excessive||x.readable!==expectedPeriod.includes(x.name)||x.any_readable!==expectedPeriod.includes(x.name)||x.insertable!==(name==='history'&&allowSyntheticMembershipPeriods&&x.name==='oa_private.member_period_cancellations')||x.name==='oa_private.member_period_cancellations'&&!x.relrowsecurity))throw Error('Unsafe membership period privileges');
  const periodFunction=(await config.pool.query("SELECT p.prosecdef,has_function_privilege(current_user,p.oid,'EXECUTE') AS executable FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='oa_private' AND p.proname='apply_synthetic_membership_period'")).rows;
  if(allowSyntheticMembershipPeriods&&periodFunction.length!==1||periodFunction.some(p=>!p.prosecdef||p.executable!==(allowSyntheticMembershipPeriods&&name==='businessWrite')))throw Error('Unsafe canonical membership period routine');
  const guestOrderAccess=await config.pool.query("SELECT n.nspname||'.'||c.relname AS name,has_table_privilege(current_user,c.oid,'SELECT') AS readable,has_any_column_privilege(current_user,c.oid,'INSERT') AS insertable,has_any_column_privilege(current_user,c.oid,'UPDATE,REFERENCES') OR has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER') AS excessive,c.relrowsecurity FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname||'.'||c.relname=ANY($1::text[])",[guestOrderObjects]);
  const expectedGuestOrder=allowSyntheticGuestOrders?(guestOrderByRole[name]??[]):[];
  if(expectedGuestOrder.some(table=>!guestOrderAccess.rows.some(x=>x.name===table&&x.readable))||guestOrderAccess.rows.some(x=>x.excessive||x.readable!==expectedGuestOrder.includes(x.name)||x.insertable!==(name==='history'&&allowSyntheticGuestOrders&&x.name==='oa_private.guest_retail_paid_links')||x.name==='oa_private.guest_retail_paid_links'&&!x.relrowsecurity))throw Error('Unsafe guest purchase evidence access');
  if(allowSyntheticGuestRetail&&['callback','history'].includes(name)){
   if(!(name==='callback'?/^oa_fixture_runtime_[a-f0-9]{24}$/:/^oa_fixture_history_[a-f0-9]{24}$/).test(identity.role))throw Error('Dedicated disposable guest review role required');
   const guestAccess=(await config.pool.query("SELECT count(*)::int AS n, bool_and(c.relrowsecurity AND NOT has_table_privilege(current_user,c.oid,'UPDATE,DELETE,TRUNCATE,TRIGGER') AND NOT has_any_column_privilege(current_user,c.oid,'UPDATE') AND CASE WHEN $1='callback' THEN has_table_privilege(current_user,c.oid,'SELECT') AND (has_table_privilege(current_user,c.oid,'INSERT')=(c.relname<>'guest_retail_links')) WHEN c.relname='guest_retail_links' THEN has_table_privilege(current_user,c.oid,'SELECT') AND has_table_privilege(current_user,c.oid,'INSERT') WHEN c.relname='guest_retail_drafts' THEN NOT has_table_privilege(current_user,c.oid,'SELECT,INSERT') AND NOT has_any_column_privilege(current_user,c.oid,'INSERT') AND has_column_privilege(current_user,c.oid,'proof_hash','SELECT') AND NOT has_column_privilege(current_user,c.oid,'email','SELECT') AND NOT has_column_privilege(current_user,c.oid,'contact_id','SELECT') ELSE NOT has_any_column_privilege(current_user,c.oid,'SELECT,INSERT') END) AS safe FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='oa_private' AND n.nspname||'.'||c.relname=ANY($2::text[])",[name,guestTables])).rows[0];
   if(guestAccess?.n!==4||guestAccess.safe!==true)throw Error('Unsafe guest retail privileges');
  }
  if(name==='history'&&allowSyntheticMemberCart){
   if(!/^oa_fixture_history_[a-f0-9]{24}$/.test(identity.role))throw Error('Explicit disposable member cart role required');
   const cartAccess=(await config.pool.query("SELECT COALESCE((SELECT has_table_privilege(current_user,c.oid,'SELECT') AND has_column_privilege(current_user,c.oid,'organization_id','INSERT') AND has_column_privilege(current_user,c.oid,'member_id','INSERT') AND has_column_privilege(current_user,c.oid,'revision','UPDATE') AND has_column_privilege(current_user,c.oid,'items','UPDATE') AND NOT has_column_privilege(current_user,c.oid,'organization_id','UPDATE') AND NOT has_column_privilege(current_user,c.oid,'member_id','UPDATE') AND NOT has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER') AND c.relrowsecurity FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='oa_private' AND c.relname='member_draft_carts'),false) AS safe")).rows[0];
   if(cartAccess?.safe!==true)throw Error('Unsafe member draft cart privileges');
  }
  if(name==='business'){
   if(!/^oa_fixture_business_[a-f0-9]{24}$/.test(identity.role))throw Error('Explicit disposable business role required');
   const writes=(await config.pool.query("SELECT EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','oa_private','orange_app') AND c.relkind IN ('r','p','v','m','f') AND (has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(current_user,c.oid,'INSERT,UPDATE,REFERENCES'))) AS writable")).rows[0];
   if(writes?.writable!==false)throw Error('Business register role must be read-only');
  }
  if(name==='businessWrite'){
   if(!/^oa_fixture_businesswrite_[a-f0-9]{24}$/.test(identity.role))throw Error('Explicit disposable draft role required');
   const columns=map=>Object.entries(map).flatMap(([table,list])=>list.map(column=>'public.'+table+'.'+column));
   const permitted=await config.pool.query("SELECT EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','oa_private','orange_app') AND c.relkind IN ('r','p','v','m','f') AND (has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(current_user,c.oid,'REFERENCES') OR EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped AND ((has_column_privilege(current_user,c.oid,a.attnum,'INSERT') AND NOT (n.nspname||'.'||c.relname||'.'||a.attname=ANY($1::text[]))) OR (has_column_privilege(current_user,c.oid,a.attnum,'UPDATE') AND NOT (n.nspname||'.'||c.relname||'.'||a.attname=ANY($2::text[]))))))) AS excessive",[columns({...businessDraftInsertColumns,...(allowSyntheticInvoiceReview?{oa_payments:['organization_id','invoice_id','amount_cents','method','status']}: {})}),columns({...businessDraftUpdateColumns,...(allowSyntheticInvoiceReview?{oa_invoices:['status','balance_cents']}: {})})]);
   if(permitted.rows[0]?.excessive!==false)throw Error('Draft writer has excessive mutation privileges');
  }
  await verifyIvObjects(config.pool,false);
  await verifyRosterObjects(config.pool,false);
  await verifyCoverageObjects(config.pool,allowSyntheticWorkforceCoverage,name==='callback');
  await verifyCalendarPrivileges(config.pool,false,allowSyntheticWorkforceCoverage);
  actualRoles.add(identity.role);pools[name]=config.pool;
 }
 let registeredIvReview=null;
 if(allowSyntheticIvReview){
  const db=registeredIvFixture,pool=db.ivReviewPool;
  if(Object.values(pools).includes(pool)||actualRoles.has(db.ivReviewRole))throw Error('Separate registered IV runtime required');
  const identity=(await pool.query("SELECT current_database() AS database,current_user AS role,session_user AS login,r.rolcanlogin,r.rolsuper,r.rolcreatedb,r.rolcreaterole,r.rolbypassrls,r.rolreplication,r.rolinherit,EXISTS(SELECT 1 FROM pg_auth_members a WHERE a.member=r.oid) AS member_of FROM pg_roles r WHERE r.rolname=current_user")).rows[0];
  if(!identity||identity.database!==database||identity.role!==db.ivReviewRole||identity.login!==identity.role||identity.rolcanlogin!==true||['rolsuper','rolcreatedb','rolcreaterole','rolbypassrls','rolreplication','rolinherit','member_of'].some(k=>identity[k]!==false))throw Error('Unexpected registered IV runtime login');
  await verifyIvObjects(pool,true);
  await verifyRosterObjects(pool,false);
  await verifyCoverageObjects(pool,allowSyntheticWorkforceCoverage);
  await verifyCalendarPrivileges(pool,false,allowSyntheticWorkforceCoverage);
  const excessive=(await pool.query("SELECT EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','oa_private','orange_app') AND c.relkind IN ('r','p','v','m','f') AND NOT (n.nspname='oa_private' AND c.relname=ANY($1::text[])) AND (has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES') OR has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER'))) AS excessive",[ivObjects])).rows[0];
  if(excessive?.excessive!==false)throw Error('Registered IV runtime has excessive source privileges');
  const ivService=createHostedSchedulePolicy(schedulePolicy).services.find(s=>s.callback_codes.includes('iv_wellness'));
  if(!ivService)throw Error('Explicit disposable IV schedule service required');
  registeredIvReview=createHostedRegisteredIvReview({db,organizationId,allowSyntheticIvReview,ivServiceCode:ivService.code,now});
 }
 let workforceRoster=null;
 if(allowSyntheticWorkforceRoster){
  const db=workforceRosterFixture,pool=db.rosterPool;
  if(Object.values(pools).includes(pool)||actualRoles.has(db.rosterRole)||registeredIvFixture?.ivReviewPool===pool||registeredIvFixture?.ivReviewRole===db.rosterRole)throw Error('Separate workforce roster runtime required');
  const identity=(await pool.query("SELECT current_database() AS database,current_user AS role,session_user AS login,r.rolcanlogin,r.rolsuper,r.rolcreatedb,r.rolcreaterole,r.rolbypassrls,r.rolreplication,r.rolinherit,EXISTS(SELECT 1 FROM pg_auth_members a WHERE a.member=r.oid) AS member_of FROM pg_roles r WHERE r.rolname=current_user")).rows[0];
  if(!identity||identity.database!==database||identity.role!==db.rosterRole||identity.login!==identity.role||identity.rolcanlogin!==true||['rolsuper','rolcreatedb','rolcreaterole','rolbypassrls','rolreplication','rolinherit','member_of'].some(k=>identity[k]!==false))throw Error('Unexpected workforce roster runtime login');
  await verifyRosterObjects(pool,true);await verifyIvObjects(pool,false);
  await verifyCoverageObjects(pool,allowSyntheticWorkforceCoverage);
  await verifyCalendarPrivileges(pool,false,allowSyntheticWorkforceCoverage);
  const excessive=(await pool.query("SELECT EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','oa_private','orange_app') AND c.relkind IN ('r','p','v','m','f') AND NOT (n.nspname='oa_private' AND c.relname=ANY($1::text[])) AND (has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES') OR has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER'))) AS excessive",[rosterObjects])).rows[0];
  const extraFunctions=(await pool.query("SELECT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','oa_private','orange_app') AND p.prosecdef AND NOT (n.nspname='oa_private' AND p.proname='apply_workforce_roster_action') AND has_function_privilege(current_user,p.oid,'EXECUTE')) AS excessive")).rows[0];
  if(excessive?.excessive!==false||extraFunctions?.excessive!==false)throw Error('Workforce roster runtime has excessive source privileges');
  workforceRoster=createHostedWorkforceRoster({db,organizationId,allowSyntheticWorkforceRoster,now});
 }
 let workforceCalendar=null;
 if(allowSyntheticWorkforceCoverage){
  const db=workforceCoverageFixture,pool=db.calendarPool;
  if(!pool||Object.values(pools).includes(pool)||actualRoles.has(db.calendarRole)||[db.rosterPool,registeredIvFixture?.ivReviewPool].includes(pool)||[db.rosterRole,registeredIvFixture?.ivReviewRole].includes(db.calendarRole))throw Error('Separate workforce calendar runtime required');
  const identity=(await pool.query("SELECT current_database() AS database,current_user AS role,session_user AS login,r.rolcanlogin,r.rolsuper,r.rolcreatedb,r.rolcreaterole,r.rolbypassrls,r.rolreplication,r.rolinherit,EXISTS(SELECT 1 FROM pg_auth_members a WHERE a.member=r.oid) AS member_of FROM pg_roles r WHERE r.rolname=current_user")).rows[0];
  if(!identity||identity.database!==database||identity.role!==db.calendarRole||identity.login!==identity.role||identity.rolcanlogin!==true||['rolsuper','rolcreatedb','rolcreaterole','rolbypassrls','rolreplication','rolinherit','member_of'].some(k=>identity[k]!==false))throw Error('Unexpected workforce calendar runtime login');
  await verifyCoverageObjects(pool,true,false,true);await verifyCalendarPrivileges(pool,true,true);await verifyRosterObjects(pool,false);await verifyIvObjects(pool,false);
  const excessive=(await pool.query("SELECT EXISTS(SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','oa_private','orange_app') AND c.relkind IN ('r','p','v','m','f') AND NOT (n.nspname='oa_private' AND c.relname=ANY($1::text[])) AND (has_any_column_privilege(current_user,c.oid,'SELECT,INSERT,UPDATE,REFERENCES') OR has_table_privilege(current_user,c.oid,'DELETE,TRUNCATE,TRIGGER'))) AS excessive",[calendarObjects])).rows[0];
  const extraFunctions=(await pool.query("SELECT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','oa_private','orange_app') AND p.prosecdef AND NOT (n.nspname='oa_private' AND p.proname IN ('apply_workforce_shift','apply_workforce_planning')) AND has_function_privilege(current_user,p.oid,'EXECUTE')) AS excessive")).rows[0];
  if(excessive?.excessive!==false||extraFunctions?.excessive!==false)throw Error('Workforce calendar runtime has excessive source privileges');
  workforceCalendar=createHostedWorkforceCalendar({db,organizationId,allowSyntheticWorkforceCalendar:true,now});
 }
 const otherPools=[...Object.values(pools),registeredIvFixture?.ivReviewPool,workforceRosterFixture?.rosterPool,workforceCoverageFixture?.calendarPool].filter(Boolean);
 const otherRoles=[...actualRoles,registeredIvFixture?.ivReviewRole,workforceRosterFixture?.rosterRole,workforceCoverageFixture?.calendarRole].filter(Boolean);
 for(const pool of otherPools)await verifyMedicationPrivileges(pool);
 if(allowSyntheticMedicationStartup)await verifyDedicatedMedicationStartup({fixture:medicationFixture,database,organizationId,otherPools,otherRoles});
 const medicationTransport=allowSyntheticMedicationStartup?createHostedMedicationTransport({db:medicationFixture,organizationId,now,allowSyntheticMedicationTransport:true}):null;
 const core=createHostedCallbackCore({pool:pools.callback,checkinPool:pools.checkin,historyPool:pools.history,retailPool:pools.retail,timePool:pools.time,organizationId,allowedOrigin,workforce,member,schedulePolicy,now,allowSyntheticPublicIntake,businessRecordsEnabled:hasBusiness,businessDraftsEnabled:hasBusinessWrite,businessInvoiceReviewEnabled:allowSyntheticInvoiceReview,allowSyntheticMemberCart,allowSyntheticGuestRetail,allowSyntheticMembershipPeriods,allowSyntheticMemberOrders,registeredIvReview,workforceRoster,allowSyntheticWorkforceCoverage,workforceCalendar,medicationTransport});
 const business=hasBusiness?createHostedBusinessCore({pool:pools.business,reviewWritePool:pools.businessWrite,retailPool:pools.retail,timePool:pools.time,...workforce,organizationId,allowedOrigin,now,allowSyntheticInvoiceReview,allowSyntheticGuestOrders,allowSyntheticMembershipPeriods,allowSyntheticMemberOrders,medicationInventory:medicationTransport?.inventory}):null;
 return Object.freeze({guestRetailReviewEnabled:allowSyntheticGuestRetail,medicationStartupVerified:allowSyntheticMedicationStartup,async handle(request){
  if(!(request instanceof Request))return response(400,'VALIDATION');
  if(request.signal.aborted)return response(400,'VALIDATION');
  if(new URL(request.url).origin!==allowedOrigin)return response(403,'FORBIDDEN');
  if(['/api/owner/records','/api/owner/financial-report'].includes(new URL(request.url).pathname)){
   if(!business)return response(404,'NOT_FOUND');
   const result=await (new URL(request.url).pathname==='/api/owner/financial-report'?business.handleFinancialReport(request):business.handleRegisters(request));
   return new Response(result.body,{status:result.status,headers:{...result.headers,'referrer-policy':'no-referrer','x-frame-options':'DENY','cross-origin-resource-policy':'same-origin'}});
  }
  let rawBody;
  if(request.method==='POST'){
   const length=request.headers.get('content-length');
   if(length!==null&&(!/^\d+$/.test(length)||Number(length)>4096))return response(413,'VALIDATION');
   if(request.body){
    const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
    let size=0;rawBody='';
    try{
     while(true){
      if(request.signal.aborted){await reader.cancel();return response(400,'VALIDATION');}
      const {done,value}=await reader.read();if(done)break;
      size+=value.byteLength;if(size>4096){await reader.cancel();return response(413,'VALIDATION');}
      rawBody+=decoder.decode(value,{stream:true});
     }
     rawBody+=decoder.decode();
    }catch{return response(400,'VALIDATION');}
    finally{reader.releaseLock();}
   }
  }
  if(new URL(request.url).pathname.startsWith('/api/business/')){
   if(!business||!hasBusinessWrite)return response(404,'NOT_FOUND');
   const result=await business.handleReviewedWrite(request,rawBody);
   return new Response(result.body,{status:result.status,headers:{...result.headers,'referrer-policy':'no-referrer','x-frame-options':'DENY','cross-origin-resource-policy':'same-origin'}});
  }
  const result=await core.handle({method:request.method,url:request.url,headers:request.headers,...(rawBody===undefined?{}:{rawBody})});
  return new Response(result.body,{status:result.status,headers:{...result.headers,'referrer-policy':'no-referrer','x-frame-options':'DENY','cross-origin-resource-policy':'same-origin'}});
 }});
}
