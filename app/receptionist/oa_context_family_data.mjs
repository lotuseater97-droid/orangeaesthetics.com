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
const [flag,v9data,orderData,prior,out]=process.argv.slice(2);
if(flag!=="--synthetic"||!out)throw Error("Explicit synthetic paths required");
const read=(p,n)=>JSON.parse(readFileSync(join(p,n),"utf8")),hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const old=read(orderData,"manifest.json"),m=read(v9data,"manifest.json"),rows=read(orderData,"train.json"),pairs=read(orderData,"pairs.json"),model=read(prior,"model.json");loadOrder(model);
if(old.trainSha256!=="7092746bb7e9b4256f35e181e3f9e7e78f1cd95d936d4b1bae3fc9ea931179b1"||hash(rows)!==old.trainSha256||rows.length!==22296||hash(pairs)!==old.pairsSha256||old.pairsSha256!=="8f2c307d680619b5ddeec202b1456511db96a61654d5010d4027425575df81c2"||model.weightsSha256!=="4e60856b0b757e439f68b93d1612cc94b9e69d907c58d63a3a95a15d0368ad0e"||model.optimizerSha256!=="bbbd35cb0200feed1ea385ffce833dd69bdb8b64307427483a3ad6c8e4ffaace"||m.trainSha256!=="543fb760edd2feb19609eb2fa3579a7182e8dfc4009d2e2a592129d91133086d")throw Error("Changed retained contextual lineage");
const splitNames=[["dev","devSha256"],["fresh","freshSha256"],["novel","novelSha256"],["regional","regionalSha256"],...["next","third","fourth","fifth","sixth","seventh","eighth","ninth"].map(k=>[k+"-held",k+"HeldSha256"])];
const seenText=new Set(),seenSig=new Set(),seenOrder=new Set();
const textKey=(l,t)=>l+":"+normalize(t),sig=(l,t)=>l+":"+encode(l,conceptText(l,t)).map(x=>x[0]).join(","),osig=(l,t)=>l+":"+orderVector(l,t).map(x=>x[0]).join(",");
const reserve=(l,t)=>{seenText.add(textKey(l,t));seenSig.add(sig(l,t));seenOrder.add(osig(l,t))};
const fresh=(l,t)=>t.length<=100&&normalize(t)&&!seenText.has(textKey(l,t))&&!seenSig.has(sig(l,t))&&!seenOrder.has(osig(l,t))&&explicitServices(l,t).length===0;
for(const r of rows)reserve(r.lang,r.text);
for(const [n,pin] of splitNames){const a=read(v9data,n+".json");if(hash(a)!==m[pin])throw Error("Changed held split "+n);for(const r of a)reserve(r.lang,r.prior)}
for(const r of guardRows)reserve(r.lang,r.prior);
const held={
 en:{price:["I'd appreciate a figure for what I'd owe before choosing","Could the receptionist work out the likely financial commitment","What would be deducted from my account for one treatment","I am comparing expenses and need your quoted figure"],service_request:["Could the front desk put my name down to come in","I would appreciate help securing a slot to be examined","Please see whether somebody can fit me into the diary","Would reception coordinate a time for me to attend"],unknown:["I copied the words from an estimate to show a friend","It was only a hypothetical request for a visit","I don't wish to proceed with arranging anything today","I was describing the fee a different office quoted","I need directions as well as somebody to arrange a visit","That question about money was not meant for your office"]},
 es:{price:["Agradecería saber qué suma tendría que abonar antes de decidir","Podría recepción calcular el compromiso económico habitual","Qué me descontarían de la cuenta por una sesión","Estoy comparando gastos y necesito una cifra orientativa"],service_request:["Podría recepción apuntarme para que me valoren en persona","Agradecería ayuda para conseguir un hueco en la agenda","Por favor vea si alguien puede hacerme un espacio","Quisiera que recepción coordine mi asistencia a la clínica"],unknown:["Copié las palabras de un presupuesto para mostrárselas a alguien","Era solo una petición hipotética de consulta","No deseo continuar con la organización de nada hoy","Describía el cobro que me indicó otra clínica","Necesito la ubicación además de concertar una consulta","Aquella pregunta económica no era para su centro"]}};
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
 ["I need to establish the amount payable for","I am merely repeating the amount payable for"],
 ["Could you inform me of the financial outlay for","Could you avoid informing me of the financial outlay for"],
 ["Please let me check the expenditure involved in","I am not seeking to check the expenditure involved in"],
 ["I'd like reception to calculate the likely total for","My colleague asked reception to calculate the likely total for"],
 ["Can I get a written estimate concerning","I was discussing a written estimate concerning"],
 ["Could someone indicate the customary fee for","No one should indicate the customary fee for"],
 ["I need to find out what you would bill me for","I was not asking what you would bill me for"],
 ["Tell me the estimated charge associated with","I read the estimated charge associated with"]],
 service_request:[
 ["Could someone assist with getting me on the schedule for","I heard someone ask about getting me on the schedule for"],
 ["Please arrange for the office to see me about","Please don't arrange for the office to see me about"],
 ["I would appreciate help setting a time to discuss","I would not appreciate help setting a time to discuss"],
 ["I wish to put my name forward for an assessment of","Someone said they wish to put a name forward for an assessment of"],
 ["Help me find an opening for an appointment about","Don't help me find an opening for an appointment about"],
 ["Please let me submit a consultation request for","I am quoting a consultation request for"],
 ["I want assistance obtaining a place in the schedule for","I no longer want assistance obtaining a place in the schedule for"],
 ["Can reception arrange for me to attend regarding","I was asking whether another office can arrange attendance regarding"]]},
 es:{price:[
 ["Necesito establecer la cantidad que se abona por","Solo estoy repitiendo la cantidad que se abona por"],
 ["Podría informarme del desembolso previsto para","No necesito que me informe del desembolso previsto para"],
 ["Permítame averiguar el gasto que supone","No deseo averiguar el gasto que supone"],
 ["Quisiera que recepción calcule el total aproximado de","Un compañero pidió a recepción calcular el total aproximado de"],
 ["Puedo obtener una estimación por escrito acerca de","Estaba comentando una estimación por escrito acerca de"],
 ["Podría alguien indicarme la tarifa corriente de","Que nadie me indique la tarifa corriente de"],
 ["Necesito saber qué me facturarían por","No estaba preguntando qué me facturarían por"],
 ["Dígame el importe estimado relacionado con","Leí el importe estimado relacionado con"]],
 service_request:[
 ["Podría ayudarme a entrar en la agenda para","Oí pedir ayuda para entrar en la agenda para"],
 ["Organice por favor que me atiendan por","No organice por favor que me atiendan por"],
 ["Agradecería ayuda para fijar un momento para hablar de","No agradecería ayuda para fijar un momento para hablar de"],
 ["Quiero presentar mi nombre para una valoración de","Alguien dijo que quería presentar su nombre para una valoración de"],
 ["Ayúdeme a encontrar un espacio para una consulta de","No me ayude a encontrar un espacio para una consulta de"],
 ["Permítame presentar una solicitud de consulta para","Estoy citando una solicitud de consulta para"],
 ["Quiero ayuda para conseguir sitio en la agenda para","Ya no quiero ayuda para conseguir sitio en la agenda para"],
 ["Puede recepción coordinar que acuda por","Preguntaba si otra clínica puede coordinar que acuda por"]]}};
const topics={en:["the procedure under discussion","an option I'm considering","a possible treatment","the item on your service menu"],es:["el procedimiento del que hablamos","una opción que estoy considerando","un posible procedimiento","el servicio que tengo en mente"]};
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
for(const [n,x] of [["train.json",all],["pairs.json",allPairs],["tenth-held.json",heldRows],["held-families.json",heldFamilies]])writeFileSync(join(out,n),JSON.stringify(x));
const report={synthetic:true,schema:"oa-context-ordered-family-v2",canExecute:false,baseWeightsSha256:BASE,parentOrderWeightsSha256:model.weightsSha256,parentOrderOptimizerSha256:model.optimizerSha256,parentTrainSha256:old.trainSha256,trainSha256:hash(all),pairsSha256:hash(allPairs),tenthHeldSha256:hash(heldRows),heldFamiliesSha256:hash(heldFamilies),trainRows:all.length,replayRows:rows.length,distinctNewRows:newRows.length,newPairs:newPairs.length,oldPairs:pairs.length,heldRows:heldRows.length,heldFamilies:heldFamilies.length,labels:old.labels};
writeFileSync(join(out,"manifest.json"),JSON.stringify(report));console.log("OA_CONTEXT_FAMILY_DATA "+JSON.stringify(report));
