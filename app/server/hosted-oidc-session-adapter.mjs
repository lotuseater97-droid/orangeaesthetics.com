// Isolated review candidate. No listener, account provisioning, provider
// selection, credentials, or deployment. The protected portal must compose
// these server-only hooks in a separately approved entrypoint.
import {createHash,randomBytes,createCipheriv,createDecipheriv,timingSafeEqual} from 'node:crypto';
import {createRemoteJWKSet,jwtVerify} from 'jose';
import {createHostedSubjectVerifier} from '../lib/hosted-subject-verifier.mjs';

const attemptCookie='__Host-oa-staging-auth',sessionCookie='__Host-oa-staging';
const tokenPattern=/^[A-Za-z0-9_-]{43}$/;
const jwtPattern=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const kinds=['workforce','member'],staffRoles=['owner','manager','clinician','ma','receptionist'];
const digest=value=>createHash('sha256').update(value).digest();
const random=()=>randomBytes(32).toString('base64url');
const same=(a,b)=>Buffer.isBuffer(a)&&Buffer.isBuffer(b)&&a.length===b.length&&timingSafeEqual(a,b);
const textField=(x,max)=>typeof x==='string'&&x.length>0&&x.length<=max&&!/[\x00-\x1f\x7f]/.test(x);
const oneAudience=(aud,expected)=>aud===expected||(Array.isArray(aud)&&aud.length===1&&aud[0]===expected);
const validJwt=x=>typeof x==='string'&&x.length<=8192&&jwtPattern.test(x);
const privateHeaders=Object.freeze({'cache-control':'no-store','pragma':'no-cache','referrer-policy':'no-referrer','x-content-type-options':'nosniff','x-frame-options':'DENY','x-robots-tag':'noindex, nofollow','content-security-policy':"default-src 'none'; base-uri 'none'; frame-ancestors 'none'"});
const clear=name=>name+'=; Path=/; Secure; HttpOnly; SameSite='+(name===attemptCookie?'Lax':'Strict')+'; Max-Age=0';
const cookie=(name,value,age)=>name+'='+value+'; Path=/; Secure; HttpOnly; SameSite='+(name===attemptCookie?'Lax':'Strict')+(age===undefined?'':'; Max-Age='+age);
const readCookie=(request,name)=>{
 const matches=(request.headers.get('cookie')??'').split(';').map(x=>x.trim()).filter(x=>x.split('=')[0]===name);
 if(matches.length>1)throw Error('Ambiguous session cookie');
 if(matches.length===0)return null;
 const value=matches[0].slice(name.length+1);
 if(!tokenPattern.test(value))throw Error('Invalid session cookie');
 return value;
};
const fail=(status=401,clearAttempt=false)=>new Response('Sign-in unavailable. Return to the portal and try again.',{status,headers:{...privateHeaders,'content-type':'text/plain; charset=utf-8',...(clearAttempt?{'set-cookie':clear(attemptCookie)}:{})}});
const redirect=(location,cookies)=>{
 const headers=new Headers({...privateHeaders,location});
 for(const c of cookies)headers.append('set-cookie',c);
 return new Response(null,{status:303,headers});
};
const safeUrl=value=>{
 if(!textField(value,512))throw TypeError('Explicit HTTPS configuration required');
 const u=new URL(value);
 if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||!u.hostname.includes('.')||u.hostname.endsWith('.localhost')||u.hostname.endsWith('.local')||/^\d+\.\d+\.\d+\.\d+$/.test(u.hostname))throw TypeError('Explicit HTTPS configuration required');
 return u;
};
const exactOrigin=value=>{const u=safeUrl(value);if(u.origin!==value)throw TypeError('Exact origin required');return u;};
const seal=(key,purpose,context,handle,plaintext)=>{
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
 cipher.setAAD(Buffer.concat([digest('oa-portal-v1:'+purpose),context,handle]));
 const encrypted=Buffer.concat([cipher.update(plaintext,'utf8'),cipher.final()]);
 return Buffer.concat([Buffer.from([1]),iv,cipher.getAuthTag(),encrypted]);
};
const open=(key,purpose,context,handle,envelope,max)=>{
 if(!Buffer.isBuffer(envelope)||envelope.length<30||envelope.length>max||envelope[0]!==1)throw Error('Invalid encrypted session');
 const decipher=createDecipheriv('aes-256-gcm',key,envelope.subarray(1,13));
 decipher.setAAD(Buffer.concat([digest('oa-portal-v1:'+purpose),context,handle]));
 decipher.setAuthTag(envelope.subarray(13,29));
 return Buffer.concat([decipher.update(envelope.subarray(29)),decipher.final()]).toString('utf8');
};
async function boundedJson(response){
 if(!(response instanceof Response)||!response.ok||response.redirected||!/^application\/json(?:;|$)/i.test(response.headers.get('content-type')??'')||!response.body)throw Error('Token exchange unavailable');
 const reader=response.body.getReader();let size=0;const chunks=[];
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>65536)throw Error('Token response too large');chunks.push(Buffer.from(value));}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
 }finally{try{await reader.cancel();}catch{}reader.releaseLock();}
}
const formEncode=x=>new URLSearchParams({x}).toString().slice(2);
const sql=Object.freeze({
 issue:'SELECT oa_portal_auth.issue_authorization_attempt($1::bytea,$2::bytea,$3::bytea,$4::bytea,$5::bytea,$6::integer) AS issued',
 consume:'SELECT * FROM oa_portal_auth.consume_authorization_attempt($1::bytea,$2::bytea,$3::bytea)',
 create:'SELECT oa_portal_auth.create_portal_session($1::bytea,$2::bytea,$3::text,$4::text,$5::text,$6::timestamptz,$7::bytea,$8::bytea,$9::integer) AS created',
 resolve:'SELECT * FROM oa_portal_auth.resolve_portal_session($1::bytea,$2::bytea)',
 end:'SELECT oa_portal_auth.end_portal_session($1::bytea,$2::bytea) AS ended'
});
function build(options,synthetic,dependencies={}){
 const {mode,pool,origin,issuer,jwksUrl,authorizationEndpoint,tokenEndpoint,clientId,clientSecret,workforceAudience,memberAudience,encryptionKey,idleSeconds=1800}=options??{};
 if(mode!==(synthetic?'synthetic_protocol_rehearsal':'review_candidate')||typeof pool?.query!=='function'||!Buffer.isBuffer(encryptionKey)||encryptionKey.length!==32||!textField(clientId,255)||!textField(clientSecret,512)||!textField(workforceAudience,255)||!textField(memberAudience,255)||new Set([clientId,workforceAudience,memberAudience]).size!==3||!Number.isInteger(idleSeconds)||idleSeconds<1||idleSeconds>1800)throw TypeError('Explicit reviewed server session configuration required');
 const portal=exactOrigin(origin),identity=safeUrl(issuer),endpoints=[jwksUrl,authorizationEndpoint,tokenEndpoint].map(safeUrl);
 if(['orangeaesthetics.com','www.orangeaesthetics.com','portal.orangeaesthetics.com'].includes(portal.hostname)||endpoints.some(u=>u.origin!==identity.origin)||new Set(endpoints.map(u=>u.href)).size!==3||portal.origin===identity.origin)throw TypeError('Separate pinned identity and preview endpoints required');
 if(synthetic&&(![portal,identity,...endpoints].every(u=>u.hostname.endsWith('.invalid'))||typeof dependencies.keySet!=='function'||typeof dependencies.fetchToken!=='function'))throw TypeError('Synthetic rehearsal must use isolated fictional endpoints');
 if(!synthetic&&[portal,identity,...endpoints].some(u=>u.hostname.endsWith('.invalid')))throw TypeError('Reviewed endpoints required');
 const key=Buffer.from(encryptionKey),callbackUrl=origin+'/auth/callback';
 const context=digest(JSON.stringify(['oa-portal-context-v1',origin,issuer,jwksUrl,authorizationEndpoint,tokenEndpoint,clientId,workforceAudience,memberAudience,idleSeconds]));
 const keySet=synthetic?dependencies.keySet:createRemoteJWKSet(endpoints[0],{timeoutDuration:5000,cooldownDuration:30000});
 const fetchToken=synthetic?dependencies.fetchToken:globalThis.fetch;
 const audiences={workforce:workforceAudience,member:memberAudience};
 const verifiers=Object.fromEntries(kinds.map(kind=>[kind,createHostedSubjectVerifier({issuer,jwksUrl,audience:audiences[kind],keySet,requireMfa:kind==='workforce',requireSession:kind==='member'})]));
 const query=async(statement,args)=>(await pool.query(statement,args)).rows;
 const bit=async(statement,args,field)=>{const rows=await query(statement,args);return rows.length===1&&rows[0][field]===true;};
 const endHandle=handle=>bit(sql.end,[handle,context],'ended');
 const sameOriginRequest=request=>request instanceof Request&&!request.signal.aborted&&new URL(request.url).origin===origin&&!request.headers.has('authorization');
 const verifyAccess=async(token,kind)=>{
  if(!validJwt(token)||!kinds.includes(kind))return null;
  const verified=await verifiers[kind](token);if(!verified)return null;
  const {payload}=await jwtVerify(token,keySet,{issuer,audience:audiences[kind],algorithms:['RS256','ES256'],requiredClaims:['sub','iat','exp'],clockTolerance:5,maxTokenAge:'1h'});
  if(!oneAudience(payload.aud,audiences[kind])||payload.sub!==verified.subject||!Number.isSafeInteger(payload.exp)||payload.exp*1000<=Date.now()||!Number.isSafeInteger(payload.iat)||payload.iat*1000>Date.now()+5000)return null;
  return {subject:verified.subject,expiresAt:payload.exp*1000,sessionHash:kind==='member'?verified.sessionHash:null};
 };
 const verifyId=async(idToken,accessToken,nonceHash,subject)=>{
  if(!validJwt(idToken))return false;
  const {payload}=await jwtVerify(idToken,keySet,{issuer,audience:clientId,algorithms:['RS256','ES256'],requiredClaims:['sub','iat','exp','nonce','auth_time'],clockTolerance:5,maxTokenAge:'10m'});
  const now=Date.now();
  return oneAudience(payload.aud,clientId)&&(payload.azp===undefined||payload.azp===clientId)&&payload.sub===subject&&
   Number.isSafeInteger(payload.exp)&&payload.exp*1000>now&&Number.isSafeInteger(payload.iat)&&payload.iat*1000<=now+5000&&
   Number.isSafeInteger(payload.auth_time)&&payload.auth_time*1000<=now+5000&&payload.auth_time*1000>=now-600000&&payload.auth_time<=payload.iat+5&&
   tokenPattern.test(payload.nonce??'')&&same(digest(payload.nonce),nonceHash)&&
   (payload.at_hash===undefined||payload.at_hash===digest(accessToken).subarray(0,16).toString('base64url'));
 };
 return Object.freeze({
  origin,authorizationOrigin:identity.origin,
  // The requested kind only chooses an IdP audience. No account role can
  // be assigned here. The canonical database still decides all authority.
  async begin(request,kind){
   try{
    if(!sameOriginRequest(request)||!kinds.includes(kind)||request.method!=='POST'||new URL(request.url).pathname!=='/auth/start'||new URL(request.url).search||request.headers.get('origin')!==origin||request.headers.get('sec-fetch-site')!==null&&!['same-origin','none'].includes(request.headers.get('sec-fetch-site')))return fail(403);
    const existing=readCookie(request,sessionCookie);if(existing)await endHandle(digest(existing));
    const state=random(),binding=random(),nonce=random(),verifier=random(),stateHash=digest(state);
    const envelope=seal(key,'attempt',context,stateHash,JSON.stringify({kind,verifier}));
    if(!await bit(sql.issue,[stateHash,digest(binding),digest(nonce),context,envelope,600],'issued'))return fail(503);
    const url=new URL(authorizationEndpoint);
    for(const [k,v] of Object.entries({response_type:'code',client_id:clientId,redirect_uri:callbackUrl,scope:'openid',audience:audiences[kind],state,nonce,code_challenge:digest(verifier).toString('base64url'),code_challenge_method:'S256',prompt:'login',max_age:'0',response_mode:'query'}))url.searchParams.set(k,v);
    return redirect(url.href,[cookie(attemptCookie,binding,600),clear(sessionCookie)]);
   }catch{return fail(503);}
  },
  async callback(request){
   try{
    if(!sameOriginRequest(request)||request.method!=='GET'||new URL(request.url).pathname!=='/auth/callback'||request.headers.get('origin')!==null&&request.headers.get('origin')!==origin)return fail(403,true);
    const params=new URL(request.url).searchParams;
    if([...params.keys()].some(k=>!['state','code','iss'].includes(k))||params.getAll('state').length!==1||params.getAll('code').length!==1||params.getAll('iss').length>1||params.has('iss')&&params.get('iss')!==issuer)return fail(400,true);
    const state=params.get('state'),code=params.get('code'),binding=readCookie(request,attemptCookie);
    if(!tokenPattern.test(state??'')||!binding||typeof code!=='string'||code.length>2048||! /^[\x21-\x7e]+$/.test(code))return fail(400,true);
    const stateHash=digest(state),rows=await query(sql.consume,[stateHash,digest(binding),context]);
    if(rows.length!==1)return fail(401,true);
    const attempt=rows[0],{kind,verifier}=JSON.parse(open(key,'attempt',context,stateHash,attempt.pkce_ciphertext,4096));
    if(!kinds.includes(kind)||!tokenPattern.test(verifier??'')||!Buffer.isBuffer(attempt.nonce_hash)||attempt.nonce_hash.length!==32||!(new Date(attempt.expires_at).getTime()>Date.now()))return fail(401,true);
    const body=new URLSearchParams({grant_type:'authorization_code',code,redirect_uri:callbackUrl,code_verifier:verifier});
    const response=await fetchToken(tokenEndpoint,{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000),headers:{'content-type':'application/x-www-form-urlencoded','accept':'application/json','authorization':'Basic '+Buffer.from(formEncode(clientId)+':'+formEncode(clientSecret)).toString('base64')},body});
    const result=await boundedJson(response);
    if(typeof result?.token_type!=='string'||result.token_type.toLowerCase()!=='bearer'||!validJwt(result.access_token))return fail(401,true);
    const access=await verifyAccess(result.access_token,kind);
    if(!access||!await verifyId(result.id_token,result.access_token,attempt.nonce_hash,access.subject)||!(new Date(attempt.expires_at).getTime()>Date.now()))return fail(401,true);
    const handle=random(),handleHash=digest(handle),envelope=seal(key,'session',context,handleHash,result.access_token);
    const created=await bit(sql.create,[handleHash,context,kind,issuer,access.subject,new Date(access.expiresAt),access.sessionHash,envelope,idleSeconds],'created');
    if(!created)return fail(401,true);
    return redirect(origin+'/portal',[clear(attemptCookie),cookie(sessionCookie,handle)]);
   }catch{return fail(401,true);}
  },
  async resolveSession(request){
   let handle;
   try{
    if(!sameOriginRequest(request))return null;
    const value=readCookie(request,sessionCookie);if(!value)return null;handle=digest(value);
    const rows=await query(sql.resolve,[handle,context]);if(rows.length!==1)return null;
    const row=rows[0],kind=row.identity_kind;
    if(!kinds.includes(kind)||row.identity_issuer!==issuer||!(new Date(row.expires_at).getTime()>Date.now())||!(kind==='member'?row.mapped_role==='member':staffRoles.includes(row.mapped_role)))throw Error('Invalid canonical session');
    const credential=open(key,'session',context,handle,row.token_ciphertext,16384),identity=await verifyAccess(credential,kind);
    if(!identity||identity.subject!==row.identity_subject||new Date(row.expires_at).getTime()>identity.expiresAt||!(kind==='member'?same(identity.sessionHash,row.member_session_hash):row.member_session_hash===null))throw Error('Invalid retained credential');
    return credential;
   }catch{if(handle)try{await endHandle(handle);}catch{}return null;}
  },
  async endSession(request){
   try{
    if(!sameOriginRequest(request)||request.method!=='POST'||new URL(request.url).pathname!=='/api/private/logout'||new URL(request.url).search||request.body!==null||request.headers.get('origin')!==origin||request.headers.get('sec-fetch-site')!==null&&!['same-origin','none'].includes(request.headers.get('sec-fetch-site')))return false;
    const value=readCookie(request,sessionCookie);return value?await endHandle(digest(value)):false;
   }catch{return false;}
  },
  clearAuthorizationCookie:()=>clear(attemptCookie),
  clearSessionCookie:()=>clear(sessionCookie)
 });
}
// Real provider configuration is still gated. This factory only constructs
// server hooks; it makes no provider call until explicitly invoked.
export function createHostedOidcSessionAdapter(options){return build(options,false);}
// Explicit offline rehearsal seam, restricted to .invalid endpoints; never
// import this factory into a deployment entrypoint.
export function createSyntheticOidcSessionAdapter(options,dependencies){return build(options,true,dependencies);}
