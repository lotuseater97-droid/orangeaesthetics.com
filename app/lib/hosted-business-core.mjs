// Unpublished hosted business core composition. No listener, environment credentials or provider calls at construction.
// Server-owned OIDC configuration must be independently approved before any use with actual identities.
import {createHostedSubjectVerifier} from './hosted-subject-verifier.mjs';
import {createOwnerReadStack} from './owner-read-stack.mjs';
import {createPostgresBusinessWriteStack} from './postgres-business-write-stack.mjs';
import {BusinessError} from './business-api.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const bearer=request=>{
 const value=request?.headers?.get?.('authorization')??request?.headers?.authorization;
 return typeof value==='string'&&value.length<=8192&&/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value)?value.slice(7):null;
};
export function createHostedWorkforceVerifier({issuer,audience,jwksUrl,organizationId,query,keySet}={}){
 if(typeof issuer!=='string'||typeof audience!=='string'||!audience||typeof jwksUrl!=='string'||!uuid.test(organizationId??'')||typeof query!=='function')throw TypeError('Explicit workforce OIDC configuration required');
 const verifySubject=createHostedSubjectVerifier({issuer,audience,jwksUrl,keySet,requireMfa:true});
 return async token=>{
  const identity=await verifySubject(token);
  if(!identity)return null;
  const result=await query('SELECT i.id AS user_id,m.organization_id,m.role FROM oa_private.workforce_identities i JOIN public.oa_team_members m ON m.user_id=i.id WHERE i.issuer=$1 AND i.subject=$2 AND i.active=TRUE AND m.organization_id=$3 AND m.active=TRUE',[issuer,identity.subject,organizationId]);
  if(!Array.isArray(result?.rows)||result.rows.length!==1)return null;
  const row=result.rows[0];
  if(!uuid.test(row.user_id??'')||row.organization_id!==organizationId)return null;
  if(!['owner','manager','clinician','ma'].includes(row.role))return null;
  return {user_id:row.user_id,organization_id:row.organization_id,active:true,role:row.role};
 };
}
export function createHostedBusinessCore({pool,issuer,audience,jwksUrl,organizationId,allowedOrigin,keySet}={}){
 if(typeof pool?.query!=='function'||typeof pool?.connect!=='function')throw TypeError('Trusted server database pool required');
 const origin=new URL(allowedOrigin);
 if(origin.protocol!=='https:'||origin.origin!==allowedOrigin||origin.username||origin.password)throw Error('Explicit HTTPS origin required');
 const query=(sql,values)=>pool.query(sql,values);
 const verifySession=createHostedWorkforceVerifier({issuer,audience,jwksUrl,organizationId,query,keySet});
 const read=createOwnerReadStack({verifySession,extractVerifiedToken:bearer,query,allowedOrigin});
 const verifyOwner=async token=>{const session=await verifySession(token);if(session&&session.role!=='owner')throw new BusinessError('FORBIDDEN','Owner required');return session;};
 const ownerRead=createOwnerReadStack({verifySession:verifyOwner,extractVerifiedToken:bearer,query,allowedOrigin});
 const handleRead=request=>{let collection;try{collection=new URL(request.url).searchParams.get('collection');}catch{}return (['invoices','expenses'].includes(collection)?ownerRead:read)(request);};
 const write=createPostgresBusinessWriteStack({pool,verifySession:verifyOwner,queryMembership:query});
 // Existing approved draft-only internal service methods. No transition/payment route or HTTP write transport.
 return Object.freeze({handleRead,createExpenseDraft:write.createExpense,createInvoiceDraft:write.createInvoice});
}
