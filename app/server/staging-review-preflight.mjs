// Offline staging planning contract. No database, network, credential lookup, listener or deployment.
// A valid profile describes intended settings only; it can NEVER authorize release.
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const domains=Object.freeze(['callback','checkin','history','retail','time','business','businessWrite','ivReview','roster','calendar','medication','sessions','identityProvisioning','backup']);
const effectKeys=Object.freeze(['realPatientData','livePayments','notifications','payrollDisbursement','clinicalActivation','creditRedemption','publicRegistration','syntheticLogin']);
const gates=Object.freeze(['OA-J01','OA-J02','OA-J03','OA-J04','OA-J05','OA-J06','HOSTED_MIGRATION','HOSTED_GRANTS','OIDC_SESSION_ADAPTER','INDEPENDENT_SECURITY_REVIEW','RESTORE_PROOF']);
const exact=(obj,keys)=>obj!==null&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k));
const metadata=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(x);
const secretRef=x=>typeof x==='string'&&/^OA_STAGING_[A-Z0-9_]{3,100}$/.test(x);
const roleName=x=>typeof x==='string'&&/^oa_staging_[a-z0-9_]{2,48}$/.test(x);
const audience=x=>typeof x==='string'&&x.length>0&&x.length<=255&&/^[A-Za-z0-9._:/-]+$/.test(x);
const urlValue=x=>{
 if(typeof x!=='string'||x.length>512)return null;
 try{
  const u=new URL(x);
  if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||!u.hostname.includes('.')||u.hostname==='localhost'||u.hostname.endsWith('.localhost')||/^(?:\d+\.){3}\d+$/.test(u.hostname))return null;
  return u;
 }catch{return null;}
};
const originValue=x=>{const u=urlValue(x);return !!u&&u.origin===x;};

export function inspectStagingReviewProfile(p){
 const errors=[],missing=[];
 const field=(path,value,valid)=>{if(value===null)missing.push(path);else if(!valid(value))errors.push(path);};
 const check=(condition,path)=>{if(!condition)errors.push(path);};
 const shape=(value,keys,path)=>{const ok=exact(value,keys);check(ok,path);return ok;};
 const result=()=>Object.freeze({valid:errors.length===0,configurationComplete:errors.length===0&&missing.length===0,errors:Object.freeze(errors),missing:Object.freeze(missing),unresolvedGates:gates,deploymentAllowed:false});
 if(!shape(p,['schemaVersion','environment','deploymentEnabled','origin','publicOrigin','reservedProductionOrigin','hosting','identity','database','sessions','backups','effects','gates'],'profile'))return result();
 check(p.schemaVersion===1,'schemaVersion');
 check(p.environment==='private-synthetic-staging','environment');
 check(p.deploymentEnabled===false,'deploymentEnabled');
 check(p.publicOrigin==='https://orangeaesthetics.com','publicOrigin');
 check(p.reservedProductionOrigin==='https://portal.orangeaesthetics.com','reservedProductionOrigin');
 field('origin',p.origin,x=>originValue(x)&&![p.publicOrigin,p.reservedProductionOrigin,'https://www.orangeaesthetics.com'].includes(x)&&!urlValue(x).hostname.endsWith('.local'));
 if(shape(p.hosting,['provider','projectRef','serviceRef'],'hosting'))for(const k of ['provider','projectRef','serviceRef'])field('hosting.'+k,p.hosting[k],metadata);
 const secretNames=new Set(),roleNames=new Set();
 const distinct=(value,valid,seen,path)=>{const ok=valid(value)&&!seen.has(value);check(ok,path);if(ok)seen.add(value);};
 if(shape(p.identity,['issuer','jwksUrl','workforceAudience','memberAudience','clientId','clientSecretEnv','staffMfaRequired','memberSessionRequired','pkce'],'identity')){
  const i=p.identity;
  field('identity.issuer',i.issuer,x=>!!urlValue(x));
  field('identity.jwksUrl',i.jwksUrl,x=>!!urlValue(x));
  if(i.issuer!==null&&i.jwksUrl!==null)check(!!urlValue(i.issuer)&&!!urlValue(i.jwksUrl)&&urlValue(i.issuer).origin===urlValue(i.jwksUrl).origin,'identity.jwksOrigin');
  field('identity.workforceAudience',i.workforceAudience,audience);
  field('identity.memberAudience',i.memberAudience,audience);
  if(i.workforceAudience!==null&&i.memberAudience!==null)check(i.workforceAudience!==i.memberAudience,'identity.distinctAudiences');
  field('identity.clientId',i.clientId,metadata);
  distinct(i.clientSecretEnv,secretRef,secretNames,'identity.clientSecretEnv');
  check(i.staffMfaRequired===true,'identity.staffMfaRequired');
  check(i.memberSessionRequired===true,'identity.memberSessionRequired');
  check(i.pkce==='S256','identity.pkce');
 }
 if(shape(p.database,['projectRef','branchRef','name','tlsVerificationRequired','roles'],'database')){
  const d=p.database;
  field('database.projectRef',d.projectRef,metadata);
  field('database.branchRef',d.branchRef,metadata);
  field('database.name',d.name,x=>typeof x==='string'&&/^oa_staging_[a-z0-9_]{2,48}$/.test(x));
  check(d.tlsVerificationRequired===true,'database.tlsVerificationRequired');
  if(shape(d.roles,domains,'database.roles'))for(const domain of domains){
   const r=d.roles[domain],path='database.roles.'+domain;
   if(!shape(r,['role','secretEnv'],path))continue;
   distinct(r.role,roleName,roleNames,path+'.role');
   distinct(r.secretEnv,secretRef,secretNames,path+'.secretEnv');
  }
 }
 if(shape(p.sessions,['cookieName','secure','httpOnly','sameSite','idleMinutes','absoluteHours','serverSide','authoritativeRevocation'],'sessions')){
  const s=p.sessions;
  check(s.cookieName==='__Host-oa-staging','sessions.cookieName');
  for(const k of ['secure','httpOnly','serverSide','authoritativeRevocation'])check(s[k]===true,'sessions.'+k);
  check(s.sameSite==='Strict','sessions.sameSite');
  check(Number.isInteger(s.idleMinutes)&&s.idleMinutes>=1&&s.idleMinutes<=30,'sessions.idleMinutes');
  check(Number.isInteger(s.absoluteHours)&&s.absoluteHours>=1&&s.absoluteHours<=8,'sessions.absoluteHours');
 }
 if(shape(p.backups,['encrypted','dailyIntervalHours','independentCopyIntervalDays','restoreDrillIntervalDays','separateCredentials','pitrRequested'],'backups')){
  const b=p.backups;
  for(const k of ['encrypted','separateCredentials','pitrRequested'])check(b[k]===true,'backups.'+k);
  for(const [k,max] of [['dailyIntervalHours',24],['independentCopyIntervalDays',7],['restoreDrillIntervalDays',90]])check(Number.isInteger(b[k])&&b[k]>=1&&b[k]<=max,'backups.'+k);
 }
 if(shape(p.effects,effectKeys,'effects'))for(const k of effectKeys)check(p.effects[k]===false,'effects.'+k);
 check(Array.isArray(p.gates)&&p.gates.length===gates.length&&gates.every((g,i)=>p.gates[i]===g),'gates');
 return result();
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const file=process.argv[2]??new URL('./staging-review-profile.example.json',import.meta.url);
  const report=inspectStagingReviewProfile(JSON.parse(await readFile(file,'utf8')));
  console.log(JSON.stringify(report,null,2));
  if(!report.valid)process.exitCode=1;
 }catch{
  // Never echo parsing errors, input values, paths, secret material or connection details.
  console.error('Unable to read a valid staging planning profile.');
  process.exitCode=1;
 }
}
