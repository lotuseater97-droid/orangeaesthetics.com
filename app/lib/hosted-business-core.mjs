// Unpublished hosted business core composition. No listener, environment credentials or provider calls at construction.
// Server-owned OIDC configuration must be independently approved before any use with actual identities.
import {createHostedSubjectVerifier} from './hosted-subject-verifier.mjs';
import {createOwnerReadStack} from './owner-read-stack.mjs';
import {createPostgresBusinessWriteStack} from './postgres-business-write-stack.mjs';
import {BusinessError} from './business-api.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const registerResponse=(status,body)=>({status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'},body:JSON.stringify(body)});
const registerPlans=Object.freeze({
 contacts:'SELECT id,display_name,email,phone,created_at FROM public.oa_contacts WHERE organization_id=$1 AND ($2=\'\' OR strpos(lower(concat_ws(\' \',display_name,email,phone)),lower($2))>0) ORDER BY created_at DESC,id LIMIT $3',
 vendors:'SELECT id,name,created_at FROM public.oa_vendors WHERE organization_id=$1 ORDER BY name,id LIMIT $2',
 payments:'SELECT id,invoice_id,amount_cents,method,status,created_at,deposited_at FROM public.oa_payments WHERE organization_id=$1 ORDER BY created_at DESC,id LIMIT $2',
 catalog:'SELECT id,code,description,unit_price_cents,active FROM public.oa_service_prices WHERE organization_id=$1 ORDER BY code,id LIMIT $2'
});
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
 // Explicit protected business register read surface. Keep the earlier read stack and draft service contracts.
 async function handleRegisters(request){
  const reply=(status,error)=>registerResponse(status,{error});
  try{
   const url=new URL(request.url),h=name=>request.headers?.get?.(name)??request.headers?.[name]??null;
   if(url.origin!==allowedOrigin||(h('origin')!==null&&h('origin')!==allowedOrigin)||(h('sec-fetch-site')!==null&&!['same-origin','none'].includes(h('sec-fetch-site'))))return reply(403,'FORBIDDEN');
   if(url.pathname!=='/api/owner/records')return reply(404,'NOT_FOUND');
   if(request.method!=='GET')return reply(405,'METHOD_NOT_ALLOWED');
   const p=url.searchParams,c=p.get('collection'),raw=p.get('limit'),search=p.get('search')??'';
   if(p.getAll('collection').length!==1||p.getAll('limit').length>1||p.getAll('search').length>1||[...p.keys()].some(k=>!['collection','limit','search'].includes(k))||!([...Object.keys(registerPlans),'tasks','invoices','expenses'].includes(c))||(p.has('search')&&c!=='contacts')||search.length>80||/[\u0000-\u001f\u007f]/.test(search)||(raw!==null&&(!/^[1-9][0-9]{0,2}$/.test(raw)||Number(raw)>100)))return reply(400,'VALIDATION');
   const token=bearer(request),actor=token?await verifySession(token):null;
   if(!actor)return reply(401,'UNAUTHENTICATED');
   if(actor.role!=='owner'&&!(actor.role==='manager'&&c==='tasks'))return reply(403,'FORBIDDEN');
   if(!Object.hasOwn(registerPlans,c))return handleRead(request);
   const limit=raw===null?50:Number(raw),values=c==='contacts'?[organizationId,search.trim(),limit]:[organizationId,limit];
   const {rows}=await query(registerPlans[c],values);
   if(!Array.isArray(rows)||rows.length>limit)throw Error('Invalid repository response');
   return registerResponse(200,{collection:c,records:rows});
  }catch{return reply(500,'INTERNAL');}
 }
 // Existing approved draft-only internal service methods. No transition/payment route or HTTP write transport.
 return Object.freeze({handleRead,handleRegisters,createExpenseDraft:write.createExpense,createInvoiceDraft:write.createInvoice});
}
