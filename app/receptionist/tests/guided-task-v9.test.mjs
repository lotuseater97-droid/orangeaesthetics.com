import test from "node:test";
import assert from "node:assert/strict";
import {TASKS,NEGATIVES,VOICES} from "../guided-task-v9-cases.mjs";
import {guidedText} from "../guided-speech.mjs";
import {selectionKey} from "../speech-recovery.mjs";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
const s=text=>({text,confidence:.99,synthetic:true});
test("v9 fixture labels, explicit selection identity and balanced languages",()=>{
 for(const lang of ["en","es"]){
  const positives=TASKS.filter(t=>t.lang===lang),negatives=NEGATIVES.filter(t=>t.lang===lang);
  assert.equal(positives.length,12);assert.equal(negatives.length,10);
  assert.equal(positives.filter(t=>t.service).length,8);
  assert.match(VOICES[lang].sha256,/^[a-f0-9]{64}$/);
  for(const t of positives){
   assert.ok(guidedText(s(t.turns[0].phrase),lang,"menu"),t.turns[0].phrase);
   if(t.service)assert.equal(selectionKey(guidedText(s(t.turns[1].phrase),lang,t.kind),t.kind),t.service,t.turns[1].phrase);
  }
  for(const n of negatives)assert.equal(guidedText(s(n.phrase),lang,["menu","price","service"].includes(n.phase)?n.phase:"restricted"),"",n.phrase);
 }
});
test("v9 benchmark exports fixed synthetic utterances without starting a worker",()=>{
 const path=fileURLToPath(new URL("../guided-task-benchmark.mjs",import.meta.url));
 const rows=JSON.parse(execFileSync(process.execPath,[path,"--cases","--v9"],{encoding:"utf8"}));
 assert.deepEqual(rows,[...TASKS.flatMap(t=>t.turns.map(x=>({lang:t.lang,phrase:x.phrase}))),...NEGATIVES.map(({lang,phrase})=>({lang,phrase}))]);
 assert.equal(rows.length,60);
});
