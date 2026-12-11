// Owner-reviewed canonical specialist links, retained in the existing durable action/audit store.
// No payment, receipt, payroll, expense, stock or provider mutation. Existing separate domain pools
// remain separated; the business transaction takes the existing clinic domain lock before proof reads.
import {BusinessError} from './business-api.mjs';
import {createPostgresTransactionRunner} from './postgres-transaction-runner.mjs';
import {createPostgresIdempotencyAdapter} from './postgres-idempotency.mjs';
import {createHostedRetailOperations} from './hosted-retail-operations.mjs';
import {createHostedStaffTimekeeping} from './hosted-staff-timekeeping.mjs';
import {isReviewNote,isBusinessDate} from './business-register-policy.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fingerprint=/^[a-f0-9]{64}$/;
const fail=(code,message)=>{throw new BusinessError(code,message);};
const cents=v=>{if(!Number.isSafeInteger(v)||v<0)fail('INTERNAL','Invalid specialist cents');return v;};
const sum=rows=>rows.reduce((n,v)=>cents(n+cents(v)),0);
const exact=(p,keys)=>p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).length===keys.length&&keys.every(k=>Object.hasOwn(p,k));
const actions={supplier_match:'reviewed_supplier_match',supplier_release:'reviewed_supplier_release',payroll_match:'reviewed_payroll_match'};
const week=v=>isBusinessDate(v)&&v>='2000-01-01'&&v<='2099-12-31'&&new Date(v+'T00:00:00Z').getUTCDay()===1;
const validIds=a=>Array.isArray(a)&&a.length>=1&&a.length<=30&&a.every(v=>uuid.test(v??''))&&new Set(a).size===a.length;
const categories=['skincare_inventory','iv_inventory','gross_payroll','employer_payroll_cost'];
const suitable=(e,c)=>!!e&&e.category===c&&['approved','paid'].includes(e.status)&&e.amount_cents>0;
const safe=v=>{const {audit_id,actor_id,review_note,evidence_kind,...rest}=v;return rest;};
export function createHostedSpecialistMatches({pool,retailPool,timePool,organizationId:org,now=Date.now}){
 if(!uuid.test(org??'')||!retailPool||!timePool||new Set([pool,retailPool,timePool]).size!==3)throw TypeError('Separate existing specialist domain pools required');
 const tx=createPostgresTransactionRunner({pool}),readTx=createPostgresTransactionRunner({pool,repeatableRead:true});
 const retail=createHostedRetailOperations({pool:retailPool,organizationId:org}),workforce=createHostedStaffTimekeeping({pool:timePool,organizationId:org,now});
 const owner=async(q,actor)=>{
  if(actor?.active!==true||actor.role!=='owner'||actor.organization_id!==org||!uuid.test(actor.user_id??''))fail('FORBIDDEN','Verified owner required');
  const v=(await q('SELECT role,active FROM public.oa_team_members WHERE organization_id=$1 AND user_id=$2',[org,actor.user_id])).rows[0];
  if(v?.active!==true||v.role!=='owner')fail('FORBIDDEN','Owner access changed');
 };
 const evidenceActor=actor=>({...actor,mfaVerified:true}); // Only MFA-verified hosted business sessions reach this service.
 async function evidence(q){
  const expenses=(await q("SELECT id,category,status,amount_cents,vendor_id,incurred_on::text AS incurred_on FROM public.oa_expenses WHERE organization_id=$1 AND category=ANY($2::text[]) AND status IN ('approved','paid') ORDER BY incurred_on DESC,id LIMIT 10001",[org,categories])).rows.map(e=>({...e,amount_cents:cents(Number(e.amount_cents))}));
  const rows=(await q(`SELECT k.id,k.result_ref,k.result_json AS v,a.id AS audit_id,a.action,a.actor_id,a.entity_id
   FROM public.oa_idempotency_keys k LEFT JOIN public.oa_audit_events a ON a.organization_id=k.organization_id AND a.id::text=k.result_json->>'audit_id'
   WHERE k.organization_id=$1 AND k.status='committed' AND k.result_json->>'evidence_kind'=ANY($2::text[])
   ORDER BY (k.result_json->>'revision')::int,k.id LIMIT 100001`,[org,Object.keys(actions)])).rows;
  if(expenses.length>10000||rows.length>100000)fail('CONFLICT','Complete specialist evidence review required');
  const supplier=new Map(),payroll=new Map(),usedPayroll=new Map(),usedReceipts=new Map();
  for(const row of rows){
   const v=row.v,k=v.evidence_kind,pay=k==='payroll_match',map=pay?payroll:supplier,target=pay?v.week_start:v.id,prior=map.get(target);
   if(!uuid.test(v.id??'')||row.result_ref!==v.id||v.review_id!==row.id||v.audit_id!==row.audit_id||row.entity_id!==v.id||row.actor_id!==v.actor_id||row.action!==actions[k]||!isReviewNote(v.review_note)||!Number.isFinite(Date.parse(v.recorded_at))||v.revision!==(prior?.revision??0)+1||v.supersedes_id!==(prior?.review_id??null)||!Number.isSafeInteger(v.matched_cents)||v.matched_cents<1)fail('INTERNAL','Invalid retained specialist review');
   if(pay){
    if(!week(target)||!fingerprint.test(v.approval_digest??'')||usedPayroll.has(v.id)&&usedPayroll.get(v.id)!==target)fail('INTERNAL','Conflicting payroll attribution');
    usedPayroll.set(v.id,target);
   }else{
    if(!validIds(v.receipt_ids)||!uuid.test(v.vendor_id??''))fail('INTERNAL','Invalid retained supplier review');
    if(k==='supplier_release'){
     if(prior?.evidence_kind!=='supplier_match'||v.matched_cents!==prior.matched_cents||v.vendor_id!==prior.vendor_id||JSON.stringify(v.receipt_ids)!==JSON.stringify(prior.receipt_ids))fail('INTERNAL','Invalid supplier release');
    }else if(prior?.evidence_kind==='supplier_match')fail('INTERNAL','Duplicate supplier attribution');
   }
   map.set(target,v);
  }
  // Revision numbers are local to each expense. Build the active cross-expense index
  // only after replaying all chains, so a retained release can precede reassignment.
  for(const [target,v] of supplier)if(v.evidence_kind==='supplier_match')for(const id of v.receipt_ids){if(usedReceipts.has(id))fail('INTERNAL','Duplicate active receipt attribution');usedReceipts.set(id,target);}
  return {expenses,supplier,payroll,usedPayroll,usedReceipts};
 }
 const supplierCurrent=(v,expenses,receipts)=>{
  const e=expenses.find(e=>e.id===v.id),rr=v.receipt_ids.map(id=>receipts.find(r=>r.id===id));
  return suitable(e,'skincare_inventory')&&e.vendor_id===v.vendor_id&&e.amount_cents===v.matched_cents&&rr.every(r=>r&&r.amount_cents!==null)&&sum(rr.map(r=>r.amount_cents))===v.matched_cents;
 };
 async function read(actor){
  const snapshot=await readTx(async({query:q})=>{await q('SET TRANSACTION READ ONLY');await owner(q,actor);return evidence(q);});
  const {expenses,supplier,payroll}=snapshot;
  const [receipts,preparations]=await Promise.all([retail.receiptEvidence(evidenceActor(actor)),workforce.matchPreparations(evidenceActor(actor),[...payroll.keys()])]);
  const supplierMatches=[...supplier.values()].map(v=>({...safe(v),active:v.evidence_kind==='supplier_match',current:v.evidence_kind==='supplier_match'&&supplierCurrent(v,expenses,receipts)}));
  const payrollMatches=[...payroll.values()].map(v=>{
   const e=expenses.find(e=>e.id===v.id),p=preparations.find(p=>p.week_start===v.week_start);
   return {...safe(v),current:suitable(e,'gross_payroll')&&e.amount_cents===v.matched_cents&&p?.approval_digest===v.approval_digest&&p.gross_preparation_cents===v.matched_cents};
  });
  const matchedSup=new Set(supplierMatches.filter(v=>v.current).map(v=>v.id)),matchedReceipts=new Set(supplierMatches.filter(v=>v.current).flatMap(v=>v.receipt_ids)),matchedPay=new Set(payrollMatches.filter(v=>v.current).map(v=>v.id));
  const totals=(cat,matched=new Set())=>sum(expenses.filter(e=>e.category===cat&&!matched.has(e.id)).map(e=>e.amount_cents));
  return {supplier:{match_available:true,matched_supplier_expense_cents:sum(supplierMatches.filter(v=>v.current).map(v=>v.matched_cents)),matched_receipt_cents:sum(receipts.filter(r=>matchedReceipts.has(r.id)).map(r=>r.amount_cents)),
   unmatched_known_receipt_cents:sum(receipts.filter(r=>r.amount_cents!==null&&!matchedReceipts.has(r.id)).map(r=>r.amount_cents)),unknown_receipt_units:sum(receipts.filter(r=>r.amount_cents===null).map(r=>r.quantity)),unmatched_inventory_expense_cents:totals('skincare_inventory',matchedSup),unmatched_iv_inventory_expense_cents:totals('iv_inventory'),stale_match_count:supplierMatches.filter(v=>v.active&&!v.current).length,
   records:supplierMatches.slice(0,100),receipts:receipts.filter(r=>!snapshot.usedReceipts.has(r.id)).slice(0,100),expenses:expenses.filter(e=>e.category==='skincare_inventory'&&e.vendor_id&&!snapshot.supplier.get(e.id)?.receipt_ids?.some(id=>snapshot.usedReceipts.get(id)===e.id)).slice(0,100),complete:supplierMatches.length<=100&&receipts.length<=100&&expenses.length<=100,
   basis:'Current owner-reviewed exact receipt cost to supplier expense links. Canonical receipts have no independent vendor field; the owner reviews supplier provenance. Purchases are not a second deduction from FIFO cost.'},
   payroll:{match_available:true,matched_gross_cents:sum(payrollMatches.filter(v=>v.current).map(v=>v.matched_cents)),unmatched_gross_expense_cents:totals('gross_payroll',matchedPay),unmatched_employer_expense_cents:totals('employer_payroll_cost'),stale_match_count:payrollMatches.filter(v=>!v.current).length,records:payrollMatches.slice(0,100),expenses:expenses.filter(e=>e.category==='gross_payroll').slice(0,100),complete:payrollMatches.length<=100&&expenses.length<=100,
   basis:'Current exact gross expense to complete approved weekly preparation links. Superseded or stale approvals do not count as matched; no paid payroll, employer cost or second deduction inferred.'}};
 }
 async function review({actor,id,payload,key,action}){
  if(!Object.hasOwn(actions,action)||!uuid.test(id??'')||!isReviewNote(payload?.review_note))fail('VALIDATION','Reviewed specialist evidence required');
  if(action==='supplier_match'){
   if(!exact(payload,['receipt_ids','review_note'])||!validIds(payload.receipt_ids))fail('VALIDATION','Select unique known stock receipts');
   payload={...payload,receipt_ids:[...payload.receipt_ids].sort()};
  }else if(action==='supplier_release'){
   if(!exact(payload,['expected_match_id','review_note'])||!uuid.test(payload.expected_match_id??''))fail('VALIDATION','Current reviewed supplier match required');
  }else if(!exact(payload,['week_start','expected_match_id','expected_approval_digest','review_note'])||!week(payload.week_start)||!(payload.expected_match_id===null||uuid.test(payload.expected_match_id??''))||!fingerprint.test(payload.expected_approval_digest??''))fail('VALIDATION','Reviewed complete payroll preparation required');
  return tx(async({query:q})=>{
   await owner(q,actor);
   const claimStore=createPostgresIdempotencyAdapter({query:q});
   const claim=await claimStore.claimIdempotency({organization_id:org,key,kind:'expense',operation:'review',payload:{actor_id:actor.user_id,action,id,payload}});
   if(claim.replayed)return safe(claim.result);
   if(!claim.claimed)fail('CONFLICT','Review identity unavailable');
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['oa-specialist-match:'+org]);
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[action==='payroll_match'?'oa-hosted-time-clinic:'+org:'oa-hosted-retail:'+org]);
   const snapshot=await evidence(q),e=snapshot.expenses.find(e=>e.id===id);
   const prior=action==='payroll_match'?snapshot.payroll.get(payload.week_start):snapshot.supplier.get(id);
   let data;
   if(action==='payroll_match'){
    const [p]=await workforce.matchPreparations(evidenceActor(actor),[payload.week_start]);
    if(!suitable(e,'gross_payroll')||p?.approval_digest!==payload.expected_approval_digest||p.gross_preparation_cents!==e.amount_cents||(prior?.review_id??null)!==payload.expected_match_id||prior?.id===id&&prior.approval_digest===p.approval_digest||snapshot.usedPayroll.has(id)&&snapshot.usedPayroll.get(id)!==payload.week_start)fail('CONFLICT','Current complete weekly approval and exact unallocated gross expense required');
    data={week_start:payload.week_start,approval_digest:p.approval_digest,matched_cents:e.amount_cents};
   }else{
    if(!suitable(e,'skincare_inventory')||!uuid.test(e.vendor_id??''))fail('CONFLICT','Approved named supplier expense required');
    if(action==='supplier_release'){
     if(prior?.evidence_kind!=='supplier_match'||prior.review_id!==payload.expected_match_id)fail('CONFLICT','Supplier match changed');
     data={receipt_ids:prior.receipt_ids,vendor_id:prior.vendor_id,matched_cents:prior.matched_cents};
    }else{
     if(prior?.evidence_kind==='supplier_match'||payload.receipt_ids.some(id=>snapshot.usedReceipts.has(id)))fail('CONFLICT','Supplier expense or receipt already matched');
     const all=await retail.receiptEvidence(evidenceActor(actor)),rr=payload.receipt_ids.map(id=>all.find(r=>r.id===id));
     if(rr.some(r=>!r||r.amount_cents===null)||sum(rr.map(r=>r.amount_cents))!==e.amount_cents)fail('CONFLICT','Exact known stock receipt costs required');
     data={receipt_ids:payload.receipt_ids,vendor_id:e.vendor_id,matched_cents:e.amount_cents};
    }
   }
   const row=(await q("SELECT id,clock_timestamp() AS recorded_at FROM public.oa_idempotency_keys WHERE organization_id=$1 AND key=$2 AND status='pending'",[org,key])).rows[0];
   const audit=(await q("INSERT INTO public.oa_audit_events(organization_id,actor_id,entity_type,entity_id,action) VALUES($1,$2,'expense',$3,$4) RETURNING id",[org,actor.user_id,id,actions[action]])).rows[0];
   const revision=(prior?.revision??0)+1;
   if(!uuid.test(row?.id??'')||!uuid.test(audit?.id??'')||revision>2147483647)fail('INTERNAL','Specialist review persistence failed');
   const retained={id,review_id:row.id,revision,supersedes_id:prior?.review_id??null,...data,actor_id:actor.user_id,audit_id:audit.id,evidence_kind:action,review_note:payload.review_note,recorded_at:new Date(row.recorded_at).toISOString()};
   await claimStore.finishIdempotency({organization_id:org,key,result:retained});
   return safe(retained);
  });
 }
 return Object.freeze({read,review});
}
