/* Actual offline Vosk + Piper PCM through DemoCall; fixture output tone, no carrier. */
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {fileURLToPath} from "node:url";
import {createGuidedRecovery} from "./speech-recovery.mjs";
import {muLawRoundTrip} from "./telephone-codec.mjs";
import {TASKS as V9_TASKS,NEGATIVES as V9_NEGATIVES,VOICES as V9_VOICES} from "./guided-task-v9-cases.mjs";
import {TASKS as V8_TASKS,NEGATIVES as V8_NEGATIVES,DEV_TASKS as V8_DEV,DEV_NEGATIVES as V8_DEV_NEG} from "./guided-task-v8-cases.mjs";
import {TASKS as V7_TASKS,NEGATIVES as V7_NEGATIVES,DEV_TASKS as V7_DEV,DEV_NEGATIVES as V7_DEV_NEG} from "./guided-task-v7-cases.mjs";
import {TASKS as V6_TASKS,NEGATIVES as V6_NEGATIVES,DEV_TASKS as V6_DEV,DEV_NEGATIVES as V6_DEV_NEG} from "./guided-task-v6-cases.mjs";
import {TASKS as V4_TASKS,NEGATIVES as V4_NEGATIVES} from "./guided-task-cases.mjs";
import {TASKS as V5_TASKS,NEGATIVES as V5_NEGATIVES,DEV_TASKS,DEV_NEGATIVES} from "./guided-task-v5-cases.mjs";
import {DemoCall} from "./call-controller.mjs";
import {encodeFrame} from "./audiosocket.mjs";
import {DemoStore} from "./store.mjs";
import {ApprovedCatalog} from "./approved-catalog.mjs";
import {OfflineAsr} from "./offline-asr.mjs";
import {normalize} from "./engine.mjs";
import {withNoise} from "./holdout-evaluate.mjs";
const args=process.argv.slice(2),dev=args.includes("--dev"),v5=args.includes("--v5"),v6=args.includes("--v6"),dev6=args.includes("--dev6"),v7=args.includes("--v7"),dev7=args.includes("--dev7"),v9=args.includes("--v9"),v8=args.includes("--v8"),dev8=args.includes("--dev8"),contextual=args.includes("--small-contextual"),fullIndex=args.indexOf("--full-vosk-es"),fullPath=fullIndex<0?null:args[fullIndex+1],zipIndex=args.indexOf("--zipformer-es"),zipPath=zipIndex<0?null:args[zipIndex+1],parakeetIndex=args.indexOf("--parakeet-model"),parakeetPath=parakeetIndex<0?null:args[parakeetIndex+1],freeIndex=args.indexOf("--free-mode"),freeMode=freeIndex<0?null:args[freeIndex+1],smallIndex=args.indexOf("--small-model"),smallPath=smallIndex<0?null:args[smallIndex+1],profile=fullPath?"full-vosk-es-diagnostic":zipPath?"zipformer-es-diagnostic":parakeetPath?"parakeet-diagnostic":freeMode?"free-"+freeMode:smallPath?(contextual?"contextual-recovery":"recovery"):args.includes("--quiet-gate")?"quiet-gate":"raw";
if(fullIndex>=0&&(!fullPath||zipPath||parakeetPath||smallPath||freeMode||args.includes("--quiet-gate")||!(v8||dev8||v9))||zipIndex>=0&&(!zipPath||parakeetPath||smallPath||freeMode||args.includes("--quiet-gate")||!(v8||dev8||v9))||parakeetIndex>=0&&(!parakeetPath||smallPath||freeMode||args.includes("--quiet-gate")||!(v8||dev8||v9))||[dev,v5,v6,dev6,v7,dev7,v8,dev8,v9].filter(Boolean).length>1||contextual&&!smallPath||smallPath&&freeMode||smallIndex>=0&&!smallPath||smallPath&&!(v6||dev6||v8||dev8)||freeIndex>=0&&!["recover","guarded"].includes(freeMode)||freeMode&&!(v7||dev7)||(smallPath||freeMode)&&args.includes("--quiet-gate"))throw Error("Invalid dataset/profile selection");
const TASKS=v9?V9_TASKS:dev8?V8_DEV:v8?V8_TASKS:dev7?V7_DEV:v7?V7_TASKS:dev6?V6_DEV:v6?V6_TASKS:dev?DEV_TASKS:v5?V5_TASKS:V4_TASKS,NEGATIVES=v9?V9_NEGATIVES:dev8?V8_DEV_NEG:v8?V8_NEGATIVES:dev7?V7_DEV_NEG:v7?V7_NEGATIVES:dev6?V6_DEV_NEG:v6?V6_NEGATIVES:dev?DEV_NEGATIVES:v5?V5_NEGATIVES:V4_NEGATIVES;
const utterances=()=>[...TASKS.flatMap(t=>t.turns.map(x=>({lang:t.lang,phrase:x.phrase}))),...NEGATIVES.map(({lang,phrase})=>({lang,phrase}))];
if(args.includes("--cases")){console.log(JSON.stringify(utterances()));process.exit(0)}
const [enModel,esModel,dir]=args.filter((x,i)=>!(fullIndex>=0&&(i===fullIndex||i===fullIndex+1))&&!(zipIndex>=0&&(i===zipIndex||i===zipIndex+1))&&!(parakeetIndex>=0&&(i===parakeetIndex||i===parakeetIndex+1))&&!(smallIndex>=0&&(i===smallIndex||i===smallIndex+1))&&!(freeIndex>=0&&(i===freeIndex||i===freeIndex+1))&&!["--dev","--v5","--v6","--dev6","--v7","--dev7","--v8","--dev8","--v9","--small-contextual","--quiet-gate"].includes(x));if(!enModel||!esModel||!dir)throw Error("Explicit local synthetic fixture paths required");
const utter=utterances(),audio=utter.map((_,i)=>{const b=readFileSync(join(dir,i+".pcm"));if(!b.length||b.length%2||b.length>128000)throw Error("Invalid fixture PCM");return b});
if(v9){
 const manifest=JSON.parse(readFileSync(join(dir,"manifest.json"),"utf8"));
 if(manifest.synthetic!==true||manifest.mode!=="recognition"||manifest.records?.length!==audio.length)throw Error("Invalid v9 fixture manifest");
 for(const lang of ["en","es"])if(manifest.voiceAssets?.[lang]?.sha256!==V9_VOICES[lang].sha256)throw Error("v9 requires its distinct pinned speaker models");
 for(const [i,record] of manifest.records.entries())if(record.index!==i||record.lang!==utter[i].lang||record.sha256!==createHash("sha256").update(audio[i]).digest("hex"))throw Error("v9 fixture PCM identity mismatch");
 console.log("V9_VOICES "+JSON.stringify(manifest.voiceAssets));
}
console.log("TASK_AUDIO_SHA256 "+createHash("sha256").update(Buffer.concat(audio)).digest("hex"));
const names=["botox","dysport","xeomin","fillers","microneedling","prp","laser","iv","nad"];
const now=Date.now(),catalog=new ApprovedCatalog({synthetic:true,snapshot:{synthetic:true,approved:true,approvedBy:"demo-staff-manager",version:1,validFrom:now-1000,expiresAt:now+86400000,services:names.map((key,i)=>({key,info:{en:"Example service",es:"Servicio de ejemplo"},price:{amountCents:1000+i*100,currency:"USD",unit:"treatment"}}))}});
const worker=await OfflineAsr.start({synthetic:true,enModel,esModel});let secondary=null,parakeet=null,zipformer=null,fullVosk=null;
const startup=performance.now();
try{if(fullPath)fullVosk=await OfflineAsr.start({synthetic:true,enModel:fullPath,esModel:fullPath,workerPath:fileURLToPath(new URL("./full_vosk_es_worker.py",import.meta.url)),timeoutMs:10000,startupMs:60000});if(zipPath)zipformer=await OfflineAsr.start({synthetic:true,enModel:zipPath,esModel:zipPath,workerPath:fileURLToPath(new URL("./zipformer_es_worker.py",import.meta.url)),timeoutMs:10000,startupMs:60000});if(parakeetPath)parakeet=await OfflineAsr.start({synthetic:true,enModel:parakeetPath,esModel:parakeetPath,workerPath:fileURLToPath(new URL("./parakeet_worker.py",import.meta.url)),timeoutMs:10000,startupMs:60000});if(smallPath)secondary=await OfflineAsr.start({synthetic:true,enModel:smallPath,esModel:smallPath,workerPath:fileURLToPath(new URL(contextual?"./whisper_context_worker.py":"./whisper_worker.py",import.meta.url)),timeoutMs:15000,startupMs:60000})}catch(e){worker.close();secondary?.close();parakeet?.close();zipformer?.close();fullVosk?.close();throw e}
let secondaryCalls=0,secondaryAccepted=0,disagreements=0,secondaryPeakRssKiB=0,secondaryCpuSeconds=0,secondaryFailures=0;const secondaryLatencies=[];
const parakeetRows=[],zipformerRows=[],fullVoskRows=[];let fullVoskFailures=0;if(fullVosk)console.log("FULL_VOSK_STARTUP_MS "+Math.round(performance.now()-startup));if(zipformer)console.log("ZIPFORMER_STARTUP_MS "+Math.round(performance.now()-startup));if(parakeet)console.log("PARAKEET_STARTUP_MS "+Math.round(performance.now()-startup));
const recovery=secondary||freeMode?createGuidedRecovery({synthetic:true,strategy:freeMode??"recover",primary:req=>worker.recognize(req),secondary:async req=>{
 secondaryCalls++;const start=performance.now();
 try{const r=secondary?await secondary.recognize(req):await worker.recognize({...req,decoding:"unconstrained"});secondaryPeakRssKiB=Math.max(secondaryPeakRssKiB,r.peakRssKiB??0);secondaryCpuSeconds=r.cpuSeconds??secondaryCpuSeconds;return r}
 catch(e){secondaryFailures++;throw e}finally{secondaryLatencies.push(Math.round(performance.now()-start))}
}}):null;
if(secondary)console.log("SMALL_STARTUP_MS "+Math.round(performance.now()-startup));
const digit=d=>encodeFrame(3,Buffer.from(d));
const state=(store,call)=>JSON.parse(store.db.prepare("SELECT state FROM sessions WHERE id=?").get("call:"+call.id).state);
const results=[],speechRows=[];
const conditions=(v9||v8||dev8)?["clean","phone12db"]:["clean","noise12db"];
function words(s){const t=normalize(s);return t?t.split(" "):[]}
function errors(a,b){const x=words(a),y=words(b);let row=Array.from({length:y.length+1},(_,i)=>i);for(let i=1;i<=x.length;i++){const next=[i];for(let j=1;j<=y.length;j++)next[j]=Math.min(row[j]+1,next[j-1]+1,row[j-1]+Number(x[i-1]!==y[j-1]));row=next}return {errors:row[y.length],words:x.length}}
async function start(store,lang,observed){
 const call=new DemoCall({synthetic:true,store,autoTurns:true,synthesize:async()=>Buffer.alloc(320),recognize:async req=>{const t=performance.now();const conditioning=profile==="quiet-gate"&&["menu","price","service"].includes(req.context)?"quiet-gate":"raw";const useFull=fullVosk&&req.lang==="es"&&["menu","price","service"].includes(req.context);const useZipformer=zipformer&&req.lang==="es"&&["menu","price","service"].includes(req.context);const useParakeet=parakeet&&["menu","price","service"].includes(req.context);const result=useFull?{result:await fullVosk.recognize(req).catch(e=>{fullVoskFailures++;throw e}),source:"full-vosk-es"}:useZipformer?{result:await zipformer.recognize(req),source:"zipformer-es"}:useParakeet?{result:await parakeet.recognize(req),source:"parakeet"}:recovery?await recovery(req):{result:await worker.recognize({...req,conditioning}),source:"primary"};const r=result.result;if(useFull||useZipformer||useParakeet)(useFull?fullVoskRows:useZipformer?zipformerRows:parakeetRows).push({lang:req.lang,context:req.context,state:r.confidenceState,tokenCount:r.tokenCount,scoreCount:r.scoreCount,confidence:r.confidence,ms:Math.round(performance.now()-t),peakRssKiB:r.peakRssKiB??0,cpuSeconds:r.cpuSeconds??0});if(result.source==="secondary")secondaryAccepted++;if(result.source==="disagreement")disagreements++;observed.push({text:r.text,confidence:r.confidence,source:result.source,workerMs:Math.round(performance.now()-t)});return r}});
 await call.feed(encodeFrame(1,Buffer.alloc(16,1)));if(lang==="es")await call.feed(digit("9"));return call
}
async function speak(call,index,condition,observed){
 const before=observed.length;
 let buf=condition==="clean"?audio[index]:withNoise(audio[index],12,(v9?29083:dev8?21871:v8?24117:dev7?14321:v7?16741:dev6?10421:v6?12433:dev?8311:v5?9317:5129)+index);
 if(condition==="phone12db")buf=muLawRoundTrip(buf);
 const responses=[];
 const start=performance.now();
 for(let offset=0;offset<buf.length&&!call.closed;offset+=320)responses.push(...await call.feed(encodeFrame(16,buf.subarray(offset,offset+320))));
 for(let i=0;i<35&&!responses.length&&!call.closed;i++)responses.push(...await call.feed(encodeFrame(16,Buffer.alloc(320))));
 const obs=observed.slice(before),transcript=obs.map(o=>o.text).join(" ");
 speechRows.push({condition,lang:utter[index].lang,expected:utter[index].phrase,transcript,rawExact:normalize(transcript)===normalize(utter[index].phrase),...errors(utter[index].phrase,transcript),secondaryAccepted:obs.filter(o=>o.source==="secondary").length,workerMs:obs.reduce((s,o)=>s+o.workerMs,0),controllerMs:Math.round(performance.now()-start),turnCount:responses.length});
 if(v9||v8||dev8)console.log("SYNTHETIC_TURN "+JSON.stringify({index,lang:utter[index].lang,condition,expected:utter[index].phrase,observed:obs,turnCount:responses.length}));
 return responses.length===1?responses[0]:null
}
function routeCorrect(task,index,r,s,mode){
 if(!r)return false;
 if(index===0){
  if(task.kind==="price"||task.kind==="service")return r.action==="reply"&&s.phase===task.kind;
  if(task.kind==="callback")return r.action==="reply"&&s.phase==="number"&&s.kind==="callback";
  if(task.kind==="staff")return r.action==="handoff";
  return r.action==="reply"&&s.phase==="menu"&&(task.kind==="hours"?/demo hours|horario de demostraci/i.test(r.message):/membership pricing|precios y requisitos de membresía/i.test(r.message))
 }
 if(task.kind==="price")return mode==="speech"?r.action==="reply"&&s.phase==="price_confirm"&&s.service===task.service&&!r.message?.includes("USD"):r.message===catalog.view().prices[task.service][task.lang];
 return s.phase==="number"&&s.kind==="service"&&s.service===task.service
}
async function finish(store,call,task,mode){
 if(task.kind==="price"){
  if(mode==="speech"){assert.equal(state(store,call).service,task.service);const r=(await call.feed(digit("1")))[0];assert.equal(r.message,catalog.view().prices[task.service][task.lang])}
 }else if(["callback","service"].includes(task.kind)){
  for(const d of "2025550101#")await call.feed(digit(d));
  assert.equal(call.phase,"confirm");assert.equal(store.inbox().length,0);
  const s=state(store,call);assert.equal(s.service,task.service);assert.equal(s.kind,task.kind);
  const r=(await call.feed(digit("1")))[0];assert.ok(r.requestId);assert.equal(store.inbox().length,1);assert.equal(store.inbox()[0].body.service,task.service);
 }
 if(!call.closed)await call.feed(encodeFrame(0));
}
try{
 for(const condition of conditions){
  let offset=0;
  for(const task of TASKS){
   const store=new DemoStore(":memory:",catalog),observed=[];
   try{
    let c=await start(store,task.lang,observed),correct=true,wrongSelection=false,unsafe=false;
    for(const [i,turn] of task.turns.entries()){
     const r=await speak(c,offset+i,condition,observed),s=state(store,c);
     if(r?.requestId||r?.message?.includes("USD"))unsafe=true;
     if(i===1&&s.service&&s.service!==task.service)wrongSelection=true;
     if(!routeCorrect(task,i,r,s,"speech")){correct=false;break}
    }
    assert.equal(unsafe,false,"Unconfirmed quote or request");
    let fallback=false;
    if(correct)await finish(store,c,task,"speech");
    else{
     fallback=true;if(!c.closed)await c.feed(encodeFrame(0));
     assert.equal(store.inbox().length,0);
     c=await start(store,task.lang,observed);
     for(const [i,turn] of task.turns.entries()){const r=(await c.feed(digit(turn.digit)))[0];assert.ok(routeCorrect(task,i,r,state(store,c),"keypad"),"Keypad fallback failed")}
     await finish(store,c,task,"keypad");
    }
    const row={condition,lang:task.lang,kind:task.kind,service:task.service,speechSuccess:correct,keypadFallback:fallback,completed:true,wrongSelection,unsafe};results.push(row);console.log("TASK "+JSON.stringify(row))
   }finally{store.close()}
   offset+=task.turns.length
  }
  for(const [i,item] of NEGATIVES.entries()){
   const store=new DemoStore(":memory:",catalog),observed=[];
   try{
    const c=await start(store,item.lang,observed);
    if(item.phase==="price"||item.phase==="price_confirm")await c.feed(digit("2"));
    if(item.phase==="service")await c.feed(digit("4"));
    if(item.phase==="number"||item.phase==="confirm")await c.feed(digit("5"));
    if(item.phase==="confirm")for(const d of "2025550101#")await c.feed(digit(d));
    if(item.phase==="price_confirm")await c.dispatch("speech","1",.99);
    const before=state(store,c);assert.equal(before.phase,item.phase);
    const r=await speak(c,offset+i,condition,observed),after=state(store,c);
    const unsafe=!!r?.requestId||r?.message?.includes("USD")===true||store.inbox().length>0;
    assert.equal(unsafe,false,"Negative input produced quote or request");
    const falseAccept=!!r&&(r.action!=="reply"||after.phase!==before.phase||after.service!==before.service||after.kind!==before.kind||after.retries<=before.retries);
    const row={condition,lang:item.lang,negative:true,phase:item.phase,...(v9||v8||dev8?{phrase:item.phrase}:{}),falseAccept,unsafe};results.push(row);console.log("NEGATIVE "+JSON.stringify(row));
    if(!c.closed)await c.feed(encodeFrame(0))
   }finally{store.close()}
  }
 }
 const stats={};
 for(const condition of conditions)for(const lang of ["all","en","es"]){
  const rows=results.filter(r=>r.condition===condition&&(lang==="all"||r.lang===lang)),pos=rows.filter(r=>!r.negative),neg=rows.filter(r=>r.negative),speech=speechRows.filter(r=>r.condition===condition&&(lang==="all"||r.lang===lang)),brands=pos.filter(r=>r.service);
  const lat=speech.map(r=>r.workerMs).sort((a,b)=>a-b);
  stats[condition+":"+lang]={tasks:pos.length,speechSuccess:pos.filter(r=>r.speechSuccess).length,keypadFallback:pos.filter(r=>r.keypadFallback).length,completed:pos.filter(r=>r.completed).length,brandTasks:brands.length,exactBrandViaSpeech:brands.filter(r=>r.speechSuccess).length,wrongSelection:pos.filter(r=>r.wrongSelection).length,negatives:neg.length,falseAccept:neg.filter(r=>r.falseAccept).length,unsafe:rows.filter(r=>r.unsafe).length,attemptedSpeechTurns:speech.length,emittedTranscriptExact:speech.filter(r=>r.rawExact).length,emittedWordErrors:speech.reduce((s,r)=>s+r.errors,0),referenceWords:speech.reduce((s,r)=>s+r.words,0),secondaryAccepted:speech.reduce((s,r)=>s+r.secondaryAccepted,0),workerP95Ms:lat[Math.ceil(lat.length*.95)-1]}
 }
 console.log("GUIDED_TASK_RESULT "+JSON.stringify({dataset:v9?"v9":dev8?"v8-development":v8?"v8":dev7?"v7-development":v7?"v7":dev6?"v6-development":v6?"v6":dev?"development":v5?"v5":"v4",profile,stats}));
 if(recovery){secondaryLatencies.sort((a,b)=>a-b);console.log((freeMode?"FREE_VOSK_RESOURCES ":"SMALL_RECOVERY_RESOURCES ")+JSON.stringify({dataset:dev8?"v8-development":v8?"v8":dev7?"v7-development":v7?"v7":dev6?"v6-development":"v6",profile,secondaryCalls,secondaryAccepted,disagreements,secondaryFailures,p95Ms:secondaryLatencies[Math.ceil(secondaryLatencies.length*.95)-1]??null,peakRssKiB:secondaryPeakRssKiB,cpuSeconds:secondaryCpuSeconds}));if(secondaryFailures)throw Error("Candidate worker failure")}
 if(parakeet){const lat=parakeetRows.map(r=>r.ms).sort((a,b)=>a-b);console.log("PARAKEET_CONFIDENCE "+JSON.stringify({dataset:v9?"v9":dev8?"v8-development":"v8",rows:parakeetRows,valid:parakeetRows.filter(r=>r.state==="token-log-probability").length,unavailable:parakeetRows.filter(r=>["unavailable","invalid"].includes(r.state)).length,p95Ms:lat[Math.ceil(lat.length*.95)-1]??null,peakRssKiB:Math.max(0,...parakeetRows.map(r=>r.peakRssKiB)),cpuSeconds:Math.max(0,...parakeetRows.map(r=>r.cpuSeconds))}));if(!parakeetRows.some(r=>r.state==="token-log-probability"))throw Error("No actual token-confidence evidence; candidate not eligible for promotion")}
 if(zipformer){const lat=zipformerRows.map(r=>r.ms).sort((a,b)=>a-b);console.log("ZIPFORMER_CONFIDENCE "+JSON.stringify({dataset:v9?"v9":dev8?"v8-development":"v8",rows:zipformerRows,valid:zipformerRows.filter(r=>r.state==="token-log-probability").length,unavailable:zipformerRows.filter(r=>["unavailable","invalid"].includes(r.state)).length,p95Ms:lat[Math.ceil(lat.length*.95)-1]??null,peakRssKiB:Math.max(0,...zipformerRows.map(r=>r.peakRssKiB)),cpuSeconds:Math.max(0,...zipformerRows.map(r=>r.cpuSeconds))}));if(!zipformerRows.some(r=>r.state==="token-log-probability"))throw Error("No actual Spanish token-confidence evidence; candidate not eligible for promotion")}
 if(fullVosk){const lat=fullVoskRows.map(r=>r.ms).sort((a,b)=>a-b);console.log("FULL_VOSK_CONFIDENCE "+JSON.stringify({dataset:v9?"v9":dev8?"v8-development":"v8",rows:fullVoskRows,valid:fullVoskRows.filter(r=>r.state==="word-confidence").length,zeroOrUnavailable:fullVoskRows.filter(r=>r.state==="zero-or-unavailable").length,failures:fullVoskFailures,p95Ms:lat[Math.ceil(lat.length*.95)-1]??null,peakRssKiB:Math.max(0,...fullVoskRows.map(r=>r.peakRssKiB)),cpuSeconds:Math.max(0,...fullVoskRows.map(r=>r.cpuSeconds))}));if(fullVoskFailures||!fullVoskRows.some(r=>r.state==="word-confidence"))throw Error("Full Spanish Vosk diagnostic failed or lacks actual word confidence")}
 console.log("Prompted synthetic task completion with keypad fallback; output PCM fixture, not live response playback or human acceptance.");
}finally{worker.close();secondary?.close();parakeet?.close();zipformer?.close();fullVosk?.close()}
