
import test from "node:test";import assert from "node:assert/strict";import {DemoStore} from "../store.mjs";import {FixtureSmsTransport} from "../sms-fixture.mjs";
const sender="+12025550101",other="+12025550102";
function setup(){const store=new DemoStore(),transport=new FixtureSmsTransport({synthetic:true,store,senders:[sender,other]});const send=(sequence,text,extra={})=>transport.receive({synthetic:true,providerEventId:"demo-sms-"+sequence,sender,sequence,text,now:sequence,...extra});return {store,transport,send}}
test("inbound fixture uses stable verified sender metadata and atomic request/reply queue",()=>{const {store,transport,send}=setup();try{
 send(1,"callback");send(2,"2025550101");const r=send(3,"yes");assert.ok(r.requestId&&r.smsMessageId);assert.equal(store.inbox().length,1);assert.equal(transport.outbox().length,3);
 const replay=send(3,"yes");assert.equal(replay.smsMessageId,r.smsMessageId);assert.equal(replay.requestId,r.requestId);assert.equal(replay.replayed,true);assert.equal(transport.outbox().length,3);
 assert.throws(()=>send(3,"no"),/conflict/);assert.throws(()=>send(2,"hours",{providerEventId:"demo-late",now:4}),/Stale/);
 assert.throws(()=>send(4,"hours",{sender:"+17142222222"}));assert.throws(()=>send(4,"hours",{synthetic:false}));
 }finally{store.close()}});
test("STOP cancels queued replies and suppresses future messages; stale STOP honored, stale START rejected",()=>{const {store,transport,send}=setup();try{
 const first=send(1,"hours");send(2,"callback");const opt=send(3,"STOP");assert.ok(opt.smsMessageId);assert.equal(transport.outbox().filter(x=>x.status==="SIMULATED_CANCELED").length,2);
 assert.equal(send(4,"hours").action,"suppressed");assert.equal(send(5,"STOP").smsMessageId,null);
 assert.throws(()=>transport.staffReply({synthetic:true,sender,actor:"demo-staff-a",messageId:"demo-manual",now:5}),/opted out/);
 const canceled=transport.delivery({synthetic:true,messageId:first.smsMessageId,receiptId:"demo-receipt-1",success:true,now:5});assert.equal(canceled.status,"SIMULATED_CANCELED");
 const ack=transport.delivery({synthetic:true,messageId:opt.smsMessageId,receiptId:"demo-receipt-2",success:true,now:5});assert.equal(ack.status,"SIMULATED_DELIVERED");
 send(6,"START");assert.ok(send(7,"hours").smsMessageId);
 const late=send(2,"STOP",{providerEventId:"demo-late-stop",now:8});assert.equal(late.action,"opt_out");assert.throws(()=>send(4,"START",{providerEventId:"demo-late-start",now:9}),/Stale/);assert.equal(send(9,"hours").action,"suppressed")
 }finally{store.close()}});
test("bounded delivery retries and duplicate receipt conflict",()=>{const {store,transport,send}=setup();try{
 const {smsMessageId:messageId}=send(1,"hours");const deliver=(receiptId,success,now)=>transport.delivery({synthetic:true,messageId,receiptId:"demo-"+receiptId,success,now});
 assert.equal(deliver("r1",false,1).status,"SIMULATED_RETRY");assert.equal(deliver("r1",false,2).replayed,true);assert.throws(()=>deliver("r1",true,2),/conflict/);assert.throws(()=>deliver("r2",true,999),/not due/);assert.equal(deliver("r2",false,1001).attempts,2);assert.equal(deliver("r3",false,3001).status,"SIMULATED_FAILED");assert.equal(deliver("r4",true,5000).status,"SIMULATED_FAILED");
 }finally{store.close()}});
test("staff reply is approved and idempotent; opt-out does not affect another contact",()=>{const {store,transport,send}=setup();try{
 send(1,"hours");send(2,"STOP");send(1,"hours",{sender:other,providerEventId:"demo-other-1",now:3});
 const m={synthetic:true,sender:other,actor:"demo-staff-a",messageId:"demo-manual-2",lang:"es",now:4};
 assert.equal(transport.staffReply(m).status,"SIMULATED_PENDING");assert.equal(transport.staffReply(m).replayed,true);assert.throws(()=>transport.staffReply({...m,lang:"en"}),/conflict/);
 }finally{store.close()}});
test("rate limit never blocks STOP and a failed reply insertion rolls back request",()=>{const {store,transport,send}=setup();try{
 for(let i=1;i<=20;i++)send(i,"hours");assert.throws(()=>send(21,"hours"),/rate limit/);assert.equal(send(22,"STOP").action,"opt_out");
 send(23,"START",{now:60001});send(24,"callback",{now:60002});send(25,"2025550101",{now:60003});
 store.db.exec("CREATE TRIGGER fail_sms BEFORE INSERT ON sms_fixture_outbox BEGIN SELECT RAISE(ABORT,'fixture'); END");
 assert.throws(()=>send(26,"yes",{now:60004}));assert.equal(store.inbox().length,0);
 store.db.exec("DROP TRIGGER fail_sms");assert.ok(send(26,"yes",{now:60004}).requestId);assert.equal(store.inbox().length,1);
 }finally{store.close()}});
