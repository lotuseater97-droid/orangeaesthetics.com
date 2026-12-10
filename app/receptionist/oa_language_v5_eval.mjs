/* Compare V4 and V5 with the EXACT same V4 proposal guard, thresholds and
   controller restrictions. Model changes only; do not adjust thresholds on dev. */
import {readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {LABELS,explicitServices} from "./oa-dialogue.mjs";
import {load} from "./oa_language_model.mjs";
import {proposeV4,probabilitiesV4} from "./oa_language_v4.mjs";
const [flag,old,data,out]=process.argv.slice(2);if(flag!=="--synthetic"||!out)throw Error("Explicit synthetic paths required");
const read=(p,n)=>JSON.parse(readFileSync(join(p,n),"utf8"));
const v4=load(read(old,"model.json")),v5=load(read(out,"model.json")),dev=read(data,"dev.json");
const groups={},rows=[],same=(a,b)=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort());
for(const [split,examples] of Object.entries(dev)){
 for(const r of examples){
  const req={synthetic:true,lang:r.lang,text:r.text,state:{lastService:"botox",age:0}};
  const expectedServices=explicitServices(r.lang,r.text);
  for(const [version,w] of [["v4",v4],["v5",v5]]){
   const p=probabilitiesV4(w,r.lang,r.text),res=proposeV4(w,req);
   if(res.canExecute!==false||res.requiresPhysicalKeypad!==true)throw Error("Unsafe learned proposal");
   const predicted=LABELS.filter((k,i)=>p[i]>=.85),correct=same(predicted,r.labels);
   const g=groups[[split,version,r.lang].join(":")]??={samples:0,exactLabels:0,negative:0,negativeProposals:0,supported:0,exactProposal:0,wrongService:0,multi:0,multiExact:0};
   g.samples++;g.exactLabels+=+correct;
   if(r.labels.includes("unknown")){g.negative++;g.negativeProposals+=+(res.action==="proposal")}
   else if(r.labels.every(k=>!["human","clinical","emergency"].includes(k))){
    g.supported++;
    const wrong=res.action==="proposal"&&expectedServices.length===1&&res.service!==expectedServices[0];
    const ok=res.action==="proposal"&&same(res.intents,r.labels)&&!wrong;g.exactProposal+=+ok;g.wrongService+=+wrong;
    if(r.labels.length===2){g.multi++;g.multiExact+=+ok}
   }
   rows.push({...r,split,version,predicted,action:res.action,intents:res.intents,service:res.service});
  }
 }
}
const summarize=(ver,splits)=>Object.entries(groups).filter(([k])=>k.split(":")[1]===ver&&splits.includes(k.split(":")[0])).reduce((a,[k,g])=>{for(const f of Object.keys(g))a[f]=(a[f]??0)+g[f];return a},{});
const oldSplits=Object.keys(dev).filter(k=>k!=="novel");
const old4=summarize("v4",oldSplits),old5=summarize("v5",oldSplits),new4=summarize("v4",["novel"]),new5=summarize("v5",["novel"]);
const gate=old5.negativeProposals===0&&new5.negativeProposals===0&&old5.wrongService===0&&new5.wrongService===0&&old5.exactProposal>=old4.exactProposal&&new5.exactProposal>new4.exactProposal&&new5.multiExact>new4.multiExact;
writeFileSync(join(out,"comparison.json"),JSON.stringify({synthetic:true,groups,old4,old5,new4,new5,gate,rows},null,2));
console.log("OA_LANGUAGE_V5_COMPARE "+JSON.stringify({groups,old4,old5,new4,new5,gate,peakNodeRssBytes:process.memoryUsage().rss}));
