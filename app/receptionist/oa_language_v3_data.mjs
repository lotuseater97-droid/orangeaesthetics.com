/* Reuse exact saved V2 data; append contrastive complete statements/questions.
   No original/fresh V2 development rows or new held-out rows in optimization. */
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {LABELS,normalize} from "./oa-dialogue.mjs";
import {encode,load} from "./oa_language_model.mjs";
const [flag,oldData,oldModel,out]=process.argv.slice(2);
if(flag!=="--synthetic"||!out)throw Error("Explicit synthetic input required");
const read=(p,n)=>JSON.parse(readFileSync(join(p,n),"utf8")),hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const prior=read(oldModel,"model.json"),m=read(oldData,"manifest.json");load(prior);
if(prior.weightsSha256!=="c9aaab5f52c1294b57645bf7811ba6c1cef46e5867115c52a4acb23e6f8152c5"||m.trainSha256!=="1369684e9da55950c9a384beab843127cb4347e13fd5e977d6a67f5ba1a092dc")throw Error("Changed exact prior model/data");
const original=read(oldData,"train.json").map(({lang,text,labels})=>({lang,text,labels})),dev=read(oldData,"dev.json");
if(hash(original)!==m.trainSha256||hash(dev.original)!==m.oldDevSha256||hash(dev.fresh)!==m.freshDevSha256)throw Error("Changed original split bytes");
const concepts={
 en:{hours:["hours","office hours","opening hours"],membership:["membership","member plans","memberships"],location:["address","location","street address"],price:["Botox","Dysport","Xeomin","laser hair removal","IV therapy","PRP"],service_info:["Botox","Dysport","Xeomin","dermal fillers","microneedling","NAD plus"],callback:["callback","return call"],human:["receptionist","staff"]},
 es:{hours:["horario","horarios","horario de atención"],membership:["membresía","planes de membresía","membresías"],location:["dirección","ubicación","dirección de la clínica"],price:["Botox","Dysport","Xeomin","depilación láser","terapia intravenosa","PRP"],service_info:["Botox","Dysport","Xeomin","rellenos dérmicos","microagujas","NAD plus"],callback:["devolución de llamada","llamada"],human:["recepcionista","personal"]}
};
const negative={
 en:["The poster at the bus stop mentions {s}","My receipt contains the word {s}","The advertisement in the newspaper lists {s}","I read the term {s} in a book","A package label shows {s}","The sign by the library displays {s}","My neighbor was telling a story about {s}","There is a word {s} in my crossword","I do not need information about {s}","I am not asking about {s}","The shop window has a flyer with the name {s}","I saw the phrase {s} on a screen"],
 es:["El cartel de la parada menciona {s}","Mi recibo contiene la palabra {s}","El anuncio del periódico muestra {s}","Leí el término {s} en un libro","La etiqueta de un paquete indica {s}","El letrero de la biblioteca muestra {s}","Mi vecino contaba una historia acerca de {s}","La palabra {s} está en mi crucigrama","No necesito información de {s}","No estoy preguntando por {s}","En el escaparate hay un folleto con el nombre {s}","Vi la frase {s} en una pantalla"]
};
const positive={
 en:{hours:["When is your clinic available to callers","Can you tell me the times the clinic is open","I need to know your opening schedule"],membership:["Would you explain how to become a member","I would like to hear what membership includes"],location:["Which street is your clinic located on","Tell me where to find your office"],price:["What will I be charged for {s}","Can you give me the cost of receiving {s}","Tell me the amount for {s}"],service_info:["I would appreciate information regarding {s}","Is the service called {s} offered at your clinic"],callback:["Would someone from your clinic phone me back","Could you arrange for me to receive a call"],human:["Put me in contact with a person at the clinic","Please let me speak to a team member"]},
 es:{hours:["Cuándo puedo llamar a la clínica","Me dice las horas en que atiende la clínica","Necesito saber cuándo está abierta la oficina"],membership:["Me explica cómo puedo hacerme miembro","Quiero saber qué incluye hacerse miembro"],location:["En qué calle se encuentra su clínica","Indíqueme dónde encuentro su oficina"],price:["Qué me cobrarían por {s}","Me puede indicar el costo de recibir {s}","Dígame el importe de {s}"],service_info:["Agradecería información acerca de {s}","Ofrecen el servicio llamado {s} en su clínica"],callback:["Podría alguien de la clínica telefonearme de vuelta","Puede organizar que yo reciba una llamada"],human:["Póngame en contacto con una persona de la clínica","Permítame hablar con un miembro del equipo"]}
};
const newNegative={
 en:["The museum placard reads {s}","A billboard near the railway station advertises {s}","An article I am reading mentions {s}","I noticed the name {s} on a wrapper","The teacher discussed {s} yesterday"],
 es:["La placa del museo dice {s}","Una pancarta cerca de la estación anuncia {s}","Un artículo que leo menciona {s}","Noté el nombre {s} en un envoltorio","La profesora habló de {s} ayer"]
};
const newPositive={
 en:{hours:["Could you tell me the periods when patients can reach the front desk"],membership:["Would you describe the arrangements for members"],location:["Where should visitors come to see you"],price:["How much money would I owe for {s}"],service_info:["Could you give me some background about your {s} service"],callback:["May I have someone from your team get back to me by phone"],human:["May I speak directly with somebody in your office"]},
 es:{hours:["Me puede indicar las horas en las que se puede llamar a recepción"],membership:["Me describe las condiciones para ser miembro"],location:["Adónde tienen que acudir los visitantes para verlos"],price:["Cuánto dinero tendría que abonar por {s}"],service_info:["Me puede contar un poco acerca de su servicio de {s}"],callback:["Podría recibir una llamada de vuelta de alguien de su equipo"],human:["Me deja hablar directamente con alguien de su oficina"]}
};
function expand(pos,neg,training){
 const rows=[];
 for(const lang of ["en","es"]){
  const words=[...new Set(Object.values(concepts[lang]).flat())];
  const add=(text,labels)=>rows.push({lang,text,labels});
  for(const template of neg[lang])for(const word of words){
   const text=template.replace("{s}",word);add(text,["unknown"]);
   if(training)add((lang==="en"?"hello, ":"hola, ")+text,["unknown"])
  }
  const groups={};
  for(const [label,templates] of Object.entries(pos[lang])){
   groups[label]=[];
   for(const t of templates)for(const w of t.includes("{s}")?concepts[lang][label]:[""]){
    const text=t.replace("{s}",w);add(text,[label]);groups[label].push(text);
    if(training)add((lang==="en"?"please, ":"por favor, ")+text,[label])
   }
  }
  // An unrelated statement in a compound turn must not be ignored.
  for(let i=0;i<words.length;i++){
   const q=groups.price[i%groups.price.length],n=neg[lang][i%neg[lang].length].replace("{s}",words[i]);
   add(q+(lang==="en"?" and ":" y ")+n,["unknown"]);
   if(training)add(n+(lang==="en"?" and also ":" y además ")+q,["unknown"])
  }
  // Positive two-intent questions with genuinely separate requests.
  for(const label of ["price","service_info","hours","membership"]){
   for(let i=0;i<groups[label].length;i++){
    const q=groups[label][i],r=groups.callback[i%groups.callback.length];
    add(q+(lang==="en"?" and then ":" y también ")+r,[label,"callback"])
   }
  }
 }
 return rows
}
const key=r=>r.lang+":"+normalize(r.text),unique=rows=>{
 const seen=new Map();for(const r of rows){const k=key(r);if(seen.has(k)&&JSON.stringify([...seen.get(k).labels].sort())!==JSON.stringify([...r.labels].sort()))throw Error("Conflicting authored text labels");seen.set(k,r)}return [...seen.values()]
};
const priorKeys=new Set([...original,...dev.original,...dev.fresh].map(key));
const fresh=unique(expand(newPositive,newNegative,false)).filter(r=>!priorKeys.has(key(r)));
const blocked=new Set([...dev.original,...dev.fresh,...fresh].map(key));
const appended=unique(expand(positive,negative,true)).filter(r=>!blocked.has(key(r))&&!priorKeys.has(key(r)));
const train=unique([...original,...appended]);
if(train.some(r=>blocked.has(key(r))||r.text.length>256)||train.length>20000||!fresh.length||!appended.length)throw Error("Invalid or overlapping data");
const manifest={synthetic:true,schema:"oa-own-dialogue-mlp-v2",width:96,dimension:2048,labels:LABELS,
 trainRows:train.length,trainSha256:hash(train),initialWeightsSha256:prior.weightsSha256,originalTrainRows:original.length,addedRows:train.length-original.length,
 oldDevSha256:m.oldDevSha256,freshDevSha256:m.freshDevSha256,statementDevSha256:hash(fresh)};
mkdirSync(out,{recursive:false});writeFileSync(join(out,"manifest.json"),JSON.stringify(manifest,null,2));
writeFileSync(join(out,"train.json"),JSON.stringify(train.map(r=>({...r,ids:encode(r.lang,r.text).map(v=>v[0])}))));
writeFileSync(join(out,"dev.json"),JSON.stringify({...dev,statements:fresh}));
console.log("OA_LANGUAGE_V3_DATA "+JSON.stringify({...manifest,statementDevRows:fresh.length}));
