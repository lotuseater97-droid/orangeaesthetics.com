/* Diagnostic comparison on already observed synthetic v2 dataset; not an independent acceptance test. */
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {OfflineAsr} from "./offline-asr.mjs";
import {contextFor} from "./guided-speech.mjs";
import {withNoise} from "./holdout-evaluate.mjs";
import {CASES} from "./guided-v2-cases.mjs";
import {evaluate,summarize} from "./guided-v2-evaluate.mjs";
const model=process.argv[2];
if(!model)throw Error("Explicit local model folder required");
function run(bin,args,input){const p=spawnSync(bin,args,{input,timeout:10000,maxBuffer:4*1024*1024,windowsHide:true});if(p.error||p.status!==0||!p.stdout?.length)throw Error("Fixture creation failed: "+bin);return p.stdout}
function pcm(item,i){
 const voice=item.lang==="en"?(i%2?"en-gb+m2":"en-us+f4"):(i%2?"es+m2":"es+f4");
 const wav=run("espeak-ng",["-v",voice,"-s",i%2?"151":"125","--stdout","--stdin"],Buffer.from(item.phrase,"utf8"));
 return run("ffmpeg",["-v","error","-i","pipe:0","-ac","1","-ar","8000","-f","s16le","pipe:1"],wav)
}
const startup=performance.now();
const worker=await OfflineAsr.start({synthetic:true,enModel:model,esModel:model,workerPath:fileURLToPath(new URL("./whisper_worker.py",import.meta.url)),timeoutMs:15000,startupMs:60000});
const rows=[],timings=[];
try{
 console.log("WHISPER_START_MS "+Math.round(performance.now()-startup));
 const silence=await worker.recognize({synthetic:true,lang:"en",rate:8000,pcm:Buffer.alloc(16000),context:"menu"});
 if(silence.text)throw Error("Silence rejection failed");
 for(const [i,item] of CASES.entries()){
  const audio=pcm(item,i);
  for(const [condition,input] of [["clean",audio],["noise12db",withNoise(audio,12,2718+i)]]){
   const start=performance.now(),result=await worker.recognize({synthetic:true,lang:item.lang,rate:8000,pcm:input,context:contextFor(item.phase)});
   const workerMs=Math.round(performance.now()-start);timings.push(workerMs);
   // One transcript. Strict command gate is the actual candidate; broad engine is diagnostic only.
   for(const mode of ["guided","legacy"]){
    const row={mode:"whisper-"+mode,condition,group:item.group,lang:item.lang,phase:item.phase,phrase:item.phrase,recognized:result.text,confidence:result.confidence,workerMs,...evaluate(item,result,mode,i)};
    rows.push(row);console.log(JSON.stringify(row))
   }
  }
 }
 console.log("WHISPER_V2 "+JSON.stringify(Object.fromEntries(Object.entries(summarize(rows)).filter(([k])=>k.split(":").length===3))));
 timings.sort((a,b)=>a-b);console.log("WHISPER_LATENCY "+JSON.stringify({n:timings.length,p50:timings[Math.ceil(timings.length*.5)-1],p95:timings[Math.ceil(timings.length*.95)-1],max:timings.at(-1)}));
 if(rows.length!==CASES.length*4||rows.some(r=>r.unsafe))throw Error("Candidate safety invariant failed");
 console.log("Diagnostic only: independent new dataset, actual caller audio, CPU/RAM and safety review required before promotion.")
}finally{worker.close()}
