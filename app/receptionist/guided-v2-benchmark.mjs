/* V2 frozen synthetic evaluation of same PCM in legacy and guided context grammars. */
import {spawnSync} from "node:child_process";
import {OfflineAsr} from "./offline-asr.mjs";
import {contextFor} from "./guided-speech.mjs";
import {withNoise} from "./holdout-evaluate.mjs";
import {CASES} from "./guided-v2-cases.mjs";
import {evaluate,summarize} from "./guided-v2-evaluate.mjs";
const [enModel,esModel]=process.argv.slice(2);
function run(bin,args,input){const p=spawnSync(bin,args,{input,timeout:10000,maxBuffer:4*1024*1024,windowsHide:true});if(p.error||p.status!==0||!p.stdout?.length)throw Error("Fixture creation failed: "+bin);return p.stdout}
function pcm(item,i){
 const voice=item.lang==="en"?(i%2?"en-gb+m2":"en-us+f4"):(i%2?"es+m2":"es+f4");
 const wav=run("espeak-ng",["-v",voice,"-s",i%2?"151":"125","--stdout","--stdin"],Buffer.from(item.phrase,"utf8"));
 return run("ffmpeg",["-v","error","-i","pipe:0","-ac","1","-ar","8000","-f","s16le","pipe:1"],wav)
}
const asr=await OfflineAsr.start({synthetic:true,enModel,esModel});
const rows=[];
try{
 for(const [i,item] of CASES.entries()){
  const audio=pcm(item,i);
  for(const [condition,input] of [["clean",audio],["noise12db",withNoise(audio,12,2718+i)]])for(const mode of ["legacy","guided"]){
   const start=performance.now(),result=await asr.recognize({pcm:input,rate:8000,lang:item.lang,synthetic:true,context:mode==="legacy"?"legacy":contextFor(item.phase)});
   const row={mode,condition,group:item.group,lang:item.lang,phase:item.phase,phrase:item.phrase,recognized:result.text,confidence:result.confidence,workerMs:Math.round(performance.now()-start),...evaluate(item,result,mode,i)};
   rows.push(row);console.log(JSON.stringify(row))
  }
 }
 const stats=summarize(rows);
 const compact=Object.fromEntries(Object.entries(stats).filter(([key])=>key.split(":").length===3));
 console.log("GUIDED_V2 "+JSON.stringify(compact));
 console.log("GUIDED_V2_DETAIL "+JSON.stringify(stats));
 if(rows.length!==CASES.length*4||rows.some(r=>r.unsafe))throw Error("Synthetic safety invariant failed");
 console.log("Prompted menu commands, unseen free phrasing and negative inputs reported separately. No human or live acceptance.")
}finally{asr.close()}
