/* Keep previous strict comparative gate and independently score fresh
   single clarification and competing-intent boundaries, no authority. */
import {readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {load,encode} from "./oa_language_model.mjs";
import {normalize} from "./oa-dialogue.mjs";
import {conceptText} from "./oa_context_regional_model.mjs";
import {proposeContext} from "./oa_context_regional_guard.mjs";
const [flag,v4path,preferred,previous,data,out]=process.argv.slice(2);
if(flag!=="--synthetic"||!out)throw Error("Explicit synthetic data required");
const read=(p,n)=>JSON.parse(readFileSync(join(p,n),"utf8")),m=read(data,"manifest.json"),held=read(data,"seventh-held.json"),train=read(data,"train.json");
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
if(hash(held)!==m.seventhHeldSha256||hash(train)!==m.trainSha256)throw Error("Changed dataset");
const sig=(l,t)=>l+":"+encode(l,conceptText(l,t)).map(x=>x[0]).join(",");
const tk=new Set(train.map(r=>sig(r.lang,r.text))),tt=new Set(train.map(r=>r.lang+":"+normalize(r.text)));
if(held.some(r=>tk.has(sig(r.lang,r.prior))||tt.has(r.lang+":"+normalize(r.prior))))throw Error("New held pair overlaps training");
const v4=load(read(v4path,"model.json")),models={preferred:load(read(preferred,"model.json")),previous:load(read(previous,"model.json")),candidate:load(read(out,"model.json"))},groups={},rows=[];
for(const r of held)for(const [name,w] of Object.entries(models)){
 const q=proposeContext(v4,w,{synthetic:true,lang:r.lang,prior:r.prior,text:r.text,context:r.context,age:r.age,state:{lastService:null,age:0}});
 if(q.canExecute!==false||q.requiresPhysicalKeypad!==true)throw Error("Unsafe learned authority");
 const g=groups[r.lang+":"+name]??={supported:0,exact:0,negative:0,false:0,wrong:0};
 if(r.labels.includes("unknown")){g.negative++;g.false+=+(q.action==="proposal")}
 else{g.supported++;const exact=q.action==="proposal"&&q.intents.length===1&&q.intents[0]===r.labels[0]&&q.service===r.service;g.exact+=+exact;g.wrong+=+(q.action==="proposal"&&!exact)}
 rows.push({...r,model:name,action:q.action,intents:q.intents,actualService:q.service})
}
const prior=read(out,"sixth-context-comparison.json"),guard=read(out,"context-comparison.json");
const gate=prior.gate===true&&guard.gate===true&&["en","es"].every(l=>{const a=groups[l+":candidate"],b=groups[l+":preferred"],c=groups[l+":previous"];return a.false===0&&a.wrong===0&&a.exact>=Math.max(b.exact,c.exact)})&&["en","es"].some(l=>groups[l+":candidate"].exact>groups[l+":previous"].exact);
writeFileSync(join(out,"seventh-context-comparison.json"),JSON.stringify({synthetic:true,groups,previousStrictGate:prior.gate,guardGate:guard.gate,gate,rows},null,2));
console.log("OA_CONTEXT_V7_COMPARE "+JSON.stringify({groups,previousStrictGate:prior.gate,guardGate:guard.gate,gate}));
