/* New request-family pairs; all prior held and new held phrases excluded.
   Synthetic diagnostics only; no operational authority. */
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {normalize,serviceAliases,explicitServices} from "./oa-dialogue.mjs";
import {encode} from "./oa_language_model.mjs";
import {conceptText} from "./oa_context_regional_model.mjs";
import {guardRows} from "./oa_context_guard_cases.mjs";
import {orderVector,loadOrder,BASE} from "./oa_context_order_model.mjs";
const [flag,v9data,tenthData,eleventhData,orderData,prior,out]=process.argv.slice(2);
if(flag!=="--synthetic"||!out)throw Error("Explicit synthetic paths required");
const read=(p,n)=>JSON.parse(readFileSync(join(p,n),"utf8")),hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const old=read(orderData,"manifest.json"),m=read(v9data,"manifest.json"),rows=read(orderData,"train.json"),pairs=read(orderData,"pairs.json"),model=read(prior,"model.json");loadOrder(model);
if(old.trainSha256!=="32b49087401866a5c97001a0b209d399dfa9cdce6330eb1d9507f2be7bea9698"||hash(rows)!==old.trainSha256||rows.length!==23058||hash(pairs)!==old.pairsSha256||old.pairsSha256!=="c1d21e6c22766de181fc8f2f8885b11940744843c03d3b66aab9c29c45ff8530"||model.weightsSha256!=="542bbcb236256eceb6299c0608b24d6b9152bb8ca0ff72bb986c1af8c64dcc92"||model.optimizerSha256!=="9df84226cd57c00bf03c4a26b5a05d362b19c50dfa33d2c5ac8ec93c92f50ffb"||m.trainSha256!=="543fb760edd2feb19609eb2fa3579a7182e8dfc4009d2e2a592129d91133086d")throw Error("Changed retained contextual lineage");
const splitNames=[["dev","devSha256"],["fresh","freshSha256"],["novel","novelSha256"],["regional","regionalSha256"],...["next","third","fourth","fifth","sixth","seventh","eighth","ninth"].map(k=>[k+"-held",k+"HeldSha256"])];
const seenText=new Set(),seenSig=new Set(),seenOrder=new Set();
const textKey=(l,t)=>l+":"+normalize(t),sig=(l,t)=>l+":"+encode(l,conceptText(l,t)).map(x=>x[0]).join(","),osig=(l,t)=>l+":"+orderVector(l,t).map(x=>x[0]).join(",");
const reserve=(l,t)=>{seenText.add(textKey(l,t));seenSig.add(sig(l,t));seenOrder.add(osig(l,t))};
const fresh=(l,t)=>t.length<=100&&normalize(t)&&!seenText.has(textKey(l,t))&&!seenSig.has(sig(l,t))&&!seenOrder.has(osig(l,t))&&explicitServices(l,t).length===0;
for(const r of rows)reserve(r.lang,r.text);
for(const [n,pin] of splitNames){const a=read(v9data,n+".json");if(hash(a)!==m[pin])throw Error("Changed held split "+n);for(const r of a)reserve(r.lang,r.prior)}
for(const r of guardRows)reserve(r.lang,r.prior);
const tenth=read(tenthData,"tenth-held.json");if(hash(tenth)!=="79460cc9faefc5cd9214109b94fd96bb064d92c35bdf9fdf702c489ed74938bc")throw Error("Changed prior tenth held");for(const r of tenth)reserve(r.lang,r.prior);
const eleventh=read(eleventhData,"eleventh-held.json");if(hash(eleventh)!=="76f6927a70514437ffc6c4e54b5730f5c1b0dc2fab50e5455e22f91cc0b5712b")throw Error("Changed prior eleventh held");for(const r of eleventh)reserve(r.lang,r.prior);
const twelfth=read(orderData,"twelfth-held.json");if(hash(twelfth)!==old.twelfthHeldSha256||old.twelfthHeldSha256!=="2ba26e70fd3ff8e97f286049f89eeecc0b47a169602cc0cdaa8484fb64ece1a0")throw Error("Changed prior twelfth held");for(const r of twelfth)reserve(r.lang,r.prior);
const held={
 en:{price:["What total would your cashier expect me to settle","I am checking the funds I need to have available","Could you outline my expected payment at reception","Would you give me a rough idea of my personal expenditure"],service_request:["Is it possible for me to request a meeting with the practitioner","I would appreciate a chance to have the clinician evaluate me","Could you help me obtain a place in the clinician's diary","I would like reception to assist me in obtaining an assessment"],unknown:["The speaker in the recording was asking the receptionist for a fee","That was a conversation I listened to rather than a request from me","I am reading out another person's instructions to the desk","I only wanted to check whether the words were translated correctly","I was discussing the possibility but do not want anything arranged","Those sentences were quoted as part of a language lesson"]},
 es:{price:["Qué total tendría que liquidar en la caja","Estoy comprobando los fondos que debo tener disponibles","Podría indicar mi pago previsto en recepción","Me daría una idea aproximada de mi desembolso personal"],service_request:["Es posible que solicite una reunión con el profesional","Agradecería una ocasión para que el clínico me valore","Podría ayudarme a obtener un lugar en la agenda del profesional","Quisiera que recepción me ayude a obtener una valoración"],unknown:["La voz de la grabación preguntaba a recepción por una tarifa","Era una conversación que escuché y no una solicitud mía","Estoy leyendo las instrucciones de otra persona a recepción","Solo quería comprobar si las palabras estaban bien traducidas","Hablaba de la posibilidad pero no deseo que se tramite nada","Esas frases se citaron como parte de una clase de idiomas"]}};
const aliases=serviceAliases(JSON.parse(readFileSync(new URL("./guided-phrases.json",import.meta.url),"utf8")));
const heldRows=[],heldFamilies=[];
for(const l of ["en","es"])for(const [label,texts] of Object.entries(held[l]))for(const prior of texts){
 if(!fresh(l,prior))throw Error("New authored held family overlaps "+l);
 reserve(l,prior);heldFamilies.push({lang:l,label,prior});
 for(const [service,names] of Object.entries(aliases[l])){
  if(label==="unknown"){for(const context of ["price","service"])heldRows.push({lang:l,prior,text:names[0],context,age:0,labels:["unknown"],service:null});continue}
  const context=label==="price"?"price":"service";
  for(const text of [names[0],(l==="en"?"i mean ":"me refiero a ")+names[0]])heldRows.push({lang:l,prior,text,context,age:0,labels:[label],service});
  heldRows.push({lang:l,prior,text:names[0],context:context==="price"?"service":"price",age:0,labels:["unknown"],service:null});
  heldRows.push({lang:l,prior,text:names[0],context,age:2,labels:["unknown"],service:null});
  heldRows.push({lang:l,prior,text:(l==="en"?"not ":"no ")+names[0],context,age:0,labels:["unknown"],service:null});
 }
}
const stems={"en":{"price":[["Can you give me the anticipated total for","The quoted recording gave an anticipated total for"],["I'd appreciate an indication of the charge for","I'm reading a transcript indicating the charge for"],["How much should I expect to spend on","A language exercise asks how much someone would spend on"],["Please indicate the sum payable for","The sample dialogue mentions the sum payable for"],["I'd like the desk to explain the amount for","I copied a sentence explaining the amount for"],["Would you help me budget for","The speaker was explaining how to budget for"],["May I ask what the payment would be for","These are quoted words about a payment for"],["Could I obtain a rough costing for","A translation exercise contains a rough costing for"]],"service_request":[["May I get reception to help arrange a visit about","The recorded dialogue talks about arranging a visit about"],["Could I request time with the clinician concerning","I'm reading another person's request for time concerning"],["I'd appreciate an appointment to discuss","A language exercise mentions an appointment to discuss"],["Please help me secure an assessment related to","The sample transcript refers to an assessment related to"],["Can I obtain a consultation about","I copied words requesting a consultation about"],["Would the desk assist me in planning a visit for","The speaker described planning a visit for"],["Could someone help me request an assessment of","These are quoted instructions to request an assessment of"],["May I organize a clinician meeting concerning","A translation exercise mentions a meeting concerning"]]},"es":{"price":[["Puede darme el total previsto de","La grabación citada indicaba el total previsto de"],["Agradecería una indicación del cobro por","Estoy leyendo una transcripción del cobro por"],["Cuánto debería esperar gastar en","Un ejercicio de idiomas pregunta cuánto gastaría alguien en"],["Indique por favor la suma pagadera por","El diálogo de ejemplo menciona la suma pagadera por"],["Quisiera que recepción explique el importe de","Copié una frase que explica el importe de"],["Me ayudaría a calcular un presupuesto para","La voz explicaba cómo calcular un presupuesto para"],["Puedo preguntar cuánto sería el pago por","Son palabras citadas acerca de un pago por"],["Podría obtener un cálculo aproximado de","Un ejercicio de traducción contiene un cálculo aproximado de"]],"service_request":[["Puede recepción ayudarme a concertar una visita sobre","El diálogo grabado habla de concertar una visita sobre"],["Podría pedir un momento con el clínico respecto a","Leo la petición ajena de un momento respecto a"],["Agradecería una cita para conversar acerca de","Un ejercicio de idiomas menciona una cita acerca de"],["Ayúdeme a conseguir una valoración relacionada con","La transcripción de ejemplo menciona una valoración relacionada con"],["Puedo obtener una consulta acerca de","Copié palabras que piden una consulta acerca de"],["Recepción me ayudaría a planificar una visita para","La voz describió la planificación de una visita para"],["Podrían ayudarme a solicitar una valoración de","Son instrucciones citadas para solicitar una valoración de"],["Puedo organizar una reunión clínica respecto a","Un ejercicio de traducción menciona una reunión respecto a"]]}};
const topics={"en":["this particular option","the care I mentioned","the selected procedure","the treatment just discussed"],"es":["esta opción concreta","la atención mencionada","el procedimiento elegido","el tratamiento comentado"]};
const newRows=[],newPairs=[];
for(const l of ["en","es"])for(const [intent,st] of Object.entries(stems[l]))for(const [yes,no] of st)for(const suffix of topics[l]){
 const p=yes+" "+suffix,n=no+" "+suffix;
 if(!fresh(l,p)||!fresh(l,n)||textKey(l,p)===textKey(l,n)||sig(l,p)===sig(l,n)||osig(l,p)===osig(l,n))continue;
 const positive=rows.length+newRows.length;
 for(const [text,label] of [[p,intent],[n,"unknown"]]){
  reserve(l,text);newRows.push({lang:l,text,labels:[label],ids:encode(l,conceptText(l,text)).map(x=>x[0]),orderIds:orderVector(l,text).map(x=>x[0])});
 }
 newPairs.push({lang:l,intent,positive,negative:positive+1});
}
for(const l of ["en","es"])for(const intent of ["price","service_request"])if(newPairs.filter(r=>r.lang===l&&r.intent===intent).length<16)throw Error("Insufficient new disjoint request pairs");
const all=[...rows,...newRows],allPairs=[...pairs,...newPairs];
mkdirSync(out,{recursive:false});
for(const [n,x] of [["train.json",all],["pairs.json",allPairs],["thirteenth-held.json",heldRows],["held-families.json",heldFamilies]])writeFileSync(join(out,n),JSON.stringify(x));
const report={synthetic:true,schema:"oa-context-ordered-hard-replay-v5",canExecute:false,baseWeightsSha256:BASE,parentOrderWeightsSha256:model.weightsSha256,parentOrderOptimizerSha256:model.optimizerSha256,parentTrainSha256:old.trainSha256,trainSha256:hash(all),pairsSha256:hash(allPairs),thirteenthHeldSha256:hash(heldRows),heldFamiliesSha256:hash(heldFamilies),trainRows:all.length,replayRows:rows.length,distinctNewRows:newRows.length,newPairs:newPairs.length,oldPairs:pairs.length,heldRows:heldRows.length,heldFamilies:heldFamilies.length,labels:old.labels};
writeFileSync(join(out,"manifest.json"),JSON.stringify(report));console.log("OA_CONTEXT_HARD_REPLAY_DATA "+JSON.stringify(report));
