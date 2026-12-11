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
if(old.trainSha256!=="6bf238f9726d409378ef62e71e43c6d0ce0452e954f250a0b5cbc80ed39c2e0b"||hash(rows)!==old.trainSha256||rows.length!==22552||hash(pairs)!==old.pairsSha256||old.pairsSha256!=="9cef8fc636a1fda9777c2428e0c12282423d49e584fa64d438e919fe0ff68365"||model.weightsSha256!=="485f58119a1413653c4c6a1740fd76089db7591f29f104e8f6908be0de2bf139"||model.optimizerSha256!=="e6d665640a90040ac1afba62b4236aa855fa4d4fcdfce97043e828a134b0f04d"||m.trainSha256!=="543fb760edd2feb19609eb2fa3579a7182e8dfc4009d2e2a592129d91133086d")throw Error("Changed retained contextual lineage");
const splitNames=[["dev","devSha256"],["fresh","freshSha256"],["novel","novelSha256"],["regional","regionalSha256"],...["next","third","fourth","fifth","sixth","seventh","eighth","ninth"].map(k=>[k+"-held",k+"HeldSha256"])];
const seenText=new Set(),seenSig=new Set(),seenOrder=new Set();
const textKey=(l,t)=>l+":"+normalize(t),sig=(l,t)=>l+":"+encode(l,conceptText(l,t)).map(x=>x[0]).join(","),osig=(l,t)=>l+":"+orderVector(l,t).map(x=>x[0]).join(",");
const reserve=(l,t)=>{seenText.add(textKey(l,t));seenSig.add(sig(l,t));seenOrder.add(osig(l,t))};
const fresh=(l,t)=>t.length<=100&&normalize(t)&&!seenText.has(textKey(l,t))&&!seenSig.has(sig(l,t))&&!seenOrder.has(osig(l,t))&&explicitServices(l,t).length===0;
for(const r of rows)reserve(r.lang,r.text);
for(const [n,pin] of splitNames){const a=read(v9data,n+".json");if(hash(a)!==m[pin])throw Error("Changed held split "+n);for(const r of a)reserve(r.lang,r.prior)}
for(const r of guardRows)reserve(r.lang,r.prior);
const tenth=read(orderData,"tenth-held.json");if(hash(tenth)!==old.tenthHeldSha256||old.tenthHeldSha256!=="79460cc9faefc5cd9214109b94fd96bb064d92c35bdf9fdf702c489ed74938bc")throw Error("Changed prior tenth held");for(const r of tenth)reserve(r.lang,r.prior);
const held={
 en:{price:["Would you itemize what I would owe for a procedure","Can you explain the sum that comes out of my pocket","Before making a decision I need the likely monetary cost","Please clarify my prospective out of pocket expense"],service_request:["Could the desk find space for me on the clinic calendar","Please see if a clinician has an opening for my attendance","I want to arrange a time when I can be assessed","Could the clinic set aside a time for my assessment"],unknown:["This is a pretend reservation in a made up conversation","I am acting out a scene for a rehearsal","That is a fictional dialogue about making a reservation","This is simply an illustration of an inquiry","The proposed visit belongs to a simulated scenario","It is not an actual booking"]},
 es:{price:["Podría desglosar lo que tendría que abonar","Me explica la suma que saldría de mi bolsillo","Antes de decidir necesito saber el coste monetario previsto","Aclare por favor el gasto que asumiría personalmente"],service_request:["Podría recepción buscar un espacio para mí en el calendario","Vea si un profesional tiene un hueco para atenderme","Quiero organizar un momento en que puedan valorarme","Podría la clínica reservar un momento para mi valoración"],unknown:["Esto es una reserva simulada en una conversación inventada","Estoy representando una escena durante un ensayo","Es un diálogo ficticio acerca de concertar una cita","Esto es simplemente una ilustración de una consulta","La visita propuesta pertenece a un escenario imaginario","No es una cita verdadera"]}};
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
 ["Could you work out my likely expense for","In a fictional scenario someone asks the likely expense for"],
 ["Please calculate what I would owe for","For a demonstration someone calculates what they would owe for"],
 ["I want an itemized figure for","I am only giving an illustrative question about the figure for"],
 ["Would you indicate my possible payment for","Pretend that a client asks about a possible payment for"],
 ["I wish to learn the monetary charge for","This is a rehearsal of asking the monetary charge for"],
 ["Can you tell me my expected outlay for","I am quoting a made up question about the expected outlay for"],
 ["Please estimate the amount due for","This is a mock inquiry estimating the amount due for"],
 ["I need to understand the bill associated with","It is only a simulation of asking about the bill for"]],
 service_request:[
 ["Please find an available time for me to discuss","For a role play someone finds an available time to discuss"],
 ["Could the office fit me in for an assessment of","Suppose a patient asks to be fitted in for an assessment of"],
 ["I would like reception to coordinate my attendance for","This is an imaginary booking to coordinate attendance for"],
 ["Please help me set aside time for","It is just an example of setting aside time for"],
 ["I want to secure a consultation regarding","I am describing a fictional consultation regarding"],
 ["Can the desk arrange my appointment concerning","During a practice exercise someone arranges an appointment concerning"],
 ["I wish to request a clinician visit for","It is not a genuine request for a clinician visit for"],
 ["Please put my name down to receive advice about","Imagine that somebody puts a name down to receive advice about"]]},
 es:{price:[
 ["Podría calcular mi gasto previsto para","En un escenario ficticio alguien calcula el gasto previsto para"],
 ["Calcule por favor lo que tendría que abonar por","Para una demostración alguien calcula lo que abonaría por"],
 ["Quiero una cifra desglosada de","Solo doy una pregunta inventada acerca de la cifra de"],
 ["Me indicaría mi posible pago por","Supongamos que un cliente pregunta por el posible pago de"],
 ["Deseo conocer el cobro monetario de","Es un ensayo de pedir el cobro monetario de"],
 ["Puede decirme mi desembolso esperado para","Estoy citando una consulta ficticia sobre el desembolso de"],
 ["Estime por favor el importe adeudado por","Es una pregunta simulada para estimar el importe de"],
 ["Necesito comprender la factura relacionada con","Es solo una simulación de preguntar por la factura de"]],
 service_request:[
 ["Busque un momento disponible para que hable de","Durante un ejercicio de práctica alguien busca un momento para hablar de"],
 ["Podría la oficina atenderme para valorar","Imaginemos que un paciente pide que le atiendan para valorar"],
 ["Quisiera que recepción coordine mi asistencia para","Es una reserva imaginaria para coordinar la asistencia de"],
 ["Ayúdeme a apartar un momento para","Es simplemente un ejemplo de apartar un momento para"],
 ["Quiero conseguir una consulta acerca de","Describo una consulta ficticia acerca de"],
 ["Puede recepción organizar mi cita relacionada con","En un ensayo alguien organiza una cita relacionada con"],
 ["Deseo solicitar una visita con un profesional para","No es una petición real de visita profesional para"],
 ["Apúnteme por favor para recibir orientación sobre","Supongamos que alguien se apunta para recibir orientación sobre"]]}};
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
for(const [n,x] of [["train.json",all],["pairs.json",allPairs],["eleventh-held.json",heldRows],["held-families.json",heldFamilies]])writeFileSync(join(out,n),JSON.stringify(x));
const report={synthetic:true,schema:"oa-context-ordered-hypothetical-v3",canExecute:false,baseWeightsSha256:BASE,parentOrderWeightsSha256:model.weightsSha256,parentOrderOptimizerSha256:model.optimizerSha256,parentTrainSha256:old.trainSha256,trainSha256:hash(all),pairsSha256:hash(allPairs),eleventhHeldSha256:hash(heldRows),heldFamiliesSha256:hash(heldFamilies),trainRows:all.length,replayRows:rows.length,distinctNewRows:newRows.length,newPairs:newPairs.length,oldPairs:pairs.length,heldRows:heldRows.length,heldFamilies:heldFamilies.length,labels:old.labels};
writeFileSync(join(out,"manifest.json"),JSON.stringify(report));console.log("OA_CONTEXT_FAMILY_DATA "+JSON.stringify(report));
