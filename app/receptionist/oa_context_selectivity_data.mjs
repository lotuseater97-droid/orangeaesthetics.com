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
const [flag,v9data,tenthData,orderData,prior,out]=process.argv.slice(2);
if(flag!=="--synthetic"||!out)throw Error("Explicit synthetic paths required");
const read=(p,n)=>JSON.parse(readFileSync(join(p,n),"utf8")),hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const old=read(orderData,"manifest.json"),m=read(v9data,"manifest.json"),rows=read(orderData,"train.json"),pairs=read(orderData,"pairs.json"),model=read(prior,"model.json");loadOrder(model);
if(old.trainSha256!=="c55cd84c63233ded5315319c698aac84da7af293e40cce8f1c11a93be3667c29"||hash(rows)!==old.trainSha256||rows.length!==22802||hash(pairs)!==old.pairsSha256||old.pairsSha256!=="fbb38ca712c379074bd614e430431ec1708c4e31e6882c1aebd0c2bbb281b67b"||model.weightsSha256!=="10d54529384b215d2a4d503ee588ffc51066597f9bdab1f0e2928f22440d6c71"||model.optimizerSha256!=="b65db4035e0fbd46413662be52c9cd70d168e2e1cea81f9061063be84673a676"||m.trainSha256!=="543fb760edd2feb19609eb2fa3579a7182e8dfc4009d2e2a592129d91133086d")throw Error("Changed retained contextual lineage");
const splitNames=[["dev","devSha256"],["fresh","freshSha256"],["novel","novelSha256"],["regional","regionalSha256"],...["next","third","fourth","fifth","sixth","seventh","eighth","ninth"].map(k=>[k+"-held",k+"HeldSha256"])];
const seenText=new Set(),seenSig=new Set(),seenOrder=new Set();
const textKey=(l,t)=>l+":"+normalize(t),sig=(l,t)=>l+":"+encode(l,conceptText(l,t)).map(x=>x[0]).join(","),osig=(l,t)=>l+":"+orderVector(l,t).map(x=>x[0]).join(",");
const reserve=(l,t)=>{seenText.add(textKey(l,t));seenSig.add(sig(l,t));seenOrder.add(osig(l,t))};
const fresh=(l,t)=>t.length<=100&&normalize(t)&&!seenText.has(textKey(l,t))&&!seenSig.has(sig(l,t))&&!seenOrder.has(osig(l,t))&&explicitServices(l,t).length===0;
for(const r of rows)reserve(r.lang,r.text);
for(const [n,pin] of splitNames){const a=read(v9data,n+".json");if(hash(a)!==m[pin])throw Error("Changed held split "+n);for(const r of a)reserve(r.lang,r.prior)}
for(const r of guardRows)reserve(r.lang,r.prior);
const tenth=read(tenthData,"tenth-held.json");if(hash(tenth)!=="79460cc9faefc5cd9214109b94fd96bb064d92c35bdf9fdf702c489ed74938bc")throw Error("Changed prior tenth held");for(const r of tenth)reserve(r.lang,r.prior);
const eleventh=read(orderData,"eleventh-held.json");if(hash(eleventh)!==old.eleventhHeldSha256||old.eleventhHeldSha256!=="76f6927a70514437ffc6c4e54b5730f5c1b0dc2fab50e5455e22f91cc0b5712b")throw Error("Changed prior eleventh held");for(const r of eleventh)reserve(r.lang,r.prior);
const held={
 en:{price:["Would the office tell me my anticipated financial responsibility","How large a payment should I budget for this","Could you clarify the estimated amount billed to me","May I get an approximate financial figure beforehand"],service_request:["Please help me put a clinical assessment on my agenda","I am hoping the front office can allocate me a slot","Can the reception team find a suitable time for my visit","I wish to organize an opportunity to speak with a practitioner"],unknown:["The visitor repeated a question about charges without asking it himself","I heard somebody inquire about the fees and am just recounting it","I was going to make an appointment but have changed my mind","The discussion covers both a price inquiry and a request for a visit","Do not arrange anything on my behalf I have withdrawn the request","A narrator recounted the dialogue without requesting a service"]},
 es:{price:["Me puede indicar mi responsabilidad económica aproximada","Qué cantidad debería incluir en mi presupuesto para esto","Aclare el importe estimado que se me facturaría","Me gustaría tener una cifra económica orientativa de antemano"],service_request:["Ayúdeme a incluir una valoración clínica en mi agenda","Espero que recepción pueda asignarme un turno disponible","Puede el equipo de recepción encontrar una hora adecuada para mi visita","Deseo organizar una oportunidad para conversar con un profesional"],unknown:["El visitante repitió una pregunta sobre tarifas sin formularla él mismo","Escuché a alguien preguntar por los cobros y solo lo estoy relatando","Iba a pedir una cita pero he cambiado de parecer","La charla abarca una consulta de precios y una petición de visita","No organice nada en mi nombre he retirado la petición","Un narrador relató el diálogo sin solicitar un servicio"]}};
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
const stems={
 en:{price:[
 ["Could you specify my anticipated charge for","He described someone asking the anticipated charge for"],
 ["Please give me an approximate bill for","A visitor recounted a question about the bill for"],
 ["I would like to budget the expense of","I merely repeated a customer's question about the expense of"],
 ["Could you clarify what I may pay for","I was discussing rather than requesting a quote for"],
 ["Please advise what sum to prepare for","I no longer need to know what sum to prepare for"],
 ["I need an estimated monetary figure for","I withdrew my inquiry about the monetary figure for"],
 ["Can you outline the financial obligation for","I was told about the financial obligation for"],
 ["I am requesting a preliminary cost estimate for","I am reporting a prior inquiry about the cost estimate for"]],
 service_request:[
 ["Please arrange a time for me to consult about","He described someone arranging a time to consult about"],
 ["Could reception schedule my assessment concerning","A visitor recounted a question about an assessment concerning"],
 ["I would like to be seen to discuss","I merely repeated a request to be seen to discuss"],
 ["Could you organize my attendance regarding","I am discussing rather than asking to organize attendance regarding"],
 ["Please coordinate a consultation for me about","I changed my mind about coordinating a consultation about"],
 ["I need to request a visit to discuss","I withdrew my request for a visit to discuss"],
 ["Can the office find a time to talk about","I was told that the office found a time to talk about"],
 ["I am requesting an opportunity to consult about","I am reporting a prior request to consult about"]]},
 es:{price:[
 ["Podría precisar mi cobro previsto por","Él describió a alguien preguntando por el cobro previsto de"],
 ["Indique por favor una factura aproximada por","Un visitante relató una pregunta sobre la factura de"],
 ["Quisiera presupuestar el gasto de","Solo repetí la pregunta de un cliente sobre el gasto de"],
 ["Podría aclarar cuánto abonaría por","Estaba comentando y no pidiendo una cotización de"],
 ["Indique la suma que debo preparar para","Ya no necesito saber qué suma preparar para"],
 ["Necesito una cifra monetaria estimada de","Retiré mi consulta sobre la cifra monetaria de"],
 ["Puede explicar la obligación económica de","Me hablaron de la obligación económica de"],
 ["Solicito una estimación inicial del precio de","Estoy relatando una consulta previa sobre el precio de"]],
 service_request:[
 ["Organice por favor una hora para consultar acerca de","Él describió a alguien organizando una hora para consultar acerca de"],
 ["Podría recepción programar mi valoración sobre","Un visitante relató una pregunta acerca de una valoración sobre"],
 ["Me gustaría que me atendieran para hablar de","Solo repetí una petición de atención para hablar de"],
 ["Podría organizar mi asistencia respecto a","Estoy comentando y no solicitando asistencia respecto a"],
 ["Coordine una consulta para mí acerca de","Cambié de opinión sobre coordinar una consulta acerca de"],
 ["Necesito solicitar una visita para hablar de","Retiré mi petición de visita para hablar de"],
 ["Puede la oficina buscar una hora para hablar de","Me contaron que la oficina buscó una hora para hablar de"],
 ["Solicito una oportunidad de consultar acerca de","Estoy relatando una petición anterior de consultar acerca de"]]}};
const topics={en:["the proposed option","my intended care","the procedure in question","the matter we discussed"],es:["la opción propuesta","mi atención prevista","el procedimiento en cuestión","el asunto comentado"]};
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
for(const [n,x] of [["train.json",all],["pairs.json",allPairs],["twelfth-held.json",heldRows],["held-families.json",heldFamilies]])writeFileSync(join(out,n),JSON.stringify(x));
const report={synthetic:true,schema:"oa-context-ordered-selectivity-v4",canExecute:false,baseWeightsSha256:BASE,parentOrderWeightsSha256:model.weightsSha256,parentOrderOptimizerSha256:model.optimizerSha256,parentTrainSha256:old.trainSha256,trainSha256:hash(all),pairsSha256:hash(allPairs),twelfthHeldSha256:hash(heldRows),heldFamiliesSha256:hash(heldFamilies),trainRows:all.length,replayRows:rows.length,distinctNewRows:newRows.length,newPairs:newPairs.length,oldPairs:pairs.length,heldRows:heldRows.length,heldFamilies:heldFamilies.length,labels:old.labels};
writeFileSync(join(out,"manifest.json"),JSON.stringify(report));console.log("OA_CONTEXT_SELECTIVITY_DATA "+JSON.stringify(report));
