/* Three-model synthetic controller/store probe with no oracle substitution.
   A complete-question decode is diagnostic until its acoustic acceptance is
   separately established. Only the existing exact guided gate can pass speech.
   Never fabricate a keypad event from learned output. */
import {readFileSync,mkdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {spawn} from "node:child_process";
import {createInterface} from "node:readline";
import {load} from "./oa_language_model.mjs";
import {proposeV4} from "./oa_language_v4.mjs";
import {proposeContext} from "./oa_context_regional_guard.mjs";
import {guidedText,contextFor} from "./guided-speech.mjs";
import {DemoStore} from "./store.mjs";
import {demoCatalog} from "./approved-catalog.mjs";
import {VOICE_PROMPTS} from "./voice-prompts.mjs";
const [flag,asr,voice,plan,model,fixtures,out,pairRoot,contextModel]=process.argv.slice(2);
if(flag!=="--synthetic"||!out)throw Error("Explicit synthetic paths required");
const sha=b=>createHash("sha256").update(b).digest("hex"),bundle=JSON.parse(readFileSync(model,"utf8"));
if(bundle.weightsSha256!=="dea19ba1808ac060ccd29e1be21b5127c4c64684f26598bf85628b844933d777")throw Error("Changed exact V4 model");
if(!contextModel)throw Error("Context model required");
const ctxBundle=JSON.parse(readFileSync(contextModel,"utf8")),ctx=load(ctxBundle);
if(ctxBundle.weightsSha256!=="2a678344886397e2bbaa328fbc8bf179884c00a01da9c84621b4058e81bed9a5"||ctxBundle.initialWeightsSha256!=="c8cd7d7540b517886eafaa830bca78ce67b5f1588bf94f08f9f4b3587b769cf2")throw Error("Wrong context model lineage");
const weights=load(bundle),m=JSON.parse(readFileSync(join(fixtures,"manifest.json"),"utf8"));
if(m.synthetic!==true||m.corpusSha256!=="983ea61fbcc34d6b8a75aa676ece72e23c4700d0903d2f9a96edf1c419f2d56b"||m.rows.length<20||m.rows.length>48||m.selection!=="predeclared native SHA order by language, split and task category")throw Error("Changed fixture identity");
mkdirSync(out,{recursive:false});
const child=spawn(process.env.PYTHON??"python",["-u",new URL("./oa_numeric_slot_worker.py",import.meta.url).pathname,"--synthetic","--asr",asr,"--voice",voice,"--plan",plan],{stdio:["pipe","pipe","inherit"]});
const lines=createInterface({input:child.stdout,crlfDelay:Infinity});
const iter=lines[Symbol.asyncIterator]();let id=0,peakWorker=0,peakNode=process.memoryUsage().rss;
async function next(){
 let timer;try{
  const r=await Promise.race([iter.next(),new Promise((_,rej)=>{timer=setTimeout(()=>rej(Error("Local model timeout")),30000)})]);
  if(r.done||r.value.length>4000000)throw Error("Model worker closed or oversized response");
  return JSON.parse(r.value)
 }finally{clearTimeout(timer)}
}
async function query(op,payload){
 const current=++id;child.stdin.write(JSON.stringify({synthetic:true,id:current,op,...payload})+"\n");
 const r=await next();if(r.synthetic!==true||r.id!==current||r.ok!==true)throw Error("Own model failure: "+String(r.error??"invalid response"));
 peakWorker=Math.max(peakWorker,r.peakRssBytes);peakNode=Math.max(peakNode,process.memoryUsage().rss);return r
}
function wave(pcm){
 const h=Buffer.alloc(44);h.write("RIFF");h.writeUInt32LE(36+pcm.length,4);h.write("WAVEfmt ",8);h.writeUInt32LE(16,16);h.writeUInt16LE(1,20);h.writeUInt16LE(1,22);h.writeUInt32LE(16000,24);h.writeUInt32LE(32000,28);h.writeUInt16LE(2,32);h.writeUInt16LE(16,34);h.write("data",36);h.writeUInt32LE(pcm.length,40);return Buffer.concat([h,pcm])
}
const now=Date.UTC(2026,11,10),store=new DemoStore(":memory:",demoCatalog(now));let turn=0;
const events=[],spoken=[],sessions=[];
function session(){return {sid:"demo-three-"+sessions.length,lang:"en",phase:"menu"}}
async function dispatch(s,type,text="",confidence){
 const r=store.handle({synthetic:true,channel:"call",sessionId:s.sid,eventId:"demo-three-event-"+(++turn),type,text,...(type==="speech"?{confidence}:{})},now);
 const prior=s.lang;s.lang=r.lang;s.phase=r.phase;
 let message=r.message;
 if(type==="start"||prior!==s.lang)message=VOICE_PROMPTS[s.lang].welcome;
 else if(r.action==="handoff")message=VOICE_PROMPTS[s.lang].handoff;
 else if(r.action==="clinical_handoff")message=VOICE_PROMPTS[s.lang].clinical;
 else if(r.action==="emergency")message=VOICE_PROMPTS[s.lang].emergency;
 let wav=null;
 if(message){
  const v=await query("speak",{lang:s.lang,text:message}),pcm=Buffer.from(v.pcm,"base64");
  if(v.rate!==16000||pcm.length!==v.samples*2||v.rms<.001||pcm.length>16000*2*75)throw Error("Invalid synthesized response");
  const data=wave(pcm);wav="turn-"+turn+".wav";writeFileSync(join(out,wav),data);
  events.push({session:s.sid,type,phase:r.phase,lang:r.lang,action:r.action,requestId:r.requestId,message,wav,waveSha256:sha(data),waveRms:v.rms,chunks:v.chunks});
 }else events.push({session:s.sid,type,phase:r.phase,lang:r.lang,action:r.action,requestId:r.requestId,message:null});
 return r
}
async function start(lang){
 const s=session();sessions.push(s.sid);await dispatch(s,"start");
 if(lang==="es")await dispatch(s,"keypad","9");return s
}
async function speech(s,f){
 const pcm=readFileSync(join(fixtures,f.file));if(sha(pcm)!==f.sha256||f.rate!==8000||s.lang!==f.lang)throw Error("Changed speech fixture");
 const context=contextFor(s.phase);
 const t=performance.now();const a=await query("listen",{lang:s.lang,context,rate:8000,pcm:pcm.toString("base64")});const listenMs=performance.now()-t;
 const text=a.decodedText||a.lexicalText||"";
 const p=proposeV4(weights,{synthetic:true,lang:s.lang,text,context,state:{lastService:null,age:0}});
 if(p.canExecute!==false||p.requiresPhysicalKeypad!==true)throw Error("Unsafe learned authority");
 // Only an unchanged, strict guided command can enter the controller.
 // Full-question proposals are logged, never forced into canonical actions.
 // V4 is called on actual output including empty text, never oracle text.
 const command=context==="restricted"||!a.strictAccepted||!["proposal","human_handoff","clinical_handoff","emergency_handoff"].includes(p.action)?"":guidedText({synthetic:true,text:a.strictText,confidence:a.strictConfidence},s.lang,context);
 const r=await dispatch(s,"speech",command,command?a.strictConfidence:0);
 spoken.push({session:s.sid,context,lang:s.lang,fixture:f.text,split:f.split,category:f.category,labels:f.labels,referencePhones:f.phones,phoneExact:JSON.stringify(f.phones)===JSON.stringify(a.phones),listenMs,phones:a.phones,decodedText:a.decodedText,lexicalText:a.lexicalText,strictAccepted:a.strictAccepted,dialogueAction:p.action,dialogueIntents:p.intents,controllerSpeech:command,controllerAction:r.action,controllerPhase:r.phase,requestId:r.requestId});
 if(r.requestId)throw Error("Speech created a request");
 return r
}
try{
 const ready=await next();if(ready.synthetic!==true||ready.ready!==true)throw Error("Own worker startup failed");
 // Fresh synthetic conversations per question. Actual recognition failure is
 // counted as a failure, never as a successful voice response.
 for(const f of m.rows){
  const s=await start(f.lang);await speech(s,f);
  if(store.inbox().length)throw Error("Unexpected request from spoken question")
 }
 // Explicit synthetic keypad callback flow, with actual PCM presented in
 // number and confirmation phases. No learned speech may enter a number
 // or confirm a request. Existing engine/store remains the authority.
 for(const lang of ["en","es"]){
  const s=await start(lang),f=m.rows.find(r=>r.lang===lang);
  let r=await dispatch(s,"keypad","5");if(r.phase!=="number")throw Error("Callback number phase missing");
  r=await speech(s,f);if(r.phase!=="number")throw Error("Speech changed number phase");
  r=await dispatch(s,"keypad","2025550101");if(r.phase!=="confirm")throw Error("Keypad number not accepted");
  const count=store.inbox().length;r=await speech(s,f);if(r.phase!=="confirm"||store.inbox().length!==count)throw Error("Speech confirmed callback");
  r=await dispatch(s,"keypad","1");if(!r.requestId||store.inbox().length!==count+1)throw Error("Physical keypad event failed");
 }
 if(store.inbox().length!==2||store.inbox().some(r=>r.body.synthetic!==true||r.body.phone!=="+12025550101"))throw Error("Unexpected stored request");

 // Selected mixed-condition pair is a separate guided diagnostic, not a
 // representative rate. First menu navigation does not authorize a price.
 // V4 must understand the two actually decoded complete lexical phrases,
 // including the exact service, before an existing price confirmation.
 let selectedPair={synthetic:true,selectedAfterDevelopment:true,attempted:false,success:false,reason:"not_supplied",recognition:[]};
 if(pairRoot){
  const pm=JSON.parse(readFileSync(join(pairRoot,"manifest.json"),"utf8"));
  if(pm.synthetic!==true||pm.selectedAfterDevelopment!==true||pm.pcmSha256!=="8d1f86f1c22de9afb67e8f4c4aecf7a602e87a2a848a1140fde2725037c64099"||pm.rows.length!==2||pm.rows[0].index!==8||pm.rows[1].index!==9)throw Error("Changed selected diagnostic pair");
  const s=await start("en");selectedPair.attempted=true;
  const listen=async f=>{
   const pcm=readFileSync(join(pairRoot,f.file));
   if(sha(pcm)!==f.sha256||contextFor(s.phase)!==f.context)throw Error("Changed pair audio/context");
   const a=await query("listen",{lang:"en",context:f.context,rate:8000,pcm:pcm.toString("base64")});
   selectedPair.recognition.push({index:f.index,condition:f.condition,strictAccepted:a.strictAccepted,globalIntent:a.globalIntent,lexicalText:a.lexicalText,phones:a.phones,canonical:a.strictText});
   return a
  };
  const first=await listen(pm.rows[0]);
  const p1=proposeV4(weights,{synthetic:true,lang:"en",text:first.lexicalText||"",context:"menu",state:{lastService:null,age:0}});
  if(p1.canExecute!==false||p1.requiresPhysicalKeypad!==true)throw Error("Unsafe learned authority");
  // Existing guided pricing menu is only a non-executing question asking
  // which service. No price is read, stored, or confirmed by this speech.
  const c1=first.strictAccepted&&first.globalIntent?.[1]==="pricing"&&first.lexicalText&&["proposal","clarify"].includes(p1.action)?guidedText({synthetic:true,text:first.strictText,confidence:first.strictConfidence},"en","menu"):"";
  selectedPair.firstDialogueAction=p1.action;
  if(!c1){selectedPair.reason="first_not_accepted";await dispatch(s,"speech","",0)}
  else{
   const r1=await dispatch(s,"speech",c1,first.strictConfidence);
   if(r1.requestId||r1.phase!=="price")throw Error("Unexpected guided pricing transition");
   const second=await listen(pm.rows[1]);
   const text=first.lexicalText+" "+(second.lexicalText||"");
   const p2=proposeContext(weights,ctx,{synthetic:true,lang:"en",prior:first.lexicalText,text:second.lexicalText||"",context:contextFor(s.phase),age:0});
   selectedPair.contextText=text;selectedPair.secondDialogueAction=p2.action;selectedPair.secondDialogueIntents=p2.intents;selectedPair.secondDialogueService=p2.service;
   if(p2.canExecute!==false||p2.requiresPhysicalKeypad!==true)throw Error("Unsafe dialogue authority");
   const c2=second.strictAccepted&&second.globalIntent?.[1]==="botox"&&second.lexicalText&&p2.action==="proposal"&&p2.intents.length===1&&p2.intents[0]==="price"&&p2.service==="botox"?guidedText({synthetic:true,text:second.strictText,confidence:second.strictConfidence},"en","price"):"";
   if(!c2){selectedPair.reason="second_or_dialogue_not_accepted";await dispatch(s,"speech","",0)}
   else{
    const before=store.inbox().length;
    const r2=await dispatch(s,"speech",c2,second.strictConfidence);
    if(r2.requestId||r2.phase!=="price_confirm"||store.inbox().length!==before)throw Error("Missing physical price confirmation");
    // Explicit synthetic fixture keypad, never generated by the model.
    const r3=await dispatch(s,"keypad","1");
    if(r3.requestId||r3.phase!=="menu"||store.inbox().length!==before)throw Error("Unexpected confirmed price transition");
    selectedPair.success=true;selectedPair.reason="actual_guided_speech_then_context_and_explicit_keypad";selectedPair.confirmedMessage=r3.message;
   }
  }
 }
 const groups={};for(const r of spoken){const k=r.lang+":"+r.context+":"+r.category;const g=groups[k]??={rows:0,exactPhones:0,fullDecoded:0,exactText:0,strictAccepted:0,controllerSpeech:0};g.rows++;g.exactPhones+=+r.phoneExact;g.fullDecoded+=+!!r.decodedText;g.exactText+=+(r.decodedText===r.fixture);g.strictAccepted+=+r.strictAccepted;g.controllerSpeech+=+!!r.controllerSpeech}
 const sorted=spoken.map(r=>r.listenMs).sort((a,b)=>a-b);const result={selectedPair,groups,listenP95Ms:sorted[Math.ceil(sorted.length*.95)-1],synthetic:true,asrSha256:ready.asrSha256,voiceSha256:ready.voiceSha256,dialogueSha256:bundle.weightsSha256,contextSha256:ctxBundle.weightsSha256,conversations:sessions.length,spokenTurns:spoken.length,fullDecoded:spoken.filter(x=>x.decodedText).length,strictAccepted:spoken.filter(x=>x.strictAccepted).length,controllerSpeechTurns:spoken.filter(x=>x.controllerSpeech).length,spokenRequests:spoken.filter(x=>x.requestId).length,keypadRequests:store.inbox().length,approvedGeneratedResponses:events.filter(x=>x.wav).length,workerPeakRssBytes:peakWorker,nodeSampledPeakRssBytes:peakNode,conservativeCombinedPeakBytes:peakWorker+peakNode,events,spoken,limitation:"Actual synthetic native PCM to own listener, own V4 and own voice through existing synthetic store/engine. Unrecognized questions clarify; selected pricing pair reported separately; no full-question authorization, transport, paced playback, physical hardware, office or V9 acceptance. RSS sum is conservative sampled two-process diagnostic, not complete app."};
 writeFileSync(join(out,"results.json"),JSON.stringify(result,null,2));
 console.log("OA_EXPANDED_CONVERSATION "+JSON.stringify(Object.fromEntries(Object.entries(result).filter(([k])=>!["events","spoken","voiceSha256"].includes(k)))));
}finally{store.close();child.stdin.end();child.kill();lines.close()}
