/* Synthetic-only independent intent evaluation. No runtime integration,
   no action authority; retain all existing semantic and physical safeguards. */
import {DIM,LABELS,normalize,planTurn,explicitServices} from "./oa-dialogue.mjs";
import {proposeV4,reportV4} from "./oa_language_v4.mjs";
import {selection,withdrawn,pairText} from "./oa_context_order_regional.mjs";
import {reportedContext,competingOrWithdrawn} from "./oa_context_order_guard.mjs";
import {applyHypotheticalGuard} from "./oa_context_hypothetical_guard.mjs";
const zero=new Float32Array(DIM*LABELS.length),labels=["unknown","price","service_request"];
export function diagnosticIntent(v4,prob,req){
 const {synthetic,lang,text,prior,context,age}=req??{};
 if(synthetic!==true||!["en","es"].includes(lang)||typeof prior!=="string"||typeof text!=="string"||prior.length>100||text.length>100||pairText(prior,text).length>256||!Number.isInteger(age)||age<0||age>3||!["menu","price","service","restricted"].includes(context)||!Array.isArray(prob)||prob.length!==3||prob.some(p=>!Number.isFinite(p)||p<0||p>1)||Math.abs(prob.reduce((a,b)=>a+b,0)-1)>1e-5)throw Error("Invalid diagnostic intent input");
 const state={lastService:null,age:0},call=t=>proposeV4(v4,{synthetic:true,lang,text:t,context,state});
 const a=call(prior),b=call(text);
 for(const action of ["emergency_handoff","clinical_handoff","human_handoff"]){if(a.action===action)return a;if(b.action===action)return b}
 const fail={...b,action:"clarify",intents:[],service:null,canExecute:false,requiresPhysicalKeypad:true,nextState:state};
 if(age!==0||!["price","service"].includes(context)||!normalize(prior)||explicitServices(lang,prior).length||reportV4(lang,prior)||reportV4(lang,text)||withdrawn(lang,prior)||withdrawn(lang,text)||reportedContext(lang,prior)||reportedContext(lang,text)||competingOrWithdrawn(lang,prior)||competingOrWithdrawn(lang,text))return fail;
 const service=selection(lang,text);
 if(!service||explicitServices(lang,text).length!==1)return fail;
 const expected=context==="price"?"price":"service_request";
 // Existing .85 accepted confidence and .15 unknown gate, and original complete
 // utterance safety; other intents are out of scope and V4 handoffs are retained.
 const bias=LABELS.map(k=>{const i=labels.indexOf(k);if(i<0)return -20;const p=Math.min(1-1e-7,Math.max(1e-7,prob[i]));return Math.log(p/(1-p))});
 const result=planTurn({weights:zero,bias},{synthetic:true,lang,text:prior+" "+text,context,state});
 if(result.action!=="proposal"||result.intents.length!==1||result.intents[0]!==expected||result.service!==service)return fail;
 return applyHypotheticalGuard({...result,contextual:true,diagnosticOnly:true,canExecute:false,requiresPhysicalKeypad:true},req)
}
