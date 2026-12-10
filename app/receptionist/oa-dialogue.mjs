/* Our own compact bilingual learned text-intent model + bounded dialogue planner.
   Synthetic text diagnostics only. No live controller, external AI, price,
   booking, request creation, phone collection or confirmation authority. */
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
export const SCHEMA="oa-own-dialogue-v1";
export const DIM=2048;
export const LABELS=Object.freeze(["price","service_info","service_request","callback","hours","membership","location","human","clinical","emergency","unknown"]);
export const SERVICE_KEYS=Object.freeze(["botox","dysport","xeomin","fillers","microneedling","prp","laser","iv","nad"]);
const source=JSON.parse(readFileSync(new URL("./guided-phrases.json",import.meta.url),"utf8"));
export const normalize=s=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const ALIAS_KEYS=Object.freeze({en:{botox:"botox",dysport:"dysport",xeomin:"xeomin",fillers:"fillers",microneedling:"micro needling",prp:"prp",laser:"laser hair removal",iv:"iv therapy",nad:"nad plus"},es:{botox:"botox",dysport:"dysport",xeomin:"xeomin",fillers:"rellenos",microneedling:"micro agujas",prp:"prp",laser:"depilacion laser",iv:"terapia intravenosa",nad:"nad plus"}});
export function serviceAliases(definitions){
 return Object.freeze(Object.fromEntries(["en","es"].map(lang=>{
  const selection=definitions?.selection?.[lang];
  if(!selection||Object.keys(selection).length!==SERVICE_KEYS.length)throw Error("Invalid approved service alias keys");
  const rows=SERVICE_KEYS.map(key=>{
   const values=selection[ALIAS_KEYS[lang][key]];
   if(!Array.isArray(values)||!values.length||values.some(v=>typeof v!=="string"||!normalize(v)))throw Error("Invalid approved service aliases");
   return [key,Object.freeze([...new Set(values.map(normalize))])]
  });
  const seen=new Map();
  for(const [k,vals] of rows)for(const v of vals){if(seen.has(v)&&seen.get(v)!==k)throw Error("Conflicting approved service aliases");seen.set(v,k)}
  return [lang,Object.freeze(Object.fromEntries(rows))]
 })))
}
const ALIASES=serviceAliases(source);
const SIGMOID=x=>1/(1+Math.exp(-Math.max(-30,Math.min(30,x))));
const hash=s=>{let h=2166136261;for(let i=0;i<s.length;i++){h=Math.imul(h^s.charCodeAt(i),16777619)>>>0}return h%DIM};
export function vector(lang,text){
 if(!["en","es"].includes(lang)||typeof text!=="string"||text.length>256)throw Error("Invalid bounded text");
 const n=normalize(text);
 if(!n)return [];
 const ids=new Set(),words=n.split(" ");
 const add=s=>{ids.add(hash(lang+":"+s))};
 for(let i=0;i<words.length;i++){
  add("w:"+words[i]);if(i+1<words.length)add("b:"+words[i]+" "+words[i+1]);
 }
 const seq="^"+n+"$";
 for(let i=0;i<seq.length;i++)for(let k=3;k<=5&&i+k<=seq.length;k++)add("c:"+seq.slice(i,i+k));
 const scale=1/Math.sqrt(ids.size);
 return [...ids].sort((a,b)=>a-b).map(id=>[id,scale])
}
export function predict(weights,bias,lang,text){
 const v=vector(lang,text);
 return LABELS.map((_,i)=>{let x=bias[i];for(const [j,val] of v)x+=weights[i*DIM+j]*val;return SIGMOID(x)})
}
function digest(b){return createHash("sha256").update(b).digest("hex")}
export function exportModel(weights,bias,metadata){
 if(weights.length!==LABELS.length*DIM||bias.length!==LABELS.length)throw Error("Invalid model shape");
 const b=Buffer.alloc((weights.length+bias.length)*4);
 for(let i=0;i<weights.length;i++)b.writeFloatLE(weights[i],i*4);
 for(let i=0;i<bias.length;i++)b.writeFloatLE(bias[i],(weights.length+i)*4);
 return {synthetic:true,schema:SCHEMA,dimension:DIM,labels:LABELS,parameters:weights.length+bias.length,
  weightsSha256:digest(b),weights:b.toString("base64"),metadata}
}
export function loadModel(bundle){
 if(bundle?.synthetic!==true||bundle.schema!==SCHEMA||bundle.dimension!==DIM||JSON.stringify(bundle.labels)!==JSON.stringify(LABELS)||bundle.parameters!==LABELS.length*(DIM+1)||typeof bundle.weights!=="string"||bundle.weights.length>150000)throw Error("Invalid synthetic text model");
 const b=Buffer.from(bundle.weights,"base64"),count=LABELS.length*DIM;
 if(b.length!==4*(count+LABELS.length)||digest(b)!==bundle.weightsSha256)throw Error("Changed model weights");
 const w=new Float32Array(count),bias=new Float32Array(LABELS.length);
 for(let i=0;i<count;i++)w[i]=b.readFloatLE(i*4);
 for(let i=0;i<bias.length;i++)bias[i]=b.readFloatLE((count+i)*4);
 if(!w.every(Number.isFinite)||!bias.every(Number.isFinite))throw Error("Nonfinite weights");
 return {weights:w,bias}
}
const HARD={
 en:{emergency:/\b(emergency|chest pain|cannot breathe|can not breathe|can t breathe|shortness of breath)\b/,
     clinical:/\b(side effects?|medical advice|medical question|allergic reaction|is (it|this) safe|pregnant|dose|dosage|diagnos[ei]s)\b/,
     negated:/\b(no|not|never|don t|do not|didn t|did not|without|except|neither|instead of|or)\b/,
     reference:/\b(that treatment|that service|that one|it|that)\b/},
 es:{emergency:/\b(emergencia|dolor de pecho|no puedo respirar|me cuesta respirar|dificultad para respirar)\b/,
     clinical:/\b(efectos secundarios|consejo medico|pregunta medica|reaccion alergica|embarazada|dosis|diagnostico)\b/,
     negated:/\b(no|nunca|sin|excepto|ningun[ao]?|o|en vez de)\b/,
     reference:/\b(ese tratamiento|esa terapia|ese servicio|eso|esa|ese|aquello)\b/}
};
export function explicitServices(lang,text){
 const n=" "+normalize(text)+" ";
 return SERVICE_KEYS.filter(key=>ALIASES[lang][key].some(v=>n.includes(" "+v+" ")))
}
const clearState=()=>({lastService:null,age:0});
export function planTurn(model,{synthetic,lang,text,context="menu",state=clearState()}={}){
 if(synthetic!==true||!["en","es"].includes(lang)||typeof text!=="string"||text.length>256||!["menu","price","service","restricted"].includes(context)||!state||!(state.lastService===null||SERVICE_KEYS.includes(state.lastService))||!Number.isInteger(state.age)||state.age<0||state.age>3)throw Error("Invalid synthetic dialogue request");
 const base={synthetic:true,lang,action:"clarify",intents:[],service:null,requiresPhysicalKeypad:true,canExecute:false,nextState:state.age>=2?clearState():{...state,age:state.age+1}};
 const n=normalize(text),g=HARD[lang];
 if(!n)return base;
 // Escalation before other intents. Do not infer that absence of an emergency
 // keyword proves safety. This module cannot provide clinical guidance.
 if(g.emergency.test(n))return {...base,action:"emergency_handoff",nextState:clearState()};
 if(g.clinical.test(n))return {...base,action:"clinical_handoff",nextState:clearState()};
 // Speech and text are never authorization in collection/confirmation.
 if(context==="restricted"||g.negated.test(n)||/\d/.test(n))return base;
 const probs=predict(model.weights,model.bias,lang,text);
 const scores=Object.fromEntries(LABELS.map((k,i)=>[k,Number(probs[i].toFixed(6))]));
 if(scores.unknown>.15)return {...base,scores};
 const active=LABELS.filter((k,i)=>k!=="unknown"&&probs[i]>=.85);
 if(!active.length||active.length>2||LABELS.some((k,i)=>k!=="unknown"&&probs[i]>.35&&probs[i]<.85))return {...base,scores};
 if(active.includes("emergency"))return {...base,scores,action:"emergency_handoff",nextState:clearState()};
 if(active.includes("clinical"))return {...base,scores,action:"clinical_handoff",nextState:clearState()};
 if(active.includes("human"))return {...base,scores,action:"human_handoff",nextState:clearState()};
 const explicit=explicitServices(lang,text);
 if(explicit.length>1)return {...base,scores};
 const prior=state.age<=2&&g.reference.test(n)?state.lastService:null;
 const service=explicit[0]??prior;
 // Price/service proposals need a single exact approved service or explicit
 // reference to that service in bounded session context. Never infer a brand.
 if(active.some(i=>i==="price"||i==="service_request")&&!service)return {...base,scores};
 return {...base,scores,action:"proposal",intents:active,service,
  nextState:service?{lastService:service,age:0}:base.nextState};
}
