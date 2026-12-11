/* Resume the exact concept-assisted model on independently authored
   regional request/contrast families. All earlier held texts and encoded
   identities stay excluded; mixed intents are clarify-only for this
   bounded context module, not globally unsupported business intents. */
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {LABELS,normalize,serviceAliases,explicitServices} from "./oa-dialogue.mjs";
import {encode,load} from "./oa_language_model.mjs";
import {conceptText} from "./oa_context_regional_model.mjs";
const [flag,priorData,priorModel,out]=process.argv.slice(2);
if(flag!=="--synthetic"||!out)throw Error("Explicit synthetic paths required");
const read=(p,n)=>JSON.parse(readFileSync(join(p,n),"utf8")),hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const old=read(priorData,"manifest.json"),w=read(priorModel,"model.json"),train=read(priorData,"train.json");
load(w);
const splits={dev:read(priorData,"dev.json"),fresh:read(priorData,"fresh.json"),novel:read(priorData,"novel.json")};
if(w.weightsSha256!=="c8cd7d7540b517886eafaa830bca78ce67b5f1588bf94f08f9f4b3587b769cf2"||old.trainSha256!=="ac6b671a85f27849e57860c219c3876cbcb74cc6515d53f9afba8a09282ee557"||hash(train)!==old.trainSha256||hash(splits.dev)!==old.devSha256||hash(splits.fresh)!==old.freshSha256||hash(splits.novel)!==old.novelSha256)throw Error("Changed concept lineage");
const aliases=serviceAliases(JSON.parse(readFileSync(new URL("./guided-phrases.json",import.meta.url),"utf8")));
const spanish={
 price:["Me puede dar una idea de lo que sale","Quisiera consultar cuánto vale una sesión","¿A cuánto asciende la tarifa?","¿Qué precio manejan para el servicio?","¿Cuál sería mi presupuesto?","Quería averiguar el valor de una sesión","¿Me informa el costo al público?","¿Qué monto se paga?","¿Qué cantidad debo tener disponible?","Quiero saber qué cobran al público","Me gustaría saber cuánto me saldría","¿Cuánto sale hacerse un tratamiento?","¿Podemos hablar de precios?","Deseo informarme de los gastos del tratamiento","Quisiera calcular lo que me tocaría pagar","¿El personal puede indicar los costes?","¿Cuál sería la cuantía a pagar?","Me gustaría consultar los aranceles","¿Me puede explicar los honorarios?","¿Cuánto tendría que preparar para el servicio?"],
 service_request:["Quiero apartar un espacio para atenderme","¿Me ayudan a reservar un turno?","Quisiera hacer una solicitud para atenderme","¿Pueden darme una hora para conversar con el personal?","Busco pedir un turno de atención","Me gustaría acordar una visita a la clínica","¿Me ayudan a apuntarme para una consulta?","Querría solicitar que alguien me atienda","¿Me podrían dar cita para una sesión?","Quiero iniciar el trámite de una visita","¿Es posible pedir hora con el personal?","¿Puedo hacer una solicitud para que me atiendan?","Deseo coordinar una sesión con recepción","¿Podemos planear una visita para el tratamiento?","Quisiera que me contacten para organizar una cita","¿Me orientan para concertar una hora?","Quería ver si me pueden reservar un espacio","¿Es posible agendar una visita para atenderme?","¿Podría dejar una petición para que me atiendan?","Me gustaría apuntarme para una visita"],
 unknown:["No me interesa pedir una cita","Leí un folleto que hablaba de los honorarios","Quiero dejar para después la consulta que ya tengo","Solo preguntaba por el horario","Me confundí de clínica","No quiero que me cobren nada","Oí que alguien solicitó un turno","Quisiera cambiar la hora que ya había reservado","No voy a pedir otra consulta","Quiero saber dónde queda el centro","Estaba comparando el nombre de los tratamientos","El anuncio tenía un precio","Escuché hablar de una reserva","Me arrepentí de la consulta anterior","De momento no hace falta reservar un turno","¿Puedo consultar el precio y pedir una cita a la vez?","Necesito saber el costo y también reservar una visita","Quiero solicitar una cita y saber el precio","Quisiera un turno y además el costo de una sesión","¿Cuánto vale y me pueden dar una cita?","Quiero hablar de mi membresía","Quiero anular lo que había solicitado"]
};
const english={
 price:["Could I get a sense of the usual charge","What would a customer normally pay for a session","I would like to ask about the fees","Could you give me the cost range","I'd appreciate the current rates","How much should I have available for treatment"],
 service_request:["Could someone help arrange a time to come in","I'd like to initiate a visit request","May I request some time with the staff","Could the clinic arrange a consultation","I want to request an office visit","Can someone help reserve a time for a session"],
 unknown:["I was only reading about the price","I want to move my previous visit","I do not need a new appointment","I would like to withdraw my earlier request","I want the price and also to request a visit","Can you schedule a consultation and tell me its cost","I want your office hours","I called the wrong business"]
};
// Independent request and distractor families not used as training templates.
const regional={
 en:{price:["What sort of expense should I expect","Would you give me an idea of the amount payable","Could you tell me what the clinic generally charges","I'm trying to find out the usual cost"],service_request:["Could your office help me put in for a consultation","I am interested in setting up a visit request","May I ask somebody to organize an appointment for me","I'd like to request a time to meet the staff"],unknown:["I would like to take back the visit request","A notice listed the amount charged","I want a price and a consultation request together","I need to alter my existing appointment"]},
 es:{price:["¿Qué monto aproximado necesitaría para atenderme?","Me gustaría saber la cantidad que se abona","¿Me informa de cuánto sale una sesión?","Quería averiguar qué valor tiene el servicio"],service_request:["¿Me echan una mano para pedir hora?","Quiero que me ayuden a reservar un espacio de atención","¿Sería posible que alguien me apunte para una consulta?","Me gustaría hacer una petición para que me reciban"],unknown:["Mejor dejamos pendiente la solicitud anterior","Vi un aviso sobre los montos que cobran","Quiero precio y además una solicitud de cita","Quiero aplazar la visita que tengo programada"]}
};
const extra=[];
for(const lang of ["en","es"])for(const context of ["price","service"]){
 const label=context==="price"?"price":"service_request";
 for(const [i,prior] of regional[lang][label].entries())for(const [j,[service,names]] of Object.entries(aliases[lang]).entries()){
  const s=names[(i+j)%names.length],other=Object.values(aliases[lang])[(j+1)%9][0];
  for(const text of lang==="en"?[s,"actually "+s,"I meant "+s]:[s,"perdón "+s,"quise decir "+s])extra.push({lang,prior,text,context,age:0,labels:[label],service});
  // A correction must name one exact treatment; unresolved references,
  // negated/mixed selections and unrelated procedures cannot propose.
  for(const text of lang==="en"?["that one","not "+s,s+" and "+other,"dental cleaning"]:["ese tratamiento","no "+s,s+" y "+other,"limpieza dental"])
   extra.push({lang,prior,text,context,age:0,labels:["unknown"],service:null});
  for(const q of regional[lang].unknown)extra.push({lang,prior:q,text:s,context,age:0,labels:["unknown"],service:null});
  extra.push({lang,prior,text:s,context,age:2,labels:["unknown"],service:null});
 }
}
const sig=(lang,text)=>lang+":"+encode(lang,conceptText(lang,text)).map(x=>x[0]).join(",");
const key=(lang,text)=>lang+":"+normalize(text);
const allHeld=[...Object.values(splits).flat(),...extra];
const blocked=new Set(allHeld.map(r=>sig(r.lang,r.prior))),blockedText=new Set(allHeld.map(r=>key(r.lang,r.prior)));
const rows=new Map(),conflicts=new Set();
function add(lang,text,label){
 if(!text||text.length>100||!normalize(text)||explicitServices(lang,text).length||blockedText.has(key(lang,text))||blocked.has(sig(lang,text)))return;
 const k=key(lang,text);
 if(rows.has(k)&&rows.get(k).labels[0]!==label){conflicts.add(k);return}
 rows.set(k,{lang,text,labels:[label]});
}
for(const r of train)add(r.lang,r.text,r.labels[0]);
for(const [lang,d] of [["en",english],["es",spanish]])for(const [label,phrases] of Object.entries(d))for(const text of phrases){
 add(lang,text,label);
 for(const prefix of lang==="es"?["Buenos días, ","Disculpe, ","Hola, ","Por favor, "]:["Hello, ","Excuse me, "])add(lang,prefix+text,label);
}
// Cross request construction with varied regional objects, independent
// from the held templates. Mix requests and reporting/cancellation controls.
for(const object of ["una sesión","un turno de atención","una visita","una consulta con el personal","una hora de tratamiento","un espacio en la agenda"]){
 for(const stem of ["Quería pedir","Me pueden ayudar a concertar","Me gustaría agendar","Deseo solicitar","Puedo reservar","Busco coordinar"])add("es",stem+" "+object,"service_request");
 for(const stem of ["Quiero conocer el precio de","Quisiera saber cuánto vale","Me informa del coste de","Necesito calcular el importe de","Cuál es la tarifa de"])add("es",stem+" "+object,"price");
 for(const stem of ["Nunca pedí","Leí una noticia acerca de","No deseo reservar","Quiero cancelar","Estaba comentando acerca de"])add("es",stem+" "+object,"unknown");
}
for(const k of conflicts)rows.delete(k);
const groups={};for(const r of rows.values())(groups[r.lang+":"+r.labels[0]]??=[]).push(r);
const counts=Object.fromEntries(Object.entries(groups).map(([k,v])=>[k,v.length]));
if(Object.keys(groups).length!==6||Object.values(counts).some(n=>n<10))throw Error("Incomplete regional corpus");
const rowsOut=[];
for(const g of Object.values(groups)){
 const s=[...g].sort((a,b)=>hash(a).localeCompare(hash(b)));
 for(let i=0;i<900;i++){const r=s[i%s.length];rowsOut.push({...r,ids:encode(r.lang,conceptText(r.lang,r.text)).map(x=>x[0])})}
}
if(rowsOut.some(r=>blocked.has(sig(r.lang,r.text))||blockedText.has(key(r.lang,r.text))))throw Error("Held regional overlap");
const m={...old,version:"regional-context-4",trainRows:rowsOut.length,distinctPriorRows:rows.size,counts,trainSha256:hash(rowsOut),initialWeightsSha256:w.weightsSha256,priorTrainSha256:old.trainSha256,regionalSha256:hash(extra),regionalRows:extra.length};
mkdirSync(out,{recursive:false});
for(const [n,v] of Object.entries({"manifest.json":m,"train.json":rowsOut,"dev.json":splits.dev,"fresh.json":splits.fresh,"novel.json":splits.novel,"regional.json":extra}))writeFileSync(join(out,n),JSON.stringify(v));
console.log("OA_REGIONAL_CONTEXT_DATA "+JSON.stringify(m));
