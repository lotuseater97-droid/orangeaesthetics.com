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
if(w.weightsSha256!=="44c718233271635184de0c83d99f730f80acd533a371389d5f6fb5f7b0550c48"||old.trainSha256!=="0b99e6658f5cca794e01755c465d28afdb426b0f79e1af44bd659853ae8ad9ff"||hash(prev)!==old.trainSha256||prev.length!==18600||hash(prev.slice(0,9960))!=="426dcf00a66fba4a5f0791e42d0a6a86f7e91646ffd666cd66e67dc1f0212619")throw Error("Changed guarded regional model");
const splits=Object.fromEntries(["dev","fresh","novel","regional"].map(k=>[k,read(priorData,k+".json")]));
for(const [k,v] of Object.entries(splits))if(hash(v)!==old[k+"Sha256"])throw Error("Changed held split "+k);
const nextHeld=read(priorData,"next-held.json");if(hash(nextHeld)!==old.nextHeldSha256)throw Error("Changed previous next-held");
const thirdHeld=read(priorData,"third-held.json");if(hash(thirdHeld)!==old.thirdHeldSha256)throw Error("Changed previous third-held");
const fourthHeld=read(priorData,"fourth-held.json");if(hash(fourthHeld)!==old.fourthHeldSha256)throw Error("Changed previous fourth-held");
const fifthHeld=read(priorData,"fifth-held.json");if(hash(fifthHeld)!==old.fifthHeldSha256)throw Error("Changed previous fifth-held");
const sixthHeld=read(priorData,"sixth-held.json");if(hash(sixthHeld)!==old.sixthHeldSha256)throw Error("Changed previous sixth-held");
const seventhHeld=read(priorData,"seventh-held.json");if(hash(seventhHeld)!==old.seventhHeldSha256||old.seventhHeldSha256!=="91900e4d0b3f00d64598beeea75b6f4327fa6bbf43bd6783ad3278facd2ad346")throw Error("Changed seventh held regression");
const sig=(lang,t)=>lang+":"+encode(lang,conceptText(lang,t)).map(x=>x[0]).join(",");
const key=(lang,t)=>lang+":"+normalize(t);
const blocked=new Set(),blockedText=new Set(),priorSig=new Set(prev.map(r=>sig(r.lang,r.text))),priorText=new Set(prev.map(r=>key(r.lang,r.text)));
const reserve=(lang,t)=>{blocked.add(sig(lang,t));blockedText.add(key(lang,t))};
for(const r of [...Object.values(splits).flat(),...nextHeld,...thirdHeld,...fourthHeld,...fifthHeld,...sixthHeld,...seventhHeld,...guardRows])reserve(r.lang,r.prior);
const aliases=serviceAliases(JSON.parse(readFileSync(new URL("./guided-phrases.json",import.meta.url),"utf8")));
const held={"en":{"price":["How much should I expect to set aside financially","What sort of expense am I looking at here","Would you let me know the expected out of pocket amount","I'd like to check what I would owe before proceeding"],"service_request":["Could your front desk help me secure a time to come in","I'd appreciate an opportunity to put in a request to be seen","Would it be possible to ask reception to find a slot for me","Can someone assist me with setting aside time for an in-person visit"],"unknown":["I only told my sister what the fee might be","That is the cost somebody mentioned to me","Please erase my earlier request to come in","I would like directions and a time to come in","I am not seeking an appointment at all","I need both opening hours and a visit request"]},"es":{"price":["Cuánto dinero tendría que apartar aproximadamente","De qué gasto estaríamos hablando en este caso","Podría indicarme el importe que saldría de mi bolsillo","Me gustaría saber cuánto tendría que abonar antes de proceder"],"service_request":["Podría recepción ayudarme a conseguir una hora para acudir","Agradecería la oportunidad de solicitar que me atiendan","Sería posible pedir a recepción que me busque un hueco","Puede alguien ayudarme a reservar tiempo para acudir en persona"],"unknown":["Solo le comenté a mi hermana cuál podría ser la tarifa","Ese es el coste que me mencionó otra persona","Borre mi solicitud anterior de acudir","Quisiera indicaciones para llegar y una hora para acudir","No estoy buscando una cita en absoluto","Necesito tanto el horario de atención como solicitar una visita"]}};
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
const stems={"en":{"price":["Could you outline the typical out of pocket expense for","What amount should I put aside if I decide on","I am wondering what I should expect to be billed for","Please estimate the amount I would owe after","Would you mind explaining the approximate charge involved in","I'm trying to plan my spending before going ahead with","Can someone tell me the usual cost involved in","I'd like to check the likely total before committing to","What is the average amount someone is asked to pay for","Would you clarify the usual fee connected to","I need to work out my budget in advance of","How much would an individual generally spend on"],"service_request":["Could the front desk help me secure a slot for","I'd appreciate an opportunity to request an in-person visit for","Can someone help me set aside time to be seen for","Would it be possible to put in a request to attend","I would like to ask reception to find a slot for","May I request help getting a consultation arranged for","I am hoping someone can help me plan a visit for","Please assist me with arranging a time to discuss","I would be grateful if you could help secure a date for","Could the team assist with getting an appointment arranged about","I wish to submit a request to be seen regarding","Would reception help me establish a suitable visiting time for"],"unknown":["I only told my sister what the fee might be for","That is the cost somebody mentioned to me about","Please erase my earlier request to attend","I would like directions and a time to come in for","I am not seeking an appointment at all for","I need both opening hours and a visit request about","I was quoting a total I saw somewhere else for","Please do not put my name down to attend","I need membership information as well as an appointment for","It wasn't me who asked about the fee for","I am withdrawing my request to discuss","Someone else was talking about how much they owed for"]},"es":{"price":["Podría indicar el gasto habitual de mi bolsillo por","Qué cantidad debo apartar si me decido por","Me pregunto qué importe me cobrarían por","Estime cuánto tendría que abonar después de","Me explica el cobro aproximado que supone","Estoy intentando planear mis gastos antes de realizar","Puede alguien indicarme el coste habitual que implica","Me gustaría comprobar el total probable antes de aceptar","Qué cantidad suele tener que pagar una persona por","Podría aclarar la tarifa habitual vinculada a","Necesito calcular mi presupuesto antes de","Cuánto suele desembolsar una persona para"],"service_request":["Podría recepción ayudarme a conseguir un hueco para","Agradecería la oportunidad de solicitar una visita presencial para","Puede alguien ayudarme a reservar tiempo para atenderme sobre","Sería posible presentar una petición para acudir a","Quisiera pedir a recepción que me busque un hueco para","Puedo solicitar ayuda para concertar una consulta para","Espero que alguien me ayude a planificar una visita para","Ayúdeme a concertar una hora para hablar sobre","Le agradecería ayuda para asegurar una fecha para","Podría el equipo asistir en concertar una cita sobre","Deseo presentar una solicitud para que me atiendan sobre","Me ayudaría recepción a establecer una hora adecuada para"],"unknown":["Solo le comenté a mi hermana cuál podría ser la tarifa de","Ese es el coste que me mencionó otra persona por","Borre mi solicitud anterior de acudir a","Quisiera indicaciones para llegar y una hora para acudir a","No estoy buscando ninguna cita para","Necesito tanto el horario como solicitar una visita sobre","Estaba citando un total que vi en otro sitio por","Por favor no ponga mi nombre para acudir a","Necesito datos de membresía y también una cita para","No fui yo quien preguntó por la tarifa de","Retiro mi petición de hablar sobre","Otra persona comentaba cuánto debía por"]}};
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
const m={...old,version:"regional-context-11-train-teacher-replay",trainRows:next.length,replayRows:prev.length,previousCandidateRows:prev.length-9960,distinctNewRows:unique.size,newGroupCounts:Object.fromEntries([...groups].map(([k,v])=>[k,v.length])),priorTrainSha256:old.trainSha256,previousCandidateTrainSha256:old.trainSha256,trainSha256:hash(next),initialWeightsSha256:w.weightsSha256,eighthHeldSha256:hash(fresh),eighthHeldRows:fresh.length};
mkdirSync(out,{recursive:false});
for(const [n,v] of Object.entries({"manifest.json":m,"train.json":next,"next-held.json":nextHeld,"third-held.json":thirdHeld,"fourth-held.json":fourthHeld,"fifth-held.json":fifthHeld,"sixth-held.json":sixthHeld,"seventh-held.json":seventhHeld,"eighth-held.json":fresh,...Object.fromEntries(Object.entries(splits).map(([k,v])=>[k+".json",v]))}))writeFileSync(join(out,n),JSON.stringify(v));
console.log("OA_CONTEXT_V8_DATA "+JSON.stringify(m));
