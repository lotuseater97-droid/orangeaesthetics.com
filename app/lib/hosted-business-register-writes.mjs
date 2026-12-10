// Canonical synthetic vendor/task commands; reuse existing transaction, audit and idempotency storage.
// No fixture account creation, financial mutation, notification or external operation.
import {BusinessError} from './business-api.mjs';
import {createPostgresTransactionRunner} from './postgres-transaction-runner.mjs';
import {createPostgresIdempotencyAdapter} from './postgres-idempotency.mjs';
import {parseBusinessLocalTime} from './business-local-time.mjs';
import {isDemoTaskTitle,isDemoVendorName,isReviewNote,taskTransitionAllowed} from './business-register-policy.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,message)=>{throw new BusinessError(code,message);};
const exact=(p,keys)=>p&&typeof p==='object'&&!Array.isArray(p)&&keys.length===Object.keys(p).length&&keys.every(k=>Object.hasOwn(p,k));
const assignee=value=>value===null||typeof value==='string'&&uuid.test(value);
export function createHostedBusinessRegisterWrites({pool,organizationId}={}){
 if(!uuid.test(organizationId??''))throw TypeError('Canonical organization required');
 const run=createPostgresTransactionRunner({pool}),org=organizationId;
 return async function execute({actor,action,id=null,payload,key}){
  if(actor?.active!==true||actor.organization_id!==org||!uuid.test(actor.user_id??'')||!['owner','manager'].includes(actor.role))fail('FORBIDDEN','Active administrative workforce required');
  if(action==='vendor_create'&&actor.role!=='owner')fail('FORBIDDEN','Owner required');
  let due=null,kind=action==='vendor_create'?'vendor':'task';
  if(action==='vendor_create'){
   if(!exact(payload,['name','review_note'])||!isDemoVendorName(payload.name)||!isReviewNote(payload.review_note))fail('VALIDATION','Reviewed invented supplier required');
  }else if(action==='task_create'){
   if(!exact(payload,['title','assignee_id','due_on'])||!isDemoTaskTitle(payload.title)||!assignee(payload.assignee_id)||payload.due_on!==null&&typeof payload.due_on!=='string')fail('VALIDATION','Invented task and valid assignee required');
   if(payload.due_on!==null){try{due=parseBusinessLocalTime(payload.due_on+'T23:59');}catch{fail('VALIDATION','Valid Pacific due date required');}}
  }else if(action==='task_change'){
   if(!uuid.test(id??'')||!exact(payload,['expected_status','to'])||!taskTransitionAllowed(payload.expected_status,payload.to,actor.role))fail('VALIDATION','Supported task transition required');
  }else if(action==='task_reassign'){
   if(!uuid.test(id??'')||!exact(payload,['expected_assigned_to','assignee_id','review_note'])||!assignee(payload.expected_assigned_to)||!assignee(payload.assignee_id)||!isReviewNote(payload.review_note))fail('VALIDATION','Reviewed active task handoff required');
  }else fail('VALIDATION','Unsupported register action');
  return run(async({query:q})=>{
   const staff=(await q('SELECT role,active FROM public.oa_team_members WHERE organization_id=$1 AND user_id=$2',[org,actor.user_id])).rows[0];
   if(staff?.active!==true||staff.role!==actor.role)fail('FORBIDDEN','Workforce membership changed');
   const claims=createPostgresIdempotencyAdapter({query:q});
   // Include the verified actor, action and exact reviewed input in the existing durable claim.
   const claim=await claims.claimIdempotency({organization_id:org,key,operation:'review',kind,payload:{actor_id:actor.user_id,action,id,payload}});
   const publicResult=value=>{const {review_note,...safe}=value;return safe;};
   if(claim.replayed===true)return publicResult(claim.result);
   if(claim.claimed!==true)fail('CONFLICT','Review identity unavailable');
   if((action==='task_create'||action==='task_reassign')&&payload.assignee_id!==null){
    const target=(await q('SELECT active,role FROM public.oa_team_members WHERE organization_id=$1 AND user_id=$2',[org,payload.assignee_id])).rows[0];
    if(target?.active!==true||!['manager','clinician','ma'].includes(target.role))fail('CONFLICT','Assignee no longer available');
   }
   let result,auditAction;
   if(action==='vendor_create'){
    await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['oa-vendor-name:'+org+':'+payload.name.toLowerCase()]);
    if((await q('SELECT 1 FROM public.oa_vendors WHERE organization_id=$1 AND lower(name)=lower($2)',[org,payload.name])).rows.length)fail('CONFLICT','Supplier name already exists');
    result=(await q('INSERT INTO public.oa_vendors(organization_id,name) VALUES($1,$2) RETURNING id,name',[org,payload.name])).rows[0];auditAction='create';
   }else if(action==='task_create'){
    result=(await q("INSERT INTO public.oa_tasks(organization_id,title,status,assigned_to,due_at) VALUES($1,$2,'open',$3,$4) RETURNING id,status,assigned_to",[org,payload.title,payload.assignee_id,due])).rows[0];auditAction='create';
   }else{
    const old=(await q('SELECT id,status,assigned_to FROM public.oa_tasks WHERE organization_id=$1 AND id=$2 FOR UPDATE',[org,id])).rows[0];
    // The write policy intentionally prevents locking completed/cancelled tasks.
    // A tenant-scoped ordinary read can classify a visible terminal record without
    // expanding its mutation privileges. Missing and foreign records stay indistinguishable.
    if(!old){
     const visible=(await q('SELECT id FROM public.oa_tasks WHERE organization_id=$1 AND id=$2',[org,id])).rows[0];
     if(visible)fail('CONFLICT','Task changed or is not open; refresh');
     fail('NOT_FOUND','Task unavailable');
    }
    if(action==='task_change'){
     if(old.status!==payload.expected_status)fail('CONFLICT','Task changed; refresh');
     result=(await q('UPDATE public.oa_tasks SET status=$3 WHERE organization_id=$1 AND id=$2 AND status=$4 RETURNING id,status,assigned_to',[org,id,payload.to,payload.expected_status])).rows[0];auditAction='transition';
    }else{
     if(!['open','in_progress'].includes(old.status)||old.assigned_to!==payload.expected_assigned_to||old.assigned_to===payload.assignee_id)fail('CONFLICT','Task assignment changed or is not open');
     result=(await q('UPDATE public.oa_tasks SET assigned_to=$3 WHERE organization_id=$1 AND id=$2 RETURNING id,status,assigned_to',[org,id,payload.assignee_id])).rows[0];
     if(result)result={...result,prior_assigned_to:old.assigned_to};auditAction='reassign';
    }
   }
   if(!result||!uuid.test(result.id??''))fail('CONFLICT','Register mutation unavailable');
   const event=(await q('INSERT INTO public.oa_audit_events(organization_id,actor_id,entity_type,entity_id,action) VALUES($1,$2,$3,$4,$5) RETURNING id',[org,actor.user_id,kind,result.id,auditAction])).rows[0];
   if(!event?.id)fail('INTERNAL','Audit persistence failed');
   const retained={...result,review_note:payload.review_note??null};
   await claims.finishIdempotency({organization_id:org,key,result:retained});
   return publicResult(retained);
  });
 };
}
