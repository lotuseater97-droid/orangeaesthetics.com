import test from "node:test";import assert from "node:assert/strict";import {mkdtempSync,rmSync,writeFileSync} from "node:fs";import {join} from "node:path";import {tmpdir} from "node:os";import {createRecoveryRuntime,verifyWhisperSmall} from "../whisper-small.mjs";import {configFromArgs,launch,loadConfig} from "../launch.mjs";
const speech=(text,confidence=.95)=>({synthetic:true,text,confidence});
function fake(answer){let state="IDLE",calls=0;return {status:()=>({state,starts:1,remainingStarts:2}),async prepare(){state="READY"},async restart(){state="READY"},async stop(){state="STOPPED"},async recognize(req){calls++;return answer(req)},calls:()=>calls}}
test("explicit secondary preparation, rejection recovery and restricted context guard are visible",async()=>{
 const p=fake(req=>speech(req.context==="restricted"?"":"solicitud de")),q=fake(()=>speech("solicitud de cita"));
 const runtime=createRecoveryRuntime({synthetic:true,primary:p,secondary:q,profile:"small-contextual"});
 const req={synthetic:true,lang:"es",context:"menu"};
 assert.equal((await runtime.recognize(req)).text,"");assert.equal(q.calls(),0);assert.equal(runtime.status().degraded,true);
 await runtime.prepare();assert.equal(runtime.status().degraded,false);
 assert.equal((await runtime.recognize(req)).text,"solicitud de cita");assert.equal(q.calls(),1);
 assert.equal((await runtime.recognize({...req,context:"restricted"})).text,"");assert.equal(q.calls(),1);
 assert.equal(runtime.status().recovery.recovered,1);assert.equal(runtime.status().recovery.unavailable,1);
 await runtime.restart();await runtime.stop();assert.equal(q.status().state,"STOPPED");await assert.rejects(runtime.recognize(req))
});
test("secondary failure leaves primary routing available and no low-confidence recovery",async()=>{
 const p=fake(req=>speech(req.lang==="en"?"hours":""));let bad=true;const q=fake(()=>{if(bad)throw Error("fixture failed");return speech("cita",.64)});
 const runtime=createRecoveryRuntime({synthetic:true,primary:p,secondary:q});
 try{await runtime.prepare();assert.equal((await runtime.recognize({synthetic:true,lang:"en",context:"menu"})).text,"hours");assert.equal(q.calls(),0);
 assert.equal((await runtime.recognize({synthetic:true,lang:"es",context:"menu"})).text,"");assert.equal(runtime.status().recovery.last,"FAILED");
 bad=false;assert.equal((await runtime.recognize({synthetic:true,lang:"es",context:"menu"})).text,"");assert.equal(runtime.status().recovery.recovered,0)}finally{await runtime.stop()}
});
test("experimental saved configuration explicit only, pinned file checks fail closed",async()=>{
 const root=mkdtempSync(join(tmpdir(),"oa-small-")),file=join(root,"settings.json");
 try{
  assert.throws(()=>verifyWhisperSmall(root));writeFileSync(join(root,"model.bin"),"wrong");assert.throws(()=>verifyWhisperSmall(root));
  assert.throws(()=>configFromArgs(["--whisper-small",root]));assert.throws(()=>configFromArgs(["--voice","--model-root",root,"--whisper-contextual"]));
  const args=["--voice","--model-root",root,"--whisper-small",root,"--whisper-contextual","--save-config",file];let seen;
  const deps={doctor:o=>{seen=o;return {ready:true,checks:[]}}};
  await launch(configFromArgs(args),deps);assert.equal(seen.whisperSmall,root);
  const data=loadConfig(file);assert.equal(data.whisperSmall,root);assert.equal(data.whisperContextual,true);
  const app=await launch(configFromArgs(["--config",file]),{...deps,runtime:async x=>x});assert.equal(app.app.whisperContextual,true);
  const defaultConfig=configFromArgs(["--voice","--model-root",root]);assert.equal(defaultConfig.whisperSmall,undefined)
 }finally{rmSync(root,{recursive:true,force:true})}
});
