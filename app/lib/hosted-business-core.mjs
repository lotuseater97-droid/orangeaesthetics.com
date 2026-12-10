// Unpublished hosted business core composition. No listener, environment credentials or provider calls at construction.
// Server-owned OIDC configuration must be independently approved before any use with actual identities.
import {createRemoteJWKSet,jwtVerify} from 'jose';
import {createOwnerReadStack} from './owner-read-stack.mjs';
import {createPostgresBusinessWriteStack} from './postgres-business-write-stack.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const bearer=request=>{
 const value=request?.headers?.get?.('authorization')??request?.headers?.authorization;
 return typeof value==='string'&&value.length<=8192&&/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value)?value.slice(7):null;
};
export function createHostedWorkforceVerifier({issuer,audience,jwksUrl,organizationId,query,keySet}={}){
 if(typeof issuer!=='string'||typeof audience!=='string'||!audience||typeof jwksUrl!=='string'||!uuid.test(organizationId??'')||typeof query!=='function')throw TypeError('Explicit workforce OIDC configuration required');
 const issuerURL=new URL(issuer),keysURL=new URL(jwksUrl);
 if(issuerURL.protocol!=='https:'||keysURL.protocol!=='https:'||issuerURL.username||issuerURL.password||issuerURL.search||issuerURL.hash||keysURL.username||keysURL.password||keysURL.search||keysURL.hash||keysURL.origin!==issuerURL.origin)throw Error('Invalid workforce issuer or JWKS');
 // An injected keySet is an internal test dependency only; never accepted from HTTP input.
 const jwks=keySet??createRemoteJWKSet(keysURL,{timeoutDuration:5000,cooldownDuration:30000});
 return async token=>{
  if(typeof token!=='string'||token.length>8192||!/^([A-Za-z0-9_-]+\.){2}[A-Za-z0-9_-]+$/.test(token))return null;
  let payload;
  try{({payload}=await jwtVerify(token,jwks,{issuer,audience,algorithms:['RS256','ES256'],requiredClaims:['sub','exp','iat','amr'],clockTolerance:5,maxTokenAge:'1h'}));}catch{return null;}
  // Require a signed explicit MFA claim. The actual IdP's claim semantics are an activation gate.
  if(typeof payload.sub!=='string'||payload.sub.length<1||payload.sub.length>255||!Array.isArray(payload.amr)||!payload.amr.includes('mfa'))return null;
  const result=await query('SELECT i.id AS user_id,m.organization_id FROM oa_private.workforce_identities i JOIN public.oa_team_members m ON m.user_id=i.id WHERE i.issuer=$1 AND i.subject=$2 AND i.active=TRUE AND m.organization_id=$3 AND m.active=TRUE',[issuer,payload.sub,organizationId]);
  if(!Array.isArray(result?.rows)||result.rows.length!==1)return null;
  const row=result.rows[0];
  if(!uuid.test(row.user_id??'')||row.organization_id!==organizationId)return null;
  return {user_id:row.user_id,organization_id:row.organization_id,active:true};
 };
}
export function createHostedBusinessCore({pool,issuer,audience,jwksUrl,organizationId,allowedOrigin,keySet}={}){
 if(typeof pool?.query!=='function'||typeof pool?.connect!=='function')throw TypeError('Trusted server database pool required');
 const origin=new URL(allowedOrigin);
 if(origin.protocol!=='https:'||origin.origin!==allowedOrigin||origin.username||origin.password)throw Error('Explicit HTTPS origin required');
 const query=(sql,values)=>pool.query(sql,values);
 const verifySession=createHostedWorkforceVerifier({issuer,audience,jwksUrl,organizationId,query,keySet});
 const handleRead=createOwnerReadStack({verifySession,extractVerifiedToken:bearer,query,allowedOrigin});
 const write=createPostgresBusinessWriteStack({pool,verifySession,queryMembership:query});
 // Existing approved draft-only internal service methods. No transition/payment route or HTTP write transport.
 return Object.freeze({handleRead,createExpenseDraft:write.createExpense,createInvoiceDraft:write.createInvoice});
}
