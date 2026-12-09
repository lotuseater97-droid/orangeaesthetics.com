import test from "node:test";import assert from "node:assert/strict";import {muLawRoundTrip} from "../telephone-codec.mjs";
test("mu-law fixture roundtrip is deterministic, bounded, preserves zero/sign and clips at standard range",()=>{
 const samples=[0,1,-1,1000,-1000,10000,-10000,32767,-32768],pcm=Buffer.alloc(samples.length*2);
 samples.forEach((n,i)=>pcm.writeInt16LE(n,i*2));const out=muLawRoundTrip(pcm);
 assert.deepEqual(out,muLawRoundTrip(pcm));assert.equal(out.readInt16LE(0),0);
 assert.ok(Math.abs(out.readInt16LE(6)-1000)<40);assert.ok(Math.abs(out.readInt16LE(8)+1000)<40);
 assert.equal(out.readInt16LE(14),32124);assert.equal(out.readInt16LE(16),-32124);
 assert.throws(()=>muLawRoundTrip(Buffer.alloc(3)));assert.throws(()=>muLawRoundTrip(Buffer.alloc(128002)))
});
