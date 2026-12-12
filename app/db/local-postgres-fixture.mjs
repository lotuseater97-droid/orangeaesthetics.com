// Disposable local PostgreSQL only. Never use production/hosted credentials.
// Existing review-only SQL is exercised unchanged, with minimal local auth stand-ins.
import {Pool} from 'pg';
import {randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
const adminUser='oa_fixture_admin',controlDatabase='oa_fixture_control';
const adminPassword='oa_fixture_ci_only_not_a_secret';
const providerKeys=['DATABASE_URL','NEON_DEV_DATABASE_URL','STRIPE_SECRET_KEY','STRIPE_TEST_SECRET_KEY','STRIPE_WEBHOOK_SECRET','STRIPE_PUBLISHABLE_KEY','OIDC_ISSUER','OIDC_AUDIENCE','OIDC_JWKS_URL','SESSION_SECRET'];
const localFixtures=new WeakSet(),registeredIvFixtures=new WeakSet(),workforceRosterFixtures=new WeakSet(),workforceCalendarFixtures=new WeakSet(),medicationCatalogFixtures=new WeakSet();
export const isDisposableMedicationCatalogPostgres=value=>medicationCatalogFixtures.has(value);
export const isDisposableWorkforceCalendarPostgres=value=>workforceCalendarFixtures.has(value);
export const isDisposableWorkforceRosterPostgres=value=>workforceRosterFixtures.has(value);
export const isDisposableRegisteredIvPostgres=value=>registeredIvFixtures.has(value);
export const isDisposablePostgres=value=>localFixtures.has(value);
const sqlPaths=Object.freeze(['db/local-postgres-bootstrap.sql','business-schema.staging.sql','idempotency-migration.staging.sql','invoice-pricing-migration.staging.sql','booking-reservations.staging.sql','db/local-member-fixture.sql','db/local-member-dashboard-fixture.sql','db/local-member-cart-fixture.sql','db/local-guest-retail-fixture.sql','db/local-checkin-fixture.sql','db/local-appointment-fixture.sql','db/local-staff-time-fixture.sql']);
export const localSqlPaths=()=>[...sqlPaths];
const hostedCandidatePaths=Object.freeze(['db/hosted-review/orange-app-forward-baseline.sql','db/credit-expiry-policy.sql','db/hosted-review/business-core.sql']);
const hostedCallbackPaths=Object.freeze([...hostedCandidatePaths,'db/hosted-review/business-callbacks.sql']);
const hostedSchedulePaths=Object.freeze([...hostedCallbackPaths,'db/hosted-review/business-scheduling.sql']);
const hostedCheckinPaths=Object.freeze([...hostedSchedulePaths,'db/hosted-review/business-checkin.sql']);
const hostedTimePaths=Object.freeze([...hostedCheckinPaths,'db/hosted-review/business-staff-time.sql','db/hosted-review/business-staff-weekly.sql']);
const hostedRetailPaths=Object.freeze([...hostedCheckinPaths,'db/hosted-review/business-retail.sql','db/hosted-review/business-retail-returns.sql']);
const hostedOperationalPaths=Object.freeze([...new Set([...hostedRetailPaths,...hostedTimePaths,'db/hosted-review/business-member-cart.sql','db/hosted-review/business-guest-retail.sql','db/hosted-review/business-membership-periods.sql','db/hosted-review/business-retail-registered-evidence.sql'])]);
export function requireDisposableConfig(env=process.env){
 if(env.OA_DISPOSABLE_POSTGRES!=='1')throw Error('Explicit disposable PostgreSQL mode required');
 if(providerKeys.some(k=>env[k])||env.STRIPE_LIVEMODE==='true'||Object.keys(env).some(k=>/^PG(?:HOST|PORT|DATABASE|USER|PASSWORD|PASSFILE|SERVICE|OPTIONS|SSL|REQUIREPEER|CHANNELBINDING|GSS|TARGETSESSIONATTRS)/.test(k)&&env[k]))throw Error('Remove external/provider PostgreSQL configuration before local fixture');
 return Object.freeze({host:'127.0.0.1',port:55432,database:controlDatabase,user:adminUser,password:adminPassword,ssl:false,connectionTimeoutMillis:5000,statement_timeout:15000,query_timeout:20000,max:4});
}
const safeName=value=>{if(!/^oa_fixture_(?:db|owner|runtime|checkin|history|retail|time|business|businesswrite|ivreview|roster|calendar|medcatalog|portalauth)_[a-f0-9]{24}$/.test(value))throw Error('Invalid generated fixture identity');return '"'+value+'"';};
async function transaction(pool,work){
 const c=await pool.connect();let discard=false;
 try{await c.query('BEGIN');const result=await work(c);await c.query('COMMIT');return result;}
 catch(error){try{await c.query('ROLLBACK');}catch{discard=true;}throw error;}
 finally{c.release(discard);}
}
export async function startDisposablePostgres({env=process.env,schemaMode='local-demo',registeredIv=false,workforceRoster=false,workforceCalendar=false,medicationCatalog=false,portalAuth=false}={}){
 if(typeof portalAuth!=='boolean'||portalAuth&&schemaMode!=='hosted-operational-candidate')throw Error('Explicit disposable portal authentication composition required');
 if(typeof medicationCatalog!=='boolean'||medicationCatalog&&schemaMode!=='hosted-operational-candidate')throw Error('Explicit disposable medication catalog required');
 if(typeof workforceCalendar!=='boolean'||workforceCalendar&&schemaMode!=='hosted-operational-candidate')throw Error('Explicit disposable combined workforce calendar required');
 if(typeof workforceRoster!=='boolean'||workforceRoster&&schemaMode!=='hosted-operational-candidate')throw Error('Explicit disposable combined workforce roster required');
 if(typeof registeredIv!=='boolean'||registeredIv&&schemaMode!=='hosted-operational-candidate')throw Error('Explicit disposable combined IV review fixture required');
 const config=requireDisposableConfig(env);
 if(!['local-demo','hosted-candidate','hosted-callback-candidate','hosted-schedule-candidate','hosted-checkin-candidate','hosted-membership-candidate','hosted-retail-candidate','hosted-time-candidate','hosted-operational-candidate'].includes(schemaMode))throw Error('Unknown disposable schema mode');
 const selectedPaths=schemaMode==='local-demo'?sqlPaths:schemaMode==='hosted-operational-candidate'?hostedOperationalPaths:schemaMode==='hosted-time-candidate'?hostedTimePaths:schemaMode==='hosted-retail-candidate'?hostedRetailPaths:['hosted-checkin-candidate','hosted-membership-candidate'].includes(schemaMode)?hostedCheckinPaths:schemaMode==='hosted-schedule-candidate'?hostedSchedulePaths:schemaMode==='hosted-callback-candidate'?hostedCallbackPaths:hostedCandidatePaths;
 const admin=new Pool(config);
 let portalAuthRole,portalAuthPool,createdPortalAuth=false;
 let database,owner,runtimeRole,checkinRole,historyRole,retailRole,timeRole,businessRole,businessWriteRole,createdBusinessWrite=false,createdBusiness=false,createdTime=false,createdRetail=false,createdDatabase=false,createdOwner=false,createdRuntime=false,createdCheckin=false,createdHistory=false,pool,inspectionPool,runtimePool,checkinPool,historyPool,retailPool,timePool,businessPool,businessWritePool,ivReviewRole,ivReviewPool,createdIvReview=false,rosterRole,rosterPool,createdRoster=false,calendarRole,calendarPool,createdCalendar=false,medicationCatalogRole,medicationCatalogPool,createdMedicationCatalog=false,closed=false;
 const close=async()=>{
  if(closed)return;closed=true;
  const errors=[];
  for(const p of [pool,inspectionPool,runtimePool,checkinPool,historyPool,retailPool,timePool,businessPool,businessWritePool,ivReviewPool,rosterPool,calendarPool,medicationCatalogPool,portalAuthPool])if(p)try{await p.end();}catch(e){errors.push(e);}
  if(createdDatabase)try{
   // pool.end() closes sockets, but server-side disconnect may still be in flight.
   // Never forcibly terminate a connection during ordinary fixture teardown.
   let drained=false;
   for(let attempt=0;attempt<50;attempt++){
    const active=await admin.query('SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=$1',[database]);
    if(active.rows[0].n===0){drained=true;break;}
    await delay(100);
   }
   if(!drained)throw Error('Fixture sessions did not close before database cleanup');
   await admin.query('DROP DATABASE '+safeName(database));
   const remaining=await admin.query('SELECT 1 FROM pg_database WHERE datname=$1',[database]);
   if(remaining.rows.length!==0)throw Error('Fixture database cleanup not confirmed');
  }catch(e){errors.push(e);}
  if(createdPortalAuth)try{await admin.query('DROP ROLE '+safeName(portalAuthRole));const remaining=await admin.query('SELECT 1 FROM pg_roles WHERE rolname=$1',[portalAuthRole]);if(remaining.rows.length!==0)throw Error('Fixture portal authentication role cleanup not confirmed');}catch(e){errors.push(e);}
  if(createdMedicationCatalog)try{await admin.query('DROP ROLE '+safeName(medicationCatalogRole));}catch(e){errors.push(e);}
  if(createdCalendar)try{await admin.query('DROP ROLE '+safeName(calendarRole));}catch(e){errors.push(e);}
  if(createdRoster)try{await admin.query('DROP ROLE '+safeName(rosterRole));}catch(e){errors.push(e);}
  if(createdIvReview)try{await admin.query('DROP ROLE '+safeName(ivReviewRole));}catch(e){errors.push(e);}
  if(createdBusinessWrite)try{await admin.query('DROP ROLE '+safeName(businessWriteRole));}catch(e){errors.push(e);}
  if(createdBusiness)try{await admin.query('DROP ROLE '+safeName(businessRole));}catch(e){errors.push(e);}
  if(createdTime)try{await admin.query('DROP ROLE '+safeName(timeRole));}catch(e){errors.push(e);}
  if(createdRetail)try{await admin.query('DROP ROLE '+safeName(retailRole));}catch(e){errors.push(e);}
  if(createdHistory)try{await admin.query('DROP ROLE '+safeName(historyRole));}catch(e){errors.push(e);}
  if(createdCheckin)try{await admin.query('DROP ROLE '+safeName(checkinRole));}catch(e){errors.push(e);}
  if(createdRuntime)try{await admin.query('DROP ROLE '+safeName(runtimeRole));}catch(e){errors.push(e);}
  if(createdOwner)try{await admin.query('DROP ROLE '+safeName(owner));const remaining=await admin.query('SELECT 1 FROM pg_roles WHERE rolname=$1',[owner]);if(remaining.rows.length!==0)throw Error('Fixture owner cleanup not confirmed');}catch(e){errors.push(e);}
  try{await admin.end();}catch(e){errors.push(e);}
  if(errors.length)throw new AggregateError(errors,'Disposable PostgreSQL teardown failed');
 };
 try{
  const proof=await admin.query("SELECT current_database() AS db, current_user AS usr, rolsuper FROM pg_roles WHERE rolname=current_user");
  if(proof.rows.length!==1||proof.rows[0].db!==controlDatabase||proof.rows[0].usr!==adminUser||proof.rows[0].rolsuper!==true)throw Error('Unexpected disposable PostgreSQL control identity');
  const existing=await admin.query("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog','information_schema')");
  if(existing.rows[0].n!==0)throw Error('Control database is not empty; refusing fixture setup');
  // Cluster is created by isolated CI. These roles have no login or privileges.
  await admin.query("DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF; IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF; END $$");
  const roles=await admin.query("SELECT rolname,rolcanlogin,rolsuper,rolcreaterole,rolcreatedb,rolbypassrls FROM pg_roles WHERE rolname IN ('anon','authenticated')");
  if(roles.rows.length!==2||roles.rows.some(r=>r.rolcanlogin||r.rolsuper||r.rolcreaterole||r.rolcreatedb||r.rolbypassrls))throw Error('Unsafe synthetic browser role');
  const suffix=randomBytes(12).toString('hex'),password=randomBytes(24).toString('hex');
  database='oa_fixture_db_'+suffix;owner='oa_fixture_owner_'+suffix;
  await admin.query("CREATE ROLE "+safeName(owner)+" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS PASSWORD '"+password+"'");createdOwner=true;
  await admin.query('CREATE DATABASE '+safeName(database)+' OWNER '+safeName(owner));createdDatabase=true;
  pool=new Pool({...config,database,user:owner,password,max:6});
  inspectionPool=new Pool({...config,database,max:2});
  const identity=await pool.query('SELECT current_database() AS db,current_user AS usr,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user');
  if(identity.rows[0]?.db!==database||identity.rows[0]?.usr!==owner||identity.rows[0]?.rolsuper!==false||identity.rows[0]?.rolbypassrls!==false)throw Error('Unsafe fixture application role');
  const sources=await Promise.all(selectedPaths.map(path=>readFile(new URL('../'+path,import.meta.url),'utf8')));
  const migrate=()=>transaction(pool,async client=>{for(let index=0;index<sources.length;index++){try{await client.query(sources[index]);}catch(error){error.message='Disposable migration '+selectedPaths[index]+': '+error.message+(error.position?' (SQL position '+error.position+')':'')+(error.internalPosition?' (body position '+error.internalPosition+')':'');throw error;}}});
  await migrate();
  if(['hosted-callback-candidate','hosted-schedule-candidate','hosted-checkin-candidate','hosted-membership-candidate','hosted-retail-candidate','hosted-time-candidate','hosted-operational-candidate'].includes(schemaMode)){
   runtimeRole='oa_fixture_runtime_'+suffix;const runtimePassword=randomBytes(24).toString('hex');
   await admin.query("CREATE ROLE "+safeName(runtimeRole)+" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION PASSWORD '"+runtimePassword+"'");createdRuntime=true;
   runtimePool=new Pool({...config,database,user:runtimeRole,password:runtimePassword,max:4});
  }
  if(['hosted-checkin-candidate','hosted-operational-candidate'].includes(schemaMode)){
   checkinRole='oa_fixture_checkin_'+suffix;const checkinPassword=randomBytes(24).toString('hex');
   await admin.query("CREATE ROLE "+safeName(checkinRole)+" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION PASSWORD '"+checkinPassword+"'");createdCheckin=true;
   checkinPool=new Pool({...config,database,user:checkinRole,password:checkinPassword,max:4});
  }
  if(['hosted-membership-candidate','hosted-operational-candidate'].includes(schemaMode)){
   historyRole='oa_fixture_history_'+suffix;const historyPassword=randomBytes(24).toString('hex');
   await admin.query("CREATE ROLE "+safeName(historyRole)+" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION PASSWORD '"+historyPassword+"'");createdHistory=true;
   historyPool=new Pool({...config,database,user:historyRole,password:historyPassword,max:4});
  }
  if(['hosted-retail-candidate','hosted-operational-candidate'].includes(schemaMode)){
   retailRole='oa_fixture_retail_'+suffix;const retailPassword=randomBytes(24).toString('hex');
   await admin.query("CREATE ROLE "+safeName(retailRole)+" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION PASSWORD '"+retailPassword+"'");createdRetail=true;
   retailPool=new Pool({...config,database,user:retailRole,password:retailPassword,max:4});
  }
  if(['hosted-time-candidate','hosted-operational-candidate'].includes(schemaMode)){
   timeRole='oa_fixture_time_'+suffix;const timePassword=randomBytes(24).toString('hex');
   await admin.query("CREATE ROLE "+safeName(timeRole)+" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION PASSWORD '"+timePassword+"'");createdTime=true;
   timePool=new Pool({...config,database,user:timeRole,password:timePassword,max:4});
  }
  if(schemaMode==='hosted-operational-candidate'){
   businessRole='oa_fixture_business_'+suffix;const businessPassword=randomBytes(24).toString('hex');
   await admin.query("CREATE ROLE "+safeName(businessRole)+" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION PASSWORD '"+businessPassword+"'");createdBusiness=true;
   businessPool=new Pool({...config,database,user:businessRole,password:businessPassword,max:4});
   businessWriteRole='oa_fixture_businesswrite_'+suffix;const businessWritePassword=randomBytes(24).toString('hex');
   await admin.query("CREATE ROLE "+safeName(businessWriteRole)+" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION PASSWORD '"+businessWritePassword+"'");createdBusinessWrite=true;
   businessWritePool=new Pool({...config,database,user:businessWriteRole,password:businessWritePassword,max:4});
  }
  if(registeredIv){
   ivReviewRole='oa_fixture_ivreview_'+suffix;const ivReviewPassword=randomBytes(24).toString('hex');
   await admin.query("CREATE ROLE "+safeName(ivReviewRole)+" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION PASSWORD '"+ivReviewPassword+"'");createdIvReview=true;
   ivReviewPool=new Pool({...config,database,user:ivReviewRole,password:ivReviewPassword,max:4});
  }
  if(workforceRoster){
   rosterRole='oa_fixture_roster_'+suffix;const rosterPassword=randomBytes(24).toString('hex');
   await admin.query("CREATE ROLE "+safeName(rosterRole)+" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION PASSWORD '"+rosterPassword+"'");createdRoster=true;
   rosterPool=new Pool({...config,database,user:rosterRole,password:rosterPassword,max:4});
  }
  if(workforceCalendar){
   calendarRole='oa_fixture_calendar_'+suffix;const calendarPassword=randomBytes(24).toString('hex');
   await admin.query("CREATE ROLE "+safeName(calendarRole)+" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION PASSWORD '"+calendarPassword+"'");createdCalendar=true;
   calendarPool=new Pool({...config,database,user:calendarRole,password:calendarPassword,max:4});
  }
  if(medicationCatalog){
   medicationCatalogRole='oa_fixture_medcatalog_'+suffix;const medPassword=randomBytes(24).toString('hex');
   await admin.query("CREATE ROLE "+safeName(medicationCatalogRole)+" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION PASSWORD '"+medPassword+"'");createdMedicationCatalog=true;
   medicationCatalogPool=new Pool({...config,database,user:medicationCatalogRole,password:medPassword,max:4});
  }
  if(portalAuth){
   portalAuthRole='oa_fixture_portalauth_'+suffix;const authPassword=randomBytes(24).toString('hex');
   await admin.query("CREATE ROLE "+safeName(portalAuthRole)+" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS NOREPLICATION PASSWORD '"+authPassword+"'");createdPortalAuth=true;
   portalAuthPool=new Pool({...config,database,user:portalAuthRole,password:authPassword,max:4});
  }
  // Separate admin connection only for SET LOCAL ROLE negative browser tests.
  const asBrowserRole=async(role,work)=>{
   if(!['anon','authenticated'].includes(role)||typeof work!=='function')throw TypeError('Invalid fixture browser role');
   return transaction(inspectionPool,async client=>{
    await client.query('SET LOCAL ROLE '+role);
    const verified=await client.query('SELECT current_user AS usr');
    if(verified.rows[0].usr!==role)throw Error('Fixture browser role mismatch');
    return work((sql,values=[])=>client.query(sql,values));
   });
  };
  const fixture=Object.freeze({mode:'disposable-postgres',schemaMode,database,query:(sql,values=[])=>pool.query(sql,values),pool,migrate,asBrowserRole,close,...(runtimePool?{runtimePool,runtimeRole}:{}),...(checkinPool?{checkinPool,checkinRole}:{}),...(historyPool?{historyPool,historyRole}:{}),...(retailPool?{retailPool,retailRole}:{}),...(timePool?{timePool,timeRole}:{}),...(businessPool?{businessPool,businessRole}:{}) ,...(businessWritePool?{businessWritePool,businessWriteRole}:{}),...(ivReviewPool?{ivReviewPool,ivReviewRole}:{}),...(rosterPool?{rosterPool,rosterRole}:{}),...(calendarPool?{calendarPool,calendarRole}:{}),...(medicationCatalogPool?{medicationCatalogPool,medicationCatalogRole}:{}),...(portalAuthPool?{portalAuthPool,portalAuthRole}:{})});
  if(schemaMode==='local-demo')localFixtures.add(fixture);if(registeredIv)registeredIvFixtures.add(fixture);if(workforceRoster)workforceRosterFixtures.add(fixture);if(workforceCalendar)workforceCalendarFixtures.add(fixture);if(medicationCatalog)medicationCatalogFixtures.add(fixture);return fixture;
 }catch(error){try{await close();}catch(cleanup){throw new AggregateError([error,cleanup],'Fixture setup and teardown failed');}throw error;}
}
