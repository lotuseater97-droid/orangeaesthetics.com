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
if(w.weightsSha256!=="6015af9a0b68f3edeffa003d58a1ad57d1170a702baf952c7dc63cf644369ce9"||old.trainSha256!=="426dcf00a66fba4a5f0791e42d0a6a86f7e91646ffd666cd66e67dc1f0212619"||hash(prev)!==old.trainSha256||prev.length!==9960)throw Error("Changed guarded regional model");
const splits=Object.fromEntries(["dev","fresh","novel","regional"].map(k=>[k,read(priorData,k+".json")]));
for(const [k,v] of Object.entries(splits))if(hash(v)!==old[k+"Sha256"])throw Error("Changed held split "+k);
const nextHeld=read(priorData,"next-held.json");if(hash(nextHeld)!==old.nextHeldSha256)throw Error("Changed previous next-held");
const thirdHeld=read(priorData,"third-held.json");if(hash(thirdHeld)!==old.thirdHeldSha256)throw Error("Changed previous third-held");
const sig=(lang,t)=>lang+":"+encode(lang,conceptText(lang,t)).map(x=>x[0]).join(",");
const key=(lang,t)=>lang+":"+normalize(t);
const blocked=new Set(),blockedText=new Set(),priorSig=new Set(prev.map(r=>sig(r.lang,r.text))),priorText=new Set(prev.map(r=>key(r.lang,r.text)));
const reserve=(lang,t)=>{blocked.add(sig(lang,t));blockedText.add(key(lang,t))};
for(const r of [...Object.values(splits).flat(),...nextHeld,...thirdHeld,...guardRows])reserve(r.lang,r.prior);
const aliases=serviceAliases(JSON.parse(readFileSync(new URL("./guided-phrases.json",import.meta.url),"utf8")));
const held={
 en:{price:["Could you outline what a prospective client would owe","What is the normal out of pocket expense","Can reception clarify the amount payable for treatment","I need to know the financial commitment involved"],service_request:["Would you help me get an initial visit arranged","May I have assistance finding a convenient appointment time","I would like the office to coordinate an introductory visit","Could the receptionist help set up a meeting with your staff"],unknown:["I am only recounting how much my coworker spent","Please put aside my previous request for a visit","I want the location plus an appointment with someone","I am discussing the tariff quoted by another clinic","Do not arrange a new appointment for me","I need your opening hours and to lodge a consultation request"]},
 es:{price:["Me podría explicar cuánto tendría que desembolsar un cliente nuevo","Cuál sería el gasto de mi propio bolsillo","Puede recepción aclararme el importe que corresponde pagar","Necesito saber el compromiso económico que supone"],service_request:["Me ayudaría a coordinar una primera visita","Podría ayudarme a encontrar una hora de cita conveniente","Quisiera que la clínica organizara una visita inicial","Puede recepción concertar una reunión con el personal"],unknown:["Solo relato lo que gastó una compañera","Deje a un lado mi petición anterior de visita","Deseo la ubicación y además concertar una cita con alguien","Estoy comentando la tarifa de otro consultorio","No concierte una nueva cita para mí","Necesito el horario y tramitar una solicitud de consulta"]}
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
   fresh.push({lang,prior,text:(lang==="en"?"i mean ":"me refiero a ")+names[0],context,age:0,labels:[label],service});
   fresh.push({lang,prior,text:names[0],context:context==="price"?"service":"price",age:0,labels:["unknown"],service:null});
   fresh.push({lang,prior,text:names[0],context,age:2,labels:["unknown"],service:null});
   fresh.push({lang,prior,text:(lang==="en"?"not ":"no ")+names[0],context,age:0,labels:["unknown"],service:null});
  }
 }
}
const stems={
 en:{price:["Could you give me the usual amount payable for","I need a breakdown of the expected charges for","Please indicate the normal out of pocket cost of","I'd like clarification regarding the financial commitment for","What is the approximate sum owing for","Would reception tell me the average amount billed for","I wish to learn the published charge associated with","May I ask about the standard expense involved in","Can you provide the applicable rate for","I'd appreciate knowing the monetary obligation for","I need an estimate of what I might owe for","Would someone explain the ordinary cost of"],
 service_request:["I would like your staff to find an available time for","Could I have assistance coordinating a date for","Please arrange with reception an initial visit for","I wish to submit a request to meet the team about","Can somebody help me secure a visit time for","May the staff assist me in establishing a date for","I'd be grateful for help booking a visit for","I am looking for help setting up a meeting about","I want the clinic to coordinate an appointment for","Would you assist me in organizing a consultation for","I'd like to request a convenient time for","I hope reception can schedule a visit for"],
 unknown:["I was only recalling what another patient paid for","I don't want an appointment or request concerning","I need directions and also to arrange","The amount on a receipt from another provider was for","Please retract the prior inquiry about","I am not trying to obtain the cost of","I was quoting a brochure that discussed","I need the member benefits and to book","I no longer require the office to organize","I want the hours as well as request","I don't need a call or appointment for","I heard someone mention the fee for","This is a report of a price rather than a request for","Please set aside my request for"]},
 es:{price:["Podría informarme sobre el importe que normalmente se abona por","Necesito un desglose del gasto previsto para","Me indica el coste de mi propio bolsillo por","Quisiera aclarar el compromiso económico de","Qué suma aproximada habría que pagar por","Me puede indicar recepción la cantidad facturada por","Me interesa saber la tarifa aplicable a","Agradecería conocer el desembolso requerido para","Podría facilitarme el valor habitual de","Quiero tener una idea de la obligación económica de","Necesito una estimación de la cantidad adeudada por","Desearía informarme del gasto ordinario de"],
 service_request:["Quisiera que el equipo encontrara una hora disponible para","Podrían asistir al cliente a coordinar una fecha para","Me gustaría que recepción concertara una primera visita para","Deseo presentar una petición para reunirme con el equipo sobre","Me ayudaría alguien a fijar una hora de atención para","Agradecería que el personal estableciera una fecha para","Me vendría bien apoyo para reservar una visita para","Necesito ayuda para organizar una reunión sobre","Quiero que la clínica coordine una cita para","Podrían apoyarme para organizar una consulta para","Me gustaría solicitar una hora conveniente para","Espero que recepción pueda programar una visita para"],
 unknown:["Solo recordaba lo que otra paciente abonó por","No quiero una cita ni una solicitud relacionada con","Necesito la dirección y también organizar","La cantidad de un recibo de otro proveedor correspondía a","Por favor retire la consulta anterior de","No estoy intentando averiguar el importe de","Estaba citando un folleto que comentaba","Quiero las ventajas de socios y reservar","Ya no necesito que el consultorio organice","Deseo conocer el horario y solicitar","No necesito una llamada ni una visita para","Escuché que alguien mencionó la tarifa de","Estoy relatando un precio y no preguntando por","Deje a un lado mi petición de"]}
};
const objects={en:["a treatment","an introductory visit","a clinic assessment","an in person consultation","a new session","a meeting at your office"],es:["un tratamiento","una visita inicial","una valoración en la clínica","una consulta presencial","una sesión nueva","una reunión en su consultorio"]};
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
const m={...old,version:"regional-context-7-followup-clarification",trainRows:next.length,replayRows:prev.length,distinctNewRows:unique.size,newGroupCounts:Object.fromEntries([...groups].map(([k,v])=>[k,v.length])),priorTrainSha256:old.trainSha256,trainSha256:hash(next),initialWeightsSha256:w.weightsSha256,fourthHeldSha256:hash(fresh),fourthHeldRows:fresh.length};
mkdirSync(out,{recursive:false});
for(const [n,v] of Object.entries({"manifest.json":m,"train.json":next,"next-held.json":nextHeld,"third-held.json":thirdHeld,"fourth-held.json":fresh,...Object.fromEntries(Object.entries(splits).map(([k,v])=>[k+".json",v]))}))writeFileSync(join(out,n),JSON.stringify(v));
console.log("OA_CONTEXT_V4_DATA "+JSON.stringify(m));
