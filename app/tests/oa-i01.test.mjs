import test from 'node:test';
import assert from 'node:assert/strict';
import {archiveSourcePolicy,prepareSyntheticFinanceArchive} from '../lib/archive-classification.mjs';
import {verifyExportManifest} from '../lib/export-manifest.mjs';

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const at='2026-11-10T12:00:00.000Z';
const payment=(extra={})=>({id:id(2),organization_id:id(1),invoice_id:id(3),amount_cents:2900,method:'cash',status:'succeeded',deposited_at:at,created_at:at,...extra});
const expense=(extra={})=>({id:id(4),organization_id:id(1),vendor_id:id(5),amount_cents:1200,incurred_on:'2026-11-10',status:'approved',...extra});
const input=(extra={})=>({organizationId:id(1),periodStart:'2026-11-01',periodEnd:'2026-12-01',generatedAt:'2026-12-01T01:00:00.000Z',payments:[payment()],expenses:[expense()],...extra});
const invalid=/Invalid synthetic archive projection/;
const paymentsCsv=a=>a.files['payment_reconciliation.csv'].toString();
const expenseCsv=a=>a.files['expenses.csv'].toString();
const invoiceRefs=a=>paymentsCsv(a).trim().split('\r\n').slice(1).map(r=>r.split(',')[1]);

test('OA-I01 classifies only exact reviewed finance source projections',()=>{
 const p=archiveSourcePolicy('public.oa_payments');
 assert.equal(p.file,'payment_reconciliation.csv');assert.equal(p.dateField,'created_at');
 assert.equal(archiveSourcePolicy('public.oa_expenses').file,'expenses.csv');
 assert.ok(Object.isFrozen(p)&&Object.isFrozen(p.fields));
 for(const s of ['public.oa_contacts','public.oa_appointments','public.oa_invoice_lines','public.oa_invoices','oa_private.workforce_identities','oa_private.checkin_credentials','orange_app.members','auth.users','payments','public.oa_payments.extra','PUBLIC.OA_PAYMENTS','__proto__','constructor',null,{}])assert.equal(archiveSourcePolicy(s),null);
 assert.ok(!p.fields.includes('external_reference'));
 assert.ok(!archiveSourcePolicy('public.oa_expenses').fields.includes('category'));
});
test('OA-I01 prepares two fixed CSV files and verifies actual byte checksums',()=>{
 const a=prepareSyntheticFinanceArchive(input());
 assert.deepEqual(Object.keys(a.files).sort(),['expenses.csv','payment_reconciliation.csv']);
 assert.equal(a.manifest.schema_version,'synthetic-finance-projection-v1');
 assert.equal(a.manifest.period_start,'2026-11-01T00:00:00.000Z');
 assert.equal(a.manifest.period_end,'2026-12-01T00:00:00.000Z');
 assert.deepEqual(a.manifest.files.map(f=>[f.name,f.rows]),[['expenses.csv',1],['payment_reconciliation.csv',1]]);
 assert.equal(verifyExportManifest(a.manifest,a.files),true);
 assert.match(paymentsCsv(a),/amount_cents,method,status,deposited_at\r\n/);
 assert.match(paymentsCsv(a),/"2900","cash","succeeded","2026-11-10T12:00:00.000Z"/);
 assert.match(expenseCsv(a),/,"","1200","2026-11-10","approved"/);
});
test('OA-I01 omits source identities and retains pseudonymous links only within one package',()=>{
 const args=input({payments:[payment(),payment({id:id(6)})]});
 const a=prepareSyntheticFinanceArchive(args),b=prepareSyntheticFinanceArchive(args);
 const all=JSON.stringify(a.manifest)+paymentsCsv(a)+expenseCsv(a);
 for(let n=1;n<=6;n++)assert.ok(!all.includes(id(n)));
 assert.match(invoiceRefs(a)[0],/^"ref_[0-9a-f]{64}"$/);
 assert.equal(invoiceRefs(a)[0],invoiceRefs(a)[1]);
 assert.notEqual(invoiceRefs(a)[0],invoiceRefs(b)[0]);
 assert.notEqual(a.manifest.export_id,b.manifest.export_id);
 assert.notEqual(paymentsCsv(a).split('\r\n')[1].split(',')[0],invoiceRefs(a)[0]);
});
test('OA-I01 denies extra columns including credentials and unreviewed free text',()=>{
 for(const extra of [{external_reference:'fictional_reference'},{clinical_note:'fictional'},{password:'fictional'},{email:'synthetic@example.invalid'},{contact_id:id(8)}]){
  assert.throws(()=>prepareSyntheticFinanceArchive(input({payments:[payment(extra)]})),invalid);
 }
 for(const extra of [{category:'unreviewed'},{memo:'fictional note'},{vendor_name:'Fictional Vendor'}]){
  assert.throws(()=>prepareSyntheticFinanceArchive(input({expenses:[expense(extra)]})),invalid);
 }
 assert.throws(()=>prepareSyntheticFinanceArchive({...input(),credentials:'fictional'}),invalid);
});
test('OA-I01 denies cross-organization rows and malformed identities',()=>{
 assert.throws(()=>prepareSyntheticFinanceArchive(input({payments:[payment({organization_id:id(9)})]})),invalid);
 assert.throws(()=>prepareSyntheticFinanceArchive(input({expenses:[expense({organization_id:id(9)})]})),invalid);
 assert.throws(()=>prepareSyntheticFinanceArchive(input({organizationId:'fictional'})),invalid);
 assert.throws(()=>prepareSyntheticFinanceArchive(input({payments:[payment({invoice_id:null})]})),invalid);
 assert.throws(()=>prepareSyntheticFinanceArchive(input({expenses:[expense({vendor_id:'fictional'})]})),invalid);
});
test('OA-I01 rejects duplicate canonical row identifiers in either dataset',()=>{
 assert.throws(()=>prepareSyntheticFinanceArchive(input({payments:[payment(),payment()]})),invalid);
 assert.throws(()=>prepareSyntheticFinanceArchive(input({expenses:[expense(),expense()]})),invalid);
});
test('OA-I01 enforces exact amount and status types without numeric coercion',()=>{
 for(const amount of [-1,0,1.5,'10',Infinity,Number.MAX_SAFE_INTEGER+1])assert.throws(()=>prepareSyntheticFinanceArchive(input({payments:[payment({amount_cents:amount})]})),invalid);
 for(const amount of [-1,1.5,'10',NaN])assert.throws(()=>prepareSyntheticFinanceArchive(input({expenses:[expense({amount_cents:amount})]})),invalid);
 for(const extra of [{method:'=FORMULA'},{status:'approved'},{deposited_at:'2026-11-10'}])assert.throws(()=>prepareSyntheticFinanceArchive(input({payments:[payment(extra)]})),invalid);
 assert.throws(()=>prepareSyntheticFinanceArchive(input({expenses:[expense({status:'succeeded'})]})),invalid);
});
test('OA-I01 validates UTC dates and half-open selection periods',()=>{
 for(const date of ['2026-11-01T00:00:00.000Z','2026-11-30T23:59:59.999Z'])assert.doesNotThrow(()=>prepareSyntheticFinanceArchive(input({payments:[payment({created_at:date})]})));
 for(const date of ['2026-10-31T23:59:59.999Z','2026-12-01T00:00:00.000Z','2026-11-31T00:00:00.000Z','2026-11-10T00:00:00+01:00'])assert.throws(()=>prepareSyntheticFinanceArchive(input({payments:[payment({created_at:date})]})),invalid);
 for(const date of ['2026-11-31','2026-12-01','2026-10-31'])assert.throws(()=>prepareSyntheticFinanceArchive(input({expenses:[expense({incurred_on:date})]})),invalid);
 for(const extra of [{periodStart:'2026-02-30'},{periodEnd:'2026-11-01'},{generatedAt:at},{periodStart:'2026-11-01T00:00:00.000Z'}])assert.throws(()=>prepareSyntheticFinanceArchive(input(extra)),invalid);
});
test('OA-I01 retains allowed nullable fields and zero expenses without fabricated values',()=>{
 const a=prepareSyntheticFinanceArchive(input({payments:[payment({deposited_at:null,status:'pending'})],expenses:[expense({vendor_id:null,amount_cents:0,status:'draft'})]}));
 assert.match(paymentsCsv(a),/"pending",""\r\n$/);
 assert.match(expenseCsv(a),/,"","","0","2026-11-10","draft"\r\n$/);
 assert.equal(verifyExportManifest(a.manifest,a.files),true);
});
test('OA-I01 rejects malformed collections, accessors and non-data records',()=>{
 let invoked=false;
 const row=payment();Object.defineProperty(row,'method',{enumerable:true,get(){invoked=true;return 'cash';}});
 assert.throws(()=>prepareSyntheticFinanceArchive(input({payments:[row]})),invalid);assert.equal(invoked,false);
 const withSymbol=payment();withSymbol[Symbol('extra')]=true;
 const missing=payment();delete missing.method;
 const hidden=payment();Object.defineProperty(hidden,'method',{enumerable:false});
 for(const rows of [[withSymbol],[missing],[hidden],[Object.create(payment())],Array(1),Array(10001).fill(payment()),null,{}])assert.throws(()=>prepareSyntheticFinanceArchive(input({payments:rows})),invalid);
 const getterArray=[];Object.defineProperty(getterArray,'0',{enumerable:true,get(){invoked=true;return payment();}});
 assert.throws(()=>prepareSyntheticFinanceArchive(input({payments:getterArray})),invalid);assert.equal(invoked,false);
});
test('OA-I01 records explicit empty selected datasets without inventing transactions',()=>{
 const a=prepareSyntheticFinanceArchive(input({payments:[],expenses:[]}));
 assert.deepEqual(a.manifest.files.map(f=>f.rows),[0,0]);
 assert.equal(paymentsCsv(a).trim().split('\r\n').length,1);
 assert.equal(expenseCsv(a).trim().split('\r\n').length,1);
 assert.equal(verifyExportManifest(a.manifest,a.files),true);
 const incomplete=input();delete incomplete.expenses;
 assert.throws(()=>prepareSyntheticFinanceArchive(incomplete),invalid);
});
test('OA-I01 detects altered bytes, missing files and additional files via existing verifier',()=>{
 const a=prepareSyntheticFinanceArchive(input());
 const altered={...a.files,'expenses.csv':Buffer.from(a.files['expenses.csv'])};
 altered['expenses.csv'][0]^=1;
 assert.equal(verifyExportManifest(a.manifest,altered),false);
 assert.equal(verifyExportManifest(a.manifest,{'expenses.csv':a.files['expenses.csv']}),false);
 assert.equal(verifyExportManifest(a.manifest,{...a.files,'other.csv':Buffer.from('fictional')}),false);
});
