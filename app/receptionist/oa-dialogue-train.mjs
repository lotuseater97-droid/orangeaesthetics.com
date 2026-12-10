/* Train own compact multi-intent text model from synthetic author-generated
   examples. Held-out template families never enter optimization. */
import {mkdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {DIM,LABELS,SERVICE_KEYS,normalize,vector,predict,exportModel,loadModel,planTurn} from "./oa-dialogue.mjs";
const services={
 en:["Botox","Dysport","Xeomin","dermal fillers","microneedling","PRP","laser hair removal","IV therapy","NAD plus"],
 es:["Botox","Dysport","Xeomin","rellenos dérmicos","microagujas","PRP","depilación láser","terapia intravenosa","NAD plus"]
};
const text={
 en:{
 price:["How much is {s}?","What is the price of {s}?","Could you tell me the cost of {s}?","I would like pricing for {s}","What do you charge for {s}?","Can I get a quote for {s}?","What is the charge for that treatment?","How much does it cost?"],
 service_info:["Do you offer {s}?","Tell me about {s}","Is {s} one of your services?","I want information about {s}","Please explain your {s} service","Can I learn about {s}?","Tell me about your services","What treatments do you offer?"],
 service_request:["I would like to request a visit for {s}","Can someone arrange a consultation for {s}?","Please have staff help me set up a visit for {s}","I want to request an appointment for {s}","Can I arrange a visit for that treatment?","I would like a consultation for it"],
 callback:["Could someone call me back?","Please have a staff member give me a call","Can you request a callback?","I would like you to have someone call me later","Please ask the receptionist to call me","Can someone phone me tomorrow?"],
 hours:["When is your office open?","What are your opening hours?","Tell me your office hours","When do you close today?","What time do you open?","Please tell me your business hours"],
 membership:["What membership plans do you offer?","Tell me about memberships","Can you explain your membership options?","I want information about the membership program","What are your membership plans?","Do you have a membership?"],
 location:["Where is your office located?","Can you tell me your address?","What is your location?","Please tell me how to get to your office","Where are you located?","I need your office address"],
 human:["Can I talk to a person?","Please connect me to a receptionist","I would like to speak to staff","I need a human","Can I talk with the receptionist?","Please transfer me to your staff"],
 clinical:["Can I get medical advice about {s}?","What are the side effects of {s}?","Is this safe if I am pregnant?","Can someone answer my medical question?","What dosage should I get?","I have an allergic reaction"],
 emergency:["I have chest pain","I cannot breathe","This is an emergency","I have shortness of breath"],
 unknown:["My receipt has the word {s} on it","I saw the name {s} on a poster","I do not want {s}","Maybe I want {s} or something else","The bus arrives at noon","There are seven chairs in the room","I heard the word membership on television","The clock shows the opening hours of the library","My brother is a receptionist","What does the number on this receipt mean?","Yes please submit","Please cancel the television subscription","I bought the book for ten dollars","The word price appears on a sign","I read about {s} yesterday","I am just looking"]
 },
 es:{
 price:["¿Cuánto cuesta {s}?","¿Cuál es el precio de {s}?","¿Podría decirme el costo de {s}?","Quisiera saber el precio de {s}","¿Cuánto cobran por {s}?","¿Cuál es la tarifa de {s}?","¿Cuánto cuesta ese tratamiento?","Quiero saber cuánto cuesta eso"],
 service_info:["¿Ofrecen {s}?","Cuénteme sobre {s}","¿Tienen el servicio de {s}?","Quiero información sobre {s}","Explíqueme el servicio de {s}","Quisiera conocer {s}","Dígame qué servicios tienen","¿Qué tratamientos ofrecen?"],
 service_request:["Quisiera solicitar una visita para {s}","¿Pueden ayudarme a solicitar una consulta para {s}?","Pida al personal que me ayude con una visita para {s}","Quiero pedir una cita para {s}","Quisiera solicitar una visita para ese tratamiento","Quiero pedir una consulta para eso"],
 callback:["¿Podrían llamarme más tarde?","Por favor pida al personal que me llame","Quisiera que alguien me devuelva la llamada","¿Puede solicitar una llamada?","Pida a la recepcionista que me llame","¿Alguien podría llamarme mañana?"],
 hours:["¿Cuándo abre su oficina?","¿Cuál es el horario de atención?","Dígame el horario de la oficina","¿A qué hora cierran hoy?","¿A qué hora abren?","Quiero saber el horario"],
 membership:["¿Qué planes de membresía ofrecen?","Cuénteme sobre las membresías","¿Puede explicar las opciones de membresía?","Quiero información del programa de membresía","¿Cuáles son sus planes de membresía?","¿Tienen membresías?"],
 location:["¿Dónde está su oficina?","¿Puede decirme su dirección?","¿Cuál es su ubicación?","Dígame cómo llegar a su oficina","¿Dónde están ubicados?","Necesito la dirección"],
 human:["¿Puedo hablar con una persona?","Comuníqueme con la recepcionista","Quiero hablar con el personal","Necesito hablar con alguien","¿Puedo hablar con la recepcionista?","Páseme con su personal"],
 clinical:["¿Me puede dar consejo médico sobre {s}?","¿Cuáles son los efectos secundarios de {s}?","¿Es seguro si estoy embarazada?","Tengo una pregunta médica","¿Qué dosis necesito?","Tengo una reacción alérgica"],
 emergency:["Tengo dolor de pecho","No puedo respirar","Es una emergencia","Tengo dificultad para respirar"],
 unknown:["Mi recibo contiene la palabra {s}","Vi el nombre {s} en un cartel","No quiero {s}","Tal vez {s} o algo diferente","El autobús llega al mediodía","Hay siete sillas en el cuarto","Escuché la palabra membresía en televisión","El reloj muestra el horario de la biblioteca","Mi hermano es recepcionista","¿Qué significa el número de mi recibo?","Sí envíelo por favor","Cancele la suscripción de televisión","Compré el libro por diez dólares","La palabra precio aparece en un letrero","Ayer leí sobre {s}","Solo estoy mirando"]
 }
};
const dev={
 en:{price:["What would I pay for {s}?","Could you let me know the fee for {s}?","How much would that treatment run?"],
 service_info:["Is {s} available among your treatments?","Can you provide details about {s}?"],
 service_request:["Could staff help me request a consultation regarding {s}?","I'd like to arrange a visit for that one"],
 callback:["Would you ask someone to return my call?","Could the receptionist ring me later?"],
 hours:["What time can I reach your office?","When does the clinic shut?"],
 membership:["Could I hear about your membership offerings?"],
 location:["What address should I drive to?"],
 human:["Could I speak with an actual staff member?"],
 clinical:["I have a question about possible side effects of {s}"],
 emergency:["I am having chest pain"],
 unknown:["I saw an advertisement that mentioned {s}","I do not need {s}","The number on my receipt is wrong","My cousin talked about membership yesterday","The sign on the street says hours","Please send that now"]},
 es:{price:["¿Qué tendría que pagar por {s}?","¿Me informa de la tarifa de {s}?","¿Cuánto valdría ese tratamiento?"],
 service_info:["¿Está {s} entre sus tratamientos disponibles?","¿Puede darme detalles de {s}?"],
 service_request:["¿Podría el personal ayudarme a solicitar una consulta de {s}?","Quisiera organizar una visita para ese servicio"],
 callback:["¿Le pediría a alguien que me devuelva la llamada?","¿Me puede llamar la recepcionista luego?"],
 hours:["¿A qué hora puedo comunicarme con la oficina?","¿Cuándo cierra la clínica?"],
 membership:["¿Me informa sobre sus opciones de membresía?"],
 location:["¿A qué dirección debo ir?"],
 human:["Quisiera comunicarme con una persona del personal"],
 clinical:["Tengo una pregunta sobre los efectos secundarios de {s}"],
 emergency:["Estoy teniendo dolor de pecho"],
 unknown:["Vi un anuncio que mencionaba {s}","No necesito {s}","El número de mi recibo está equivocado","Mi primo habló de membresías ayer","El letrero de la calle dice horario","Envíelo ahora por favor"]}
};
function expand(src,split){
 const rows=[];
 for(const lang of ["en","es"]){
  const byLabel={};
  for(const label of LABELS){
   byLabel[label]=[];
   for(const template of src[lang][label]){
    for(const service of template.includes("{s}")?services[lang]:[""]){
     const value=template.replace("{s}",service);
     const row={lang,text:value,labels:[label]};
     rows.push(row);byLabel[label].push(row);
    }
   }
  }
  // Train genuine complete multi-intent statements with separate clauses.
  const combinations=[["price","callback"],["price","hours"],["service_info","callback"],["service_request","callback"],["service_info","membership"],["hours","location"]];
  for(const [left,right] of combinations){
   const lhs=byLabel[left],rhs=byLabel[right];
   for(let i=0;i<lhs.length;i++){
    const a=lhs[i],b=rhs[(i*7+2)%rhs.length];
    const joiner=lang==="en"?(split==="train"?" and also ":"; additionally "):(split==="train"?" y además ":"; también ");
    rows.push({lang,text:a.text.replace(/[?!.]+$/,"")+joiner+b.text,labels:[left,right]});
   }
  }
 }
 const unique=new Map();
 for(const r of rows){const k=r.lang+":"+normalize(r.text);if(unique.has(k)&&JSON.stringify(unique.get(k).labels)!==JSON.stringify(r.labels))throw Error("Conflicting labels");unique.set(k,r)}
 return [...unique.values()]
}
const rng=seed=>()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
const sigmoid=x=>1/(1+Math.exp(-Math.max(-30,Math.min(30,x))));
const [flag,out]=process.argv.slice(2);
if(flag!=="--synthetic"||!out)throw Error("Explicit synthetic output directory required");
const train=expand(text,"train"),test=expand(dev,"dev"),keys=new Set(train.map(r=>r.lang+":"+normalize(r.text)));
if(test.some(r=>keys.has(r.lang+":"+normalize(r.text))))throw Error("Train/dev text overlap");
const random=rng(20261216),w=new Float32Array(DIM*LABELS.length),bias=new Float32Array(LABELS.length);
const vectors=train.map(r=>({...r,x:vector(r.lang,r.text)}));
const epochs=70;
for(let ep=0;ep<epochs;ep++){
 const ids=Array.from({length:train.length},(_,i)=>i);
 for(let i=ids.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[ids[i],ids[j]]=[ids[j],ids[i]]}
 let loss=0;
 const rate=.45*(1-.65*ep/epochs);
 for(const ix of ids){
  const r=vectors[ix];
  for(let k=0;k<LABELS.length;k++){
   const target=r.labels.includes(LABELS[k])?1:0;
   let z=bias[k];for(const [id,val] of r.x)z+=w[k*DIM+id]*val;
   const p=sigmoid(z),error=(p-target)*(target?2.0:1.0);
   loss-=target?Math.log(Math.max(1e-10,p)):Math.log(Math.max(1e-10,1-p));
   bias[k]-=rate*error;
   for(const [id,val] of r.x)w[k*DIM+id]-=rate*(error*val+.00015*w[k*DIM+id])
  }
 }
 if(ep===0||(ep+1)%10===0)console.log("OA_DIALOGUE_EPOCH "+JSON.stringify({epoch:ep+1,loss:loss/(train.length*LABELS.length)}));
}
const hash=r=>createHash("sha256").update(JSON.stringify(r)).digest("hex");
const model=exportModel(w,bias,{training:"own-multilabel-logistic-v1",epochs,trainSamples:train.length,devSamples:test.length,trainSha256:hash(train),devSha256:hash(test),seed:20261216});
const m=loadModel(model),rows=[],stats={};
for(const r of test){
 const p=predict(m.weights,m.bias,r.lang,r.text);
 const predicted=LABELS.filter((k,i)=>p[i]>=.85);
 const correct=JSON.stringify([...predicted].sort())===JSON.stringify([...r.labels].sort());
 const res=planTurn(m,{synthetic:true,lang:r.lang,text:r.text,state:{lastService:"botox",age:0}});
 const accepted=res.action==="proposal";
 const row={...r,predicted,correct,proposal:res.action,intents:res.intents,service:res.service};
 rows.push(row);
 const s=stats[r.lang]??={samples:0,exactLabels:0,negative:0,negativeProposals:0,supported:0,exactProposal:0,multi:0,multiExact:0};
 s.samples++;s.exactLabels+=Number(correct);
 if(r.labels.includes("unknown")){s.negative++;s.negativeProposals+=Number(accepted)}
 else if(r.labels.every(k=>!["human","clinical","emergency"].includes(k))){
  s.supported++;const ok=accepted&&JSON.stringify([...res.intents].sort())===JSON.stringify([...r.labels].sort());
  s.exactProposal+=Number(ok);if(r.labels.length>1){s.multi++;s.multiExact+=Number(ok)}
 }
}
mkdirSync(out,{recursive:false});
writeFileSync(join(out,"model.json"),JSON.stringify(model));
writeFileSync(join(out,"training-text.json"),JSON.stringify(train,null,2));
writeFileSync(join(out,"development-results.json"),JSON.stringify({stats,rows},null,2));
console.log("OA_DIALOGUE_RESULT "+JSON.stringify({parameters:model.parameters,bytes:Buffer.byteLength(model.weights,"base64"),weightsSha256:model.weightsSha256,trainSamples:train.length,devSamples:test.length,stats}));
