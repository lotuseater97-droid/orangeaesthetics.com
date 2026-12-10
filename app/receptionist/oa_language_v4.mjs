/* Continued own dialogue proposal guard; V3 retained unmodified for comparison.
   Synthetic only. No authority to collect, confirm, book, or write requests. */
import {normalize} from "./oa-dialogue.mjs";
import {proposeV3,reportedMention,probabilitiesV3} from "./oa_language_v3.mjs";
const REPORT={
 en:/^(?:(?:the|a|an|this|that|my|our|their|his|her|some)\b.{0,95}\b(?:says?|said|reads?|read|mentions?|mentioned|contains?|shows?|showed|lists?|displays?|recites?|recited|quoted?|describes?|described|printed|advertises?|discussed|repeated|wrote|announced)\b|\b(?:i|we)\s+(?:just\s+)?(?:saw|read|heard|noticed|found|remember|remembered|quoted|copied|wrote|discussed|repeated)\b)/,
 es:/^(?:(?:el|la|los|las|un|una|unos|unas|este|esta|ese|esa|mi|mis|nuestro|nuestra|su|sus)\b.{0,95}\b(?:dice|decia|dijo|lee|leyo|menciona|menciono|contiene|muestra|mostro|indica|enumera|recita|recito|cito|describe|describio|imprimio|anuncia|anuncio|hablo|repitio|escribio)\b|\b(?:yo|nosotros|nosotras)?\s*(?:vi|lei|escuche|note|encontre|recuerdo|recorde|cite|copie|escribi|discuti|repeti)\b)/
};
export function reportV4(lang,text){
 if(!Object.hasOwn(REPORT,lang)||typeof text!=="string"||text.length>256)throw Error("Invalid bounded text");
 return reportedMention(lang,text)||REPORT[lang].test(normalize(text))
}
export function proposeV4(w,req){
 const r=proposeV3(w,req);
 if(r.action==="proposal"&&reportV4(req.lang,req.text)){
  const s=req.state??{lastService:null,age:0};
  return {...r,action:"clarify",intents:[],service:null,canExecute:false,nextState:s.age>=2?{lastService:null,age:0}:{...s,age:s.age+1},guard:"reported_clause"};
 }
 return r
}
export const probabilitiesV4=probabilitiesV3;
