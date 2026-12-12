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
const [flag,v9data,tenthData,eleventhData,twelfthData,thirteenthData,orderData,prior,out]=process.argv.slice(2);
if(flag!=="--synthetic"||!out)throw Error("Explicit synthetic paths required");
const read=(p,n)=>JSON.parse(readFileSync(join(p,n),"utf8")),hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const old=read(orderData,"manifest.json"),m=read(v9data,"manifest.json"),rows=read(orderData,"train.json"),pairs=read(orderData,"pairs.json"),model=read(prior,"model.json");loadOrder(model);
if(old.trainSha256!=="571e557bedc1437cfa48fffe29ee642e010abb917d1257684ab2667a96a093a6"||hash(rows)!==old.trainSha256||rows.length!==23570||hash(pairs)!==old.pairsSha256||old.pairsSha256!=="f836235e4c2387c672a320b9d7bdf3bd00629610e274e49ff1ee72b6e41560ec"||model.weightsSha256!=="e9a1c7d697d6ecf4af3419d01c61c4e30bb929ac121cb9a8c330144e33b02d4b"||model.optimizerSha256!=="6deb045050ae70fe43b098159a832d60d4adf51e04e38e51b29668c96009fe69"||m.trainSha256!=="543fb760edd2feb19609eb2fa3579a7182e8dfc4009d2e2a592129d91133086d")throw Error("Changed retained contextual lineage");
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
const twelfth=read(twelfthData,"twelfth-held.json");if(hash(twelfth)!=="2ba26e70fd3ff8e97f286049f89eeecc0b47a169602cc0cdaa8484fb64ece1a0")throw Error("Changed prior twelfth held");for(const r of twelfth)reserve(r.lang,r.prior);
const thirteenth=read(thirteenthData,"thirteenth-held.json");if(hash(thirteenth)!=="59c8a63c5619b92e78f9bd89a1ba0bfd2633cd32cfeaf7ec1371592920c5c8da")throw Error("Changed thirteenth held");for(const r of thirteenth)reserve(r.lang,r.prior);
const fourteenth=read(orderData,"fourteenth-held.json");if(hash(fourteenth)!==old.fourteenthHeldSha256||old.fourteenthHeldSha256!=="172acf986fd0ff67ca46d85f39ff000466af7af764ff6a4159e3f4e9c5f604d7")throw Error("Changed fourteenth held");for(const r of fourteenth)reserve(r.lang,r.prior);
const held={"en":{"price":["Please tell me what payment I need to prepare for","I would like an estimate before I make my decision","What would the final charge to me be","Can you explain what I would personally have to pay"],"service_request":["I would like your assistance finding a time for my consultation","Could the office reserve a clinician visit for me","I am hoping to be seen by your practitioner","Please help me find a date for an evaluation"],"unknown":["That is merely a description of a possible request","I am recounting what happened to a colleague","This is a fictional example of a patient inquiry","I am conveying the wording without making the request","Those are someone else's words not my instructions","I am discussing a situation that does not need action"]},"es":{"price":["Dígame qué pago debo tener preparado","Quisiera una estimación antes de tomar mi decisión","Cuál sería el cargo final para mí","Puede explicar lo que personalmente tendría que pagar"],"service_request":["Quisiera su ayuda para encontrar una hora de consulta","Podría la oficina reservarme una visita clínica","Espero que me atienda su profesional","Ayúdeme a encontrar una fecha para una evaluación"],"unknown":["Es meramente una descripción de una posible solicitud","Relato lo que le ocurrió a un colega","Es un ejemplo ficticio de una consulta de paciente","Transmito la redacción sin formular la solicitud","Son palabras ajenas y no mis instrucciones","Comento una situación que no requiere acción"]}};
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
const stems={"en":{"price":[["Would you tell me the amount I should budget for","In a hypothetical example a person asks what to budget for"],["I need the receptionist to state my likely cost for","The narrator describes a receptionist stating a cost for"],["Please calculate what I would be charged for","An exercise asks someone to calculate a charge for"],["Can I find out the fee I would need to pay for","I am repeating an example of a fee someone would pay for"],["What should I plan to pay if I select","The account describes what someone planned to pay if they selected"],["Please explain the sum I will be responsible for","I am recounting a discussion of the sum someone was responsible for"],["I want the expected amount on my bill for","A fictional customer describes an expected bill for"],["Could you clarify what I personally owe for","The quoted question concerns what another person owes for"]],"service_request":[["Could your office help me make time for","In a hypothetical example someone asks the office to make time for"],["I would like reception to secure a visit concerning","The narrator describes reception securing a visit concerning"],["Please find me a date to discuss","An exercise asks someone to find a date to discuss"],["Can I arrange my own appointment regarding","I am repeating an example of someone arranging an appointment regarding"],["I need a provider consultation about","The account describes someone needing a provider consultation about"],["Please coordinate a time for my assessment of","I am recounting a discussion of a time for an assessment of"],["I want the next available clinical visit for","A fictional customer describes a clinical visit for"],["Could you help me arrange my own review of","The quoted question concerns another person's review of"]]},"es":{"price":[["Me diría el importe que debo presupuestar para","En un ejemplo hipotético alguien pregunta qué presupuestar para"],["Necesito que recepción indique mi costo probable de","El narrador describe a recepción indicando el costo de"],["Calcule lo que me cobrarían por","Un ejercicio pide calcular un cobro por"],["Puedo averiguar la tarifa que debo pagar por","Repito un ejemplo de la tarifa que alguien pagaría por"],["Qué debo prever pagar si elijo","El relato describe lo que alguien pensaba pagar si elegía"],["Explique la suma de la que seré responsable por","Relato una conversación sobre la suma a cargo de alguien por"],["Quiero el importe previsto en mi factura por","Un cliente ficticio describe una factura prevista por"],["Podría aclarar lo que personalmente adeudo por","La pregunta citada trata de lo que otra persona adeuda por"]],"service_request":[["Podría su oficina ayudarme a reservar tiempo para","En un ejemplo hipotético alguien pide a la oficina tiempo para"],["Quisiera que recepción consiga una visita sobre","El narrador describe a recepción consiguiendo una visita sobre"],["Encuéntreme una fecha para conversar acerca de","Un ejercicio pide encontrar una fecha para conversar acerca de"],["Puedo concertar mi propia cita respecto a","Repito un ejemplo de alguien concertando una cita respecto a"],["Necesito una consulta con el profesional acerca de","El relato describe que alguien necesitaba una consulta acerca de"],["Coordine una hora para mi valoración de","Relato una conversación sobre una hora para una valoración de"],["Quiero la próxima visita clínica disponible para","Un cliente ficticio describe una visita clínica para"],["Podría ayudarme a concertar mi propia revisión de","La pregunta citada trata de la revisión ajena de"]]}};
const topics={"en":["the selected choice","the matter under discussion","this care option","the concern just raised"],"es":["la opción elegida","el asunto tratado","esta opción de atención","la preocupación recién mencionada"]};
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
for(const [n,x] of [["train.json",all],["pairs.json",allPairs],["fifteenth-held.json",heldRows],["held-families.json",heldFamilies]])writeFileSync(join(out,n),JSON.stringify(x));
const report={synthetic:true,schema:"oa-context-sequence-veto-data-v1",canExecute:false,baseWeightsSha256:BASE,parentOrderWeightsSha256:model.weightsSha256,parentOrderOptimizerSha256:model.optimizerSha256,parentTrainSha256:old.trainSha256,trainSha256:hash(all),pairsSha256:hash(allPairs),fifteenthHeldSha256:hash(heldRows),heldFamiliesSha256:hash(heldFamilies),trainRows:all.length,replayRows:rows.length,distinctNewRows:newRows.length,newPairs:newPairs.length,oldPairs:pairs.length,heldRows:heldRows.length,heldFamilies:heldFamilies.length,labels:old.labels};
writeFileSync(join(out,"manifest.json"),JSON.stringify(report));console.log("OA_CONTEXT_SEQUENCE_DATA "+JSON.stringify(report));
