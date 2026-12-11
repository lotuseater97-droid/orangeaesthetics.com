/* Seventh independent contextual request-family expansion, preserve every prior held split.
   Context model only: competing intentions still require clarification. */
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {normalize,serviceAliases,explicitServices} from "./oa-dialogue.mjs";
import {encode,load} from "./oa_language_model.mjs";
import {conceptText} from "./oa_context_regional_model.mjs";
import {guardRows} from "./oa_context_guard_cases.mjs";
const [flag,priorData,priorModel,out]=process.argv.slice(2);
if(flag!=="--synthetic"||!out)throw Error("Explicit synthetic paths required");
const read=(p,n)=>JSON.parse(readFileSync(join(p,n),"utf8")),hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const old=read(priorData,"manifest.json"),w=read(priorModel,"model.json"),prev=read(priorData,"train.json");load(w);
if(w.weightsSha256!=="cbc21028e9f8ee0c552c357b9571ebfd3876681656b9a332765b54f4d1136560"||old.trainSha256!=="255f376f906b6b9470a018dbb1305687b729ed17fca415ecc5d4a2768d227108"||hash(prev)!==old.trainSha256||prev.length!==20760||hash(prev.slice(0,9960))!=="426dcf00a66fba4a5f0791e42d0a6a86f7e91646ffd666cd66e67dc1f0212619")throw Error("Changed guarded regional model");
const splits=Object.fromEntries(["dev","fresh","novel","regional"].map(k=>[k,read(priorData,k+".json")]));
for(const [k,v] of Object.entries(splits))if(hash(v)!==old[k+"Sha256"])throw Error("Changed held split "+k);
const nextHeld=read(priorData,"next-held.json");if(hash(nextHeld)!==old.nextHeldSha256)throw Error("Changed previous next-held");
const thirdHeld=read(priorData,"third-held.json");if(hash(thirdHeld)!==old.thirdHeldSha256)throw Error("Changed previous third-held");
const fourthHeld=read(priorData,"fourth-held.json");if(hash(fourthHeld)!==old.fourthHeldSha256)throw Error("Changed previous fourth-held");
const fifthHeld=read(priorData,"fifth-held.json");if(hash(fifthHeld)!==old.fifthHeldSha256)throw Error("Changed previous fifth-held");
const sixthHeld=read(priorData,"sixth-held.json");if(hash(sixthHeld)!==old.sixthHeldSha256)throw Error("Changed previous sixth-held");
const seventhHeld=read(priorData,"seventh-held.json");if(hash(seventhHeld)!==old.seventhHeldSha256||old.seventhHeldSha256!=="91900e4d0b3f00d64598beeea75b6f4327fa6bbf43bd6783ad3278facd2ad346")throw Error("Changed seventh held regression");
const eighthHeld=read(priorData,"eighth-held.json");if(hash(eighthHeld)!==old.eighthHeldSha256||old.eighthHeldSha256!=="c64739073a1954caaf731325ebf3ea09eb1d5f0618c497b4b42e214488f744fc")throw Error("Changed eighth held regression");
const sig=(lang,t)=>lang+":"+encode(lang,conceptText(lang,t)).map(x=>x[0]).join(",");
const key=(lang,t)=>lang+":"+normalize(t);
const blocked=new Set(),blockedText=new Set(),priorSig=new Set(prev.map(r=>sig(r.lang,r.text))),priorText=new Set(prev.map(r=>key(r.lang,r.text)));
const reserve=(lang,t)=>{blocked.add(sig(lang,t));blockedText.add(key(lang,t))};
for(const r of [...Object.values(splits).flat(),...nextHeld,...thirdHeld,...fourthHeld,...fifthHeld,...sixthHeld,...seventhHeld,...eighthHeld,...guardRows])reserve(r.lang,r.prior);
const aliases=serviceAliases(JSON.parse(readFileSync(new URL("./guided-phrases.json",import.meta.url),"utf8")));
const held={"en":{"price":["Is there a standard amount billed for each visit","Could I know the financial obligation first","What figure would appear on my bill","Can you explain what I would have to pay"],"service_request":["May I ask for assistance arranging to be seen","I need to put in a request for a suitable visit","Would you help me arrange to attend in person","I would like someone to coordinate a time for me"],"unknown":["That was a question I heard someone else ask","I am reading a price estimate aloud not requesting one","Please do not put in another appointment request","I need a visit request and directions to your office","I am asking about opening hours and scheduling together","I want to withdraw my previous request"]},"es":{"price":["Existe un importe habitual que se factura por cada visita","Podría conocer primero la obligación económica","Qué cifra aparecería en mi factura","Puede explicarme cuánto tendría que pagar"],"service_request":["Puedo solicitar ayuda para organizar que me atiendan","Necesito presentar una petición para una visita adecuada","Me ayudaría a coordinar mi asistencia en persona","Quisiera que alguien coordine una hora para mí"],"unknown":["Esa fue una pregunta que escuché hacer a otra persona","Estoy leyendo un presupuesto en voz alta no pidiendo uno","Por favor no presente otra solicitud de cita","Necesito solicitar una visita y llegar a su oficina","Pregunto por el horario y por concertar una visita a la vez","Quiero retirar mi petición anterior"]}};
const fresh=[];
for(const lang of ["en","es"])for(const [label,texts] of Object.entries(held[lang]))for(const prior of texts){
 const s=sig(lang,prior),k=key(lang,prior);
 if(blocked.has(s)||blockedText.has(k)||priorSig.has(s)||priorText.has(k))continue;
 reserve(lang,prior);
 for(const [service,names] of Object.entries(aliases[lang])){
  if(label==="unknown")for(const context of ["price","service"])fresh.push({lang,prior,text:names[0],context,age:0,labels:[label],service:null});
  else {
   const context=label==="price"?"price":"service";
   fresh.push({lang,prior,text:names[0],context,age:0,labels:[label],service});
   fresh.push({lang,prior,text:(lang==="en"?"i mean ":"me refiero a ")+names[0],context,age:0,labels:[label],service});
   fresh.push({lang,prior,text:names[0],context:context==="price"?"service":"price",age:0,labels:["unknown"],service:null});
   fresh.push({lang,prior,text:names[0],context,age:2,labels:["unknown"],service:null});
   fresh.push({lang,prior,text:(lang==="en"?"not ":"no ")+names[0],context,age:0,labels:["unknown"],service:null});
  }
 }
}
const stems={"en":{"price":[["Please tell me the approximate fee for","Please don't tell me the approximate fee for"],["I'd like to know the total amount billed for","I am not asking to know the total amount billed for"],["Can you estimate what I will pay for","Someone asked whether you can estimate what they will pay for"],["I need a rough financial estimate for","I do not need a rough financial estimate for"],["Would you give me the usual charge for","I was quoting someone asking for the usual charge for"],["Please clarify the expected expense of","Please do not clarify the expected expense of"],["Could reception outline the amount due for","I wasn't asking reception to outline the amount due for"],["I want to check the typical bill for","I don't want to check the typical bill for"]],"service_request":[["Please help me request a visit for","Please don't help me request a visit for"],["I'd like assistance arranging to be seen for","I don't want assistance arranging to be seen for"],["Can you help me submit a request concerning","Do not help me submit a request concerning"],["I need reception to help plan a visit for","I do not need reception to help plan a visit for"],["Would you help me organize a time for","My sister asked whether you could help her organize a time for"],["I want the office to assist me with a consultation for","I don't want the office to assist me with a consultation for"],["Could someone help arrange my attendance for","I am withdrawing my request to arrange attendance for"],["Please coordinate an assessment for","Please do not coordinate an assessment for"]]},"es":{"price":[["Dígame la tarifa aproximada de","No me diga la tarifa aproximada de"],["Me gustaría conocer el importe total facturado por","No estoy pidiendo conocer el importe total facturado por"],["Puede estimar cuánto pagaré por","Alguien preguntó si puede estimar cuánto pagaría por"],["Necesito una estimación económica aproximada de","No necesito una estimación económica aproximada de"],["Me indicaría el cobro habitual de","Estaba citando a alguien que preguntó por el cobro habitual de"],["Acláreme el gasto previsto de","No me aclare el gasto previsto de"],["Podría recepción indicar el importe adeudado por","No estoy pidiendo a recepción indicar el importe adeudado por"],["Quiero comprobar la factura típica de","No quiero comprobar la factura típica de"]],"service_request":[["Ayúdeme a solicitar una visita para","No me ayude a solicitar una visita para"],["Quisiera ayuda para organizar que me atiendan por","No quiero ayuda para organizar que me atiendan por"],["Puede ayudarme a presentar una petición sobre","No me ayude a presentar una petición sobre"],["Necesito que recepción ayude a planear una visita para","No necesito que recepción ayude a planear una visita para"],["Me ayudaría a organizar una hora para","Mi hermana preguntó si podría ayudarle a organizar una hora para"],["Quiero que el consultorio me ayude con una consulta para","No quiero que el consultorio me ayude con una consulta para"],["Podría alguien ayudarme a organizar mi asistencia para","Retiro mi solicitud de organizar la asistencia para"],["Coordine una valoración para","No coordine una valoración para"]]}};
const objects={en:["an initial assessment","a skin consultation","an in-office session","a scheduled treatment","a first appointment","an aesthetic procedure"],es:["una valoración inicial","una consulta de piel","una sesión presencial","un tratamiento programado","una primera cita","un procedimiento estético"]};
const next=[...prev],paired=[],used=new Set(),groups=new Map();
for(const l of ["en","es"])for(const [label,list] of Object.entries(stems[l]))for(const [positive,negative] of list)for(const object of objects[l]){
 const texts=[positive+" "+object,negative+" "+object],sigs=texts.map(t=>sig(l,t)),keys=texts.map(t=>key(l,t));
 if(texts.some(t=>t.length>100||explicitServices(l,t).length||!normalize(t))||sigs[0]===sigs[1]||keys[0]===keys[1])continue;
 if(sigs.some(s=>blocked.has(s)||priorSig.has(s)||used.has("s:"+s))||keys.some(k=>blockedText.has(k)||priorText.has(k)||used.has("t:"+k)))continue;
 sigs.forEach(s=>used.add("s:"+s));keys.forEach(k=>used.add("t:"+k));
 const rows=texts.map((t,i)=>({lang:l,text:t,labels:[i?"unknown":label],ids:encode(l,conceptText(l,t)).map(x=>x[0])}));
 const index=next.length;next.push(...rows);paired.push({lang:l,intent:label,positive:index,negative:index+1});
 const g=l+":"+label;groups.set(g,(groups.get(g)??0)+1);
}
if(groups.size!==4||[...groups.values()].some(n=>n<12)||fresh.filter(r=>r.labels[0]!=="unknown").length<72)throw Error("Insufficient disjoint contrastive pairs");
const original=next.slice(prev.length);
for(let r=0;r<3;r++)next.push(...original);
if(next.slice(prev.length).some(r=>blocked.has(sig(r.lang,r.text))||blockedText.has(key(r.lang,r.text))))throw Error("New held context leaked");
const m={...old,version:"regional-context-12-contrastive-pairs",trainRows:next.length,replayRows:prev.length,previousCandidateRows:prev.length-9960,distinctNewRows:original.length,newGroupCounts:Object.fromEntries(groups),pairedTrainRows:paired.length,pairSha256:hash(paired),priorTrainSha256:old.trainSha256,previousCandidateTrainSha256:old.trainSha256,trainSha256:hash(next),initialWeightsSha256:w.weightsSha256,ninthHeldSha256:hash(fresh),ninthHeldRows:fresh.length};
mkdirSync(out,{recursive:false});
for(const [n,v] of Object.entries({"manifest.json":m,"train.json":next,"next-held.json":nextHeld,"third-held.json":thirdHeld,"fourth-held.json":fourthHeld,"fifth-held.json":fifthHeld,"sixth-held.json":sixthHeld,"seventh-held.json":seventhHeld,"eighth-held.json":eighthHeld,"ninth-held.json":fresh,"train-pairs.json":paired,...Object.fromEntries(Object.entries(splits).map(([k,v])=>[k+".json",v]))}))writeFileSync(join(out,n),JSON.stringify(v));
console.log("OA_CONTEXT_V9_DATA "+JSON.stringify(m));
