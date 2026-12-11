/* Factorized contextual intent: learn prior request independently of the
   exact selected service. Reuse the original context and V4 training only.
   Both old and newly authored held prior texts are excluded by feature ID. */
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {LABELS,normalize,serviceAliases,explicitServices} from "./oa-dialogue.mjs";
import {encode,load} from "./oa_language_model.mjs";
const [flag,v4data,v4model,oldContext,out]=process.argv.slice(2);
if(flag!=="--synthetic"||!out)throw Error("Explicit synthetic paths required");
const read=(p,n)=>JSON.parse(readFileSync(join(p,n),"utf8")),hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const m=read(v4data,"manifest.json"),w=read(v4model,"model.json"),old=read(oldContext,"manifest.json"),pairs=read(oldContext,"pairs.json"),held=read(oldContext,"dev.json");
load(w);
const v4=read(v4data,"train.json").map(({lang,text,labels})=>({lang,text,labels}));
if(w.weightsSha256!=="dea19ba1808ac060ccd29e1be21b5127c4c64684f26598bf85628b844933d777"||hash(v4)!==m.trainSha256||m.trainSha256!=="b0ca36c9018eff688c39b2bc020f1019a20555cc15cfce10dff9f2e766a7282f"||old.devSha256!=="33b65b285ae95fd2b86bfa13f5b286740fd02be6ff0a73778ffed9416974c911"||hash(held)!==old.devSha256||held.length!==2136)throw Error("Changed exact training/evaluation lineage");
const aliases=serviceAliases(read(new URL(".",import.meta.url).pathname,"guided-phrases.json"));
const extras={
 en:{
 price:["Can you tell me about the charges","I need an estimate","May I see your price schedule","Tell me how much money I would need","I'd like to know the fee","What do you charge","Can you give me your rates","What is your usual charge","Do you have a fee list","How much should I budget","I'm interested in the cost","Please give me a price estimate","Can I find out the price","Could I ask about the cost of a treatment","I'd like the posted price","What's the cost to a customer","What does your clinic charge for services","What fee do you charge for a visit"],
 service_request:["Can I set up a consultation","I'd like to request an appointment","Could someone arrange a treatment visit","Please help me request a consultation","I want to make a service request","I'd like to schedule a consultation","Can the staff contact me about arranging a treatment","Please have someone help me schedule a visit","I want to arrange a time to come in","I'd like to request a time for treatment","I want to put in a request to see someone","Can I ask for a service appointment","I'm interested in making a visit request","Could I arrange an appointment through reception","Would someone help me set up a visit","I want the team to call me about setting up treatment","Can I ask for a consultation date","Please arrange a visit request"],
 unknown:["I was looking at a price list","I never asked for an estimate","Please ignore my earlier question","I am calling for another company","I read about appointment requests","I want to cancel my visit","How can I find your office","Is your receptionist available","I was testing my phone","A newspaper quoted a price","I don't need a quote","Can you tell me the business hours","I want to know which services exist","I am interested in your membership plans","I am just checking the spelling","I don't want a consultation","I need help with a package","I'm comparing other clinics","Can you tell me a joke","I have a question about the weather"]
 },
 es:{
 price:["Puede informarme de las tarifas","Necesito un presupuesto","Me gustaría conocer los costes","Dígame cuánto dinero necesitaría","Quiero saber el costo del tratamiento","Qué cobran ustedes","Puede darme sus tarifas","Cuál es el precio habitual","Tienen una lista de tarifas","Cuánto debo presupuestar","Me interesa saber el costo","Deme una estimación del precio","Puedo consultar los precios","Quiero preguntar por el coste de un tratamiento","Me gustaría conocer el precio publicado","Qué cobra la clínica por sus servicios","Cuál es el precio de una visita","Quisiera saber el costo aproximado"],
 service_request:["Puedo concertar una consulta","Quiero solicitar una cita","Podría alguien organizar una visita para el tratamiento","Ayúdeme a solicitar una consulta","Quiero presentar una solicitud de servicio","Me gustaría programar una consulta","Puede el personal contactarme para organizar el tratamiento","Pídale a alguien que me ayude a programar una visita","Quiero organizar una hora para ir","Me gustaría solicitar un turno para tratamiento","Quiero hacer una solicitud para una visita","Puedo pedir una cita de servicio","Me interesa hacer una solicitud de visita","Podría concertar una cita con recepción","Alguien podría ayudarme a programar una visita","Quiero que el equipo me llame para organizar el tratamiento","Puedo solicitar una fecha de consulta","Por favor tramite una solicitud de visita"],
 unknown:["Estaba mirando una lista de precios","Nunca pedí un presupuesto","Olvide mi pregunta anterior","Llamo para otra empresa","Leí acerca de las solicitudes de citas","Quiero cancelar mi visita","Cómo encuentro su oficina","Está disponible la recepcionista","Estaba probando mi teléfono","Un periódico citó un precio","No necesito cotización","Cuál es el horario de atención","Quiero conocer los servicios que existen","Me interesan los planes de membresía","Solo revisaba la ortografía","No quiero una consulta","Necesito ayuda con un paquete","Estoy comparando otras clínicas","Quiero saber el tiempo que hace"]
 }
};
const fresh={
 en:{price:["What would the total come to","Would you share the current fee schedule","What's the financial charge to the customer"],service_request:["Could I ask your team to coordinate a treatment visit","I'd appreciate help getting a consultation arranged","May reception put me down for a visit request"],unknown:["I was reading an article about fees","I need the address for a different clinic","Disregard my request for a consultation","I want to reschedule an existing visit"]},
 es:{price:["Cuál sería el desembolso total","Podría facilitarme las tarifas vigentes","Qué cargo económico tendría como cliente"],service_request:["Podría pedir al equipo que coordine mi visita","Agradecería ayuda para organizar una consulta","Puede recepción registrar una petición de visita"],unknown:["Estaba leyendo un artículo sobre tarifas","Necesito la dirección de otra clínica","Desestime mi solicitud de consulta","Quiero cambiar una cita existente"]}
};
const freshRows=[];
for(const lang of ["en","es"])for(const context of ["price","service"]){
 const label=context==="price"?"price":"service_request";
 for(const [i,prior] of fresh[lang][label].entries())for(const [j,[service,names]] of Object.entries(aliases[lang]).entries()){
  const s=names[(i+j)%names.length],other=Object.values(aliases[lang])[(j+1)%9][0];
  const good=lang==="en"?[s,s+" please","I mean "+s]:[s,s+" por favor","me refiero a "+s];
  for(const text of good)freshRows.push({lang,prior,text,context,age:0,labels:[label],service});
  for(const text of lang==="en"?["not "+s,s+" or "+other,"a poster lists "+s,"surgery"]:["no "+s,s+" o "+other,"un cartel menciona "+s,"cirugía"])
   freshRows.push({lang,prior,text,context,age:0,labels:["unknown"],service:null});
  for(const q of fresh[lang].unknown)freshRows.push({lang,prior:q,text:s,context,age:0,labels:["unknown"],service:null});
 }
}
const signature=(lang,text)=>lang+":"+encode(lang,text).map(x=>x[0]).join(",");
const blocked=new Set([...held,...freshRows].map(r=>signature(r.lang,r.prior)));
const rows=new Map(),conflicts=new Set();
function add(lang,text,label){
 if(!text||text.length>100||!normalize(text)||explicitServices(lang,text).length||blocked.has(signature(lang,text)))return;
 const key=lang+":"+normalize(text);
 if(rows.has(key)&&rows.get(key).labels[0]!==label){conflicts.add(key);return}
 rows.set(key,{lang,text,labels:[label]});
}
// Retain known training prior templates only; pair negatives caused solely by
// the selection cannot be treated as a negative prior label.
const positive=new Map();
for(const r of pairs)if(r.labels[0]!=="unknown")positive.set(r.lang+":"+normalize(r.prior),r.labels[0]);
for(const r of pairs)add(r.lang,r.prior,positive.get(r.lang+":"+normalize(r.prior))??"unknown");
for(const [lang,d] of Object.entries(extras))for(const [label,phrases] of Object.entries(d))for(const text of phrases){add(lang,text,label);add(lang,(lang==="en"?"Hello, ":"Hola, ")+text,label)}
// Prior-only analogues of verified single-intent V4 training phrases. Strip
// service identity by exact alias replacement, not free-form paraphrase.
for(const r of v4){
 if(r.labels.length!==1)continue;
 const label=["price","service_request"].includes(r.labels[0])?r.labels[0]:"unknown";
 let n=" "+normalize(r.text)+" ";
 const values=Object.values(aliases[r.lang]).flat().sort((a,b)=>b.length-a.length);
 for(const a of values)n=n.replaceAll(" "+a+" ",r.lang==="en"?" the treatment ":" el tratamiento ");
 add(r.lang,n.trim(),label)
}
for(const k of conflicts)rows.delete(k);
const groups={};for(const r of rows.values())(groups[r.lang+":"+r.labels[0]]??=[]).push(r);
const rngOrder=xs=>[...xs].sort((a,b)=>hash(a).localeCompare(hash(b)));
const counts=Object.fromEntries(Object.entries(groups).map(([k,v])=>[k,v.length]));
if(Object.keys(groups).length!==6||Object.values(counts).some(n=>n<10))throw Error("Incomplete prior corpus");
const target=Math.min(600,Math.max(...Object.values(counts)));
const train=[];
for(const g of Object.values(groups)){
 const s=rngOrder(g);
 for(let i=0;i<target;i++){const r=s[i%s.length];train.push({...r,ids:encode(r.lang,r.text).map(x=>x[0])})}
}
if(train.some(r=>blocked.has(signature(r.lang,r.text))))throw Error("Held prior overlap");
const manifest={synthetic:true,schema:"oa-own-dialogue-mlp-v2",dimension:2048,width:96,labels:LABELS,version:"factorized-context-2",trainRows:train.length,distinctPriorRows:rows.size,counts,trainSha256:hash(train),devSha256:hash(held),freshSha256:hash(freshRows),initialWeightsSha256:w.weightsSha256,heldRows:held.length,freshRows:freshRows.length};
mkdirSync(out,{recursive:false});writeFileSync(join(out,"manifest.json"),JSON.stringify(manifest,null,2));writeFileSync(join(out,"train.json"),JSON.stringify(train));writeFileSync(join(out,"dev.json"),JSON.stringify(held));writeFileSync(join(out,"fresh.json"),JSON.stringify(freshRows));
console.log("OA_FACTOR_CONTEXT_DATA "+JSON.stringify(manifest));
