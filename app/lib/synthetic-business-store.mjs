// Synthetic, in-memory adapter only. Never connect this store to actual records.
// Reuse existing transaction/read contracts; no Stripe, database, or network I/O.
import {randomUUID} from 'node:crypto';
import {BusinessError} from './business-api.mjs';
import {fingerprintOperation,evaluateIdempotencyRecord} from './idempotency-fingerprint.mjs';
import {summarizeMoney} from './owner-metrics.mjs';

const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
export const syntheticIds=Object.freeze({
 org:uuid(1),otherOrg:uuid(2),owner:uuid(3),manager:uuid(4),clinician:uuid(5),
 ma:uuid(6),member:uuid(7),otherOwner:uuid(8),otherMember:uuid(9),
 vendor:uuid(10),otherVendor:uuid(11)
});
const i=syntheticIds;
const staff=Object.freeze([
 {user_id:i.owner,organization_id:i.org,role:'owner',active:true},
 {user_id:i.manager,organization_id:i.org,role:'manager',active:true},
 {user_id:i.clinician,organization_id:i.org,role:'clinician',active:true},
 {user_id:i.ma,organization_id:i.org,role:'ma',active:true},
 {user_id:i.otherOwner,organization_id:i.otherOrg,role:'owner',active:true}
]);
const members=Object.freeze([
 {user_id:i.member,organization_id:i.org,active:true},
 {user_id:i.otherMember,organization_id:i.otherOrg,active:true}
]);
const categories=new Set(['supplies','rent','utilities','marketing','insurance','equipment','professional_services','software','other']);
const dateValid=value=>{
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const time=Date.parse(value+'T00:00:00Z');
 return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===value;
};
const seeds=()=>{
 const a=i.org,b=i.otherOrg;
 const rec=(org,n,values)=>({id:uuid(n),organization_id:org,...values});
 return {
  appointments:[
   rec(a,21,{assigned_to:i.clinician,requested_at:'2026-12-03T18:00:00Z',service_code:'synthetic_consultation',status:'requested'}),
   rec(a,22,{assigned_to:i.ma,requested_at:'2026-12-03T19:00:00Z',service_code:'synthetic_service',status:'under_review'}),
   rec(b,23,{assigned_to:i.otherOwner,requested_at:'2026-12-03T20:00:00Z',service_code:'synthetic_service',status:'requested'})],
  tasks:[rec(a,31,{assigned_to:i.clinician,title:'Synthetic preparation task',status:'open',due_at:'2026-12-04T01:00:00Z'}),rec(b,32,{assigned_to:i.otherOwner,title:'Other synthetic organization task',status:'open',due_at:null})],
  inventory:[rec(a,41,{sku:'DEMO-SUPPLY-A',description:'Synthetic supply',reorder_threshold:5,on_hand:3}),rec(b,42,{sku:'DEMO-SUPPLY-B',description:'Other synthetic supply',reorder_threshold:5,on_hand:12})],
  invoices:[rec(a,51,{status:'issued',currency:'USD',total_cents:25000,balance_cents:25000}),rec(b,52,{status:'issued',currency:'USD',total_cents:90000,balance_cents:90000})],
  expenses:[rec(a,61,{vendor_id:i.vendor,category:'supplies',amount_cents:6500,incurred_on:'2026-12-01',status:'paid'}),rec(b,62,{vendor_id:i.otherVendor,category:'rent',amount_cents:75000,incurred_on:'2026-12-01',status:'paid'})],
  payments:[rec(a,71,{amount_cents:12000,status:'succeeded',method:'cash'}),rec(b,72,{amount_cents:30000,status:'succeeded',method:'cash'})],
  vendors:[rec(a,10,{label:'Synthetic vendor A'}),rec(b,11,{label:'Synthetic vendor B'})],audit:[],idempotency:{}
 };
};
export function createSyntheticBusinessStore(){
 let state=seeds(),tail=Promise.resolve();
 const clone=x=>structuredClone(x);
 const findStaff=async ({user_id,organization_id})=>clone(staff.find(x=>x.user_id===user_id&&x.organization_id===organization_id)??null);
 const findMember=async ({user_id,organization_id})=>clone(members.find(x=>x.user_id===user_id&&x.organization_id===organization_id)??null);
 const scoped=(rows,organization_id)=>rows.filter(x=>x.organization_id===organization_id);
 const listRecords=async ({organization_id,collection,limit,actor_id,role})=>{
  if(!['appointments','tasks','inventory','invoices','expenses'].includes(collection))throw new BusinessError('VALIDATION','Unsupported collection');
  let rows=scoped(state[collection],organization_id);
  if(['appointments','tasks'].includes(collection)&&['clinician','ma'].includes(role))rows=rows.filter(x=>x.assigned_to===actor_id);
  return clone(rows.slice(0,limit));
 };
 // Read the entire tenant snapshot, not one page. This is illustrative cash accounting,
 // not a production profit report, actual financial data, tax or payroll calculation.
 const overview=async organization_id=>{
  const rows=k=>scoped(state[k],organization_id);
  const expenses=rows('expenses'),invoices=rows('invoices'),payments=rows('payments');
  const money=summarizeMoney({charges:payments.filter(x=>x.status==='succeeded'),refunds:payments.filter(x=>x.status==='refunded'),expenses:expenses.filter(x=>x.status==='paid')});
  const sum=x=>x.reduce((n,r)=>{const s=n+r.balance_cents;if(!Number.isSafeInteger(s)||s<0)throw Error('Invalid total');return s;},0);
  return {...money,receivables_cents:sum(invoices.filter(x=>!['draft','void'].includes(x.status))),
   pending_appointment_requests:rows('appointments').filter(x=>x.status==='requested').length,
   open_tasks:rows('tasks').filter(x=>['open','in_progress'].includes(x.status)).length,
   low_stock_count:rows('inventory').filter(x=>x.on_hand<=x.reorder_threshold).length,
   draft_expenses:expenses.filter(x=>x.status==='draft').length,submitted_expenses:expenses.filter(x=>x.status==='submitted').length,
   accounting_basis:'synthetic cash records; not profit or actual business data'};
 };
 const listAudit=async (organization_id,limit)=>clone(scoped(state.audit,organization_id).slice(-limit).reverse());
 const expenseOptions=async organization_id=>({categories:[...categories],vendors:scoped(state.vendors,organization_id).map(({id,label})=>({id,label}))});
 // Serialized copy-on-write transactions model atomicity for development only.
 // Real ACID, concurrent multi-process locking and durable receipts are Neon work.
 const withTransaction=callback=>{
  const run=tail.then(async ()=>{
   const next=clone(state), key=(org,k)=>org+':'+k;
   const tx={
    async claimIdempotency(args){
     const k=key(args.organization_id,args.key),fp=fingerprintOperation(args);
     const result=evaluateIdempotencyRecord({existing:next.idempotency[k]??null,expectedFingerprint:fp});
     if(result.claimed)next.idempotency[k]={fingerprint:fp,status:'pending'};
     return clone(result);
    },
    async finishIdempotency({organization_id,key:k,result}){
     const entry=next.idempotency[key(organization_id,k)];
     if(!entry||entry.status!=='pending')throw Error('Missing idempotency claim');
     entry.status='committed';entry.result=clone(result);
    },
    async create(p){
     if(p.kind!=='expense'||p.operation!=='create')throw new BusinessError('VALIDATION','Only synthetic expense draft creation is supported');
     const d=p.data,org=p.identity.organization_id;
     if(!categories.has(d.category)||!Number.isSafeInteger(d.amount_cents)||d.amount_cents<=0||d.amount_cents>10000000||!dateValid(d.incurred_on)||
        !next.vendors.some(v=>v.id===d.vendor_id&&v.organization_id===org)||Object.keys(d).some(k=>!['vendor_id','category','amount_cents','incurred_on'].includes(k)))throw new BusinessError('VALIDATION','Invalid synthetic expense');
     const r={id:randomUUID(),organization_id:org,...d,status:'draft'};
     next.expenses.push(r);return {id:r.id,organization_id:org,status:r.status};
    },
    async getForUpdate({kind,id,organization_id}){
     if(kind!=='expense')throw new BusinessError('VALIDATION','Unsupported transition');
     return clone(next.expenses.find(x=>x.id===id&&x.organization_id===organization_id)??null);
    },
    async transition(p){
     if(p.kind!=='expense'||!['submitted','approved','rejected'].includes(p.to))throw new BusinessError('FORBIDDEN','Only draft review is supported');
     const r=next.expenses.find(x=>x.id===p.record_id&&x.organization_id===p.identity.organization_id);
     if(!r||r.status!==p.from)throw new BusinessError('CONFLICT','Stale record');
     r.status=p.to;return {id:r.id,organization_id:r.organization_id,status:r.status};
    },
    async audit(event){
     if(event.kind!=='expense'||!staff.some(x=>x.user_id===event.actor_id&&x.organization_id===event.organization_id&&x.role==='owner'))throw Error('Invalid synthetic audit actor');
     next.audit.push({id:randomUUID(),...clone(event),occurred_at:new Date().toISOString()});
    }
   };
   const result=await callback(tx);
   if(Object.values(next.idempotency).some(x=>x.status!=='committed'))throw Error('Unfinished idempotency claim');
   state=next;return clone(result);
  });
  tail=run.catch(()=>{});return run;
 };
 return Object.freeze({mode:'synthetic',findStaff,findMember,listRecords,overview,listAudit,expenseOptions,withTransaction});
}
