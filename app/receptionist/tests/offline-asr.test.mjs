
import test from "node:test";import assert from "node:assert/strict";
import {fileURLToPath} from "node:url";import {OfflineAsr} from "../offline-asr.mjs";
const workerPath=fileURLToPath(new URL("./fake-asr-worker.py",import.meta.url));
const options={synthetic:true,enModel:"fixture",esModel:"fixture",workerPath,timeoutMs:3000,startupMs:20000};
const req={pcm:Buffer.alloc(320),rate:8000,lang:"en",synthetic:true};
test("persistent speech worker handles multiple bounded turns and rejects real/busy input",async()=>{const w=await OfflineAsr.start(options);try{const p=w.recognize(req);await assert.rejects(w.recognize(req));assert.equal((await p).text,"callback");assert.equal((await w.recognize(req)).confidence,.91);await assert.rejects(w.recognize({...req,synthetic:false}));await assert.rejects(w.recognize({...req,pcm:Buffer.alloc(128002)}))}finally{w.close()}});
test("speech timeout kills worker and subsequent turns fail closed",async()=>{const w=await OfflineAsr.start({...options,timeoutMs:200});try{await assert.rejects(w.recognize({...req,lang:"es"}),/timeout/);await assert.rejects(w.recognize(req));assert.equal(w.closed,true)}finally{w.close()}});

test("experimental free decoding cannot run in restricted or nonraw context",async()=>{const w=await OfflineAsr.start(options);try{
 await assert.rejects(w.recognize({...req,context:"restricted",decoding:"unconstrained"}));
 await assert.rejects(w.recognize({...req,context:"legacy",decoding:"unconstrained"}));
 await assert.rejects(w.recognize({...req,context:"menu",decoding:"unconstrained",conditioning:"quiet-gate"}));
 assert.equal((await w.recognize({...req,context:"menu",decoding:"unconstrained"})).text,"callback")
}finally{w.close()}});
