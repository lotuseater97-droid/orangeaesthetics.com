// Persistent disposable operational registers and reviewed non-merchant accounting actions.
import {createHash} from 'node:crypto';
import {localSupplierCoverage} from './local-supplier-coverage.mjs';
import {isDisposablePostgres} from './local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from '../lib/postgres-transaction-runner.mjs';
import {createPostgresInvoiceCreateAdapter} from '../lib/postgres-invoice-creates.mjs';
import {createPostgresPaymentReconciliation} from '../lib/postgres-payment-reconciliation.mjs';
import {buildOwnerReadQuery} from '../lib/owner-read-sql.mjs';
import {requireActor,BusinessError} from '../lib/business-api.mjs';
import {syntheticIds as ids} from '../lib/synthetic-business-store.mjs';
import {parseBusinessLocalTime} from '../lib/business-local-time.mjs';
const org=ids.org,uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,message)=>{throw new BusinessError(code,message);};
const staff=['owner','manager','clinician','ma'];
const guard=(a,roles=staff)=>{if(a?.organization_id!==org||a.active!==true||a.mfaVerified!==true||!roles.includes(a.role)||a.user_id!==ids[a.role])fail('FORBIDDEN','Verified fixture workforce required');};
const note=v=>typeof v==='string'&&v.trim().length>0&&v.length<=240;
const number=v=>{const n=Number(v);if(!Number.isSafeInteger(n)||n<0)fail('INTERNAL','Invalid recorded quantity or money');return n;};
const dueDate=v=>{if(v===null)return null;try{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))throw Error();return parseBusinessLocalTime(v+'T23:59');}catch{fail('VALIDATION','Valid Pacific due date required');}};
const paymentMethods=['cash','check','other'];
const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
const bounded=(rows,limit)=>({records:rows.slice(0,limit),complete:rows.length<=limit,persistent:true,mode:'synthetic_test'});
export function createLocalBusinessRegisters({db,now=()=>Date.now()}={}){
 if(!isDisposablePostgres(db)||typeof now!=='function')throw TypeError('Disposable business registers required');
 const tx=createPostgresTransactionRunner({pool:db.pool}),stamp=()=>new Date(now()).toISOString();
 async function action(actor,kind,payload,roles,work){
  guard(actor,roles);
  if(!uuid.test(payload?.request_id??''))fail('VALIDATION','Valid action identity required');
  const request=payload.request_id,fp=createHash('sha256').update(JSON.stringify(stable([kind,actor.user_id,payload]))).digest('hex');
  return tx(async({query:q})=>{
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['oa-business-record:'+request]);
   const old=(await q('SELECT fingerprint,result FROM oa_private.fixture_business_record_actions WHERE request_id=$1 AND organization_id=$2',[request,org])).rows[0];
   if(old){if(old.fingerprint!==fp)fail('CONFLICT','Action identity mismatch');return old.result;}
   await q("INSERT INTO public.oa_organizations(id,name) VALUES($1,'Member demo organization') ON CONFLICT(id) DO NOTHING",[org]);
   const at=stamp(),result=await work(q,at);
   await q('INSERT INTO oa_private.fixture_business_record_actions(request_id,organization_id,actor_id,kind,fingerprint,result,evidence,recorded_at) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8)',[request,org,actor.user_id,kind,fp,JSON.stringify(result),JSON.stringify(payload),at]);
   return result;
  });
 }
 const invoiceSql=`SELECT i.id,i.status,i.currency,i.total_cents,i.balance_cents,i.due_at,i.created_at,
 l.membership_id,l.purchase_id,l.payment_id,
 COALESCE((SELECT r.amount_cents FROM oa_private.fixture_membership_refunds r WHERE r.checkout_id=l.membership_id),
 (SELECT sum(r.amount_cents) FROM oa_private.fixture_membership_incremental_refunds r WHERE r.checkout_id=l.membership_id),
 (SELECT sum(r.amount_cents) FROM oa_private.fixture_test_purchase_refunds r WHERE r.purchase_id=l.purchase_id),0) AS commerce_refunded_cents,
 COALESCE((SELECT sum(p.amount_cents) FROM public.oa_payments p WHERE p.organization_id=i.organization_id AND p.invoice_id=i.id AND p.status='succeeded'),0) AS succeeded_cents,
 COALESCE((SELECT sum(p.amount_cents) FROM public.oa_payments p WHERE p.organization_id=i.organization_id AND p.invoice_id=i.id AND p.status='refunded'),0) AS refunded_status_cents,
 (SELECT count(*) FROM public.oa_payments p WHERE p.organization_id=i.organization_id AND p.invoice_id=i.id) AS payment_count
 FROM public.oa_invoices i LEFT JOIN oa_private.fixture_commerce_invoice_links l ON l.invoice_id=i.id AND l.organization_id=i.organization_id`;
 function invoice(row){
  const total=number(row.total_cents),balance=number(row.balance_cents),succeeded=number(row.succeeded_cents),refunded=number(row.refunded_status_cents),linked=!!row.payment_id;
  const refunds=number(row.commerce_refunded_cents);
  const discrep=linked?(balance!==0||refunds>total||succeeded+refunded!==total||refunded>0&&refunds!==total):refunded>0||row.status!=='void'&&total-succeeded!==balance||row.status==='paid'&&balance!==0;
  return {id:row.id,status:row.status,currency:row.currency,total_cents:total,balance_cents:balance,due_at:row.due_at,created_at:row.created_at,source:linked?(row.membership_id?'membership':'purchase'):'manual_record',commerce_linked:linked,
   gross_recorded_cents:linked?succeeded+refunded:succeeded,refunded_cents:linked?refunds:null,refund_history_ambiguous:!linked&&refunded>0,payment_count:number(row.payment_count),reconciliation_required:discrep,
   overdue:['issued','partially_paid'].includes(row.status)&&row.due_at!==null&&Date.parse(row.due_at)<now(),
   can_issue:!linked&&row.status==='draft'&&!discrep&&succeeded===0,can_void:!linked&&['draft','issued'].includes(row.status)&&!discrep&&succeeded===0,
   can_record_receipt:!linked&&!discrep&&['issued','partially_paid'].includes(row.status)&&balance>0};
 }
 async function list(actor,{collection,limit=50}={}){
  guard(actor);if(!Number.isSafeInteger(limit)||limit<1||limit>100)fail('VALIDATION','Invalid record limit');
  const size=limit+1;
  if(['invoices','payments'].includes(collection)){
   guard(actor,['owner']);
   if(collection==='invoices'){const rows=(await db.query(invoiceSql+' WHERE i.organization_id=$1 ORDER BY i.created_at DESC,i.id LIMIT $2',[org,size])).rows;return bounded(rows.map(invoice),limit);}
   const rows=(await db.query(`SELECT p.id,p.invoice_id,p.status,p.method,p.amount_cents,p.created_at,p.deposited_at,l.membership_id,l.purchase_id,
    COALESCE((SELECT r.amount_cents FROM oa_private.fixture_membership_refunds r WHERE r.checkout_id=l.membership_id),(SELECT sum(r.amount_cents) FROM oa_private.fixture_membership_incremental_refunds r WHERE r.checkout_id=l.membership_id),(SELECT sum(r.amount_cents) FROM oa_private.fixture_test_purchase_refunds r WHERE r.purchase_id=l.purchase_id),0) AS commerce_refunded_cents,
    a.recorded_at AS reviewed_at
    FROM public.oa_payments p LEFT JOIN oa_private.fixture_commerce_invoice_links l ON l.organization_id=p.organization_id AND l.payment_id=p.id
    LEFT JOIN oa_private.fixture_business_record_actions a ON a.organization_id=p.organization_id AND a.request_id=p.id AND a.kind='invoice_receipt'
    WHERE p.organization_id=$1 ORDER BY p.created_at DESC,p.id LIMIT $2`,[org,size])).rows;
   return bounded(rows.map(r=>({id:r.id,invoice_id:r.invoice_id,status:r.status,method:r.method,amount_cents:number(r.amount_cents),created_at:r.created_at,deposited_at:r.deposited_at,source:r.membership_id?'membership':r.purchase_id?'purchase':'manual_record',refund_cents:r.membership_id||r.purchase_id?number(r.commerce_refunded_cents):null,reviewed_at:r.reviewed_at})),limit);
  }
  if(collection==='inventory'){
   requireActor(actor,'inventory.read');
   const rows=(await db.query(`SELECT i.id,i.sku,i.description,i.reorder_threshold,
    COALESCE((SELECT sum(m.quantity_delta) FROM public.oa_inventory_movements m WHERE m.organization_id=i.organization_id AND m.item_id=i.id),0) AS on_hand,
    COALESCE((SELECT sum(r.quantity) FROM oa_private.fixture_retail_reservations r JOIN oa_private.fixture_member_test_purchases p ON p.id=r.purchase_id WHERE r.organization_id=i.organization_id AND r.item_id=i.id AND r.movement_id IS NULL AND (p.state='paid' OR (p.state='pending' AND p.expires_at>$3))),0) AS reserved
    FROM public.oa_inventory_items i WHERE i.organization_id=$1 ORDER BY i.sku,i.id LIMIT $2`,[org,size,stamp()])).rows;
   return bounded(rows.map(r=>{const on_hand=number(r.on_hand),reserved=number(r.reserved);return {id:r.id,sku:r.sku,description:r.description,reorder_threshold:r.reorder_threshold,on_hand,reserved,available:on_hand-reserved,discrepancy:reserved>on_hand};}),limit);
  }
  if(!['tasks','appointments'].includes(collection))fail('VALIDATION','Unsupported register');
  requireActor(actor,collection==='tasks'?'tasks.read':'appointments.read');
  // Existing parameterized read plan preserves clinician/MA assignment filtering.
  const plan=buildOwnerReadQuery({organization_id:org,actor_id:actor.user_id,role:actor.role,collection,limit:Math.min(size,100)});
  const rows=(await db.query(plan.text,plan.values)).rows;
  const response=bounded(rows.map(({organization_id,...r})=>r),limit);
  if(limit===100&&rows.length===100)response.complete=false;
  return response;
 }
 async function taskCreate(actor,p){
  guard(actor,['owner','manager']);
  if(typeof p.title!=='string'||!/^Demo: [A-Za-z0-9][A-Za-z0-9 ._/-]{0,119}$/.test(p.title)||![null,...staff.filter(r=>r!=='owner')].includes(p.assignee)||p.due_on!==null&&typeof p.due_on!=='string')fail('VALIDATION','Invented task title (Demo: ...) and fixture assignee required');
  const due=dueDate(p.due_on);
  return action(actor,'task_create',p,['owner','manager'],async(q,at)=>{
   const row=(await q("INSERT INTO public.oa_tasks(organization_id,title,status,assigned_to,due_at,created_at) VALUES($1,$2,'open',$3,$4,$5) RETURNING id,status",[org,p.title,p.assignee===null?null:ids[p.assignee],due,at])).rows[0];return row;
  });
 }
 async function taskChange(actor,p){
  guard(actor,['owner','manager','clinician']);
  const next={open:['in_progress','done','cancelled'],in_progress:['open','done','cancelled'],done:[],cancelled:[]};
  if(!uuid.test(p.id??'')||!Object.hasOwn(next,p.expected_status)||!next[p.expected_status].includes(p.to)||actor.role==='clinician'&&p.to==='cancelled')fail('VALIDATION','Supported task transition required');
  return action(actor,'task_change',p,['owner','manager','clinician'],async(q)=>{
   const row=(await q('SELECT id,status,assigned_to FROM public.oa_tasks WHERE organization_id=$1 AND id=$2 FOR UPDATE',[org,p.id])).rows[0];
   if(!row||actor.role==='clinician'&&row.assigned_to!==actor.user_id)fail('NOT_FOUND','Assigned task unavailable');
   if(row.status!==p.expected_status)fail('CONFLICT','Task changed; refresh');
   await q('UPDATE public.oa_tasks SET status=$3 WHERE organization_id=$1 AND id=$2',[org,p.id,p.to]);return {id:p.id,status:p.to};
  });
 }
 async function invoiceOptions(actor){
  guard(actor,['owner']);
  const accounts=(await db.query('SELECT id,username FROM oa_private.fixture_member_accounts ORDER BY username LIMIT 100')).rows;
  return {accounts,price:{code:'fixture_admin_rehearsal',label:'Invented administrative charge',unit_price_cents:5000},mode:'synthetic_test'};
 }
 async function invoiceCreate(actor,p){
  guard(actor,['owner']);
  if(!uuid.test(p.member_id??'')||!Number.isSafeInteger(p.quantity)||p.quantity<1||p.quantity>10||p.reviewed!==true||!note(p.review_note))fail('VALIDATION','Reviewed invented invoice draft required');
  const due=dueDate(p.due_on);
  return action(actor,'invoice_create',p,['owner'],async(q,at)=>{
   const account=(await q('SELECT id,username FROM oa_private.fixture_member_accounts WHERE id=$1 FOR UPDATE',[p.member_id])).rows[0];
   if(!account)fail('NOT_FOUND','Synthetic account unavailable');
   let c=(await q('SELECT contact_id FROM oa_private.fixture_member_contacts WHERE organization_id=$1 AND member_id=$2',[org,account.id])).rows[0];
   if(!c){const row=(await q('INSERT INTO public.oa_contacts(organization_id,display_name,created_at) VALUES($1,$2,$3) RETURNING id',[org,account.username,at])).rows[0];c={contact_id:row.id};await q('INSERT INTO oa_private.fixture_member_contacts(member_id,organization_id,contact_id) VALUES($1,$2,$3)',[account.id,org,c.contact_id]);}
   await q("INSERT INTO public.oa_service_prices(organization_id,code,description,unit_price_cents) VALUES($1,'fixture_admin_rehearsal','Invented administrative charge',5000) ON CONFLICT(organization_id,code) DO NOTHING",[org]);
   const result=await createPostgresInvoiceCreateAdapter({query:q}).createInvoice({operation:'create',kind:'invoice',identity:{organization_id:org},data:{customer_id:c.contact_id,currency:'USD',line_items:[{code:'fixture_admin_rehearsal',quantity:p.quantity}],due_on:null}});
   await q('UPDATE public.oa_invoices SET created_at=$3,due_at=$4 WHERE organization_id=$1 AND id=$2',[org,result.id,at,due]);return {...result,mode:'synthetic_test'};
  });
 }
 async function lockedManualInvoice(q,id){
  const row=(await q('SELECT id,status,total_cents,balance_cents FROM public.oa_invoices WHERE organization_id=$1 AND id=$2 FOR UPDATE',[org,id])).rows[0];
  if(!row)fail('NOT_FOUND','Invoice unavailable');
  if((await q('SELECT 1 FROM oa_private.fixture_commerce_invoice_links WHERE organization_id=$1 AND invoice_id=$2',[org,id])).rows.length)fail('CONFLICT','Commerce-linked invoice is controlled by original checkout and refund ledger');
  const recon=await createPostgresPaymentReconciliation({query:q}).inspectInvoice({organization_id:org,invoice_id:id});
  if(!recon.balanced)fail('CONFLICT','Invoice reconciliation required before recording changes');
  return {row,recon};
 }
 async function invoiceChange(actor,p){
  guard(actor,['owner']);
  if(!uuid.test(p.id??'')||!['draft','issued'].includes(p.expected_status)||!['issued','void'].includes(p.to)||p.expected_status==='issued'&&p.to!=='void'||p.reviewed!==true||!note(p.review_note))fail('VALIDATION','Reviewed invoice status change required');
  return action(actor,'invoice_change',p,['owner'],async q=>{
   const {row,recon}=await lockedManualInvoice(q,p.id);
   if(row.status!==p.expected_status||recon.observed_succeeded_cents!==0||recon.observed_refunded_cents!==0)fail('CONFLICT','Invoice changed or has payment history');
   await q('UPDATE public.oa_invoices SET status=$3 WHERE organization_id=$1 AND id=$2',[org,p.id,p.to]);return {id:p.id,status:p.to};
  });
 }
 async function invoiceReceipt(actor,p){
  guard(actor,['owner']);
  if(!uuid.test(p.id??'')||!Number.isSafeInteger(p.amount_cents)||p.amount_cents<1||!Number.isSafeInteger(p.expected_balance_cents)||p.expected_balance_cents<1||!paymentMethods.includes(p.method)||p.reviewed!==true||!note(p.review_note))fail('VALIDATION','Reviewed already-recorded invented receipt required');
  return action(actor,'invoice_receipt',p,['owner'],async(q,at)=>{
   const {row,recon}=await lockedManualInvoice(q,p.id),balance=number(row.balance_cents);
   if(!['issued','partially_paid'].includes(row.status)||balance!==p.expected_balance_cents||p.amount_cents>balance)fail('CONFLICT','Invoice balance changed or receipt exceeds balance');
   const remaining=balance-p.amount_cents,status=remaining===0?'paid':'partially_paid';
   await q("INSERT INTO public.oa_payments(id,organization_id,invoice_id,amount_cents,method,status,created_at,external_reference) VALUES($1,$2,$3,$4,$5,'succeeded',$6,$7)",[p.request_id,org,p.id,p.amount_cents,p.method,at,'fixture-recorded-receipt-'+p.request_id]);
   await q('UPDATE public.oa_invoices SET status=$3,balance_cents=$4 WHERE organization_id=$1 AND id=$2',[org,p.id,status,remaining]);
   return {id:p.id,payment_id:p.request_id,status,balance_cents:remaining,mode:'synthetic_test'};
  });
 }
 async function supplierOptions(actor){
  guard(actor,['owner']);
  const receipts=(await db.query(`SELECT r.request_id,r.quantity,r.unit_cost_cents,r.received_at,i.sku,m.expense_id FROM oa_private.fixture_retail_receipts r JOIN public.oa_inventory_items i ON i.organization_id=r.organization_id AND i.id=r.item_id LEFT JOIN oa_private.fixture_supplier_receipt_matches m ON m.receipt_id=r.request_id WHERE r.organization_id=$1 ORDER BY r.received_at DESC,r.request_id LIMIT 101`,[org])).rows;
  const expenses=(await db.query(`SELECT e.id,e.amount_cents,e.status,e.incurred_on::text AS incurred_on,v.name AS vendor,EXISTS(SELECT 1 FROM oa_private.fixture_supplier_receipt_matches m WHERE m.expense_id=e.id) AS matched FROM public.oa_expenses e LEFT JOIN public.oa_vendors v ON v.organization_id=e.organization_id AND v.id=e.vendor_id WHERE e.organization_id=$1 AND e.category='skincare_inventory' AND e.status IN ('approved','paid') ORDER BY e.incurred_on DESC,e.id LIMIT 101`,[org])).rows;
  return {coverage:await localSupplierCoverage(db.query),receipts:receipts.slice(0,100),expenses:expenses.slice(0,100).map(r=>({...r,amount_cents:number(r.amount_cents)})),complete:receipts.length<=100&&expenses.length<=100,mode:'synthetic_test'};
 }
 async function supplierMatch(actor,p){
  guard(actor,['owner']);
  if(!uuid.test(p.expense_id??'')||!Array.isArray(p.receipt_ids)||p.receipt_ids.length<1||p.receipt_ids.length>30||p.receipt_ids.some(x=>!uuid.test(x??''))||new Set(p.receipt_ids).size!==p.receipt_ids.length||!note(p.review_note)||p.reviewed!==true)fail('VALIDATION','Reviewed receipt-to-expense matching required');
  return action(actor,'supplier_match',{...p,receipt_ids:[...p.receipt_ids].sort()},['owner'],async q=>{
   const e=(await q('SELECT id,category,status,amount_cents FROM public.oa_expenses WHERE organization_id=$1 AND id=$2 FOR UPDATE',[org,p.expense_id])).rows[0];
   if(!e||e.category!=='skincare_inventory'||!['approved','paid'].includes(e.status))fail('CONFLICT','Approved skincare supplier expense required');
   const rows=(await q('SELECT request_id,quantity,unit_cost_cents FROM oa_private.fixture_retail_receipts WHERE organization_id=$1 AND request_id=ANY($2::uuid[]) ORDER BY request_id FOR UPDATE',[org,p.receipt_ids])).rows;
   if(rows.length!==p.receipt_ids.length||rows.some(r=>r.unit_cost_cents===null))fail('CONFLICT','All receipts require known unit cost');
   if((await q('SELECT 1 FROM oa_private.fixture_supplier_receipt_matches WHERE expense_id=$1 OR receipt_id=ANY($2::uuid[])',[e.id,p.receipt_ids])).rows.length)fail('CONFLICT','Expense or stock receipt already matched');
   const sum=rows.reduce((n,r)=>n+r.quantity*r.unit_cost_cents,0);if(!Number.isSafeInteger(sum)||sum!==number(e.amount_cents))fail('CONFLICT','Receipt costs must match the exact supplier expense');
   for(const r of rows)await q('INSERT INTO oa_private.fixture_supplier_receipt_matches(receipt_id,organization_id,expense_id,action_id) VALUES($1,$2,$3,$4)',[r.request_id,org,e.id,p.request_id]);
   return {id:e.id,matched_cents:sum,receipt_count:rows.length,mode:'synthetic_test'};
  });
 }
 return Object.freeze({list,taskCreate,taskChange,invoiceOptions,invoiceCreate,invoiceChange,invoiceReceipt,supplierOptions,supplierMatch});
}
