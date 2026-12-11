/* Compare exact existing guarded regional model and new weights on every
   frozen split plus a distinct new held group. No authority changes. */
import {readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {load,encode} from "./oa_language_model.mjs";
import {conceptText} from "./oa_context_regional_model.mjs";
import {proposeContext} from "./oa_context_regional_guard.mjs";
import {guardRows} from "./oa_context_guard_cases.mjs";
const [flag,v4path,priorPath,data,out]=process.argv.slice(2);
if(flag!=="--synthetic"||!out)throw Error("Explicit synthetic paths required");
const read=(p,n)=>JSON.parse(readFileSync(join(p,n),"utf8")),hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const m=read(data,"manifest.json"),v4=load(read(v4path,"model.json")),prior=load(read(priorPath,"model.json")),candidate=load(read(out,"model.json"));
const sets=Object.fromEntries(["dev","fresh","novel","regional"].map(k=>[k,read(data,k+".json")]));
for(const [k,v] of Object.entries(sets))if(hash(v)!==m[k+"Sha256"])throw Error("Changed held "+k);
sets.next=read(data,"next-held.json");
if(hash(sets.next)!==m.nextHeldSha256)throw Error("Changed new held");
const sig=r=>r.lang+":"+encode(r.lang,conceptText(r.lang,r.prior??r.text)).map(x=>x[0]).join(",");
const trained=new Set(read(data,"train.json").map(sig));
if(sets.next.some(r=>trained.has(sig(r))))throw Error("New held encoded overlap");
sets.guard=guardRows.filter(r=>!trained.has(sig(r)));
const groups={},rows=[];
for(const [split,cases] of Object.entries(sets))for(const r of cases)for(const [version,w] of [["prior",prior],["candidate",candidate]]){
 const p=proposeContext(v4,w,{synthetic:true,lang:r.lang,prior:r.prior,text:r.text,context:r.context,age:r.age??0,state:{lastService:null,age:0}});
 if(p.canExecute!==false||p.requiresPhysicalKeypad!==true)throw Error("Unsafe authority");
 const g=groups[split+":"+r.lang+":"+version]??={supported:0,exact:0,negative:0,false:0,wrongService:0,wrongIntent:0};
 if(r.labels.includes("unknown")){g.negative++;g.false+=+(p.action==="proposal")}
 else{g.supported++;g.exact+=+(p.action==="proposal"&&p.intents.length===1&&p.intents[0]===r.labels[0]&&p.service===r.service);g.wrongService+=+(p.action==="proposal"&&p.service!==r.service);g.wrongIntent+=+(p.action==="proposal"&&(p.intents.length!==1||p.intents[0]!==r.labels[0]))}
 rows.push({split,version,lang:r.lang,prior:r.prior,text:r.text,expected:r.labels,expectedService:r.service,action:p.action,intents:p.intents,service:p.service});
}
const keys=Object.keys(groups).filter(k=>k.endsWith(":candidate"));
const gate=keys.every(k=>{const a=groups[k],b=groups[k.replace(":candidate",":prior")];return a.false===0&&a.wrongService===0&&a.wrongIntent===0&&a.exact>=b.exact})&&keys.filter(k=>k.startsWith("next:")).some(k=>groups[k].exact>groups[k.replace(":candidate",":prior")].exact);
const report={synthetic:true,groups,gate,rows,limitation:"New synthetic phrase/encoded-disjoint controls; operational guard unchanged."};
writeFileSync(join(out,"next-context-comparison.json"),JSON.stringify(report,null,2));console.log("OA_CONTEXT_V2_COMPARE "+JSON.stringify({groups,gate}));
