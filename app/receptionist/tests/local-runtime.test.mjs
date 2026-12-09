
import test from "node:test";import assert from "node:assert/strict";
import {RecoverableAsr} from "../recoverable-asr.mjs";import {createVoiceRuntime} from "../local-runtime.mjs";import {startPreview} from "../local-preview.mjs";
const req={synthetic:true};
test("worker failure does not replay speech, next turn may restart within budget",async()=>{
 let now=0,creates=0,recognizes=0;
 const a=new RecoverableAsr({synthetic:true,maxStarts:2,backoffMs:100,clock:()=>now,create:async()=>{const id=++creates;return {closed:false,close(){this.closed=true},async recognize(){recognizes++;if(id===1)throw Error("lost");return {synthetic:true,text:"callback",confidence:.95}}}}});
 try{await assert.rejects(a.recognize(req));assert.equal(recognizes,1);assert.equal(a.status().remainingStarts,1);await assert.rejects(a.recognize(req));assert.equal(creates,1);now=100;assert.equal((await a.recognize(req)).text,"callback");assert.equal(creates,2);assert.equal(recognizes,2);assert.equal(a.status().state,"READY")}finally{await a.stop()}await assert.rejects(a.recognize(req));assert.equal(a.status().state,"STOPPED")
});
test("repeated startup failure is bounded",async()=>{
 let starts=0;const a=new RecoverableAsr({synthetic:true,maxStarts:2,backoffMs:0,create:async()=>{starts++;throw Error("missing")}});
 for(let i=0;i<3;i++)await assert.rejects(a.recognize(req));assert.equal(starts,2);assert.equal(a.status().state,"EXHAUSTED");await a.stop()
});
function fixture(){const pcm=Buffer.alloc(320*20);for(let i=0;i<pcm.length;i+=2)pcm.writeInt16LE(i%4?1200:-1200,i);return pcm}
test("one local preview runs voice fixtures into the same staff inbox",async()=>{
 const voice=createVoiceRuntime({synthetic:true,asr:{status:()=>({state:"READY",remainingStarts:2}),stop:async()=>{},recognize:async r=>({synthetic:true,text:r.lang==="en"?"call me back":"solicitud de cita",confidence:.99})},render:async()=>Buffer.alloc(640),fixtureSpeech:async()=>fixture()});
 const preview=await startPreview({voiceRuntime:voice});
 try{
 const headers={"x-demo-token":preview.token,"Content-Type":"application/json",Origin:preview.url};
 const run=async body=>fetch(preview.url+"/api/voice-test",{method:"POST",headers,body:JSON.stringify(body)});
 assert.equal((await run({synthetic:false,lang:"en"})).status,400);
 assert.equal((await run({synthetic:true,lang:"en",audio:"untrusted"})).status,400);
 for(const lang of ["en","es"]){const response=await run({synthetic:true,lang});assert.equal(response.status,200);assert.equal((await response.json()).ok,true)}
 const r=await fetch(preview.url+"/api/inbox",{headers:{"x-demo-token":preview.token}});const {requests}=await r.json();assert.equal(requests.length,2);
 assert.deepEqual(requests.map(r=>r.body.lang).sort(),["en","es"]);
 assert.equal((await (await fetch(preview.url+"/api/voice-status",{headers:{"x-demo-token":preview.token}})).json()).last,"PASSED")
 }finally{await preview.close()}
});
test("unrecognized fixture audio cannot create request",async()=>{
 const voice=createVoiceRuntime({synthetic:true,asr:{status:()=>({state:"READY"}),stop:async()=>{},recognize:async()=>({synthetic:true,text:"",confidence:0})},render:async()=>Buffer.alloc(320),fixtureSpeech:async()=>fixture()});
 const preview=await startPreview({voiceRuntime:voice});
 try{const response=await fetch(preview.url+"/api/voice-test",{method:"POST",headers:{"x-demo-token":preview.token,"Content-Type":"application/json",Origin:preview.url},body:JSON.stringify({synthetic:true,lang:"en"})});assert.equal((await response.json()).ok,false);
 const {requests}=await (await fetch(preview.url+"/api/inbox",{headers:{"x-demo-token":preview.token}})).json();assert.equal(requests.length,0)
 }finally{await preview.close()}
});
