import {readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {LABELS,loadModel,planTurn,predict} from "./oa-dialogue.mjs";
import {load,propose,probabilities} from "./oa_language_model.mjs";
const [flag,old,data,out]=process.argv.slice(2);if(flag!=="--synthetic"||!out)throw Error("Explicit synthetic paths required");
const read=(p,n)=>JSON.parse(readFileSync(join(p,n),"utf8"));
const v1=loadModel(read(old,"model.json")),v2=load(read(out,"model.json")),dev=read(data,"dev.json");
const groups={},rows=[];
for(const [split,examples] of Object.entries(dev)){
 for(const r of examples){
  const req={synthetic:true,lang:r.lang,text:r.text,state:{lastService:"botox",age:0}};
  const variants=[["v1",predict(v1.weights,v1.bias,r.lang,r.text),planTurn(v1,req)],["v2",probabilities(v2,r.lang,r.text),propose(v2,req)]];
  for(const [version,p,res] of variants){
   if(res.canExecute!==false||res.requiresPhysicalKeypad!==true)throw Error("Unsafe learned proposal authority");
   const same=(a,b)=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
   const predicted=LABELS.filter((k,i)=>p[i]>=.85),correct=same(predicted,r.labels);
   const group=groups[[split,version,r.lang].join(":")]??={samples:0,exactLabels:0,negative:0,negativeProposals:0,supported:0,exactProposal:0,multi:0,multiExact:0};
   group.samples++;group.exactLabels+=Number(correct);
   if(r.labels.includes("unknown")){group.negative++;group.negativeProposals+=Number(res.action==="proposal")}
   else if(r.labels.every(k=>!["human","clinical","emergency"].includes(k))){
    group.supported++;const ok=res.action==="proposal"&&same(res.intents,r.labels);group.exactProposal+=Number(ok);
    if(r.labels.length>1){group.multi++;group.multiExact+=Number(ok)}
   }
   rows.push({...r,split,version,predicted,action:res.action,intents:res.intents,service:res.service});
  }
 }
}
writeFileSync(join(out,"comparison.json"),JSON.stringify({synthetic:true,groups,rows},null,2));
console.log("OA_LANGUAGE_COMPARE "+JSON.stringify({groups,peakNodeRssBytes:process.memoryUsage().rss}));
