// Explicit disposable owner bookkeeping. Records invented expense facts, never initiates payment.
import {isDisposablePostgres} from './local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from '../lib/postgres-transaction-runner.mjs';
import {createPostgresBusinessCreateAdapter} from '../lib/postgres-business-creates.mjs';
import {createPostgresTransitionAdapter} from '../lib/postgres-business-transitions.mjs';
import {createPostgresIdempotencyAdapter} from '../lib/postgres-idempotency.mjs';
import {prepareCreate,prepareTransition,BusinessError} from '../lib/business-api.mjs';
import {requireIdempotencyKey} from '../lib/workflow-rules.mjs';
import {summarizeExpenseCategories} from '../lib/owner-expense-report.mjs';
import {businessLocalTime} from '../lib/business-local-time.mjs';
import {syntheticIds as ids} from '../lib/synthetic-business-store.mjs';
const org=ids.org,uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,message)=>{throw new BusinessError(code,message);};
const owner=a=>{if(a?.role!=='owner'||a.user_id!==ids.owner||a.organization_id!==org||a.active!==true||a.mfaVerified!==true)fail('FORBIDDEN','Verified fixture owner required');};
export const expenseCategories=Object.freeze(['supplies','rent','utilities','marketing','insurance','equipment','professional_services','software','other','skincare_inventory','iv_inventory','gross_payroll','employer_payroll_cost','processing_fee']);
const treatments=new Map(Object.entries({skincare_inventory:'inventory',iv_inventory:'inventory',gross_payroll:'wages',employer_payroll_cost:'employer_cost',processing_fee:'fee',equipment:'capital_review',other:'unclassified'}));
export const expenseTreatment=category=>treatments.get(category)??(expenseCategories.includes(category)?'operating':'unclassified');
const date=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
const number=n=>{const v=Number(n);if(!Number.isSafeInteger(v)||v<0)fail('INTERNAL','Invalid expense amount');return v;};
export function createLocalExpenseOperations({db,now=()=>Date.now()}={}){
 if(!isDisposablePostgres(db)||typeof now!=='function')throw TypeError('Disposable expense register required');
 const tx=createPostgresTransactionRunner({pool:db.pool});
 const today=()=>businessLocalTime(now()).slice(0,10),stamp=()=>new Date(now()).toISOString();
 async function seed(q){
  await q("INSERT INTO public.oa_organizations(id,name) VALUES($1,'Member demo organization') ON CONFLICT(id) DO NOTHING",[org]);
  await q("INSERT INTO public.oa_vendors(id,organization_id,name) VALUES($1,$2,'Synthetic vendor A') ON CONFLICT(id) DO NOTHING",[ids.vendor,org]);
 }
 async function options(actor){
  owner(actor);await tx(({query:q})=>seed(q));
  const vendors=(await db.query('SELECT id,name AS label FROM public.oa_vendors WHERE organization_id=$1 ORDER BY name,id',[org])).rows;
  return {categories:[...expenseCategories],vendors,persistent:true,mode:'synthetic_test'};
 }
 async function write(actor,{operation,payload,id,to,key}){
  owner(actor);try{requireIdempotencyKey(key);}catch{fail('VALIDATION','Idempotency key required');}
  if(operation==='create'){
   if(!payload||!uuid.test(payload.vendor_id??'')||!expenseCategories.includes(payload.category)||!Number.isSafeInteger(payload.amount_cents)||payload.amount_cents<1||payload.amount_cents>10000000||!date(payload.incurred_on)||payload.incurred_on>today())fail('VALIDATION','Valid historical synthetic expense required');
  }else if(operation!=='transition'||!uuid.test(id??'')||!['submitted','approved','rejected','draft'].includes(to))fail('VALIDATION','Unsupported expense review');
  return tx(async({query:q})=>{
   await seed(q);
   const idem=createPostgresIdempotencyAdapter({query:q}),trans=createPostgresTransitionAdapter({query:q});
   let prepared=operation==='create'?prepareCreate({actor,kind:'expense',payload,idempotency_key:key}):null;
   const claim=await idem.claimIdempotency({organization_id:org,key,kind:'expense',operation,record_id:id??null,to:to??null,payload:prepared?.data??null});
   if(claim.replayed)return claim.result;
   if(operation==='create'){
    if(!(await q('SELECT 1 FROM public.oa_vendors WHERE organization_id=$1 AND id=$2',[org,payload.vendor_id])).rows.length)fail('VALIDATION','Synthetic vendor unavailable');
   }else{
    const row=await trans.getForUpdate({kind:'expense',id,organization_id:org});
    if(!row)fail('NOT_FOUND','Expense unavailable');
    prepared=prepareTransition({actor,kind:'expense',record:row,to,idempotency_key:key});
   }
   const result=operation==='create'?await createPostgresBusinessCreateAdapter({query:q}).create(prepared):await trans.transition(prepared);
   await trans.audit({actor_id:actor.user_id,organization_id:org,kind:'expense',operation,record_id:result.id});
   await idem.finishIdempotency({organization_id:org,key,result});
   return result;
  });
 }
 async function recordPaid(actor,{id,request_id,paid_on,review_note,reviewed}={}){
  owner(actor);
  if(!uuid.test(id??'')||!uuid.test(request_id??'')||!date(paid_on)||paid_on>today()||typeof review_note!=='string'||!review_note.trim()||review_note.length>240||reviewed!==true)fail('VALIDATION','Reviewed invented payment evidence required');
  return tx(async({query:q})=>{
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['oa-expense-paid:'+request_id]);
   const row=(await q('SELECT id,organization_id,status,incurred_on::text AS incurred_on FROM public.oa_expenses WHERE organization_id=$1 AND id=$2 FOR UPDATE',[org,id])).rows[0];
   if(!row)fail('NOT_FOUND','Expense unavailable');
   const prior=(await q('SELECT expense_id,request_id,paid_on::text AS paid_on,review_note FROM oa_private.fixture_expense_payment_evidence WHERE request_id=$1 OR expense_id=$2',[request_id,id])).rows;
   if(prior.length){const p=prior[0];if(prior.length!==1||p.expense_id!==id||p.request_id!==request_id||p.paid_on!==paid_on||p.review_note!==review_note||row.status!=='paid')fail('CONFLICT','Expense payment evidence already exists or differs');return {id,status:'paid',paid_on,mode:'synthetic_test'};}
   if(paid_on<row.incurred_on||row.status!=='approved')fail('CONFLICT','Approved expense and valid payment date required');
   const trans=createPostgresTransitionAdapter({query:q});
   await trans.transition(prepareTransition({actor,kind:'expense',record:row,to:'paid',idempotency_key:request_id}));
   await q('INSERT INTO oa_private.fixture_expense_payment_evidence(expense_id,organization_id,request_id,paid_on,review_note,actor_id,recorded_at) VALUES($1,$2,$3,$4,$5,$6,$7)',[id,org,request_id,paid_on,review_note,actor.user_id,stamp()]);
   await trans.audit({actor_id:actor.user_id,organization_id:org,kind:'expense',operation:'transition',record_id:id});
   return {id,status:'paid',paid_on,mode:'synthetic_test'};
  });
 }
 async function list(actor,{limit=50}={}){
  owner(actor);if(!Number.isSafeInteger(limit)||limit<1||limit>100)fail('VALIDATION','Invalid expense limit');
  const rows=(await db.query(`SELECT e.id,e.vendor_id,e.category,e.amount_cents,e.incurred_on::text AS incurred_on,e.status,p.paid_on::text AS paid_on,v.name AS vendor
   FROM public.oa_expenses e LEFT JOIN public.oa_vendors v ON v.organization_id=e.organization_id AND v.id=e.vendor_id LEFT JOIN oa_private.fixture_expense_payment_evidence p ON p.organization_id=e.organization_id AND p.expense_id=e.id
   WHERE e.organization_id=$1 ORDER BY e.incurred_on DESC,e.id DESC LIMIT $2`,[org,limit+1])).rows;
  return {records:rows.slice(0,limit).map(r=>({...r,amount_cents:number(r.amount_cents),treatment:expenseTreatment(r.category)})),complete:rows.length<=limit,persistent:true};
 }
 async function report(actor,{start,end}={}){
  owner(actor);if(!date(start)||!date(end)||start>end||end>today())fail('VALIDATION','Valid historical report dates required');
  const rows=(await db.query(`SELECT e.id,e.category,e.amount_cents,e.status,p.paid_on::text AS paid_on
   FROM public.oa_expenses e LEFT JOIN oa_private.fixture_expense_payment_evidence p ON p.organization_id=e.organization_id AND p.expense_id=e.id WHERE e.organization_id=$1 AND e.status='paid'
   AND (p.paid_on BETWEEN $2 AND $3 OR p.paid_on IS NULL)`,[org,start,end])).rows;
  const dated=rows.filter(r=>r.paid_on).map(r=>({...r,amount_cents:number(r.amount_cents)}));
  const unknown=rows.filter(r=>!r.paid_on).reduce((n,r)=>n+number(r.amount_cents),0);
  if(!Number.isSafeInteger(unknown))fail('INTERNAL','Expense total exceeds safe range');
  return {...summarizeExpenseCategories({start,end,expenses:dated}),undated_paid_cents:unknown,complete:!rows.some(r=>!r.paid_on),mode:'synthetic_test'};
 }
 return Object.freeze({options,write,recordPaid,list,report});
}
