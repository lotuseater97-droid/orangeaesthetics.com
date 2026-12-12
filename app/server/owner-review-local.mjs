// Local-only synthetic owner access to the existing verified protected application.
// This is not a production identity provider or remotely deployable hosting adapter.
import {createServer} from 'node:https';
import {randomBytes,randomUUID,scryptSync,timingSafeEqual,createHash} from 'node:crypto';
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
import {createPostgresTransactionRunner} from '../lib/postgres-transaction-runner.mjs';

const roles=['owner','manager','clinician','ma','receptionist','member','member2'];
const fictionalUsername=/^demo-[a-z0-9][a-z0-9-]{2,24}$/;
const staffUsername=/^staff-demo-[a-z0-9][a-z0-9-]{2,18}$/;
const inviteRoles=Object.freeze(['manager','clinician','ma','receptionist']);
const inviteAge=10*60*1000;
const inviteStatus=(record,now)=>record.status==='pending'&&record.expires<=now?'expired':record.status;
const recoveryPattern=/^[A-Za-z0-9_-]{43}$/;
const recoveryDigest=code=>createHash('sha256').update(code).digest();
const validNewPassword=p=>typeof p==='string'&&p.length>=16&&Buffer.byteLength(p,'utf8')<=128&&!!p.trim()&&!/[\u0000-\u001f\u007f]/.test(p);
const passwordEntry=p=>{const salt=randomBytes(32);return {salt,digest:scryptSync(p,salt,32)};};
const exactForm=(form,keys)=>[...form.keys()].length===keys.length&&keys.every(k=>form.getAll(k).length===1);
const cookieName='__Host-oa-review';
const maxSessionAge=8*60*60*1000,idleAge=30*60*1000;
const secureHeaders=Object.freeze({'cache-control':'no-store','x-content-type-options':'nosniff','x-frame-options':'DENY','referrer-policy':'no-referrer','x-robots-tag':'noindex, nofollow','cross-origin-resource-policy':'same-origin','permissions-policy':'camera=(), microphone=(), geolocation=()','content-security-policy':"default-src 'none'; form-action 'self'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'"});
const answer=(res,status,body='',extra={})=>{res.writeHead(status,{...secureHeaders,'content-type':'text/html; charset=utf-8',...extra});res.end(body);};
const json=(res,status,error)=>answer(res,status,JSON.stringify({error}),{'content-type':'application/json; charset=utf-8'});
const redirect=(res,path,extra={})=>answer(res,303,'',{location:path,...extra});
const cookie=(value,maxAge)=>cookieName+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+maxAge;
const cookieId=headers=>{const hits=(headers.get('cookie')??'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(cookieName+'='));const id=hits.length===1?hits[0].slice(cookieName.length+1):'';return /^[A-Za-z0-9_-]{43}$/.test(id)?id:null;};
function loginHtml(message='',view='login',code='',staffContent=''){
 const username='<label for="username">Fictional username</label><input id="username" name="username" maxlength="30" required autocomplete="username" placeholder="demo-example">';
 const password='<label for="password">New review password</label><input id="password" name="password" type="password" minlength="16" maxlength="128" required autocomplete="new-password">';
 const recovery='<label for="recovery">One-time recovery code</label><input id="recovery" name="recovery" type="password" maxlength="43" required autocomplete="off">';
 const accountForm=view==='staff-admin'?staffContent:view==='activate'?'<h1>Activate a staff invitation</h1><p>Enter your fictional staff username, the one-time invitation code provided by the owner, and a new temporary password. Your role is assigned by the owner.</p><form action="/activate-staff" method="post" autocomplete="off"><label for="username">Fictional staff username</label><input id="username" name="username" maxlength="30" required autocomplete="username" placeholder="staff-demo-example"><label for="invitation">One-time invitation code</label><input id="invitation" name="invitation" type="password" maxlength="43" required autocomplete="off">'+password+'<button type="submit">Activate staff account</button></form>':view==='activated'?'<h1>Staff account activated</h1><p>Sign in using the same portal entrance. This is a fictional local account, not real MFA or clinical authorization.</p>':view==='register'?'<h1>Create a patient account</h1><p>Choose a fictional demo-prefixed username and a unique temporary password of at least 16 characters. No real contact information or membership purchase is required.</p><form action="/register" method="post" autocomplete="off">'+username+password+'<button type="submit">Create patient account</button></form>':view==='recover'?'<h1>Recover a patient account</h1><p>Use the one-time code saved when you created or last recovered your fictional patient account. Staff and seeded accounts cannot use this form.</p><form action="/recover" method="post" autocomplete="off">'+username+recovery+password+'<button type="submit">Reset patient password</button></form>':view==='created'||view==='recovered'?'<h1>'+ (view==='created'?'Patient account created':'Patient password reset')+'</h1><p>Save this new one-time recovery code privately. It is displayed only now, is valid only for this temporary review, and is replaced after recovery.</p><p><code id="recovery-code" style="overflow-wrap:anywhere;user-select:all">'+code+'</code></p><p>Sign in with your fictional username and new password.</p>':null;
 return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Orange Aesthetics | Portal</title><style>*{box-sizing:border-box}body{background:#f5f4ef;color:#203c32;font:16px system-ui;margin:0;padding:clamp(16px,5vw,48px);min-height:100vh;display:grid;place-items:center}main{width:min(100%,460px);background:white;padding:clamp(20px,5vw,36px);border:1px solid #d8ded7;border-radius:16px;box-shadow:0 12px 40px #203c320d}.brand{color:#896539;letter-spacing:.13em;font-size:.92rem;font-weight:700;margin:0 0 6px;text-align:center}.subtitle{text-align:center;color:#52665c;margin:0 0 24px}h1{font:normal 2rem Georgia,serif;margin:0 0 8px}label,input,select,button{display:block;width:100%}label{margin-top:16px;font-weight:600}input,select{margin-top:6px;padding:12px;font:inherit;border:1px solid #8d9d94;border-radius:6px}button{margin-top:20px;padding:13px;background:#254b3b;color:white;border:0;border-radius:6px;font:inherit;font-weight:600}input:focus-visible,button:focus-visible{outline:3px solid #896539;outline-offset:3px}p{line-height:1.5}.notice{background:#fff3de;padding:12px;border-radius:8px;font-size:.88rem}.error{color:#8c2920}.small{color:#52665c;font-size:.88rem}hr{border:0;border-top:1px solid #d8ded7;margin:24px 0}</style></head><body><main><p class="brand">ORANGE AESTHETICS</p><p class="subtitle">Patient &amp; Staff Portal</p>'+(accountForm??'<h1>Welcome back</h1><p>Sign in to access your account.</p><form action="/login" method="post" autocomplete="off"><label for="username">Username</label><input id="username" name="username" maxlength="30" required autocomplete="username"><label for="password">Review password</label><input id="password" name="password" type="password" maxlength="128" required autocomplete="current-password"><button type="submit">Sign in</button></form><p><a href="/register">Create a fictional patient account</a></p><p><a href="/recover">Recover a patient account</a></p><p><a href="/activate-staff">Activate a staff invitation</a></p>')+(view==='login'?'':view==='staff-admin'?'<p><a href="/portal">Return to owner portal</a></p>':'<p><a href="/login">Return to sign in</a></p>')+(message?'<p class="error" role="alert">'+message+'</p>':'')+'<hr><p class="notice">Private local review — fictional records only. Do not enter real patient, employee, payment or supplier data.</p><p class="small">Use fictional credentials only. Patient registration and recovery are for this temporary local review; staff accounts are administrator-controlled. No email or SMS is sent.</p></main></body></html>';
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
 const sessions=new Map(),memberIds=new Map(),recoveryProofs=new Map(),invitations=new Map(),dummyRecovery=randomBytes(32);let failures=[],accountAttempts=[],authBusy=false,db,portal,fixture,origin,closed=false,ready=false,identityFixture;
 // These writes are confined to the explicitly disposable fixture; no production session adapter.
 const endReviewSession=async id=>{
  const s=sessions.get(id);if(!s)return false;
  sessions.delete(id);
  if(s.memberHash)await db.query('UPDATE oa_private.checkin_sessions SET revoked_at=GREATEST(issued_at,now()) WHERE organization_id=$1 AND member_id=$2 AND session_hash=$3 AND revoked_at IS NULL',[identityFixture.ids.org,memberIds.get(s.role),s.memberHash]);
  return true;
 };
 const prune=async()=>{const now=sessionNow();for(const [id,s] of sessions)if(s.expires<=now||s.last+idleAge<=now)await endReviewSession(id);failures=failures.filter(at=>at+60000>Date.now());accountAttempts=accountAttempts.filter(at=>at+60000>Date.now());};
 const getSession=headers=>{const id=cookieId(headers);return id?sessions.get(id):undefined;};
 // Use the same clinic-scoped active canonical directory as the hosted application.
 const authorizedOwner=async(headers,session)=>{
  if(!session||session.role!=='owner'||getSession(headers)!==session)return false;
  const f=identityFixture;
  const result=await db.runtimePool.query("SELECT user_id FROM oa_private.callback_staff_directory WHERE organization_id=$1 AND issuer=$2 AND subject='owner' AND role='owner' AND user_id=$3",[f.ids.org,f.issuer,f.ids.owner]);
  return result.rows.length===1&&getSession(headers)===session&&session.expires>sessionNow()&&session.last+idleAge>sessionNow();
 };
 const staffAdminHtml=(notice='',issuedCode='')=>{
  if(issuedCode)return '<h1>Staff invitation created</h1><p>Give this one-time code privately to the intended fictional employee. It expires in 10 minutes. It is not sent or saved in the browser.</p><p><code id="invitation-code" style="overflow-wrap:anywhere;user-select:all">'+issuedCode+'</code></p><p><a href="/review-staff">Return to staff invitations</a></p>';
  const list=[...invitations].map(([name,record])=>{const state=inviteStatus(record,sessionNow());return '<li><strong>'+name+'</strong> — '+record.role+' — <span data-invite-status="'+name+'">'+state+'</span>'+(state==='pending'?'<form method="post" action="/review-staff"><input type="hidden" name="action" value="revoke"><input type="hidden" name="username" value="'+name+'"><button type="submit">Revoke '+name+'</button></form>':'')+'</li>';}).join('');
  return '<h1>Staff invitations</h1><p>Owner-only local review. No real names, emails, notifications, or actual employee accounts.</p>'+(notice?'<p role="status">'+notice+'</p>':'')+'<form method="post" action="/review-staff" autocomplete="off"><input type="hidden" name="action" value="issue"><label for="staff-username">Fictional staff username</label><input id="staff-username" name="username" maxlength="30" placeholder="staff-demo-example" required><label for="staff-role">Assigned staff role</label><select id="staff-role" name="role">'+inviteRoles.map(r=>'<option value="'+r+'">'+r+'</option>').join('')+'</select><button type="submit">Create staff invitation</button></form><hr><h2>Invitation history</h2><ul style="padding-left:20px;overflow-wrap:anywhere">'+(list||'<li>No invitations yet.</li>')+'</ul>';
 };
 const close=async()=>{if(closed)return;closed=true;ready=false;sessions.clear();credentials.clear();recoveryProofs.clear();memberIds.clear();invitations.clear();if(server.listening){server.closeAllConnections();await new Promise(done=>server.close(done));}if(db)await db.close();};
 const server=createServer({...tls,minVersion:'TLSv1.2',requestTimeout:15000,headersTimeout:10000,maxHeaderSize:16384},async(req,res)=>{
  try{
   if(!ready||closed)return json(res,503,'NOT_READY');
   if(req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!==new URL(origin).host||!req.url?.startsWith('/')||req.url.startsWith('//')||req.url.includes('\\')||req.headers.forwarded||req.headers['x-forwarded-for']||req.headers['x-forwarded-host']||req.headers['x-forwarded-proto']||req.headers.authorization)return json(res,403,'FORBIDDEN');
   const url=new URL(origin+req.url),method=req.method,headers=new Headers(req.headers),from=headers.get('origin'),site=headers.get('sec-fetch-site');
   if(url.origin!==origin||from!==null&&from!==origin||site!==null&&!['same-origin','none'].includes(site)||method==='POST'&&from!==origin)return json(res,403,'FORBIDDEN');
   await prune();const session=getSession(headers);
   if(url.pathname==='/'&&method==='GET'&&!url.search)return redirect(res,session?'/portal':'/login');
   const accountView=url.pathname==='/register'?'register':url.pathname==='/recover'?'recover':url.pathname==='/activate-staff'?'activate':null;
   const staffAdmin=url.pathname==='/review-staff'&&!url.search;
   const adminPage=(status,notice='',code='')=>answer(res,status,loginHtml('','staff-admin','',staffAdminHtml(notice,code)),{'referrer-policy':code?'no-referrer':'same-origin'});
   if(staffAdmin){
    if(!session)return json(res,401,'UNAUTHENTICATED');
    if(!await authorizedOwner(headers,session))return json(res,403,'FORBIDDEN');
    if(method==='GET'){session.last=sessionNow();return adminPage(200);}
    if(method!=='POST')return json(res,405,'METHOD_NOT_ALLOWED');
    if(!/^application\\/x-www-form-urlencoded(?:;|$)/i.test(headers.get('content-type')??''))return json(res,400,'VALIDATION');
   }
   const accountPage=(status,message='',view=accountView,code='')=>answer(res,status,loginHtml(message,view,code),{'referrer-policy':['created','recovered','activated'].includes(view)?'no-referrer':'same-origin'});
   if(accountView&&!url.search){
    if(method==='GET')return session?redirect(res,'/portal'):accountPage(200);
    if(method!=='POST')return json(res,405,'METHOD_NOT_ALLOWED');
    if(session)return json(res,403,'FORBIDDEN');
    if(!/^application\/x-www-form-urlencoded(?:;|$)/i.test(headers.get('content-type')??''))return json(res,400,'VALIDATION');
   }
   if(url.pathname==='/login'&&!url.search){
    if(method==='GET')return session?redirect(res,'/portal'):loginResponse(res,200);
    if(method!=='POST')return json(res,405,'METHOD_NOT_ALLOWED');
    if(failures.length>=5)return loginResponse(res,429,'Too many attempts. Try again in one minute.',{'retry-after':'60'});
    if(!/^application\/x-www-form-urlencoded(?:;|$)/i.test(headers.get('content-type')??''))return json(res,400,'VALIDATION');
   }
   const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>4096)return json(res,413,'TOO_LARGE');chunks.push(chunk);}
   const body=size?Buffer.concat(chunks):undefined;
   if(method==='POST'&&!url.search&&(url.pathname==='/login'||accountView||staffAdmin)){
    // Serialize login, account creation and reset; never admit a login with a superseded password during recovery.
    if(authBusy)return json(res,429,'RATE_LIMIT');
    authBusy=true;
    try{
    if(accountView||staffAdmin){
     accountAttempts=accountAttempts.filter(at=>at+60000>Date.now());
     if(accountAttempts.length>=30)return staffAdmin?adminPage(429,'Too many account requests. Try again in one minute.'):accountPage(429,'Too many account requests. Try again in one minute.');
     accountAttempts.push(Date.now());
     const form=new URLSearchParams(body?.toString('utf8')??'');
     const name=form.get('username')??'',pass=form.get('password')??'';
     if(staffAdmin){
      if(!await authorizedOwner(headers,session))return json(res,403,'FORBIDDEN');
      session.last=sessionNow();
      const action=form.get('action'),role=form.get('role');
      if(!staffUsername.test(name))return adminPage(400,'Use a fictional staff username.');
      if(action==='issue'){
       if(!exactForm(form,['action','username','role'])||!inviteRoles.includes(role))return adminPage(400,'Choose a permitted staff role.');
       if(credentials.has(name)||memberIds.has(name)||invitations.has(name)||invitations.size>=20)return adminPage(409,'Unable to create the invitation.');
       const code=randomBytes(32).toString('base64url');
       invitations.set(name,{role,proof:recoveryDigest(code),status:'pending',expires:sessionNow()+inviteAge});
       return adminPage(201,'',code);
      }
      if(action==='revoke'&&exactForm(form,['action','username'])){
       const record=invitations.get(name);
       if(!record||inviteStatus(record,sessionNow())!=='pending')return adminPage(409,'Invitation is no longer pending.');
       record.status='revoked';record.proof=null;return adminPage(200,'Invitation revoked.');
      }
      return adminPage(400,'Invalid invitation request.');
     }
     if(accountView==='activate'){
      const code=form.get('invitation')??'',record=invitations.get(name);
      if(!exactForm(form,['username','password','invitation'])||!staffUsername.test(name)||!validNewPassword(pass))return accountPage(400,'Unable to activate the fictional staff account.');
      const matches=timingSafeEqual(recoveryDigest(code),record?.proof??dummyRecovery);
      if(!recoveryPattern.test(code)||!matches||!record||inviteStatus(record,sessionNow())!=='pending'||credentials.has(name)||memberIds.has(name)||!inviteRoles.includes(record.role))return accountPage(401,'Unable to activate the fictional staff account.');
      const entry=passwordEntry(pass),staffId=randomUUID(),f=identityFixture,transaction=createPostgresTransactionRunner({pool:db.pool});
      await transaction(async({query})=>{
       await query('INSERT INTO oa_private.workforce_identities(id,issuer,subject,active) VALUES($1,$2,$3,true)',[staffId,f.issuer,name]);
       await query('INSERT INTO public.oa_team_members(organization_id,user_id,role) VALUES($1,$2,$3)',[f.ids.org,staffId,record.role]);
       await query("INSERT INTO oa_private.staff_time_profiles(organization_id,staff_id,workweek_policy) VALUES($1,$2,'standard_hourly_pacific_monday')",[f.ids.org,staffId]);
      });
      credentials.set(name,entry);record.status='used';record.proof=null;
      return accountPage(201,'','activated');
     }
     const fields=accountView==='register'?['username','password']:['username','password','recovery'];
     if(!exactForm(form,fields)||!fictionalUsername.test(name)||!validNewPassword(pass))return accountPage(400,'Unable to complete the fictional patient account request.');
     const org=identityFixture.ids.org,issuer=identityFixture.issuer;
     const transaction=createPostgresTransactionRunner({pool:db.pool});
     if(accountView==='register'){
      if(credentials.has(name)||memberIds.has(name)||recoveryProofs.size>=20)return accountPage(409,'Unable to create the fictional patient account.');
      const entry=passwordEntry(pass),code=randomBytes(32).toString('base64url'),proof=recoveryDigest(code),memberId=randomUUID(),contactId=randomUUID(),display='Fictional patient '+name;
      await transaction(async({query})=>{
       await query('INSERT INTO public.oa_contacts(id,organization_id,display_name) VALUES($1,$2,$3)',[contactId,org,display]);
       await query("INSERT INTO orange_app.members(id,auth_subject,display_name,status) VALUES($1,$2,$3,'active')",[memberId,name,display]);
       await query('INSERT INTO oa_private.member_business_links(organization_id,member_id,contact_id,issuer,active) VALUES($1,$2,$3,$4,true)',[org,memberId,contactId,issuer]);
      });
      memberIds.set(name,memberId);credentials.set(name,entry);recoveryProofs.set(name,proof);
      return accountPage(201,'','created',code);
     }
     const code=form.get('recovery')??'',proof=recoveryProofs.get(name),entry=credentials.get(name),memberId=memberIds.get(name);
     const matches=timingSafeEqual(recoveryDigest(code),proof??dummyRecovery);
     if(!recoveryPattern.test(code)||!matches||!proof||!entry||!memberId)return accountPage(401,'Unable to recover the fictional patient account.');
     if(timingSafeEqual(scryptSync(pass,entry.salt,32),entry.digest))return accountPage(400,'Choose a different temporary password.');
     const nextEntry=passwordEntry(pass),nextCode=randomBytes(32).toString('base64url'),nextProof=recoveryDigest(nextCode);
     const revoked=await transaction(async({query})=>{
      await query('SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))',['oa-hosted-checkin:'+org+':'+memberId]);
      const active=await query("SELECT l.member_id FROM oa_private.member_business_links l JOIN orange_app.members m ON m.id=l.member_id WHERE l.organization_id=$1 AND l.member_id=$2 AND l.issuer=$3 AND l.active AND m.auth_subject=$4 AND m.status='active'",[org,memberId,issuer,name]);
      if(active.rows.length!==1)return false;
      await query('UPDATE oa_private.checkin_sessions SET revoked_at=GREATEST(issued_at,now()) WHERE organization_id=$1 AND member_id=$2 AND revoked_at IS NULL',[org,memberId]);
      return true;
     });
     if(!revoked)return accountPage(401,'Unable to recover the fictional patient account.');
     for(const [id,s] of sessions)if(s.role===name)sessions.delete(id);
     credentials.set(name,nextEntry);recoveryProofs.set(name,nextProof);
     return accountPage(200,'','recovered',nextCode);
    }
    if(failures.length>=5)return loginResponse(res,429,'Too many attempts. Try again in one minute.',{'retry-after':'60'});
    const form=new URLSearchParams(body?.toString('utf8')??'');
    const name=form.get('username')??'',pass=form.get('password')??'',entry=credentials.get(name),wellFormed=[...form.keys()].length===2&&form.getAll('username').length===1&&form.getAll('password').length===1&&pass.length<=128;
    const digest=scryptSync(wellFormed?pass:'invalid',entry?.salt??dummySalt,32);
    const valid=timingSafeEqual(digest,entry?.digest??dummyDigest);
    if(!wellFormed||!entry||!valid){failures.push(Date.now());return loginResponse(res,401,'Review username or password is incorrect.');}
    const old=cookieId(headers);if(old)await endReviewSession(old);
    if(sessions.size>=12)return loginResponse(res,429,'Too many review sessions. Sign out of another session.');
    const id=randomBytes(32).toString('base64url'),now=sessionNow(),entrySession={role:name,last:now,expires:now+maxSessionAge};
    if(memberIds.has(name)){
     const memberId=memberIds.get(name);if(!memberId)return json(res,503,'UNAVAILABLE');
     const sid=randomUUID(),issued=Date.now(),memberHash=hashHostedSession({issuer:identityFixture.issuer,audience:'member',subject:name,sid});
     await db.query('INSERT INTO oa_private.checkin_sessions(organization_id,member_id,session_hash,issued_at,expires_at) VALUES($1,$2,$3,$4,$5)',[identityFixture.ids.org,memberId,memberHash,new Date(issued),new Date(issued+maxSessionAge)]);
     Object.assign(entrySession,{sid,memberHash});
    }
    sessions.set(id,entrySession);
    return redirect(res,'/portal',{'set-cookie':cookie(id,Math.floor(maxSessionAge/1000))});
    }finally{authBusy=false;}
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
   if(result.ok&&url.pathname==='/portal'&&method==='GET'&&!url.search&&await authorizedOwner(headers,session)){
    const html=await result.text();
    const marker='<button id="sign-out"';
    if(!html.includes(marker))return json(res,503,'UNAVAILABLE');
    delete out['content-length'];res.writeHead(result.status,out);res.end(html.replace(marker,'<p><a href="/review-staff" id="staff-invitations-link">Staff invitations</a></p>'+marker));return;
   }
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
  portal=await createHostedPortalApplication({mode:'review_candidate',application,allowedOrigin:origin,resolveSession:async request=>{const s=getSession(request.headers);return s?(memberIds.has(s.role)?f.issue(s.role,'member',false,s.sid):f.issue(s.role)):null;},endSession:async request=>{const id=cookieId(request.headers);return id?endReviewSession(id):false;}});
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
