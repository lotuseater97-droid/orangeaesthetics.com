
/* Actual local ASR and TTS, synthetic AudioSocket transport only. */
import assert from "node:assert/strict";
import {OfflineAsr} from "./offline-asr.mjs";import {synthesizeLocal} from "./local-tts.mjs";import {DemoCall} from "./call-controller.mjs";import {DemoStore} from "./store.mjs";import {encodeFrame} from "./audiosocket.mjs";
const [enModel,esModel]=process.argv.slice(2);
const worker=await OfflineAsr.start({synthetic:true,enModel,esModel});
const store=new DemoStore();
const digit=d=>encodeFrame(3,Buffer.from(d));
const create=()=>new DemoCall({synthetic:true,store,autoTurns:true,recognize:async req=>{const start=performance.now();const result=await worker.recognize(req);console.log(JSON.stringify({lang:req.lang,recognized:result.text,confidence:result.confidence,workerMs:Math.round(performance.now()-start)}));return result},synthesize:synthesizeLocal});
async function speak(call,phrase){
 const pcm=await synthesizeLocal({text:phrase,lang:call.lang,synthetic:true});
 let responses=[];
 for(let i=0;i<pcm.length;i+=320)responses.push(...await call.feed(encodeFrame(16,pcm.subarray(i,i+320))));
 for(let i=0;i<35&&!responses.length;i++)responses.push(...await call.feed(encodeFrame(16,Buffer.alloc(320))));
 assert.equal(responses.length,1,"Expected one automatically detected speech turn");return responses[0]
}
async function number(call){let r;for(const d of "2025550101#")r=await call.feed(digit(d));assert.equal(call.phase,"confirm");assert.ok(r[0].frames.length>0);return r[0]}
try{
 console.log("Model dictionary gaps "+JSON.stringify(worker.missing));
 for(const [lang,phrase] of [["en","call me back"],["es","solicitud de cita"]]){
  const call=create();const greeting=(await call.feed(encodeFrame(1,Buffer.alloc(16,lang==="en"?1:2))))[0];
  assert.ok(greeting.frames.length>0&&greeting.frames.every(f=>f[0]===16));
  if(lang==="es")await call.feed(digit("9"));
  const spoken=await speak(call,phrase);
  assert.ok(spoken.frames.length>0);
  if(lang==="es"){assert.equal(call.phase,"service");await call.feed(digit("1"))}
  assert.equal(call.phase,"number","Real speech did not reach expected callback flow");
  await number(call);
  const count=store.inbox().length;
  const confirmed=(await call.feed(digit("1")))[0];
  assert.ok(confirmed.requestId&&confirmed.frames.length>0);
  assert.equal(store.inbox().length,count+1);
  assert.equal(store.inbox().at(-1).body.lang,lang);
  await call.feed(encodeFrame(0));
 }
 assert.equal(store.inbox().length,2);
 console.log("REAL OFFLINE AUDIO E2E: English callback and Spanish service request both persisted with automatic speech boundaries; synthesized responses emitted; no real carrier connected.");
}finally{worker.close();store.close()}
