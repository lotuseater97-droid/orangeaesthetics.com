/* Continue the learned prior model with shared bilingual semantic concept
   features. The old and first fresh pairs remain untouched; a third set
   challenges withdrawal/alteration and new request wording. */
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {LABELS,normalize,serviceAliases,explicitServices} from "./oa-dialogue.mjs";
import {encode,load} from "./oa_language_model.mjs";
import {conceptText} from "./oa_context_concept_model.mjs";
const [flag,oldData,oldModel,out]=process.argv.slice(2);
if(flag!=="--synthetic"||!out)throw Error("Explicit synthetic paths required");
const read=(p,n)=>JSON.parse(readFileSync(join(p,n),"utf8")),hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const old=read(oldData,"manifest.json"),w=read(oldModel,"model.json"),train=read(oldData,"train.json"),held=read(oldData,"dev.json"),fresh=read(oldData,"fresh.json");
load(w);
if(w.weightsSha256!=="3cdad90f0c82fe9506ebe89917fc0408f8fcc4de20cf67a66d2cc8abf7c35181"||old.trainSha256!=="64f27c5beecf8ddbad3eff5011d42da913ad406bca7bbe670d88025b0f417a59"||hash(train)!==old.trainSha256||hash(held)!==old.devSha256||hash(fresh)!==old.freshSha256)throw Error("Changed exact factorized lineage");
const aliases=serviceAliases(JSON.parse(readFileSync(new URL("./guided-phrases.json",import.meta.url),"utf8")));
const extra={
 en:{price:["Please let me know the charges for a session","Could you provide a cost estimate","What amount would I need to set aside","How much money does a visit cost","I'd like to inquire about the treatment rates","Can you share the fee information","What do you bill for treatment","How much would be due for a service","May I get an idea of the usual prices","I would like an estimate of what I will pay","What is the treatment charge","Can you tell me the price range","What would I need to budget for a treatment","Please tell me the standard fees","Could I find out how much you charge","Do you have a current rate list"],
 service_request:["I want help arranging a consultation","Can I request a time to see the team","Could I arrange for a service visit","Please help me get a visit scheduled","Could a team member coordinate an appointment request","Can you put in a request for a consultation","I'd like the office to organize a treatment visit","Please have someone contact me to set up an appointment","I would like to make a reservation request","Could I ask reception to arrange a session","I am looking to schedule a visit","Can somebody help me make a request to come in","I'd like to ask for an appointment","Please register a request to visit","Could the staff help me arrange a consultation","May I request a time for a service"],
 unknown:["Ignore what I said about the cost","Forget that appointment request","Please withdraw my request for a visit","I would like to call off the consultation","I need to reschedule my appointment","Can I change my existing visit","I want to retract the request","Never mind my question about charges","I no longer need an appointment","The article mentioned the treatment fee","I read the price in a magazine","A sign has the word consultation","I am not asking to schedule anything","I did not ask you to arrange a visit","I was talking about a different clinic","I heard the word reservation in a song","Please tell me where you are","How late are you open","I need information about memberships","What treatments are on the list"]},
 es:{price:["Por favor dígame cuánto cobran por una sesión","Podría facilitarme un presupuesto","Qué importe tendría que reservar para el tratamiento","Cuánto dinero cuesta una visita","Me interesa consultar las tarifas de los tratamientos","Puede facilitarme información sobre los precios","Qué facturan por el tratamiento","Qué tendría que abonar por el servicio","Quisiera una idea del precio habitual","Me gustaría saber aproximadamente cuánto pagaré","Cuál es el coste del tratamiento","Puede decirme el rango de precios","Cuánto tendría que presupuestar para el tratamiento","Dígame cuáles son las tarifas habituales","Podría consultar cuánto cobran","Tienen una tabla de precios vigente"],
 service_request:["Quiero ayuda para concertar una consulta","Puedo solicitar una hora para ver al equipo","Podría organizar una visita de tratamiento","Ayúdeme a programar una visita","Puede alguien coordinar la solicitud de cita","Puede tramitar una petición de consulta","Me gustaría que la oficina organizara una visita para tratamiento","Pídale a alguien que me contacte para concertar una cita","Quisiera solicitar una reserva","Podría pedir a recepción que organice una sesión","Busco programar una visita","Puede alguien ayudarme a solicitar una visita","Me gustaría pedir una cita","Registre una solicitud de visita por favor","Puede el personal ayudarme a concertar una consulta","Puedo solicitar un turno para un servicio"],
 unknown:["Ignore lo que dije sobre el costo","Olvide la petición de cita","Quiero retirar la solicitud de visita","Deseo anular la consulta","Necesito reprogramar mi cita","Puedo cambiar mi visita actual","Quiero revocar la solicitud","Ya no necesito una consulta","Deje sin efecto mi petición de cita","El artículo mencionaba la tarifa del tratamiento","Leí el precio en una revista","Un cartel contiene la palabra consulta","No estoy pidiendo que programen nada","No les pedí organizar una visita","Estaba hablando de otra clínica","Escuché la palabra reserva en una canción","Dígame dónde se encuentran","Hasta qué hora están abiertos","Necesito información de las membresías","Qué tratamientos aparecen en la lista"]}
};
const novel={
 en:{price:["What is the anticipated bill for treatment","Would you let me know the going rates","Could you explain what the service would cost me"],service_request:["I'd be grateful if the office could set up a consultation request","Can your team help coordinate my service appointment","Would reception register a request for me to come in"],unknown:["I have decided to revoke my appointment request","Please call off my earlier inquiry","I only saw that charge advertised","Could you move my existing appointment"]},
 es:{price:["Qué gasto supondría el servicio","Podría comunicarme el precio que se cobra habitualmente","Me interesa conocer el importe que tendría que desembolsar"],service_request:["Agradecería que la clínica gestionara una petición de consulta","Puede el equipo ayudarme a fijar un turno","Quisiera que recepción registrara una solicitud para acudir"],unknown:["Deseo desistir de la petición de consulta","Prefiero posponer mi cita actual","Solo vi esa tarifa anunciada","Quiero dejar sin efecto lo que pedí"]}
};
const novelRows=[];
for(const lang of ["en","es"])for(const context of ["price","service"]){
 const label=context==="price"?"price":"service_request";
 for(const [i,prior] of novel[lang][label].entries())for(const [j,[service,names]] of Object.entries(aliases[lang]).entries()){
  const s=names[(i+j)%names.length],other=Object.values(aliases[lang])[(j+1)%9][0];
  for(const text of lang==="en"?[s,s+" please","for "+s]:[s,s+" por favor","para "+s])novelRows.push({lang,prior,text,context,age:0,labels:[label],service});
  for(const text of lang==="en"?["not "+s,s+" and "+other,"I saw a poster for "+s,"a dental cleaning"]:["no "+s,s+" y "+other,"vi un folleto de "+s,"una limpieza dental"])novelRows.push({lang,prior,text,context,age:0,labels:["unknown"],service:null});
  for(const q of novel[lang].unknown)novelRows.push({lang,prior:q,text:s,context,age:0,labels:["unknown"],service:null});
 }
}
const signature=(lang,text)=>lang+":"+encode(lang,conceptText(lang,text)).map(x=>x[0]).join(",");
const blocked=new Set([...held,...fresh,...novelRows].map(r=>signature(r.lang,r.prior)));
const rows=new Map(),conflicts=new Set();
function add(lang,text,label){
 if(!text||text.length>100||!normalize(text)||explicitServices(lang,text).length||blocked.has(signature(lang,text)))return;
 const key=lang+":"+normalize(text);
 if(rows.has(key)&&rows.get(key).labels[0]!==label){conflicts.add(key);return}
 rows.set(key,{lang,text,labels:[label]});
}
for(const r of train)add(r.lang,r.text,r.labels[0]);
for(const [lang,d] of Object.entries(extra))for(const [label,phrases] of Object.entries(d))for(const text of phrases){add(lang,text,label);add(lang,(lang==="en"?"Excuse me, ":"Disculpe, ")+text,label)}
for(const k of conflicts)rows.delete(k);
const groups={};for(const r of rows.values())(groups[r.lang+":"+r.labels[0]]??=[]).push(r);
const counts=Object.fromEntries(Object.entries(groups).map(([k,v])=>[k,v.length]));
if(Object.keys(groups).length!==6||Object.values(counts).some(n=>n<10))throw Error("Incomplete prior corpus");
const target=600,rowsOut=[];
for(const g of Object.values(groups)){
 const s=[...g].sort((a,b)=>hash(a).localeCompare(hash(b)));
 for(let i=0;i<target;i++){const r=s[i%s.length];rowsOut.push({...r,ids:encode(r.lang,conceptText(r.lang,r.text)).map(x=>x[0])})}
}
if(rowsOut.some(r=>blocked.has(signature(r.lang,r.text))))throw Error("Held concept overlap");
const manifest={...old,version:"concept-context-3",trainRows:rowsOut.length,distinctPriorRows:rows.size,counts,trainSha256:hash(rowsOut),initialWeightsSha256:w.weightsSha256,priorTrainSha256:old.trainSha256,novelSha256:hash(novelRows),novelRows:novelRows.length};
mkdirSync(out,{recursive:false});
for(const [name,value] of Object.entries({"manifest.json":manifest,"train.json":rowsOut,"dev.json":held,"fresh.json":fresh,"novel.json":novelRows}))writeFileSync(join(out,name),JSON.stringify(value));
console.log("OA_CONCEPT_CONTEXT_DATA "+JSON.stringify(manifest));
