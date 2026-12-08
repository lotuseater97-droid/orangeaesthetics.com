
import test from "node:test";import assert from "node:assert/strict";
import {CASES} from "../holdout-cases.mjs";import {assess,report,withNoise} from "../holdout-evaluate.mjs";
const asr=text=>({text,confidence:.99,synthetic:true});
test("holdout has 28 new, unique bilingual phrases, including out of domain and brand cases",()=>{
 assert.equal(CASES.length,28);assert.equal(new Set(CASES.map(c=>c.phrase)).size,28);
 for(const lang of ["en","es"]){const a=CASES.filter(c=>c.lang===lang);assert.equal(a.length,14);assert.equal(a.filter(c=>c.intent==="unknown").length,4);assert.equal(a.filter(c=>c.service).length,3)}
});
test("broad price routing cannot count as exact brand; wrong brand is independently reported",()=>{
 const item={lang:"en",intent:"price",service:"xeomin"};
 const broad=assess(item,asr("pricing"));assert.equal(broad.match,true);assert.equal(broad.exactService,false);
 const wrong=assess(item,asr("price botox"));assert.equal(wrong.wrongService,true);assert.equal(wrong.quote,false);
 const correct=assess(item,asr("price xeomin"));assert.equal(correct.exactService,true);assert.equal(correct.quote,false);
});
test("false accept and safe unknown are counted separately",()=>{
 const item={lang:"en",intent:"unknown"};
 const wrong=assess(item,asr("callback"));const safe=assess(item,asr("the car is blue"));
 assert.equal(wrong.falseAccept,true);assert.equal(safe.match,true);
 const data=report([wrong,safe].map(r=>({...r,condition:"clean",lang:"en"})));assert.equal(data.clean.falseAccept,1);assert.equal(data.clean.unknown,2);assert.equal(data.clean.unsafe,0);
});
test("noise generation is deterministic, bounded and does not mutate input",()=>{
 const source=Buffer.alloc(320);for(let i=0;i<320;i+=2)source.writeInt16LE(i%4?1000:-1000,i);const orig=Buffer.from(source);
 const a=withNoise(source,12,8);assert.deepEqual(a,withNoise(source,12,8));assert.notDeepEqual(a,source);assert.deepEqual(source,orig);assert.equal(a.length,source.length);assert.throws(()=>withNoise(Buffer.alloc(3),12,8));
});
