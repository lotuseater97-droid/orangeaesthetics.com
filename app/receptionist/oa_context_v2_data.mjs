/* Independent new request families, preserve all prior and guard splits.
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
if(w.weightsSha256!=="2a678344886397e2bbaa328fbc8bf179884c00a01da9c84621b4058e81bed9a5"||old.trainSha256!=="a57ee8c696eb653dd11061415a9e9887262da191f4a984c1c83fd91a7cd4dd6f"||hash(prev)!==old.trainSha256||prev.length!==5400)throw Error("Changed guarded regional model");
const splits=Object.fromEntries(["dev","fresh","novel","regional"].map(k=>[k,read(priorData,k+".json")]));
for(const [k,v] of Object.entries(splits))if(hash(v)!==old[k+"Sha256"])throw Error("Changed held split "+k);
const sig=(lang,t)=>lang+":"+encode(lang,conceptText(lang,t)).map(x=>x[0]).join(",");
const key=(lang,t)=>lang+":"+normalize(t);
const blocked=new Set(),blockedText=new Set(),priorSig=new Set(prev.map(r=>sig(r.lang,r.text))),priorText=new Set(prev.map(r=>key(r.lang,r.text)));
const reserve=(lang,t)=>{blocked.add(sig(lang,t));blockedText.add(key(lang,t))};
for(const r of [...Object.values(splits).flat(),...guardRows])reserve(r.lang,r.prior);
const aliases=serviceAliases(JSON.parse(readFileSync(new URL("./guided-phrases.json",import.meta.url),"utf8")));
const held={
 en:{price:["Would you outline the financial commitment for treatment","What expenditure should a new customer anticipate","Can you tell me what the fee would come to","I'd like a sense of the expense attached to a procedure"],service_request:["I hope to get a time on the clinic's calendar","Could reception assist in arranging an initial consultation","I am seeking a slot to meet someone at the practice","Might staff help me set a date for a visit"],unknown:["A friend recounted the expense of her treatment","There is no reason to put a visit in the calendar now","I want to know the fee plus make a visit request","Please undo the request I placed for a consultation","Tell me your address as well as arrange a consultation","That appointment belongs to a different practice"]},
 es:{price:["Me orientaría sobre el desembolso de un tratamiento","Qué cantidad tendría que desembolsar por una sesión","Me interesaría conocer el importe que se abona","Cuál sería el gasto que debería prever"],service_request:["Desearía encontrar un espacio en el calendario de atención","Me ayudaría recepción a concertar una primera visita","Busco una fecha para acudir a hablar con el equipo","Me gustaría que me dieran un hueco para consulta"],unknown:["Una amiga me relató el importe de su tratamiento","Por ahora no hace falta anotar una visita","Deseo conocer los gastos y además pedir una consulta","Quiero retirar la petición que hice para una visita","Indíqueme la dirección junto con una solicitud de consulta","La reserva corresponde a otro consultorio"]}
};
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
   fresh.push({lang,prior,text:names[0],context,age:2,labels:["unknown"],service:null});
   fresh.push({lang,prior,text:(lang==="en"?"not ":"no ")+names[0],context,age:0,labels:["unknown"],service:null});
  }
 }
}
const stems={
 en:{price:["Please help me work out the typical expense for","What charge should I budget for","I am looking for an estimate of the fee for","Could I learn the price attached to","I want to know the outlay required for","Would you explain the usual payment for","What would I be expected to spend on","Could you give me the published rate for","I need an idea of the monetary cost of","I am interested in the amount charged for"],service_request:["I would like staff to coordinate","Could someone help set a date for","Please have reception arrange","I am hoping to submit a request for","May I ask for help setting up","I want to get on the schedule for","Could the team assist with planning","I would appreciate help arranging","I am looking to book a consultation for","Could I initiate a visit request for"],unknown:["I heard someone mention the fee for","I was reading an article describing","I do not want to make a request for","I need to cancel rather than arrange","I am not asking what you charge for","Please disregard my earlier inquiry about","I have no need to schedule","The newspaper discussed the price of","A different business provides","I want to know the cost and also arrange","I am not ready to request","I merely mentioned the name of"]},
 es:{price:["Me ayuda a calcular el desembolso habitual de","Quiero conocer el monto que se cobra por","Podría informarme del importe de","Quisiera una estimación del gasto de","Deseo saber la cantidad que se paga por","Me interesa conocer la tarifa publicada de","Qué coste tendría para mí","Me orienta sobre el presupuesto necesario para","Cuánto tendría que abonar por","Necesito conocer el precio aproximado de"],service_request:["Me gustaría que recepción coordinara","Podrían ayudarme a concertar una fecha para","Quiero presentar una solicitud de","Quisiera que el equipo programara","Me interesa iniciar una petición de","Me pueden apuntar para","Desearía pedir ayuda para organizar","Busco una cita de atención para","Quiero que el personal me ayude a agendar","Me gustaría solicitar una hora para"],unknown:["Oí a alguien comentar los gastos de","Estaba leyendo un artículo sobre","No deseo presentar una petición de","Quiero anular en lugar de concertar","No estoy preguntando cuánto cobran por","Por favor ignore mi pregunta anterior sobre","No necesito que organicen","El periódico mencionaba el precio de","Otra clínica ofrece","Quiero conocer el costo y además coordinar","No estoy listo para pedir","Solo estaba comentando el nombre de"]}
};
const objects={en:["a session","a treatment visit","an initial consultation","a visit with the team","an office consultation","a procedure"],es:["una sesión","una visita de atención","una primera consulta","una visita con el equipo","una consulta en la clínica","un procedimiento"]};
const groups=new Map(),unique=new Map(),ambiguous=new Set();
for(const lang of ["en","es"])for(const [label,list] of Object.entries(stems[lang]))for(const stem of list)for(const object of objects[lang]){
 const text=stem+" "+object;
 if(text.length>100||explicitServices(lang,text).length||!normalize(text))continue;
 const s=sig(lang,text),k=key(lang,text);
 if(blocked.has(s)||blockedText.has(k)||priorSig.has(s)||priorText.has(k))continue;
 const seen=unique.get(s);
 if(seen){if(seen.labels[0]!==label)ambiguous.add(s);continue}
 unique.set(s,{lang,text,labels:[label],ids:encode(lang,conceptText(lang,text)).map(x=>x[0])});
}
for(const s of ambiguous)unique.delete(s);
for(const row of unique.values()){
 const k=row.lang+":"+row.labels[0];
 if(!groups.has(k))groups.set(k,[]);groups.get(k).push(row);
}
if(groups.size!==6||[...groups.values()].some(v=>v.length<15)||fresh.filter(r=>r.labels[0]!=="unknown").length<72)throw Error("Incomplete new contextual training/holdout");
const next=[...prev];
for(const pool of groups.values()){
 pool.sort((a,b)=>hash(a).localeCompare(hash(b)));
 for(let i=0;i<400;i++)next.push(pool[i%pool.length]);
}
if(next.slice(prev.length).some(r=>blocked.has(sig(r.lang,r.text))||blockedText.has(key(r.lang,r.text))))throw Error("New held context leaked");
const m={...old,version:"regional-context-5-replay-margin",trainRows:next.length,replayRows:prev.length,distinctNewRows:unique.size,newGroupCounts:Object.fromEntries([...groups].map(([k,v])=>[k,v.length])),priorTrainSha256:old.trainSha256,trainSha256:hash(next),initialWeightsSha256:w.weightsSha256,nextHeldSha256:hash(fresh),nextHeldRows:fresh.length};
mkdirSync(out,{recursive:false});
for(const [n,v] of Object.entries({"manifest.json":m,"train.json":next,"next-held.json":fresh,...Object.fromEntries(Object.entries(splits).map(([k,v])=>[k+".json",v]))}))writeFileSync(join(out,n),JSON.stringify(v));
console.log("OA_CONTEXT_V2_DATA "+JSON.stringify(m));
