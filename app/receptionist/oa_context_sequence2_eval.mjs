/* Identical prior held cohorts, unchanged guard, no production promotion. */
import {readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {load,encode} from "./oa_language_model.mjs";
import {normalize} from "./oa-dialogue.mjs";
import {conceptText} from "./oa_context_regional_model.mjs";
import {guardRows} from "./oa_context_guard_cases.mjs";
import {proposeContext as original} from "./oa_context_regional_guard.mjs";
import {proposeContext as candidate} from "./oa_context_order_guard.mjs";
import {proposeContext as guarded} from "./oa_context_hypothetical_guard.mjs";
import {loadOrder,orderLogits,orderVector,BASE} from "./oa_context_order_model.mjs";
import {loadVeto,applyVeto,ORDER} from "./oa_context_veto_model.mjs";
import {loadSequence,sequenceLogits,applySequence} from "./oa_context_sequence_model.mjs";
const [flag,v4path,preferred,previous,data,guardBase,tenthData,eleventhData,twelfthData,priorOrder,priorData,vetoData,vetoModel,sequenceData,sequenceModel,newData,out]=process.argv.slice(2);
if(flag!=="--synthetic"||!out)throw Error("Explicit synthetic comparison required");
const read=(p,n)=>JSON.parse(readFileSync(join(p,n),"utf8")),hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const m=read(data,"manifest.json"),train=read(data,"train.json"),p=read(previous,"model.json"),w=load(p),veto=loadVeto(read(vetoModel,"veto.json")),sequence=loadSequence(read(out,"sequence.json")),cache=new Map();
const pm=read(priorOrder,"model.json"),priorResidual=loadOrder(pm),nm=read(newData,"manifest.json"),expanded=read(newData,"train.json"),held=read(newData,"sixteenth-held.json"),heldFamilies=read(newData,"held-families.json");
if(pm.weightsSha256!=="e9a1c7d697d6ecf4af3419d01c61c4e30bb929ac121cb9a8c330144e33b02d4b"||nm.parentOrderWeightsSha256!==pm.weightsSha256||hash(expanded)!==nm.trainSha256||hash(held)!==nm.sixteenthHeldSha256||hash(heldFamilies)!==nm.heldFamiliesSha256||read(out,"sequence.json").trainSha256!==nm.trainSha256)throw Error("Changed new independent family lineage");
if(p.weightsSha256!==BASE||hash(train)!==m.trainSha256||m.trainSha256!=="543fb760edd2feb19609eb2fa3579a7182e8dfc4009d2e2a592129d91133086d")throw Error("Changed comparison lineage");
for(const row of read(out,"parity.json")){
 const z=sequenceLogits(sequence,row.lang,row.text);
 if(z.some((v,i)=>Math.abs(v-row.logits[i])>2e-4))throw Error("Python/JS residual parity failed");
}
if(JSON.stringify(orderVector("en","please book a visit"))===JSON.stringify(orderVector("en","a visit please book")))throw Error("Order-insensitive feature failure");
const v4=load(read(v4path,"model.json")),old=load(read(preferred,"model.json"));
const previousSequenceManifest=read(sequenceModel,"sequence.json"),previousSequence=loadSequence(previousSequenceManifest),previousCache=new Map();
if(previousSequenceManifest.weightsSha256!=="1819c64721d937601e1a8e3c193c788c3aa7fd6023c4165926a14d2b5c67eb30"||previousSequenceManifest.optimizerSha256!=="8fe19fd6232ead1c87daa5da809cb4ee4f218411b854e6110bd9545a781b16c2"||previousSequenceManifest.trainSha256!=="cdc30867003910f9fda27fd167cfb42e4155617126ba490d2985fac43df77a42")throw Error("Changed sequence parent");
const groups={},rows=[];
const splits=[["old","dev.json","devSha256"],["fresh","fresh.json","freshSha256"],["novel","novel.json","novelSha256"],["regional","regional.json","regionalSha256"],...["next","third","fourth","fifth","sixth","seventh","eighth","ninth"].map(k=>[k,k+"-held.json",k+"HeldSha256"])];
const signature=r=>r.lang+":"+encode(r.lang,conceptText(r.lang,r.prior??r.text)).map(x=>x[0]).join(",");
const trained=new Set(train.map(signature)),trainedText=new Set(train.map(r=>r.lang+":"+normalize(r.text)));
const cohorts=splits.map(([k,file,pin])=>{const a=read(data,file);if(hash(a)!==m[pin])throw Error("Changed "+k+" held");return [k,a]});
cohorts.push(["guard",guardRows.filter(r=>!trained.has(signature(r))&&!trainedText.has(r.lang+":"+normalize(r.prior)))]);
const expText=new Set(expanded.map(r=>r.lang+":"+normalize(r.text))),expSig=new Set(expanded.map(signature)),expOrder=new Set(expanded.map(r=>r.lang+":"+orderVector(r.lang,r.text).map(x=>x[0]).join(",")));
if(held.some(r=>expText.has(r.lang+":"+normalize(r.prior))||expSig.has(signature(r))||expOrder.has(r.lang+":"+orderVector(r.lang,r.prior).map(x=>x[0]).join(","))))throw Error("New held training overlap");
const tenth=read(tenthData,"tenth-held.json");if(hash(tenth)!=="79460cc9faefc5cd9214109b94fd96bb064d92c35bdf9fdf702c489ed74938bc")throw Error("Changed tenth held regression");
const eleventh=read(eleventhData,"eleventh-held.json");if(hash(eleventh)!=="76f6927a70514437ffc6c4e54b5730f5c1b0dc2fab50e5455e22f91cc0b5712b")throw Error("Changed eleventh regression");
const gm=read(guardBase,"model.json");if(gm.weightsSha256!=="485f58119a1413653c4c6a1740fd76089db7591f29f104e8f6908be0de2bf139")throw Error("Changed successful guard model");const safe=loadOrder(gm);
const twelfth=read(twelfthData,"twelfth-held.json");if(hash(twelfth)!=="2ba26e70fd3ff8e97f286049f89eeecc0b47a169602cc0cdaa8484fb64ece1a0")throw Error("Changed twelfth regression");
const thirteenth=read(priorData,"thirteenth-held.json");if(hash(thirteenth)!=="59c8a63c5619b92e78f9bd89a1ba0bfd2633cd32cfeaf7ec1371592920c5c8da")throw Error("Changed thirteenth regression");
const fourteenth=read(vetoData,"fourteenth-held.json");if(hash(fourteenth)!=="172acf986fd0ff67ca46d85f39ff000466af7af764ff6a4159e3f4e9c5f604d7")throw Error("Changed fourteenth regression");
const fifteenth=read(sequenceData,"fifteenth-held.json");if(hash(fifteenth)!=="a7991e6da9d94363079d8967745a50034dd6451420c6479a8ed0b1735b24596c")throw Error("Changed fifteenth regression");
cohorts.push(["tenth",tenth],["eleventh",eleventh],["twelfth",twelfth],["thirteenth",thirteenth],["fourteenth",fourteenth],["fifteenth",fifteenth],["sixteenth",held]);
for(const [split,cohort] of cohorts)for(const r of cohort){
 const req={synthetic:true,lang:r.lang,context:r.context,prior:r.prior,text:r.text,age:r.age,state:{lastService:null,age:0}};
 for(const [name,p] of [["preferred",original(v4,old,req)],["previous",original(v4,w,req)],["priorOrder",candidate(v4,{base:w,order:priorResidual},req)],["guardOnly",guarded(v4,{base:w,order:safe},req)],["parentGuarded",guarded(v4,{base:w,order:priorResidual},req)],["previousVeto",applyVeto(guarded(v4,{base:w,order:priorResidual},req),veto,w,priorResidual,req)],["previousSequence",applySequence(guarded(v4,{base:w,order:priorResidual},req),previousSequence,req,previousCache)],["candidate",applySequence(guarded(v4,{base:w,order:priorResidual},req),sequence,req,cache)]]){
    if(p.canExecute!==false||p.requiresPhysicalKeypad!==true)throw Error("Unsafe proposal authority");
    const g=groups[split+":"+r.lang+":"+name]??={supported:0,exact:0,negative:0,false:0,wrong:0};
    if(r.labels.includes("unknown")){g.negative++;g.false+=+(p.action==="proposal")}
    else{g.supported++;const exact=p.action==="proposal"&&p.intents.length===1&&p.intents[0]===r.labels[0]&&p.service===r.service;g.exact+=+exact;g.wrong+=+(p.action==="proposal"&&!exact)}
    rows.push({split,lang:r.lang,prior:r.prior,text:r.text,model:name,action:p.action,actualService:p.service,intents:p.intents});
 }
}
const g=Object.entries(groups).filter(([k])=>k.endsWith(":candidate"));
const sameCohortGate=g.filter(([k])=>!k.startsWith("sixteenth:")).every(([k,v])=>v.false===0&&v.wrong===0&&v.exact>=Math.max(...["previous","preferred","priorOrder","guardOnly","parentGuarded","previousVeto","previousSequence"].map(name=>groups[k.replace(":candidate",":"+name)].exact)));
const freshGate=g.filter(([k])=>k.startsWith("sixteenth:")).every(([k,v])=>v.false===0&&v.wrong===0&&v.exact>=Math.max(...["previous","preferred","priorOrder","guardOnly","parentGuarded","previousVeto","previousSequence"].map(name=>groups[k.replace(":candidate",":"+name)].exact)))&&g.filter(([k])=>k.startsWith("sixteenth:")).some(([k,v])=>v.exact>groups[k.replace(":candidate",":priorOrder")].exact);
const summary={synthetic:true,groups,sameCohortGate,freshGate,strictAdvancement:false,canExecute:false,limitation:"Retained cohorts through fifteenth plus new disjoint sixteenth. Exact prior sequence optimizer resumed. Two-sided train-only margin, unchanged .85 threshold. Raw ordered character sequence signal is separate from prior hashed vectors. Separate learned veto never creates a proposal; exact 6774-step parent remains frozen. Successful guard baseline and exact previous candidate independently compared. Guard-only, learned-only, combined comparison; no held training. Previous strict chained gate remains false. No independent guided-task V9 use."};
writeFileSync(join(out,"order-comparison.json"),JSON.stringify({...summary,rows}));console.log("OA_CONTEXT_SEQUENCE_COMPARE "+JSON.stringify(summary));
