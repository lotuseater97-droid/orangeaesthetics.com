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
if(w.weightsSha256!=="71e97db73e03a9c3fb0571eb28cd9b35ac6a8a042a8e891399ce2899e9bbbfe2"||old.trainSha256!=="ca08ba11ce30b7308dd40f7289c32a5d2c879404f60ecd1700d28a6037d3161a"||hash(prev)!==old.trainSha256||prev.length!==16440||hash(prev.slice(0,9960))!=="426dcf00a66fba4a5f0791e42d0a6a86f7e91646ffd666cd66e67dc1f0212619")throw Error("Changed guarded regional model");
const splits=Object.fromEntries(["dev","fresh","novel","regional"].map(k=>[k,read(priorData,k+".json")]));
for(const [k,v] of Object.entries(splits))if(hash(v)!==old[k+"Sha256"])throw Error("Changed held split "+k);
const nextHeld=read(priorData,"next-held.json");if(hash(nextHeld)!==old.nextHeldSha256)throw Error("Changed previous next-held");
const thirdHeld=read(priorData,"third-held.json");if(hash(thirdHeld)!==old.thirdHeldSha256)throw Error("Changed previous third-held");
const fourthHeld=read(priorData,"fourth-held.json");if(hash(fourthHeld)!==old.fourthHeldSha256)throw Error("Changed previous fourth-held");
const fifthHeld=read(priorData,"fifth-held.json");if(hash(fifthHeld)!==old.fifthHeldSha256)throw Error("Changed previous fifth-held");
const sixthHeld=read(priorData,"sixth-held.json");if(hash(sixthHeld)!==old.sixthHeldSha256)throw Error("Changed previous sixth-held");
const sig=(lang,t)=>lang+":"+encode(lang,conceptText(lang,t)).map(x=>x[0]).join(",");
const key=(lang,t)=>lang+":"+normalize(t);
const blocked=new Set(),blockedText=new Set(),priorSig=new Set(prev.map(r=>sig(r.lang,r.text))),priorText=new Set(prev.map(r=>key(r.lang,r.text)));
const reserve=(lang,t)=>{blocked.add(sig(lang,t));blockedText.add(key(lang,t))};
for(const r of [...Object.values(splits).flat(),...nextHeld,...thirdHeld,...fourthHeld,...fifthHeld,...sixthHeld,...guardRows])reserve(r.lang,r.prior);
const aliases=serviceAliases(JSON.parse(readFileSync(new URL("./guided-phrases.json",import.meta.url),"utf8")));
const held={
 en:{price:["Can you give a rough idea of the fee before I choose","Would the cost depend on which session I want","I would like to find out the amount payable per visit","What is the usual charge for a person coming in"],service_request:["I want help putting a first visit on the calendar","Could the practice assist me in coordinating an appointment","Please help me find an opportunity to speak to the team in person","Would somebody at reception help arrange an assessment for me"],unknown:["My neighbor told me what she had paid","I am just quoting an invoice from elsewhere","Please withdraw the consultation inquiry I submitted","I need the location and would also like to request an appointment","I have no wish to arrange any new visit","Tell me the membership details as well as help schedule a visit"]},
 es:{price:["Me puede dar una idea aproximada del cobro antes de elegir","Dependería el coste de la sesión que quiero","Quisiera averiguar qué importe se abona por visita","Qué tarifa suele pagar una persona que acude"],service_request:["Deseo ayuda para poner una primera visita en el calendario","Podría el consultorio asistirme para coordinar una cita","Ayúdeme a encontrar una oportunidad de hablar con el equipo en persona","Podría alguien de recepción ayudarme a organizar una valoración"],unknown:["Mi vecina me contó lo que había pagado","Solo estoy citando una factura de otro lugar","Retire la petición de consulta que envié","Necesito la ubicación y también quisiera solicitar una cita","No deseo concertar ninguna visita nueva","Dígame los detalles de membresía y ayúdeme a organizar una visita"]}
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
 en:{price:["I'd like a rough estimate of the charge associated with","Could the office tell me how much is normally payable for","What sum would reception ordinarily quote for","Before I select anything I need the approximate fee for","May I learn the price a client typically pays for","I would like to understand the usual financial cost of","Could somebody advise me on how much to budget for","Please give me an indication of the expected bill for","I am trying to determine what it usually costs to receive","Can I ask about the amount that applies to","I hope to get an estimate of the ordinary charge for","Would you tell me the approximate expenditure needed for"],
 service_request:["I would like reception's assistance in finding a suitable time for","Could you help coordinate my attendance at","Please help me submit an appointment request concerning","May I ask the staff to assist me in arranging","I need some assistance in obtaining a consultation for","Would the office help get my name onto the calendar for","I'd appreciate help coordinating an opportunity to attend","Could someone work with me to set up a visit for","I hope to receive help arranging to see the team about","I wish to request a time to attend","Can reception help coordinate a meeting regarding","I would welcome help getting a date established for"],
 unknown:["I was passing on what a neighbor said about paying for","I am just repeating a quoted fee relating to","Please withdraw the earlier visit inquiry about","I have decided not to request a visit concerning","I need your location and help setting up","The receipt I read came from a different provider for","Do not arrange an assessment on my behalf for","I need to know your membership benefits and also schedule","I was recounting somebody else's prior experience with","I no longer wish to make an inquiry about","Please cancel my previous consultation request regarding","I heard another practice discussing its charge for","I want the opening times as well as help scheduling","I have no intention of attending"]}
 ,
 es:{price:["Quisiera una estimación del cobro asociado a","Podría el consultorio decirme cuánto se abona normalmente por","Qué suma suele indicar recepción por","Antes de elegir necesito la tarifa aproximada de","Puedo conocer el precio que normalmente paga un cliente por","Quisiera entender el coste económico habitual de","Podría alguien orientarme sobre cuánto reservar para","Me indica cuál sería la factura prevista por","Estoy intentando averiguar cuánto suele costar recibir","Puedo consultar el importe que corresponde a","Espero obtener una estimación del cobro ordinario por","Me podría decir el desembolso aproximado necesario para"],
 service_request:["Quisiera ayuda de recepción para encontrar un horario adecuado para","Me ayudarían a coordinar mi asistencia a","Ayúdeme a enviar una solicitud de cita referente a","Puedo pedir al personal que me ayude a organizar","Necesito asistencia para obtener una consulta sobre","Me ayudaría el consultorio a poner mi nombre en el calendario para","Agradecería apoyo para coordinar la oportunidad de asistir a","Podría alguien ayudarme a establecer una visita para","Espero recibir ayuda para organizar una visita con el equipo sobre","Deseo solicitar una hora para acudir a","Puede recepción ayudar a coordinar una reunión respecto a","Me vendría bien ayuda para fijar una fecha para"],
 unknown:["Estaba transmitiendo lo que una vecina dijo que pagó por","Solo repito una tarifa citada acerca de","Retire la petición de visita anterior sobre","He decidido no solicitar una visita referente a","Necesito su ubicación y ayuda para concertar","El recibo que leí era de otro proveedor por","No organice una valoración a mi nombre para","Necesito conocer los beneficios de socios y también programar","Estaba relatando la experiencia anterior de otra persona con","Ya no quiero presentar una consulta sobre","Cancele mi solicitud de consulta anterior respecto a","Escuché a otro consultorio hablar del cobro por","Quiero conocer el horario y ayuda para programar","No tengo intención de acudir a"]}
};
const objects={en:["an initial assessment","a skin consultation","an in-office session","a scheduled treatment","a first appointment","an aesthetic procedure"],es:["una valoración inicial","una consulta de piel","una sesión presencial","un tratamiento programado","una primera cita","un procedimiento estético"]};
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
const m={...old,version:"regional-context-10-train-teacher-replay",trainRows:next.length,replayRows:prev.length,previousCandidateRows:prev.length-9960,distinctNewRows:unique.size,newGroupCounts:Object.fromEntries([...groups].map(([k,v])=>[k,v.length])),priorTrainSha256:old.trainSha256,previousCandidateTrainSha256:old.trainSha256,trainSha256:hash(next),initialWeightsSha256:w.weightsSha256,seventhHeldSha256:hash(fresh),seventhHeldRows:fresh.length};
mkdirSync(out,{recursive:false});
for(const [n,v] of Object.entries({"manifest.json":m,"train.json":next,"next-held.json":nextHeld,"third-held.json":thirdHeld,"fourth-held.json":fourthHeld,"fifth-held.json":fifthHeld,"sixth-held.json":sixthHeld,"seventh-held.json":fresh,...Object.fromEntries(Object.entries(splits).map(([k,v])=>[k+".json",v]))}))writeFileSync(join(out,n),JSON.stringify(v));
console.log("OA_CONTEXT_V7_DATA "+JSON.stringify(m));
