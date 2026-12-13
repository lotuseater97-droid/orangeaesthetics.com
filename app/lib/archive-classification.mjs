// Independent, synthetic-only business archive preparation. NOT a backup,
// authorization service, data reader, encrypted store, or download endpoint.
// A future protected adapter must establish owner identity, tenant and approved
// retention/storage policy before invoking any real-data export.
import {createHmac,randomBytes,randomUUID} from 'node:crypto';
import {businessCsv} from './business-csv.mjs';
import {buildExportManifest} from './export-manifest.mjs';

const maxRows=10000;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const policies=Object.freeze({
 'public.oa_payments':Object.freeze({
  classification:'limited_business_projection',file:'payment_reconciliation.csv',kind:'payments',dateField:'created_at',
  fields:Object.freeze(['id','organization_id','invoice_id','amount_cents','method','status','deposited_at','created_at'])
 }),
 'public.oa_expenses':Object.freeze({
  classification:'limited_business_projection',file:'expenses.csv',kind:'expenses',dateField:'incurred_on',
  fields:Object.freeze(['id','organization_id','vendor_id','amount_cents','incurred_on','status'])
 })
});
const paymentMethods=new Set(['card','cash','check','other']);
const paymentStatuses=new Set(['pending','succeeded','failed','refunded']);
const expenseStatuses=new Set(['draft','submitted','approved','paid','rejected']);
export function archiveSourcePolicy(source){
 return typeof source==='string'&&Object.hasOwn(policies,source)?policies[source]:null;
}
function invalid(){throw new TypeError('Invalid synthetic archive projection');}
function exactRecord(value,fields){
 if(!value||typeof value!=='object'||![Object.prototype,null].includes(Object.getPrototypeOf(value)))invalid();
 const keys=Reflect.ownKeys(value);
 if(keys.length!==fields.length||keys.some(k=>!fields.includes(k)))invalid();
 const out=Object.create(null);
 for(const k of fields){
  const d=Object.getOwnPropertyDescriptor(value,k);
  if(!d||!Object.hasOwn(d,'value')||!d.enumerable)invalid();
  out[k]=d.value;
 }
 return out;
}
function exactRows(value,project){
 if(!Array.isArray(value)||Object.getPrototypeOf(value)!==Array.prototype||value.length>maxRows||Reflect.ownKeys(value).length!==value.length+1)invalid();
 const rows=[];
 for(let i=0;i<value.length;i++){
  const d=Object.getOwnPropertyDescriptor(value,String(i));
  if(!d||!Object.hasOwn(d,'value')||!d.enumerable)invalid();
  rows.push(project(d.value));
 }
 return rows;
}
function identifier(v){if(typeof v!=='string'||!uuid.test(v))invalid();return v;}
function day(v){
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))invalid();
 return utc(v+'T00:00:00.000Z');
}
function utc(v){
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString()!==v)invalid();
 return v;
}
function cents(v,min){if(!Number.isSafeInteger(v)||v<min)invalid();return v;}
function oneOf(v,values){if(!values.has(v))invalid();return v;}

// Inputs are normalized, already selected synthetic rows, not arbitrary database
// records. An unknown field is rejected rather than silently exporting it.
// Period is [start,end) in UTC. Payments are selected by creation date, not
// settlement date. Expense selection uses incurred_on. Expense category is
// intentionally blank because the current source permits free-form text.
export function prepareSyntheticFinanceArchive(input){
 const args=exactRecord(input,['organizationId','periodStart','periodEnd','generatedAt','payments','expenses']);
 const organizationId=identifier(args.organizationId);
 const start=day(args.periodStart),end=day(args.periodEnd),generatedAt=utc(args.generatedAt);
 if(start>=end||generatedAt<end)invalid();
 const key=randomBytes(32);
 const ref=(namespace,value)=>'ref_'+createHmac('sha256',key).update(namespace+':'+identifier(value)).digest('hex');
 function common(value,policy,seen){
  const row=exactRecord(value,policy.fields);
  if(identifier(row.organization_id)!==organizationId)invalid();
  const id=identifier(row.id);
  if(seen.has(id))invalid();
  seen.add(id);
  const date=policy.dateField==='incurred_on'?day(row[policy.dateField]):utc(row[policy.dateField]);
  if(date<start||date>=end)invalid();
  return row;
 }
 try{
  const paymentPolicy=policies['public.oa_payments'],expensePolicy=policies['public.oa_expenses'];
  const paymentIds=new Set(),expenseIds=new Set();
  const payments=exactRows(args.payments,value=>{
   const row=common(value,paymentPolicy,paymentIds);
   return {id:ref('payment',row.id),invoice_id:ref('invoice',row.invoice_id),amount_cents:cents(row.amount_cents,1),
    method:oneOf(row.method,paymentMethods),status:oneOf(row.status,paymentStatuses),
    deposited_at:row.deposited_at===null?null:utc(row.deposited_at)};
  });
  const expenses=exactRows(args.expenses,value=>{
   const row=common(value,expensePolicy,expenseIds);
   return {id:ref('expense',row.id),vendor_id:row.vendor_id===null?null:ref('vendor',row.vendor_id),
    category:null,amount_cents:cents(row.amount_cents,0),incurred_on:row.incurred_on,status:oneOf(row.status,expenseStatuses)};
  });
  const files=Object.freeze({
   [paymentPolicy.file]:Buffer.from(businessCsv(paymentPolicy.kind,payments),'utf8'),
   [expensePolicy.file]:Buffer.from(businessCsv(expensePolicy.kind,expenses),'utf8')
  });
  const rowCounts={[paymentPolicy.file]:payments.length,[expensePolicy.file]:expenses.length};
  const manifest=buildExportManifest({exportId:randomUUID(),generatedAt,periodStart:start,periodEnd:end,
   schemaVersion:'synthetic-finance-projection-v1',files,rowCounts});
  // Files are in-memory bytes only; the existing manifest verifier detects
  // accidental alteration, not forgery of an entire package or its manifest.
  return Object.freeze({manifest,files});
 }finally{key.fill(0);}
}
