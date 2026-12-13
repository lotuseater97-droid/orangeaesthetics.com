import test from 'node:test';
import assert from 'node:assert/strict';
import {createCipheriv,createHash,randomBytes} from 'node:crypto';
import {prepareSyntheticFinanceArchive} from '../lib/archive-classification.mjs';
import {verifyExportManifest} from '../lib/export-manifest.mjs';
import {sealSyntheticFinanceArchive,openSyntheticFinanceArchive} from '../lib/synthetic-backup.mjs';

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const at='2026-11-10T12:00:00.000Z';
const organization=id(1);
const key=randomBytes(32);
const magic=Buffer.from('OA-SYNTH-FIN-1\0','ascii');
const offset=magic.length+12;
const reject=/^Invalid synthetic archive$/;
const payment={id:id(2),organization_id:organization,invoice_id:id(3),amount_cents:2900,method:'cash',status:'succeeded',deposited_at:at,created_at:at};
const expense={id:id(4),organization_id:organization,vendor_id:id(5),amount_cents:1200,incurred_on:'2026-11-10',status:'approved'};
const input=(extra={})=>({organizationId:organization,periodStart:'2026-11-01',periodEnd:'2026-12-01',generatedAt:'2026-12-01T01:00:00.000Z',payments:[{...payment}],expenses:[{...expense}],...extra});
const seal=(args=input())=>sealSyntheticFinanceArchive(args,key);
const open=(bytes,k=key,org=organization)=>openSyntheticFinanceArchive(bytes,k,org);
function invalid(fn){assert.throws(fn,{message:reject});}
function payload(){
 const a=prepareSyntheticFinanceArchive(input());
 return {manifest:a.manifest,files:Object.fromEntries(Object.entries(a.files).map(([n,b])=>[n,b.toString('base64')]))};
}
// Test-only authenticated malformed fixtures. Not exposed by application code.
function fixture(raw){
 const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,nonce,{authTagLength:16});
 cipher.setAAD(Buffer.concat([magic,Buffer.from(organization,'ascii')]));
 return Buffer.concat([magic,nonce,cipher.update(Buffer.isBuffer(raw)?raw:Buffer.from(raw,'utf8')),cipher.final(),cipher.getAuthTag()]);
}
function tampered(change){const p=payload();change(p);return fixture(JSON.stringify(p));}
function rewriteFile(p,name,edit){
 const bytes=Buffer.from(edit(Buffer.from(p.files[name],'base64').toString('utf8')),'utf8');
 p.files[name]=bytes.toString('base64');
 p.manifest.files.find(e=>e.name===name).sha256=createHash('sha256').update(bytes).digest('hex');
}

test('OA-I02 encrypts classified finance projections and verifies restored in-memory bytes',()=>{
 const envelope=seal(),a=open(envelope);
 assert.ok(envelope.subarray(0,magic.length).equals(magic));
 assert.equal(a.manifest.schema_version,'synthetic-finance-projection-v1');
 assert.deepEqual(a.manifest.files.map(e=>[e.name,e.rows]),[['expenses.csv',1],['payment_reconciliation.csv',1]]);
 assert.equal(verifyExportManifest(a.manifest,a.files),true);
 assert.match(a.files['payment_reconciliation.csv'].toString(),/"2900","cash","succeeded"/);
 assert.match(a.files['expenses.csv'].toString(),/,,"1200","2026-11-10","approved"/);
 for(const value of ['payment_reconciliation.csv','amount_cents',organization,'"2900"'])assert.ok(!envelope.includes(Buffer.from(value)));
});
test('OA-I02 supports explicit empty datasets and nullable projection fields',()=>{
 const empty=open(seal(input({payments:[],expenses:[]})));
 assert.deepEqual(empty.manifest.files.map(e=>e.rows),[0,0]);
 assert.equal(verifyExportManifest(empty.manifest,empty.files),true);
 const a=open(seal(input({payments:[{...payment,deposited_at:null,status:'pending'}],expenses:[{...expense,vendor_id:null,amount_cents:0,status:'draft'}]})));
 assert.match(a.files['payment_reconciliation.csv'].toString(),/"pending",\r\n$/);
 assert.match(a.files['expenses.csv'].toString(),/,,,"0","2026-11-10","draft"\r\n$/);
});
test('OA-I02 generates a fresh nonce per archive and leaves the caller key intact',()=>{
 const before=Buffer.from(key),a=seal(),b=seal();
 assert.notDeepEqual(a.subarray(magic.length,offset),b.subarray(magic.length,offset));
 assert.notDeepEqual(a,b);
 open(a);open(b);assert.deepEqual(key,before);
});
test('OA-I02 rejects wrong keys and independently supplied organization context',()=>{
 const a=seal();
 invalid(()=>open(a,randomBytes(32)));invalid(()=>open(a,key,id(9)));invalid(()=>open(a,key,'invalid'));invalid(()=>open(a,key,organization+'\n'));
 const other=id(9),b=seal(input({organizationId:other,payments:[],expenses:[]}));
 invalid(()=>open(b));assert.equal(open(b,key,other).manifest.files[0].rows,0);
});
test('OA-I02 rejects modification of header, nonce, ciphertext and tag',()=>{
 const a=seal();
 for(const i of [0,magic.length-1,magic.length,offset,offset+10,a.length-1]){
  const changed=Buffer.from(a);changed[i]^=1;invalid(()=>open(changed));
 }
});
test('OA-I02 rejects truncated, extended, unsupported or oversized envelopes',()=>{
 const a=seal();
 for(const v of [Buffer.alloc(0),a.subarray(0,offset),a.subarray(0,-1),Buffer.concat([a,Buffer.from([0])]),Buffer.alloc(offset+16+8*1024*1024+1),a.toString('base64'),null])invalid(()=>open(v));
});
test('OA-I02 accepts only 32-byte Buffer keys and valid projection input',()=>{
 for(const v of [null,Buffer.alloc(31),Buffer.alloc(33),new Uint8Array(32),'x'.repeat(32)]){
  invalid(()=>sealSyntheticFinanceArchive(input(),v));invalid(()=>open(seal(),v));
 }
 invalid(()=>seal(input({payments:[{...payment,clinical_note:'fictional'}]})));
 invalid(()=>seal(input({expenses:[{...expense,organization_id:id(9)}]})));
 let accessed=false;const bad=input();Object.defineProperty(bad,'organizationId',{get(){accessed=true;return organization;}});
 invalid(()=>seal(bad));assert.equal(accessed,false);
});
test('OA-I02 authenticates before parsing and rejects noncanonical authenticated payloads',()=>{
 for(const raw of ['not json','null','{}','{"manifest":{},"manifest":{},"files":{}}',' '+JSON.stringify(payload()),Buffer.from([0xff,0xfe])])invalid(()=>open(fixture(raw)));
 const duplicate=JSON.stringify(payload()).replace('{"manifest":','{"manifest":{},"manifest":');
 invalid(()=>open(fixture(duplicate)));
 const a=open(fixture(JSON.stringify(payload())));assert.equal(verifyExportManifest(a.manifest,a.files),true);
});
test('OA-I02 rejects authenticated packages with extra or missing fields and files',()=>{
 for(const change of [p=>p.extra=true,p=>p.manifest.extra=true,p=>p.manifest.files[0].extra=true,p=>p.files['contacts.csv']='',p=>delete p.files['expenses.csv'],p=>p.manifest.files.pop(),p=>p.manifest.files.push(p.manifest.files[0]),p=>p.manifest.files.reverse()])invalid(()=>open(tampered(change)));
});
test('OA-I02 rejects authenticated schema, period and count mismatches',()=>{
 for(const change of [p=>p.manifest.schema_version='other',p=>p.manifest.export_id='invalid',p=>p.manifest.generated_at=at,p=>p.manifest.period_start='2026-11-01T01:00:00.000Z',p=>p.manifest.period_end=p.manifest.period_start,p=>p.manifest.files[0].rows=0,p=>p.manifest.files[0].rows=10001,p=>p.manifest.files[0].rows=-1,p=>p.manifest.files[0].rows='1'])invalid(()=>open(tampered(change)));
});
test('OA-I02 rejects authenticated checksum and encoding discrepancies',()=>{
 for(const change of [p=>p.manifest.files[0].sha256='0'.repeat(64),p=>p.manifest.files[0].sha256='invalid',p=>p.files['expenses.csv']+='\n',p=>p.files['expenses.csv']='not base64'])invalid(()=>open(tampered(change)));
});
test('OA-I02 enforces classified CSV fields even with recomputed authenticated checksums',()=>{
 const examples=[
  ['expenses.csv',s=>s.replace('category,','memo,')],
  ['expenses.csv',s=>s.replace(',,"1200"',',"unreviewed","1200"')],
  ['expenses.csv',s=>s.replace('2026-11-10','2026-12-01')],
  ['expenses.csv',s=>s.replace('2026-11-10','2026-11-31')],
  ['expenses.csv',s=>s.replace('"1200"','"9007199254740992"')],
  ['payment_reconciliation.csv',s=>s.replace('"cash"','"unreviewed"')],
  ['payment_reconciliation.csv',s=>s.replace('"cash"','"cash"\n')],
  ['payment_reconciliation.csv',s=>s.replace(/ref_[a-f0-9]{64}"/,'$&\n')],
  ['expenses.csv',s=>s.replace('"1200"','"01200"')],
  ['payment_reconciliation.csv',s=>s.replace('"succeeded"','"approved"')],
  ['payment_reconciliation.csv',s=>s.replace('"2900"','"0"')],
  ['payment_reconciliation.csv',s=>s.replace(at,'2026-11-31T00:00:00.000Z')],
  ['payment_reconciliation.csv',s=>s.replace(/ref_[a-f0-9]{64}/,id(2))]
 ];
 for(const [name,edit] of examples)invalid(()=>open(tampered(p=>rewriteFile(p,name,edit))));
});
test('OA-I02 rejects duplicate rows despite a recomputed count and checksum',()=>{
 invalid(()=>open(tampered(p=>{
  rewriteFile(p,'expenses.csv',s=>s+s.split('\r\n')[1]+'\r\n');
  p.manifest.files[0].rows=2;
 })));
});
test('OA-I02 recovered bytes remain independently verifiable after opening',()=>{
 const a=open(seal()),files={...a.files,'expenses.csv':Buffer.from(a.files['expenses.csv'])};
 files['expenses.csv'][0]^=1;
 assert.equal(verifyExportManifest(a.manifest,files),false);
 assert.equal(verifyExportManifest(a.manifest,a.files),true);
});

test('OA-I02 handles both full bounded synthetic datasets',()=>{
 const a=open(seal(input({payments:Array.from({length:10000},(_,i)=>({...payment,id:id(100+i)})),expenses:Array.from({length:10000},(_,i)=>({...expense,id:id(20100+i)}))})));
 assert.deepEqual(a.manifest.files.map(e=>e.rows),[10000,10000]);
 assert.equal(verifyExportManifest(a.manifest,a.files),true);
});
