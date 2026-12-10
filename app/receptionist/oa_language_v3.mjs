/* Own V3 proposal-only conversation guard. No controller authority.
   Preserve emergency/clinical handoff even for quoted/negated material.
   Distinguish reporting a word from requesting a business action. */
import {normalize} from "./oa-dialogue.mjs";
import {propose,probabilities} from "./oa_language_model.mjs";
export const SCHEMA="oa-own-dialogue-mlp-v3";
const REPORT={
 en:/\b(?:sign|poster|receipt|advertisement|article|book|label|package|newspaper|screen|flyer|billboard|menu)\b.{0,95}\b(?:says?|said|reads?|mentions?|mentioned|contains?|shows?|lists?|displays?|printed|written|marked|advertises?)\b|\b(?:saw|read|heard|noticed|found)\b.{0,75}\b(?:word|term|name|phrase)\b/,
 es:/\b(?:letrero|cartel|recibo|anuncio|articulo|libro|etiqueta|paquete|periodico|pantalla|folleto|pancarta|menu)\b.{0,95}\b(?:dice|decia|dijo|lee|menciona|mencionaba|contiene|muestra|indica|aparece|impreso|escrito|marcado|anuncia)\b|\b(?:vi|lei|escuche|note|encontre)\b.{0,75}\b(?:palabra|termino|nombre|frase)\b/
};
export function reportedMention(lang,text){
 if(!Object.hasOwn(REPORT,lang)||typeof text!=="string"||text.length>256)throw Error("Invalid bounded text");
 return REPORT[lang].test(normalize(text))
}
export function proposeV3(w,req){
 const r=propose(w,req);
 if(r.action==="proposal"&&reportedMention(req.lang,req.text)){
  // Fail closed for mixed/ambiguous report clauses, including a report
  // joined to an actual question. Clarification cannot collect/confirm.
  const state=req.state??{lastService:null,age:0};
  return {...r,action:"clarify",intents:[],service:null,canExecute:false,
    nextState:state.age>=2?{lastService:null,age:0}:{...state,age:state.age+1},guard:"reported_mention"};
 }
 return r
}
export const probabilitiesV3=probabilities;
