import test from "node:test";import assert from "node:assert/strict";import {startPreview} from "../local-preview.mjs";
test("aggregate local health and explicit maintenance are guarded and preserve requests and pending work",async()=>{
 const app=await startPreview();try{
 const headers={"x-demo-token":app.token,"Content-Type":"application/json",Origin:app.url};
 const get=async path=>(await fetch(app.url+path,{headers})).json();
 const post=(path,body,h=headers)=>fetch(app.url+path,{method:"POST",headers:h,body:JSON.stringify(body)});
 assert.equal((await fetch(app.url+"/api/health")).status,403);
 let h=await get("/api/health");assert.equal(h.synthetic,true);assert.equal(h.liveTransport,false);assert.equal(h.persistent,false);assert.equal(h.voice.enabled,false);assert.equal(h.lastMaintenance,null);
 let r;for(const [i,text] of ["callback","2025550101","yes"].entries()){r=await(await post("/api/event",{synthetic:true,channel:"call",type:"text",sessionId:"demo-health",eventId:"demo-"+i,text})).json()}
 assert.ok(r.requestId);
 const message=await(await post("/api/sms/inbound",{synthetic:true,sender:"+12025550101",providerEventId:"demo-health-sms",sequence:1,text:"hours"})).json();
 h=await get("/api/health");assert.equal(h.requests.NEW,1);assert.equal(h.notifications.SIMULATED_PENDING,1);assert.equal(h.messages.SIMULATED_PENDING,1);
 assert.doesNotMatch(JSON.stringify(h),/2025550101|demo-health|TOKEN_PLACEHOLDER/);
 assert.equal((await post("/api/maintenance",{synthetic:true,action:"review"},{...headers,Origin:"https://wrong.example"})).status,403);
 assert.equal((await post("/api/maintenance",{synthetic:true,action:"review",extra:true})).status,400);
 assert.equal((await post("/api/maintenance",{synthetic:true,action:"send"})).status,400);
 const done=await(await post("/api/maintenance",{synthetic:true,action:"review"})).json();assert.equal(done.integrity,"OK");assert.equal(done.canceled,0);
 h=await get("/api/health");assert.equal(h.lastMaintenance.integrity,"OK");assert.equal(h.messages.SIMULATED_PENDING,1);assert.equal((await get("/api/inbox")).requests[0].id,r.requestId);
 assert.equal((await get("/api/sms")).outbox[0].id,message.smsMessageId)
 }finally{await app.close()}
});
test("maintenance refuses to run during voice operation while health remains readable",async()=>{
 const v={status:()=>({synthetic:true,enabled:true,busy:true,worker:{state:"BUSY"}}),run:async()=>{},stop:async()=>{}};
 const app=await startPreview({voiceRuntime:v});try{const headers={"x-demo-token":app.token,"Content-Type":"application/json",Origin:app.url};const h=await(await fetch(app.url+"/api/health",{headers})).json();assert.equal(h.voice.busy,true);
 assert.equal((await fetch(app.url+"/api/maintenance",{method:"POST",headers,body:JSON.stringify({synthetic:true,action:"review"})})).status,400)
 }finally{await app.close()}
});
