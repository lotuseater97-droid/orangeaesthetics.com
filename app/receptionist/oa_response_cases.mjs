/* Collect exact current approved synthetic controller responses. No store
   writes, actual communications, or real customer details. */
import {fresh,step} from "./engine.mjs";
import {demoCatalog} from "./approved-catalog.mjs";
import {VOICE_PROMPTS} from "./voice-prompts.mjs";
const now=Date.UTC(2026,11,10),catalog=demoCatalog(now).view(now),stale=demoCatalog(now).view(now+86400001);
let seq=0;const rows=[];
for(const lang of ["en","es"]){
 const add=(text,source)=>{if(typeof text==="string"&&text.length&&text.length<=1200)rows.push({lang,text,source})};
 for(const [id,text] of Object.entries(VOICE_PROMPTS[lang]))add(text,"voice_prompt:"+id);
 function run(inputs,view=catalog){
  let state=fresh(lang);
  for(const [type,text] of inputs){
   const event={synthetic:true,channel:"call",sessionId:"demo-voice-training",eventId:"demo-response-"+(++seq),type,text,...(type==="speech"?{confidence:.99}:{})};
   const r=step(state,event,view.prices,view);add(r.message,"existing_synthetic_controller");
   state=r.state
  }
 }
 for(const n of ["1","2","3","4","5","6","0"])run([["keypad",n]]);
 run([["keypad","2"],["speech","botox"],["keypad","1"]]);
 run([["keypad","2"],["speech","dysport"]]);
 run([["keypad","2"],["speech","botox"],["keypad","1"]],stale);
 run([["keypad","5"],["keypad","2025550101"],["keypad","1"]]);
 run([["keypad","5"],["keypad","2025550189"],["keypad","2"]]);
 run([["keypad","4"],["keypad","1"],["keypad","2025550102"],["keypad","1"]]);
 run([["speech",lang==="en"?"chest pain":"dolor de pecho"]]);
 run([["speech",lang==="en"?"side effects of Botox":"efectos secundarios de botox"]]);
 run([["speech","unrelated phrase"],["speech","unrelated phrase"],["speech","unrelated phrase"]]);
}
const out=[...new Map(rows.map(r=>[r.lang+":"+r.text,r])).values()];
if(!out.length||out.length>150)throw Error("Unexpected approved response count");
console.log(JSON.stringify(out));
