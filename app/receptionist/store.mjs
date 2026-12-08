
import { DatabaseSync } from "node:sqlite";
import {createHash,randomUUID} from "node:crypto";
import {fresh,step,validateEvent} from "./engine.mjs";
import {installStaffTables,transition,simulateNotification} from "./staff.mjs";
const json=JSON.stringify;
export class DemoStore {
 constructor(path=":memory:",catalog={}) {
  this.db=new DatabaseSync(path);this.catalog=catalog;
  this.db.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,state TEXT NOT NULL,updated INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,fingerprint TEXT NOT NULL,result TEXT NOT NULL); CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY,body TEXT NOT NULL,status TEXT NOT NULL,created INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS outbox(request_id TEXT PRIMARY KEY REFERENCES requests(id),status TEXT NOT NULL);");
  installStaffTables(this.db);
 }
 handle(event,now=Date.now()){
  validateEvent(event);
  if(!Number.isSafeInteger(now)||now<0)throw Error("Invalid clock");
  const key=event.channel+":"+event.eventId, sid=event.channel+":"+event.sessionId;
  const fp=createHash("sha256").update(json([event.channel,event.sessionId,event.type,event.text??null,event.confidence??null])).digest("hex");
  this.db.exec("BEGIN IMMEDIATE");
  try {
   const prev=this.db.prepare("SELECT fingerprint,result FROM events WHERE id=?").get(key);
   if(prev){if(prev.fingerprint!==fp)throw Error("Event ID conflict");this.db.exec("COMMIT");return {...JSON.parse(prev.result),replayed:true}}
   const row=this.db.prepare("SELECT state,updated FROM sessions WHERE id=?").get(sid);
   let state=row?JSON.parse(row.state):fresh();
   if(row&&now<row.updated)throw Error("Event clock regression");
   if(row&&now-row.updated>15*60*1000){const stopped=state.stopped;state={...fresh(state.lang),stopped}}
   const r=step(state,event,this.catalog);
   let requestId=null;
   if(r.request){
    requestId="demo-"+randomUUID();
    this.db.prepare("INSERT INTO requests VALUES (?,?,?,?)").run(requestId,json(r.request),"NEW",now);
    this.db.prepare("INSERT INTO outbox VALUES (?,?)").run(requestId,"SIMULATED_PENDING");
   }
   this.db.prepare("INSERT INTO sessions VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state,updated=excluded.updated").run(sid,json(r.state),now);
   const result={message:r.message,action:r.action,requestId,synthetic:true};
   this.db.prepare("INSERT INTO events VALUES (?,?,?)").run(key,fp,json(result));
   this.db.exec("COMMIT");return result;
  }catch(error){this.db.exec("ROLLBACK");throw error}
 }
 transition(action){return transition(this.db,action)}
 notification(action){return simulateNotification(this.db,action)}
 inbox(){return this.db.prepare("SELECT r.id,r.body,r.status,r.created,o.status AS notification,a.assignee FROM requests r JOIN outbox o ON o.request_id=r.id LEFT JOIN staff_assignment a ON a.request_id=r.id ORDER BY r.created,r.id").all().map(r=>({...r,body:JSON.parse(r.body)}))}
 close(){this.db.close()}
}
