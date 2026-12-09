/* CPU-only candidate evaluation, same synthetic PCM for each model. No caller recording or network inference. */
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {OfflineAsr} from "./offline-asr.mjs";
import {contextFor} from "./guided-speech.mjs";
import {withNoise} from "./holdout-evaluate.mjs";
import {evaluate,summarize} from "./guided-v2-evaluate.mjs";
import {CASES} from "./guided-v3-cases.mjs";
const [model,en,es,fixtureDir]=process.argv.slice(2);
if(!model||!en||!es)throw Error("Explicit local model folders required");
function exec(bin,args,input){const p=spawnSync(bin,args,{input,timeout:12000,maxBuffer:4*1024*1024,windowsHide:true});if(p.error||p.status!==0||!p.stdout?.length)throw Error("Fixture generation failed: "+bin);return p.stdout}
function pcm(item,i){
 const voice=item.lang==="en"?(i%2?"en-us+m3":"en-gb+f2"):(i%2?"es-la+m3":"es+f2");
 const wav=exec("espeak-ng",["-v",voice,"-s",i%2?"140":"155","--stdout","--stdin"],Buffer.from(item.phrase,"utf8"));
 return exec("ffmpeg",["-v","error","-i","pipe:0","-ac","1","-ar","8000","-f","s16le","pipe:1"],wav)
}
const audio=CASES.map((item,i)=>{const b=fixtureDir?readFileSync(join(fixtureDir,i+".pcm")):pcm(item,i);if(!b.length||b.length%2||b.length>128000)throw Error("Invalid synthetic PCM fixture");return b});
console.log("V3_AUDIO_SOURCE "+JSON.stringify({source:fixtureDir?"piper-generated":"espeak-generated",count:audio.length,sha256:createHash("sha256").update(Buffer.concat(audio)).digest("hex")}));
const rows=[];
for(const [mode,opts] of [["base",{enModel:model,esModel:model,workerPath:fileURLToPath(new URL("./whisper_worker.py",import.meta.url))}],["vosk",{enModel:en,esModel:es}]]){
 const start=performance.now();
 const w=await OfflineAsr.start({synthetic:true,...opts,timeoutMs:20000,startupMs:60000});
 const latency=[],startupMs=Math.round(performance.now()-start);let peakRssKiB=0,cpuSeconds=null;
 try{
 const silent=await w.recognize({synthetic:true,lang:"en",rate:8000,pcm:Buffer.alloc(16000),context:"menu"});if(silent.text)throw Error("Silence was accepted");
 for(const [i,item] of CASES.entries())for(const [condition,input] of [["clean",audio[i]],["noise12db",withNoise(audio[i],12,3829+i)]]){
  const t=performance.now(),r=await w.recognize({synthetic:true,lang:item.lang,rate:8000,pcm:input,context:contextFor(item.phase)});
  const workerMs=Math.round(performance.now()-t);latency.push(workerMs);
  if(Number.isFinite(r.peakRssKiB))peakRssKiB=Math.max(peakRssKiB,r.peakRssKiB);if(Number.isFinite(r.cpuSeconds))cpuSeconds=r.cpuSeconds;
  const row={mode,condition,group:item.group,lang:item.lang,phase:item.phase,phrase:item.phrase,recognized:r.text,confidence:r.confidence,workerMs,...evaluate(item,r,"guided",i)};
  rows.push(row);console.log(JSON.stringify(row))
 }
 latency.sort((a,b)=>a-b);console.log("V3_RESOURCE "+JSON.stringify({mode,n:latency.length,startupMs,p50:latency[Math.ceil(latency.length*.5)-1],p95:latency[Math.ceil(latency.length*.95)-1],max:latency.at(-1),peakRssKiB:peakRssKiB||null,cpuSeconds}))
 }finally{w.close()}
}
console.log("V3_RESULT "+JSON.stringify(Object.fromEntries(Object.entries(summarize(rows)).filter(([k])=>k.split(":").length===3))));
if(rows.length!==CASES.length*4||rows.some(r=>r.unsafe))throw Error("Synthetic safety invariant failed");
console.log("Frozen v3 synthetic results only; no promotion or human-caller acceptance.")
