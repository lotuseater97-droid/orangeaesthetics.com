import {test} from "node:test";
import assert from "node:assert/strict";
import {digitalEdges,diagnosticCondition} from "../speech-padding.mjs";
function pcm(samples){const b=Buffer.alloc(samples.length*2);samples.forEach((n,i)=>b.writeInt16LE(n,i*2));return b}
test("exact outer padding only; preserve every nonzero sample and internal pause",()=>{
 for(const rate of [8000,16000]){
  const source=pcm([0,0,1,-1,0,0,17,-32768,32767,0,0,0]),before=Buffer.from(source);
  const r=digitalEdges(source,rate);
  assert.deepEqual(r.pcm,pcm([1,-1,0,0,17,-32768,32767]));
  assert.equal(r.leadingSamples,2);assert.equal(r.trailingSamples,3);assert.equal(r.allSilent,false);
  assert.deepEqual(source,before);assert.deepEqual(digitalEdges(r.pcm,rate).pcm,r.pcm);
  assert.deepEqual(diagnosticCondition(source,rate,"raw").pcm,source);
  assert.deepEqual(diagnosticCondition(source,rate,"digital-edge-trim").pcm,r.pcm)
 }
});
test("silence remains silence; no unsafe empty or unbounded input",()=>{
 const silence=Buffer.alloc(320);
 assert.deepEqual(digitalEdges(silence,8000).pcm,silence);
 assert.equal(digitalEdges(silence,8000).allSilent,true);
 for(const invalid of [null,Buffer.alloc(0),Buffer.alloc(3),Buffer.alloc(128002)])
  assert.throws(()=>digitalEdges(invalid,8000));
 assert.throws(()=>digitalEdges(silence,44100));
 assert.throws(()=>diagnosticCondition(silence,8000,"unknown"))
});
