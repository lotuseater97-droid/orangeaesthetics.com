// Local-only synthetic owner access to the existing verified protected application.
// This is not a production identity provider or remotely deployable hosting adapter.
import {createServer} from 'node:https';
import {randomBytes,randomUUID,scryptSync,timingSafeEqual} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {startDisposablePostgres,requireDisposableConfig} from '../db/local-postgres-fixture.mjs';
import {seedHostedOperationalFixture} from '../tests/fixtures/hosted-operational-fixture.mjs';
import {createHostedOperationalApplication} from './hosted-operational-application.mjs';
import {createHostedPortalApplication} from './hosted-portal-application.mjs';
import {createHostedMedicationCatalog} from '../lib/hosted-medication-catalog.mjs';
import {createHostedMedicationReceiving} from '../lib/hosted-medication-receiving.mjs';
import {hashHostedSession} from '../lib/hosted-subject-verifier.mjs';

const roles=['owner','manager','clinician','ma','receptionist','member','member2'];
const memberAccounts=new Set(['member','member2']);
const cookieName='__Host-oa-review';
const maxSessionAge=8*60*60*1000,idleAge=30*60*1000;
const secureHeaders=Object.freeze({'cache-control':'no-store','x-content-type-options':'nosniff','x-frame-options':'DENY','referrer-policy':'no-referrer','x-robots-tag':'noindex, nofollow','cross-origin-resource-policy':'same-origin','permissions-policy':'camera=(), microphone=(), geolocation=()','content-security-policy':"default-src 'none'; form-action 'self'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'"});
const answer=(res,status,body='',extra={})=>{res.writeHead(status,{...secureHeaders,'content-type':'text/html; charset=utf-8',...extra});res.end(body);};
const json=(res,status,error)=>answer(res,status,JSON.stringify({error}),{'content-type':'application/json; charset=utf-8'});
const redirect=(res,path,extra={})=>answer(res,303,'',{location:path,...extra});
const cookie=(value,maxAge)=>cookieName+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+maxAge;
const cookieId=headers=>{const hits=(headers.get('cookie')??'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(cookieName+'='));const id=hits.length===1?hits[0].slice(cookieName.length+1):'';return /^[A-Za-z0-9_-]{43}$/.test(id)?id:null;};
function loginHtml(message=''){
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Orange Aesthetics | Portal</title><style>*{box-sizing:border-box}body{background:#f5f4ef;color:#203c32;font:16px system-ui;margin:0;padding:clamp(16px,5vw,48px);min-height:100vh;display:grid;place-items:center}main{width:min(100%,460px);background:white;padding:clamp(20px,5vw,36px);border:1px solid #d8ded7;border-radius:16px;box-shadow:0 12px 40px #203c320d}.brand{color:#896539;letter-spacing:.13em;font-size:.92rem;font-weight:700;margin:0 0 6px;text-align:center}.subtitle{text-align:center;color:#52665c;margin:0 0 24px}h1{font:normal 2rem Georgia,serif;margin:0 0 8px}label,input,button{display:block;width:100%}label{margin-top:16px;font-weight:600}input{margin-top:6px;padding:12px;font:inherit;border:1px solid #8d9d94;border-radius:6px}button{margin-top:20px;padding:13px;background:#254b3b;color:white;border:0;border-radius:6px;font:inherit;font-weight:600}input:focus-visible,button:focus-visible{outline:3px solid #896539;outline-offset:3px}p{line-height:1.5}.notice{background:#fff3de;padding:12px;border-radius:8px;font-size:.88rem}.error{color:#8c2920}.small{color:#52665c;font-size:.88rem}hr{border:0;border-top:1px solid #d8ded7;margin:24px 0}</style></head><body><main><p class="brand">ORANGE AESTHETICS</p><p class="subtitle">Patient &amp; Staff Portal</p><h1>Welcome back</h1><p>Sign in to access your account.</p><form action="/login" method="post" autocomplete="off"><label for="username">Username</label><input id="username" name="username" maxlength="16" required autocomplete="username"><label for="password">Review password</label><input id="password" name="password" type="password" maxlength="128" required autocomplete="current-password"><button type="submit">Sign in</button></form>'+(message?'<p class="error" role="alert">'+message+'</p>':'')+'<hr><p class="notice">Private local review — fictional records only. Do not enter real patient, employee, payment or supplier data.</p><p class="small">Use the temporary credentials created on this computer. Registration and password recovery are not available in this local review.</p></main></body></html>';
}
// HTML form POSTs require a same-origin Origin header. no-referrer makes it null.
// Keep referrers suppressed across origins; never relax the exact POST origin check.
const loginResponse=(res,status,message='',extra={})=>answer(res,status,loginHtml(message),{'referrer-policy':'same-origin',...extra});
function buildPasswords(passwords){
 if(!passwords||typeof passwords!=='object'||Array.isArray(passwords)||!Object.hasOwn(passwords,'owner')||Object.keys(passwords).some(r=>!roles.includes(r)))throw Error('Owner review password required');
 const values=Object.values(passwords);
 if(values.some(p=>typeof p!=='string'||p.length<16||p.length>128||!p.trim()||/[\u0000-\u001f\u007f]/.test(p))||new Set(values).size!==values.length)throw Error('Distinct temporary review passwords of at least 16 characters required');
 return new Map(Object.entries(passwords).map(([role,p])=>{const salt=randomBytes(32);return [role,{salt,digest:scryptSync(p,salt,32)}];}));
}
async function installMedication(db,org){
 for(const [file,name] of [['catalog','Catalog'],['receiving','Receiving'],['lifecycle','Lifecycle'],['lot-recall','LotRecall'],['correction','Correction'],['physical-count','PhysicalCount'],['valuation','Valuation'],['supplier-match','SupplierMatch'],['inventory-overview','InventoryOverview']]){
  const grant=(await import('../db/hosted-review/medication-'+file+'-runtime-grants.mjs'))['medication'+name+'GrantPlan'];
  for(const sql of grant({roleName:db.medicationCatalogRole,organizationId:org,['allowSyntheticMedication'+name]:true}))await db.query(sql);
 }
}
export async function startOwnerReview({env=process.env,tls,port=8790,passwords,sessionNow=Date.now}={}){
 if(env.OA_OWNER_REVIEW!=='1'||!tls||typeof sessionNow!=='function'||!Number.isInteger(port)||port<0||port>65535)throw Error('Explicit local owner review mode required');
 requireDisposableConfig(env);
 const credentials=buildPasswords(passwords),dummySalt=randomBytes(32),dummyDigest=scryptSync(randomBytes(32),dummySalt,32);
 const sessions=new Map(),memberIds=new Map();let failures=[],db,portal,fixture,origin,closed=false,ready=false,identityFixture;
 // These writes are confined to the explicitly disposable fixture; no production session adapter.
 const endReviewSession=async id=>{
  const s=sessions.get(id);if(!s)return false;
  sessions.delete(id);
  if(s.memberHash)await db.query('UPDATE oa_private.checkin_sessions SET revoked_at=GREATEST(issued_at,now()) WHERE organization_id=$1 AND member_id=$2 AND session_hash=$3 AND revoked_at IS NULL',[identityFixture.ids.org,memberIds.get(s.role),s.memberHash]);
  return true;
 };
 const prune=async()=>{const now=sessionNow();for(const [id,s] of sessions)if(s.expires<=now||s.last+idleAge<=now)await endReviewSession(id);failures=failures.filter(at=>at+60000>Date.now());};
 const getSession=headers=>{const id=cookieId(headers);return id?sessions.get(id):undefined;};
 const close=async()=>{if(closed)return;closed=true;ready=false;sessions.clear();credentials.clear();if(server.listening){server.closeAllConnections();await new Promise(done=>server.close(done));}if(db)await db.close();};
 const server=createServer({...tls,minVersion:'TLSv1.2',requestTimeout:15000,headersTimeout:10000,maxHeaderSize:16384},async(req,res)=>{
  try{
   if(!ready||closed)return json(res,503,'NOT_READY');
   if(req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!==new URL(origin).host||!req.url?.startsWith('/')||req.url.startsWith('//')||req.url.includes('\\')||req.headers.forwarded||req.headers['x-forwarded-for']||req.headers['x-forwarded-host']||req.headers['x-forwarded-proto']||req.headers.authorization)return json(res,403,'FORBIDDEN');
   const url=new URL(origin+req.url),method=req.method,headers=new Headers(req.headers),from=headers.get('origin'),site=headers.get('sec-fetch-site');
   if(url.origin!==origin||from!==null&&from!==origin||site!==null&&!['same-origin','none'].includes(site)||method==='POST'&&from!==origin)return json(res,403,'FORBIDDEN');
   await prune();const session=getSession(headers);
   if(url.pathname==='/'&&method==='GET'&&!url.search)return redirect(res,session?'/portal':'/login');
   if(url.pathname==='/login'&&!url.search){
    if(method==='GET')return session?redirect(res,'/portal'):loginResponse(res,200);
    if(method!=='POST')return json(res,405,'METHOD_NOT_ALLOWED');
    if(failures.length>=5)return loginResponse(res,429,'Too many attempts. Try again in one minute.',{'retry-after':'60'});
    if(!/^application\/x-www-form-urlencoded(?:;|$)/i.test(headers.get('content-type')??''))return json(res,400,'VALIDATION');
   }
   const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>4096)return json(res,413,'TOO_LARGE');chunks.push(chunk);}
   const body=size?Buffer.concat(chunks):undefined;
   if(url.pathname==='/login'&&!url.search&&method==='POST'){
    const form=new URLSearchParams(body?.toString('utf8')??'');
    const name=form.get('username')??'',pass=form.get('password')??'',entry=credentials.get(name),wellFormed=[...form.keys()].length===2&&form.getAll('username').length===1&&form.getAll('password').length===1&&pass.length<=128;
    const digest=scryptSync(wellFormed?pass:'invalid',entry?.salt??dummySalt,32);
    const valid=timingSafeEqual(digest,entry?.digest??dummyDigest);
    if(!wellFormed||!entry||!valid){failures.push(Date.now());return loginResponse(res,401,'Review username or password is incorrect.');}
    const old=cookieId(headers);if(old)await endReviewSession(old);
    if(sessions.size>=12)return loginResponse(res,429,'Too many review sessions. Sign out of another session.');
    const id=randomBytes(32).toString('base64url'),now=sessionNow(),entrySession={role:name,last:now,expires:now+maxSessionAge};
    if(memberAccounts.has(name)){
     const memberId=memberIds.get(name);if(!memberId)return json(res,503,'UNAVAILABLE');
     const sid=randomUUID(),issued=Date.now(),memberHash=hashHostedSession({issuer:identityFixture.issuer,audience:'member',subject:name,sid});
     await db.query('INSERT INTO oa_private.checkin_sessions(organization_id,member_id,session_hash,issued_at,expires_at) VALUES($1,$2,$3,$4,$5)',[identityFixture.ids.org,memberId,memberHash,new Date(issued),new Date(issued+maxSessionAge)]);
     Object.assign(entrySession,{sid,memberHash});
    }
    sessions.set(id,entrySession);
    return redirect(res,'/portal',{'set-cookie':cookie(id,Math.floor(maxSessionAge/1000))});
   }
   if(!session)return url.pathname==='/portal'&&method==='GET'&&!url.search?redirect(res,'/login'):json(res,401,'UNAUTHENTICATED');
   // Never expose the fixture's optional anonymous routes, test hooks, or public intake.
   if(url.pathname.startsWith('/guest-retail')||url.pathname.startsWith('/api/guest-retail/')||url.pathname==='/api/appointment-request')return json(res,404,'NOT_FOUND');
   if(url.pathname==='/review-samples'&&method==='GET'&&!url.search){
    if(!['owner','manager'].includes(session.role))return json(res,403,'FORBIDDEN');
    return answer(res,200,'<!doctype html><html lang="en"><meta charset="utf-8"><title>Invented medication example</title><h1>Invented review sample</h1><p>Copy this synthetic vial identity into Medication inventory → Review medication code:</p><p><code>'+fixture.sampleCode+'</code></p><p>Not a real medication or clinical authorization.</p><p><a href="/portal">Return to portal</a></p></html>');
   }
   session.last=sessionNow();
   const result=await portal.handle(new Request(origin+req.url,{method,headers,...(body===undefined?{}:{body})}));
   const out=Object.fromEntries(result.headers);
   if(url.pathname==='/api/private/logout'&&result.ok)out['set-cookie']=cookie('',0);
   res.writeHead(result.status,out);res.end(Buffer.from(await result.arrayBuffer()));
  }catch{if(!res.headersSent)json(res,503,'UNAVAILABLE');else res.end();}
 });
 try{
  db=await startDisposablePostgres({env,schemaMode:'hosted-operational-candidate',registeredIv:true,workforceRoster:true,workforceCalendar:true,medicationCatalog:true});
  await new Promise((done,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',()=>{server.off('error',reject);done();});});
  origin='https://localhost:'+server.address().port;
  const at=Date.now(),f=await seedHostedOperationalFixture({db,allowedOrigin:origin,at,browserWindows:true,businessRecords:true,businessDrafts:true,invoiceReview:true,memberCart:true,guestRetail:true,membershipPeriods:true,memberOrders:true,registeredIv:true,workforceRoster:true,workforceCoverage:true}),org=f.ids.org;
  identityFixture=f;memberIds.set('member',f.memberId);
  if(credentials.has('member2')){
   const memberId=randomUUID(),contactId=randomUUID();
   await db.query("INSERT INTO public.oa_contacts(id,organization_id,display_name) VALUES($1,$2,'Second fictional review member')",[contactId,org]);
   await db.query("INSERT INTO orange_app.members(id,auth_subject,display_name,status) VALUES($1,'member2','Second fictional review member','active')",[memberId]);
   await db.query("INSERT INTO oa_private.member_business_links(organization_id,member_id,contact_id,issuer,active) VALUES($1,$2,$3,$4,true)",[org,memberId,contactId,f.issuer]);
   memberIds.set('member2',memberId);
  }
  if(credentials.has('receptionist')){
   const receptionistId=randomUUID();
   await db.query("INSERT INTO oa_private.workforce_identities(id,issuer,subject,active) VALUES($1,$2,'receptionist',true)",[receptionistId,f.issuer]);
   await db.query("INSERT INTO public.oa_team_members(organization_id,user_id,role) VALUES($1,$2,'receptionist')",[org,receptionistId]);
   await db.query("INSERT INTO oa_private.staff_time_profiles(organization_id,staff_id,workweek_policy) VALUES($1,$2,'standard_hourly_pacific_monday')",[org,receptionistId]);
  }
  await installMedication(db,org);
  const vendor=randomUUID(),item=randomUUID(),sku='FIXTURE-MED-OWNER-REVIEW';
  await db.query("INSERT INTO public.oa_vendors(id,organization_id,name) VALUES($1,$2,'Invented review supplier')",[vendor,org]);
  await db.query("INSERT INTO public.oa_inventory_items(id,organization_id,sku,description,reorder_threshold) VALUES($1,$2,$3,'Invented review medication (not a real drug)',2)",[item,org,sku]);
  await db.query("INSERT INTO public.oa_tasks(organization_id,title) VALUES($1,'Synthetic owner review task')",[org]);
  await db.query("INSERT INTO public.oa_service_prices(organization_id,code,description,unit_price_cents,active) VALUES($1,'demo-draft','Invented review service',5000,true)",[org]);
  const owner={organization_id:org,user_id:f.ids.owner,role:'owner',active:true,mfaVerified:true},manager={...owner,user_id:f.ids.ma,role:'manager'};
  const catalog=createHostedMedicationCatalog({db,organizationId:org,allowSyntheticMedicationCatalog:true,now:()=>at});
  await catalog.change(owner,{item_id:item,request_id:randomUUID(),expected_revision:0,action:'propose',evidence:{vendor_id:vendor,label_ref:'fixture-label-owner-review',supplier_code:sku,gtin:null,container_type:'mdv',unit:'microliter',quantity_units:10000},reviewed:true});
  await catalog.change(manager,{item_id:item,request_id:randomUUID(),expected_revision:1,action:'approve',evidence:{},reviewed:true});
  const receiving=createHostedMedicationReceiving({db,organizationId:org,allowSyntheticMedicationReceiving:true,now:()=>at});
  const receipt=await receiving.receive(owner,{item_id:item,request_id:randomUUID(),catalog_revision:2,receipt_ref:'fixture-receipt-owner-review',lot:'FIXTURE-LOT-REVIEW',expires_on:new Date(at+90*86400000).toISOString().slice(0,10),bud_at:new Date(at+5*86400000).toISOString(),storage_ref:'fixture-storage-owner-review',serials:[null,null],total_cost_cents:2000,expense_id:null,reviewed:true});
  fixture={sampleCode:receipt.containers[0].qr};
  const application=await createHostedOperationalApplication({...f.configuration,now:Date.now,allowSyntheticMedicationStartup:true,medicationFixture:db});
  portal=await createHostedPortalApplication({mode:'review_candidate',application,allowedOrigin:origin,resolveSession:async request=>{const s=getSession(request.headers);return s?(memberAccounts.has(s.role)?f.issue(s.role,'member',false,s.sid):f.issue(s.role)):null;},endSession:async request=>{const id=cookieId(request.headers);return id?endReviewSession(id):false;}});
  ready=true;
  return Object.freeze({origin,close});
 }catch(error){await close();throw error;}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const env=process.env;const passwords={};
  for(const role of roles){const key='OA_REVIEW_PASSWORD_'+role.toUpperCase();if(env[key])passwords[role]=env[key];delete env[key];}
  const pfxPath=env.OA_REVIEW_TLS_PFX,passphrase=env.OA_REVIEW_TLS_PASSPHRASE;delete env.OA_REVIEW_TLS_PASSPHRASE;
  if(!pfxPath||!passphrase)throw Error('Locally created TLS certificate required');
  const runtime=await startOwnerReview({env,tls:{pfx:await readFile(pfxPath),passphrase},passwords});for(const role of roles)delete passwords[role];
  console.log('Private synthetic review: '+runtime.origin+'/login');
  console.log('After signing in, invented vial sample: '+runtime.origin+'/review-samples');
  console.log('Press Ctrl+C to close and discard all review records.');
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>runtime.close().then(()=>process.exit(0),()=>process.exit(1)));
 }catch{console.error('Review startup refused or failed. Check dedicated local PostgreSQL, Node 22, temporary TLS and review mode. No provider credentials accepted.');process.exitCode=1;}
}
