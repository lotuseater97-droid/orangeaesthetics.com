/* Expand synthetic semantic phrase families without training on original or
   newly frozen development rows. No LLM service, no patient data. */
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {DIM,LABELS,normalize,loadModel} from "./oa-dialogue.mjs";
import {encode,SCHEMA,WIDTH} from "./oa_language_model.mjs";
const [flag,old,out]=process.argv.slice(2);if(flag!=="--synthetic"||!old||!out)throw Error("Explicit synthetic input required");
const read=n=>JSON.parse(readFileSync(join(old,n),"utf8"));
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const v1=read("model.json");loadModel(v1);
if(v1.weightsSha256!=="e2596c7e1c2500d98cb3c5ec63caea7195835193fa8e84496ca86123807ca071")throw Error("Changed original dialogue model");
const original=read("training-text.json"),dev=read("development-results.json").rows.map(r=>({lang:r.lang,text:r.text,labels:r.labels}));
if(hash(original)!==v1.metadata.trainSha256||hash(dev)!==v1.metadata.devSha256)throw Error("Changed original split");
const services={en:["Botox","Dysport","Xeomin","dermal fillers","microneedling","PRP","laser hair removal","IV therapy","NAD plus"],es:["Botox","Dysport","Xeomin","rellenos dérmicos","microagujas","PRP","depilación láser","terapia intravenosa","NAD plus"]};
const templates={
 en:{
 price:["what would {s} cost me","what is the fee for {s}","what is the charge for {s}","tell me what I would pay for {s}","how expensive is {s}","give me an idea of the price for {s}","how much money does {s} cost","what does that service cost","what would the total be for that treatment","could you give me the pricing for it"],
 service_info:["is {s} on your service list","do you provide {s} at your clinic","I would like details on {s}","what can you tell me about {s}","I am looking for information on {s}","could you explain the service called {s}","which treatments are offered there","tell me what services are available","I want to know about that treatment"],
 service_request:["could staff arrange a consultation about {s}","I want to ask for a visit regarding {s}","help me request a consultation for {s}","I would like staff to contact me to arrange a visit for {s}","I'd like to set up an appointment request for {s}","can someone help me arrange a visit for that treatment"],
 callback:["can you ask someone to return my call","could someone from the office ring me","please arrange for a staff member to phone me","I would like a call later from your office","could the front desk call me back","have someone contact me by phone","please ask your team to return my call"],
 hours:["what time does your clinic close","what time is the office available","what hours do you work","when can I reach the office","what is your office schedule","when does the office open and close"],
 membership:["how do the membership options work","I want to know about the membership packages","which membership programs are available","what is included in your membership plans","could you describe the member program"],
 location:["where should I go to find your clinic","what street is your office on","where can I find the office","give me the street address","how do I find your clinic"],
 human:["I need to speak with a member of staff","connect me with the front desk","let me talk to a receptionist","put me in touch with someone at your office","I would rather speak with a real person"],
 clinical:["I have a medical question about {s}","could you advise me about side effects","would {s} be safe during pregnancy","I have concerns about a possible allergic reaction","what dosage of {s} is appropriate"],
 emergency:["I am having trouble breathing","I have severe chest pain","I cannot catch my breath","this is a medical emergency"],
 unknown:["I saw the term {s} in a book","my receipt contains the name {s}","I do not want a visit for {s}","I am not asking about the price of {s}","maybe {s} or a different service","my neighbor mentioned {s} yesterday","the library has opening hours","a poster says membership","the restaurant is located downtown","the bus number is incorrect","I need to cancel my cable subscription","the article is about a receptionist","the weather is cold","yes send it now","there are four books on the table","the word cost is printed on the package"]
 },
 es:{
 price:["qué tendría que pagar por {s}","cuál es la tarifa por {s}","cuánto dinero cuesta {s}","qué cobran por el servicio de {s}","qué precio tiene {s}","me interesa saber lo que vale {s}","qué costo tiene ese servicio","cuánto valdría ese tratamiento","me gustaría saber el precio de eso"],
 service_info:["está {s} en su lista de servicios","realizan {s} en la clínica","quisiera detalles sobre {s}","qué me pueden contar de {s}","busco información acerca de {s}","explíqueme el servicio llamado {s}","qué tratamientos están disponibles","me gustaría conocer sus servicios","quiero información sobre ese tratamiento"],
 service_request:["podría el personal organizar una consulta acerca de {s}","quiero solicitar una visita para {s}","ayúdeme a pedir una consulta de {s}","quisiera que el personal me ayude a organizar una visita para {s}","quisiera solicitar una cita de {s}","puede alguien ayudarme a organizar una visita para ese tratamiento"],
 callback:["puede pedirle a alguien que me devuelva la llamada","quisiera que alguien de la oficina me telefonee","pida al personal que se comunique conmigo por teléfono","me gustaría recibir una llamada después","podría la recepción llamarme luego","pida a su equipo que me llame"],
 hours:["a qué hora cierra su clínica","en qué horario está disponible la oficina","cuál es su horario de trabajo","cuándo puedo comunicarme con la oficina","qué horario tiene la clínica","cuándo abre y cierra la oficina"],
 membership:["cómo funcionan las opciones de membresía","quisiera conocer los paquetes de membresía","qué programas de membresía están disponibles","qué incluyen los planes de membresía","podría explicar el programa para miembros"],
 location:["adónde debo ir para encontrar la clínica","en qué calle está la oficina","dónde puedo encontrar la oficina","dígame la dirección de la calle","cómo llego a su clínica"],
 human:["necesito hablar con alguien del personal","comuníqueme con recepción","déjeme hablar con una recepcionista","póngame en contacto con alguien de su oficina","prefiero hablar con una persona"],
 clinical:["tengo una consulta médica sobre {s}","puede orientarme sobre efectos secundarios","es seguro {s} durante el embarazo","me preocupa una posible reacción alérgica","qué dosis de {s} es adecuada"],
 emergency:["me cuesta respirar","tengo fuerte dolor de pecho","no consigo respirar","es una emergencia médica"],
 unknown:["vi el término {s} en un libro","mi recibo contiene el nombre {s}","no quiero una visita para {s}","no pregunto por el precio de {s}","quizás {s} o un servicio diferente","mi vecino habló de {s} ayer","la biblioteca tiene horario de atención","un cartel dice membresía","el restaurante está en el centro","el número del autobús está equivocado","quiero cancelar la televisión por cable","el artículo habla de una recepcionista","hace frío","sí envíelo ahora","hay cuatro libros en la mesa","la palabra costo está en el paquete"]
 }};
const fresh={
 en:{price:["What is the amount you bill for {s}","Would you tell me what that service runs"],service_info:["Which information can you share on {s}","Can I hear more concerning {s}"],service_request:["I hope to have a consultation arranged concerning {s}"],callback:["Would a member of your team be able to ring me back"],hours:["Until what time is the clinic operating"],membership:["Could you describe the choices for becoming a member"],location:["Which address do visitors need"],human:["May I be connected to the front office team"],clinical:["Could a clinician discuss the risks of {s}"],emergency:["I am experiencing chest pain"],unknown:["The box in my garage is marked {s}","My neighbor told a story about membership","Don't arrange anything for {s}","The receipt is from a grocery shop"]},
 es:{price:["Cuál es el importe que facturan por {s}","Me dice lo que vale ese servicio"],service_info:["Qué información puede compartir sobre {s}","Me gustaría oír más acerca de {s}"],service_request:["Espero que puedan organizarme una consulta acerca de {s}"],callback:["Podría alguien de su equipo devolverme la llamada"],hours:["Hasta qué hora está funcionando la clínica"],membership:["Podría describir las alternativas para hacerse miembro"],location:["Qué dirección necesitan los visitantes"],human:["Puede comunicarme con el equipo de recepción"],clinical:["Podría un clínico explicar los riesgos de {s}"],emergency:["Estoy sufriendo dolor de pecho"],unknown:["La caja en mi garaje dice {s}","Mi vecina contó una historia sobre membresías","No organice nada para {s}","El recibo es de una tienda de alimentos"]}
};
const key=r=>r.lang+":"+normalize(r.text);
function rowsFrom(plan,split){
 const out=[];
 for(const lang of ["en","es"]){
  const g={};
  for(const label of LABELS){
   g[label]=[];
   for(const t of plan[lang][label]){
    for(const svc of t.includes("{s}")?services[lang]:[""]){
     const text=t.replace("{s}",svc),r={lang,text,labels:[label]};
     g[label].push(r);out.push(r);
     if(split==="train"){
      const forms=lang==="en"?["hello, ","please, ","good morning, ","if possible, "]:["hola, ","por favor, ","buenos días, ","si es posible, "];
      for(const prefix of forms)out.push({...r,text:prefix+text});
     }
    }
   }
  }
  for(const [l,r] of [["price","callback"],["price","hours"],["service_info","callback"],["service_request","callback"],["service_info","membership"],["hours","location"]]){
   const lhs=g[l],rhs=g[r];
   for(let i=0;i<lhs.length;i++){
    const a=lhs[i],b=rhs[(i*7+2)%rhs.length];
    for(const joiner of lang==="en"?(split==="train"?[" and "," and also ","; additionally "]:[" and then "]):(split==="train"?[" y "," y además ","; también "]:[" y también "])){
     out.push({lang,text:a.text+joiner+b.text,labels:[l,r]});
     if(split==="train")out.push({lang,text:b.text+joiner+a.text,labels:[l,r]});
    }
   }
  }
 }
 return out
}
function unique(rows){
 const m=new Map();for(const r of rows){const k=key(r);if(m.has(k)&&JSON.stringify([...m.get(k).labels].sort())!==JSON.stringify([...r.labels].sort()))throw Error("Conflicting synthetic text labels");m.set(k,r)}return [...m.values()]
}
const oldDev=unique(dev),oldKeys=new Set(oldDev.map(key));
const hold=unique(rowsFrom(fresh,"dev")).filter(r=>!oldKeys.has(key(r)));
const blocked=new Set([...oldDev,...hold].map(key));
const train=unique([...original,...rowsFrom(templates,"train")]).filter(r=>!blocked.has(key(r))&&r.text.length<=256);
if(train.length>20000||!train.length||!hold.length)throw Error("Invalid corpus size");
const features=rows=>rows.map(r=>({...r,ids:encode(r.lang,r.text).map(v=>v[0])}));
mkdirSync(out,{recursive:false});
writeFileSync(join(out,"train.json"),JSON.stringify(features(train)));
writeFileSync(join(out,"dev.json"),JSON.stringify({original:oldDev,fresh:hold}));
writeFileSync(join(out,"manifest.json"),JSON.stringify({synthetic:true,schema:SCHEMA,width:WIDTH,dimension:DIM,labels:LABELS,
 trainRows:train.length,oldDevRows:oldDev.length,freshDevRows:hold.length,trainSha256:hash(train),oldDevSha256:hash(oldDev),freshDevSha256:hash(hold)},null,2));
console.log("OA_LANGUAGE_DATA "+JSON.stringify({train:train.length,originalDev:oldDev.length,freshDev:hold.length}));
