import test from "node:test";import assert from "node:assert/strict";
import {DemoStore} from "../store.mjs";import {FixtureSmsTransport,SMS_LIMITS} from "../sms-fixture.mjs";
const sender="+12025550101",contact="demo-sms-12025550101";
function fixture(){const store=new DemoStore(),t=new FixtureSmsTransport({synthetic:true,store,senders:[sender]});return {store,t,send:(sequence,text,now=sequence)=>t.receive({synthetic:true,sender,sequence,text,now,providerEventId:"demo-"+sequence})}}
test("pending capacity fails atomically, STOP still cancels and duplicate STOP does not grow history",()=>{
 const {store,t,send}=fixture();try{
 send(1,"hours",1);
 for(let i=1;i<SMS_LIMITS.pendingPerContact;i++)t.staffReply({synthetic:true,sender,actor:"demo-staff-a",messageId:"demo-manual-"+i,now:2});
 assert.throws(()=>send(2,"hours",3),/capacity/);assert.equal(t.dashboard(3).contacts[0].lastSequence,1);
 assert.equal(send(3,"STOP",4).action,"opt_out");
 const before=store.db.prepare("SELECT count(*) AS n FROM events").get().n;
 for(let i=4;i<104;i++){const r=send(i,"STOP",i+1);assert.equal(r.action,"opt_out");assert.equal(r.smsMessageId,null)}
 assert.equal(store.db.prepare("SELECT count(*) AS n FROM events").get().n,before);
 assert.equal(t.dashboard(105).contacts[0].lastSequence,103);
 assert.throws(()=>send(102,"START",106),/Stale/);
 assert.equal(t.outbox().filter(x=>x.status==="SIMULATED_PENDING").length,1)
 }finally{store.close()}
});
test("history cap preserves STOP and existing deduplication without deleting request evidence",()=>{
 const {store,t,send}=fixture();try{
 const first=send(1,"hours",1);
 store.db.exec("BEGIN");const insert=store.db.prepare("INSERT INTO sms_fixture_inbound VALUES (?,?,?,?,?)");
 for(let i=1;i<SMS_LIMITS.historyPerContact;i++)insert.run("demo-fill-"+i,contact,i,"fixture",1);
 store.db.exec("COMMIT");
 assert.throws(()=>send(2,"callback",3),/history capacity/);assert.equal(send(1,"hours",4).smsMessageId,first.smsMessageId);
 assert.equal(send(3,"STOP",5).action,"opt_out");assert.equal(t.dashboard(5).contacts[0].stopped,true);assert.throws(()=>send(4,"START",6),/history capacity/)
 }finally{store.close()}
});
test("expired message text is redacted while IDs, consent, request and receipt replay survive",()=>{
 const {store,t,send}=fixture();try{
 send(1,"callback");send(2,"2025550101");const r=send(3,"yes");
 const receipt={synthetic:true,messageId:r.smsMessageId,receiptId:"demo-delivery",success:true,now:4};t.delivery(receipt);
 const now=SMS_LIMITS.retentionMs+10;const maintenance=t.recoverPending(now);
 assert.equal(maintenance.redactedInbound,3);assert.equal(maintenance.redactedOutbox,1);
 assert.equal(t.dashboard(now).inbound.every(x=>x.body==="[expired synthetic message]"),true);
 const replay=send(3,"yes",now);assert.equal(replay.requestId,r.requestId);assert.equal(replay.message,null);assert.equal(replay.historyRedacted,true);
 assert.equal(store.inbox().length,1);assert.equal(t.delivery({...receipt,now}).replayed,true);
 for(let i=0;i<100;i++)assert.equal(t.delivery({...receipt,receiptId:"demo-late-"+i,now}).ignoredTerminal,true);
 assert.equal(store.db.prepare("SELECT count(*) AS n FROM sms_fixture_receipts").get().n,1)
 }finally{store.close()}
});
