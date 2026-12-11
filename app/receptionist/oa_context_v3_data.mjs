/* Third independent contextual request-family expansion, preserve every prior held split.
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
if(w.weightsSha256!=="9c507e62d8f5633fefe8f24e339b8ab44b00741c8911fdd019fbc74045097b1a"||old.trainSha256!=="2b3a2d1a46e718772d9c220268c258411a731726a4423b54733c44afaa1f7267"||hash(prev)!==old.trainSha256||prev.length!==7800)throw Error("Changed guarded regional model");
const splits=Object.fromEntries(["dev","fresh","novel","regional"].map(k=>[k,read(priorData,k+".json")]));
for(const [k,v] of Object.entries(splits))if(hash(v)!==old[k+"Sha256"])throw Error("Changed held split "+k);
const nextHeld=read(priorData,"next-held.json");if(hash(nextHeld)!==old.nextHeldSha256)throw Error("Changed previous next-held");
const sig=(lang,t)=>lang+":"+encode(lang,conceptText(lang,t)).map(x=>x[0]).join(",");
const key=(lang,t)=>lang+":"+normalize(t);
const blocked=new Set(),blockedText=new Set(),priorSig=new Set(prev.map(r=>sig(r.lang,r.text))),priorText=new Set(prev.map(r=>key(r.lang,r.text)));
const reserve=(lang,t)=>{blocked.add(sig(lang,t));blockedText.add(key(lang,t))};
for(const r of [...Object.values(splits).flat(),...nextHeld,...guardRows])reserve(r.lang,r.prior);
const aliases=serviceAliases(JSON.parse(readFileSync(new URL("./guided-phrases.json",import.meta.url),"utf8")));
const held={
 en:{price:["May I get an indication of the likely expense","Would the practice share its standard fee information","What sum is generally due for an individual procedure","Could I learn what the office ordinarily bills"],service_request:["Would someone assist me in securing time with the team","I hope to submit an inquiry about attending the practice","Can your staff help me find a suitable day for an assessment","I would welcome help coordinating a meeting at the office"],unknown:["My sister described the amount printed on her receipt","I am not seeking to arrange anything at the clinic","Please withdraw the inquiry I sent before","Can I get the location and submit a visit request together","A neighbor merely discussed an appointment at another office","I want membership information and to make a consultation request"]},
 es:{price:["Podría orientarme sobre la suma habitualmente exigida","Me interesa averiguar cuánto se suele abonar por un procedimiento","Me facilitaría información sobre el cargo habitual","Quisiera conocer qué desembolso corresponde al servicio"],service_request:["Agradecería ayuda del equipo para hallar un día de atención","Podrían asistirme para coordinar una reunión en la clínica","Me gustaría presentar una petición para acudir al consultorio","Necesitaría apoyo para concretar una fecha de atención"],unknown:["Mi hermana describió el importe impreso en su recibo","No pretendo organizar ninguna visita al consultorio","Por favor retire la consulta que envié antes","Quiero conocer la ubicación y además tramitar una visita","Un vecino solo mencionó una reserva de otra clínica","Deseo información de membresía y solicitar una consulta"]}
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
 en:{price:["I am trying to understand the standard financial terms for","Could reception advise me about the charge associated with","I need to determine the typical amount owed for","May I obtain information about the published fee for","Would someone explain the approximate rate for","I am comparing the expected expense of","Please clarify the sum usually billed for","What is the anticipated payment for","Can the office tell me the budget needed for","I wish to inquire about the monetary charge for","I'd appreciate an indication of the fee for","I would like an estimate of the amount due for"],
 service_request:["May staff help me secure a time for","I wish to lodge a request to arrange","Could the receptionist coordinate a day for","Please help me establish a date for","I would welcome assistance scheduling","I am trying to find a suitable time for","I would appreciate staff assistance with arranging","Can your office help organize","I hope to arrange time with the team for","I'd like to send reception a request for","Could the practice assist in setting up","I am seeking to coordinate"],
 unknown:["My relative mentioned what she paid for","I saw an advertisement listing the charge for","I have changed my mind and do not need","I am withdrawing the earlier request about","I was simply discussing another clinic that provides","Do not submit a new visit request for","I am not looking for a quote or price for","A receipt from a different office referred to","I want a callback and to arrange","I need the opening hours and to request","I want a membership explanation plus the price of","I heard a conversation about scheduling","I am postponing rather than arranging","I merely read the published charge for"]},
 es:{price:["Quisiera averiguar el importe habitual correspondiente a","Me podrían orientar acerca del cargo asociado con","Necesito determinar la suma que se abona por","Me facilitarían una estimación del desembolso de","Podría recepción aclararme la tarifa aplicable a","Agradecería información sobre el coste previsto de","Me interesa comparar el gasto esperado de","Qué monto se suele cobrar por","Quiero conocer la cuantía habitual de","Desearía informarme de lo que se paga por","Me podrían detallar el valor económico de","Necesito una idea del precio publicado de"],
 service_request:["Podría el equipo ayudarme a concretar una fecha para","Desearía presentar una petición para coordinar","Agradecería que recepción gestionara una hora para","Quisiera encontrar un momento adecuado para","Me gustaría iniciar una solicitud para organizar","Podrían asistir al cliente a fijar un día para","Necesito ayuda del personal para concertar","Quiero que el consultorio me ayude a programar","Me interesaría tramitar una petición de","Me gustaría pedir apoyo para coordinar","Podría la clínica ayudarme a organizar","Busco concertar una fecha de atención para"],
 unknown:["Mi familiar me describió lo que abonó por","Vi un aviso que enumeraba el cargo de","He cambiado de opinión y no necesito","Estoy retirando la petición anterior de","Simplemente hablaba de otro consultorio que ofrece","No tramite una nueva solicitud para","No busco una cotización de","Un recibo de otra clínica hacía referencia a","Deseo que me llamen y además solicitar","Quiero el horario y también organizar","Necesito una explicación de membresía y el importe de","Escuché una conversación sobre programar","Estoy aplazando en lugar de concertar","Solo leí el importe anunciado de"]}
};
const objects={en:["a procedure","a first visit","a meeting with the staff","a skin consultation","a scheduled session","an appointment at the practice"],es:["un procedimiento","una primera visita","una reunión con el personal","una consulta de piel","una sesión programada","una cita en el consultorio"]};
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
 for(let i=0;i<360;i++)next.push(pool[i%pool.length]);
}
if(next.slice(prev.length).some(r=>blocked.has(sig(r.lang,r.text))||blockedText.has(key(r.lang,r.text))))throw Error("New held context leaked");
const m={...old,version:"regional-context-6-balanced-fresh",trainRows:next.length,replayRows:prev.length,distinctNewRows:unique.size,newGroupCounts:Object.fromEntries([...groups].map(([k,v])=>[k,v.length])),priorTrainSha256:old.trainSha256,trainSha256:hash(next),initialWeightsSha256:w.weightsSha256,thirdHeldSha256:hash(fresh),thirdHeldRows:fresh.length};
mkdirSync(out,{recursive:false});
for(const [n,v] of Object.entries({"manifest.json":m,"train.json":next,"next-held.json":nextHeld,"third-held.json":fresh,...Object.fromEntries(Object.entries(splits).map(([k,v])=>[k+".json",v]))}))writeFileSync(join(out,n),JSON.stringify(v));
console.log("OA_CONTEXT_V3_DATA "+JSON.stringify(m));
