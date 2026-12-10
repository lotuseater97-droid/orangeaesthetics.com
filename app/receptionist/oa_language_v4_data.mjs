/* Append genuinely new statement/question families to exact V3 optimization rows.
   Old original/fresh/statement dev is immutable; new families are separate. */
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {LABELS,normalize} from "./oa-dialogue.mjs";
import {encode,load} from "./oa_language_model.mjs";
const [flag,oldData,oldModel,out]=process.argv.slice(2);
if(flag!=="--synthetic"||!out)throw Error("Explicit synthetic input required");
const read=(p,n)=>JSON.parse(readFileSync(join(p,n),"utf8")),hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const prior=read(oldModel,"model.json"),m=read(oldData,"manifest.json");load(prior);
const previous=read(oldData,"train.json").map(({lang,text,labels})=>({lang,text,labels})),dev=read(oldData,"dev.json");
if(prior.weightsSha256!=="a52e698accdc8a57b9e5314a212530d073e90af4d293cbb39e65612ad6dcc76c"||m.trainSha256!=="5ddae5c5f1b822c826fa3d437865870e16f8a17b73933d664fb353ad37ed4c9b"||hash(previous)!==m.trainSha256||hash(dev.original)!==m.oldDevSha256||hash(dev.fresh)!==m.freshDevSha256||hash(dev.statements)!==m.statementDevSha256||previous.length!==8777)throw Error("Changed exact V3 inputs");
const concept={
 en:{hours:["hours","office hours","opening schedule"],membership:["membership","member plans"],location:["address","location","street address"],price:["Botox","Dysport","Xeomin","laser hair removal","IV therapy","PRP","NAD plus"],service_info:["Botox","Dysport","Xeomin","dermal fillers","microneedling","PRP","NAD plus"],callback:["callback","return call"],human:["receptionist","staff"]},
 es:{hours:["horario","horarios","horario de atención"],membership:["membresía","planes de membresía"],location:["dirección","ubicación","dirección de la clínica"],price:["Botox","Dysport","Xeomin","depilación láser","terapia intravenosa","PRP","NAD plus"],service_info:["Botox","Dysport","Xeomin","rellenos dérmicos","microagujas","PRP","NAD plus"],callback:["devolución de llamada","llamada"],human:["recepcionista","personal"]}
};
const negTrain={
 en:["Our narrator recited {s} during rehearsal","I copied {s} into my notebook","A student wrote {s} on the board","The exhibit description refers to {s}","My classmate repeated {s} for a spelling exercise","During the game we had to guess {s}","The actors rehearsed a scene about {s}","In my homework I underlined {s}","We translated {s} for a language class","I am talking about a fictional story involving {s}","The dictionary entry defines {s}","On the radio somebody quoted {s}","A colleague was practicing how to pronounce {s}","The game includes a clue involving {s}"],
 es:["Nuestro narrador recitó {s} durante el ensayo","Copié {s} en mi cuaderno","Un estudiante escribió {s} en la pizarra","La descripción de la exposición se refiere a {s}","Mi compañero repitió {s} para un ejercicio de ortografía","Durante el juego teníamos que adivinar {s}","Los actores ensayaron una escena acerca de {s}","En mi tarea subrayé {s}","Tradujimos {s} para una clase de idiomas","Estoy hablando de una historia ficticia que incluye {s}","La entrada del diccionario define {s}","En la radio alguien citó {s}","Un colega practicaba cómo pronunciar {s}","El juego incluye una pista relacionada con {s}"]
};
const negDev={
 en:["While editing a screenplay I encountered {s}","The archivist catalogued a document about {s}","My crossword partner filled in {s}","During the podcast the guest brought up {s}","We debated the spelling of {s} in class","A collector owns an old brochure about {s}"],
 es:["Mientras editaba un guion encontré {s}","El archivista catalogó un documento acerca de {s}","Mi compañero de crucigrama completó {s}","Durante el pódcast el invitado sacó el tema de {s}","Debatimos la ortografía de {s} en clase","Un coleccionista guarda un folleto antiguo acerca de {s}"]
};
const posTrain={
 en:{hours:["I am trying to find out when I can visit your office","Please let me know when the clinic is staffed","What days can I reach the clinic"],membership:["I am interested in becoming a member of your clinic","Could you walk me through your member options"],location:["I need directions to your clinic","Where is the office I should drive to","Please give me the street address for your clinic"],price:["What is the charge for {s} at your clinic","I need a quote for {s}","Would you tell me the fee for {s}"],service_info:["I want to learn about the service {s}","Do you provide {s} at your office","Could you explain what {s} is"],callback:["Please have the office return my call","I would like your team to contact me by telephone"],human:["Could I talk with an actual person","Please connect me with someone who works there"]},
 es:{hours:["Quisiera saber cuándo puedo visitar su oficina","Dígame cuándo hay personal en la clínica","Qué días puedo comunicarme con la clínica"],membership:["Me interesa hacerme miembro de su clínica","Puede explicarme las opciones para socios"],location:["Necesito indicaciones para llegar a su clínica","Dónde queda la oficina a la que debo conducir","Por favor deme la dirección de su clínica"],price:["Cuál es la tarifa de {s} en su clínica","Necesito una cotización de {s}","Me diría cuánto cobran por {s}"],service_info:["Quiero aprender acerca del servicio de {s}","Ofrecen {s} en su oficina","Me puede explicar qué es {s}"],callback:["Por favor que la oficina me devuelva la llamada","Quisiera que su equipo me contacte por teléfono"],human:["Puedo conversar con una persona de verdad","Comuníqueme con alguien que trabaje allí"]}
};
const posDev={
 en:{hours:["At what times can I get through to your front office"],membership:["What options are available if I join your clinic as a member"],location:["What destination should I enter to reach your clinic"],price:["Please let me know how much you would bill me for {s}"],service_info:["I am hoping to find out whether your office provides {s}"],callback:["Can somebody employed by your clinic ring me later"],human:["Is there a person at reception whom I could talk to"]},
 es:{hours:["En qué momentos puedo comunicarme con su recepción"],membership:["Qué opciones tengo si me incorporo como miembro de su clínica"],location:["Qué destino debo ingresar para llegar a su clínica"],price:["Quisiera saber cuánto me facturarían por {s}"],service_info:["Quisiera averiguar si su oficina proporciona {s}"],callback:["Puede alguien que trabaje en la clínica llamarme más tarde"],human:["Hay alguien en recepción con quien pueda conversar"]}
};
const key=r=>r.lang+":"+normalize(r.text),unique=rows=>{
 const seen=new Map();for(const r of rows){const k=key(r);if(seen.has(k)&&JSON.stringify([...seen.get(k).labels].sort())!==JSON.stringify([...r.labels].sort()))throw Error("Conflicting authored labels");seen.set(k,r)}return [...seen.values()]
};
function expand(pos,neg,training){
 const rows=[];
 for(const lang of ["en","es"]){
  const add=(text,labels)=>rows.push({lang,text,labels}),words=[...new Set(Object.values(concept[lang]).flat())],groups={};
  for(const t of neg[lang])for(const w of words){const n=t.replace("{s}",w);add(n,["unknown"]);if(training)add((lang==="en"?"Hello, ":"Hola, ")+n,["unknown"])}
  for(const [label,templates] of Object.entries(pos[lang])){
   groups[label]=[];
   for(const t of templates)for(const w of t.includes("{s}")?concept[lang][label]:[""]){const q=t.replace("{s}",w);add(q,[label]);groups[label].push(q);if(training)add((lang==="en"?"Excuse me, ":"Disculpe, ")+q,[label])}
  }
  for(const label of ["price","service_info","hours","membership","location"])for(let i=0;i<groups[label].length;i++){
   const q=groups[label][i],r=groups.callback[i%groups.callback.length];add(q+(lang==="en"?" and then ":" y también ")+r,[label,"callback"]);
  }
  for(let i=0;i<words.length;i++){
   const q=groups.price[i%groups.price.length],n=neg[lang][i%neg[lang].length].replace("{s}",words[i]);add(q+(lang==="en"?" and ":" y ")+n,["unknown"]);if(training)add(n+(lang==="en"?" and also ":" y además ")+q,["unknown"])
  }
 }
 return unique(rows)
}
const previousDev=Object.values(dev).flat(),oldKeys=new Set([...previous,...previousDev].map(key));
const novel=expand(posDev,negDev,false).filter(r=>!oldKeys.has(key(r)));
const blocked=new Set([...previousDev,...novel].map(key));
const additions=expand(posTrain,negTrain,true).filter(r=>!oldKeys.has(key(r))&&!blocked.has(key(r)));
const train=unique([...previous,...additions]);
if(!novel.length||!additions.length||train.length>20000||train.some(r=>blocked.has(key(r))||r.text.length>256))throw Error("Invalid or overlapping V4 data");
const manifest={synthetic:true,schema:"oa-own-dialogue-mlp-v2",width:96,dimension:2048,labels:LABELS,trainRows:train.length,trainSha256:hash(train),initialWeightsSha256:prior.weightsSha256,originalTrainRows:previous.length,addedRows:additions.length,oldDevSha256:m.oldDevSha256,freshDevSha256:m.freshDevSha256,statementDevSha256:m.statementDevSha256,unrelatedDevSha256:hash(novel)};
mkdirSync(out,{recursive:false});writeFileSync(join(out,"manifest.json"),JSON.stringify(manifest,null,2));
writeFileSync(join(out,"train.json"),JSON.stringify(train.map(r=>({...r,ids:encode(r.lang,r.text).map(v=>v[0])}))));
writeFileSync(join(out,"dev.json"),JSON.stringify({...dev,unrelated:novel}));
console.log("OA_LANGUAGE_V4_DATA "+JSON.stringify({...manifest,unrelatedDevRows:novel.length}));
