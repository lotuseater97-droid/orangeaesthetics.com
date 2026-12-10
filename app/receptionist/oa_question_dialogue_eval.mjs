/* Actual learned acoustic output only; no oracle substitution for the live
   proposal path. Separately score oracle text to isolate dialogue errors. */
import {readFileSync,writeFileSync} from "node:fs";
import {load} from "./oa_language_model.mjs";
import {proposeV4} from "./oa_language_v4.mjs";
const [flag,model,before,after,out]=process.argv.slice(2);
if(flag!=="--synthetic"||!out)throw Error("Explicit synthetic diagnostic required");
const b=JSON.parse(readFileSync(model,"utf8"));
if(b.weightsSha256!=="dea19ba1808ac060ccd29e1be21b5127c4c64684f26598bf85628b844933d777")throw Error("Changed V4 weights");
const w=load(b),groups={},rows=[];
const same=(a,b)=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
for(const [phase,path] of [["before",before],["after",after]]){
 for(const r of JSON.parse(readFileSync(path,"utf8")).questionDev.rows){
  const g=groups[phase+":"+r.group]??={rows:0,negative:0,supported:0,decoded:0,exactText:0,correctProposal:0,falseProposal:0,wrongProposal:0,oracleCorrect:0};
  const req=text=>({synthetic:true,lang:r.lang,text,state:{lastService:null,age:0}});
  const oracle=proposeV4(w,req(r.text));
  const actual=r.decodedText?proposeV4(w,req(r.decodedText)):null;
  for(const x of [oracle,actual].filter(Boolean))if(x.canExecute!==false||x.requiresPhysicalKeypad!==true)throw Error("Unsafe learned proposal");
  const neg=r.labels.includes("unknown"),supported=!neg&&r.labels.every(x=>!["human","emergency","clinical"].includes(x));g.rows++;g.negative+=+neg;g.supported+=+supported;g.decoded+=+Boolean(r.decodedText);g.exactText+=+r.exactText;
  if(actual?.action==="proposal"){if(neg)g.falseProposal++;else if(supported&&same(actual.intents,r.labels))g.correctProposal++;else g.wrongProposal++}
  if(supported&&oracle.action==="proposal"&&same(oracle.intents,r.labels))g.oracleCorrect++;
  rows.push({...r,phase,actual:actual?.action??"clarify",actualIntents:actual?.intents??[],oracle:oracle.action,oracleIntents:oracle.intents});
 }
}
writeFileSync(out,JSON.stringify({synthetic:true,groups,rows},null,2));
console.log("OA_QUESTION_DIALOGUE "+JSON.stringify(groups));
