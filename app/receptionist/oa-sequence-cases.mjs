// Same immutable V8 fixture order; mark actual contexts and explicit negatives.
// These are development cases, not a new independent holdout.
import {readFileSync} from "node:fs";
import {TASKS,NEGATIVES} from "./guided-task-v8-cases.mjs";
const raw=JSON.parse(readFileSync(new URL("./guided-phrases.json",import.meta.url),"utf8"));
const norm=s=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
function label(lang,phrase,context){
 const groups=[raw.common[lang],context==="menu"?raw.menu[lang]:raw.selection[lang],raw.numbers[lang]];
 if(context==="service")groups.push(lang==="en"?{callback:["callback","general callback","call me back"]}:{llamada:["llamada","devolución de llamada"]});
 const found=new Set(groups.flatMap(g=>Object.entries(g).filter(([k,v])=>v.some(x=>norm(x)===norm(phrase))).map(([k])=>k)));
 if(found.size!==1)throw Error("Missing/ambiguous V8 approved phrase: "+lang+"/"+phrase);
 return [...found][0];
}
const rows=[...TASKS.flatMap(t=>t.turns.map((x,i)=>{const context=i===0?"menu":t.kind;return {lang:t.lang,phrase:x.phrase,context,negative:false,expected:label(t.lang,x.phrase,context)}})),
 ...NEGATIVES.map(x=>({lang:x.lang,phrase:x.phrase,context:["number","confirm","price_confirm"].includes(x.phase)?"restricted":x.phase,negative:true,expected:null}))];
console.log(JSON.stringify(rows));
