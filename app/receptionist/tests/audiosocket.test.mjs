
import test from "node:test";import assert from "node:assert/strict";
import {AudioSocketDecoder,encodeFrame} from "../audiosocket.mjs";
const uuid=encodeFrame(1,Buffer.alloc(16,1));
test("fragmented/coalesced UUID audio DTMF and hangup frames",()=>{const d=new AudioSocketDecoder();const all=Buffer.concat([uuid,encodeFrame(16,Buffer.alloc(320)),encodeFrame(3,Buffer.from("5")),encodeFrame(0)]);let got=[];for(let i=0;i<all.length;i+=7)got.push(...d.push(all.subarray(i,i+7)));d.finish();assert.deepEqual(got.map(x=>x.kind),["uuid","audio","dtmf","end"]);assert.equal(got[1].rate,8000);assert.equal(got[2].digit,"5")});
test("reject missing UUID, duplicate UUID, malformed DTMF and odd PCM",()=>{assert.throws(()=>new AudioSocketDecoder().push(encodeFrame(3,Buffer.from("1"))));assert.throws(()=>new AudioSocketDecoder().push(Buffer.concat([uuid,uuid])));assert.throws(()=>encodeFrame(3,Buffer.from("z")));assert.throws(()=>encodeFrame(16,Buffer.alloc(3)))});
test("reject trailing data, truncated frames and unsupported kinds",()=>{assert.throws(()=>new AudioSocketDecoder().push(Buffer.concat([uuid,encodeFrame(0),Buffer.from([1])])));const d=new AudioSocketDecoder();d.push(uuid.subarray(0,5));assert.throws(()=>d.finish());assert.throws(()=>encodeFrame(99,Buffer.alloc(0)))});
