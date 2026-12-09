
import test from "node:test";import assert from "node:assert/strict";
import {DemoCall} from "../call-controller.mjs";import {DemoStore} from "../store.mjs";import {encodeFrame} from "../audiosocket.mjs";
const frame=d=>encodeFrame(3,Buffer.from(d));
const start=encodeFrame(1,Buffer.alloc(16,1));
const pcm=encodeFrame(16,Buffer.alloc(320,1));
const make=(recognize=async()=>({synthetic:true,text:"call me back",confidence:.99}),synthesize=async()=>Buffer.alloc(640),maxTurns=40)=>{
 const store=new DemoStore(":memory:",{botox:{approved:true,en:"DEMO price 12",es:"DEMO precio 12"}});
 return {store,call:new DemoCall({synthetic:true,store,recognize,synthesize,maxTurns})}
};
async function number(call,n="2025550101"){let result;for(const d of n+"#")result=await call.feed(frame(d));return result[0]}
test("keypad only Spanish service request, explicit digit entry and confirmation",async()=>{const {store,call}=make();try{
 assert.equal((await call.feed(start))[0].frames.length,2);
 await call.feed(frame("9"));assert.equal(call.lang,"es");
 await call.feed(frame("4"));await call.feed(frame("5"));assert.equal(call.phase,"number");
 const r=await number(call);assert.match(r.message,/microagujas/);assert.equal(store.inbox().length,0);
 const done=(await call.feed(frame("1")))[0];assert.ok(done.requestId);assert.equal(store.inbox()[0].body.service,"microneedling");assert.equal(store.inbox()[0].body.lang,"es");assert.equal(store.inbox()[0].notification,"SIMULATED_PENDING");
}finally{store.close()}});
test("speech pricing readback requires keypad; no incorrect price before confirmation",async()=>{const {store,call}=make(async()=>({synthetic:true,text:"how much is botox",confidence:.95}));try{await call.feed(start);await call.feed(pcm);
 const r=await call.finishSpeech();assert.equal(call.phase,"price_confirm");assert.match(r.message,/Price for Botox/);assert.doesNotMatch(r.message,/12/);
 await call.feed(frame("#"));assert.equal(call.phase,"price_confirm");
 const q=(await call.feed(frame("1")))[0];assert.equal(q.message,"DEMO price 12");assert.equal(store.inbox().length,0);
}finally{store.close()}});
test("spoken callback then keypad confirmation, voice yes cannot submit",async()=>{let spoken="call me back";const {store,call}=make(async()=>({synthetic:true,text:spoken,confidence:.99}));try{
 await call.feed(start);await call.feed(pcm);await call.finishSpeech();assert.equal(call.phase,"number");
 await number(call);spoken="yes";await call.feed(pcm);assert.equal((await call.finishSpeech()).requestId,null);
 assert.equal(store.inbox().length,0);assert.ok((await call.feed(frame("1")))[0].requestId);assert.equal(store.inbox().length,1)
}finally{store.close()}});
test("partial digits, star menu and hangup never submit",async()=>{const {store,call}=make();try{await call.feed(start);await call.feed(frame("5"));await call.feed(frame("2"));await call.feed(frame("0"));await call.feed(frame("*"));assert.equal(call.phase,"menu");assert.equal(call.digits,"");await call.feed(encodeFrame(0));assert.equal(call.closed,true);assert.equal(store.inbox().length,0)}finally{store.close()}});
test("ASR failure goes to bounded fallback; no false success",async()=>{const {store,call}=make(async()=>{throw Error("offline")});try{await call.feed(start);for(let i=0;i<3;i++){await call.feed(pcm);const r=await call.finishSpeech();if(i===2)assert.equal(r.action,"handoff")}assert.equal(call.closed,true);assert.equal(store.inbox().length,0)}finally{store.close()}});
test("failed storage transaction gives explicit failure, no acknowledgement",async()=>{const {store,call}=make();try{await call.feed(start);await call.feed(frame("5"));await number(call);store.db.exec("CREATE TRIGGER deny_request BEFORE INSERT ON requests BEGIN SELECT RAISE(ABORT,'fixture failure'); END");const r=(await call.feed(frame("1")))[0];assert.equal(r.action,"failure");assert.equal(r.requestId,null);assert.equal(store.inbox().length,0)}finally{store.close()}});
test("audio failure terminates with no claimed spoken confirmation",async()=>{const {store,call}=make(undefined,async()=>{throw Error("tts")});try{const r=(await call.feed(start))[0];assert.equal(r.action,"audio_failure");assert.equal(r.message,null);assert.equal(call.closed,true);assert.equal(store.inbox().length,0)}finally{store.close()}});
test("unsupported rate and timeout never create requests",async()=>{const {store,call}=make();try{await call.feed(start);await call.feed(encodeFrame(21,Buffer.alloc(320)));const r=await call.timeout();assert.equal(r.action,"end");assert.equal(store.inbox().length,0);assert.equal(call.closed,true)}finally{store.close()}});
test("turn limit closes a call",async()=>{const {store,call}=make(undefined,undefined,1);try{await call.feed(start);assert.equal((await call.feed(frame("5")))[0].action,"limit");assert.equal(call.closed,true)}finally{store.close()}});

test("spoken option numbers stay speech events and require keypad for price and request",async()=>{
 let spoken="option two";const {store,call}=make(async()=>({synthetic:true,text:spoken,confidence:.99}));
 const events=[];const handle=store.handle.bind(store);store.handle=(e,...args)=>{events.push({type:e.type,text:e.text});return handle(e,...args)};
 async function say(text){spoken=text;await call.feed(pcm);return call.finishSpeech()}
 try{await call.feed(start);await say("option two");assert.equal(call.phase,"price");let r=await say("one");assert.equal(call.phase,"price_confirm");assert.match(r.message,/Botox/);assert.doesNotMatch(r.message,/12/);assert.deepEqual(events.slice(-2),[{type:"speech",text:"2"},{type:"speech",text:"1"}]);
 r=await say("one");assert.equal(call.phase,"price_confirm");assert.doesNotMatch(r.message,/12/);assert.equal((await call.feed(frame("1")))[0].message,"DEMO price 12");
 await say("four");await say("option three");assert.equal(call.phase,"number");await say("2025550101");assert.equal(call.phase,"number");await number(call);await say("one");assert.equal(store.inbox().length,0);assert.ok((await call.feed(frame("1")))[0].requestId);assert.equal(store.inbox()[0].body.service,"xeomin");
 }finally{store.close()}
});

import {VOICE_PROMPTS} from "../voice-prompts.mjs";
test("short bilingual welcome retains emergency, staff and language choices; pound repeats fixed menu",async()=>{
 const {store,call}=make();try{
 const en=(await call.feed(start))[0];assert.equal(en.message,VOICE_PROMPTS.en.welcome);assert.match(en.message,/Demo only/);assert.match(en.message,/911/);assert.match(en.message,/Zero, staff/);assert.match(en.message,/marque nueve/);assert.ok(en.message.length<250);
 assert.equal((await call.feed(frame("#")))[0].message,VOICE_PROMPTS.en.menu);
 const es=(await call.feed(frame("9")))[0];assert.equal(es.message,VOICE_PROMPTS.es.welcome);assert.match(es.message,/Demostración/);assert.match(es.message,/911/);assert.match(es.message,/Cero, personal/);assert.match(es.message,/press nine/);assert.ok(es.message.length<290);
 assert.equal((await call.feed(frame("#")))[0].message,VOICE_PROMPTS.es.menu);
 await call.feed(frame("5"));const confirmation=await number(call);assert.match(confirmation.message,/dos, cero, dos/);
 const repeated=(await call.feed(frame("#")))[0];assert.equal(repeated.message,confirmation.message);assert.equal(store.inbox().length,0);
 assert.ok((await call.feed(frame("1")))[0].requestId)
 }finally{store.close()}
});

test("spoken selected service is acknowledged before collecting digits and star allows immediate correction",async()=>{
 let spoken="option four";const {store,call}=make(async()=>({synthetic:true,text:spoken,confidence:.99}));
 const say=async text=>{spoken=text;await call.feed(pcm);return await call.finishSpeech()};
 try{
  await call.feed(start);await say("option four");const selected=await say("option three");
  assert.equal(call.phase,"number");assert.match(selected.message,/You selected Xeomin/);assert.match(selected.message,/Star returns to the menu/);assert.equal(store.inbox().length,0);
  await call.feed(frame("*"));assert.equal(call.phase,"menu");await call.feed(frame("9"));await say("opción cuatro");
  const corrected=await say("opción cinco");assert.equal(call.phase,"number");assert.match(corrected.message,/Eligió microagujas/);
  const rejected=await say("uno");assert.match(rejected.message,/Eligió microagujas/);assert.equal(call.phase,"number");assert.equal(store.inbox().length,0);
  const confirmation=await number(call);assert.match(confirmation.message,/microagujas/);assert.equal(store.inbox().length,0);
  await say("sí");assert.equal(store.inbox().length,0);const sent=(await call.feed(frame("1")))[0];assert.ok(sent.requestId);assert.equal(store.inbox()[0].body.service,"microneedling")
 }finally{store.close()}
});
