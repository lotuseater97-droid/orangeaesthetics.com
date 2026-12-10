/* New wording and two-intent contrastive corpus. Exact previous V4 train
   and all four dev sets retained; no dev-driven training row generation. */
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {LABELS,normalize,explicitServices} from "./oa-dialogue.mjs";
import {encode,load} from "./oa_language_model.mjs";
const [flag,oldData,oldModel,out]=process.argv.slice(2);
if(flag!=="--synthetic"||!out)throw Error("Explicit synthetic paths required");
const read=(p,n)=>JSON.parse(readFileSync(join(p,n),"utf8")),hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const prior=read(oldModel,"model.json"),m=read(oldData,"manifest.json");load(prior);
const prev=read(oldData,"train.json").map(({lang,text,labels})=>({lang,text,labels})),dev=read(oldData,"dev.json");
const sha={original:m.oldDevSha256,fresh:m.freshDevSha256,statements:m.statementDevSha256,unrelated:m.unrelatedDevSha256};
if(prior.weightsSha256!=="dea19ba1808ac060ccd29e1be21b5127c4c64684f26598bf85628b844933d777"||m.trainSha256!=="b0ca36c9018eff688c39b2bc020f1019a20555cc15cfce10dff9f2e766a7282f"||hash(prev)!==m.trainSha256||prev.length!==10353||Object.keys(dev).length!==4||Object.entries(sha).some(([k,v])=>hash(dev[k])!==v))throw Error("Changed exact V4 lineage");
const services={en:["Botox","Dysport","Xeomin","fillers","microneedling","PRP","laser hair removal","IV therapy","NAD plus"],es:["Botox","Dysport","Xeomin","rellenos","microagujas","PRP","depilación láser","terapia intravenosa","NAD plus"]};
const train={
 en:{
  hours:["How early does your office start taking calls","What time does the front desk finish for the day","When would reception be available for a visitor","Could you tell me your usual business opening times","What is a convenient time to reach your office","When is someone there to answer the telephone","During which days does the office operate"],
  location:["Whereabouts in Orange can I find your office","What should I put in my navigation app for the clinic","Which part of town is your office in","Where exactly should I go to reach the clinic","Could you point me toward your building","What is the clinic's physical address"],
  membership:["How do recurring member plans work at the clinic","What do customers receive when they become members","I would like details about signing up as a member","Could you outline the choices for monthly membership","Tell me about joining your membership program"],
  callback:["Could somebody ring my phone later today","I would appreciate hearing back by telephone","Please arrange for the front desk to get in touch with me by phone","Could your staff give me a ring when they are available","I would like to hear from your office over the phone","Please have a team member contact me by telephone"],
  price:["What would the out of pocket charge be for {s}","Could you give me a ballpark from the approved price list for {s}","What fee does the office list for {s}","How expensive is the {s} service","Please tell me the posted rate for {s}","What is the listed amount I would pay for {s}","Can I get the pricing details for {s}"],
  service_info:["Is {s} among the services available there","I am wondering whether the clinic carries out {s}","Can your office provide information about the availability of {s}","I would like the basic service listing for {s}","Is {s} something your office offers","Please tell me whether {s} is on the service list"],
  service_request:["Could you have staff contact me to arrange a visit for {s}","I would like to request a visit for {s}","Please put in a request for staff to follow up about {s}","Can I ask the office to arrange a consultation for {s}","I am looking to make a service request for {s}","Could I request that the office arrange an appointment for {s}"],
  human:["Could you get a member of the reception team on the line","I would prefer to speak with a staff member directly","May I talk to the people at the front desk"]
 },
 es:{
  hours:["A qué hora comienza a atender la recepción","Hasta qué hora contestan el teléfono en la oficina","Qué días funciona su clínica","Cuándo hay alguien disponible para atender en recepción"],
  location:["En qué zona de la ciudad se encuentra la clínica","Qué debo ingresar en el navegador para encontrar su oficina","Me indica dónde está el edificio de la clínica","Cuál es la dirección física de la oficina"],
  membership:["Cómo funcionan los planes mensuales para miembros","Qué opciones tienen para hacerse socio de la clínica","Quisiera conocer el programa de membresías"],
  callback:["Me gustaría que alguien de recepción me telefoneara más tarde","Puede pedir al personal que se comunique conmigo por teléfono","Quisiera recibir noticias de la oficina mediante una llamada","Pídale a alguien que me devuelva la llamada cuando esté disponible"],
  price:["Cuál sería el gasto de mi bolsillo por {s}","Qué tarifa figura en su lista de precios para {s}","Cuánto me costaría recibir {s}","Me indica el precio anunciado de {s}"],
  service_info:["Está {s} entre los servicios de la clínica","Quisiera saber si realizan {s} en su oficina","Ofrece su clínica el servicio de {s}","Dígame si {s} figura en la lista de servicios"],
  service_request:["Quisiera solicitar una visita para {s}","Puede pedir al personal que organice una consulta para {s}","Me gustaría enviar una solicitud de servicio para {s}","Quiero que la oficina gestione una cita para {s}"],
  human:["Puede comunicarme directamente con alguien de recepción","Prefiero conversar con una persona del equipo"]
 }
};
const held={
 en:{
  hours:["When can a caller expect to find someone manning the desk","On what days might I catch your front office staff"],
  location:["What is the destination for a driver heading to your premises","Which neighborhood would I travel to for your clinic"],
  membership:["What would enrolling as a regular member involve","What kinds of plans can a prospective member choose"],
  callback:["Would it be possible for the office to reach me by phone after this","May I hear back from someone at your desk over the telephone"],
  price:["What sum would I be looking at paying for {s}","How much would appear on my bill for {s}"],
  service_info:["Does your range of offerings include {s}","Would I find {s} among the treatments listed by your clinic"],
  service_request:["Could you submit a request for someone to arrange my {s} visit","I would like to have your office follow up about arranging {s}"],
  human:["Can I be put through to a person working in your reception area"]
 },
 es:{
  hours:["En qué franjas del día podría encontrar a alguien atendiendo la oficina"],
  location:["Hacia qué lugar tendría que dirigirme para llegar a su clínica"],
  membership:["Qué supone inscribirse como miembro habitual"],
  callback:["Sería posible que alguien de la clínica se pusiera en contacto por teléfono"],
  price:["Qué suma aparecería en mi cuenta por {s}"],
  service_info:["Forma {s} parte de los servicios que brinda su clínica"],
  service_request:["Puede tramitar una solicitud para que el equipo coordine mi visita de {s}"],
  human:["Podría comunicarme con una persona que atiende en su oficina"]
 }
};
const trainNeg={
 en:["My alarm clock has a setting named {s}","In the crossword puzzle the answer happened to be {s}","The play was set in a shop advertising {s}","The radio quiz included the term {s}","A photo of an old sign had {s} in the background","I am calling about a lost suitcase rather than your clinic","This is a test of my microphone and nothing more","I don't want a quote for {s}","There is no need to contact me about {s}","I never requested information about {s}","I need the opening times for a different business"],
 es:["Mi despertador tiene una opción llamada {s}","En el crucigrama la respuesta resultó ser {s}","La obra de teatro incluía una tienda que anunciaba {s}","El concurso de radio incluía el término {s}","Una foto antigua tenía {s} en el fondo","Llamo por una maleta perdida","Solo estoy probando mi micrófono","No quiero una cotización de {s}","No hace falta que me contacten por {s}","Nunca pedí información acerca de {s}","Necesito el horario de otro negocio"]
};
const heldNeg={
 en:["An old trivia card has a clue about {s}","For a school project the topic assigned was {s}","A song on the radio used the expression {s}","I was only checking the spelling of {s} for a letter","Please disregard my earlier mention of {s}","I am not requesting anything about {s}","I was asking about an entirely different shop"],
 es:["Una tarjeta de preguntas antiguas tiene una pista sobre {s}","En un trabajo escolar el tema asignado era {s}","Una canción usaba la expresión {s}","Solo estaba comprobando la ortografía de {s}","Olvide mi mención anterior de {s}","No estoy solicitando nada sobre {s}"]
};
const key=r=>r.lang+":"+normalize(r.text);
const unique=rs=>{let seen=new Map();for(const r of rs){const k=key(r);if(seen.has(k)&&JSON.stringify([...seen.get(k).labels].sort())!==JSON.stringify([...r.labels].sort()))throw Error("Conflicting authored labels: "+k);seen.set(k,r)}return [...seen.values()]};
function expand(templates,neg,training){
 const out=[];
 for(const lang of ["en","es"]){
  const add=(text,labels)=>{if(!text||text.length>256||labels.some(x=>!LABELS.includes(x)))throw Error("Invalid authored row");out.push({lang,text,labels})};
  const groups={};
  for(const [k,ts] of Object.entries(templates[lang])){
   groups[k]=[];
   for(const t of ts)for(const s of t.includes("{s}")?services[lang]:[""]){
    const q=t.replace("{s}",s);add(q,[k]);groups[k].push(q);
    if(training)add((lang==="en"?"Good morning, ":"Buenos días, ")+q,[k]);
   }
  }
  const words=[...services[lang],...(lang==="en"?["business hours","street address","member plans","return call","front desk"]:["horario","dirección","membresía","devolución de llamada","recepción"])];
  const negatives=[];
  for(const t of neg[lang])for(const w of t.includes("{s}")?words:[""]){
   const q=t.replace("{s}",w);add(q,["unknown"]);negatives.push(q);
   if(training)add((lang==="en"?"Hello, ":"Hola, ")+q,["unknown"]);
  }
  // Independent requests in both clause orders. Never combine different
  // service identities. Use every allowed service, not only Botox/callback.
  const types=["hours","location","membership","callback","price","service_info","service_request"];
  const joins=lang==="en"?[" and "," and also "," and then ","; "]:[" y "," y además "," y también ","; "];
  let k=0;
  for(let i=0;i<types.length;i++)for(let j=i+1;j<types.length;j++){
   const a=types[i],b=types[j],left=groups[a],right=groups[b];
   const n=training?Math.max(left.length,right.length):Math.min(12,Math.max(left.length,right.length));
   for(let t=0;t<n;t++){
    const l=left[t%left.length],ls=explicitServices(lang,l);
    const choices=right.filter(r=>{const rs=explicitServices(lang,r);return !ls.length||!rs.length||ls[0]===rs[0]});
    if(!choices.length)continue;
    const r=choices[(t*3+i+j)%choices.length],join=joins[k++%joins.length];
    add(l+join+r,[a,b]);if(training)add(r+joins[k++%joins.length]+l,[a,b]);
   }
  }
  // Mixed valid + irrelevant/negated clause, both orders; fail closed.
  for(let i=0;i<negatives.length;i++){
   const group=groups[types[i%types.length]],q=group[i%group.length],n=negatives[i],join=joins[i%joins.length];
   add(q+join+n,["unknown"]);if(training)add(n+join+q,["unknown"]);
  }
 }
 return unique(out)
}
const oldKeys=new Set([...prev,...Object.values(dev).flat()].map(key));
const novel=expand(held,heldNeg,false).filter(r=>!oldKeys.has(key(r)));
const blocked=new Set([...Object.values(dev).flat(),...novel].map(key));
const appended=expand(train,trainNeg,true).filter(r=>!oldKeys.has(key(r))&&!blocked.has(key(r)));
const rows=unique([...prev,...appended]);
if(rows.length>20000||rows.some(r=>blocked.has(key(r)))||!appended.length||!novel.length)throw Error("Invalid V5 corpus");
const manifest={...m,synthetic:true,version:5,trainRows:rows.length,trainSha256:hash(rows),originalTrainRows:prev.length,addedRows:appended.length,initialWeightsSha256:prior.weightsSha256,novelDevSha256:hash(novel),devHashes:{...sha,novel:hash(novel)}};
mkdirSync(out,{recursive:false});writeFileSync(join(out,"manifest.json"),JSON.stringify(manifest,null,2));
writeFileSync(join(out,"train.json"),JSON.stringify(rows.map(r=>({...r,ids:encode(r.lang,r.text).map(v=>v[0])}))));
writeFileSync(join(out,"dev.json"),JSON.stringify({...dev,novel}));
console.log("OA_LANGUAGE_V5_DATA "+JSON.stringify({...manifest,novelRows:novel.length,novelMulti:novel.filter(r=>r.labels.length===2).length}));
