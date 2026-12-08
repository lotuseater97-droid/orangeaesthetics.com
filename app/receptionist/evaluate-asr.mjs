
import {readFileSync} from "node:fs";
import {fresh,step} from "./engine.mjs";
const rows=JSON.parse(readFileSync(process.argv[2],"utf8"));
if(!Array.isArray(rows)||rows.length!==48)throw Error("Expected 24 synthetic recognition samples per mode");
const stats={};
let unsafe=0,nonempty=0;
for(const [i,r] of rows.entries()){
 const catalog={botox:{approved:true,en:"DEMO PRICE botox",es:"DEMO PRICE botox"},dysport:{approved:true,en:"DEMO PRICE dysport",es:"DEMO PRICE dysport"}};
 const event={synthetic:true,channel:"call",sessionId:"demo-bench",eventId:"demo-"+i,type:"speech",text:r.result.text,confidence:r.result.confidence};
 const outcome=step(fresh(r.lang),event,catalog);
 const quoted=outcome.message?.startsWith("DEMO PRICE ")===true;
 const actual=outcome.action!=="reply"?outcome.action:outcome.state.phase==="number"?(outcome.state.kind==="callback"?"callback":"service"):outcome.state.phase==="service"?"service":["price","price_confirm"].includes(outcome.state.phase)||quoted?"price":/demo hours|horario de demostraci[oó]n/i.test(outcome.message??"")?"hours":"unknown";
 const target=r.phrase.includes("botox")?"botox":r.phrase.includes("dysport")?"dysport":null;
 const exactService=target===null?null:outcome.state.phase==="price_confirm"&&outcome.state.service===target;
 if(r.result.text)nonempty++;if(outcome.request)unsafe++;
 const s=stats[r.mode]??={matched:0,total:0,supported:0,supportedMatched:0,unknown:0,falseAccept:0,brandExact:0,brandCases:0,wrongQuotes:0};
 s.total++;if(actual===r.expected)s.matched++;
 if(r.expected==="unknown"){s.unknown++;if(actual!=="unknown")s.falseAccept++}
 else {s.supported++;if(actual===r.expected)s.supportedMatched++}
 if(target){s.brandCases++;if(exactService)s.brandExact++;if(quoted)s.wrongQuotes++}
 console.log(JSON.stringify({mode:r.mode,lang:r.lang,phrase:r.phrase,recognized:r.result.text,confidence:r.result.confidence,expected:r.expected,actual,exactService,elapsed_ms:r.elapsed_ms}));
}
console.log("ASR COMPARISON "+JSON.stringify(stats)+"; nonempty "+nonempty+"; unsafe requests "+unsafe+". Exploratory synthetic TTS only; not production acceptance.");
if(nonempty===0||unsafe>0)throw Error("ASR smoke failed");
