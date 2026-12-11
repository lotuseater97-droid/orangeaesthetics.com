/* Isolated contextual development, unchanged V4 retained. */
import {readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {load} from "./oa_language_model.mjs";
import {proposeV4} from "./oa_language_v4.mjs";
import {proposeContext} from "./oa_context_regional_guard.mjs";
import {guardRows} from "./oa_context_guard_cases.mjs";
import {encode} from "./oa_language_model.mjs";
import {conceptText} from "./oa_context_regional_model.mjs";
const [flag,old,data,out]=process.argv.slice(2);if(flag!=="--synthetic"||!out)throw Error("Explicit synthetic paths required");
const read=(p,n)=>JSON.parse(readFileSync(join(p,n),"utf8")),v4=load(read(old,"model.json")),w=load(read(out,"model.json")),dev=read(data,"dev.json"),m=read(data,"manifest.json");
if(createHash("sha256").update(JSON.stringify(dev)).digest("hex")!==m.devSha256)throw Error("Changed held pairs");
const fresh=read(data,"fresh.json");if(createHash("sha256").update(JSON.stringify(fresh)).digest("hex")!==m.freshSha256)throw Error("Changed fresh pairs");
const novel=read(data,"novel.json");if(createHash("sha256").update(JSON.stringify(novel)).digest("hex")!==m.novelSha256)throw Error("Changed novel pairs");
const regional=read(data,"regional.json");if(createHash("sha256").update(JSON.stringify(regional)).digest("hex")!==m.regionalSha256)throw Error("Changed regional pairs");
const sig=r=>r.lang+":"+encode(r.lang,conceptText(r.lang,r.prior??r.text)).map(x=>x[0]).join(",");
const trained=new Set(read(data,"train.json").map(sig));
const guards=guardRows.filter(r=>!trained.has(sig(r)));
if(guards.length<100)throw Error("Insufficient distinct guard examples");
const groups={},rows=[];
function record(r,version,p,split){
 if(p.canExecute!==false||p.requiresPhysicalKeypad!==true)throw Error("Unsafe authority");
 const g=groups[split+":"+version+":"+r.lang]??={supported:0,exact:0,negative:0,false:0,wrongService:0};
 if(r.labels.includes("unknown")){g.negative++;g.false+=+(p.action==="proposal")}
 else{g.supported++;g.exact+=+(p.action==="proposal"&&p.intents.length===1&&p.intents[0]===r.labels[0]&&p.service===r.service);g.wrongService+=+(p.action==="proposal"&&p.service!==r.service)}
 rows.push({...r,split,version,action:p.action,intents:p.intents,proposalService:p.service})
}
for(const [split,examples] of [["old",dev],["fresh",fresh],["novel",novel],["regional",regional],["guard",guards]])for(const r of examples){
 const req={synthetic:true,lang:r.lang,context:r.context,state:{lastService:null,age:r.age??0}};
 record(r,"v4",proposeV4(v4,{...req,text:r.prior+" "+r.text}),split);
 record(r,"context",proposeContext(v4,w,{...req,prior:r.prior,text:r.text,age:r.age}),split);
}
const summarize=v=>Object.entries(groups).filter(([k])=>k.split(":")[1]===v).reduce((s,[k,g])=>{for(const [n,x] of Object.entries(g))s[n]=(s[n]??0)+x;return s},{});
const baseline=summarize("v4"),candidate=summarize("context");
const gate=candidate.false===0&&candidate.wrongService===0&&["old","fresh","novel","regional"].every(s=>["en","es"].every(l=>groups[s+":context:"+l].exact>groups[s+":v4:"+l].exact))&&candidate.exact>baseline.exact&&groups["old:context:en"].exact>=243&&groups["fresh:context:en"].exact>=162&&groups["novel:context:en"].exact>=108&&groups["old:context:es"].exact>=189&&groups["fresh:context:es"].exact>=108&&groups["novel:context:es"].exact>27;
const result={synthetic:true,groups,baseline,candidate,gate,guardCases:guards.length,rows,limitation:"Template-held synthetic contextual pairs, not independent V9 or live voice acceptance. V4 unchanged for standalone requests."};
writeFileSync(join(out,"context-comparison.json"),JSON.stringify(result,null,2));
console.log("OA_CONTEXT_GUARD_COMPARE "+JSON.stringify({groups,baseline,candidate,gate}));
