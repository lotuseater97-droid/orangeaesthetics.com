// Actual Chromium synthetic OIDC acceptance, CI only. No deployed listener,
// real IdP or credentials. Two exact fictional hosts share an ephemeral
// loopback HTTPS listener; both browser navigations are actual network requests.
// All other origins are blocked. TLS exception applies only to these test contexts.
import assert from 'node:assert/strict';
import {createServer} from 'node:https';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {chromium} from '../app/node_modules/playwright/index.mjs';
import {generateKeyPair,SignJWT} from '../app/node_modules/jose/dist/webapi/index.js';
import {startDisposablePostgres} from '../app/db/local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from '../app/lib/postgres-transaction-runner.mjs';
import {portalSessionGrantPlan} from '../app/db/hosted-review/portal-session-runtime-grants.mjs';
import {seedHostedOperationalFixture} from '../app/tests/fixtures/hosted-operational-fixture.mjs';
import {createHostedOperationalApplication} from '../app/server/hosted-operational-application.mjs';
import {createSyntheticOidcSessionAdapter} from '../app/server/hosted-oidc-session-adapter.mjs';
import {createHostedOidcPortal} from '../app/server/hosted-oidc-portal.mjs';

// Distinct registrable sites are required for actual SameSite cookie proof.
const host='preview.orange-review.invalid',identityHost='identity.example.invalid';
const hash=x=>createHash('sha256').update(x).digest();
const escaped=x=>x.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const loaded=p=>p.waitForFunction(()=>document.getElementById('status')?.textContent==='Hosted review records loaded.');
const responsive=async p=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'No horizontal page overflow');
const temp=await mkdtemp(join(tmpdir(),'oa-oidc-browser-'));
let browser;
async function scenario(tls,width,group){
 let db,server,portal,origin,issuer,plannedIdentity=null;
 const contexts=[],errors=[],external=[],tokens=new Set(),pending=new Map();
 const audit={starts:0,callbacks:0,exchanges:0,providerVisits:0,portalVisits:0};
 let callbackEvidence=null,portalEvidence=null;
 // Record only actual wire metadata, cookie shape and an in-memory digest.
 // Never log or return a cookie, authorization code or token.
 try{
  db=await startDisposablePostgres({schemaMode:'hosted-operational-candidate',portalAuth:true});
  // The bridge is test-only, exact loopback Host, bounded input, no trusted
  // forwarding headers, and does not replace browser Origin/cookie metadata.
  server=createServer({...tls,minVersion:'TLSv1.2',requestTimeout:15000,headersTimeout:10000,maxHeaderSize:16384},async(req,res)=>{
   try{
    if(!portal||req.socket.remoteAddress!=='127.0.0.1'||![new URL(origin).host,new URL(issuer).host].includes(req.headers.host)||!req.url?.startsWith('/')||req.url.startsWith('//')||req.url.includes('\\')||req.url.length>8192||Object.keys(req.headers).some(k=>k==='forwarded'||k.startsWith('x-forwarded-'))){res.writeHead(403);res.end();return;}
    const isProvider=req.headers.host===new URL(issuer).host;
    const targetOrigin=isProvider?issuer:origin,url=new URL(targetOrigin+req.url);
    if(url.origin!==targetOrigin){res.writeHead(403);res.end();return;}
    if(isProvider){
     // Real cross-site HTTPS navigation; no dependence on Playwright intercepting
     // a redirect. The synthetic identity is selected solely by this harness.
     if(url.pathname!=='/authorize'||req.method!=='GET'){res.writeHead(404);res.end();return;}
     const planned=plannedIdentity,params=url.searchParams;
     assert.ok(planned,'Unexpected fictional provider navigation');
     assert.ok(!req.headers.cookie,'Portal host-only cookies must not reach IdP');
     assert.equal(params.get('client_id'),config.clientId);
     assert.equal(params.get('audience'),planned.kind);
     assert.equal(params.get('redirect_uri'),origin+'/auth/callback');
     assert.equal(params.get('response_type'),'code');
     assert.equal(params.get('code_challenge_method'),'S256');
     for(const field of ['state','nonce','code_challenge'])assert.ok(params.getAll(field).length===1&&/^[A-Za-z0-9_-]{43}$/.test(params.get(field)),'Invalid fictional authorization '+field);
     const code=randomBytes(24).toString('base64url');
     pending.set(code,{...planned,challenge:params.get('code_challenge'),nonce:params.get('nonce')});
     plannedIdentity=null;audit.providerVisits++;
     const callback=origin+'/auth/callback?'+new URLSearchParams({code,state:params.get('state'),iss:issuer});
     res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer','content-security-policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'"});
     res.end('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Fictional identity provider</title></head><body><h1>Fictional identity provider</h1><p>Browser rehearsal only. No real MFA.</p><a href="'+escaped(callback)+'">Continue fictional sign in</a></body></html>');
     return;
    }
    let size=0;const parts=[];
    for await(const chunk of req){size+=chunk.length;if(size>4096){res.writeHead(413);res.end();return;}parts.push(chunk);}
    if(url.pathname==='/auth/start')audit.starts++;
    if(url.pathname==='/auth/callback'){
     audit.callbacks++;
     const cookie=req.headers.cookie??'';
     callbackEvidence={site:req.headers['sec-fetch-site'],binding:/^__Host-oa-staging-auth=[A-Za-z0-9_-]{43}$/.test(cookie),digest:hash(cookie)};
    }
    if(url.pathname==='/portal'){
     audit.portalVisits++;
     portalEvidence={site:req.headers['sec-fetch-site'],digest:hash(req.headers.cookie??'')};
    }
    const request=new Request(url,{method:req.method,headers:new Headers(req.headers),...(size?{body:Buffer.concat(parts)}:{})});
    const result=await portal.handle(request,{peerKey:req.socket.remoteAddress});
    const headers=Object.fromEntries(result.headers);delete headers['set-cookie'];delete headers['content-length'];
    const cookies=result.headers.getSetCookie();if(cookies.length)headers['set-cookie']=cookies;
    res.writeHead(result.status,headers);res.end(Buffer.from(await result.arrayBuffer()));
   }catch{errors.push('Synthetic HTTPS bridge failure');if(!res.headersSent)res.writeHead(500);res.end();}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',()=>{server.off('error',reject);resolve();});});
  origin='https://'+host+':'+server.address().port;
  issuer='https://'+identityHost+':'+server.address().port;
  const f=await seedHostedOperationalFixture({db,allowedOrigin:origin,browserIdentityOrigin:issuer});
  assert.equal(f.issuer,issuer);
  const q=db.query,tx=createPostgresTransactionRunner({pool:db.pool}),org=f.ids.org;
  const receptionist=randomUUID(),member2=randomUUID(),contact2=randomUUID();
  await q("INSERT INTO oa_private.workforce_identities(id,issuer,subject,active) VALUES($1,$2,'receptionist',true)",[receptionist,issuer]);
  await q("INSERT INTO public.oa_team_members(organization_id,user_id,role) VALUES($1,$2,'receptionist')",[org,receptionist]);
  await q("INSERT INTO oa_private.staff_time_profiles(organization_id,staff_id,workweek_policy) VALUES($1,$2,'standard_hourly_pacific_monday')",[org,receptionist]);
  await q("INSERT INTO public.oa_contacts(id,organization_id,display_name) VALUES($1,$2,'Second fictional member')",[contact2,org]);
  await q("INSERT INTO orange_app.members(id,auth_subject,display_name,status) VALUES($1,'member-other','Second fictional member','active')",[member2]);
  await q("INSERT INTO oa_private.member_business_links(organization_id,member_id,contact_id,issuer,active) VALUES($1,$2,$3,$4,true)",[org,member2,contact2,issuer]);
  for(const path of ['portal-authorization-attempts.sql','portal-sessions.sql']){
   const migration=await readFile(new URL('../app/db/hosted-review/'+path,import.meta.url),'utf8');
   await tx(async({query})=>query(migration));
  }
  await tx(async({query})=>{for(const sql of portalSessionGrantPlan({mode:'disposable_composition_rehearsal',database:db.database,roleName:db.portalAuthRole,organizationId:org}))await query(sql);});
  const keys=await generateKeyPair('ES256'),keySet=async()=>keys.publicKey;
  const application=await createHostedOperationalApplication({...f.configuration,now:Date.now,workforce:{...f.configuration.workforce,keySet},member:{...f.configuration.member,keySet}});
  const config={mode:'synthetic_protocol_rehearsal',pool:db.portalAuthPool,origin,issuer,jwksUrl:issuer+'/jwks',authorizationEndpoint:issuer+'/authorize',tokenEndpoint:issuer+'/token',clientId:'fictional-browser-client',clientSecret:randomBytes(32).toString('base64url'),workforceAudience:'workforce',memberAudience:'member',encryptionKey:randomBytes(32)};
  const sign=(claims,aud,sub)=>new SignJWT(claims).setProtectedHeader({alg:'ES256'}).setIssuer(issuer).setAudience(aud).setSubject(sub).setIssuedAt().setExpirationTime('5m').sign(keys.privateKey);
  const fetchToken=async(url,options)=>{
   audit.exchanges++;
   assert.equal(url,config.tokenEndpoint);assert.equal(options.redirect,'error');assert.equal(options.method,'POST');
   const body=options.body,code=body.get('code'),record=pending.get(code);pending.delete(code);
   assert.ok(record);assert.equal(body.get('grant_type'),'authorization_code');assert.equal(body.get('redirect_uri'),origin+'/auth/callback');
   assert.equal(hash(body.get('code_verifier')).toString('base64url'),record.challenge);
   const claims=record.kind==='workforce'?{amr:record.bad?['pwd']:['pwd','mfa']}:{sid:randomUUID()};
   const access=await sign({...claims,role:'owner',organization_id:f.ids.other},record.kind,record.subject);
   const id=await sign({nonce:record.nonce,auth_time:Math.floor(Date.now()/1000),at_hash:hash(access).subarray(0,16).toString('base64url')},config.clientId,record.subject);
   tokens.add(access);tokens.add(id);
   return Response.json({token_type:'Bearer',access_token:access,id_token:id});
  };
  const adapter=createSyntheticOidcSessionAdapter(config,{keySet,fetchToken});
  portal=await createHostedOidcPortal({mode:'review_candidate',adapter,application});
  // Playwright's APIRequestContext is a separate Node HTTP client and
  // does not use Chromium's host resolver. Probe via real Chromium tabs
  // instead, including while the login document has script-free CSP.
  // Verify the actual outgoing cookie so denial cannot be a false positive
  // caused by a missing Strict cookie or the absence of a replayed handle.
  const browserGet=async(p,path)=>{
   const c=p.context(),probe=await c.newPage();
   try{
    await probe.goto(origin+'/login',{waitUntil:'domcontentloaded'});
    const expected=(await c.cookies(origin)).map(x=>x.name+'='+x.value).sort();
    const response=await probe.goto(origin+path,{waitUntil:'domcontentloaded'});
    assert.ok(response);assert.equal(response.url(),origin+path);
    const sent=(await response.request().allHeaders()).cookie??'';
    assert.deepEqual(sent.split(';').map(x=>x.trim()).filter(Boolean).sort(),expected,'Browser GET must transmit exactly the current portal cookies');
    const status=response.status(),body=await response.text();
    return {status:()=>status,json:async()=>JSON.parse(body)};
   }finally{await probe.close();}
  };
  const open=async(subject,{bad=false}={})=>{
   const kind=subject.startsWith('member')?'member':'workforce';
   const c=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width,height:900},serviceWorkers:'block'});
   contexts.push(c);
   const visitsBefore=audit.providerVisits,callbacksBefore=audit.callbacks;
   // The resolver denies all other hostnames, including redirect targets.
   // Observe actual browser requests as well as direct Playwright routing.
   c.on('request',request=>{const u=new URL(request.url());if(![origin,issuer].includes(u.origin))external.push(request.resourceType());});
   await c.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if([origin,issuer].includes(url.origin))return route.continue();
    external.push(request.resourceType());return route.abort();
   });
   const p=await c.newPage();p.on('pageerror',()=>errors.push('Browser script error'));
   await p.goto(origin+'/');await p.getByRole('heading',{name:'Welcome back',exact:true}).waitFor();
   assert.equal(p.url(),origin+'/login');await responsive(p);
   assert.equal((await browserGet(p,'/api/private/session')).status(),401);
   assert.equal((await browserGet(p,'/portal.mjs')).status(),401);
   assert.equal(plannedIdentity,null);plannedIdentity={subject,kind,bad};
   const [start]=await Promise.all([p.waitForResponse(r=>r.url()===origin+'/auth/start'&&r.request().method()==='POST'),p.getByRole('button',{name:kind==='member'?'Patient sign in':'Staff sign in',exact:true}).click()]);
   assert.equal(start.status(),303,'Actual browser form must start authorization');
   assert.equal((await start.request().allHeaders()).origin,origin,'Strict same-origin POST proof');
   try{await p.getByRole('heading',{name:'Fictional identity provider',exact:true}).waitFor();}catch(e){
    // Redacted diagnostic: no query, state, code, cookie or token values.
    let stage='other';try{const u=new URL(p.url());stage=u.origin===issuer?'provider':u.origin===origin?'portal':'other';}catch{}
    console.error('Fictional provider navigation failed: '+stage+'; provider visits='+audit.providerVisits+'; bridge errors='+errors.length);throw e;
   }
   assert.equal(new URL(p.url()).origin,issuer);assert.equal(audit.providerVisits,visitsBefore+1);
   const transient=await c.cookies(origin);
   assert.equal(transient.length,1);assert.equal(transient[0].name,'__Host-oa-staging-auth');assert.equal(transient[0].httpOnly,true);assert.equal(transient[0].secure,true);assert.equal(transient[0].sameSite,'Lax');assert.equal(transient[0].domain,host);assert.equal(transient[0].path,'/');
   const [callback]=await Promise.all([p.waitForResponse(r=>new URL(r.url()).origin===origin&&new URL(r.url()).pathname==='/auth/callback'),p.getByRole('link',{name:'Continue fictional sign in',exact:true}).click()]);
   assert.equal(callback.status(),303);
   // Playwright's navigation header snapshot may omit Fetch Metadata on
   // redirected requests. Assert the actual incoming HTTPS headers instead.
   assert.equal(audit.callbacks,callbacksBefore+1);
   assert.ok(callbackEvidence,'Actual HTTPS callback must reach the test server');
   assert.equal(callbackEvidence.site,'cross-site','Actual callback Fetch Metadata must be cross-site');
   assert.equal(callbackEvidence.binding,true,'Actual callback must carry only the Lax authorization cookie');
   assert.ok(callbackEvidence.digest.equals(hash(transient[0].name+'='+transient[0].value)),'Actual callback must carry the original authorization cookie');
   assert.equal(callback.headers().location,origin+(bad?'/login?status=retry':'/auth/complete'));
   if(bad){
    await p.waitForURL(origin+'/login?status=retry');await p.getByRole('alert').waitFor();
    assert.deepEqual(await c.cookies(origin),[]);assert.equal((await browserGet(p,'/api/private/session')).status(),401);
    await c.close();return null;
   }
   await p.waitForURL(origin+'/auth/complete');await p.getByRole('heading',{name:'Continue to your portal',exact:true}).waitFor();await responsive(p);
   const cookies=await c.cookies(origin);assert.equal(cookies.length,1);
   const cookie=cookies[0];assert.equal(cookie.name,'__Host-oa-staging');assert.equal(cookie.httpOnly,true);assert.equal(cookie.secure,true);assert.equal(cookie.sameSite,'Strict');assert.equal(cookie.domain,host);assert.equal(cookie.path,'/');assert.match(cookie.value,/^[A-Za-z0-9_-]{43}$/);
   const portalsBefore=audit.portalVisits;
   const [continued]=await Promise.all([p.waitForResponse(r=>r.url()===origin+'/portal'),p.getByRole('link',{name:'Continue to portal',exact:true}).click()]);
   assert.equal(continued.status(),200);
   assert.equal(audit.portalVisits,portalsBefore+1);
   assert.ok(portalEvidence,'Actual HTTPS continue navigation must reach the test server');
   assert.equal(portalEvidence.site,'same-origin','Actual continue Fetch Metadata must be same-origin');
   assert.ok(portalEvidence.digest.equals(hash(cookie.name+'='+cookie.value)),'Actual continue must carry the original Strict session cookie');
   await p.waitForURL(origin+'/portal');await loaded(p);await responsive(p);
   assert.deepEqual(await p.evaluate(()=>[localStorage.length,sessionStorage.length,document.cookie]),[0,0,'']);
   const response=await browserGet(p,'/api/private/session');assert.equal(response.status(),200);
   const session=await response.json(),role=kind==='member'?'member':subject;
   assert.equal(session.role,role);assert.equal(session.registeredMember,kind==='member');
   assert.deepEqual(await p.locator('#workspace-nav button').evaluateAll(nodes=>nodes.map(n=>n.dataset.view)),session.workspaces);
   const html=await p.content();
   for(const token of tokens){assert.ok(!html.includes(token));assert.ok(!JSON.stringify(session).includes(token));}
   if(role!=='owner')assert.ok([401,403].includes((await browserGet(p,'/api/owner/membership-review')).status()));
   if(kind==='member'){
    assert.equal(await p.locator('[data-view="staffCheckin"]').count(),0);
    const dashboard=await browserGet(p,'/api/member/dashboard');assert.equal(dashboard.status(),200);
    assert.equal((await dashboard.json()).dashboard.appointments.length,subject==='member'?1:0);
   }else{
    assert.equal((await browserGet(p,'/api/member/dashboard')).status(),401);
   }
   return {c,p,session,cookie};
  };
  const logout=async account=>{
   const {c,p,cookie}=account;
   const [response]=await Promise.all([p.waitForResponse(r=>r.url()===origin+'/api/private/logout'&&r.request().method()==='POST'),p.locator('#sign-out').click()]);
   assert.equal(response.status(),200);
   assert.deepEqual(await response.json(),{signed_out:true});
   await p.waitForURL(origin+'/login');await p.getByRole('heading',{name:'Welcome back',exact:true}).waitFor();
   assert.deepEqual(await c.cookies(origin),[]);assert.equal((await browserGet(p,'/api/private/session')).status(),401);
   await c.addCookies([cookie]);assert.equal((await browserGet(p,'/api/private/session')).status(),401);
   await c.close();
  };
  if(group==='qr'){
   const owner=await open('owner'),member=await open('member'),reception=await open('receptionist');
   assert.ok(owner.session.workspaces.includes('membershipReview'));assert.ok(!reception.session.workspaces.includes('membershipReview'));
   await member.p.locator('[data-view="memberCheckin"]').click();await loaded(member.p);
   await reception.p.locator('[data-view="staffCheckin"]').click();await loaded(reception.p);
   const generate=async()=>{
    const [r]=await Promise.all([member.p.waitForResponse(r=>r.url()===origin+'/api/member/check-in/issue'&&r.request().method()==='POST'),member.p.getByRole('button',{name:'Generate check-in code',exact:true}).click()]);
    assert.equal(r.status(),200);const token=(await r.json()).credential.token;
    await member.p.locator('#member-checkin-code').waitFor();assert.equal(await member.p.locator('#member-checkin-code').innerText(),token);
    assert.ok(await member.p.locator('#member-checkin-qr').evaluate(canvas=>canvas.width>0&&canvas.height>0&&new Set(canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data).size>1));
    await responsive(member.p);return token;
   };
   const scan=async(token,status)=>{
    await reception.p.getByLabel('One-time check-in code',{exact:true}).fill(token);
    const [r]=await Promise.all([reception.p.waitForResponse(r=>r.url()===origin+'/api/staff/check-in/scan'&&r.request().method()==='POST'),reception.p.getByRole('button',{name:'Check in demo member',exact:true}).click()]);
    assert.equal(r.status(),status);
    if(status===200){const data=(await r.json()).checkin;assert.equal(data.identity_verified,false);assert.equal(data.eligibility_verified,false);assert.equal(data.clinical_clearance,'not_granted');assert.equal(data.redemption,'disabled');}
    await reception.p.waitForFunction(expected=>document.getElementById('status')?.textContent.includes(expected),status===200?'Demo arrival recorded':'Code unavailable');
    await reception.p.getByLabel('One-time check-in code',{exact:true}).waitFor();await responsive(reception.p);
   };
   const first=await generate();await scan(first,200);await scan(first,404);
   const stale=await generate();await logout(member);await scan(stale,404);
   const retired=(await q("SELECT revocation_reason,token_ciphertext FROM oa_portal_auth.portal_sessions WHERE organization_id=$1 AND session_hash=$2",[org,hash(member.cookie.value)])).rows[0];
   assert.equal(retired.revocation_reason,'logout');assert.equal(retired.token_ciphertext,null);
   await logout(reception);await logout(owner);
   await open('owner',{bad:true});
   assert.equal(audit.starts,4);assert.equal(audit.callbacks,4);assert.equal(audit.exchanges,4);assert.equal(audit.providerVisits,4);
  }else{
   for(const subject of ['manager','clinician','ma','member-other']){const account=await open(subject);await logout(account);}
   assert.equal(audit.starts,4);assert.equal(audit.callbacks,4);assert.equal(audit.exchanges,4);assert.equal(audit.providerVisits,4);
  }
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);assert.equal(pending.size,0);assert.equal(plannedIdentity,null);
  console.log('Synthetic OIDC Chromium '+width+'px '+group+': passed');
 }finally{
  for(const c of contexts)await c.close();
  if(server?.listening){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
  if(db)await db.close();
 }
}
try{
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',join(temp,'key.pem'),'-out',join(temp,'cert.pem'),'-days','1','-subj','/CN='+host,'-addext','subjectAltName=DNS:'+host+',DNS:'+identityHost],{stdio:'ignore'});
 const tls={key:await readFile(join(temp,'key.pem')),cert:await readFile(join(temp,'cert.pem'))};
 browser=await chromium.launch({args:['--host-resolver-rules=MAP '+host+' 127.0.0.1, MAP '+identityHost+' 127.0.0.1, MAP * ~NOTFOUND','--no-proxy-server','--disable-background-networking']});
 for(const width of [1280,375])for(const group of ['qr','other-roles'])await scenario(tls,width,group);
 console.log('Hosted OIDC Chromium acceptance passed: all six canonical roles, two fictional members, desktop/mobile, cross-site binding, Strict cookie, confirmed logout, stale handle and QR replay denial, missing MFA claim rejection. No real provider or physical camera proof.');
}finally{if(browser)await browser.close();await rm(temp,{recursive:true,force:true});}
