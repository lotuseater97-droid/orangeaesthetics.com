/* Separate learned contextual completion candidate, synthetic-only.
   V4 is untouched for standalone utterances. Context must be the immediately
   preceding controller clarification, not an inferred or persistent intent.
   A model may propose but never confirm a price or create a request. */
import {readFileSync} from "node:fs";
import {DIM,LABELS,normalize,planTurn,explicitServices,serviceAliases} from "./oa-dialogue.mjs";
import {logits} from "./oa_language_model.mjs";
import {proposeV4,reportV4} from "./oa_language_v4.mjs";
const alias=serviceAliases(JSON.parse(readFileSync(new URL("./guided-phrases.json",import.meta.url),"utf8")));
const zero=new Float32Array(DIM*LABELS.length);
const frames={
 en:[["",""],["the ",""],[""," please"],["i mean ",""],[""," thanks"],["for ",""],["yes ",""],["i was thinking of ",""],["it is ",""]],
 es:[["",""],["el ",""],["la ",""],[""," por favor"],["me refiero a ",""],[""," gracias"],["para ",""],["si ",""],["pensaba en ",""],["se trata de ",""]]
};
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
 if(age!==0||!["price","service"].includes(context)||!normalize(prior)||explicitServices(lang,prior).length||reportV4(lang,prior)||reportV4(lang,text))return fail;
 const service=selection(lang,text);
 if(!service||explicitServices(lang,text).length!==1)return fail;
 const expected=context==="price"?"price":"service_request";
 // Factorization: classify the preceding request, not a concatenated pair.
 // The independently checked exact selection supplies only the service.
 const bias=logits(w,lang,prior);
 // Use original complete-utterance hard safeguards and unchanged .85/.15
 // proposal thresholds. The contextual head only supplies learned logits.
 const result=planTurn({weights:zero,bias},{synthetic:true,lang,text:prior+" "+text,context,state});
 if(result.action!=="proposal"||result.intents.length!==1||result.intents[0]!==expected||result.service!==service)return fail;
 return {...result,contextual:true}
}
