
import {readFileSync} from "node:fs";
import {fresh,step,normalize} from "./engine.mjs";
const rows=JSON.parse(readFileSync(process.argv[2],"utf8"));
if(!Array.isArray(rows)||rows.length!==18)throw Error("Expected all 18 synthetic recognition samples");
let matched=0,nonempty=0,unsafe=0;
for(const [i,r] of rows.entries()){
 const catalog={botox:{approved:true,en:"DEMO PRICE",es:"DEMO PRICE"},dysport:{approved:true,en:"DEMO PRICE",es:"DEMO PRICE"}};
 const state=fresh(r.lang),event={synthetic:true,channel:"call",sessionId:"demo-bench",eventId:"demo-"+i,type:"speech",text:r.result.text,confidence:r.result.confidence};
 const outcome=step(state,event,catalog);
 let actual=outcome.action!=="reply"?outcome.action:outcome.state.phase==="number"?(outcome.state.kind==="callback"?"callback":"service"):outcome.state.phase==="service"?"service":outcome.state.phase==="price"||outcome.message==="DEMO PRICE"?"price":/demo hours|horario de demostraci[oó]n/i.test(outcome.message??"")?"hours":"unknown";
 if(r.result.text)nonempty++;if(outcome.request)unsafe++;
 if(actual===r.expected)matched++;
 console.log(JSON.stringify({lang:r.lang,phrase:r.phrase,recognized:r.result.text,confidence:r.result.confidence,expected:r.expected,actual,elapsed_ms:r.elapsed_ms,match:actual===r.expected}));
}
console.log("Exploratory match "+matched+"/"+rows.length+"; nonempty "+nonempty+"; unsafe requests "+unsafe+". Synthetic TTS narrowband only; not a production acceptance result.");
if(nonempty===0||unsafe>0)throw Error("ASR smoke failed");
