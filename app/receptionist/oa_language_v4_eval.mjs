import {readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {LABELS,loadModel,planTurn,predict} from "./oa-dialogue.mjs";
import {load,propose,probabilities} from "./oa_language_model.mjs";
import {proposeV3,probabilitiesV3} from "./oa_language_v3.mjs";
import {proposeV4,probabilitiesV4} from "./oa_language_v4.mjs";
const [flag,old,data,out]=process.argv.slice(2);if(flag!=="--synthetic"||!out)throw Error("Explicit synthetic paths required");
const read=(p,n)=>JSON.parse(readFileSync(join(p,n),"utf8"));
const v3=load(read(old,"model.json")),v4=load(read(out,"model.json")),dev=read(data,"dev.json");
const groups={},rows=[];
for(const [split,examples] of Object.entries(dev)){
 for(const r of examples){
  const req={synthetic:true,lang:r.lang,text:r.text,state:{lastService:"botox",age:0}};
  const variants=[["v3",probabilitiesV3(v3,r.lang,r.text),proposeV3(v3,req)],["v3NewGuard",probabilitiesV3(v3,r.lang,r.text),proposeV4(v3,req)],["v4",probabilitiesV4(v4,r.lang,r.text),proposeV4(v4,req)]];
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
console.log("OA_LANGUAGE_V4_COMPARE "+JSON.stringify({groups,peakNodeRssBytes:process.memoryUsage().rss}));
