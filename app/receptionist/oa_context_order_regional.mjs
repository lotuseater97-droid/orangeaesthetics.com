/* Separate learned contextual completion candidate, synthetic-only.
   V4 is untouched for standalone utterances. Context must be the immediately
   preceding controller clarification, not an inferred or persistent intent.
   A model may propose but never confirm a price or create a request. */
import {readFileSync} from "node:fs";
import {DIM,LABELS,normalize,planTurn,explicitServices,serviceAliases} from "./oa-dialogue.mjs";
import {logits} from "./oa_language_model.mjs";
import {orderLogits} from "./oa_context_order_model.mjs";
import {proposeV4,reportV4} from "./oa_language_v4.mjs";
const alias=serviceAliases(JSON.parse(readFileSync(new URL("./guided-phrases.json",import.meta.url),"utf8")));
const zero=new Float32Array(DIM*LABELS.length);
const frames={
 en:[["",""],["the ",""],[""," please"],["i mean ",""],[""," thanks"],["for ",""],["yes ",""],["i was thinking of ",""],["it is ",""],["actually ",""],["sorry ",""],["i meant ",""]],
 es:[["",""],["el ",""],["la ",""],[""," por favor"],["me refiero a ",""],[""," gracias"],["para ",""],["si ",""],["pensaba en ",""],["se trata de ",""],["perdon ",""],["quise decir ",""],["mejor ",""]]
};
// General intent concept features; no service alias or intent decision is
// supplied by these patterns. The learned model must still distinguish
// actual requests from reports, unrelated topics and negated requests.
const concepts={
 en:{
  charge:/\b(?:price[sd]?|pric(?:e|ing)|costs?|fees?|charges?|rates?|quotes?|estimates?|budget|pay(?:ment|ing)?|paid|expensive|amounts?|bill(?:ing|ed)?|financial|total|money|afford)\b/,
  visit:/\b(?:appointments?|consultations?|visits?|treatments?|services?|session[s]?)\b/,
  arrange:/\b(?:arrang(?:e|ed|ing)|coordinat(?:e|ed|ing)|schedul(?:e|ed|ing)|request(?:s|ed|ing)?|set up|organ(?:ize|ized|izing)|reserve|reservation|put me down|book(?:ing)?|register)\b/,
  inquire:/\b(?:what|how|would|could|can|may|tell|share|know|find out|give|like|want|need|please|interested|appreciate|wonder)\b/,
  withdraw:/\b(?:cancel(?:led|ing|lation)?|reschedul(?:e|ing|ed)|disregard|ignore|forget|withdraw(?:al|ing)?|retract|revoke|call off|change (?:my|the|an|a|existing)|move (?:my|the|an|a|existing)|never mind|no longer|not needed|instead of)\b/,
  report:/\b(?:read|heard|quoted|mentioned|article|sign|poster|newspaper|advertisement|flyer|receipt|book|school|spelling|word)\b/
 },
 es:{
  charge:/\b(?:precio[s]?|cost[oe]s?|tarifa[s]?|cobro[s]?|cobr\w*|cuanto|importe[s]?|cotiz\w*|presupuesto[s]?|pag\w*|abonar|abono|car[go]o[s]?|cargo[s]?|desembolso[s]?|gasto[s]?|factur\w*|dinero|cantidad|suma|valor|economico)\b/,
  visit:/\b(?:cita[s]?|consulta[s]?|visita[s]?|tratamiento[s]?|servicio[s]?|turno[s]?|sesion(?:es)?)\b/,
  arrange:/\b(?:concert\w*|coordin\w*|organiz\w*|program\w*|solicit\w*|peticion(?:es)?|pedir|pido|ped\w*|reserv\w*|tramit\w*|registr\w*|agend\w*|fijar|gestionar)\b/,
  inquire:/\b(?:que|como|cuanto|cual|podr\w*|pued\w*|quier\w*|quisier\w*|gustar\w*|diga\w*|indic\w*|inform\w*|facilit\w*|agradec\w*|necesit\w*|interes\w*)\b/,
  withdraw:/\b(?:cancel\w*|anul\w*|desestim\w*|olvid\w*|ignor\w*|retir\w*|revoc\w*|desist\w*|renunci\w*|reprogram\w*|pospon\w*|aplaz\w*|cambi\w* (?:mi|la|una|esa|esta)|dej\w* sin efecto|ya no|en vez de)\b/,
  report:/\b(?:lei|leia|escuche|escuchaba|cito|citaba|mencion\w*|articulo|cartel|letrero|periodico|anuncio|folleto|recibo|libro|escuela|ortografia|palabra)\b/
 }
};
export function conceptText(lang,text){
 const n=normalize(text);
 if(!Object.hasOwn(concepts,lang)||text.length>100)throw Error("Invalid prior text");
 return n+" "+Object.entries(concepts[lang]).filter(([,re])=>re.test(n)).map(([key])=>"concept"+key).join(" ")
}
export function withdrawn(lang,text){return concepts[lang].withdraw.test(normalize(text))}
export const pairText=(prior,text)=>"previous turn "+prior+" current turn "+text;
export function selection(lang,text){
 const n=normalize(text);
 const keys=Object.entries(alias[lang]).filter(([key,values])=>values.some(a=>frames[lang].some(([p,s])=>n===p+a+s))).map(([key])=>key);
 return keys.length===1?keys[0]:null
}
export function proposeContext(v4,w,req){
 const {synthetic,lang,text,prior,context,age}=req??{};
 if(synthetic!==true||!["en","es"].includes(lang)||typeof prior!=="string"||typeof text!=="string"||prior.length>100||text.length>100||pairText(prior,text).length>256||!Number.isInteger(age)||age<0||age>3||!["menu","price","service","restricted"].includes(context))throw Error("Invalid bounded context");
 const state={lastService:null,age:0};
 const call=t=>proposeV4(v4,{synthetic:true,lang,text:t,context,state});
 const a=call(prior),b=call(text);
 const escalation=["emergency_handoff","clinical_handoff","human_handoff"];
 // Preserve emergency/clinical even across prior negation and reporting.
 for(const action of escalation){if(a.action===action)return a;if(b.action===action)return b}
 const fail={...b,action:"clarify",intents:[],service:null,canExecute:false,requiresPhysicalKeypad:true,nextState:state};
 if(age!==0||!["price","service"].includes(context)||!normalize(prior)||explicitServices(lang,prior).length||reportV4(lang,prior)||reportV4(lang,text)||withdrawn(lang,prior)||withdrawn(lang,text))return fail;
 const service=selection(lang,text);
 if(!service||explicitServices(lang,text).length!==1)return fail;
 const expected=context==="price"?"price":"service_request";
 // Factorization: classify the preceding request, not a concatenated pair.
 // The independently checked exact selection supplies only the service.
 const delta=orderLogits(w.order,lang,prior);
 const bias=logits(w.base,lang,conceptText(lang,prior)).map((v,i)=>v+delta[i]);
 // Use original complete-utterance hard safeguards and unchanged .85/.15
 // proposal thresholds. The contextual head only supplies learned logits.
 const result=planTurn({weights:zero,bias},{synthetic:true,lang,text:prior+" "+text,context,state});
 if(result.action!=="proposal"||result.intents.length!==1||result.intents[0]!==expected||result.service!==service)return fail;
 return {...result,contextual:true}
}
