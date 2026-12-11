/* Fifth independent contextual request-family expansion, preserve every prior held split.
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
if(w.weightsSha256!=="6015af9a0b68f3edeffa003d58a1ad57d1170a702baf952c7dc63cf644369ce9"||old.trainSha256!=="c1560f7a8f112374d37d5f9847a2ec1f2b71719188102e88866d49b76b756452"||hash(prev)!==old.trainSha256||prev.length!==12120||hash(prev.slice(0,9960))!=="426dcf00a66fba4a5f0791e42d0a6a86f7e91646ffd666cd66e67dc1f0212619")throw Error("Changed guarded regional model");
const splits=Object.fromEntries(["dev","fresh","novel","regional"].map(k=>[k,read(priorData,k+".json")]));
for(const [k,v] of Object.entries(splits))if(hash(v)!==old[k+"Sha256"])throw Error("Changed held split "+k);
const nextHeld=read(priorData,"next-held.json");if(hash(nextHeld)!==old.nextHeldSha256)throw Error("Changed previous next-held");
const thirdHeld=read(priorData,"third-held.json");if(hash(thirdHeld)!==old.thirdHeldSha256)throw Error("Changed previous third-held");
const fourthHeld=read(priorData,"fourth-held.json");if(hash(fourthHeld)!==old.fourthHeldSha256)throw Error("Changed previous fourth-held");
const sig=(lang,t)=>lang+":"+encode(lang,conceptText(lang,t)).map(x=>x[0]).join(",");
const key=(lang,t)=>lang+":"+normalize(t);
const blocked=new Set(),blockedText=new Set(),priorSig=new Set(prev.map(r=>sig(r.lang,r.text))),priorText=new Set(prev.map(r=>key(r.lang,r.text)));
const reserve=(lang,t)=>{blocked.add(sig(lang,t));blockedText.add(key(lang,t))};
for(const r of [...Object.values(splits).flat(),...nextHeld,...thirdHeld,...fourthHeld,...guardRows])reserve(r.lang,r.prior);
const aliases=serviceAliases(JSON.parse(readFileSync(new URL("./guided-phrases.json",import.meta.url),"utf8")));
const held={
 en:{price:["What would I be expected to hand over for the procedure","Could someone explain what the financial charge comes to","Can you advise how much I would need to set aside","Would you share the amount a client must budget"],service_request:["Could reception help me secure time for a first assessment","Can I ask the practice to put me in touch for a visit","I would appreciate help finding an opening for a consultation","May the team coordinate an initial meeting for me"],unknown:["My colleague was recounting the money she spent","I am merely quoting a charge from a leaflet","Please reverse the visit inquiry I submitted earlier","I need the address plus help reserving a visit","I am not seeking any consultation at all","Tell me the member benefits and arrange a consultation"]},
 es:{price:["Qué cantidad tendría que entregar por el procedimiento","Podría alguien explicarme a cuánto asciende el cargo","Me indica qué suma debo apartar","Me informa del presupuesto que debería prever un cliente"],service_request:["Podría recepción ayudarme a conseguir hora para una valoración inicial","Quisiera pedir al consultorio apoyo para acudir a una visita","Agradecería ayuda para encontrar un hueco de consulta","Puede el equipo coordinar para mí una reunión inicial"],unknown:["Mi compañera me relató el dinero que desembolsó","Solo estoy citando una tarifa de un folleto","Deje sin efecto la petición de visita que envié","Necesito la dirección junto con ayuda para reservar una visita","No busco ninguna consulta en absoluto","Indique las ventajas de socios y organice una consulta"]}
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
 en:{price:["What would the financial obligation be for","Please let me know what I would need to budget for","Would the receptionist clarify the amount due for","I need guidance regarding the total expense for","What figure does the clinic usually charge for","I wonder how much I ought to set aside for","Could you help me work out the usual fee for","May I receive the standard billing information for","I'd like an indication of the cash amount for","Can someone advise me what the expected payment is for","Would you clarify what a person typically spends on","I am asking about the ordinary price associated with"],
 service_request:["May the team help me find an opening for","I would appreciate reception arranging a time for","Could the office coordinate a first meeting for","Please help me secure time with the practice for","I hope someone can help me request an assessment for","I wish to make arrangements with your staff for","Can I obtain help planning an initial visit for","I would welcome support arranging attendance for","Would the clinic put me in contact with staff to arrange","I am seeking assistance making a request for","Could someone help me obtain an appointment for","I want to ask the team to find a convenient date for"],
 unknown:["I merely read a notice about the payment for","I am repeating what a friend spent on","Do not make arrangements at the office for","Please undo the inquiry I made concerning","I want your address plus assistance requesting","I heard a discussion about a different clinic offering","I have no desire to obtain information or arrange","Please withdraw the old request about","I need your hours and want to schedule","I am not asking anyone to call me about","The price printed on my friend's receipt related to","I just remembered somebody talking about","I want to know member benefits and also book","Please disregard the earlier request for"]},
 es:{price:["Qué obligación económica tendría por","Me indica el presupuesto que debería reservar para","Podría recepción aclararme cuánto se debe por","Necesito orientación sobre el gasto total de","Qué cifra suele cobrar la clínica por","Me interesa saber cuánto tendría que apartar para","Me ayudaría a calcular la tarifa habitual de","Me facilita la información estándar de facturación para","Quisiera una indicación del importe en efectivo para","Puede alguien orientarme sobre el pago previsto de","Podría aclarar lo que una persona normalmente desembolsa por","Estoy preguntando por el precio habitual asociado a"],
 service_request:["Podría el equipo ayudarme a encontrar un hueco para","Agradecería que recepción organizara una hora para","Me ayudaría el consultorio a coordinar una primera reunión para","Por favor ayúdeme a conseguir tiempo con el equipo para","Espero que alguien pueda ayudarme a solicitar una valoración para","Quisiera hacer los preparativos con el personal para","Podría obtener ayuda para planear una visita inicial para","Me gustaría recibir apoyo para organizar mi asistencia a","Podría la clínica ponerme en contacto con el personal para organizar","Busco asistencia para presentar una solicitud de","Me ayudaría alguien a conseguir una cita para","Deseo pedir al equipo que encuentre una fecha conveniente para"],
 unknown:["Solo leí un aviso sobre el pago de","Estoy repitiendo lo que una amiga gastó en","No haga preparativos en el consultorio para","Por favor deshaga la petición que hice sobre","Quiero la dirección junto con ayuda para solicitar","Escuché una conversación sobre otra clínica que ofrecía","No deseo información ni organizar nada sobre","Retire la solicitud antigua de","Necesito sus horarios y quiero programar","No estoy pidiendo que me llamen sobre","El importe en el recibo de una amiga correspondía a","Acabo de recordar que alguien hablaba de","Quiero las ventajas de membresía y además reservar","Ignore la petición anterior para"]}
};
const objects={en:["an assessment","a first consultation","an office session","a procedure","a visit in person","a meeting with the staff"],es:["una valoración","una primera consulta","una sesión en el consultorio","un procedimiento","una visita en persona","una reunión con el equipo"]};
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
const m={...old,version:"regional-context-8-feature-robust-followup",trainRows:next.length,replayRows:9960,previousCandidateRows:prev.length-9960,distinctNewRows:unique.size,newGroupCounts:Object.fromEntries([...groups].map(([k,v])=>[k,v.length])),priorTrainSha256:hash(prev.slice(0,9960)),previousCandidateTrainSha256:old.trainSha256,trainSha256:hash(next),initialWeightsSha256:w.weightsSha256,fifthHeldSha256:hash(fresh),fifthHeldRows:fresh.length};
mkdirSync(out,{recursive:false});
for(const [n,v] of Object.entries({"manifest.json":m,"train.json":next,"next-held.json":nextHeld,"third-held.json":thirdHeld,"fourth-held.json":fourthHeld,"fifth-held.json":fresh,...Object.fromEntries(Object.entries(splits).map(([k,v])=>[k+".json",v]))}))writeFileSync(join(out,n),JSON.stringify(v));
console.log("OA_CONTEXT_V5_DATA "+JSON.stringify(m));
