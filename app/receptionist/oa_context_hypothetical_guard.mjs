/* Experimental additional clarification gate; never permits a new proposal.
   Distinguish explicitly non-real requests from ordinary conditional inquiries.
   Retained proposal guard, model, thresholds and escalations stay unchanged. */
import {normalize} from "./oa-dialogue.mjs";
import {proposeContext as retained,selection} from "./oa_context_order_guard.mjs";
export {selection};
const cues={
 en:[
 /\b(?:hypothetical|imaginary|fictional|pretend|made up|mock|sample|illustrative|simulated)\s+(?:request|scenario|example|appointment|booking|conversation|dialogue|question|consultation|visit)\b/,
 /\b(?:only|just|merely|simply)\s+(?:an?\s+)?(?:example|illustration|demonstration|practice|rehearsal|role play|simulation)\b/,
 /\b(?:for|during)\s+(?:a\s+)?(?:role play|rehearsal|practice exercise|training exercise|fictional story|demonstration)\b/,
 /\b(?:not|never)\s+(?:an?\s+)?(?:actual|real|genuine)\s+(?:request|booking|appointment|question)\b/,
 /^(?:suppose|imagine|pretend)\s+(?:that\s+)?(?:someone|somebody|a patient|a customer|a client|a person)\b/
 ],
 es:[
 /\b(?:solicitud|peticion|escenario|ejemplo|cita|reserva|conversacion|dialogo|pregunta|consulta|visita)\s+(?:hipotetic[oa]s?|imaginari[oa]s?|fictici[oa]s?|simulad[oa]s?|inventad[oa]s?)\b/,
 /\b(?:solo|solamente|simplemente|meramente)\s+(?:un[ao]?\s+)?(?:ejemplo|ilustracion|demostracion|ensayo|simulacion|ejercicio|practica)\b/,
 /\b(?:para|durante)\s+(?:un[ao]?\s+)?(?:simulacion|ensayo|ejercicio de practica|ejercicio de formacion|historia ficticia|demostracion)\b/,
 /\bno\s+(?:es\s+)?(?:un[ao]?\s+)?(?:solicitud|peticion|reserva|cita|pregunta)\s+(?:real|verdadera|autentica)\b/,
 /^(?:supongamos|imaginemos|imagine|finjamos)\s+que\s+(?:alguien|una persona|un paciente|un cliente)\b/
 ]};
export function hypotheticalContext(lang,text){
 if(!Object.hasOwn(cues,lang)||typeof text!=="string"||text.length>100)throw Error("Invalid bounded hypothetical context");
 const n=normalize(text);return cues[lang].some(r=>r.test(n))
}
export function applyHypotheticalGuard(result,req){
 if(result.action!=="proposal")return result; // escalation and other failures unchanged
 if(!hypotheticalContext(req.lang,req.prior)&&!hypotheticalContext(req.lang,req.text))return result;
 return {...result,action:"clarify",intents:[],service:null,canExecute:false,requiresPhysicalKeypad:true,nextState:{lastService:null,age:0}}
}
export function proposeContext(v4,w,req){return applyHypotheticalGuard(retained(v4,w,req),req)}
