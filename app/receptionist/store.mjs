
import { DatabaseSync } from "node:sqlite";
import {createHash,randomUUID} from "node:crypto";
import {fresh,step,validateEvent} from "./engine.mjs";
import {installStaffTables,transition,simulateNotification} from "./staff.mjs";
import {installSmsFixtureTables,validateFixture,beforeFixture,afterFixture,cancelPending,redundantStop,retainSmsHistory} from "./sms-fixture.mjs";
const json=JSON.stringify;
export class DemoStore {
 constructor(path=":memory:",catalog={}) {
  this.db=new DatabaseSync(path);this.catalog=catalog;
  this.db.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,state TEXT NOT NULL,updated INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,fingerprint TEXT NOT NULL,result TEXT NOT NULL); CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY,body TEXT NOT NULL,status TEXT NOT NULL,created INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS outbox(request_id TEXT PRIMARY KEY REFERENCES requests(id),status TEXT NOT NULL);");
  installStaffTables(this.db);
  this.db.exec("CREATE TABLE IF NOT EXISTS sms_consent(contact TEXT PRIMARY KEY,stopped INTEGER NOT NULL);");
  installSmsFixtureTables(this.db);
 }
 handle(event,now=Date.now(),fixture=null){
  validateEvent(event);
  if(!Number.isSafeInteger(now)||now<0)throw Error("Invalid clock");
  const key=event.channel+":"+event.eventId, sid=event.channel+":"+event.sessionId;
  const contact=event.channel==="sms"?(event.contactId??event.sessionId):null;
  if(contact!==null&&!/^demo-[a-zA-Z0-9_-]{1,80}$/.test(contact))throw Error("Invalid synthetic contact");
  if(fixture!==null)validateFixture(event,fixture);
  const parts=[event.channel,event.sessionId,event.type,event.text??null,event.confidence??null,contact];if(fixture!==null)parts.push(fixture.transport,fixture.sender,fixture.sequence);
  const fp=createHash("sha256").update(json(parts)).digest("hex");
  this.db.exec("BEGIN IMMEDIATE");
  try {
   if(fixture!==null)retainSmsHistory(this.db,now);
   const prev=this.db.prepare("SELECT fingerprint,result FROM events WHERE id=?").get(key);
   if(prev){if(prev.fingerprint!==fp)throw Error("Event ID conflict");const prior=JSON.parse(prev.result);if(Number.isSafeInteger(prior.contentVersion)&&this.catalog?.isCurrent?.(prior.contentVersion,now)!==true){prior.message=null;prior.contentStale=true}this.db.exec("COMMIT");return {...prior,replayed:true}}
   if(fixture!==null){const redundant=redundantStop(this.db,event,fixture,now);if(redundant){this.db.exec("COMMIT");return redundant}}
   const previousStopped=fixture!==null?beforeFixture(this.db,event,fixture,now):false;
   const row=this.db.prepare("SELECT state,updated FROM sessions WHERE id=?").get(sid);
   let state=row?JSON.parse(row.state):fresh();
   if(row&&now<row.updated)throw Error("Event clock regression");
   if(row&&now-row.updated>15*60*1000){const stopped=state.stopped;state={...fresh(state.lang),stopped}}
   if(contact!==null){const consent=this.db.prepare("SELECT stopped FROM sms_consent WHERE contact=?").get(contact);if(consent)state.stopped=Boolean(consent.stopped)}
   const approved=typeof this.catalog?.view==="function"?this.catalog.view(now):null;
   const r=step(state,event,approved?.prices??this.catalog,approved);
   if(contact!==null&&["opt_in","opt_out"].includes(r.action))this.db.prepare("INSERT INTO sms_consent VALUES (?,?) ON CONFLICT(contact) DO UPDATE SET stopped=excluded.stopped").run(contact,r.state.stopped?1:0);
   let requestId=null;
   if(r.request){
    requestId="demo-"+randomUUID();
    this.db.prepare("INSERT INTO requests VALUES (?,?,?,?)").run(requestId,json(r.request),"NEW",now);
    this.db.prepare("INSERT INTO outbox VALUES (?,?)").run(requestId,"SIMULATED_PENDING");
   }
   this.db.prepare("INSERT INTO sessions VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state,updated=excluded.updated").run(sid,json(r.state),now);
   const result={message:r.message,action:r.action,requestId,phase:r.state.phase,lang:r.state.lang,synthetic:true,...(Number.isSafeInteger(r.contentVersion)?{contentVersion:r.contentVersion}:{})};
   if(fixture!==null)result.smsMessageId=afterFixture(this.db,event,result,previousStopped,now);
   else if(contact!==null&&r.action==="opt_out")cancelPending(this.db,contact);
   this.db.prepare("INSERT INTO events VALUES (?,?,?)").run(key,fp,json(result));
   this.db.exec("COMMIT");return result;
  }catch(error){this.db.exec("ROLLBACK");throw error}
 }
 transition(action){return transition(this.db,action)}
 notification(action){return simulateNotification(this.db,action)}
 inbox(){return this.db.prepare("SELECT r.id,r.body,r.status,r.created,o.status AS notification,a.assignee FROM requests r JOIN outbox o ON o.request_id=r.id LEFT JOIN staff_assignment a ON a.request_id=r.id ORDER BY r.created,r.id").all().map(r=>({...r,body:JSON.parse(r.body)}))}
 close(){this.db.close()}
}
