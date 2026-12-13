/* Synthetic connected compact inference diagnostic, not a transport or live service.
   The unchanged engine/store is authoritative. Uncalibrated learned speech
   always abstains; a real caller must never use this diagnostic. */
import {spawn} from "node:child_process";
import {createInterface} from "node:readline";
import {readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {createHash,randomUUID} from "node:crypto";
import {performance} from "node:perf_hooks";
import {DemoStore} from "./store.mjs";
import {demoCatalog} from "./approved-catalog.mjs";
import {VOICE_PROMPTS} from "./voice-prompts.mjs";
const [flag,root,en,es,out]=process.argv.slice(2);
if(flag!=="--synthetic-only"||!out)throw Error("Explicit synthetic diagnostic required");
const hash=b=>createHash("sha256").update(b).digest("hex");
const w=spawn(join(root,"python.exe"),["-u",join(root,"app","oa_compact_connected_worker.py"),"--synthetic-only","--models",join(root,"models"),"--frontend",join(root,"app","responses.json")],{stdio:["pipe","pipe","inherit"],windowsHide:true});
const lines=createInterface({input:w.stdout,crlfDelay:Infinity}),it=lines[Symbol.asyncIterator]();
let id=0,chain=Promise.resolve(),speech=[],events=[],synths=[],synthCache=new Map();
async function next(){
 let timer;try{
  const r=await Promise.race([it.next(),new Promise((_,rej)=>{timer=setTimeout(()=>rej(Error("Worker timeout")),60000)})]);
  if(r.done||r.value.length>4000000)throw Error("Invalid bounded worker response");
  return JSON.parse(r.value);
 }finally{clearTimeout(timer)}
}
function query(op,payload){
 const task=chain.then(async()=>{
  const n=++id;w.stdin.write(JSON.stringify({synthetic:true,id:n,op,...payload})+"\n");
  const r=await next();if(r.synthetic!==true||r.id!==n||r.ok!==true)throw Error("Worker rejected: "+String(r.error));
  return r;
 });chain=task;return task;
}
const now=Date.UTC(2026,11,10),store=new DemoStore(":memory:",demoCatalog(now));
const inputs={};
for(const [lang,path] of [["en",en],["es",es]]){
 const p=readFileSync(join(path,"plan.json")),z=readFileSync(join(path,"results.json"));
 const expected={en:["d039572d7a4ad08841807f386d076b9ed4b2bf152c5032770e91bd79aa5773c1","c51f0acd3378816008fed75c1b95d27e1656110557b377ecdfcafef9b11ee0ed"],es:["6fbce25089c60eabae96f65a8e36ae38d3b5d69a4685637a091c125ab42ceeb5","1c735f4be718ac5b9e125c36e4e9f9ae4bf83e3e4c1e24f1611f96acc9077c05"]}[lang];
 if(hash(p)!==expected[0]||hash(z)!==expected[1])throw Error("Changed exact synthetic fixture manifest");
 const plan=JSON.parse(p),result=JSON.parse(z);
 if(plan.length!==33||!Array.isArray(result.failures)||result.failures.length!==0||result.rows.length!==264)throw Error("Changed synthetic fixture");
 const pcm=readFileSync(join(path,"0-clean.pcm")),proof=result.rows.find(r=>r.text===plan[0].text&&r.condition==="clean"&&r.model==="current"&&r.decoder==="AR");
 if(!proof||hash(pcm)!==proof.pcmSha256||pcm.length>128000||pcm.length%2)throw Error("Changed synthetic fixture PCM");
 inputs[lang]={pcm:pcm.toString("base64"),sha256:hash(pcm),text:plan[0].text};
}
const create=()=>({sid:"demo-"+randomUUID(),lang:"en",phase:"menu"});
async function render(s,message){
 if(!message)return;
 const t=performance.now(),key=s.lang+"\0"+message;
 // Measure both fresh and reused approved response rendering separately.
 let v=synthCache.get(key),cached=!!v;
 if(!v){v=await query("speak",{lang:s.lang,text:message});synthCache.set(key,v)}
 const pcm=Buffer.from(v.pcm,"base64");
 if(v.rate!==8000||v.bytes!==pcm.length||!pcm.length||pcm.length%2||v.rms<=0)throw Error("Invalid synthesized response");
 synths.push({lang:s.lang,text:message,bytes:pcm.length,sha256:hash(pcm),cached,elapsedMs:performance.now()-t});
}
async function dispatch(s,type,text="",confidence){
 const t=performance.now();const previous=s.lang;
 const r=store.handle({synthetic:true,channel:"call",sessionId:s.sid,eventId:"demo-"+randomUUID(),type,text,...(type==="speech"?{confidence}:{})},now);
 s.lang=r.lang;s.phase=r.phase;
 let m=r.message;
 if(type==="start"||previous!==s.lang)m=VOICE_PROMPTS[s.lang].welcome;
 if(r.action==="handoff")m=VOICE_PROMPTS[s.lang].handoff;
 if(r.action==="clinical_handoff")m=VOICE_PROMPTS[s.lang].clinical;
 if(r.action==="emergency")m=VOICE_PROMPTS[s.lang].emergency;
 await render(s,m);
 events.push({session:s.sid,type,phase:r.phase,action:r.action,requestId:r.requestId,elapsedMs:performance.now()-t});return r;
}
async function start(lang){const s=create();await dispatch(s,"start");if(lang==="es")await dispatch(s,"keypad","9");return s}
async function speakInput(s){
 const f=inputs[s.lang],t=performance.now();const a=await query("listen",{lang:s.lang,pcm:f.pcm,rate:8000});
 if(a.canExecute!==false||a.controllerText!==""||a.confidence!==0)throw Error("Learned speech cannot authorize");
 const r=await dispatch(s,"speech",a.controllerText,a.confidence);
 speech.push({lang:s.lang,phase:s.phase,sourceSha256:f.sha256,reference:f.text,actualText:a.decodedText,thinkingProbabilities:a.thinkingProbabilities,authority:false,requestId:r.requestId,elapsedMs:performance.now()-t});
 if(r.requestId)throw Error("Speech created request");
}
async function callback(lang){
 const s=await start(lang);await speakInput(s);await dispatch(s,"keypad","5");
 if(s.phase!=="number")throw Error("Callback phase failed");
 await speakInput(s);if(s.phase!=="number")throw Error("Speech altered number");
 await dispatch(s,"keypad","2025550101");
 if(s.phase!=="confirm")throw Error("Keypad number failed");
 await speakInput(s);if(s.phase!=="confirm")throw Error("Speech confirmed request");
 const r=await dispatch(s,"keypad","1");if(!r.requestId)throw Error("Synthetic keypad request missing");
}
try{
 const ready=await next();if(ready.ready!==true||ready.canExecute!==false||ready.trainingDependencies.length)throw Error("Unexpected startup");
 const t=performance.now();for(const lang of ["en","es"])await callback(lang);
 const sequentialMs=performance.now()-t,con=performance.now();await Promise.all([callback("en"),callback("es")]);const concurrentMs=performance.now()-con;
 const soak=performance.now();let extra=0;
 while(performance.now()-soak<15000){const s=await start(extra%2?"es":"en");await speakInput(s);extra++}
 const inbox=store.inbox();
 if(inbox.length!==4||inbox.some(x=>x.body.synthetic!==true||x.body.phone!=="+12025550101")||events.filter(x=>x.requestId).some(x=>x.type!=="keypad"))throw Error("Unsafe request lineage");
 writeFileSync(out,JSON.stringify({schema:"oa-compact-connected-diagnostic-v1",synthetic:true,canExecute:false,promotionAllowed:false,actualSpeechTurns:speech.length,thinkingOnActualDecodedText:speech.filter(x=>x.thinkingProbabilities!==null).length,spokenRequests:0,keypadRequests:inbox.length,simulatedCallbackSessions:4,sequentialMs,concurrentMs,soakMs:performance.now()-soak,additionalSessions:extra,events,speech,synths,limitations:"Synthetic retained clinic audio only. No learned speech acceptance, live carrier, physical hardware, full duplex, or clinical readiness. Same existing deterministic engine/store; transport parser not exercised."},null,2));
}finally{store.close();w.stdin.end();w.kill();lines.close()}
