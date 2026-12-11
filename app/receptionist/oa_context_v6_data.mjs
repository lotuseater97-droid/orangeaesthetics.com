/* Sixth independent contextual request-family expansion, preserve every prior held split.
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
if(w.weightsSha256!=="0e4c7c396aa8219013b97c6db1c9062fddd440de21930e766427230eec7ca660"||old.trainSha256!=="d88cd535d9c01ca3768e842a02325d9315fa7210d5c250d2b7885c1104f9b83d"||hash(prev)!==old.trainSha256||prev.length!==14280||hash(prev.slice(0,9960))!=="426dcf00a66fba4a5f0791e42d0a6a86f7e91646ffd666cd66e67dc1f0212619")throw Error("Changed guarded regional model");
const splits=Object.fromEntries(["dev","fresh","novel","regional"].map(k=>[k,read(priorData,k+".json")]));
for(const [k,v] of Object.entries(splits))if(hash(v)!==old[k+"Sha256"])throw Error("Changed held split "+k);
const nextHeld=read(priorData,"next-held.json");if(hash(nextHeld)!==old.nextHeldSha256)throw Error("Changed previous next-held");
const thirdHeld=read(priorData,"third-held.json");if(hash(thirdHeld)!==old.thirdHeldSha256)throw Error("Changed previous third-held");
const fourthHeld=read(priorData,"fourth-held.json");if(hash(fourthHeld)!==old.fourthHeldSha256)throw Error("Changed previous fourth-held");
const fifthHeld=read(priorData,"fifth-held.json");if(hash(fifthHeld)!==old.fifthHeldSha256)throw Error("Changed previous fifth-held");
const sig=(lang,t)=>lang+":"+encode(lang,conceptText(lang,t)).map(x=>x[0]).join(",");
const key=(lang,t)=>lang+":"+normalize(t);
const blocked=new Set(),blockedText=new Set(),priorSig=new Set(prev.map(r=>sig(r.lang,r.text))),priorText=new Set(prev.map(r=>key(r.lang,r.text)));
const reserve=(lang,t)=>{blocked.add(sig(lang,t));blockedText.add(key(lang,t))};
for(const r of [...Object.values(splits).flat(),...nextHeld,...thirdHeld,...fourthHeld,...fifthHeld,...guardRows])reserve(r.lang,r.prior);
const aliases=serviceAliases(JSON.parse(readFileSync(new URL("./guided-phrases.json",import.meta.url),"utf8")));
const held={
 en:{price:["Before I make a decision could you tell me the usual charge","I wonder what sum would be due at the end of a session","May I ask what a client normally pays the practice","Could you give me an idea of the total amount billed"],service_request:["I hope your office can help me find a time to come in","Would you help me arrange to see the team in person","Could I receive assistance organizing an introductory assessment","May I request help coordinating my first consultation"],unknown:["A brochure I read contained an amount somebody had paid","I am only describing another person's invoice","I wish to cancel the inquiry I made before","Tell me where you are and help me book a session","I do not want the staff to arrange a visit","Explain the membership and help organize an appointment"]},
 es:{price:["Antes de decidir me indica cuánto cobran normalmente","Me pregunto qué suma se debería abonar al terminar una sesión","Puedo preguntar qué paga habitualmente un cliente al consultorio","Podría darme una idea del importe total de la factura"],service_request:["Espero que su consultorio me ayude a encontrar hora para acudir","Me ayudaría a organizar una visita presencial con el equipo","Podría recibir asistencia para organizar una valoración inicial","Puedo solicitar ayuda para coordinar mi primera consulta"],unknown:["Leí un folleto que contenía el importe que alguien había pagado","Solo estoy describiendo la factura de otra persona","Deseo cancelar la consulta que hice anteriormente","Dígame dónde están y ayúdeme a reservar una sesión","No quiero que el personal organice una visita","Explique la membresía y ayude a organizar una cita"]}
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
 en:{price:["Before making up my mind I would like the charge for","Would you let me know the sum that normally becomes due for","Can I ask reception about what the bill would be for","Please explain how much a client typically pays for","May I get an indication of the amount I need to have for","I would welcome information on what is usually charged for","I am interested in the likely financial outlay for","Could I inquire what the fee would come to for","I need to plan the expense associated with","What amount should a new client anticipate for","I would like to check the customary charge for","Can your team clarify the approximate payment required for"],
 service_request:["Could the practice help me find time to attend","I hope to get assistance organizing attendance for","Would someone in the office arrange a time to discuss","I would like help getting onto the schedule for","Please coordinate with me so I can request","Could reception assist me in obtaining a visit for","I need someone to help arrange an opportunity for","Can the team help establish a suitable time for","I wish to get support coordinating my first visit for","May I have help making arrangements to attend","Would it be possible to obtain assistance planning","I would be grateful for help requesting"],
 unknown:["I am simply reading aloud a receipt relating to","I was relaying somebody else's payment for","Please cancel the earlier request that concerned","I have decided against arranging","I need directions and help organizing","The notice I saw referred to charges for","Do not put me on the schedule for","I want the office hours in addition to arranging","I was describing a friend's experience with","I have no wish to request","Please take back my inquiry regarding","I was quoting an amount from an unrelated practice for","I need the membership details plus a visit for","I do not want any help setting up"]},
 es:{price:["Antes de decidir quisiera conocer la tarifa de","Me podría indicar la suma que suele adeudarse por","Puedo preguntar en recepción cuánto sería la factura de","Explíqueme cuánto paga habitualmente un cliente por","Me facilita una indicación del importe que necesito para","Agradecería información sobre lo que normalmente cobran por","Me interesa el desembolso económico previsto para","Podría consultar a cuánto ascendería la tarifa de","Necesito planificar el gasto asociado a","Qué importe debería prever un cliente nuevo por","Quisiera comprobar el cobro acostumbrado por","Puede el equipo aclararme el pago aproximado requerido para"],
 service_request:["Podría el consultorio ayudarme a encontrar tiempo para acudir a","Espero recibir asistencia para organizar mi asistencia a","Podría alguien de recepción concertar una hora para hablar de","Quisiera ayuda para entrar en el horario de","Por favor coordine conmigo para que pueda solicitar","Podría recepción asistirme para conseguir una visita para","Necesito ayuda para organizar una oportunidad de","Puede el equipo ayudarme a establecer una hora adecuada para","Deseo apoyo para coordinar mi primera visita para","Puedo recibir ayuda para hacer los preparativos para acudir a","Sería posible obtener asistencia para planear","Agradecería ayuda para solicitar"],
 unknown:["Solo estoy leyendo en voz alta un recibo relacionado con","Estaba transmitiendo lo que otra persona pagó por","Por favor cancele la petición anterior referente a","He decidido no organizar","Necesito indicaciones y ayuda para organizar","El aviso que vi se refería a los cobros de","No me incluya en el horario de","Deseo saber el horario además de organizar","Estaba describiendo la experiencia de una amiga con","No deseo solicitar","Por favor retire mi consulta acerca de","Estaba citando un importe de otro consultorio por","Necesito datos de membresía y una visita para","No quiero ayuda para concertar"]}
};
const objects={en:["a skin assessment","an introductory consultation","a clinic visit","a treatment session","a first meeting","a routine procedure"],es:["una valoración de piel","una consulta introductoria","una visita al consultorio","una sesión de tratamiento","una primera reunión","un procedimiento rutinario"]};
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
const m={...old,version:"regional-context-9-hard-example-followup",trainRows:next.length,replayRows:prev.length,previousCandidateRows:prev.length-9960,distinctNewRows:unique.size,newGroupCounts:Object.fromEntries([...groups].map(([k,v])=>[k,v.length])),priorTrainSha256:old.trainSha256,previousCandidateTrainSha256:old.trainSha256,trainSha256:hash(next),initialWeightsSha256:w.weightsSha256,sixthHeldSha256:hash(fresh),sixthHeldRows:fresh.length};
mkdirSync(out,{recursive:false});
for(const [n,v] of Object.entries({"manifest.json":m,"train.json":next,"next-held.json":nextHeld,"third-held.json":thirdHeld,"fourth-held.json":fourthHeld,"fifth-held.json":fifthHeld,"sixth-held.json":fresh,...Object.fromEntries(Object.entries(splits).map(([k,v])=>[k+".json",v]))}))writeFileSync(join(out,n),JSON.stringify(v));
console.log("OA_CONTEXT_V6_DATA "+JSON.stringify(m));
