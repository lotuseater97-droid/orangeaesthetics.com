
import test from "node:test";import assert from "node:assert/strict";
import {TurnDetector} from "../turn-detector.mjs";import {DemoCall} from "../call-controller.mjs";import {DemoStore} from "../store.mjs";import {encodeFrame} from "../audiosocket.mjs";
const pcm=(level=0,rate=8000,ms=20)=>{const b=Buffer.alloc(rate*2*ms/1000);for(let i=0;i<b.length;i+=2)b.writeInt16LE(i%4?level:-level,i);return b};
const fill=(detector,level,count,rate=8000)=>{let result=[];for(let i=0;i<count;i++)result.push(...detector.push(pcm(level,rate),rate));return result};
test("automatic silence boundary, short pause retained and bounded trailing silence",()=>{const d=new TurnDetector();assert.equal(fill(d,40,15).length,0);assert.equal(fill(d,1200,15).length,0);assert.equal(fill(d,0,10).length,0);assert.equal(fill(d,1200,15).length,0);assert.equal(fill(d,0,29).length,0);const r=fill(d,0,1);assert.equal(r[0].kind,"speech");assert.equal(r[0].rate,8000);assert.ok(r[0].pcm.length<8000*2*2);assert.equal(d.active,false)});
test("low noise and single spike do not trigger recognition; no-input is bounded",()=>{const d=new TurnDetector();assert.equal(fill(d,90,100).length,0);fill(d,1500,1);assert.equal(fill(d,70,498).length,0);assert.deepEqual(fill(d,0,1),[{kind:"no_input"}])});
test("continuous sound cannot grow past cap and is rejected rather than truncated",()=>{const d=new TurnDetector();const r=fill(d,1800,400);assert.equal(r.length,1);assert.equal(r[0].kind,"limit");assert.equal(d.frames.length,0)});
test("partial 16 kHz frame reconstruction and rate change rejection",()=>{const d=new TurnDetector();const b=pcm(1200,16000);assert.deepEqual(d.push(b.subarray(0,200),16000),[]);assert.deepEqual(d.push(b.subarray(200),16000),[]);assert.throws(()=>d.push(pcm(0),8000),/rate changed/);d.reset();assert.deepEqual(fill(d,1200,8,16000),[]);assert.equal(fill(d,0,30,16000)[0].rate,16000)});
const digit=d=>encodeFrame(3,Buffer.from(d));
const audio=(v)=>encodeFrame(16,pcm(v));
const start=encodeFrame(1,Buffer.alloc(16,1));
test("automatic call turn reaches callback and keypad discards a partial utterance",async()=>{const store=new DemoStore();let recognized=0;
 const call=new DemoCall({synthetic:true,store,autoTurns:true,recognize:async()=>{recognized++;return {synthetic:true,text:"call me back",confidence:.95}},synthesize:async()=>Buffer.alloc(320)});
 try{await call.feed(start);for(let i=0;i<12;i++)await call.feed(audio(1200));await call.feed(digit("*"));for(let i=0;i<35;i++)await call.feed(audio(0));assert.equal(recognized,0);
 for(let i=0;i<20;i++)await call.feed(audio(1200));let r;for(let i=0;i<30;i++)r=await call.feed(audio(0));assert.equal(recognized,1);assert.equal(r[0].action,"reply");assert.equal(call.phase,"number");
 for(const d of "2025550101#")await call.feed(digit(d));assert.equal(store.inbox().length,0);const confirmed=(await call.feed(digit("1")))[0];assert.ok(confirmed.requestId);assert.equal(store.inbox().length,1);
 }finally{store.close()}
});
test("automatic no-input cannot confirm an entered number",async()=>{const store=new DemoStore();let recognized=0;const call=new DemoCall({synthetic:true,store,autoTurns:true,recognize:async()=>{recognized++;return {synthetic:true,text:"yes",confidence:1}},synthesize:async()=>Buffer.alloc(320)});
 try{await call.feed(start);await call.feed(digit("5"));for(const d of "2025550101#")await call.feed(digit(d));assert.equal(call.phase,"confirm");
 for(let i=0;i<600;i++)await call.feed(audio(0));assert.equal(recognized,0);assert.equal(store.inbox().length,0);assert.equal(call.phase,"confirm");
 }finally{store.close()}
});
