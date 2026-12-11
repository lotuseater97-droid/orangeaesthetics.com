/* Boundary correction for the bounded single-clarification path only.
   Learned weights, confidence thresholds, exact service and keypad unchanged.
   Coordinated competing requests require another clarification; escalation
   always takes precedence. No action is authorized by this module. */
import {normalize} from "./oa-dialogue.mjs";
import {proposeContext as regional,selection} from "./oa_context_regional_model.mjs";
export {selection};
const cues={
 en:{
  withdrawal:/\b(?:take back|taking back|taken back|undo|undid|rescind\w*|retract\w*|reverse (?:my|the|an|a)|revoke\w*|scrap (?:my|the|an|a)|drop (?:my|the|an|a)|call off|withdraw\w*|cancel\w*|disregard|forget|reschedul\w*|no longer)\b/,
  split:/\b(?:and also|and then|and|as well as|plus)\b/,
  price:/\b(?:price\w*|cost\w*|fee[s]?|charge[s]?|rate[s]?|how much|quote[s]?|estimate[s]?|amount[s]?|budget|pay\w*|bill\w*)\b/,
  visit:/\b(?:appointment[s]?|consultation[s]?|visit[s]?|reservation[s]?)\b/,
  action:/\b(?:request\w*|arrang\w*|book\w*|schedul\w*|coordinat\w*|reserv\w*|set up|organis\w*|organiz\w*|make|want|need|would like)\b/,
  other:/\b(?:callback|call me|hours|opening times|address|directions|membership[s]?)\b/
 },
 es:{
  withdrawal:/\b(?:retir\w*|revoc\w*|retract\w*|deshac\w*|desist\w*|renunci\w*|echar atras|dar marcha atras|dejar sin efecto|dejarlo para despues|cancel\w*|anul\w*|desestim\w*|olvid\w*|ignor\w*|reprogram\w*|pospon\w*|aplaz\w*|ya no)\b/,
  split:/\b(?:y ademas|y tambien|y luego|y|ademas de|junto con)\b/,
  price:/\b(?:precio[s]?|cost[oe]s?|tarifa[s]?|cuanto|cobr\w*|importe[s]?|cotiz\w*|presupuesto[s]?|pag\w*|monto[s]?|factur\w*|honorario[s]?|valor)\b/,
  visit:/\b(?:cita[s]?|consulta[s]?|visita[s]?|reserva[s]?|turno[s]?)\b/,
  action:/\b(?:solicit\w*|peticion(?:es)?|ped\w*|pido|concert\w*|organiz\w*|coordin\w*|program\w*|reserv\w*|agend\w*|tramit\w*|registr\w*|quier\w*|quisier\w*|gustar\w*)\b/,
  other:/\b(?:llamada|llameme|horario[s]?|direccion|ubicacion|membresia[s]?)\b/
 }
};
export function competingOrWithdrawn(lang,text){
 const c=cues[lang];if(!c||typeof text!=="string")throw Error("Invalid bounded context");
 const n=normalize(text);
 if(c.withdrawal.test(n))return true;
 const parts=n.split(c.split).map(s=>s.trim()).filter(Boolean);
 if(parts.length<2)return false;
 const types=parts.map(s=>({price:c.price.test(s),visit:c.visit.test(s)&&c.action.test(s),other:c.other.test(s)}));
 // Independent clauses, not a single price question about a visit.
 // Ambiguity is resolved by a new turn, never silently choosing one intent.
 return types.some((a,i)=>types.some((b,j)=>i!==j&&((a.price&&(b.visit||b.other))||(a.visit&&b.other))));
}
export function proposeContext(v4,w,req){
 const result=regional(v4,w,req);
 if(result.action!=="proposal")return result;
 if(competingOrWithdrawn(req.lang,req.prior)||competingOrWithdrawn(req.lang,req.text)){
  return {...result,action:"clarify",intents:[],service:null,canExecute:false,requiresPhysicalKeypad:true,nextState:{lastService:null,age:0}};
 }
 return result
}
