// Persistent disposable operational registers and reviewed non-merchant accounting actions.
import {createHash} from 'node:crypto';
import {cashDepositEvidence} from './local-cash-deposit-evidence.mjs';
import {merchantEvidence} from './local-merchant-evidence.mjs';
import {localSupplierCoverage} from './local-supplier-coverage.mjs';
import {localCostCoverage,costTargetsSql,currentCostReviewsSql,currentCostLinesSql} from './local-cost-coverage.mjs';
import {referenceCartCatalog} from '../lib/reference-member-cart-catalog.mjs';
import {evaluatePurchase} from '../lib/purchasing-controls.mjs';
import {proposeReorder} from '../lib/inventory-control.mjs';
import {isDisposablePostgres} from './local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from '../lib/postgres-transaction-runner.mjs';
import {createPostgresInvoiceCreateAdapter} from '../lib/postgres-invoice-creates.mjs';
import {createPostgresPaymentReconciliation} from '../lib/postgres-payment-reconciliation.mjs';
import {buildOwnerReadQuery} from '../lib/owner-read-sql.mjs';
import {requireActor,BusinessError} from '../lib/business-api.mjs';
import {syntheticIds as ids} from '../lib/synthetic-business-store.mjs';
import {parseBusinessLocalTime,businessLocalTime} from '../lib/business-local-time.mjs';
import {validateStaffClock} from '../lib/standard-ca-payroll-preview.mjs';
const org=ids.org,uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,message)=>{throw new BusinessError(code,message);};
const staff=['owner','manager','clinician','ma'];
const guard=(a,roles=staff)=>{if(a?.organization_id!==org||a.active!==true||a.mfaVerified!==true||!roles.includes(a.role)||a.user_id!==ids[a.role])fail('FORBIDDEN','Verified fixture workforce required');};
const note=v=>typeof v==='string'&&v.trim().length>0&&v.length<=240;
const number=v=>{const n=Number(v);if(!Number.isSafeInteger(n)||n<0)fail('INTERNAL','Invalid recorded quantity or money');return n;};
const dueDate=v=>{if(v===null)return null;try{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))throw Error();return parseBusinessLocalTime(v+'T23:59');}catch{fail('VALIDATION','Valid Pacific due date required');}};
const paymentMethods=['cash','check','other'];
const ordinaryExpenseCategories=['supplies','rent','utilities','marketing','insurance','professional_services','software','other','equipment'];
const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const skincare=new Map(referenceCartCatalog.filter(x=>x.kind==='retail').map(x=>[x.sku,x]));
const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
const bounded=(rows,limit)=>({records:rows.slice(0,limit),complete:rows.length<=limit,persistent:true,mode:'synthetic_test'});
export function createLocalBusinessRegisters({db,now=()=>Date.now(),retailOperations=null}={}){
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
 COALESCE((SELECT sum(r.refunded_cents) FROM oa_private.fixture_manual_refund_totals r WHERE r.organization_id=i.organization_id AND r.invoice_id=i.id),0) AS manual_refunded_cents,
 (SELECT count(*) FROM public.oa_payments p WHERE p.organization_id=i.organization_id AND p.invoice_id=i.id) AS payment_count
 FROM public.oa_invoices i LEFT JOIN oa_private.fixture_commerce_invoice_links l ON l.invoice_id=i.id AND l.organization_id=i.organization_id`;
 function invoice(row){
  const total=number(row.total_cents),balance=number(row.balance_cents),succeeded=number(row.succeeded_cents),refunded=number(row.refunded_status_cents),linked=!!row.payment_id;
  const refunds=linked?number(row.commerce_refunded_cents):number(row.manual_refunded_cents),net=succeeded-refunds;
  const discrep=linked?(balance!==0||refunds>total||succeeded+refunded!==total||refunded>0&&refunds!==total):refunded>0||net<0||row.status!=='void'&&total-net!==balance||row.status==='paid'&&balance!==0;
  return {id:row.id,status:row.status,currency:row.currency,total_cents:total,balance_cents:balance,due_at:row.due_at,created_at:row.created_at,source:linked?(row.membership_id?'membership':'purchase'):'manual_record',commerce_linked:linked,
   gross_recorded_cents:linked?succeeded+refunded:succeeded,refunded_cents:linked||refunds>0?refunds:null,refund_history_ambiguous:!linked&&refunded>0,payment_count:number(row.payment_count),reconciliation_required:discrep,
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
    a.recorded_at AS reviewed_at,COALESCE((SELECT r.refunded_cents FROM oa_private.fixture_manual_refund_totals r WHERE r.organization_id=p.organization_id AND r.payment_id=p.id AND r.invoice_id=p.invoice_id),0) AS manual_refunded_cents
    FROM public.oa_payments p LEFT JOIN oa_private.fixture_commerce_invoice_links l ON l.organization_id=p.organization_id AND l.payment_id=p.id
    LEFT JOIN oa_private.fixture_business_record_actions a ON a.organization_id=p.organization_id AND a.request_id=p.id AND a.kind='invoice_receipt'
    WHERE p.organization_id=$1 ORDER BY p.created_at DESC,p.id LIMIT $2`,[org,size])).rows;
   const depositById=new Map((await cashDepositEvidence(db.query)).payments.map(p=>[p.payment_id,p]));
   return bounded(rows.map(r=>({id:r.id,invoice_id:r.invoice_id,status:r.status,method:r.method,amount_cents:number(r.amount_cents),created_at:r.created_at,deposited_at:r.deposited_at,reviewed_deposited_on:depositById.get(r.id)?.deposited_on??null,deposit_review_id:depositById.get(r.id)?.batch_id??null,source:r.membership_id?'membership':r.purchase_id?'purchase':'manual_record',refund_cents:r.membership_id||r.purchase_id?number(r.commerce_refunded_cents):r.reviewed_at?number(r.manual_refunded_cents):null,reviewed_at:r.reviewed_at})),limit);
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
   if(p.assignee!==null){await seedTeam(q);const t=(await q('SELECT active FROM public.oa_team_members WHERE organization_id=$1 AND user_id=$2 FOR SHARE',[org,ids[p.assignee]])).rows[0];if(t?.active!==true)fail('CONFLICT','Assignee no longer has fixture access');}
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
 async function taskReassign(actor,p){
  guard(actor,['owner','manager']);
  if(!uuid.test(p.id??'')||p.expected_assigned_to!==null&&!uuid.test(p.expected_assigned_to??'')||![null,...staff.filter(r=>r!=='owner')].includes(p.assignee)||!note(p.review_note)||p.reviewed!==true)fail('VALIDATION','Reviewed active task handoff required');
  return action(actor,'task_reassign',p,['owner','manager'],async q=>{
   await seedTeam(q);
   const target=p.assignee===null?null:ids[p.assignee];
   if(target){const t=(await q('SELECT active FROM public.oa_team_members WHERE organization_id=$1 AND user_id=$2 FOR SHARE',[org,target])).rows[0];if(t?.active!==true)fail('CONFLICT','Assignee no longer has fixture access');}
   const old=(await q('SELECT id,status,assigned_to FROM public.oa_tasks WHERE organization_id=$1 AND id=$2 FOR UPDATE',[org,p.id])).rows[0];
   if(!old||!['open','in_progress'].includes(old.status)||old.assigned_to!==p.expected_assigned_to||old.assigned_to===target)fail('CONFLICT','Task assignment changed or is not open');
   await q('UPDATE public.oa_tasks SET assigned_to=$3 WHERE organization_id=$1 AND id=$2',[org,p.id,target]);
   return {id:old.id,status:old.status,prior_assigned_to:old.assigned_to,assigned_to:target,mode:'synthetic_test'};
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
  const refunded=number((await q('SELECT COALESCE(sum(refunded_cents),0) AS n FROM oa_private.fixture_manual_refund_totals WHERE organization_id=$1 AND invoice_id=$2',[org,id])).rows[0].n);
  // The general adapter deliberately does not infer historical refunds. Only this local reviewed ledger may explain its gross-balance discrepancy.
  const net=recon.observed_succeeded_cents-refunded;
  const balanced=refunded===0?recon.balanced:recon.observed_refunded_cents===0&&net>=0&&number(row.total_cents)-net===number(row.balance_cents)&&recon.discrepancies.every(x=>['OVERPAID','BALANCE_MISMATCH'].includes(x))&&row.status===(net===0?'issued':number(row.balance_cents)===0?'paid':'partially_paid');
  if(!balanced)fail('CONFLICT','Invoice reconciliation required before recording changes');
  return {row,recon,manual_refunded_cents:refunded};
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
 async function latestReview(q,kind,id){
  return (await q("SELECT request_id,result,recorded_at FROM oa_private.fixture_business_record_actions WHERE organization_id=$1 AND kind=$2 AND result->>'id'=$3 ORDER BY (result->>'revision')::int DESC LIMIT 1",[org,kind,id])).rows[0]??null;
 }
 const validExpected=v=>v===null||uuid.test(v??'');
 async function latestManualReview(q,id){return (await q("SELECT request_id,result,recorded_at FROM oa_private.fixture_business_record_actions WHERE organization_id=$1 AND kind IN ('manual_receipt_review','manual_receipt_refund') AND result->>'id'=$2 ORDER BY (result->>'revision')::int DESC LIMIT 1",[org,id])).rows[0]??null;}
 async function manualRefundTotal(q,id){return number((await q('SELECT COALESCE(sum(refunded_cents),0) AS n FROM oa_private.fixture_manual_refund_totals WHERE organization_id=$1 AND payment_id=$2',[org,id])).rows[0].n);}
 async function manualReceiptReview(actor,p){
  guard(actor,['owner']);
  if(!uuid.test(p.payment_id??'')||!validExpected(p.expected_review_id)||!Number.isSafeInteger(p.expected_amount_cents)||p.expected_amount_cents<1||!Number.isSafeInteger(p.earned_cents)||p.earned_cents<0||p.earned_cents>p.expected_amount_cents||!note(p.review_note)||p.reviewed!==true)fail('VALIDATION','Reviewed recorded manual receipt recognition required');
  return action(actor,'manual_receipt_review',p,['owner'],async(q,at)=>{
   const payment=(await q("SELECT p.id,p.invoice_id,p.amount_cents,p.status,p.created_at FROM public.oa_payments p JOIN oa_private.fixture_business_record_actions a ON a.organization_id=p.organization_id AND a.request_id=p.id AND a.kind='invoice_receipt' WHERE p.organization_id=$1 AND p.id=$2",[org,p.payment_id])).rows[0];
   if(!payment)fail('NOT_FOUND','Recorded synthetic manual receipt unavailable');
   const {row}=await lockedManualInvoice(q,payment.invoice_id);
   const current=(await q('SELECT amount_cents,status,created_at FROM public.oa_payments WHERE organization_id=$1 AND id=$2 FOR UPDATE',[org,p.payment_id])).rows[0];
   const refunded=await manualRefundTotal(q,p.payment_id),net=number(current.amount_cents)-refunded;
   if(current?.status!=='succeeded'||number(current.amount_cents)!==p.expected_amount_cents||Date.parse(current.created_at)>Date.parse(at)||!['issued','partially_paid','paid'].includes(row.status)||net<0||p.earned_cents>net)fail('CONFLICT','Receipt amount, refund, date or status changed');
   const prior=await latestManualReview(q,p.payment_id);
   if((prior?.request_id??null)!==p.expected_review_id||prior&&Date.parse(prior.recorded_at)>Date.parse(at)||prior?.result.earned_cents===p.earned_cents&&prior.result.expected_amount_cents===p.expected_amount_cents)fail('CONFLICT','Receipt recognition changed or already reviewed');
   return {id:p.payment_id,invoice_id:payment.invoice_id,revision:(prior?.result.revision??0)+1,supersedes_id:prior?.request_id??null,expected_amount_cents:p.expected_amount_cents,refunded_cents:refunded,earned_cents:p.earned_cents,deferred_cents:net-p.earned_cents,mode:'synthetic_test'};
  });
 }
 async function manualReceiptRefund(actor,p){
  guard(actor,['owner']);
  if(!uuid.test(p.payment_id??'')||!uuid.test(p.expected_review_id??'')||!Number.isSafeInteger(p.expected_amount_cents)||p.expected_amount_cents<1||!Number.isSafeInteger(p.expected_refunded_cents)||p.expected_refunded_cents<0||!Number.isSafeInteger(p.amount_cents)||p.amount_cents<1||!Number.isSafeInteger(p.earned_refund_cents)||p.earned_refund_cents<0||p.earned_refund_cents>p.amount_cents||p.receivable_reopened!==true||p.reviewed!==true||!note(p.review_note))fail('VALIDATION','Reviewed already-returned receipt and reopened receivable evidence required');
  return action(actor,'manual_receipt_refund',p,['owner'],async(q,at)=>{
   const payment=(await q("SELECT p.id,p.invoice_id FROM public.oa_payments p JOIN oa_private.fixture_business_record_actions a ON a.organization_id=p.organization_id AND a.request_id=p.id AND a.kind='invoice_receipt' WHERE p.organization_id=$1 AND p.id=$2",[org,p.payment_id])).rows[0];
   if(!payment)fail('NOT_FOUND','Recorded synthetic manual receipt unavailable');
   const {row,recon,manual_refunded_cents}=await lockedManualInvoice(q,payment.invoice_id);
   const current=(await q('SELECT amount_cents,status,created_at FROM public.oa_payments WHERE organization_id=$1 AND id=$2 FOR UPDATE',[org,p.payment_id])).rows[0];
   const refunded=await manualRefundTotal(q,p.payment_id),prior=await latestManualReview(q,p.payment_id),gross=number(current.amount_cents),net=gross-refunded;
   if(current.status!=='succeeded'||gross!==p.expected_amount_cents||refunded!==p.expected_refunded_cents||net<p.amount_cents||!['partially_paid','paid'].includes(row.status)||!prior||prior.request_id!==p.expected_review_id||Date.parse(prior.recorded_at)>Date.parse(at)||Date.parse(current.created_at)>Date.parse(at)||prior.result.expected_amount_cents!==gross||(prior.result.refunded_cents??0)!==refunded||prior.result.earned_cents+prior.result.deferred_cents!==net)fail('CONFLICT','Receipt refund or recognition evidence changed');
   const deferred_refund_cents=p.amount_cents-p.earned_refund_cents;
   if(p.earned_refund_cents>prior.result.earned_cents||deferred_refund_cents>prior.result.deferred_cents)fail('CONFLICT','Refund allocation exceeds reviewed earned or deferred balance');
   const remaining=number(row.balance_cents)+p.amount_cents,invoiceNet=recon.observed_succeeded_cents-manual_refunded_cents-p.amount_cents;
   if(remaining>number(row.total_cents)||invoiceNet<0||number(row.total_cents)-invoiceNet!==remaining)fail('CONFLICT','Reopened receivable exceeds original invoice');
   const status=invoiceNet===0?'issued':'partially_paid';
   await q('UPDATE public.oa_invoices SET status=$3,balance_cents=$4 WHERE organization_id=$1 AND id=$2',[org,row.id,status,remaining]);
   return {id:p.payment_id,invoice_id:row.id,revision:prior.result.revision+1,supersedes_id:prior.request_id,expected_amount_cents:gross,refund_amount_cents:p.amount_cents,earned_refund_cents:p.earned_refund_cents,deferred_refund_cents,refunded_cents:refunded+p.amount_cents,earned_cents:prior.result.earned_cents-p.earned_refund_cents,deferred_cents:prior.result.deferred_cents-deferred_refund_cents,invoice_status:status,balance_cents:remaining,mode:'synthetic_test'};
  });
 }
 async function expenseDateReview(actor,p){
  guard(actor,['owner']);
  if(!uuid.test(p.expense_id??'')||!validExpected(p.expected_evidence_id)||!validDate(p.paid_on)||p.paid_on>businessLocalTime(now()).slice(0,10)||!note(p.review_note)||p.reviewed!==true)fail('VALIDATION','Reviewed historical expense payment date required');
  return action(actor,'expense_date_review',p,['owner'],async(q,at)=>{
   const e=(await q('SELECT status,incurred_on::text AS incurred_on FROM public.oa_expenses WHERE organization_id=$1 AND id=$2 FOR UPDATE',[org,p.expense_id])).rows[0];
   if(e?.status!=='paid'||p.paid_on<e.incurred_on)fail('CONFLICT','Paid expense and valid date required');
   const source=(await q('SELECT paid_on::text AS paid_on,payment_evidence_id,payment_evidence_at FROM oa_private.fixture_effective_expenses WHERE organization_id=$1 AND id=$2',[org,p.expense_id])).rows[0];
   const prior=await latestReview(q,'expense_date_review',p.expense_id);
   if(source.payment_evidence_id!==p.expected_evidence_id||source.paid_on===p.paid_on||source.payment_evidence_at&&Date.parse(source.payment_evidence_at)>Date.parse(at))fail('CONFLICT','Payment date evidence changed or is unchanged');
   return {id:p.expense_id,revision:(prior?.result.revision??0)+1,supersedes_id:prior?.request_id??null,prior_evidence_id:source.payment_evidence_id,prior_paid_on:source.paid_on,paid_on:p.paid_on,mode:'synthetic_test'};
  });
 }
 async function expenseClassificationReview(actor,p){
  guard(actor,['owner']);
  if(!uuid.test(p.expense_id??'')||!validExpected(p.expected_review_id)||!ordinaryExpenseCategories.includes(p.category)||!note(p.review_note)||p.reviewed!==true)fail('VALIDATION','Reviewed ordinary expense classification required');
  return action(actor,'expense_classification_review',p,['owner'],async(q,at)=>{
   const e=(await q('SELECT category,status FROM public.oa_expenses WHERE organization_id=$1 AND id=$2 FOR UPDATE',[org,p.expense_id])).rows[0];
   if(!e||!['other','equipment'].includes(e.category)||!['approved','paid'].includes(e.status))fail('CONFLICT','Only approved or paid originally unclassified/equipment expenses supported');
   const prior=await latestReview(q,'expense_classification_review',p.expense_id),effective=prior?.result.category??e.category;
   if((prior?.request_id??null)!==p.expected_review_id||effective===p.category||prior&&Date.parse(prior.recorded_at)>Date.parse(at))fail('CONFLICT','Classification changed or is unchanged');
   return {id:p.expense_id,revision:(prior?.result.revision??0)+1,supersedes_id:prior?.request_id??null,original_category:e.category,prior_category:effective,category:p.category,mode:'synthetic_test'};
  });
 }
 async function merchantOptions(actor){
  guard(actor,['owner']);const {payments,batches,coverage}=await merchantEvidence(db.query);
  const history=(await db.query("SELECT request_id,result,evidence,recorded_at FROM oa_private.fixture_business_record_actions WHERE organization_id=$1 AND kind='merchant_deposit_review' ORDER BY recorded_at DESC,request_id LIMIT 101",[org])).rows;
  return {payments:payments.slice(-100),batches:batches.slice(0,100),history:history.slice(0,100),coverage,complete:payments.length<=100&&batches.length<=100&&history.length<=100,mode:'synthetic_test'};
 }
 async function merchantDepositReview(actor,p){
  guard(actor,['owner']);
  const released=p.operation==='release';
  if(!['match','release'].includes(p.operation)||!validExpected(p.batch_id)||!validExpected(p.expected_review_id)||typeof p.statement_ref!=='string'||!/^demo-[a-z0-9-]{3,48}$/.test(p.statement_ref)||!Array.isArray(p.lines)||p.lines.length>30||p.lines.some(l=>!l||Object.keys(l).sort().join('|')!=='evidence_digest|payment_id'||!uuid.test(l.payment_id??'')||!/^[a-f0-9]{64}$/.test(l.evidence_digest??''))||new Set(p.lines.map(l=>l.payment_id)).size!==p.lines.length||!Number.isSafeInteger(p.net_cents)||p.net_cents<0||p.net_cents>100000000||!note(p.review_note)||p.reviewed!==true||
  (released?(!p.batch_id||!p.expected_review_id||p.lines.length!==0||p.net_cents!==0||p.deposited_on!==null):(!p.lines.length||p.net_cents<1||!validDate(p.deposited_on)||p.deposited_on>businessLocalTime(now()).slice(0,10)))||((p.batch_id===null)!==(p.expected_review_id===null)))fail('VALIDATION','Explicit reviewed synthetic deposit evidence required');
  const lines=p.lines.slice().sort((a,b)=>a.payment_id.localeCompare(b.payment_id));
  return action(actor,'merchant_deposit_review',{...p,lines},['owner'],async(q,at)=>{
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['oa-merchant-deposit:'+org]);
   const {payments,batches}=await merchantEvidence(q),prior=p.batch_id?batches.find(b=>b.id===p.batch_id):null;
   if(p.batch_id&&(!prior||prior.review_id!==p.expected_review_id||prior.released||prior.statement_ref!==p.statement_ref||Date.parse(prior.recorded_at)>Date.parse(at)))fail('CONFLICT','Current deposit review changed or released');
   if(batches.some(b=>!b.released&&b.statement_ref===p.statement_ref&&b.id!==p.batch_id))fail('CONFLICT','Statement evidence already matched');
   const selected=lines.map(l=>payments.find(x=>x.payment_id===l.payment_id));
   if(!released&&selected.some((s,j)=>!s?.eligible||s.evidence_digest!==lines[j].evidence_digest||s.batch_id&&s.batch_id!==p.batch_id||s.last_source_on>p.deposited_on))fail('CONFLICT','Settlement evidence changed, unsupported, already assigned or later than deposit date');
   const sum=k=>selected.reduce((n,x)=>n+x[k],0),gross_cents=sum('gross_cents'),refund_cents=sum('refund_cents'),fee_cents=sum('fee_cents'),net_cents=sum('net_cents');
   if(net_cents!==p.net_cents||net_cents!==gross_cents-refund_cents-fee_cents)fail('CONFLICT','Statement net amount must match current recorded settlement less refunds and allocated fees');
   if(!released&&prior?.current&&prior.net_cents===net_cents&&prior.deposited_on===p.deposited_on&&JSON.stringify(prior.lines)===JSON.stringify(lines))fail('CONFLICT','Deposit evidence already reviewed');
   return {id:p.batch_id??p.request_id,revision:(prior?.revision??0)+1,supersedes_id:prior?.review_id??null,statement_ref:p.statement_ref,deposited_on:p.deposited_on,gross_cents,refund_cents,fee_cents,net_cents,lines,released,mode:'synthetic_test'};
  });
 }
 async function cashDepositOptions(actor){
  guard(actor,['owner']);const {payments,batches,coverage}=await cashDepositEvidence(db.query);
  const history=(await db.query("SELECT request_id,result,evidence,recorded_at FROM oa_private.fixture_business_record_actions WHERE organization_id=$1 AND kind='cash_deposit_review' ORDER BY recorded_at DESC,request_id LIMIT 101",[org])).rows;
  return {payments:payments.slice(-100),batches:batches.slice(0,100),history:history.slice(0,100),coverage,complete:payments.length<=100&&batches.length<=100&&history.length<=100,mode:'synthetic_test'};
 }
 async function cashDepositReview(actor,p){
  guard(actor,['owner']);const released=p.operation==='release';
  if(!['match','release'].includes(p.operation)||!validExpected(p.batch_id)||!validExpected(p.expected_review_id)||((p.batch_id===null)!==(p.expected_review_id===null))||typeof p.statement_ref!=='string'||!/^demo-cash-[a-z0-9-]{3,48}$/.test(p.statement_ref)||!Array.isArray(p.lines)||p.lines.length>30||p.lines.some(l=>!l||Object.keys(l).sort().join('|')!=='evidence_digest|payment_id'||!uuid.test(l.payment_id??'')||!/^[a-f0-9]{64}$/.test(l.evidence_digest??''))||new Set(p.lines.map(l=>l.payment_id)).size!==p.lines.length||![p.cash_cents,p.check_cents].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=100000000)||!note(p.review_note)||p.reviewed!==true||p.gross_deposit_confirmed!==true||
   (released?(!p.batch_id||!p.expected_review_id||p.lines.length!==0||p.cash_cents!==0||p.check_cents!==0||p.deposited_on!==null):(!p.lines.length||p.cash_cents+p.check_cents<1||!validDate(p.deposited_on)||p.deposited_on>businessLocalTime(now()).slice(0,10))))fail('VALIDATION','Reviewed gross cash/check deposit evidence required');
  const lines=p.lines.slice().sort((a,b)=>a.payment_id.localeCompare(b.payment_id));
  return action(actor,'cash_deposit_review',{...p,lines},['owner'],async(q,at)=>{
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['oa-cash-deposit:'+org]);
   const {payments,batches}=await cashDepositEvidence(q),prior=p.batch_id?batches.find(b=>b.id===p.batch_id):null;
   if(p.batch_id&&(!prior||prior.review_id!==p.expected_review_id||prior.released||prior.statement_ref!==p.statement_ref||Date.parse(prior.recorded_at)>Date.parse(at)))fail('CONFLICT','Deposit evidence changed or released');
   if(batches.some(b=>!b.released&&b.statement_ref===p.statement_ref&&b.id!==p.batch_id))fail('CONFLICT','Deposit slip already matched');
   const chosen=lines.map(l=>payments.find(x=>x.payment_id===l.payment_id));
   if(!released&&chosen.some((s,j)=>!s?.eligible||s.evidence_digest!==lines[j].evidence_digest||s.batch_id&&s.batch_id!==p.batch_id||s.received_on>p.deposited_on||Date.parse(s.posted_at)>Date.parse(at)))fail('CONFLICT','Receipt evidence changed, unsupported, already assigned or later than deposit');
   const sum=method=>chosen.filter(s=>s.method===method).reduce((n,s)=>n+s.gross_cents,0),cash_cents=sum('cash'),check_cents=sum('check');
   if(cash_cents!==p.cash_cents||check_cents!==p.check_cents)fail('CONFLICT','Deposit cash and check amounts must match exact original gross receipts');
   if(!released&&prior?.current&&prior.cash_cents===cash_cents&&prior.check_cents===check_cents&&prior.deposited_on===p.deposited_on&&JSON.stringify(prior.lines)===JSON.stringify(lines))fail('CONFLICT','Deposit evidence already reviewed');
   return {id:p.batch_id??p.request_id,revision:(prior?.revision??0)+1,supersedes_id:prior?.review_id??null,statement_ref:p.statement_ref,deposited_on:p.deposited_on,cash_cents,check_cents,gross_cents:cash_cents+check_cents,lines,released,mode:'synthetic_test'};
  });
 }
 async function accountingOptions(actor){
  guard(actor,['owner']);
  const receipts=(await db.query(`SELECT p.id,p.invoice_id,p.amount_cents,p.created_at,p.method,COALESCE(t.refunded_cents,0) AS refunded_cents,a.request_id AS review_id,a.result AS review
   FROM public.oa_payments p JOIN oa_private.fixture_business_record_actions x ON x.organization_id=p.organization_id AND x.request_id=p.id AND x.kind='invoice_receipt'
   LEFT JOIN oa_private.fixture_manual_refund_totals t ON t.organization_id=p.organization_id AND t.payment_id=p.id AND t.invoice_id=p.invoice_id
   LEFT JOIN LATERAL (SELECT request_id,result FROM oa_private.fixture_business_record_actions a WHERE a.organization_id=p.organization_id AND a.kind IN ('manual_receipt_review','manual_receipt_refund') AND a.result->>'id'=p.id::text ORDER BY (a.result->>'revision')::int DESC LIMIT 1) a ON true
   WHERE p.organization_id=$1 AND p.status='succeeded' AND NOT EXISTS(SELECT 1 FROM oa_private.fixture_commerce_invoice_links l WHERE l.organization_id=p.organization_id AND l.invoice_id=p.invoice_id) ORDER BY p.created_at DESC,p.id LIMIT 101`,[org])).rows;
  const expenses=(await db.query("SELECT id,original_category,category,amount_cents,incurred_on::text AS incurred_on,status,original_paid_on::text AS original_paid_on,paid_on::text AS paid_on,payment_evidence_id,date_review_id,classification_review_id FROM oa_private.fixture_effective_expenses WHERE organization_id=$1 AND (status='paid' OR status='approved' AND original_category IN ('other','equipment')) ORDER BY incurred_on DESC,id LIMIT 101",[org])).rows;
  const history=(await db.query("SELECT request_id,kind,result,evidence,recorded_at FROM oa_private.fixture_business_record_actions WHERE organization_id=$1 AND kind IN ('manual_receipt_review','manual_receipt_refund','expense_date_review','expense_classification_review') ORDER BY recorded_at DESC,request_id LIMIT 101",[org])).rows;
  return {receipts:receipts.slice(0,100).map(r=>({...r,amount_cents:number(r.amount_cents),refunded_cents:number(r.refunded_cents)})),expenses:expenses.slice(0,100).map(r=>({...r,amount_cents:number(r.amount_cents)})),history:history.slice(0,100),categories:ordinaryExpenseCategories,complete:[receipts,expenses,history].every(r=>r.length<=100),mode:'synthetic_test'};
 }
 async function supplierOptions(actor){
  guard(actor,['owner']);
  const receipts=(await db.query(`SELECT r.request_id,r.quantity,r.unit_cost_cents,r.received_at,i.sku,m.expense_id,m.action_id,o.vendor_id AS purchase_vendor_id FROM oa_private.fixture_retail_receipts r JOIN public.oa_inventory_items i ON i.organization_id=r.organization_id AND i.id=r.item_id LEFT JOIN oa_private.fixture_supplier_receipt_matches m ON m.receipt_id=r.request_id LEFT JOIN oa_private.fixture_supplier_purchase_receipts pr ON pr.receipt_id=r.request_id LEFT JOIN oa_private.fixture_supplier_purchase_orders o ON o.id=pr.purchase_id AND o.organization_id=r.organization_id WHERE r.organization_id=$1 ORDER BY r.received_at DESC,r.request_id LIMIT 101`,[org])).rows;
  const expenses=(await db.query(`SELECT e.id,e.vendor_id,e.amount_cents,e.status,e.incurred_on::text AS incurred_on,v.name AS vendor,(SELECT m.action_id FROM oa_private.fixture_supplier_receipt_matches m WHERE m.expense_id=e.id AND m.organization_id=e.organization_id LIMIT 1) AS match_action_id,EXISTS(SELECT 1 FROM oa_private.fixture_supplier_receipt_matches m WHERE m.expense_id=e.id) AS matched FROM public.oa_expenses e LEFT JOIN public.oa_vendors v ON v.organization_id=e.organization_id AND v.id=e.vendor_id WHERE e.organization_id=$1 AND e.category='skincare_inventory' AND e.status IN ('approved','paid') ORDER BY e.incurred_on DESC,e.id LIMIT 101`,[org])).rows;
  const history=(await db.query("SELECT request_id,kind,evidence,result,recorded_at FROM oa_private.fixture_business_record_actions WHERE organization_id=$1 AND kind IN ('supplier_match','supplier_release') ORDER BY recorded_at DESC,request_id LIMIT 101",[org])).rows;
  return {coverage:await localSupplierCoverage(db.query),history:history.slice(0,100),history_complete:history.length<=100,receipts:receipts.slice(0,100),expenses:expenses.slice(0,100).map(r=>({...r,amount_cents:number(r.amount_cents)})),complete:receipts.length<=100&&expenses.length<=100,mode:'synthetic_test'};
 }
 async function supplierMatch(actor,p){
  guard(actor,['owner']);
  if(!uuid.test(p.expense_id??'')||!Array.isArray(p.receipt_ids)||p.receipt_ids.length<1||p.receipt_ids.length>30||p.receipt_ids.some(x=>!uuid.test(x??''))||new Set(p.receipt_ids).size!==p.receipt_ids.length||!note(p.review_note)||p.reviewed!==true)fail('VALIDATION','Reviewed receipt-to-expense matching required');
  return action(actor,'supplier_match',{...p,receipt_ids:[...p.receipt_ids].sort()},['owner'],async q=>{
   const e=(await q('SELECT id,category,status,amount_cents,vendor_id FROM public.oa_expenses WHERE organization_id=$1 AND id=$2 FOR UPDATE',[org,p.expense_id])).rows[0];
   if(!e||e.category!=='skincare_inventory'||!['approved','paid'].includes(e.status))fail('CONFLICT','Approved skincare supplier expense required');
   const rows=(await q('SELECT request_id,quantity,unit_cost_cents FROM oa_private.fixture_retail_receipts WHERE organization_id=$1 AND request_id=ANY($2::uuid[]) ORDER BY request_id FOR UPDATE',[org,p.receipt_ids])).rows;
   if(rows.length!==p.receipt_ids.length||rows.some(r=>r.unit_cost_cents===null))fail('CONFLICT','All receipts require known unit cost');
   if((await q('SELECT 1 FROM oa_private.fixture_supplier_receipt_matches WHERE expense_id=$1 OR receipt_id=ANY($2::uuid[])',[e.id,p.receipt_ids])).rows.length)fail('CONFLICT','Expense or stock receipt already matched');
   const linkedVendors=(await q('SELECT DISTINCT o.vendor_id FROM oa_private.fixture_supplier_purchase_receipts r JOIN oa_private.fixture_supplier_purchase_orders o ON o.id=r.purchase_id WHERE r.receipt_id=ANY($1::uuid[]) AND o.organization_id=$2',[p.receipt_ids,org])).rows;
   if(linkedVendors.some(v=>v.vendor_id!==e.vendor_id))fail('CONFLICT','Purchase-order receipt vendor must match expense vendor');
   const sum=rows.reduce((n,r)=>n+r.quantity*r.unit_cost_cents,0);if(!Number.isSafeInteger(sum)||sum!==number(e.amount_cents))fail('CONFLICT','Receipt costs must match the exact supplier expense');
   for(const r of rows)await q('INSERT INTO oa_private.fixture_supplier_receipt_matches(receipt_id,organization_id,expense_id,action_id) VALUES($1,$2,$3,$4)',[r.request_id,org,e.id,p.request_id]);
   return {id:e.id,matched_cents:sum,receipt_count:rows.length,mode:'synthetic_test'};
  });
 }
 async function supplierRelease(actor,p){
  guard(actor,['owner']);
  if(!uuid.test(p.expense_id??'')||!uuid.test(p.expected_action_id??'')||!note(p.review_note)||p.reviewed!==true)fail('VALIDATION','Reviewed correction of existing supplier match required');
  return action(actor,'supplier_release',p,['owner'],async q=>{
   const e=(await q("SELECT id,category,status FROM public.oa_expenses WHERE organization_id=$1 AND id=$2 FOR UPDATE",[org,p.expense_id])).rows[0];
   if(!e||e.category!=='skincare_inventory'||!['approved','paid'].includes(e.status))fail('CONFLICT','Current supplier expense required');
   const matches=(await q('SELECT receipt_id,action_id FROM oa_private.fixture_supplier_receipt_matches WHERE organization_id=$1 AND expense_id=$2 ORDER BY receipt_id FOR UPDATE',[org,e.id])).rows;
   if(!matches.length||matches.some(m=>m.action_id!==p.expected_action_id))fail('CONFLICT','Current supplier match changed; refresh');
   await q('DELETE FROM oa_private.fixture_supplier_receipt_matches WHERE organization_id=$1 AND expense_id=$2 AND action_id=$3',[org,e.id,p.expected_action_id]);
   return {id:e.id,released_action_id:p.expected_action_id,receipt_ids:matches.map(m=>m.receipt_id),status:'unmatched',mode:'synthetic_test'};
  });
 }
 async function costEvidenceOptions(actor){
  guard(actor,['owner']);
  const expenses=(await db.query(`SELECT e.id,e.category,e.amount_cents,e.status,e.incurred_on::text AS incurred_on,v.name AS vendor,r.action_id AS review_id,r.revision,
  COALESCE((SELECT jsonb_agg(to_jsonb(l) ORDER BY l.target_id) FROM (SELECT l.target_id,l.amount_cents FROM oa_private.fixture_cost_expense_lines l WHERE l.review_id=r.action_id) l),'[]'::jsonb) AS allocations,
  COALESCE((SELECT jsonb_agg(to_jsonb(h) ORDER BY h.revision DESC) FROM (SELECT z.action_id,z.revision,a.recorded_at,a.evidence->>'review_note' AS review_note,a.evidence->'allocations' AS allocations FROM oa_private.fixture_cost_expense_reviews z JOIN oa_private.fixture_business_record_actions a ON a.request_id=z.action_id WHERE z.expense_id=e.id AND z.organization_id=$1 ORDER BY z.revision DESC LIMIT 20) h),'[]'::jsonb) AS history
  FROM public.oa_expenses e LEFT JOIN public.oa_vendors v ON v.organization_id=e.organization_id AND v.id=e.vendor_id LEFT JOIN (${currentCostReviewsSql}) r ON r.expense_id=e.id
  WHERE e.organization_id=$1 AND e.category IN ('iv_inventory','processing_fee') AND e.status IN ('approved','paid') ORDER BY e.incurred_on DESC,e.id LIMIT 101`,[org])).rows;
  const targets=(await db.query(`WITH targets AS (${costTargetsSql}), allocations AS (${currentCostLinesSql})
   SELECT t.*,COALESCE((SELECT sum(a.amount_cents) FROM allocations a WHERE a.target_id=t.target_id AND a.category=t.category),0) AS allocated_cents
   FROM targets t ORDER BY t.occurred_at DESC,t.target_id LIMIT 201`,[org])).rows;
  return {coverage:await localCostCoverage(db.query),expenses:expenses.slice(0,100).map(e=>({...e,amount_cents:number(e.amount_cents)})),targets:targets.slice(0,200).map(t=>({...t,amount_cents:number(t.amount_cents),allocated_cents:number(t.allocated_cents)})),complete:expenses.length<=100&&targets.length<=200,mode:'synthetic_test'};
 }
 async function costEvidenceReview(actor,p){
  guard(actor,['owner']);
  if(!uuid.test(p.expense_id??'')||p.expected_review_id!==null&&!uuid.test(p.expected_review_id??'')||!Array.isArray(p.allocations)||p.allocations.length>30||p.allocations.some(l=>!l||Object.keys(l).sort().join('|')!=='amount_cents|target_id'||!uuid.test(l.target_id??'')||!Number.isSafeInteger(l.amount_cents)||l.amount_cents<1||l.amount_cents>10000000)||new Set(p.allocations.map(l=>l.target_id)).size!==p.allocations.length||!note(p.review_note)||p.reviewed!==true)fail('VALIDATION','Reviewed current cost evidence required');
  const allocations=p.allocations.slice().sort((a,b)=>a.target_id.localeCompare(b.target_id)),sum=allocations.reduce((n,l)=>n+l.amount_cents,0);
  return action(actor,'cost_evidence_review',{...p,allocations},['owner'],async q=>{
   // Serialize evidence allocation across expense records. IV reviews take the same purchase row locks.
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['oa-cost-evidence:'+org]);
   const e=(await q('SELECT id,category,amount_cents,status FROM public.oa_expenses WHERE organization_id=$1 AND id=$2 FOR UPDATE',[org,p.expense_id])).rows[0];
   if(!e||!['iv_inventory','processing_fee'].includes(e.category)||!['approved','paid'].includes(e.status)||sum>number(e.amount_cents))fail('CONFLICT','Approved expense and allocation within recorded amount required');
   const prior=(await q('SELECT action_id,revision FROM oa_private.fixture_cost_expense_reviews WHERE organization_id=$1 AND expense_id=$2 ORDER BY revision DESC LIMIT 1',[org,e.id])).rows[0];
   if((prior?.action_id??null)!==p.expected_review_id||!prior&&!allocations.length)fail('CONFLICT','Cost evidence changed or empty new allocation');
   const ids=allocations.map(l=>l.target_id);
   if(e.category==='iv_inventory'&&ids.length){
    const purchases=(await q('SELECT DISTINCT purchase_id FROM oa_private.fixture_iv_cost_reviews WHERE id=ANY($1::uuid[]) ORDER BY purchase_id',[ids])).rows;
    for(const purchase of purchases)await q('SELECT id FROM oa_private.fixture_member_test_purchases WHERE id=$1 FOR UPDATE',[purchase.purchase_id]);
   }
   const targets=(await q('SELECT * FROM ('+costTargetsSql+') t WHERE t.category=$2 AND t.target_id=ANY($3::uuid[])',[org,e.category,ids])).rows;
   if(targets.length!==ids.length)fail('CONFLICT','Target is not a current reviewed cost or verified simulated settlement');
   if(e.category==='iv_inventory')for(const l of allocations){
    const other=number((await q('SELECT COALESCE(sum(amount_cents),0) AS n FROM ('+currentCostLinesSql+') a WHERE category=$2 AND target_id=$3 AND expense_id<>$4',[org,e.category,l.target_id,e.id])).rows[0].n);
    if(other+l.amount_cents>number(targets.find(t=>t.target_id===l.target_id).amount_cents))fail('CONFLICT','Inventory cost evidence exceeds current reviewed IV cost');
   }
   const revision=(prior?.revision??0)+1;
   await q('INSERT INTO oa_private.fixture_cost_expense_reviews(action_id,organization_id,expense_id,revision,supersedes_id) VALUES($1,$2,$3,$4,$5)',[p.request_id,org,e.id,revision,prior?.action_id??null]);
   for(const l of allocations)await q('INSERT INTO oa_private.fixture_cost_expense_lines(review_id,target_id,amount_cents) VALUES($1,$2,$3)',[p.request_id,l.target_id,l.amount_cents]);
   return {id:p.request_id,expense_id:e.id,revision,allocated_cents:sum,mode:'synthetic_test'};
  });
 }
 const lineBalances=`SELECT l.*,
  COALESCE((SELECT sum(a.quantity) FROM oa_private.fixture_supplier_purchase_reductions a WHERE a.purchase_id=l.purchase_id AND a.sku=l.sku),0)::int AS reduced_quantity,
  COALESCE((SELECT sum(r.quantity) FROM oa_private.fixture_supplier_purchase_receipts pr JOIN oa_private.fixture_retail_receipts r ON r.request_id=pr.receipt_id WHERE pr.purchase_id=l.purchase_id AND pr.sku=l.sku),0)::int AS received_quantity,
  COALESCE((SELECT sum(r.quantity) FROM oa_private.fixture_supplier_purchase_receipts pr JOIN oa_private.fixture_retail_receipts r ON r.request_id=pr.receipt_id JOIN oa_private.fixture_supplier_receipt_matches m ON m.receipt_id=r.request_id WHERE pr.purchase_id=l.purchase_id AND pr.sku=l.sku),0)::int AS matched_quantity
  FROM oa_private.fixture_supplier_purchase_lines l`;
 function procurement(actor,roles=['owner','manager']){guard(actor,roles);if(!retailOperations)fail('FORBIDDEN','Explicit disposable procurement required');}
 async function purchaseOptions(actor){
  procurement(actor);
  await tx(async({query:q})=>{
   await q("INSERT INTO public.oa_organizations(id,name) VALUES($1,'Member demo organization') ON CONFLICT(id) DO NOTHING",[org]);
   await q("INSERT INTO public.oa_vendors(id,organization_id,name) VALUES($1,$2,'Synthetic vendor A') ON CONFLICT(id) DO NOTHING",[ids.vendor,org]);
  });
  const vendors=(await db.query('SELECT id,name AS label FROM public.oa_vendors WHERE organization_id=$1 ORDER BY name,id',[org])).rows;
  const rows=(await db.query(`SELECT o.*,v.name AS vendor,
   COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.sku) FROM (
    SELECT l.sku,l.quantity,l.unit_cost_cents,l.received_quantity,l.matched_quantity,
     CASE WHEN o.status='cancelled' THEN l.quantity ELSE l.reduced_quantity END AS cancelled_quantity,
     CASE WHEN o.status='cancelled' THEN 0 ELSE l.quantity-l.reduced_quantity END AS effective_quantity
    FROM (${lineBalances}) l WHERE l.purchase_id=o.id
   ) x),'[]'::jsonb) AS lines
   FROM oa_private.fixture_supplier_purchase_orders o JOIN public.oa_vendors v ON v.id=o.vendor_id AND v.organization_id=o.organization_id WHERE o.organization_id=$1 ORDER BY o.created_at DESC,o.id LIMIT 101`,[org])).rows;
  const history=(await db.query(`SELECT a.purchase_id,a.sku,a.quantity,b.request_id,b.actor_id,b.recorded_at,b.evidence->>'review_note' AS review_note FROM oa_private.fixture_supplier_purchase_reductions a JOIN oa_private.fixture_business_record_actions b ON b.request_id=a.action_id WHERE b.organization_id=$1 AND a.purchase_id=ANY($2::uuid[]) ORDER BY b.recorded_at DESC,b.request_id,a.sku LIMIT 501`,[org,rows.slice(0,100).map(o=>o.id)])).rows;
  const records=rows.slice(0,100).map(o=>{
   const received_cents=o.lines.reduce((n,l)=>n+l.received_quantity*l.unit_cost_cents,0),matched_cents=o.lines.reduce((n,l)=>n+l.matched_quantity*l.unit_cost_cents,0),effective_cents=o.lines.reduce((n,l)=>n+l.effective_quantity*l.unit_cost_cents,0);
   return {...o,effective_cents,cancelled_cents:o.total_cents-effective_cents,received_cents,matched_cents,remaining_cents:effective_cents-received_cents,reductions:history.slice(0,500).filter(h=>h.purchase_id===o.id),delivery_status:o.status==='cancelled'?'cancelled':received_cents===effective_cents?'received':received_cents?'partially_received':'not_received',supplier_match_complete:o.status==='received'&&matched_cents===effective_cents,can_approve:o.status==='submitted'&&o.requested_by!==actor.user_id&&(actor.role==='owner'||o.total_cents<=50000),can_order:o.status==='approved',can_cancel:['submitted','approved','ordered'].includes(o.status)&&received_cents===0&&(actor.role==='owner'||o.requested_by===actor.user_id),can_reduce:actor.role==='owner'&&['approved','ordered'].includes(o.status)&&effective_cents>received_cents};
  });
  const policies=(await db.query(`SELECT i.sku,i.reorder_threshold,p.target_stock,p.pack_size,p.revision_id FROM public.oa_inventory_items i JOIN oa_private.fixture_reorder_policies p ON p.item_id=i.id AND p.organization_id=i.organization_id WHERE i.organization_id=$1`,[org])).rows;
  const inbound=(await db.query(`SELECT l.sku,COALESCE(sum(l.quantity-l.reduced_quantity-l.received_quantity) FILTER(WHERE o.status='submitted'),0)::text AS pending,
   COALESCE(sum(l.quantity-l.reduced_quantity-l.received_quantity) FILTER(WHERE o.status IN ('approved','ordered')),0)::text AS committed
   FROM (${lineBalances}) l JOIN oa_private.fixture_supplier_purchase_orders o ON o.id=l.purchase_id WHERE o.organization_id=$1 AND o.status IN ('submitted','approved','ordered') GROUP BY l.sku`,[org])).rows;
  const pm=new Map(policies.map(r=>[r.sku,r])),im=new Map(inbound.map(r=>[r.sku,r]));
  const stock=(await retailOperations.purchasingStock(actor)).map(r=>{
   const policy=pm.get(r.sku),pending=number(im.get(r.sku)?.pending??0),committed=number(im.get(r.sku)?.committed??0);
   return {...r,target_stock:policy?.target_stock??null,pack_size:policy?.pack_size??1,revision_id:policy?.revision_id??null,pending,committed,suggested_quantity:policy?proposeReorder({on_hand:r.available+pending+committed,reorder_threshold:r.reorder_threshold,target_stock:policy.target_stock,pack_size:policy.pack_size}):null};
  });
  return {vendors,records,stock,complete:rows.length<=100,reduction_history_complete:history.length<=500,manager_limit_cents:50000,mode:'synthetic_test'};
 }
 async function purchaseCreate(actor,p){
  procurement(actor);
  if(!uuid.test(p.vendor_id??'')||!Array.isArray(p.lines)||p.lines.length<1||p.lines.length>13||p.lines.some(l=>!l||Object.keys(l).sort().join('|')!=='quantity|sku|unit_cost_cents'||!skincare.has(l.sku)||!Number.isSafeInteger(l.quantity)||l.quantity<1||l.quantity>10000||!Number.isSafeInteger(l.unit_cost_cents)||l.unit_cost_cents<1||l.unit_cost_cents>10000000)||new Set(p.lines.map(l=>l.sku)).size!==p.lines.length||!note(p.review_note)||p.reviewed!==true)fail('VALIDATION','Reviewed invented purchase request required');
  const lines=p.lines.slice().sort((a,b)=>a.sku.localeCompare(b.sku)),total=lines.reduce((n,l)=>n+l.quantity*l.unit_cost_cents,0);
  if(!Number.isSafeInteger(total)||total<1||total>10000000)fail('VALIDATION','Purchase amount exceeds fixture limit');
  return action(actor,'purchase_create',{...p,lines},['owner','manager'],async(q,at)=>{
   if(!(await q('SELECT 1 FROM public.oa_vendors WHERE organization_id=$1 AND id=$2',[org,p.vendor_id])).rows.length)fail('NOT_FOUND','Invented supplier unavailable');
   await q("INSERT INTO oa_private.fixture_supplier_purchase_orders(id,organization_id,vendor_id,requested_by,status,total_cents,created_at) VALUES($1,$2,$3,$4,'submitted',$5,$6)",[p.request_id,org,p.vendor_id,actor.user_id,total,at]);
   for(const l of lines)await q('INSERT INTO oa_private.fixture_supplier_purchase_lines(purchase_id,organization_id,sku,quantity,unit_cost_cents) VALUES($1,$2,$3,$4,$5)',[p.request_id,org,l.sku,l.quantity,l.unit_cost_cents]);
   return {id:p.request_id,status:'submitted',total_cents:total,mode:'synthetic_test'};
  });
 }
 async function purchaseChange(actor,p){
  procurement(actor);
  if(!uuid.test(p.id??'')||!['submitted','approved','ordered'].includes(p.expected_status)||!['approved','ordered','cancelled'].includes(p.to)||!note(p.review_note)||p.reviewed!==true)fail('VALIDATION','Reviewed purchase transition required');
  return action(actor,'purchase_change',p,['owner','manager'],async(q,at)=>{
   const o=(await q('SELECT * FROM oa_private.fixture_supplier_purchase_orders WHERE organization_id=$1 AND id=$2 FOR UPDATE',[org,p.id])).rows[0];
   if(!o)fail('NOT_FOUND','Purchase request unavailable');
   if(o.status!==p.expected_status)fail('CONFLICT','Purchase state changed; refresh');
   if(p.to==='approved'){
    if(o.status!=='submitted'||!evaluatePurchase({request:o,approvals:[{purchase_id:o.id,organization_id:org,decision:'approved',role:actor.role,actor_id:actor.user_id,active_staff:true}]}).approval_satisfied)fail('CONFLICT','Independent authorized approval required');
    await q("UPDATE oa_private.fixture_supplier_purchase_orders SET status='approved',approved_by=$2,approved_role=$3,approved_at=$4 WHERE id=$1",[o.id,actor.user_id,actor.role,at]);
   }else if(p.to==='ordered'){
    if(o.status!=='approved')fail('CONFLICT','Approved request required');
    await q("UPDATE oa_private.fixture_supplier_purchase_orders SET status='ordered' WHERE id=$1",[o.id]);
   }else{
    if(actor.role!=='owner'&&o.requested_by!==actor.user_id)fail('FORBIDDEN','Owner or requester cancellation required');
    if((await q('SELECT 1 FROM oa_private.fixture_supplier_purchase_receipts WHERE purchase_id=$1',[o.id])).rows.length)fail('CONFLICT','Received goods require separate remainder review');
    await q("UPDATE oa_private.fixture_supplier_purchase_orders SET status='cancelled' WHERE id=$1",[o.id]);
   }
   return {id:o.id,status:p.to,mode:'synthetic_test'};
  });
 }
 async function purchaseReduce(actor,p){
  procurement(actor,['owner']);
  if(!uuid.test(p.id??'')||!['approved','ordered'].includes(p.expected_status)||!Array.isArray(p.reductions)||p.reductions.length<1||p.reductions.length>13||p.reductions.some(l=>!l||Object.keys(l).sort().join('|')!=='expected_effective|expected_received|quantity|sku'||!skincare.has(l.sku)||!Number.isSafeInteger(l.quantity)||l.quantity<1||l.quantity>10000||!Number.isSafeInteger(l.expected_effective)||l.expected_effective<1||l.expected_effective>10000||!Number.isSafeInteger(l.expected_received)||l.expected_received<0||l.expected_received>l.expected_effective)||new Set(p.reductions.map(l=>l.sku)).size!==p.reductions.length||!note(p.review_note)||p.reviewed!==true)fail('VALIDATION','Reviewed reduction of undelivered quantities required');
  const reductions=p.reductions.slice().sort((a,b)=>a.sku.localeCompare(b.sku));
  return action(actor,'purchase_reduce',{...p,reductions},['owner'],async q=>{
   const o=(await q('SELECT * FROM oa_private.fixture_supplier_purchase_orders WHERE organization_id=$1 AND id=$2 FOR UPDATE',[org,p.id])).rows[0];
   if(!o)fail('NOT_FOUND','Purchase unavailable');
   if(o.status!==p.expected_status)fail('CONFLICT','Purchase state changed; refresh');
   const lines=(await q('SELECT * FROM ('+lineBalances+') l WHERE l.purchase_id=$1 ORDER BY l.sku',[o.id])).rows;
   for(const reduction of reductions){
    const l=lines.find(x=>x.sku===reduction.sku);
    if(!l||l.quantity-l.reduced_quantity!==reduction.expected_effective||l.received_quantity!==reduction.expected_received||reduction.quantity>reduction.expected_effective-reduction.expected_received)fail('CONFLICT','Delivery or commitment changed; cannot cancel received units');
   }
   for(const reduction of reductions)await q('INSERT INTO oa_private.fixture_supplier_purchase_reductions(action_id,purchase_id,sku,quantity) VALUES($1,$2,$3,$4)',[p.request_id,o.id,reduction.sku,reduction.quantity]);
   const effective_cents=lines.reduce((n,l)=>n+(l.quantity-l.reduced_quantity-(reductions.find(r=>r.sku===l.sku)?.quantity??0))*l.unit_cost_cents,0);
   const received_cents=lines.reduce((n,l)=>n+l.received_quantity*l.unit_cost_cents,0);
   const status=effective_cents===0?'cancelled':effective_cents===received_cents?'received':o.status;
   if(status!==o.status)await q('UPDATE oa_private.fixture_supplier_purchase_orders SET status=$2 WHERE id=$1',[o.id,status]);
   return {id:o.id,status,original_cents:o.total_cents,effective_cents,cancelled_cents:o.total_cents-effective_cents,received_cents,remaining_cents:effective_cents-received_cents,mode:'synthetic_test'};
  });
 }
 async function purchaseReceive(actor,p){
  procurement(actor,['owner']);
  if(!uuid.test(p.id??'')||!skincare.has(p.sku)||!Number.isSafeInteger(p.quantity)||p.quantity<1||p.quantity>10000||!Number.isSafeInteger(p.expected_received)||p.expected_received<0||!note(p.review_note)||p.reviewed!==true)fail('VALIDATION','Reviewed partial supplier delivery required');
  return action(actor,'purchase_receive',p,['owner'],async q=>{
   const o=(await q('SELECT * FROM oa_private.fixture_supplier_purchase_orders WHERE organization_id=$1 AND id=$2 FOR UPDATE',[org,p.id])).rows[0];
   if(!o||o.status!=='ordered')fail('CONFLICT','Ordered purchase required');
   const l=(await q('SELECT * FROM ('+lineBalances+') l WHERE l.purchase_id=$1 AND l.sku=$2',[o.id,p.sku])).rows[0];
   if(!l)fail('NOT_FOUND','Purchase line unavailable');
   const received=number((await q('SELECT COALESCE(sum(r.quantity),0) AS n FROM oa_private.fixture_supplier_purchase_receipts pr JOIN oa_private.fixture_retail_receipts r ON r.request_id=pr.receipt_id WHERE pr.purchase_id=$1 AND pr.sku=$2',[o.id,p.sku])).rows[0].n);
   if(received!==p.expected_received||p.quantity>l.quantity-l.reduced_quantity-received)fail('CONFLICT','Delivery changed or exceeds ordered quantity');
   const receipt=await retailOperations.receiveInTransaction(q,actor,{sku:p.sku,quantity:p.quantity,unit_cost_cents:l.unit_cost_cents,request_id:p.request_id},false);
   await q('INSERT INTO oa_private.fixture_supplier_purchase_receipts(receipt_id,purchase_id,sku) VALUES($1,$2,$3)',[p.request_id,o.id,p.sku]);
   const remaining=number((await q('SELECT COALESCE(sum(l.quantity-l.reduced_quantity-l.received_quantity),0) AS n FROM ('+lineBalances+') l WHERE l.purchase_id=$1',[o.id])).rows[0].n);
   if(!remaining)await q("UPDATE oa_private.fixture_supplier_purchase_orders SET status='received' WHERE id=$1",[o.id]);
   return {id:o.id,receipt_id:p.request_id,movement_id:receipt.movement_id,status:remaining?'ordered':'received',received_quantity:received+p.quantity,remaining_units:remaining,mode:'synthetic_test'};
  });
 }
 async function reorderPolicy(actor,p){
  procurement(actor,['owner']);
  if(!skincare.has(p.sku)||!Number.isSafeInteger(p.reorder_threshold)||p.reorder_threshold<0||p.reorder_threshold>100000||!Number.isSafeInteger(p.target_stock)||p.target_stock<p.reorder_threshold||p.target_stock>100000||!Number.isSafeInteger(p.pack_size)||p.pack_size<1||p.pack_size>10000||p.expected_revision!==null&&!uuid.test(p.expected_revision??'')||!note(p.review_note)||p.reviewed!==true)fail('VALIDATION','Reviewed inventory reorder policy required');
  return action(actor,'reorder_policy',p,['owner'],async q=>{
   const item=skincare.get(p.sku);
   await q('INSERT INTO public.oa_inventory_items(organization_id,sku,description,reorder_threshold) VALUES($1,$2,$3,0) ON CONFLICT(organization_id,sku) DO NOTHING',[org,p.sku,item.name+' '+item.size]);
   const r=(await q('SELECT id FROM public.oa_inventory_items WHERE organization_id=$1 AND sku=$2 FOR UPDATE',[org,p.sku])).rows[0];
   const prior=(await q('SELECT revision_id FROM oa_private.fixture_reorder_policies WHERE organization_id=$1 AND item_id=$2',[org,r.id])).rows[0];
   if((prior?.revision_id??null)!==p.expected_revision)fail('CONFLICT','Reorder policy changed; refresh');
   await q('UPDATE public.oa_inventory_items SET reorder_threshold=$3 WHERE organization_id=$1 AND id=$2',[org,r.id,p.reorder_threshold]);
   await q('INSERT INTO oa_private.fixture_reorder_policies(organization_id,item_id,target_stock,pack_size,revision_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT(organization_id,item_id) DO UPDATE SET target_stock=excluded.target_stock,pack_size=excluded.pack_size,revision_id=excluded.revision_id',[org,r.id,p.target_stock,p.pack_size,p.request_id]);
   return {sku:p.sku,revision_id:p.request_id,reorder_threshold:p.reorder_threshold,target_stock:p.target_stock,pack_size:p.pack_size,mode:'synthetic_test'};
  });
 }
 // Reuse the existing business roster table. This is not an identity provider or permission editor.
 async function seedTeam(q){
  await q("INSERT INTO public.oa_organizations(id,name) VALUES($1,'Member demo organization') ON CONFLICT(id) DO NOTHING",[org]);
  for(const role of staff){
   await q('INSERT INTO auth.users(id) VALUES($1) ON CONFLICT(id) DO NOTHING',[ids[role]]);
   await q('INSERT INTO public.oa_team_members(organization_id,user_id,role) VALUES($1,$2,$3) ON CONFLICT(organization_id,user_id) DO NOTHING',[org,ids[role],role]);
  }
 }
 async function teamOptions(actor){
  guard(actor,['owner','manager']);
  await tx(async({query:q})=>seedTeam(q));
  const rows=(await db.query(`SELECT t.id,t.user_id,t.role,t.active,t.created_at,p.availability,p.start_on::text AS start_on,p.revision_id,
   COALESCE((SELECT count(*) FROM public.oa_tasks k WHERE k.organization_id=t.organization_id AND k.assigned_to=t.user_id AND k.status IN ('open','in_progress')),0)::int AS open_tasks,
   COALESCE((SELECT count(*) FROM public.oa_appointments a WHERE a.organization_id=t.organization_id AND a.assigned_to=t.user_id AND a.status IN ('requested','under_review','confirmed')),0)::int AS active_appointments
   FROM public.oa_team_members t LEFT JOIN oa_private.fixture_team_operations p ON p.team_id=t.id AND p.organization_id=t.organization_id
   WHERE t.organization_id=$1 AND t.user_id=ANY($2::uuid[]) ORDER BY t.role,t.id`,[org,staff.map(r=>ids[r])])).rows;
  const records=rows.map(r=>({...r,availability:r.availability??'not_scheduled',mode:'synthetic_test'}));
  if(actor.role==='owner'){
   const states=(await db.query('SELECT staff_id,events,corrections FROM oa_private.fixture_staff_clock_states WHERE staff_id=ANY($1::uuid[])',[staff.filter(r=>r!=='owner').map(r=>ids[r])])).rows;
   const sheets=(await db.query("SELECT staff_id,count(*)::int AS pending FROM oa_private.fixture_staff_weekly_sheets WHERE status='pending' GROUP BY staff_id")).rows;
   for(const r of records){
    const s=states.find(s=>s.staff_id===r.user_id);
    r.clock_status=r.role==='owner'?null:s?validateStaffClock(s.events,r.user_id).status:'out';
    r.pending_corrections=s?s.corrections.filter(c=>c.status==='pending').length:0;
    r.pending_timesheets=sheets.find(s=>s.staff_id===r.user_id)?.pending??0;
   }
  }
  const history=actor.role==='owner'?(await db.query("SELECT request_id,actor_id,recorded_at,evidence,result FROM oa_private.fixture_business_record_actions WHERE organization_id=$1 AND kind='team_profile_review' ORDER BY recorded_at DESC,request_id LIMIT 101",[org])).rows:[];
  const access_history=actor.role==='owner'?(await db.query("SELECT request_id,recorded_at,evidence,result FROM oa_private.fixture_business_record_actions WHERE organization_id=$1 AND kind='team_access_revoke' ORDER BY recorded_at DESC,request_id LIMIT 10",[org])).rows:[];
  return {records,history:history.slice(0,100),access_history,history_complete:history.length<=100,permissions_editable:false,access_revocation_supported:actor.role==='owner',mode:'synthetic_test'};
 }
 async function teamUpdate(actor,p){
  guard(actor,['owner']);
  const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
  if(!uuid.test(p.staff_id??'')||!staff.filter(r=>r!=='owner').some(r=>ids[r]===p.staff_id)||!['available','not_scheduled','leave'].includes(p.availability)||p.start_on!==null&&(!validDate(p.start_on)||p.start_on>businessLocalTime(now()).slice(0,10))||p.expected_revision!==null&&!uuid.test(p.expected_revision??'')||!note(p.review_note)||p.reviewed!==true)fail('VALIDATION','Reviewed synthetic operational roster update required');
  return action(actor,'team_profile_review',p,['owner'],async(q,at)=>{
   await seedTeam(q);
   const t=(await q('SELECT id,user_id,role FROM public.oa_team_members WHERE organization_id=$1 AND user_id=$2 FOR UPDATE',[org,p.staff_id])).rows[0];
   if(!t)fail('NOT_FOUND','Fixture team member unavailable');
   const prior=(await q('SELECT availability,start_on::text AS start_on,revision_id FROM oa_private.fixture_team_operations WHERE organization_id=$1 AND team_id=$2',[org,t.id])).rows[0];
   if((prior?.revision_id??null)!==p.expected_revision)fail('CONFLICT','Roster review changed; refresh');
   if(prior&&prior.availability===p.availability&&prior.start_on===p.start_on)fail('CONFLICT','Roster values unchanged');
   await q('INSERT INTO oa_private.fixture_team_operations(team_id,organization_id,availability,start_on,revision_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT(team_id) DO UPDATE SET availability=excluded.availability,start_on=excluded.start_on,revision_id=excluded.revision_id',[t.id,org,p.availability,p.start_on,p.request_id]);
   return {id:t.id,staff_id:t.user_id,role:t.role,availability:p.availability,start_on:p.start_on,revision_id:p.request_id,prior:prior??null,mode:'synthetic_test'};
  });
 }
 // Fixed synthetic identities remain in the existing roster. Revocation denies future authenticated requests.
 async function staffAccess(session,role){
  if(session?.organization_id!==org||!staff.includes(role)||session.user_id!==ids[role])return false;
  const row=(await db.query('SELECT active,role FROM public.oa_team_members WHERE organization_id=$1 AND user_id=$2',[org,session.user_id])).rows[0];
  return !row||row.active===true&&row.role===role;
 }
 async function teamRevoke(actor,p){
  guard(actor,['owner']);
  if(!staff.filter(r=>r!=='owner').some(r=>ids[r]===p.staff_id)||p.expected_active!==true||!note(p.review_note)||p.reviewed!==true||p.obligations_acknowledged!==true)fail('VALIDATION','Explicit reviewed access revocation and obligation acknowledgment required');
  return action(actor,'team_access_revoke',p,['owner'],async(q,at)=>{
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))',['oa-demo-schedule:'+org]);
   await seedTeam(q);
   const t=(await q('SELECT id,user_id,role,active FROM public.oa_team_members WHERE organization_id=$1 AND user_id=$2 FOR UPDATE',[org,p.staff_id])).rows[0];
   if(!t||t.active!==p.expected_active)fail('CONFLICT','Access state changed; refresh');
   await q('UPDATE public.oa_team_members SET active=false WHERE organization_id=$1 AND id=$2',[org,t.id]);
   return {id:t.id,staff_id:t.user_id,role:t.role,active:false,revoked_at:at,mode:'synthetic_test'};
  });
 }
 async function vendorOptions(actor){
  guard(actor,['owner','manager']);
  const rows=(await db.query(`SELECT v.id,v.name,v.created_at,
    (SELECT count(*)::int FROM public.oa_expenses e WHERE e.organization_id=v.organization_id AND e.vendor_id=v.id) AS expense_count,
    (SELECT count(*)::int FROM oa_private.fixture_supplier_purchase_orders p WHERE p.organization_id=v.organization_id AND p.vendor_id=v.id AND p.status IN ('submitted','approved','ordered')) AS open_purchase_count
    FROM public.oa_vendors v WHERE v.organization_id=$1 ORDER BY v.name,v.id LIMIT 101`,[org])).rows;
  return {records:rows.slice(0,100),complete:rows.length<=100,mode:'synthetic_test'};
 }
 async function vendorCreate(actor,p){
  guard(actor,['owner']);
  if(typeof p.name!=='string'||!/^Demo: [A-Za-z0-9][A-Za-z0-9 ._/-]{0,79}$/.test(p.name)||!note(p.review_note)||p.reviewed!==true)fail('VALIDATION','Invented supplier name and reviewed evidence required');
  return action(actor,'vendor_create',p,['owner'],async(q,at)=>{
   await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',['oa-vendor-name:'+org+':'+p.name.toLowerCase()]);
   if((await q('SELECT 1 FROM public.oa_vendors WHERE organization_id=$1 AND lower(name)=lower($2)',[org,p.name])).rows.length)fail('CONFLICT','Supplier name already exists');
   const row=(await q('INSERT INTO public.oa_vendors(id,organization_id,name,created_at) VALUES($1,$2,$3,$4) RETURNING id,name',[p.request_id,org,p.name,at])).rows[0];
   return {...row,mode:'synthetic_test'};
  });
 }
 async function audit(actor,{limit=50}={}){
  guard(actor,['owner']);if(!Number.isSafeInteger(limit)||limit<1||limit>100)fail('VALIDATION','Invalid audit limit');
  // Read-only index of retained evidence, not a second audit ledger. Never expose payloads, notes or secrets.
  const rows=(await db.query(`WITH events AS (
    SELECT a.id::text AS event_id,a.occurred_at,a.actor_id,a.entity_type AS category,COALESCE(a.entity_id::text,a.id::text) AS record_id,a.action AS operation,'business_audit'::text AS source FROM public.oa_audit_events a WHERE a.organization_id=$1
    UNION ALL SELECT a.request_id::text,a.recorded_at,a.actor_id,'reviewed_business_action',COALESCE(a.result->>'id',a.request_id::text),a.kind,'business_review' FROM oa_private.fixture_business_record_actions a WHERE a.organization_id=$1
    UNION ALL SELECT a.request_id::text,a.occurred_at,a.actor_id,'staff_time',a.staff_id::text,a.kind,'staff_clock' FROM oa_private.fixture_staff_clock_actions a WHERE a.staff_id=ANY($2::uuid[])
    UNION ALL SELECT s.id::text,s.submitted_at,COALESCE(s.submitted_by,s.staff_id),'weekly_timesheet',s.id::text,CASE WHEN s.submission_source='employee' THEN 'submitted' ELSE s.submission_source END,'timesheet' FROM oa_private.fixture_staff_weekly_sheets s WHERE s.staff_id=ANY($2::uuid[])
    UNION ALL SELECT s.decision_id::text,s.reviewed_at,s.reviewer_id,'weekly_timesheet',s.id::text,'review_decision','timesheet' FROM oa_private.fixture_staff_weekly_sheets s WHERE s.staff_id=ANY($2::uuid[]) AND s.decision_id IS NOT NULL
    UNION ALL SELECT p.id::text,p.recorded_at,p.actor_id,'payroll_expense_match',p.expense_id::text,'reviewed_match','payroll_match' FROM oa_private.fixture_payroll_expense_matches p WHERE p.organization_id=$1
    UNION ALL SELECT c.id::text,c.recorded_at,c.actor_id,'financial_close_preparation',c.id::text,'preparation_reviewed','financial_review' FROM oa_private.fixture_financial_close_preparations c WHERE c.organization_id=$1
   ) SELECT event_id,occurred_at,actor_id,category,record_id,operation,source FROM events ORDER BY occurred_at DESC,event_id,source LIMIT $3`,[org,staff.filter(r=>r!=='owner').map(r=>ids[r]),limit+1])).rows;
  return {...bounded(rows,limit),coverage:'Business audit, reviewed business actions, retained staff clock actions, timesheet submissions/decisions, payroll expense matches and financial close preparations. Not a complete security or provider audit.'};
 }
 return Object.freeze({teamOptions,teamUpdate,staffAccess,teamRevoke,vendorOptions,vendorCreate,audit,list,taskCreate,taskChange,taskReassign,invoiceOptions,invoiceCreate,invoiceChange,invoiceReceipt,manualReceiptReview,manualReceiptRefund,expenseDateReview,expenseClassificationReview,accountingOptions,merchantOptions,merchantDepositReview,cashDepositOptions,cashDepositReview,supplierOptions,supplierMatch,supplierRelease,costEvidenceOptions,costEvidenceReview,purchaseOptions,purchaseCreate,purchaseChange,purchaseReceive,purchaseReduce,reorderPolicy});
}
