
import test from "node:test";import assert from "node:assert/strict";import net from "node:net";import {once} from "node:events";import {setTimeout as delay} from "node:timers/promises";
import {startFixtureBridge} from "../fixture-bridge.mjs";import {DemoStore} from "../store.mjs";import {encodeFrame} from "../audiosocket.mjs";
const digit=d=>encodeFrame(3,Buffer.from(d));
const tone=()=>{const p=Buffer.alloc(320);for(let i=0;i<320;i+=2)p.writeInt16LE(i%4?1200:-1200,i);return encodeFrame(16,p)};
const quiet=()=>encodeFrame(16,Buffer.alloc(320));
async function until(check){for(let i=0;i<400;i++){if(check())return;await delay(10)}throw Error("Fixture response timeout")}
async function connect(bridge){const client=net.createConnection({host:bridge.host,port:bridge.port});const chunks=[];client.on("data",b=>chunks.push(b));client.on("error",()=>{});await once(client,"connect");return {client,chunks}}
function outputFrames(chunks){let data=Buffer.concat(chunks),count=0;while(data.length>=3){const len=data.readUInt16BE(1);if(data.length<3+len)break;assert.ok(data[0]===16||data[0]===0);data=data.subarray(3+len);count++}return count}
test("localhost one-use fixture streams audio, automatic turn and DTMF to durable request",async()=>{
 const store=new DemoStore(),events=[];
 const b=await startFixtureBridge({synthetic:true,store,recognize:async()=>({synthetic:true,text:"call me back",confidence:.95}),synthesize:async()=>Buffer.alloc(640),onResult:r=>events.push(r)});
 let client;try{
  assert.equal(b.host,"127.0.0.1");const c=await connect(b);client=c.client;
  const hello=encodeFrame(1,b.ticket);client.write(hello.subarray(0,7));await delay(10);assert.equal(events.length,0);client.write(hello.subarray(7));await until(()=>events.length===1&&outputFrames(c.chunks)>=2);
  client.write(Buffer.concat([...Array.from({length:18},tone),...Array.from({length:30},quiet)]));
  await until(()=>events.length===2);assert.equal(events[1].phase,"number");
  client.write(Buffer.concat([...Array.from("2025550101#",digit)]));await until(()=>events.length===3);assert.equal(events[2].phase,"confirm");assert.equal(store.inbox().length,0);
  client.write(digit("1"));await until(()=>events.length===4);assert.ok(events[3].requestId);assert.equal(store.inbox().length,1);assert.equal(store.inbox()[0].body.source,"call");
  const ended=once(client,"close");client.write(encodeFrame(0));await ended;assert.equal(b.stats().accepted,1);assert.equal(b.stats().completed,1);
  const second=net.createConnection({host:b.host,port:b.port});second.on("error",()=>{});await once(second,"close");assert.equal(b.stats().rejected,1);
 }finally{client?.destroy();await b.close();store.close()}
});
test("invalid token and idle pre-handshake cannot activate a call",async()=>{
 const store=new DemoStore();let prompts=0;
 const b=await startFixtureBridge({synthetic:true,store,idleMs:150,maxCallMs:1000,recognize:async()=>{throw Error("not reached")},synthesize:async()=>{prompts++;return Buffer.alloc(320)}});
 try{let c=await connect(b);let closed=once(c.client,"close");c.client.write(encodeFrame(1,Buffer.alloc(16)));await closed;assert.equal(b.stats().accepted,0);assert.equal(b.stats().rejected,1);
 c=await connect(b);await once(c.client,"close");assert.equal(prompts,0);assert.equal(store.inbox().length,0);
 }finally{await b.close();store.close()}
});
test("disconnect before confirmation leaves no request",async()=>{
 const store=new DemoStore(),events=[];const b=await startFixtureBridge({synthetic:true,store,recognize:async()=>({synthetic:true,text:"",confidence:0}),synthesize:async()=>Buffer.alloc(320),onResult:r=>events.push(r)});
 try{const {client}=await connect(b);client.write(encodeFrame(1,b.ticket));await until(()=>events.length===1);
 client.write(Buffer.concat([digit("5"),...Array.from("2025550101#",digit)]));await until(()=>events.length===3);assert.equal(events.at(-1).phase,"confirm");client.destroy();await until(()=>b.stats().aborted===1);assert.equal(store.inbox().length,0);
 }finally{await b.close();store.close()}
});
test("non-synthetic bridge setup rejected",async()=>{await assert.rejects(startFixtureBridge({synthetic:false}))});
