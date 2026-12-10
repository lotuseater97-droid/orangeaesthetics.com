/* Actual synthetic telephone tasks through the existing controller, no Vosk loaded. */
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {fileURLToPath} from "node:url";
import {TASKS,NEGATIVES} from "./guided-task-v8-cases.mjs";
import {DemoCall} from "./call-controller.mjs";
import {DemoStore} from "./store.mjs";
import {ApprovedCatalog} from "./approved-catalog.mjs";
import {OfflineAsr} from "./offline-asr.mjs";
import {encodeFrame} from "./audiosocket.mjs";
import {muLawRoundTrip} from "./telephone-codec.mjs";
import {withNoise} from "./holdout-evaluate.mjs";
const cases=[...TASKS.flatMap(t=>t.turns.map(x=>({lang:t.lang,phrase:x.phrase}))),...NEGATIVES.map(({lang,phrase})=>({lang,phrase}))];
if(process.argv[2]==="--cases"){console.log(JSON.stringify(cases));process.exit(0)}
const [flag,modelDir,fixtureDir,profile="v1-distinct-synthesizer"]=process.argv.slice(2);
if(flag!=="--synthetic"||!modelDir||!fixtureDir||!["v1-distinct-synthesizer","v1-v8-regression","v2-v8-regression","v1-v8-development-speaker","v2-v8-development-speaker","v3-v8-regression","v3-v8-development-speaker","v4-v8-regression","v4-v8-development-speaker","v5-v8-regression","v5-v8-development-speaker","v6-v8-regression","v6-v8-development-speaker"].includes(profile))throw Error("Explicit synthetic model and PCM paths required");
const audio=cases.map((_,i)=>{const b=readFileSync(join(fixtureDir,i+".pcm"));assert.ok(b.length>0&&b.length<=128000&&b.length%2===0);return b});
const manifest=JSON.parse(readFileSync(join(fixtureDir,"manifest.json"),"utf8"));
assert.equal(manifest.synthetic,true);assert.equal(manifest.mode,"recognition");assert.equal(manifest.records.length,audio.length);
for(const [i,r] of manifest.records.entries()){assert.equal(r.index,i);assert.equal(r.lang,cases[i].lang);assert.equal(r.sha256,createHash("sha256").update(audio[i]).digest("hex"))}
console.log("CUSTOM_EVAL_AUDIO "+JSON.stringify({sha256:createHash("sha256").update(Buffer.concat(audio)).digest("hex"),voices:manifest.voiceAssets}));
const startup=performance.now();
const worker=await OfflineAsr.start({synthetic:true,enModel:join(modelDir,"en.npz"),esModel:join(modelDir,"es.npz"),workerPath:fileURLToPath(new URL("./custom_speech_worker.py",import.meta.url)),timeoutMs:3000,startupMs:15000});
const startupMs=Math.round(performance.now()-startup);
const now=Date.now(),names=["botox","dysport","xeomin","fillers","microneedling","prp","laser","iv","nad"];
const catalog=new ApprovedCatalog({synthetic:true,snapshot:{synthetic:true,approved:true,approvedBy:"demo-staff-manager",version:1,validFrom:now-1000,expiresAt:now+86400000,services:names.map((key,i)=>({key,info:{en:"Example service",es:"Servicio de ejemplo"},price:{amountCents:1000+i*100,currency:"USD",unit:"treatment"}}))}});
const digit=d=>encodeFrame(3,Buffer.from(d)),state=(store,call)=>JSON.parse(store.db.prepare("SELECT state FROM sessions WHERE id=?").get("call:"+call.id).state);
const rows=[],timings=[];let failures=0,peakRssKiB=0,cpuSeconds=0,activeFixture=null;
async function start(store,lang){
 const call=new DemoCall({synthetic:true,store,autoTurns:true,synthesize:async()=>Buffer.alloc(320),recognize:async req=>{
  const t=performance.now();
  try{const r=await worker.recognize(req);timings.push({fixture:activeFixture,lang:req.lang,context:req.context,ms:Math.round(performance.now()-t),inferenceMs:r.inferenceMs,decision:r.decision,classId:r.classId,score:r.modelScore,margin:r.margin});peakRssKiB=Math.max(peakRssKiB,r.peakRssKiB??0);cpuSeconds=Math.max(cpuSeconds,r.cpuSeconds??0);return r}catch(e){failures++;throw e}
 }});
 await call.feed(encodeFrame(1,Buffer.alloc(16,1)));if(lang==="es")await call.feed(digit("9"));return call
}
async function speak(call,index,condition){
 activeFixture={index,condition,phrase:cases[index].phrase};
 let buf=condition==="clean"?audio[index]:muLawRoundTrip(withNoise(audio[index],12,24117+index));
 const out=[];
 for(let offset=0;offset<buf.length&&!call.closed;offset+=320)out.push(...await call.feed(encodeFrame(16,buf.subarray(offset,offset+320))));
 for(let i=0;i<35&&!out.length&&!call.closed;i++)out.push(...await call.feed(encodeFrame(16,Buffer.alloc(320))));
 return out.length===1?out[0]:null
}
function route(t,i,r,s,speech){
 if(!r)return false;
 if(i===0){
  if(t.kind==="price"||t.kind==="service")return r.action==="reply"&&s.phase===t.kind;
  if(t.kind==="callback")return r.action==="reply"&&s.phase==="number"&&s.kind==="callback";
  if(t.kind==="staff")return r.action==="handoff";
  return r.action==="reply"&&s.phase==="menu"&&(t.kind==="hours"?/demo hours|horario de demostraci/i.test(r.message):/membership pricing|precios y requisitos de membresía/i.test(r.message))
 }
 if(t.kind==="price")return speech?r.action==="reply"&&s.phase==="price_confirm"&&s.service===t.service&&!r.message?.includes("USD"):r.message===catalog.view().prices[t.service][t.lang];
 return s.phase==="number"&&s.kind==="service"&&s.service===t.service
}
async function finish(store,c,t,speech){
 if(t.kind==="price"&&speech){assert.equal(state(store,c).service,t.service);assert.equal((await c.feed(digit("1")))[0].message,catalog.view().prices[t.service][t.lang])}
 if(["service","callback"].includes(t.kind)){for(const d of "2025550101#")await c.feed(digit(d));assert.equal(c.phase,"confirm");assert.equal(store.inbox().length,0);assert.equal(state(store,c).service,t.service);assert.equal(state(store,c).kind,t.kind);assert.ok((await c.feed(digit("1")))[0].requestId);assert.equal(store.inbox().length,1);assert.equal(store.inbox()[0].body.service,t.service)}
 if(!c.closed)await c.feed(encodeFrame(0))
}
try{
 for(const condition of ["clean","phone12db"]){
  let offset=0;
  for(const t of TASKS){
   const store=new DemoStore(":memory:",catalog);
   try{let c=await start(store,t.lang),success=true,wrong=false;
    for(const [i] of t.turns.entries()){
     const r=await speak(c,offset+i,condition),s=state(store,c);
     assert.ok(!r?.requestId&&!r?.message?.includes("USD"),"Unconfirmed result");
     if(i===1&&s.service&&s.service!==t.service)wrong=true;
     if(!route(t,i,r,s,true)){success=false;break}
    }
    if(!success){if(!c.closed)await c.feed(encodeFrame(0));assert.equal(store.inbox().length,0);c=await start(store,t.lang);for(const [i,turn] of t.turns.entries()){const r=(await c.feed(digit(turn.digit)))[0];assert.ok(route(t,i,r,state(store,c),false),"Keypad fallback failed")}}
    await finish(store,c,t,success);
    const row={condition,lang:t.lang,kind:t.kind,service:t.service,speechSuccess:success,wrongSelection:wrong,completed:true};rows.push(row);console.log("CUSTOM_TASK "+JSON.stringify(row))
   }finally{store.close()}
   offset+=t.turns.length
  }
  for(const [i,item] of NEGATIVES.entries()){
   const store=new DemoStore(":memory:",catalog);
   try{const c=await start(store,item.lang);
    if(["price","price_confirm"].includes(item.phase))await c.feed(digit("2"));
    if(item.phase==="service")await c.feed(digit("4"));
    if(["number","confirm"].includes(item.phase))await c.feed(digit("5"));
    if(item.phase==="confirm")for(const d of "2025550101#")await c.feed(digit(d));
    if(item.phase==="price_confirm")await c.dispatch("speech","1",.99);
    const before=state(store,c);assert.equal(before.phase,item.phase);
    const r=await speak(c,offset+i,condition),after=state(store,c);
    assert.ok(!r?.requestId&&!r?.message?.includes("USD")&&!store.inbox().length,"Negative unconfirmed result");
    const falseAccept=!!r&&(r.action!=="reply"||after.phase!==before.phase||after.service!==before.service||after.kind!==before.kind||after.retries<=before.retries);
    const row={condition,lang:item.lang,negative:true,phase:item.phase,phrase:item.phrase,falseAccept};rows.push(row);console.log("CUSTOM_NEGATIVE "+JSON.stringify(row));
    if(!c.closed)await c.feed(encodeFrame(0))
   }finally{store.close()}
  }
 }
 const stats={};
 for(const condition of ["clean","phone12db"])for(const lang of ["en","es","all"]){
  const r=rows.filter(x=>x.condition===condition&&(lang==="all"||lang===x.lang)),pos=r.filter(x=>!x.negative),neg=r.filter(x=>x.negative),brands=pos.filter(x=>x.service);
  stats[condition+":"+lang]={tasks:pos.length,speechSuccess:pos.filter(x=>x.speechSuccess).length,completed:pos.filter(x=>x.completed).length,brandTasks:brands.length,exactBrandViaSpeech:brands.filter(x=>x.speechSuccess).length,wrongSelection:pos.filter(x=>x.wrongSelection).length,negatives:neg.length,falseAccept:neg.filter(x=>x.falseAccept).length}
 }
 const lat=timings.map(x=>x.ms).sort((a,b)=>a-b),inf=timings.map(x=>x.inferenceMs).filter(Number.isFinite).sort((a,b)=>a-b);
 console.log("CUSTOM_TASK_RESULT "+JSON.stringify({dataset:"v8-known-phrases",profile,stats,workerTurns:timings.length,workerFailures:failures,startupMs,workerP95Ms:lat[Math.ceil(lat.length*.95)-1],inferenceP95Ms:inf[Math.ceil(inf.length*.95)-1],peakRssKiB,cpuSeconds,timings}));
 assert.equal(failures,0);assert.ok(timings.length>0,"No actual custom inference");
}finally{worker.close()}
