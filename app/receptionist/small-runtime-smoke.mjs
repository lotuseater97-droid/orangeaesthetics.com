/* Actual pinned local two-decoder runtime check, with generated speech only.
   Development smoke, not an accuracy benchmark or representative caller test. */
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {startRuntime} from "./local-runtime.mjs";
import {OfflineAsr} from "./offline-asr.mjs";
import {RecoverableAsr} from "./recoverable-asr.mjs";
import {createSmallRecovery} from "./whisper-small.mjs";
import {guidedText} from "./guided-speech.mjs";
const [enModel,esModel,whisperSmall,fixtures,profile="greedy"]=process.argv.slice(2);
if(!enModel||!esModel||!whisperSmall||!fixtures||!["greedy","contextual"].includes(profile))throw Error("Explicit synthetic model and fixture paths required");
const whisperContextual=profile==="contextual";
const app=await startRuntime({synthetic:true,enModel,esModel,whisperSmall,whisperContextual,port:0});
const headers={"x-demo-token":app.token,"Content-Type":"application/json",Origin:app.url};
const post=async(path,body)=>{const r=await fetch(app.url+path,{method:"POST",headers,body:JSON.stringify({synthetic:true,...body}),signal:AbortSignal.timeout(100000)});assert.equal(r.status,200);return r.json()};
const get=async path=>{const r=await fetch(app.url+path,{headers});assert.equal(r.status,200);return r.json()};
const results=[];
try{
 const idle=await get("/api/voice-status");assert.equal(idle.worker.profile,"small-"+profile);assert.equal(idle.worker.degraded,true);
 const ready=await post("/api/voice-control",{action:"prepare"});assert.equal(ready.worker.state,"READY");assert.equal(ready.worker.secondary.state,"READY");
 for(const lang of ["en","es"]){const r=await post("/api/voice-test",{lang});results.push({lang,ok:r.ok,phase:r.phase,elapsedMs:r.elapsedMs});assert.equal(r.ok,true,JSON.stringify(r))}
 assert.equal((await get("/api/inbox")).requests.length,2);
 const s=await post("/api/voice-control",{action:"restart"});assert.equal(s.worker.starts,2);assert.equal(s.worker.secondary.starts,2);assert.equal(s.worker.secondary.state,"READY");
 const health=await get("/api/health");assert.equal(health.liveTransport,false);assert.equal(health.voice.worker.profile,"small-"+profile);
 console.log("SMALL_OPERATOR_RUNTIME "+JSON.stringify({profile,results,requests:2,worker:s.worker,liveTransport:false}));
}finally{await app.close()}
const primary=new RecoverableAsr({synthetic:true,create:()=>OfflineAsr.start({synthetic:true,enModel,esModel})});
const recovery=createSmallRecovery({synthetic:true,primary,root:whisperSmall,contextual:whisperContextual});
try{
 await recovery.prepare();assert.equal(recovery.status().secondary.state,"READY");
 const cases=[
  {lang:"en",context:"price",expected:"fillers"},
  {lang:"es",context:"menu",expected:"membresias"},
  {lang:"es",context:"menu",expected:"solicitud de cita"},
  {lang:"es",context:"restricted",expected:""}
 ];
 const rows=[];
 for(const [index,c] of cases.entries()){
  const pcm=readFileSync(join(fixtures,index+".pcm"));
  const before=recovery.status().recovery;
  const t=performance.now(),result=await recovery.recognize({synthetic:true,pcm,rate:8000,lang:c.lang,context:c.context});
  const command=guidedText(result,c.lang,c.context),after=recovery.status().recovery;
  rows.push({index,lang:c.lang,context:c.context,expected:c.expected,command,confidence:result.confidence,ms:Math.round(performance.now()-t),attempts:after.attempts-before.attempts,recovered:after.recovered-before.recovered});
  if(c.context==="restricted"){assert.equal(command,"");assert.equal(after.attempts,before.attempts)}
 }
 console.log("SMALL_DIRECT_RECOVERY "+JSON.stringify({profile,rows,status:recovery.status()}));
 // Correctly report unsuccessful recognition; the smoke checks actual worker plumbing
 // and restricted context isolation, not a manufactured speech-accuracy pass.
}finally{await recovery.stop()}
