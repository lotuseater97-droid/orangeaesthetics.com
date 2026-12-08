/* Actual local Vosk on a fixed, previously unused synthetic phrase set; no caller recordings. */
import {spawnSync} from "node:child_process";
import {CASES} from "./holdout-cases.mjs";
import {assess,report,withNoise} from "./holdout-evaluate.mjs";
import {OfflineAsr} from "./offline-asr.mjs";
const [enModel,esModel]=process.argv.slice(2);
function execute(bin,args,input){
 const p=spawnSync(bin,args,{input,timeout:10000,maxBuffer:4*1024*1024,windowsHide:true});
 if(p.error||p.status!==0||!Buffer.isBuffer(p.stdout)||!p.stdout.length)throw Error("Synthetic audio fixture creation failed: "+bin);
 return p.stdout
}
function utterance(item,index){
 const voice=item.lang==="en"?(index%2?"en-gb+f3":"en-us"):(index%2?"es+f3":"es");
 const wav=execute("espeak-ng",["-v",voice,"-s",index%2?"160":"135","--stdout","--stdin"],Buffer.from(item.phrase,"utf8"));
 return execute("ffmpeg",["-v","error","-i","pipe:0","-ac","1","-ar","8000","-f","s16le","pipe:1"],wav)
}
const asr=await OfflineAsr.start({synthetic:true,enModel,esModel});
const rows=[];
try{
 for(const [i,item] of CASES.entries()){
  const pcm=utterance(item,i);
  for(const [condition,input] of [["clean",pcm],["noise12db",withNoise(pcm,12,20261208+i)]]){
   const start=performance.now();
   const result=await asr.recognize({pcm:input,rate:8000,lang:item.lang,synthetic:true});
   const row={condition,lang:item.lang,phrase:item.phrase,recognized:result.text,confidence:result.confidence,workerMs:Math.round(performance.now()-start),...assess(item,result,i)};
   rows.push(row);console.log(JSON.stringify(row));
  }
 }
 const stats=report(rows);
 console.log("HOLDOUT_V1 "+JSON.stringify(stats));
 console.log("Frozen synthetic exploration only. No grammar tuning during this run, no human-caller or deployment acceptance.");
 if(rows.length!==CASES.length*2||rows.some(r=>r.request||r.quote))throw Error("Holdout safety invariant failed");
}finally{asr.close()}
