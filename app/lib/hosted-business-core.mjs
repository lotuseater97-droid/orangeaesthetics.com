// Unpublished hosted business core composition. No listener, environment credentials or provider calls at construction.
// Server-owned OIDC configuration must be independently approved before any use with actual identities.
import {createHostedSubjectVerifier} from './hosted-subject-verifier.mjs';
import {createOwnerReadStack} from './owner-read-stack.mjs';
import {createPostgresBusinessWriteStack} from './postgres-business-write-stack.mjs';
import {BusinessError} from './business-api.mjs';
import {createHostedBusinessRegisterWrites} from './hosted-business-register-writes.mjs';
import {createHostedManualInvoiceReview} from './hosted-manual-invoice-review.mjs';
import {createHostedManualRecognition} from './hosted-manual-recognition.mjs';
import {createHostedExpenseReview} from './hosted-expense-review.mjs';
import {createHostedFinancialReport} from './hosted-financial-report.mjs';
import {createHostedSpecialistMatches} from './hosted-specialist-matches.mjs';
import {createHostedGuestOrderEvidence} from './hosted-guest-order-evidence.mjs';
import {createHostedMembershipPeriods} from './hosted-membership-periods.mjs';
import {createHostedMemberOrderEvidence} from './hosted-member-order-evidence.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const registerResponse=(status,body)=>({status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'},body:JSON.stringify(body)});
const registerPlans=Object.freeze({
 contacts:'SELECT id,display_name,email,phone,created_at FROM public.oa_contacts WHERE organization_id=$1 AND ($2=\'\' OR strpos(lower(concat_ws(\' \',display_name,email,phone)),lower($2))>0) ORDER BY created_at DESC,id LIMIT $3',
 vendors:'SELECT id,name,created_at FROM public.oa_vendors WHERE organization_id=$1 ORDER BY name,id LIMIT $2',
 // The hosted administrative task controls need the exact prior assignee for reviewed handoffs.
 tasks:'SELECT id,title,status,due_at,assigned_to FROM public.oa_tasks WHERE organization_id=$1 ORDER BY due_at DESC NULLS LAST,id DESC LIMIT $2',
 taskAssignees:"SELECT user_id AS id,role FROM public.oa_team_members WHERE organization_id=$1 AND active AND role IN ('manager','clinician','ma') ORDER BY role,user_id LIMIT $2",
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
export function createHostedBusinessCore({pool,reviewWritePool,retailPool,timePool,issuer,audience,jwksUrl,organizationId,allowedOrigin,keySet,now=Date.now,allowSyntheticInvoiceReview=false,allowSyntheticGuestOrders=false,allowSyntheticMembershipPeriods=false,allowSyntheticMemberOrders=false,medicationInventory}={}){
 if(typeof allowSyntheticMemberOrders!=='boolean'||allowSyntheticMemberOrders&&!allowSyntheticInvoiceReview)throw TypeError('Registered order evidence requires explicit invoice review');
 if(typeof allowSyntheticMembershipPeriods!=='boolean'||allowSyntheticMembershipPeriods&&!allowSyntheticInvoiceReview)throw TypeError('Explicit synthetic membership period review requires invoice review');
 if(typeof allowSyntheticGuestOrders!=='boolean'||allowSyntheticGuestOrders&&!allowSyntheticInvoiceReview)throw TypeError('Guest order proof requires explicit invoice review');
 if(typeof allowSyntheticInvoiceReview!=='boolean'||allowSyntheticInvoiceReview&&!reviewWritePool)throw TypeError('Explicit manual invoice review writer required');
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
 // The disposable review catalog is read-only to this writer; snapshot prices, not client totals.
 if(reviewWritePool!==undefined&&(reviewWritePool===pool||typeof reviewWritePool.connect!=='function'||typeof reviewWritePool.query!=='function'))throw TypeError('Separate restricted draft write pool required');
 const reviewedWrite=reviewWritePool?createPostgresBusinessWriteStack({pool:reviewWritePool,verifySession:verifyOwner,queryMembership:query,readOnlyCatalogSnapshot:true}):null;
 const registerWrite=reviewWritePool?createHostedBusinessRegisterWrites({pool:reviewWritePool,organizationId}):null;
 const memberOrderReview=allowSyntheticMemberOrders?createHostedMemberOrderEvidence({pool:reviewWritePool,organizationId}):null;
 const membershipPeriodReview=allowSyntheticMembershipPeriods?createHostedMembershipPeriods({pool:reviewWritePool,organizationId,now,allowMixed:allowSyntheticMemberOrders}):null;
 const guestOrderReview=allowSyntheticGuestOrders?createHostedGuestOrderEvidence({pool:reviewWritePool,organizationId}):null;
 const invoiceReview=allowSyntheticInvoiceReview?createHostedManualInvoiceReview({pool:reviewWritePool,organizationId}):null;
 const receiptRecognition=allowSyntheticInvoiceReview?createHostedManualRecognition({pool:reviewWritePool,organizationId,allowMemberOrders:allowSyntheticMemberOrders}):null;
 const expenseReview=allowSyntheticInvoiceReview?createHostedExpenseReview({pool:reviewWritePool,organizationId}):null;
 const specialistMatches=allowSyntheticInvoiceReview&&retailPool&&timePool?createHostedSpecialistMatches({pool:reviewWritePool,organizationId,retailPool,timePool,now}):null;
 const financialReport=allowSyntheticInvoiceReview?createHostedFinancialReport({pool:reviewWritePool,organizationId,retailPool,timePool,specialistMatches,medicationInventory,now,allowMemberOrders:allowSyntheticMemberOrders}):null;
 async function handleFinancialReport(request){
  const reply=(status,error)=>registerResponse(status,{error});
  if(!financialReport)return reply(404,'NOT_FOUND');
  try{
   const url=new URL(request.url),h=name=>request.headers?.get?.(name)??request.headers?.[name]??null;
   if(url.origin!==allowedOrigin||(h('origin')!==null&&h('origin')!==allowedOrigin)||(h('sec-fetch-site')!==null&&!['same-origin','none'].includes(h('sec-fetch-site'))))return reply(403,'FORBIDDEN');
   if(url.pathname!=='/api/owner/financial-report')return reply(404,'NOT_FOUND');
   if(request.method!=='GET')return reply(405,'METHOD_NOT_ALLOWED');
   const token=bearer(request),actor=token?await verifySession(token):null;
   if(!actor)return reply(401,'UNAUTHENTICATED');
   if(actor.role!=='owner')return reply(403,'FORBIDDEN');
   const p=url.searchParams,allowed=['period','anchor','start','end'];
   if([...p.keys()].some(k=>!allowed.includes(k)||p.getAll(k).length!==1))return reply(400,'VALIDATION');
   const report=await financialReport(actor,Object.fromEntries(p));return registerResponse(200,{report});
  }catch(e){return e instanceof BusinessError&&['VALIDATION','FORBIDDEN'].includes(e.code)?reply(e.code==='VALIDATION'?400:403,e.code):reply(500,'INTERNAL');}
 }
 // Explicit protected business register read surface. Keep the earlier read stack and draft service contracts.
 async function handleRegisters(request){
  const reply=(status,error)=>registerResponse(status,{error});
  try{
   const url=new URL(request.url),h=name=>request.headers?.get?.(name)??request.headers?.[name]??null;
   if(url.origin!==allowedOrigin||(h('origin')!==null&&h('origin')!==allowedOrigin)||(h('sec-fetch-site')!==null&&!['same-origin','none'].includes(h('sec-fetch-site'))))return reply(403,'FORBIDDEN');
   if(url.pathname!=='/api/owner/records')return reply(404,'NOT_FOUND');
   if(request.method!=='GET')return reply(405,'METHOD_NOT_ALLOWED');
   const p=url.searchParams,c=p.get('collection'),raw=p.get('limit'),search=p.get('search')??'';
   if(p.getAll('collection').length!==1||p.getAll('limit').length>1||p.getAll('search').length>1||[...p.keys()].some(k=>!['collection','limit','search'].includes(k))||!([...Object.keys(registerPlans),'invoices','expenses','manualReceiptRecognition','expenseReconciliation'].includes(c))||(p.has('search')&&c!=='contacts')||search.length>80||/[\u0000-\u001f\u007f]/.test(search)||(raw!==null&&(!/^[1-9][0-9]{0,2}$/.test(raw)||Number(raw)>100)))return reply(400,'VALIDATION');
   const token=bearer(request),actor=token?await verifySession(token):null;
   if(!actor)return reply(401,'UNAUTHENTICATED');
   if(actor.role!=='owner'&&!(actor.role==='manager'&&['tasks','taskAssignees'].includes(c)))return reply(403,'FORBIDDEN');
   if(c==='expenseReconciliation'){
    if(!expenseReview)return reply(404,'NOT_FOUND');
    return registerResponse(200,{collection:c,records:await expenseReview.read({actor,limit:raw===null?50:Number(raw)})});
   }
   if(c==='manualReceiptRecognition'){
    if(!receiptRecognition)return reply(404,'NOT_FOUND');
    return registerResponse(200,{collection:c,records:await receiptRecognition.read({actor,limit:raw===null?50:Number(raw)})});
   }
   if(!Object.hasOwn(registerPlans,c))return handleRead(request);
   const limit=raw===null?50:Number(raw),values=c==='contacts'?[organizationId,search.trim(),limit]:[organizationId,limit];
   const {rows}=await query(registerPlans[c],values);
   if(!Array.isArray(rows)||rows.length>limit)throw Error('Invalid repository response');
   return registerResponse(200,{collection:c,records:rows});
  }catch{return reply(500,'INTERNAL');}
 }
 // Only draft creation and explicitly reviewed non-paid expense transitions.
 async function handleReviewedWrite(request,rawBody){
  const reply=(status,error)=>registerResponse(status,{error});
  if(!reviewedWrite)return reply(404,'NOT_FOUND');
  try{
   const url=new URL(request.url),h=name=>request.headers?.get?.(name)??request.headers?.[name]??null;
   const match=/^\/api\/business\/expenses\/([0-9a-f-]+)\/transition$/i.exec(url.pathname);
   const expenseMatch=/^\/api\/business\/expenses\/([0-9a-f-]+)\/(paid-evidence|date-review|classification-review)$/i.exec(url.pathname);
   if(expenseMatch&&!expenseReview)return reply(404,'NOT_FOUND');
   const specialistMatch=/^\/api\/business\/expenses\/([0-9a-f-]+)\/(supplier-match|supplier-release|payroll-match)$/i.exec(url.pathname);
   if(specialistMatch&&!specialistMatches)return reply(404,'NOT_FOUND');
   const taskMatch=/^\/api\/business\/tasks\/([0-9a-f-]+)\/(transition|reassign)$/i.exec(url.pathname);
   const guestOrderMatch=/^\/api\/business\/guest-retail\/([0-9a-f-]+)\/order-evidence$/i.exec(url.pathname);
   if(guestOrderMatch&&!guestOrderReview)return reply(404,'NOT_FOUND');
   const memberOrderMatch=/^\/api\/business\/members\/([0-9a-f-]+)\/order-evidence$/i.exec(url.pathname);
   if(memberOrderMatch&&!memberOrderReview)return reply(404,'NOT_FOUND');
   const membershipPeriodMatch=/^\/api\/business\/members\/([0-9a-f-]+)\/paid-period$/i.exec(url.pathname);
   if(membershipPeriodMatch&&!membershipPeriodReview)return reply(404,'NOT_FOUND');
   const invoiceMatch=/^\/api\/business\/invoices\/([0-9a-f-]+)\/(transition|receipt)$/i.exec(url.pathname);
   const recognitionMatch=/^\/api\/business\/receipts\/([0-9a-f-]+)\/(recognition|refund-evidence)$/i.exec(url.pathname);
   if(invoiceMatch&&!invoiceReview||recognitionMatch&&!receiptRecognition)return reply(404,'NOT_FOUND');
   const taskRoute=url.pathname==='/api/business/tasks'||!!taskMatch,vendorRoute=url.pathname==='/api/business/vendors';
   if(url.pathname!=='/api/business/expenses'&&url.pathname!=='/api/business/invoices'&&!match&&!taskRoute&&!vendorRoute&&!invoiceMatch&&!recognitionMatch&&!expenseMatch&&!specialistMatch&&!guestOrderMatch&&!membershipPeriodMatch&&!memberOrderMatch)return reply(404,'NOT_FOUND');
   if(request.method!=='POST')return reply(405,'METHOD_NOT_ALLOWED');
   if(url.origin!==allowedOrigin||h('origin')!==allowedOrigin||(h('sec-fetch-site')!==null&&h('sec-fetch-site')!=='same-origin'&&h('sec-fetch-site')!=='none'))return reply(403,'FORBIDDEN');
   if(url.search)return reply(400,'VALIDATION');
   if(!/^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?\s*$/i.test(h('content-type')??''))return reply(415,'VALIDATION');
   const key=h('idempotency-key');if(typeof key!=='string'||!/^[-_a-zA-Z0-9]{12,128}$/.test(key))return reply(400,'VALIDATION');
   if(typeof rawBody!=='string'||Buffer.byteLength(rawBody,'utf8')>4096)return reply(400,'VALIDATION');
   const token=bearer(request),actor=token?await verifySession(token):null;
   if(!actor)return reply(401,'UNAUTHENTICATED');
   if(actor.role!=='owner'&&!(actor.role==='manager'&&taskRoute))return reply(403,'FORBIDDEN');
   let body;try{body=JSON.parse(rawBody);}catch{return reply(400,'VALIDATION');}
   if(!body||typeof body!=='object'||Array.isArray(body)||body.reviewed!==true)return reply(400,'VALIDATION');
   const {reviewed,...payload}=body;
   const exact=(value,keys,optional=[])=>value&&typeof value==='object'&&!Array.isArray(value)&&keys.every(k=>Object.hasOwn(value,k))&&Object.keys(value).every(k=>keys.includes(k)||optional.includes(k));
   const date=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
   let result;
   if(memberOrderMatch){
    result=await memberOrderReview({actor,id:memberOrderMatch[1],payload,key});
   }else if(membershipPeriodMatch){
    result=await membershipPeriodReview({actor,id:membershipPeriodMatch[1],payload,key});
   }else if(guestOrderMatch){
    result=await guestOrderReview({actor,id:guestOrderMatch[1],payload,key});
   }else if(specialistMatch){
    result=await specialistMatches.review({actor,id:specialistMatch[1],payload,key,action:specialistMatch[2].replaceAll('-','_')});
   }else if(expenseMatch){
    const action={'paid-evidence':'expense_payment_evidence','date-review':'expense_date_review','classification-review':'expense_classification_review'}[expenseMatch[2]];
    result=await expenseReview.review({actor,id:expenseMatch[1],payload,key,action});
   }else if(recognitionMatch){
    result=await receiptRecognition.review({actor,id:recognitionMatch[1],payload,key,action:recognitionMatch[2]==='refund-evidence'?'manual_receipt_refund':'manual_receipt_review'});
   }else if(invoiceMatch){
    result=await invoiceReview({actor,action:invoiceMatch[2]==='transition'?'invoice_change':'invoice_receipt',id:invoiceMatch[1],payload,key});
   }else if(taskRoute||vendorRoute){
    const action=vendorRoute?'vendor_create':!taskMatch?'task_create':taskMatch[2]==='transition'?'task_change':'task_reassign';
    result=await registerWrite({actor,action,id:taskMatch?.[1]??null,payload,key});
   }else if(match){
    if(!uuid.test(match[1])||!exact(payload,['to'])||!['submitted','approved','rejected','draft'].includes(payload.to))return reply(400,'VALIDATION');
    result=await reviewedWrite.transition({token,kind:'expense',id:match[1],to:payload.to,idempotency_key:key});
   }else if(url.pathname.endsWith('/expenses')){
    if(!exact(payload,['vendor_id','category','amount_cents','incurred_on'])||!uuid.test(payload.vendor_id??'')||typeof payload.category!=='string'||!/^[a-z][a-z0-9_]{0,63}$/.test(payload.category)||!Number.isSafeInteger(payload.amount_cents)||payload.amount_cents<1||payload.amount_cents>10000000||!date(payload.incurred_on))return reply(400,'VALIDATION');
    result=await reviewedWrite.createExpense({token,payload,idempotency_key:key});
   }else{
    if(!exact(payload,['customer_id','currency','line_items'],['due_on'])||!uuid.test(payload.customer_id??'')||payload.currency!=='USD'||!Array.isArray(payload.line_items)||payload.line_items.length<1||payload.line_items.length>50||payload.line_items.some(item=>!exact(item,['code','quantity'])||typeof item.code!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(item.code)||!Number.isSafeInteger(item.quantity)||item.quantity<1||item.quantity>100)||Object.hasOwn(payload,'due_on')&&!date(payload.due_on))return reply(400,'VALIDATION');
    result=await reviewedWrite.createInvoice({token,payload,idempotency_key:key});
   }
   return registerResponse(200,{record:result});
  }catch(error){
   const known={UNAUTHENTICATED:401,FORBIDDEN:403,NOT_FOUND:404,VALIDATION:400,CONFLICT:409};
   if(error instanceof BusinessError&&Object.hasOwn(known,error.code))return reply(known[error.code],error.code);
   if(error instanceof RangeError&&error.message==='Transition not permitted')return reply(409,'CONFLICT');
   if(['23503','23514','22007','22008'].includes(error?.code))return reply(400,'VALIDATION');
   return reply(500,'INTERNAL');
  }
 }
 // The older internal draft methods retain their original contract.
 return Object.freeze({handleRead,handleRegisters,handleFinancialReport,handleReviewedWrite,createExpenseDraft:write.createExpense,createInvoiceDraft:write.createInvoice});
}
