import test from "node:test";import assert from "node:assert/strict";import {startPreview} from "../local-preview.mjs";
test("local SMS dashboard receives, queues, deduplicates and enforces consent/delivery",async()=>{
 const demo=await startPreview();try{
 const headers={"x-demo-token":demo.token,"Content-Type":"application/json",Origin:demo.url};
 const post=(path,body,h=headers)=>fetch(demo.url+path,{method:"POST",headers:h,body:JSON.stringify(body)});
 const sms=async()=>await(await fetch(demo.url+"/api/sms",{headers:{"x-demo-token":demo.token}})).json();
 const sender="+12025550101",other="+12025550102";
 const send=(sequence,text,extra={})=>post("/api/sms/inbound",{synthetic:true,sender,sequence,providerEventId:"demo-in-"+sequence,text,...extra});
 assert.equal((await fetch(demo.url+"/api/sms")).status,403);
 assert.equal((await post("/api/sms/inbound",{synthetic:true},{...headers,Origin:"https://other.example"})).status,403);
 assert.equal((await send(1,"hours",{sender:"+17142222222"})).status,400);
 assert.equal((await send(1,"hours",{now:0})).status,400);
 let r=await(await send(1,"hours")).json();const first=r.smsMessageId;assert.ok(first);
 assert.equal((await(await send(1,"hours")).json()).replayed,true);assert.equal((await sms()).inbound.length,1);
 const manual={synthetic:true,sender,messageId:"demo-manual-1",lang:"es"};
 assert.equal((await post("/api/sms/staff",manual)).status,200);
 const fail=await(await post("/api/sms/delivery",{synthetic:true,messageId:first,receiptId:"demo-fail",success:false})).json();assert.equal(fail.status,"SIMULATED_RETRY");
 assert.equal((await post("/api/sms/delivery",{synthetic:true,messageId:first,receiptId:"demo-early",success:true})).status,400);
 assert.equal((await send(2,"STOP")).status,200);let d=await sms();assert.equal(d.contacts[0].stopped,true);assert.equal(d.outbox.filter(x=>x.status==="SIMULATED_CANCELED").length,2);
 assert.equal((await post("/api/sms/staff",{...manual,messageId:"demo-manual-2"})).status,400);
 assert.equal((await(await send(3,"callback")).json()).action,"suppressed");
 assert.equal((await post("/api/event",{synthetic:true,channel:"sms",type:"text",sessionId:"demo-sms-12025550101",eventId:"demo-bypass",text:"START"})).status,400);
 assert.equal((await send(1,"hours",{sender:other,providerEventId:"demo-other"})).status,200);
 assert.equal((await send(4,"START")).status,200);
 for(const [seq,text] of [[5,"callback"],[6,"2025550101"],[7,"yes"]])r=await(await send(seq,text)).json();assert.ok(r.requestId);assert.equal((await(await fetch(demo.url+"/api/inbox",{headers:{"x-demo-token":demo.token}})).json()).requests.length,1);
 const final=await(await post("/api/sms/delivery",{synthetic:true,messageId:r.smsMessageId,receiptId:"demo-deliver",success:true})).json();assert.equal(final.status,"SIMULATED_DELIVERED");
 }finally{await demo.close()}
});
