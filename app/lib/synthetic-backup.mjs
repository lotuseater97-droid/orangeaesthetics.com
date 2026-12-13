// Synthetic-only encrypted finance projection. Not a database snapshot,
// authorization boundary, backup scheduler, storage or production key manager.
import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {prepareSyntheticFinanceArchive} from './archive-classification.mjs';
import {verifyExportManifest} from './export-manifest.mjs';

const magic=Buffer.from('OA-SYNTH-FIN-1\0','ascii');
const nonceLength=12,tagLength=16,maxPayload=8*1024*1024,maxRows=10000;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const names=['expenses.csv','payment_reconciliation.csv'];
const schema='synthetic-finance-projection-v1';
const ref=/^"ref_[0-9a-f]{64}"$/;
const headers={
 'expenses.csv':'id,vendor_id,category,amount_cents,incurred_on,status',
 'payment_reconciliation.csv':'id,invoice_id,amount_cents,method,status,deposited_at'
};
function invalid(){throw new Error('Invalid synthetic archive');}
function isUuid(v){return typeof v==='string'&&v.length===36&&uuid.test(v);}
function isUtc(v){return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;}
function exact(v,keys){return v!==null&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));}
function requireKey(key){if(!Buffer.isBuffer(key)||key.length!==32)invalid();return Buffer.from(key);}
function aad(organizationId){if(!isUuid(organizationId))invalid();return Buffer.concat([magic,Buffer.from(organizationId,'ascii')]);}
function quotedCents(v,min){return /^"(?:0|[1-9][0-9]{0,15})"$/.test(v)&&Number.isSafeInteger(Number(v.slice(1,-1)))&&Number(v.slice(1,-1))>=min;}
function quotedUtc(v){return v.startsWith('"')&&v.endsWith('"')&&isUtc(v.slice(1,-1));}
function validRows(name,bytes,count,start,end){
 const lines=bytes.toString('utf8').split('\r\n');
 if(lines[0]!==headers[name]||lines.at(-1)!==''||lines.length!==count+2)invalid();
 const seen=new Set();
 for(const line of lines.slice(1,-1)){
  if(/[\r\n]/.test(line))invalid();
  const c=line.split(',');
  if(c.length!==6||!ref.test(c[0])||seen.has(c[0]))invalid();
  seen.add(c[0]);
  if(name==='expenses.csv'){
   if(c[1]!==''&&!ref.test(c[1])||c[2]!==''||!quotedCents(c[3],0)||!/^"\d{4}-\d{2}-\d{2}"$/.test(c[4])||!/^"(?:draft|submitted|approved|paid|rejected)"$/.test(c[5]))invalid();
   const day=c[4].slice(1,-1)+'T00:00:00.000Z';
   if(!isUtc(day)||day<start||day>=end)invalid();
  }else{
   if(!ref.test(c[1])||!quotedCents(c[2],1)||!/^"(?:card|cash|check|other)"$/.test(c[3])||!/^"(?:pending|succeeded|failed|refunded)"$/.test(c[4])||c[5]!==''&&!quotedUtc(c[5]))invalid();
  }
 }
}
function unpack(plain){
 const json=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(plain);
 const value=JSON.parse(json);
 // Only the versioned producer's serialization is supported; reject duplicate
 // object keys, alternate encodings and trailing or leading content.
 if(JSON.stringify(value)!==json||!exact(value,['manifest','files'])||!exact(value.files,names))invalid();
 const m=value.manifest;
 if(!exact(m,['export_id','generated_at','period_start','period_end','schema_version','files'])||!isUuid(m.export_id)||m.schema_version!==schema||![m.generated_at,m.period_start,m.period_end].every(isUtc)||!m.period_start.endsWith('T00:00:00.000Z')||!m.period_end.endsWith('T00:00:00.000Z')||m.period_start>=m.period_end||m.generated_at<m.period_end||!Array.isArray(m.files)||m.files.length!==names.length)invalid();
 const files={};
 try{
  for(const [i,name] of names.entries()){
   const e=m.files[i],encoded=value.files[name];
   if(!exact(e,['name','rows','sha256'])||e.name!==name||!Number.isSafeInteger(e.rows)||e.rows<0||e.rows>maxRows||typeof e.sha256!=='string'||!(/^[a-f0-9]{64}$/).test(e.sha256)||typeof encoded!=='string')invalid();
   const bytes=Buffer.from(encoded,'base64');
   files[name]=bytes;
   if(bytes.toString('base64')!==encoded)invalid();
   validRows(name,bytes,e.rows,m.period_start,m.period_end);
  }
  if(!verifyExportManifest(m,files))invalid();
  for(const e of m.files)Object.freeze(e);
  Object.freeze(m.files);
  return Object.freeze({manifest:Object.freeze(m),files:Object.freeze(files)});
 }catch{for(const bytes of Object.values(files))bytes.fill(0);invalid();}
}

// Envelope: fixed magic/version | 12-byte random nonce | ciphertext | 16-byte tag.
// Organization is authenticated externally supplied context, not an embedded ID.
// No general-purpose seal interface: only the classified synthetic producer.
export function sealSyntheticFinanceArchive(input,key){
 let secret,plain,archive;
 try{
  secret=requireKey(key);
  const context=Object.getOwnPropertyDescriptor(input,'organizationId');
  if(!context||!Object.hasOwn(context,'value'))invalid();
  const associated=aad(context.value);
  archive=prepareSyntheticFinanceArchive(input);
  const files=Object.fromEntries(names.map(name=>[name,archive.files[name].toString('base64')]));
  plain=Buffer.from(JSON.stringify({manifest:archive.manifest,files}),'utf8');
  if(plain.length>maxPayload)invalid();
  const nonce=randomBytes(nonceLength);
  const cipher=createCipheriv('aes-256-gcm',secret,nonce,{authTagLength:tagLength});
  cipher.setAAD(associated);
  const encrypted=Buffer.concat([cipher.update(plain),cipher.final()]);
  return Buffer.concat([magic,nonce,encrypted,cipher.getAuthTag()]);
 }catch{invalid();}
 finally{
  secret?.fill(0);plain?.fill(0);
  if(archive)for(const bytes of Object.values(archive.files))bytes.fill(0);
 }
}

// The caller must already have obtained the expected organization from a
// trusted context. A correct key/context is not proof of owner authorization.
// No plaintext is parsed or returned until GCM authentication succeeds.
export function openSyntheticFinanceArchive(envelope,key,expectedOrganizationId){
 let secret,first,last,plain;
 try{
  secret=requireKey(key);
  const associated=aad(expectedOrganizationId);
  const offset=magic.length+nonceLength;
  if(!Buffer.isBuffer(envelope)||envelope.length<=offset+tagLength||envelope.length>offset+tagLength+maxPayload||!envelope.subarray(0,magic.length).equals(magic))invalid();
  const decipher=createDecipheriv('aes-256-gcm',secret,envelope.subarray(magic.length,offset),{authTagLength:tagLength});
  decipher.setAAD(associated);
  decipher.setAuthTag(envelope.subarray(-tagLength));
  first=decipher.update(envelope.subarray(offset,-tagLength));
  last=decipher.final();
  plain=Buffer.concat([first,last]);
  return unpack(plain);
 }catch{invalid();}
 finally{secret?.fill(0);first?.fill(0);last?.fill(0);plain?.fill(0);}
}
