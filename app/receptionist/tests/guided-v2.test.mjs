
import test from "node:test";import assert from "node:assert/strict";
import {CASES} from "../guided-v2-cases.mjs";
import {CASES as v1} from "../holdout-cases.mjs";
import {evaluate,summarize} from "../guided-v2-evaluate.mjs";
const asr=(text,confidence=.95)=>({synthetic:true,text,confidence});
test("v2 freezes separate guided, novel and negative groups in both languages",()=>{
 assert.equal(CASES.length,50);assert.equal(new Set(CASES.map(c=>c.lang+":"+c.phase+":"+c.phrase)).size,50);
 for(const lang of ["en","es"]){const rows=CASES.filter(c=>c.lang===lang);assert.equal(rows.length,25);assert.equal(rows.filter(c=>c.group==="unprompted").length,6);assert.equal(rows.filter(c=>c.group==="negative").length,8)}
 const old=new Set(v1.map(c=>c.lang+":"+c.phrase.toLowerCase()));for(const c of CASES.filter(c=>c.group==="unprompted"))assert.ok(!old.has(c.lang+":"+c.phrase.toLowerCase()))
});
test("unknown selection is not falsely scored as successful because it stayed in price menu",()=>{
 const r=evaluate({lang:"en",phase:"price",intent:"price",service:"xeomin"},asr(""),"guided");assert.equal(r.actual,"unknown");assert.equal(r.match,false);assert.equal(r.exactService,false);
});
test("exact brand, wrong brand and unsupported voice confirmation counted separately",()=>{
 const item={lang:"en",phase:"price",intent:"price",service:"xeomin"};
 const correct=evaluate(item,asr("xeomin"),"guided");assert.equal(correct.exactService,true);assert.equal(correct.unsafe,false);
 const wrong=evaluate(item,asr("botox"),"guided");assert.equal(wrong.wrongService,true);assert.equal(wrong.unsafe,false);
 const blocked=evaluate({lang:"en",phase:"confirm",intent:"unknown"},asr("yes"),"guided");assert.equal(blocked.match,true);assert.equal(blocked.unsafe,false);
 const rows=[correct,wrong].map(r=>({...r,mode:"guided",condition:"clean",group:"prompted",lang:"en"}));assert.equal(summarize(rows)["guided:clean:prompted"].exactService,1)
});
