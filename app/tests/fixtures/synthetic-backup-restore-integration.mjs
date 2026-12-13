// OA-I02: disposable, test-only native recovery rehearsal. No runtime/export API.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {createCipheriv,createDecipheriv,createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {Pool} from 'pg';
import {startDisposablePostgres,requireDisposableConfig} from '../../db/local-postgres-fixture.mjs';
import {hostedBusinessReadGrantPlan} from '../../db/hosted-review/business-runtime-grants.mjs';

const maxBytes=16*1024*1024,magic=Buffer.from('OA-FIXTURE-PG-1\0','ascii');
const dbPattern=/^oa_fixture_db_[a-f0-9]{24}$/;
const ownerPattern=/^oa_fixture_owner_[a-f0-9]{24}$/;
const businessPattern=/^oa_fixture_business_[a-f0-9]{24}$/;
const u=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const id={org:u(1),other:u(2),contact:u(3),otherContact:u(4),invoice:u(5),otherInvoice:u(6),payment:u(7),otherPayment:u(8),expense:u(9),audit:u(10),idem:u(11),member:u(12),membership:u(13),grant:u(14),redemption:u(15)};
const tables=['public.oa_organizations','public.oa_contacts','public.oa_invoices','public.oa_payments','public.oa_expenses','public.oa_audit_events','public.oa_idempotency_keys','orange_app.members','orange_app.memberships','orange_app.benefit_grants','orange_app.redemptions','orange_app.audit_events'];
function identifier(value,pattern){if(typeof value!=='string'||!pattern.test(value)||value.length!==value.trim().length)throw Error('Invalid fixture identity');return '"'+value+'"';}
function digest(bytes){return createHash('sha256').update(bytes).digest();}
function context(source,target){identifier(source,dbPattern);identifier(target,dbPattern);if(source===target)throw Error('Separate restore target required');return Buffer.concat([magic,Buffer.from(source+'\0'+target,'ascii')]);}
function archiveShape(bytes){return Buffer.isBuffer(bytes)&&bytes.length>5&&bytes.length<=maxBytes&&bytes.subarray(0,5).equals(Buffer.from('PGDMP'));}
function seal(bytes,key,source,target){
 if(!archiveShape(bytes)||!Buffer.isBuffer(key)||key.length!==32)throw Error('Invalid fixture backup');
 const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,nonce,{authTagLength:16});
 cipher.setAAD(context(source,target));
 return Buffer.concat([magic,nonce,cipher.update(bytes),cipher.final(),cipher.getAuthTag()]);
}
function open(envelope,key,source,target,expectedDigest){
 let first,last,bytes,accepted=false;
 try{
  const offset=magic.length+12;
  if(!Buffer.isBuffer(key)||key.length!==32||!Buffer.isBuffer(expectedDigest)||expectedDigest.length!==32||!Buffer.isBuffer(envelope)||envelope.length<=offset+16||envelope.length>offset+16+maxBytes||!envelope.subarray(0,magic.length).equals(magic))throw Error();
  const decipher=createDecipheriv('aes-256-gcm',key,envelope.subarray(magic.length,offset),{authTagLength:16});
  decipher.setAAD(context(source,target));decipher.setAuthTag(envelope.subarray(-16));
  first=decipher.update(envelope.subarray(offset,-16));last=decipher.final();bytes=Buffer.concat([first,last]);
  if(!archiveShape(bytes)||!timingSafeEqual(digest(bytes),expectedDigest))throw Error();
  accepted=true;return bytes;
 }catch{throw Error('Invalid fixture backup');}
 finally{first?.fill(0);last?.fill(0);if(!accepted)bytes?.fill(0);}
}
// Native PostgreSQL tools must match the disposable server. On GitHub's
// hosted Linux runner use ONLY the existing postgres:16 service container;
// never launch a new container, install tools or use a different DB service.
const docker='/usr/bin/docker',socket='--host=unix:///var/run/docker.sock';
function boundedText(executable,args,env){
 const result=spawnSync(executable,args,{encoding:'utf8',timeout:10000,maxBuffer:65536,env});
 if(result.error||result.status!==0||typeof result.stdout!=='string')throw Error('Disposable native client identity probe failed');
 return result.stdout.trim();
}
function nativeEnvironment(config){
 return {PATH:process.env.PATH,LANG:'C',PGPASSWORD:config.password,PGSSLMODE:'disable',PGCONNECT_TIMEOUT:'5',PGPASSFILE:'/dev/null',PGSERVICEFILE:'/dev/null'};
}
function flags(database,port){
 return ['--no-password','--host=127.0.0.1','--port='+port,'--username=oa_fixture_admin','--dbname='+database];
}
function matchingClient(tool,invoke,env){
 const {executable,args}=invoke(tool,['--version']);
 const version=boundedText(executable,args,env);
 if(!new RegExp('^'+tool+' \\(PostgreSQL\\) 16(?:\\.|\\s|$)').test(version))throw Error('PostgreSQL 16 '+tool+' required for disposable native recovery');
}
async function nativeRunner(config,control){
 const env=nativeEnvironment(config);
 let port=55432,invoke;
 if(process.env.GITHUB_ACTIONS==='true'){
  if(process.env.RUNNER_OS!=='Linux'||!existsSync(docker))throw Error('Expected isolated Linux PostgreSQL CI service');
  const local={PATH:process.env.PATH,LANG:'C'};
  const ids=boundedText(docker,[socket,'ps','--no-trunc','--filter','ancestor=postgres:16','--format','{{.ID}}'],local).split('\n').filter(Boolean);
  if(ids.length===0||ids.length>16||ids.some(id=>!/^[a-f0-9]{64}$/.test(id)))throw Error('Invalid disposable PostgreSQL service inventory');
  const matches=[];
  for(const id of ids){
   const inspected=boundedText(docker,[socket,'inspect','--format','{{.Config.Image}}|{{.State.Running}}|{{json .NetworkSettings.Ports}}',id],local).split('|');
   if(inspected.length!==3)throw Error('Invalid disposable PostgreSQL service identity');
   const ports=JSON.parse(inspected[2]);
   if(inspected[0]==='postgres:16'&&inspected[1]==='true'&&Array.isArray(ports?.['5432/tcp'])&&ports['5432/tcp'].some(p=>p.HostPort==='55432'))matches.push(id);
  }
  if(matches.length!==1)throw Error('Exactly one disposable PostgreSQL 16 service required');
  const service=matches[0];port=5432;
  invoke=(tool,args)=>{
   if(!['psql','pg_dump','pg_restore'].includes(tool))throw Error('Invalid disposable native command');
   return {executable:docker,args:[socket,'exec','--interactive','--env','PGPASSWORD','--env','PGSSLMODE=disable','--env','PGCONNECT_TIMEOUT=5','--env','PGPASSFILE=/dev/null','--env','PGSERVICEFILE=/dev/null','--env','LANG=C',service,tool,...args]};
  };
  // Prove that the selected container and the already authenticated host
  // control connection are the SAME cluster, not merely similar services.
  const identitySql="SELECT system_identifier::text || ':' || current_database() || ':' || current_user || ':' || current_setting('server_version_num') FROM pg_control_system()";
  const expected=(await control.query(identitySql.replace(' FROM pg_control_system()', ' AS identity FROM pg_control_system()'))).rows[0].identity;
  const command=invoke('psql',[...flags('oa_fixture_control',port),'--no-psqlrc','--tuples-only','--no-align','--set=ON_ERROR_STOP=1','--command='+identitySql]);
  const observed=boundedText(command.executable,command.args,env);
  if(typeof expected!=='string'||!expected.match(/^\d+:oa_fixture_control:oa_fixture_admin:16\d{4}$/)||observed!==expected)throw Error('Disposable PostgreSQL cluster identity mismatch');
 }else{
  invoke=(tool,args)=>{
   if(!['pg_dump','pg_restore'].includes(tool))throw Error('Invalid native backup tool');
   const versioned='/usr/lib/postgresql/16/bin/'+tool;
   return {executable:existsSync(versioned)?versioned:tool,args};
  };
 }
 matchingClient('pg_dump',invoke,env);matchingClient('pg_restore',invoke,env);
 return Object.freeze({port,invoke,env});
}
function native(tool,database,config,runner,input,restoreOwner){
 identifier(database,dbPattern);
 if(!['pg_dump','pg_restore'].includes(tool)||config.host!=='127.0.0.1'||config.port!==55432||config.user!=='oa_fixture_admin'||![5432,55432].includes(runner.port))throw Error('Invalid disposable native command');
 const base=flags(database,runner.port);
 if(tool==='pg_restore')identifier(restoreOwner,ownerPattern);
 const args=tool==='pg_dump'?[...base,'--format=custom']:[...base,'--single-transaction','--exit-on-error','--role='+restoreOwner];
 if(tool==='pg_restore'&&!archiveShape(input)||tool==='pg_dump'&&input!==undefined)throw Error('Invalid native backup input');
 const command=runner.invoke(tool,args);
 const result=spawnSync(command.executable,command.args,{input,encoding:null,timeout:60000,maxBuffer:maxBytes,windowsHide:true,env:runner.env});
 // Never expose dump bytes, tool stderr, environment or connection details in logs.
 if(result.error||result.status!==0){result.stdout?.fill(0);result.stderr?.fill(0);throw Error(tool+' failed in disposable recovery exercise');}
 result.stderr?.fill(0);
 if(tool==='pg_dump'){if(!archiveShape(result.stdout)){result.stdout?.fill(0);throw Error('Invalid native dump');}return result.stdout;}
 result.stdout?.fill(0);
}
async function seed(q){
 await q("INSERT INTO public.oa_organizations(id,name) VALUES($1,'Synthetic A'),($2,'Synthetic B')",[id.org,id.other]);
 await q("INSERT INTO public.oa_contacts(id,organization_id,display_name) VALUES($1,$2,'Synthetic A'),($3,$4,'Synthetic B')",[id.contact,id.org,id.otherContact,id.other]);
 await q("INSERT INTO public.oa_invoices(id,organization_id,contact_id,status,total_cents,balance_cents) VALUES($1,$2,$3,'paid',2900,0),($4,$5,$6,'paid',4100,0)",[id.invoice,id.org,id.contact,id.otherInvoice,id.other,id.otherContact]);
 await q("INSERT INTO public.oa_payments(id,organization_id,invoice_id,amount_cents,method,status) VALUES($1,$2,$3,2900,'cash','succeeded'),($4,$5,$6,4100,'check','succeeded')",[id.payment,id.org,id.invoice,id.otherPayment,id.other,id.otherInvoice]);
 await q("INSERT INTO public.oa_expenses(id,organization_id,category,amount_cents,incurred_on,status) VALUES($1,$2,'synthetic',1200,'2026-11-10','approved')",[id.expense,id.org]);
 await q("INSERT INTO public.oa_audit_events(id,organization_id,entity_type,entity_id,action) VALUES($1,$2,'payment',$3,'recorded_manual_receipt')",[id.audit,id.org,id.payment]);
 await q("INSERT INTO public.oa_idempotency_keys(id,organization_id,key,request_hash,result_ref,status,result_json) VALUES($1,$2,'fixture_restore_receipt','synthetic_hash',$3,'committed','{\"status\":\"succeeded\"}')",[id.idem,id.org,id.payment]);
 await q("INSERT INTO orange_app.members(id,display_name,status) VALUES($1,'Synthetic member','active')",[id.member]);
 await q("INSERT INTO orange_app.memberships(id,member_id,plan_code,status,period_start,period_end) VALUES($1,$2,'fixture_plan','active','2026-11-01','2026-12-01')",[id.membership,id.member]);
 await q("INSERT INTO orange_app.benefit_grants(id,member_id,membership_id,quantity,expires_at) VALUES($1,$2,$3,3,'2026-12-01')",[id.grant,id.member,id.membership]);
 await q("INSERT INTO orange_app.redemptions(id,member_id,grant_id,quantity,status,staff_subject,idempotency_key) VALUES($1,$2,$3,1,'reversed','fixture_staff','fixture_reversed')",[id.redemption,id.member,id.grant]);
 await q("INSERT INTO orange_app.audit_events(actor_subject,action,target_type,target_id) VALUES('fixture_staff','credit.redeemed','redemption',$1),('fixture_staff','credit.reversed','redemption',$1)",[id.redemption]);
}
async function snapshot(q){
 const rows={};
 for(const table of tables)rows[table]=(await q('SELECT to_jsonb(r)::text AS row FROM '+table+' r ORDER BY id')).rows;
 const schemas="('public','oa_private','orange_app')";
 const relations=(await q("SELECT n.nspname,c.relname,c.relkind,pg_get_userbyid(c.relowner) AS owner,c.relrowsecurity,c.relforcerowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN "+schemas+" AND c.relkind IN ('r','p','v','m','S') ORDER BY 1,2")).rows;
 const constraints=(await q("SELECT n.nspname,c.relname,k.conname,pg_get_constraintdef(k.oid) AS definition,k.convalidated FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN "+schemas+" ORDER BY 1,2,3")).rows;
 const policies=(await q('SELECT * FROM pg_policies WHERE schemaname IN '+schemas+' ORDER BY schemaname,tablename,policyname')).rows;
 const triggers=(await q("SELECT n.nspname,c.relname,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid) AS definition FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE NOT t.tgisinternal AND n.nspname IN "+schemas+" ORDER BY 1,2,3")).rows;
 const sequence=(await q('SELECT last_value::text,is_called FROM orange_app.audit_events_id_seq')).rows;
 const extensions=(await q('SELECT extname,extversion,pg_get_userbyid(extowner) AS owner FROM pg_extension ORDER BY extname')).rows;
 return {rows,relations,constraints,policies,triggers,sequence,extensions};
}
async function asRole(pool,role,work){
 const name=role==='anon'||role==='authenticated'?role:identifier(role,businessPattern);
 const c=await pool.connect();let discard=false;
 try{await c.query('BEGIN');await c.query('SET LOCAL ROLE '+name);assert.equal((await c.query('SELECT current_user AS role')).rows[0].role,role);return await work((sql,values=[])=>c.query(sql,values));}
 finally{try{await c.query('ROLLBACK');}catch{discard=true;}c.release(discard);}
}
async function checkRestricted(asBusiness,asBrowser){
 const visible=await asBusiness(q=>q('SELECT id,amount_cents FROM public.oa_payments ORDER BY id'));
 assert.deepEqual(visible.rows,[{id:id.payment,amount_cents:'2900'}]);
 await assert.rejects(()=>asBusiness(q=>q('SELECT external_reference FROM public.oa_payments')),{code:'42501'});
 await assert.rejects(()=>asBusiness(q=>q('UPDATE public.oa_payments SET amount_cents=999')),{code:'42501'});
 for(const role of ['anon','authenticated'])await assert.rejects(()=>asBrowser(role,q=>q('SELECT id FROM public.oa_payments')),{code:'42501'});
}

test('OA-I02 native encrypted disposable PostgreSQL recovery preserves historical records, schema and role isolation',async()=>{
 const config=requireDisposableConfig(),source=await startDisposablePostgres({schemaMode:'hosted-operational-candidate'});
 let control,targetPool,targetName,created=false,dump,encrypted,key,expectedDigest,restored=false;
 try{
  identifier(source.database,dbPattern);identifier(source.businessRole,businessPattern);
  const owner=(await source.query('SELECT current_database() AS db,current_user AS owner')).rows[0];
  assert.equal(owner.db,source.database);identifier(owner.owner,ownerPattern);
  const serverVersion=(await source.query("SELECT current_setting('server_version_num') AS version")).rows[0].version;
  assert.equal(Math.floor(Number(serverVersion)/10000),16,'Disposable PostgreSQL server major must match native clients');
  await seed(source.query);
  for(const sql of hostedBusinessReadGrantPlan({roleName:source.businessRole,organizationId:id.org}))await source.query(sql);
  const sourceBusiness=work=>work((sql,values=[])=>source.businessPool.query(sql,values));
  await checkRestricted(sourceBusiness,source.asBrowserRole);
  const before=await snapshot(source.query);
  assert.equal(before.rows['public.oa_payments'].length,2);assert.equal(before.rows['orange_app.audit_events'].length,2);
  control=new Pool({...config,max:1});
  const proof=(await control.query('SELECT current_database() AS db,current_user AS usr,session_user AS session,rolsuper FROM pg_roles WHERE rolname=current_user')).rows[0];
  assert.deepEqual(proof,{db:'oa_fixture_control',usr:'oa_fixture_admin',session:'oa_fixture_admin',rolsuper:true});
  const runner=await nativeRunner(config,control);
  targetName='oa_fixture_db_'+randomBytes(12).toString('hex');assert.notEqual(targetName,source.database);
  const quotedTarget=identifier(targetName,dbPattern);
  await control.query('CREATE DATABASE '+quotedTarget+' OWNER '+identifier(owner.owner,ownerPattern)+' TEMPLATE template0');created=true;
  targetPool=new Pool({...config,database:targetName,max:2});
  const target=Object.freeze({database:targetName});
  const tq=(sql,values=[])=>targetPool.query(sql,values);
  async function empty(){
   const state=(await tq("SELECT current_database() AS db,current_user AS usr,session_user AS session,(SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname=current_database()) AS owner,(SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%') AS objects,(SELECT count(*)::int FROM pg_namespace WHERE nspname NOT IN ('pg_catalog','information_schema','public') AND nspname NOT LIKE 'pg_toast%' AND nspname NOT LIKE 'pg_temp%') AS schemas")).rows[0];
   assert.deepEqual(state,{db:targetName,usr:'oa_fixture_admin',session:'oa_fixture_admin',owner:owner.owner,objects:0,schemas:0});
  }
  async function restore(candidate,bytes,secret,hash){
   if(candidate!==target||!created||restored||targetName===source.database)throw Error('Unapproved fixture restore target');
   await empty();const clear=open(bytes,secret,source.database,targetName,hash);
   try{native('pg_restore',targetName,config,runner,clear,owner.owner);restored=true;}finally{clear.fill(0);}
  }
  await empty();dump=native('pg_dump',source.database,config,runner);expectedDigest=digest(dump);key=randomBytes(32);
  encrypted=seal(dump,key,source.database,targetName);dump.fill(0);dump=undefined;
  await assert.rejects(()=>restore(source,encrypted,key,expectedDigest),/Unapproved fixture restore target/);
  await assert.rejects(()=>restore({database:targetName},encrypted,key,expectedDigest),/Unapproved fixture restore target/);
  await assert.rejects(()=>restore(target,encrypted,randomBytes(32),expectedDigest),/Invalid fixture backup/);
  await assert.rejects(()=>restore(target,encrypted,key,Buffer.alloc(32)),/Invalid fixture backup/);
  assert.throws(()=>open(encrypted,key,targetName,source.database,expectedDigest),/Invalid fixture backup/);
  for(const index of [0,magic.length,magic.length+12,encrypted.length-1]){
   const corrupt=Buffer.from(encrypted);corrupt[index]^=1;await assert.rejects(()=>restore(target,corrupt,key,expectedDigest),/Invalid fixture backup/);corrupt.fill(0);
  }
  await assert.rejects(()=>restore(target,encrypted.subarray(0,-1),key,expectedDigest),/Invalid fixture backup/);
  await empty();await restore(target,encrypted,key,expectedDigest);
  await assert.rejects(()=>restore(target,encrypted,key,expectedDigest),/Unapproved fixture restore target/);
  assert.deepEqual(await snapshot(tq),before);
  const targetBusiness=work=>asRole(targetPool,source.businessRole,work);
  await checkRestricted(targetBusiness,(role,work)=>asRole(targetPool,role,work));
  await assert.rejects(()=>asRole(targetPool,source.businessRole,q=>q('SELECT * FROM orange_app.benefit_grants')),{code:'42501'});
  await assert.rejects(()=>tq('UPDATE public.oa_payments SET amount_cents=-1 WHERE id=$1',[id.payment]),{code:'23514'});
  await assert.rejects(()=>tq('UPDATE public.oa_payments SET invoice_id=$1 WHERE id=$2',[id.otherInvoice,id.payment]),{code:'23503'});
  await assert.rejects(()=>tq("INSERT INTO public.oa_idempotency_keys(organization_id,key,request_hash) VALUES($1,'fixture_restore_receipt','duplicate')",[id.org]),{code:'23505'});
  await assert.rejects(()=>tq('SELECT orange_app.redeem_credit($1,$2,1,$3)',[id.grant,id.member,'fixture_staff']),{code:'42501'});
  assert.deepEqual(await snapshot(tq),before);assert.deepEqual(await snapshot(source.query),before);
 }finally{
  dump?.fill(0);key?.fill(0);encrypted?.fill(0);expectedDigest?.fill(0);
  const errors=[];
  if(targetPool)try{await targetPool.end();}catch(error){errors.push(error);}
  if(created)try{
   let drained=false;
   for(let n=0;n<50;n++){
    const active=await control.query('SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname=$1',[targetName]);
    if(active.rows[0].n===0){drained=true;break;}await delay(100);
   }
   if(!drained)throw Error('Disposable restore target still has active sessions');
   await control.query('DROP DATABASE '+identifier(targetName,dbPattern));
   assert.equal((await control.query('SELECT 1 FROM pg_database WHERE datname=$1',[targetName])).rowCount,0);
  }catch(error){errors.push(error);}
  if(control)try{await control.end();}catch(error){errors.push(error);}
  try{await source.close();}catch(error){errors.push(error);}
  if(errors.length)throw new AggregateError(errors,'Disposable recovery cleanup failed');
 }
});
