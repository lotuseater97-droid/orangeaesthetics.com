import test from "node:test";import assert from "node:assert/strict";
import {RecoverableAsr} from "../recoverable-asr.mjs";import {createVoiceRuntime} from "../local-runtime.mjs";import {startPreview} from "../local-preview.mjs";import {pcmFromWav} from "../voice-pack.mjs";
test("operator prepare and restart use existing budget and pause leaves typed workspace available",async()=>{
 let starts=0,closed=0;
 const asr=new RecoverableAsr({synthetic:true,maxStarts:2,create:async()=>{starts++;return {closed:false,close(){this.closed=true;closed++},recognize:async()=>({synthetic:true,text:"callback",confidence:.99})}}});
 const voice=createVoiceRuntime({synthetic:true,asr,render:async()=>Buffer.alloc(320)});
 const app=await startPreview({voiceRuntime:voice});
 try{
 const headers={"x-demo-token":app.token,"Content-Type":"application/json",Origin:app.url};const post=(path,body,h=headers)=>fetch(app.url+path,{method:"POST",headers:h,body:JSON.stringify(body)});const control=action=>post("/api/voice-control",{synthetic:true,action});
 assert.equal((await(await control("prepare")).json()).worker.state,"READY");assert.equal(starts,1);
 assert.equal((await(await control("restart")).json()).worker.starts,2);assert.equal(closed,1);
 assert.equal((await control("restart")).status,400);assert.equal(starts,2);assert.equal(asr.status().state,"READY");
 assert.equal((await(await control("pause")).json()).paused,true);assert.equal((await post("/api/voice-test",{synthetic:true,lang:"en"})).status,400);
 assert.equal((await post("/api/event",{synthetic:true,channel:"call",type:"text",sessionId:"demo-typed",eventId:"demo-hours",text:"hours"})).status,200);
 assert.equal((await(await control("resume")).json()).paused,false);
 assert.equal((await post("/api/voice-control",{synthetic:true,action:"prepare",extra:true})).status,400);
 }finally{await app.close()}assert.equal(closed,2)
});
test("fixed prompt audio is token/origin protected and cannot synthesize arbitrary supplied text or save requests",async()=>{
 const seen=[],voice=createVoiceRuntime({synthetic:true,asr:{status:()=>({state:"IDLE"}),stop:async()=>{},recognize:async()=>{throw Error("unexpected")}},render:async req=>{seen.push(req);return Buffer.alloc(320)}});
 const app=await startPreview({voiceRuntime:voice});try{
 const headers={"x-demo-token":app.token,"Content-Type":"application/json",Origin:app.url};const post=(body,h=headers)=>fetch(app.url+"/api/voice-sample",{method:"POST",headers:h,body:JSON.stringify(body)});
 const r=await post({synthetic:true,lang:"es",id:"welcome"});assert.equal(r.status,200);assert.match(r.headers.get("content-type"),/audio\/wav/);assert.equal(pcmFromWav(Buffer.from(await r.arrayBuffer())).length,320);
 assert.equal(seen.length,1);assert.match(seen[0].text,/Gracias/);
 assert.equal((await post({synthetic:true,lang:"en",id:"welcome",text:"arbitrary"})).status,400);assert.equal((await post({synthetic:true,lang:"en",id:"bad"})).status,400);assert.equal((await post({synthetic:true,lang:"en",id:"welcome"},{...headers,Origin:"https://wrong.example"})).status,403);
 assert.equal((await post({synthetic:true,lang:"en",id:"welcome"},{"Content-Type":"application/json",Origin:app.url})).status,403);
 assert.equal(seen.length,1);assert.equal((await(await fetch(app.url+"/api/inbox",{headers})).json()).requests.length,0)
 }finally{await app.close()}
});
test("busy voice sample rejects concurrent operations; shutdown waits for active bounded operation",async()=>{
 let finish;const voice=createVoiceRuntime({synthetic:true,asr:{status:()=>({state:"IDLE"}),stop:async()=>{},recognize:async()=>{}},render:()=>new Promise(r=>{finish=r})});
 const task=voice.sample({synthetic:true,lang:"en",id:"menu"});await Promise.resolve();assert.equal(voice.status().busy,true);
 await assert.rejects(voice.control({synthetic:true,action:"pause"}));await assert.rejects(voice.sample({synthetic:true,lang:"en",id:"menu"}));
 const stopping=voice.stop();finish(Buffer.alloc(320));await task;await stopping;assert.equal(voice.status().enabled,false)
});
