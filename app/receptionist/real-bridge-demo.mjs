
/* One real offline audio session through the localhost synthetic AudioSocket bridge. */
import assert from "node:assert/strict";import net from "node:net";import {once} from "node:events";import {setTimeout as delay} from "node:timers/promises";
import {startFixtureBridge} from "./fixture-bridge.mjs";import {OfflineAsr} from "./offline-asr.mjs";import {synthesizeLocal} from "./local-tts.mjs";import {DemoStore} from "./store.mjs";import {encodeFrame} from "./audiosocket.mjs";
const [enModel,esModel]=process.argv.slice(2);
const worker=await OfflineAsr.start({synthetic:true,enModel,esModel});
const store=new DemoStore(),events=[];
let b,client,received=0;
async function until(check){for(let i=0;i<600;i++){if(check())return;await delay(20)}throw Error("Real audio fixture timeout")}
const digit=d=>encodeFrame(3,Buffer.from(d));
try{
 b=await startFixtureBridge({synthetic:true,store,recognize:req=>worker.recognize(req),synthesize:synthesizeLocal,onResult:r=>events.push(r)});
 client=net.createConnection({host:b.host,port:b.port});client.on("data",chunk=>{received+=chunk.length});client.on("error",()=>{});await once(client,"connect");
 client.write(encodeFrame(1,b.ticket));await until(()=>events.length===1&&received>0);
 const speech=await synthesizeLocal({synthetic:true,lang:"en",text:"call me back"});
 const frames=[];for(let i=0;i<speech.length;i+=320)frames.push(encodeFrame(16,speech.subarray(i,i+320)));for(let i=0;i<35;i++)frames.push(encodeFrame(16,Buffer.alloc(320)));
 client.write(Buffer.concat(frames));await until(()=>events.length>=2);assert.equal(events[1].phase,"number");
 client.write(Buffer.concat(Array.from("2025550101#",digit)));await until(()=>events.length>=3);assert.equal(events[2].phase,"confirm");
 client.write(digit("1"));await until(()=>events.length>=4);assert.ok(events[3].requestId);assert.equal(store.inbox().length,1);
 const done=once(client,"close");client.write(encodeFrame(0));await done;assert.equal(b.stats().completed,1);assert.ok(received>320);
 console.log("REAL LOOPBACK AUDIOSOCKET E2E: generated PCM speech, automatic boundary, Vosk recognition, DTMF confirmation, offline PCM reply and one saved request; "+received+" received bytes; no live carrier.");
}finally{client?.destroy();await b?.close();worker.close();store.close()}
