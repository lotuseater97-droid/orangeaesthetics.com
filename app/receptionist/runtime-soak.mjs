/* Bounded synthetic repeated-workflow exercise. Stops on first failure; no live services. */
import assert from "node:assert/strict";
import {parseArgs} from "node:util";
import {setTimeout as delay} from "node:timers/promises";
import {randomUUID} from "node:crypto";
import {startRuntime} from "./local-runtime.mjs";
const {values}=parseArgs({strict:true,options:{synthetic:{type:"boolean"},"en-model":{type:"string"},"es-model":{type:"string"},iterations:{type:"string"},"interval-ms":{type:"string"}}});
const iterations=Number(values.iterations??"12"),intervalMs=Number(values["interval-ms"]??"0");
if(values.synthetic!==true||!values["en-model"]||!values["es-model"]||!Number.isInteger(iterations)||iterations<1||iterations>1000||!Number.isInteger(intervalMs)||intervalMs<0||intervalMs>120000||iterations>20&&intervalMs<4000||iterations*intervalMs>=86400000)throw Error("Explicit bounded synthetic soak required (max 1000 iterations, under 24h)");
const app=await startRuntime({synthetic:true,enModel:values["en-model"],esModel:values["es-model"],port:0});
const headers={"x-demo-token":app.token,"Content-Type":"application/json",Origin:app.url};
const get=async path=>{const r=await fetch(app.url+path,{headers:{"x-demo-token":app.token},signal:AbortSignal.timeout(30000)});assert.equal(r.status,200);return r.json()};
const post=async(path,body)=>{const r=await fetch(app.url+path,{method:"POST",headers,body:JSON.stringify({synthetic:true,...body}),signal:AbortSignal.timeout(30000)});assert.equal(r.status,200);return r.json()};
const begin=performance.now(),cpuStart=process.cpuUsage(),ids=new Set(),latencies=[],senders=["+12025550101","+12025550102"];
let peakNodeRss=process.memoryUsage().rss,completed=0,worker=null;
try{
 for(let i=0;i<iterations;i++){
  if(performance.now()-begin>=86400000)throw Error("Maximum synthetic run duration reached");
  const lang=i%2?"es":"en",voice=await post("/api/voice-test",{lang});
  assert.equal(voice.ok,true,JSON.stringify(voice));assert.ok(voice.requestId&&!ids.has(voice.requestId));ids.add(voice.requestId);latencies.push(voice.elapsedMs);
  const d=await get("/api/sms"),c=d.contacts.find(x=>x.sender===senders[i%2]);assert.ok(c);
  const incoming=await post("/api/sms/inbound",{sender:c.sender,providerEventId:"demo-"+randomUUID(),sequence:c.lastSequence+1,text:"hours"});
  assert.ok(incoming.smsMessageId);
  const receipt=await post("/api/sms/delivery",{messageId:incoming.smsMessageId,receiptId:"demo-"+randomUUID(),success:true});assert.equal(receipt.status,"SIMULATED_DELIVERED");
  const staff=await post("/api/staff",{requestId:voice.requestId,next:"ASSIGNED"});assert.equal(staff.status,"ASSIGNED");
  const note=await post("/api/notification",{requestId:voice.requestId,success:true});assert.equal(note.status,"SIMULATED_DELIVERED");
  peakNodeRss=Math.max(peakNodeRss,process.memoryUsage().rss);
  completed++;
  if(i+1<iterations&&intervalMs)await delay(intervalMs)
 }
 const inbox=await get("/api/inbox");assert.equal(inbox.requests.length,iterations);assert.ok(inbox.requests.every(r=>ids.has(r.id)&&r.status==="ASSIGNED"&&r.notification==="SIMULATED_DELIVERED"));
 const status=await get("/api/voice-status");worker=status.worker;assert.equal(status.runs,iterations);assert.equal(worker.starts,1);assert.equal(worker.failures,0);
}finally{await app.close()}
latencies.sort((a,b)=>a-b);const cpu=process.cpuUsage(cpuStart);
console.log("RUNTIME_SOAK "+JSON.stringify({synthetic:true,iterations:completed,elapsedMs:Math.round(performance.now()-begin),p95VoiceSelfTestMs:latencies[Math.ceil(latencies.length*.95)-1],peakNodeRssBytes:peakNodeRss,nodeCpuMs:Math.round((cpu.user+cpu.system)/1000),worker,cleanShutdown:true}));
