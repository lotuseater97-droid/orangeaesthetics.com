
const allowed = {NEW:["ASSIGNED","CLOSED"],ASSIGNED:["CONTACT_ATTEMPTED","CLOSED"],CONTACT_ATTEMPTED:["WAITING","RESOLVED","CLOSED"],WAITING:["CONTACT_ATTEMPTED","RESOLVED","CLOSED"],RESOLVED:["ASSIGNED"],CLOSED:["ASSIGNED"]};
const staffId = value => typeof value==="string" && /^demo-staff-[a-zA-Z0-9_-]{1,40}$/.test(value);
export function installStaffTables(db){
 db.exec("CREATE TABLE IF NOT EXISTS staff_assignment(request_id TEXT PRIMARY KEY REFERENCES requests(id),assignee TEXT); CREATE TABLE IF NOT EXISTS staff_history(seq INTEGER PRIMARY KEY,request_id TEXT NOT NULL REFERENCES requests(id),actor TEXT NOT NULL,old_status TEXT NOT NULL,new_status TEXT NOT NULL,created INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS notification_attempts(request_id TEXT PRIMARY KEY REFERENCES requests(id),attempts INTEGER NOT NULL,next_at INTEGER NOT NULL);");
}
export function transition(db,{requestId,actor,next,assignee,now=Date.now()}){
 if(!staffId(actor)||!Number.isSafeInteger(now)||now<0||!Object.hasOwn(allowed,next))throw Error("Invalid synthetic staff action");
 db.exec("BEGIN IMMEDIATE");
 try{
  const row=db.prepare("SELECT status FROM requests WHERE id=?").get(requestId);
  if(!row||!allowed[row.status]?.includes(next))throw Error("Invalid request transition");
  const current=db.prepare("SELECT assignee FROM staff_assignment WHERE request_id=?").get(requestId)?.assignee;
  const assigned=next==="ASSIGNED"?assignee??actor:current;
  if(next==="ASSIGNED"&&!staffId(assigned))throw Error("Invalid assignment");
  if(next!=="ASSIGNED"&&row.status!=="NEW"&&current!==actor)throw Error("Request is assigned to another staff member");
  if(next==="ASSIGNED")db.prepare("INSERT INTO staff_assignment VALUES (?,?) ON CONFLICT(request_id) DO UPDATE SET assignee=excluded.assignee").run(requestId,assigned);
  db.prepare("UPDATE requests SET status=? WHERE id=?").run(next,requestId);
  db.prepare("INSERT INTO staff_history(request_id,actor,old_status,new_status,created) VALUES(?,?,?,?,?)").run(requestId,actor,row.status,next,now);
  db.exec("COMMIT");return {requestId,status:next,assignee:assigned??null};
 }catch(e){db.exec("ROLLBACK");throw e}
}
export function simulateNotification(db,{requestId,success,now=Date.now()}){
 if(typeof success!=="boolean"||!Number.isSafeInteger(now)||now<0)throw Error("Invalid simulated notification");
 db.exec("BEGIN IMMEDIATE");
 try{
  const row=db.prepare("SELECT status FROM outbox WHERE request_id=?").get(requestId);
  if(!row)throw Error("Unknown notification");
  if(["SIMULATED_DELIVERED","SIMULATED_FAILED"].includes(row.status)){db.exec("COMMIT");return {status:row.status,replayed:true}}
  const attempt=db.prepare("SELECT attempts,next_at FROM notification_attempts WHERE request_id=?").get(requestId);
  if(attempt&&now<attempt.next_at)throw Error("Retry not due");
  const count=(attempt?.attempts??0)+1;
  const status=success?"SIMULATED_DELIVERED":count>=3?"SIMULATED_FAILED":"SIMULATED_RETRY";
  const next=success||count>=3?0:now+1000*(2**(count-1));
  db.prepare("INSERT INTO notification_attempts VALUES (?,?,?) ON CONFLICT(request_id) DO UPDATE SET attempts=excluded.attempts,next_at=excluded.next_at").run(requestId,count,next);
  db.prepare("UPDATE outbox SET status=? WHERE request_id=?").run(status,requestId);
  db.exec("COMMIT");return {status,attempts:count,nextAt:next};
 }catch(e){db.exec("ROLLBACK");throw e}
}
