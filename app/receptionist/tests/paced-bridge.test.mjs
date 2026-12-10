
import test from "node:test";import assert from "node:assert/strict";import net from "node:net";import {once} from "node:events";import {setTimeout as delay} from "node:timers/promises";
import {PacedWriter} from "../paced-writer.mjs";import {startFixtureBridge} from "../fixture-bridge.mjs";import {DemoStore} from "../store.mjs";import {encodeFrame} from "../audiosocket.mjs";
const pcm=()=>encodeFrame(16,Buffer.alloc(320));
const digit=d=>encodeFrame(3,Buffer.from(d));
async function until(check){for(let i=0;i<500;i++){if(check())return;await delay(10)}throw Error("Paced fixture timeout")}
test("writer uses sample-duration pacing, one writer and ordered terminal frame",async()=>{
 const sent=[],delays=[];let inFlight=0;
 const writer=new PacedWriter({write:async f=>{assert.equal(++inFlight,1);sent.push(f[0]);await Promise.resolve();inFlight--},sleep:async ms=>{delays.push(ms)}});
 writer.enqueue([pcm(),encodeFrame(16,Buffer.alloc(160)),encodeFrame(0)]);await writer.task;
 assert.deepEqual(sent,[16,16,0]);assert.deepEqual(delays,[20,10]);assert.equal(writer.active,false);
});
test("interrupt clears obsolete queued frames and preserves single writer",async()=>{
 let release;const sent=[];const writer=new PacedWriter({write:async f=>sent.push(f[3]),sleep:()=>new Promise(r=>{release=r})});
 const f=n=>encodeFrame(16,Buffer.alloc(320,n));
 writer.enqueue([f(1),f(2),f(3)]);await until(()=>!!release);
 writer.interrupt();writer.enqueue([f(9)]);const old=release;release=null;old();await until(()=>!!release);release();await writer.task;assert.deepEqual(sent,[1,9]);
});
test("writer rejects malformed or oversize queue and stops after I/O error",async()=>{
 const writer=new PacedWriter({write:async()=>{throw Error("closed")}});
 assert.throws(()=>writer.enqueue([Buffer.from([16,0,2,1])]));
 assert.throws(()=>writer.enqueue(Array(3752).fill(pcm())),/limit/);
 writer.enqueue([pcm()]);await writer.task;assert.equal(writer.stopped,true);assert.throws(()=>writer.enqueue([pcm()]));
});
test("paced bridge discards playback audio, interrupts menus and rejects early confirmation",async()=>{
 const store=new DemoStore(),events=[];let count=0,recognition=0,bytes=0;
 const bridge=await startFixtureBridge({synthetic:true,paced:true,store,recognize:async()=>{recognition++;return {synthetic:true,text:"call me back",confidence:1}},synthesize:async()=>Buffer.alloc(320*15,++count),onResult:r=>events.push(r)});
 let client;try{
  client=net.createConnection({host:bridge.host,port:bridge.port});client.on("data",b=>{bytes+=b.length});client.on("error",()=>{});await once(client,"connect");client.write(encodeFrame(1,bridge.ticket));await until(()=>events.length===1&&bytes>0);
  client.write(Buffer.concat(Array(5).fill(pcm())));await until(()=>bridge.stats().ignoredPlaybackAudio===5);
  client.write(digit("5"));await until(()=>events.length===2);assert.equal(events[1].phase,"number");assert.ok(bridge.stats().interrupted>=1);assert.equal(recognition,0);
  client.write(Buffer.concat(Array.from("2025550101#1",digit)));await until(()=>events.length===3&&bridge.stats().earlyConfirmations===1);assert.equal(store.inbox().length,0);
  await until(()=>!bridge.stats().playbackActive);client.write(digit("1"));await until(()=>events.length===4);assert.ok(events[3].requestId);assert.equal(store.inbox().length,1);
  const closed=once(client,"close");client.write(encodeFrame(0));await closed;assert.equal(bridge.stats().completed,1);
 }finally{client?.destroy();await bridge.close();store.close()}
});
test("paced bridge wall-clock inactivity closes without a request",async()=>{
 const store=new DemoStore(),events=[];const bridge=await startFixtureBridge({synthetic:true,paced:true,store,idleMs:250,maxCallMs:2000,recognize:async()=>({synthetic:true,text:"",confidence:0}),synthesize:async()=>Buffer.alloc(320),onResult:r=>events.push(r)});
 let client;try{client=net.createConnection({host:bridge.host,port:bridge.port});client.on("data",()=>{});client.on("error",()=>{});await once(client,"connect");const done=once(client,"close");client.write(encodeFrame(1,bridge.ticket));await done;assert.equal(bridge.stats().idleExpirations,1);assert.equal(events.at(-1).action,"end");assert.equal(store.inbox().length,0)}finally{client?.destroy();await bridge.close();store.close()}
});
