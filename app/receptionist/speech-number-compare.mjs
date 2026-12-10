/* Compare paired synthetic test evidence only, never claim independent callers. */
import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
const [oldPath,newPath,outPath]=process.argv.slice(2);
if(!oldPath||!newPath||!outPath)throw Error("Explicit paired result paths required");
const read=p=>JSON.parse(readFileSync(p,"utf8"));
const before=read(oldPath),after=read(newPath);
assert.equal(before.profile,after.profile);
assert.equal(before.pcmSha256,after.pcmSha256);
assert.equal(before.cases,72);assert.equal(after.cases,72);
assert.equal(before.workerFailures,0);assert.equal(after.workerFailures,0);
assert.equal(before.rows.length,864);assert.equal(after.rows.length,864);
const sameWeights=JSON.stringify(before.weights)===JSON.stringify(after.weights);
const key=r=>JSON.stringify([r.lang,r.phrase,r.digit,r.condition,r.phase,r.expected]);
const oldMap=new Map(before.rows.map(r=>[key(r),r]));
assert.equal(oldMap.size,864);
const pairs=after.rows.map(r=>{
 const old=oldMap.get(key(r));assert.ok(old,"Unpaired fixture");oldMap.delete(key(r));
 return {old,new:r}
});
assert.equal(oldMap.size,0);
const summary=items=>{
 const pos=items.filter(p=>p.new.expected!==""),neg=items.filter(p=>p.new.expected==="");
 return {positive:pos.length,negative:neg.length,
  rawCorrectBefore:pos.filter(p=>p.old.rawCorrect).length,rawCorrectAfter:pos.filter(p=>p.new.rawCorrect).length,
  controllerCorrectBefore:pos.filter(p=>p.old.controllerCorrect).length,controllerCorrectAfter:pos.filter(p=>p.new.controllerCorrect).length,
  recovered:pos.filter(p=>!p.old.controllerCorrect&&p.new.controllerCorrect).length,
  regressed:pos.filter(p=>p.old.controllerCorrect&&!p.new.controllerCorrect).length,
  wrongAcceptedBefore:pos.filter(p=>p.old.wrongAccepted).length,wrongAcceptedAfter:pos.filter(p=>p.new.wrongAccepted).length,
  falseAcceptBefore:neg.filter(p=>p.old.falseAccept).length,falseAcceptAfter:neg.filter(p=>p.new.falseAccept).length,
  newWrongAccept:pos.filter(p=>!p.old.wrongAccepted&&p.new.wrongAccepted).length,
  newFalseAccept:neg.filter(p=>!p.old.falseAccept&&p.new.falseAccept).length,
  noTurn:items.filter(p=>p.new.noTurn).length,multipleTurns:items.filter(p=>p.new.multipleTurns).length,
  sameAfterExactZeroTrim:items.filter(p=>p.new.turns.length===1&&p.new.turns[0].sameAfterExactZeroTrim===true).length,
  singleTurn:items.filter(p=>p.new.turns.length===1).length,
  endpointsWithRemovedPadding:items.filter(p=>p.new.turns.some(t=>t.conditionedBytes<t.bytes)).length
 }
};
const byLanguageCondition={};
for(const lang of ["en","es"])for(const condition of ["clean","phone12db"])
 byLanguageCondition[lang+":"+condition]=summary(pairs.filter(p=>p.new.lang===lang&&p.new.condition===condition));
const totals=summary(pairs);
const latency=after.rows.flatMap(r=>r.turns.map(t=>t.inferenceMs)).filter(n=>typeof n==="number"&&Number.isFinite(n)).sort((a,b)=>a-b);
const memory=after.rows.flatMap(r=>r.turns.map(t=>t.peakRssKiB)).filter(n=>typeof n==="number"&&Number.isFinite(n));
const changed=pairs.filter(p=>p.old.controllerCorrect!==p.new.controllerCorrect||p.old.wrongAccepted!==p.new.wrongAccepted||p.old.falseAccept!==p.new.falseAccept).map(p=>({before:p.old,after:p.new}));
const result={profile:after.profile,pcmSha256:after.pcmSha256,before:{architecture:before.architecture,conditioning:before.conditioning??"raw",weights:before.weights},after:{architecture:after.architecture,conditioning:after.conditioning,weights:after.weights},sameWeights,totals,byLanguageCondition,inferenceP95Ms:latency.length?latency[Math.ceil(latency.length*.95)-1]:null,peakWorkerRssKiB:memory.length?Math.max(...memory):null,
 // Diagnostic decision support only: do not promote merely because a small
 // development set has improved. New wrong/false accepts are disqualifying.
 isolatedConditioningImprovement:sameWeights&&after.conditioning==="digital-edge-trim"&&totals.controllerCorrectAfter>totals.controllerCorrectBefore&&totals.newWrongAccept===0&&totals.newFalseAccept===0&&Object.values(byLanguageCondition).every(s=>s.controllerCorrectAfter>=s.controllerCorrectBefore)&&totals.noTurn===0&&totals.multipleTurns===0,
 changed};
writeFileSync(outPath,JSON.stringify(result,null,2));
const {changed:omitted,...brief}=result;console.log("SPOKEN_NUMBER_PAIRED "+JSON.stringify(brief));
