/* Fixed development diagnostic for the observed Windows self-test failure.
   Not a new accuracy benchmark, no request submission, no speech/grammar tuning. */
import {OfflineAsr} from "./offline-asr.mjs";
import {synthesizeLocal} from "./local-tts.mjs";
import {guidedText} from "./guided-speech.mjs";
import {TurnDetector} from "./turn-detector.mjs";
const [enModel,esModel]=process.argv.slice(2);
const worker=await OfflineAsr.start({synthetic:true,enModel,esModel});
try{
 for(const [lang,phrase,expected] of [["en","call me back","callback"],["es","solicitud de cita","solicitud de cita"],["es","cuatro","4"]]){
  const pcm=await synthesizeLocal({synthetic:true,text:phrase,lang});
  const detector=new TurnDetector(),turns=[];
  for(let i=0;i<pcm.length;i+=320)turns.push(...detector.push(pcm.subarray(i,i+320),8000));
  for(let i=0;i<35;i++)turns.push(...detector.push(Buffer.alloc(320),8000));
  const raw=await worker.recognize({synthetic:true,lang,pcm,rate:8000,context:"menu"});
  const recognized=[];
  for(const turn of turns)if(turn.kind==="speech"){
   const result=await worker.recognize({synthetic:true,lang,pcm:turn.pcm,rate:turn.rate,context:"menu"});
   recognized.push({text:result.text,confidence:result.confidence,routed:guidedText(result,lang,"menu")})
  }
  console.log("NATIVE_VOICE_DIAGNOSTIC "+JSON.stringify({platform:process.platform,lang,phrase,expected,pcmBytes:pcm.length,raw:{text:raw.text,confidence:raw.confidence,routed:guidedText(raw,lang,"menu")},turnKinds:turns.map(t=>t.kind),recognized}))
 }
}finally{worker.close()}
