/* Synthetic SMS transport/outbox. No network, credentials, real numbers or actual message delivery. */
import {createHash,randomUUID} from "node:crypto";
import {fictionalPhone,isSmsStop} from "./engine.mjs";
import {planSmsSegments,joinFixtureSegments} from "./sms-segments.mjs";
const ID=/^demo-[A-Za-z0-9_-]{1,80}$/;
const pending=["SIMULATED_PENDING","SIMULATED_RETRY"];
export const SMS_LIMITS=Object.freeze({historyPerContact:4096,pendingPerContact:64,retentionMs:30*86400000});
const REDACTED="[expired synthetic message]";
const count=(db,table,contact)=>db.prepare("SELECT count(*) AS n FROM "+table+" WHERE contact=?").get(contact).n;
const terminal=["SIMULATED_DELIVERED","SIMULATED_FAILED","SIMULATED_CANCELED"];
const clock=now=>{if(!Number.isSafeInteger(now)||now<0)throw Error("Invalid synthetic clock")};
const id=value=>{if(typeof value!=="string"||!ID.test(value))throw Error("Invalid synthetic ID");return value};
const fingerprint=value=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
export function installSmsFixtureTables(db){
 db.exec("CREATE TABLE IF NOT EXISTS sms_fixture_contacts(contact TEXT PRIMARY KEY, last_sequence INTEGER NOT NULL, window_at INTEGER NOT NULL, window_count INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS sms_fixture_outbox(id TEXT PRIMARY KEY, contact TEXT NOT NULL REFERENCES sms_fixture_contacts(contact), body TEXT NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL, attempts INTEGER NOT NULL, next_at INTEGER NOT NULL, created INTEGER NOT NULL, actor TEXT, content_version INTEGER); CREATE TABLE IF NOT EXISTS sms_fixture_receipts(id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, result TEXT NOT NULL); CREATE TABLE IF NOT EXISTS sms_fixture_inbound(id TEXT PRIMARY KEY, contact TEXT NOT NULL REFERENCES sms_fixture_contacts(contact), sequence INTEGER NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL);");
 if(!db.prepare("PRAGMA table_info(sms_fixture_outbox)").all().some(c=>c.name==="content_version"))db.exec("ALTER TABLE sms_fixture_outbox ADD COLUMN content_version INTEGER");
}
export function validateFixture(event,meta){
 if(event.channel!=="sms"||event.type!=="text"||meta?.synthetic!==true||meta.transport!=="fixture"||!Number.isSafeInteger(meta.sequence)||meta.sequence<1||!fictionalPhone(meta.sender)||meta.sender!==fictionalPhone(meta.sender)||event.contactId!=="demo-sms-"+meta.sender.slice(1)||event.sessionId!==event.contactId)throw Error("Invalid synthetic SMS transport metadata");
}
// Repeated STOP does not allocate unbounded event/message records, but still advances the high-water mark.
export function redundantStop(db,event,meta,now){
 if(!isSmsStop(event.text)||!db.prepare("SELECT stopped FROM sms_consent WHERE contact=?").get(event.contactId)?.stopped)return null;
 const previous=db.prepare("SELECT last_sequence,window_at FROM sms_fixture_contacts WHERE contact=?").get(event.contactId);
 if(!previous||now<previous.window_at)throw Error("SMS fixture clock regression");
 db.prepare("UPDATE sms_fixture_contacts SET last_sequence=max(last_sequence,?) WHERE contact=?").run(meta.sequence,event.contactId);
 cancelPending(db,event.contactId,true);
 const row=db.prepare("SELECT state FROM sessions WHERE id=?").get("sms:"+event.sessionId);
 const lang=row?JSON.parse(row.state).lang:"en";
 return {synthetic:true,action:"opt_out",message:null,requestId:null,smsMessageId:null,phase:"menu",lang,redundantStop:true}
}
// Preserve immutable IDs, fingerprints, consent, requests and delivery evidence. Redact only expired message text.
export function retainSmsHistory(db,now){
 clock(now);const cutoff=Math.max(0,now-SMS_LIMITS.retentionMs);
 const eventResult=db.prepare("UPDATE events SET result=json_set(result,'$.message',NULL,'$.historyRedacted',json('true')) WHERE id IN (SELECT 'sms:'||id FROM sms_fixture_inbound WHERE created<? AND body<>?)").run(cutoff,REDACTED);
 const inbound=db.prepare("UPDATE sms_fixture_inbound SET body=? WHERE created<? AND body<>?").run(REDACTED,cutoff,REDACTED);
 const outbox=db.prepare("UPDATE sms_fixture_outbox SET body=? WHERE created<? AND kind<>'manual' AND status IN ('SIMULATED_DELIVERED','SIMULATED_FAILED','SIMULATED_CANCELED') AND body<>?").run(REDACTED,cutoff,REDACTED);
 return {synthetic:true,redactedInbound:Number(inbound.changes),redactedOutbox:Number(outbox.changes),redactedEventResults:Number(eventResult.changes)}
}
export function beforeFixture(db,event,meta,now){
 validateFixture(event,meta);clock(now);
 const contact=event.contactId,stop=isSmsStop(event.text);
 const previous=db.prepare("SELECT * FROM sms_fixture_contacts WHERE contact=?").get(contact);
 if(previous&&meta.sequence<=previous.last_sequence&&!stop)throw Error("Stale SMS fixture sequence");
 if(previous&&now<previous.window_at)throw Error("SMS fixture clock regression");
 const window=previous&&now-previous.window_at<60000?previous.window_at:now;
 const count=previous&&window===previous.window_at?previous.window_count:0;
 if(!stop&&count>=20)throw Error("SMS fixture rate limit");
 if(!stop&&db.prepare("SELECT count(*) AS n FROM sms_fixture_inbound WHERE contact=?").get(contact).n>=SMS_LIMITS.historyPerContact)throw Error("SMS fixture history capacity; archive and start a new isolated workspace");
 db.prepare("INSERT INTO sms_fixture_contacts VALUES (?,?,?,?) ON CONFLICT(contact) DO UPDATE SET last_sequence=excluded.last_sequence,window_at=excluded.window_at,window_count=excluded.window_count").run(contact,Math.max(previous?.last_sequence??0,meta.sequence),window,count+(stop?0:1));
 db.prepare("INSERT INTO sms_fixture_inbound VALUES (?,?,?,?,?)").run(event.eventId,contact,meta.sequence,event.text,now);
 return Boolean(db.prepare("SELECT stopped FROM sms_consent WHERE contact=?").get(contact)?.stopped)
}
export function cancelPending(db,contact,keepStop=false){
 db.prepare("UPDATE sms_fixture_outbox SET status='SIMULATED_CANCELED',next_at=0 WHERE contact=? AND status IN ('SIMULATED_PENDING','SIMULATED_RETRY')"+(keepStop?" AND kind<>'opt_out_confirmation'":"")).run(contact);
}
function enqueue(db,{contact,body,kind,now,actor=null,contentVersion=null,messageId="demo-"+randomUUID()}){
 id(messageId);id(contact);clock(now);
 if(typeof body!=="string"||!body||body.length>1200||!["reply","opt_out_confirmation","help","manual"].includes(kind))throw Error("Invalid synthetic SMS reply");
 planSmsSegments(body);
 if(kind!=="opt_out_confirmation"&&(count(db,"sms_fixture_outbox",contact)>=SMS_LIMITS.historyPerContact||db.prepare("SELECT count(*) AS n FROM sms_fixture_outbox WHERE contact=? AND status IN ('SIMULATED_PENDING','SIMULATED_RETRY')").get(contact).n>=SMS_LIMITS.pendingPerContact))throw Error("SMS fixture queue capacity");
 if(contentVersion!==null&&(!Number.isSafeInteger(contentVersion)||contentVersion<1))throw Error("Invalid content version");
 db.prepare("INSERT INTO sms_fixture_outbox(id,contact,body,kind,status,attempts,next_at,created,actor,content_version) VALUES (?,?,?,?,?,?,?,?,?,?)").run(messageId,contact,body,kind,"SIMULATED_PENDING",0,now,now,actor,contentVersion);
 return messageId
}
export function afterFixture(db,event,result,previousStopped,now){
 if(result.action==="opt_out"){
  cancelPending(db,event.contactId,previousStopped);
  if(previousStopped)return null
 }
 if(result.action==="opt_in")db.prepare("UPDATE sms_fixture_outbox SET status='SIMULATED_CANCELED',next_at=0 WHERE contact=? AND kind='opt_out_confirmation' AND status IN ('SIMULATED_PENDING','SIMULATED_RETRY')").run(event.contactId);
 if(!result.message||result.action==="suppressed")return null;
 return enqueue(db,{contact:event.contactId,body:result.message,kind:result.action==="opt_out"?"opt_out_confirmation":result.action==="help"?"help":"reply",now,contentVersion:result.contentVersion??null})
}
const templates={en:"Orange Aesthetics demo: a staff member would contact you to assist. This is not an appointment confirmation.",es:"Demostración de Orange Aesthetics: el personal se comunicaría con usted. Esto no confirma una cita."};
export class FixtureSmsTransport{
 constructor({synthetic,store,senders}={}){
  if(synthetic!==true||!store?.db||!Array.isArray(senders)||senders.length<1||senders.length>20)throw Error("Explicit synthetic SMS transport required");
  this.store=store;this.senders=new Set(senders.map(sender=>{const normalized=fictionalPhone(sender);if(!normalized||normalized!==sender)throw Error("Only canonical fictional numbers");return normalized}));
 }
 contact(sender){if(!this.senders.has(sender))throw Error("Unknown fixture sender");return "demo-sms-"+sender.slice(1)}
 receive({synthetic,providerEventId,sender,sequence,text,now=Date.now()}={}){
  if(synthetic!==true||typeof text!=="string"||text.length>256)throw Error("Synthetic inbound SMS required");
  const contact=this.contact(sender);id(providerEventId);clock(now);
  return this.store.handle({synthetic:true,channel:"sms",type:"text",sessionId:contact,contactId:contact,eventId:providerEventId,text},now,{synthetic:true,transport:"fixture",sender,sequence})
 }
 receiveMultipart({parts,...event}={}){return this.receive({...event,text:joinFixtureSegments(parts)})}
 recoverPending(now=Date.now()){
  clock(now);const db=this.store.db;db.exec("BEGIN IMMEDIATE");
  try{let canceled=0;for(const row of db.prepare("SELECT id,contact,kind,content_version FROM sms_fixture_outbox WHERE status IN ('SIMULATED_PENDING','SIMULATED_RETRY')").all()){
   if(!this.senders.has("+"+row.contact.slice("demo-sms-".length)))continue;
   const stopped=Boolean(db.prepare("SELECT stopped FROM sms_consent WHERE contact=?").get(row.contact)?.stopped);
   if(stopped&&!["opt_out_confirmation","help"].includes(row.kind)||row.content_version!==null&&this.store.catalog?.isCurrent?.(row.content_version,now)!==true){db.prepare("UPDATE sms_fixture_outbox SET status='SIMULATED_CANCELED',next_at=0 WHERE id=?").run(row.id);canceled++}
  }const retention=retainSmsHistory(db,now);db.exec("COMMIT");return {synthetic:true,canceled,...retention}}catch(e){db.exec("ROLLBACK");throw e}
 }
 outbox(){return this.store.db.prepare("SELECT id,contact,body,kind,status,attempts,next_at,created,actor,content_version FROM sms_fixture_outbox ORDER BY created,id").all()}
 dashboard(now=Date.now()){
  clock(now);const db=this.store.db;
  const contacts=[...this.senders].map(sender=>{const contact=this.contact(sender),r=db.prepare("SELECT last_sequence FROM sms_fixture_contacts WHERE contact=?").get(contact);return {sender,contact,seen:!!r,lastSequence:r?.last_sequence??0,stopped:Boolean(db.prepare("SELECT stopped FROM sms_consent WHERE contact=?").get(contact)?.stopped)}});
  const ids=new Set(contacts.map(c=>c.contact));
  const outbox=db.prepare("SELECT id,contact,body,kind,status,attempts,next_at,created,actor,content_version FROM sms_fixture_outbox ORDER BY created DESC,id DESC LIMIT 100").all().filter(r=>ids.has(r.contact)).map(r=>{const {encoding,segmentCount}=planSmsSegments(r.body);return {...r,encoding,segmentCount,due:pending.includes(r.status)&&r.next_at<=now,contentStale:pending.includes(r.status)&&r.content_version!==null&&!(this.store.catalog?.isCurrent?.(r.content_version,now)===true)}});
  const inbound=db.prepare("SELECT id,contact,sequence,body,created FROM sms_fixture_inbound ORDER BY created DESC,id DESC LIMIT 100").all().filter(r=>ids.has(r.contact));
  return {synthetic:true,now,contacts,outbox,inbound,limits:SMS_LIMITS}
 }
 staffReply({synthetic,sender,actor,messageId,lang="en",now=Date.now()}={}){
  if(synthetic!==true||!/^demo-staff-[A-Za-z0-9_-]{1,40}$/.test(actor??"")||!Object.hasOwn(templates,lang))throw Error("Invalid synthetic staff reply");
  const contact=this.contact(sender),db=this.store.db;id(messageId);clock(now);db.exec("BEGIN IMMEDIATE");
  try{
   const previous=db.prepare("SELECT * FROM sms_fixture_outbox WHERE id=?").get(messageId);
   if(previous){if(previous.contact!==contact||previous.kind!=="manual"||previous.actor!==actor||previous.body!==templates[lang])throw Error("Staff reply ID conflict");db.exec("COMMIT");return {messageId,replayed:true,status:previous.status}}
   if(!db.prepare("SELECT contact FROM sms_fixture_contacts WHERE contact=?").get(contact)||db.prepare("SELECT stopped FROM sms_consent WHERE contact=?").get(contact)?.stopped)throw Error("Fixture contact unavailable or opted out");
   enqueue(db,{contact,body:templates[lang],kind:"manual",actor,now,messageId});
   db.exec("COMMIT");return {messageId,status:"SIMULATED_PENDING"}
  }catch(e){db.exec("ROLLBACK");throw e}
 }
 delivery({synthetic,messageId,receiptId,success,now=Date.now()}={}){
  if(synthetic!==true||typeof success!=="boolean")throw Error("Synthetic delivery required");
  id(messageId);id(receiptId);clock(now);const db=this.store.db,fp=fingerprint([messageId,success]);db.exec("BEGIN IMMEDIATE");
  try{
   const prior=db.prepare("SELECT fingerprint,result FROM sms_fixture_receipts WHERE id=?").get(receiptId);
   if(prior){if(prior.fingerprint!==fp)throw Error("Delivery receipt conflict");db.exec("COMMIT");return {...JSON.parse(prior.result),replayed:true}}
   const row=db.prepare("SELECT * FROM sms_fixture_outbox WHERE id=?").get(messageId);
   if(!row)throw Error("Unknown synthetic SMS");
   if(!this.senders.has("+"+row.contact.slice("demo-sms-".length)))throw Error("Unregistered fixture sender");
   let status=row.status,attempts=row.attempts,nextAt=row.next_at;
   const stopped=Boolean(db.prepare("SELECT stopped FROM sms_consent WHERE contact=?").get(row.contact)?.stopped);
   if(pending.includes(status)){
    if(stopped&&!["opt_out_confirmation","help"].includes(row.kind)||row.content_version!==null&&this.store.catalog?.isCurrent?.(row.content_version,now)!==true){status="SIMULATED_CANCELED";nextAt=0}
    else{
     if(now<nextAt)throw Error("SMS retry not due");
     attempts++;
     status=success?"SIMULATED_DELIVERED":attempts>=3?"SIMULATED_FAILED":"SIMULATED_RETRY";
     nextAt=status==="SIMULATED_RETRY"?now+1000*2**(attempts-1):0;
    }
    db.prepare("UPDATE sms_fixture_outbox SET status=?,attempts=?,next_at=? WHERE id=?").run(status,attempts,nextAt,messageId)
   }else{
    if(!terminal.includes(status))throw Error("Unknown simulated delivery state");
    // Late new receipt IDs cannot grow the ledger or change an already terminal message.
    db.exec("COMMIT");return {synthetic:true,messageId,status,attempts,nextAt,ignoredTerminal:true}
   }
   const result={synthetic:true,messageId,status,attempts,nextAt};
   db.prepare("INSERT INTO sms_fixture_receipts VALUES (?,?,?)").run(receiptId,fp,JSON.stringify(result));
   db.exec("COMMIT");return result
  }catch(e){db.exec("ROLLBACK");throw e}
 }
}
