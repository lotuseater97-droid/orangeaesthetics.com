// Canonical synthetic expense evidence. This module records reviewed facts only; it
// never initiates payment, payroll, merchant, inventory or bank operations.
import {BusinessError} from './business-api.mjs';
import {createPostgresTransactionRunner} from './postgres-transaction-runner.mjs';
import {createPostgresIdempotencyAdapter} from './postgres-idempotency.mjs';
import {ordinaryExpenseCategories,isBusinessDate,expensePaymentDateAllowed,expenseClassificationAllowed,isReviewNote} from './business-register-policy.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,message)=>{throw new BusinessError(code,message);};
const exact=(p,keys)=>p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).length===keys.length&&keys.every(k=>Object.hasOwn(p,k));
const expected=v=>v===null||typeof v==='string'&&uuid.test(v);
const amount=n=>{const v=Number(n);if(!Number.isSafeInteger(v)||v<0)fail('INTERNAL','Invalid canonical expense');return v;};
const sqlCategories=ordinaryExpenseCategories.map(c=>"'"+c+"'").join(',');
const actions=Object.freeze({expense_payment_evidence:'reviewed_expense_payment',expense_date_review:'reviewed_expense_date',expense_classification_review:'reviewed_expense_classification'});
const alias=e=>{if(!['e','oa_expenses'].includes(e))throw TypeError('Static expense alias required');return e;};
function evidenceWhere(e,kind){
 e=alias(e);
 if(!Object.hasOwn(actions,kind))throw TypeError('Static expense review kind required');
 return "k.organization_id="+e+".organization_id AND k.result_ref="+e+".id::text AND k.status='committed' AND k.result_json->>'evidence_kind'='"+kind+"' AND k.result_json->>'id'="+e+".id::text AND k.result_json->>'review_id'=k.id::text AND k.result_json->>'expected_amount_cents'="+e+".amount_cents::text AND k.result_json->>'original_category'="+e+".category AND k.result_json->>'incurred_on'="+e+".incurred_on::text AND a.organization_id=k.organization_id AND a.id::text=k.result_json->>'audit_id' AND a.entity_type='expense' AND a.entity_id="+e+".id AND a.actor_id::text=k.result_json->>'actor_id' AND a.action='"+actions[kind]+"'";
}
export function hostedExpensePaymentProofSql(e){
 e=alias(e);
 return "("+e+".category IN ("+sqlCategories+") AND "+e+".amount_cents>0 AND EXISTS(SELECT 1 FROM public.oa_idempotency_keys k JOIN public.oa_audit_events a ON a.organization_id=k.organization_id WHERE "+evidenceWhere(e,'expense_payment_evidence')+" AND k.result_json->>'prior_status'='approved' AND k.result_json->>'status'='paid' AND k.result_json->>'paid_on'>="+e+".incurred_on::text AND k.result_json->>'paid_on'<=(CURRENT_TIMESTAMP AT TIME ZONE 'America/Los_Angeles')::date::text))";
}
const approvalProof=e=>"EXISTS(SELECT 1 FROM public.oa_idempotency_keys k WHERE k.organization_id="+e+".organization_id AND k.result_ref="+e+".id::text AND k.status='committed' AND k.result_json->>'status'='draft') AND EXISTS(SELECT 1 FROM public.oa_audit_events a WHERE a.organization_id="+e+".organization_id AND a.entity_id="+e+".id AND a.entity_type='expense' AND a.action='create') AND EXISTS(SELECT 1 FROM public.oa_idempotency_keys k WHERE k.organization_id="+e+".organization_id AND k.result_ref="+e+".id::text AND k.status='committed' AND k.result_json->>'status'='approved') AND EXISTS(SELECT 1 FROM public.oa_audit_events a WHERE a.organization_id="+e+".organization_id AND a.entity_id="+e+".id AND a.entity_type='expense' AND a.action='transition')";
const latest=(kind,name)=>" LEFT JOIN LATERAL (SELECT k.result_json AS evidence FROM public.oa_idempotency_keys k JOIN public.oa_audit_events a ON a.organization_id=k.organization_id WHERE "+evidenceWhere('e',kind)+" ORDER BY (k.result_json->>'revision')::int DESC,k.id DESC LIMIT 1) "+name+" ON true";
const select="SELECT e.id,e.status,e.category,e.amount_cents,e.incurred_on::text AS incurred_on,("+approvalProof('e')+") AS approval_proven,original.evidence AS payment_evidence,dates.evidence AS date_evidence,classes.evidence AS classification_evidence FROM public.oa_expenses e"+latest('expense_payment_evidence','original')+latest('expense_date_review','dates')+latest('expense_classification_review','classes')+" WHERE e.organization_id=$1 AND e.category IN ("+sqlCategories+") AND e.status IN ('approved','paid')";
function project(row){
 const cents=amount(row.amount_cents),original=row.payment_evidence,date=row.date_evidence,classification=row.classification_evidence;
 if(!uuid.test(row.id??'')||!isBusinessDate(row.incurred_on)||!ordinaryExpenseCategories.includes(row.category)||!['approved','paid'].includes(row.status))fail('INTERNAL','Invalid expense source');
 for(const v of [original,date,classification]){
  if(v!==null&&(!uuid.test(v.review_id??'')||v.id!==row.id||v.expected_amount_cents!==cents||v.original_category!==row.category||v.incurred_on!==row.incurred_on||!Number.isSafeInteger(v.revision)||v.revision<1||!Number.isFinite(Date.parse(v.recorded_at))))fail('INTERNAL','Invalid retained expense evidence');
 }
 if(original&&(original.revision!==1||original.prior_status!=='approved'||original.status!=='paid'||!isBusinessDate(original.paid_on)||original.paid_on<row.incurred_on)||date&&(!isBusinessDate(date.paid_on)||date.paid_on<row.incurred_on)||row.status!=='paid'&&(original||date)||classification&&!expenseClassificationAllowed(row.category,classification.category))fail('INTERNAL','Expense evidence does not reconcile');
 return {id:row.id,status:row.status,amount_cents:cents,incurred_on:row.incurred_on,original_category:row.category,category:classification?.category??row.category,original_paid_on:original?.paid_on??null,paid_on:date?.paid_on??original?.paid_on??null,payment_evidence_id:date?.review_id??original?.review_id??null,date_review_id:date?.review_id??null,date_revision:date?.revision??0,classification_review_id:classification?.review_id??null,classification_revision:classification?.revision??0,can_record_paid:row.status==='approved'&&row.approval_proven===true&&cents>0};
}
export function createHostedExpenseReview({pool,organizationId}={}){
 if(!uuid.test(organizationId??''))throw TypeError('Canonical organization required');
 const org=organizationId,run=createPostgresTransactionRunner({pool});
 const guard=actor=>{if(actor?.active!==true||actor.organization_id!==org||actor.role!=='owner'||!uuid.test(actor.user_id??''))fail('FORBIDDEN','Verified owner required');};
 const safe=v=>{const {review_note,actor_id,audit_id,evidence_kind,...record}=v;return record;};
 async function read({actor,limit=50}){
  guard(actor);if(!Number.isSafeInteger(limit)||limit<1||limit>100)fail('VALIDATION','Invalid limit');
  const {rows}=await pool.query(select+' ORDER BY e.incurred_on DESC,e.id DESC LIMIT $2',[org,limit]);
  return rows.map(project);
 }
 async function review({actor,id,payload,key,action}){
  guard(actor);
  if(!uuid.test(id??'')||!Object.hasOwn(actions,action)||!isReviewNote(payload?.review_note)||!Number.isSafeInteger(payload.expected_amount_cents)||payload.expected_amount_cents<0)fail('VALIDATION','Reviewed expense evidence required');
  if(action==='expense_payment_evidence'){
   if(!exact(payload,['expected_amount_cents','paid_on','already_paid','review_note'])||payload.expected_amount_cents<1||payload.already_paid!==true||!isBusinessDate(payload.paid_on))fail('VALIDATION','Already-paid invented expense evidence required');
  }else if(action==='expense_date_review'){
   if(!exact(payload,['expected_amount_cents','expected_evidence_id','paid_on','review_note'])||!expected(payload.expected_evidence_id)||!isBusinessDate(payload.paid_on))fail('VALIDATION','Reviewed historical expense payment date required');
  }else if(!exact(payload,['expected_amount_cents','expected_review_id','category','review_note'])||!expected(payload.expected_review_id)||!ordinaryExpenseCategories.includes(payload.category))fail('VALIDATION','Reviewed ordinary expense classification required');
  return run(async({query:q})=>{
   const owner=(await q('SELECT role,active FROM public.oa_team_members WHERE organization_id=$1 AND user_id=$2',[org,actor.user_id])).rows[0];
   if(owner?.active!==true||owner.role!=='owner')fail('FORBIDDEN','Owner membership changed');
   const claims=createPostgresIdempotencyAdapter({query:q});
   const claim=await claims.claimIdempotency({organization_id:org,key,kind:'expense',operation:'review',payload:{actor_id:actor.user_id,action,id,payload}});
   if(claim.replayed)return safe(claim.result);
   if(!claim.claimed)fail('CONFLICT','Review identity unavailable');
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['oa-expense-review:'+org+':'+id]);
   const row=(await q(select+' AND e.id=$2',[org,id])).rows[0];
   if(!row){
    if((await q('SELECT id FROM public.oa_expenses WHERE organization_id=$1 AND id=$2',[org,id])).rows.length)fail('CONFLICT','Expense is outside ordinary reviewed costs');
    fail('NOT_FOUND','Expense unavailable');
   }
   const current=project(row);
   if(current.amount_cents!==payload.expected_amount_cents)fail('CONFLICT','Expense amount changed');
   const clock=(await q("SELECT id,clock_timestamp() AS recorded_at,(clock_timestamp() AT TIME ZONE 'America/Los_Angeles')::date::text AS today FROM public.oa_idempotency_keys WHERE organization_id=$1 AND key=$2 AND status='pending'",[org,key])).rows[0];
   if(!uuid.test(clock?.id??'')||!isBusinessDate(clock.today))fail('INTERNAL','Review identity persistence failed');
   let change;
   if(action==='expense_payment_evidence'){
    if(!current.can_record_paid||current.payment_evidence_id!==null)fail('CONFLICT','Canonical approved unpaid expense required');
    if(!expensePaymentDateAllowed({paidOn:payload.paid_on,incurredOn:current.incurred_on,today:clock.today}))fail('CONFLICT','Expense payment date must be within the historical incurred date and today');
    change={revision:1,supersedes_id:null,prior_status:'approved',status:'paid',paid_on:payload.paid_on};
   }else if(action==='expense_date_review'){
    if(current.status!=='paid'||current.payment_evidence_id!==payload.expected_evidence_id||current.paid_on===payload.paid_on||!expensePaymentDateAllowed({paidOn:payload.paid_on,incurredOn:current.incurred_on,today:clock.today}))fail('CONFLICT','Paid expense date evidence changed, invalid or unchanged');
    change={revision:current.date_revision+1,supersedes_id:current.date_review_id,prior_evidence_id:current.payment_evidence_id,prior_paid_on:current.paid_on,paid_on:payload.paid_on};
   }else{
    if(!expenseClassificationAllowed(current.original_category,payload.category)||current.classification_review_id!==payload.expected_review_id||current.category===payload.category)fail('CONFLICT','Classification changed, is unchanged or is outside ordinary costs');
    change={revision:current.classification_revision+1,supersedes_id:current.classification_review_id,prior_category:current.category,category:payload.category};
   }
   if(!Number.isSafeInteger(change.revision)||change.revision>2147483647)fail('CONFLICT','Review revision limit reached');
   const audit=(await q("INSERT INTO public.oa_audit_events(organization_id,actor_id,entity_type,entity_id,action) VALUES($1,$2,'expense',$3,$4) RETURNING id",[org,actor.user_id,id,actions[action]])).rows[0];
   if(!uuid.test(audit?.id??''))fail('INTERNAL','Expense review audit persistence failed');
   const retained={id,review_id:clock.id,expected_amount_cents:current.amount_cents,original_category:current.original_category,incurred_on:current.incurred_on,...change,recorded_at:new Date(clock.recorded_at).toISOString(),evidence_kind:action,review_note:payload.review_note,actor_id:actor.user_id,audit_id:audit.id};
   await claims.finishIdempotency({organization_id:org,key,result:retained});
   // The original evidence, audit and canonical status change commit together. No
   // generic paid transition and no change to amount/category/incurred date.
   if(action==='expense_payment_evidence'){
    const updated=await q("UPDATE public.oa_expenses SET status='paid' WHERE organization_id=$1 AND id=$2 AND status='approved' AND amount_cents=$3 RETURNING id",[org,id,current.amount_cents]);
    if(updated.rows.length!==1)fail('CONFLICT','Expense changed or payment evidence is ineligible');
   }
   const saved=(await q(select+' AND e.id=$2',[org,id])).rows[0];
   if(!saved)fail('INTERNAL','Reviewed expense not visible');
   const reconciled=project(saved);
   if(action==='expense_classification_review'?reconciled.classification_review_id!==clock.id:reconciled.payment_evidence_id!==clock.id)fail('INTERNAL','Expense review evidence did not reconcile');
   return safe(retained);
  });
 }
 return Object.freeze({read,review});
}

// Complete bounded current-evidence projection, not the paginated register.
export async function hostedExpenseReportRows(query,organizationId){
 const {rows}=await query(select+' ORDER BY e.id LIMIT 10001',[organizationId]);
 if(rows.length>10000)fail('INTERNAL','Expense evidence exceeds review capacity');
 return rows.map(project);
}
