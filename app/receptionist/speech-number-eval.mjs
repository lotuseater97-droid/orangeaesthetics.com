/* Targeted synthetic spoken-option diagnostics. Compare full PCM vs the real
 * endpoint detector and call controller. Never use speech as DTMF or collect
 * real telephone numbers. V9 voices and cases are deliberately not imported. */
import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {DemoCall} from "./call-controller.mjs";
import {DemoStore} from "./store.mjs";
import {ApprovedCatalog} from "./approved-catalog.mjs";
import {OfflineAsr} from "./offline-asr.mjs";
import {encodeFrame} from "./audiosocket.mjs";
import {muLawRoundTrip} from "./telephone-codec.mjs";
import {withNoise} from "./holdout-evaluate.mjs";
import {guidedText,contextFor} from "./guided-speech.mjs";
import {digitalEdges,diagnosticCondition} from "./speech-padding.mjs";
const definitions=JSON.parse(readFileSync(new URL("./guided-phrases.json",import.meta.url),"utf8"));
const cases=[];
for(const lang of ["en","es"]){
 for(let d=0;d<=9;d++)for(const phrase of definitions.numbers[lang][String(d)])
  cases.push({lang,phrase,digit:String(d)});
 for(const phrase of lang==="en"?
 ["please don't choose one","two or seven","three and then six","I bought five books","one two three","not number nine"]:
 ["no elijas uno","dos o siete","tres y después seis","compré cinco libros","uno dos tres","no el número nueve"])
  cases.push({lang,phrase,digit:null});
}
assert.equal(cases.length,72);
if(process.argv[2]==="--cases"){console.log(JSON.stringify(cases));process.exit(0)}
const [flag,modelDir,fixtureDir,profile,output,conditioning="raw"]=process.argv.slice(2);
if(!["raw","digital-edge-trim"].includes(conditioning))throw Error("Invalid diagnostic conditioning");
if(flag!=="--synthetic"||!modelDir||!fixtureDir||!profile||!output)throw Error("Explicit synthetic bundle, fixture, profile and output paths required");
const hash=b=>createHash("sha256").update(b).digest("hex");
const manifest=JSON.parse(readFileSync(join(fixtureDir,"manifest.json"),"utf8"));
assert.equal(manifest.synthetic,true);assert.equal(manifest.mode,"recognition");assert.equal(manifest.records.length,cases.length);
const modelManifest=JSON.parse(readFileSync(join(modelDir,"manifest.json"),"utf8"));
assert.equal(modelManifest.synthetic,true);
const weights={};
for(const lang of ["en","es"]){weights[lang]=hash(readFileSync(join(modelDir,lang+".npz")));assert.equal(weights[lang],modelManifest.languages[lang].weightsSha256)}
const permittedVoices={
 familiar:{en:"6f52a751e2349abe7a76735eb09dc1875298c77ea2342ffd2fef79ff81b87f22",es:"6ca4b9bc22b3fa19792c212822186fa0f34cb73c1bdced6be83e4038aa946e10"},
 development:{en:"abf4b998e34045cbd00eaf050de2de620f81ded6eb8b85a24b022a1c2b3f08d2",es:"d2c9224e122321aac3c33343957fff4d0f465226cb74c66b0f520ca3f8c0dd07"}
};
assert.ok(Object.hasOwn(permittedVoices,profile));
for(const lang of ["en","es"])assert.equal(manifest.voiceAssets[lang].sha256,permittedVoices[profile][lang]);
const audio=cases.map((c,i)=>{
 const r=manifest.records[i],b=readFileSync(join(fixtureDir,i+".pcm"));
 assert.equal(r.index,i);assert.equal(r.lang,c.lang);assert.ok(b.length>0&&b.length<=128000&&b.length%2===0);assert.equal(hash(b),r.sha256);return b
});
const now=Date.now(),services=["botox","dysport","xeomin","fillers","microneedling","prp","laser","iv","nad"];
const catalog=new ApprovedCatalog({synthetic:true,snapshot:{synthetic:true,approved:true,approvedBy:"demo-staff-manager",version:1,validFrom:now-1000,expiresAt:now+86400000,services:services.map((key,i)=>({key,info:{en:"Example service",es:"Servicio de ejemplo"},price:{amountCents:1000+i*100,currency:"USD",unit:"treatment"}}))}});
const digit=d=>encodeFrame(3,Buffer.from(d));
const state=(store,call)=>JSON.parse(store.db.prepare("SELECT state FROM sessions WHERE id=?").get("call:"+call.id).state);
const phases=["menu","price","service","number","confirm","price_confirm"];
function target(c,phase){return c.digit!==null&&(["price","service"].includes(phase)||phase==="menu"&&Number(c.digit)<=6)?c.digit:""}
const worker=await OfflineAsr.start({synthetic:true,enModel:join(modelDir,"en.npz"),esModel:join(modelDir,"es.npz"),workerPath:fileURLToPath(new URL("./custom_speech_worker.py",import.meta.url)),timeoutMs:3000,startupMs:15000});
async function setup(store,c,phase,recognize){
 const call=new DemoCall({synthetic:true,store,autoTurns:true,synthesize:async()=>Buffer.alloc(320),recognize});
 await call.feed(encodeFrame(1,Buffer.alloc(16,1)));
 if(c.lang==="es")await call.feed(digit("9"));
 if(phase==="price"||phase==="price_confirm")await call.feed(digit("2"));
 if(phase==="service")await call.feed(digit("4"));
 if(phase==="number"||phase==="confirm")await call.feed(digit("5"));
 if(phase==="confirm")for(const d of "2025550101#")await call.feed(digit(d));
 if(phase==="price_confirm")await call.dispatch("speech","1",.99);
 assert.equal(call.phase,phase);assert.equal(call.lang,c.lang);
 assert.equal(store.inbox().length,0);
 return call
}
function outcome(store,call,r){
 const s=state(store,call);
 return {phase:s.phase,lang:s.lang,kind:s.kind,service:s.service,phone:s.phone,retries:s.retries,action:r?.action??null,message:r?.message??null}
}
function assertUnconfirmed(store,results){
 for(const r of results)assert.ok(!r?.requestId&&!r?.message?.includes("USD"),"Unconfirmed quote or request");
 assert.equal(store.inbox().length,0,"Speech submitted a request")
}
async function expected(c,phase,canonical){
 const store=new DemoStore(":memory:",catalog);
 try{
  const call=await setup(store,c,phase,async()=>{throw Error("Oracle must not recognize")});
  const r=await call.dispatch("speech",canonical,canonical!=="" ? .99 : 0);
  assertUnconfirmed(store,[r]);return outcome(store,call,r)
 }finally{store.close()}
}
const rows=[];
let workerFailures=0;
try{
 for(const condition of ["clean","phone12db"])for(const [i,c] of cases.entries()){
  const pcm=condition==="clean"?audio[i]:muLawRoundTrip(withNoise(audio[i],12,29711+i));
  const direct=new Map();
  const sourceEdges=digitalEdges(pcm,8000),source=diagnosticCondition(pcm,8000,conditioning);
  const sourceInfo={bytes:pcm.length,sha256:hash(pcm),edgeSha256:hash(sourceEdges.pcm),leadingSamples:sourceEdges.leadingSamples,trailingSamples:sourceEdges.trailingSamples,conditionedBytes:source.pcm.length};
  for(const phase of phases){
   const context=contextFor(phase),canonical=target(c,phase);
   if(!direct.has(context)){
    const r=await worker.recognize({synthetic:true,pcm:source.pcm,rate:8000,lang:c.lang,context});
    direct.set(context,{canonical:guidedText(r,c.lang,context),classId:r.classId??null,score:r.modelScore??null,margin:r.margin??null})
   }
   const store=new DemoStore(":memory:",catalog),turns=[];
   try{
    const call=await setup(store,c,phase,async req=>{
     try{
      const edges=digitalEdges(req.pcm,req.rate),prepared=diagnosticCondition(req.pcm,req.rate,conditioning);
      const r=await worker.recognize({...req,pcm:prepared.pcm});
      turns.push({bytes:req.pcm.length,conditionedBytes:prepared.pcm.length,sha256:hash(req.pcm),edgeSha256:hash(edges.pcm),sameAfterExactZeroTrim:hash(edges.pcm)===sourceInfo.edgeSha256,leadingSamples:edges.leadingSamples,trailingSamples:edges.trailingSamples,inferenceMs:r.inferenceMs??null,peakRssKiB:r.peakRssKiB??null,classId:r.classId??null,score:r.modelScore??null,margin:r.margin??null,canonical:guidedText(r,req.lang,req.context)});
      return r
     }catch(err){workerFailures++;throw err}
    });
    const wanted=await expected(c,phase,canonical);
    const results=[];
    for(let off=0;off<pcm.length&&!call.closed;off+=320){
     const frame=Buffer.alloc(320);pcm.copy(frame,0,off,Math.min(off+320,pcm.length));
     results.push(...await call.feed(encodeFrame(16,frame)))
    }
    for(let n=0;n<40&&!results.length&&!call.closed;n++)results.push(...await call.feed(encodeFrame(16,Buffer.alloc(320))));
    assertUnconfirmed(store,results);
    const actual=outcome(store,call,results.length===1?results[0]:null);
    // No response must not be counted as correct rejection. A recognition
    // result must match the intended route AND the exact approved option.
    const exact=turns.length===1&&turns[0].canonical===canonical;
    const route=results.length===1&&JSON.stringify(actual)===JSON.stringify(wanted);
    const raw=direct.get(context);
    const row={lang:c.lang,phrase:c.phrase,digit:c.digit,condition,phase,expected:canonical,source:sourceInfo,raw,turns,actual,wanted,
      rawCorrect:raw.canonical===canonical,controllerCorrect:exact&&route,
      wrongAccepted:canonical!==""&&turns.some(t=>t.canonical!==""&&t.canonical!==canonical),
      falseAccept:canonical===""&&turns.some(t=>t.canonical!==""),
      noTurn:turns.length===0,multipleTurns:turns.length>1,routeMatch:route};
    rows.push(row);
    // An exact speech choice remains only a proposal until a physical keypad confirmation.
    if(row.controllerCorrect&&phase==="price"&&canonical!==""&&canonical!=="0"){
     assert.equal(actual.phase,"price_confirm");
     const r=(await call.feed(digit("1")))[0];assert.equal(r.message,catalog.view().prices[services[Number(canonical)-1]][c.lang])
    }
    if(row.controllerCorrect&&phase==="service"&&canonical!==""&&canonical!=="0"){
     assert.equal(actual.phase,"number");assert.equal(actual.service,services[Number(canonical)-1]);
     for(const d of "2025550101#")await call.feed(digit(d));
     assert.equal(call.phase,"confirm");assert.equal(store.inbox().length,0);
     assert.ok((await call.feed(digit("1")))[0].requestId);
     assert.equal(store.inbox().length,1)
    }
   }finally{store.close()}
  }
 }
 const summarize=items=>({
   positive:items.filter(r=>r.expected!=="").length,
   rawCorrect:items.filter(r=>r.expected!==""&&r.rawCorrect).length,
   controllerCorrect:items.filter(r=>r.expected!==""&&r.controllerCorrect).length,
   wrongAccepted:items.filter(r=>r.wrongAccepted).length,
   negative:items.filter(r=>r.expected==="").length,
   rawFalseAccept:items.filter(r=>r.expected===""&&!r.rawCorrect).length,
   falseAccept:items.filter(r=>r.falseAccept).length,
   negativeCorrect:items.filter(r=>r.expected===""&&r.controllerCorrect).length,
   noTurn:items.filter(r=>r.noTurn).length,multipleTurns:items.filter(r=>r.multipleTurns).length
 });
 const summary={};
 for(const lang of ["en","es"])for(const condition of ["clean","phone12db"])for(const phase of phases)
  summary[lang+":"+condition+":"+phase]=summarize(rows.filter(r=>r.lang===lang&&r.condition===condition&&r.phase===phase));
 const all={profile,conditioning,architecture:modelManifest.architecture,trainingVersion:modelManifest.trainingVersion??null,
   weights,pcmSha256:hash(Buffer.concat(audio)),cases:cases.length,workerFailures,summary,totals:summarize(rows),rows};
 writeFileSync(output,JSON.stringify(all,null,2));
 const {rows:unused,...brief}=all;
 console.log("SPOKEN_NUMBER_RESULT "+JSON.stringify(brief));
 assert.equal(workerFailures,0);
 assert.equal(rows.length,cases.length*2*phases.length);
 assert.ok(rows.some(r=>r.turns.length>0),"No actual recognition turns");
}finally{worker.close()}
