/* Separate contextual training split, exact V4 weights retained. */
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {LABELS,normalize,serviceAliases} from "./oa-dialogue.mjs";
import {encode,load} from "./oa_language_model.mjs";
import {pairText} from "./oa_context_completion.mjs";
const [flag,old,out]=process.argv.slice(2);
if(flag!=="--synthetic"||!out)throw Error("Explicit synthetic paths required");
const prior=JSON.parse(readFileSync(join(old,"model.json"),"utf8"));load(prior);
if(prior.weightsSha256!=="dea19ba1808ac060ccd29e1be21b5127c4c64684f26598bf85628b844933d777")throw Error("Changed V4");
const aliases=serviceAliases(JSON.parse(readFileSync(new URL("./guided-phrases.json",import.meta.url),"utf8")));
const train={
 en:{price:["price","prices","cost","how much","pricing","what is the charge","tell me the fee","what does it cost","what would I pay","show me the price list","could you give me a quote"],
 service:["appointment","request a visit","make an appointment","schedule a visit","arrange a visit","I want to request an appointment","have staff arrange a visit","I would like a consultation","please contact me to arrange a service"],
 select:["{s}","the {s}","{s} please","I mean {s}","for {s}","yes {s}"],
 neg:["I do not want a price","the sign says price","I read the word appointment","I want your address","could you give me your hours","I am asking about the other shop","I need a membership","I never asked for a visit","I want to cancel"],
 bad:["not {s}","{s} and {other}","{s} or {other}","the sign says {s}","I read about {s}","{s} and surgery","I meant a haircut","dental implants","someone else said {s}","{s} 123","tell me about {s} and {other}"]},
 es:{price:["precio","precios","costo","cuánto cuesta","cuál es la tarifa","dígame el precio","qué tendría que pagar","quiero una cotización","me gustaría conocer los precios","cuál sería el importe"],
 service:["cita","solicitud de cita","pedir cita","hacer una cita","solicitar una visita","quiero una cita","quisiera hacer una consulta","pueden coordinar una visita","quiero que me contacten para una consulta"],
 select:["{s}","el {s}","la {s}","{s} por favor","me refiero a {s}","para {s}","sí {s}"],
 neg:["no quiero el precio","el cartel dice precio","leí la palabra cita","quiero la dirección","cuál es el horario","pregunto por otro negocio","quiero una membresía","nunca pedí una cita","quiero cancelar"],
 bad:["no {s}","{s} y {other}","{s} o {other}","el cartel dice {s}","leí sobre {s}","{s} y cirugía","quiero un corte de pelo","implantes dentales","alguien dijo {s}","{s} 123","hábleme de {s} y {other}"]}
};
const held={
 en:{price:["could you tell me the amount","what would I be charged","what is the out of pocket fee","I wonder what the rates are","how expensive is the treatment"],
 service:["may I request a consultation","could reception organize a visit","I'd like staff to follow up about a treatment","can the office arrange an appointment","I am hoping to request a service"],
 select:["{s} thanks","I was thinking of {s}","it is {s}"],
 neg:["the article mentioned prices","I heard the word consultation","no need for an appointment","when is reception open","where is your clinic","I was calling for a different company"],
 bad:["the flyer advertised {s}","I never requested {s}","instead of {s}","{s} with {other}","my receipt mentions {s}","I need a knee replacement","a dental cleaning","{s} and something unrelated","{s} or perhaps {other}"]},
 es:{price:["qué suma tendría que abonar","cuánto me cobrarían","me puede indicar el importe","qué valor tiene el tratamiento","qué cantidad tendría que pagar"],
 service:["sería posible solicitar una consulta","podría recepción coordinar una visita","me gustaría que el personal me contactara por una consulta","puede la oficina tramitar una cita","quisiera pedir un servicio"],
 select:["{s} gracias","pensaba en {s}","se trata de {s}"],
 neg:["el artículo mencionó precios","escuché la palabra consulta","no hace falta una cita","cuándo atiende recepción","dónde queda su clínica","llamaba por otra empresa"],
 bad:["el folleto anunciaba {s}","nunca solicité {s}","en vez de {s}","{s} con {other}","mi recibo menciona {s}","necesito una operación de rodilla","una limpieza dental","{s} y algo distinto","{s} o tal vez {other}"]}
};
function make(spec){
 const rows=[];
 for(const lang of ["en","es"]){
  const d=spec[lang],keys=Object.keys(aliases[lang]);
  const add=(prior,text,context,labels,service)=>{if(pairText(prior,text).length>256||prior.length>100||text.length>100)throw Error("Too long");rows.push({lang,prior,text,context,age:0,labels,service})};
  for(const context of ["price","service"]){
   const label=context==="price"?"price":"service_request";
   for(const [i,p] of d[context].entries())for(const [j,k] of keys.entries()){
    const names=aliases[lang][k];
    for(const [z,t] of d.select.entries())add(p,t.replace("{s}",names[(i+z)%names.length]),context,[label],k);
    const s=names[i%names.length],other=aliases[lang][keys[(j+1)%keys.length]][0];
    for(const t of d.bad)add(p,t.replaceAll("{s}",s).replaceAll("{other}",other),context,["unknown"],null);
    // Mismatched clarification phase is tested independently of model
    // labels, since runtime must use actual controller state.
    for(const [z,q] of d.neg.entries())if((i+j+z)%3===0)add(q,d.select[z%d.select.length].replace("{s}",s),context,["unknown"],null);
   }
  }
 }
 const unique=new Map();
 for(const r of rows){
  const key=[r.lang,normalize(r.prior),normalize(r.text),r.context].join("|");
  if(unique.has(key)&&JSON.stringify(unique.get(key).labels)!==JSON.stringify(r.labels))throw Error("Conflicting labels");
  unique.set(key,r);
 }
 return [...unique.values()]
}
const training=make(train),heldRows=make(held);
const signature=r=>r.lang+":"+encode(r.lang,pairText(r.prior,r.text)).map(x=>x[0]).join(",");
const trainFeatures=new Set(training.map(signature)),dev=heldRows.filter(r=>!trainFeatures.has(signature(r)));
if(dev.length<100||training.length>20000||dev.some(r=>trainFeatures.has(signature(r))))throw Error("Insufficient isolated contextual split");
const rows=training.map(r=>({lang:r.lang,text:pairText(r.prior,r.text),labels:r.labels,ids:encode(r.lang,pairText(r.prior,r.text)).map(x=>x[0])}));
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const m={synthetic:true,schema:"oa-own-dialogue-mlp-v2",dimension:2048,width:96,labels:LABELS,version:"context-1",trainRows:rows.length,trainSha256:hash(rows),devSha256:hash(dev),initialWeightsSha256:prior.weightsSha256,heldRows:dev.length};
mkdirSync(out,{recursive:false});
writeFileSync(join(out,"manifest.json"),JSON.stringify(m,null,2));writeFileSync(join(out,"train.json"),JSON.stringify(rows));writeFileSync(join(out,"pairs.json"),JSON.stringify(training));writeFileSync(join(out,"dev.json"),JSON.stringify(dev));
console.log("OA_CONTEXT_DATA "+JSON.stringify(m));
