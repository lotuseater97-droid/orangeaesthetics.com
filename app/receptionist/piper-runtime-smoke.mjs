/* Actual local neural reply and operator workflow; no microphone or carrier. */
import assert from "node:assert/strict";
import {startRuntime} from "./local-runtime.mjs";
import {pcmFromWav} from "./voice-pack.mjs";
const [enModel,esModel,piperRoot]=process.argv.slice(2);if(!enModel||!esModel||!piperRoot)throw Error("Explicit synthetic model directories required");
const app=await startRuntime({synthetic:true,enModel,esModel,piperRoot,port:0});
const headers={"x-demo-token":app.token,"Content-Type":"application/json",Origin:app.url};
const post=(path,body)=>fetch(app.url+path,{method:"POST",headers,body:JSON.stringify({synthetic:true,...body}),signal:AbortSignal.timeout(90000)});
const get=async path=>{const r=await fetch(app.url+path,{headers:{"x-demo-token":app.token}});assert.equal(r.status,200);return r.json()};
const control=async action=>{const r=await post("/api/voice-control",{action});assert.equal(r.status,200);return r.json()};
const timings=[];
try{
 const ready=await control("prepare");assert.equal(ready.worker.state,"READY");assert.match(ready.voiceLabel,/Piper/);
 await control("pause");
 const paused=await post("/api/voice-test",{lang:"en"});assert.equal(paused.status,400);
 for(const lang of ["en","es"]){
  for(const id of ["welcome","confirm"]){
   const start=performance.now(),r=await post("/api/voice-sample",{lang,id});assert.equal(r.status,200);
   const pcm=pcmFromWav(Buffer.from(await r.arrayBuffer()));assert.ok(pcm.length>8000);assert.ok(pcm.some(b=>b!==0));
   const seconds=pcm.length/16000;
   if(id==="welcome")assert.ok(seconds<(lang==="en"?25.077625:27.329875),"Welcome must be shorter than prior measured candidate");
   timings.push({lang,id,ms:Math.round(performance.now()-start),seconds})
  }
 }
 assert.equal((await get("/api/inbox")).requests.length,0);
 await control("resume");
 for(const lang of ["en","es"]){const start=performance.now(),r=await post("/api/voice-test",{lang});assert.equal(r.status,200);const result=await r.json();assert.equal(result.ok,true,JSON.stringify(result));timings.push({lang,fullTestMs:Math.round(performance.now()-start)})}
 const inbox=await get("/api/inbox");assert.equal(inbox.requests.length,2);assert.deepEqual(inbox.requests.map(r=>r.body.lang).sort(),["en","es"]);
 const restarted=await control("restart");assert.equal(restarted.worker.starts,2);assert.equal(restarted.worker.state,"READY");assert.equal((await get("/api/inbox")).requests.length,2);
 console.log("PIPER_DYNAMIC_RUNTIME "+JSON.stringify({synthetic:true,timings,requests:inbox.requests.length,workerStarts:restarted.worker.starts,workerFailures:restarted.worker.failures,noLiveTransport:true}))
}finally{await app.close()}
