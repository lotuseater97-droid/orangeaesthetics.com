/* One local synthetic voice self-test runtime, shared with the staff preview inbox. */
import {DemoCall} from "./call-controller.mjs";
import {encodeFrame} from "./audiosocket.mjs";
import {OfflineAsr} from "./offline-asr.mjs";
import {RecoverableAsr} from "./recoverable-asr.mjs";
import {createSmallRecovery} from "./whisper-small.mjs";
import {synthesizeLocal} from "./local-tts.mjs";
import {createPiperRenderer} from "./piper-render.mjs";
import {createVoiceRenderer,loadPromptPack,wavFromPcm} from "./voice-pack.mjs";
import {VOICE_PROMPTS} from "./voice-prompts.mjs";
import {startPreview} from "./local-preview.mjs";
import {checkLocal} from "./local-doctor.mjs";
import {parseArgs} from "node:util";
import {pathToFileURL} from "node:url";
const digit=d=>encodeFrame(3,Buffer.from(d));
export function createVoiceRuntime({synthetic,asr,render=synthesizeLocal,fixtureSpeech=synthesizeLocal,voiceLabel="eSpeak NG"}={}){
 if(synthetic!==true||!asr||typeof asr.recognize!=="function"||typeof asr.status!=="function"||typeof asr.stop!=="function"||typeof render!=="function"||typeof fixtureSpeech!=="function")throw Error("Explicit synthetic runtime required");
 let busy=false,stopped=false,paused=false,runs=0,last="NOT_RUN",active=null;
 const status=()=>({enabled:!stopped,paused,busy,runs,last,voiceLabel,worker:asr.status(),synthetic:true});
 const exclusive=fn=>{if(stopped||busy)return Promise.reject(Error("Synthetic voice operation unavailable"));busy=true;active=Promise.resolve().then(fn).finally(()=>{busy=false;active=null});return active};
 return {
  status,
  async control({synthetic,action}={}){
   if(synthetic!==true||stopped||busy||!["pause","resume","prepare","restart"].includes(action))throw Error("Synthetic voice control unavailable");
   if(action==="pause")paused=true;
   else if(action==="resume")paused=false;
   else{try{await exclusive(()=>action==="prepare"?asr.prepare():asr.restart())}catch{last="WORKER_UNAVAILABLE";throw Error("Speech worker unavailable; check prerequisites and remaining starts")}}
   return status()
  },
  sample({synthetic,lang,id}={}){
   if(synthetic!==true||!["en","es"].includes(lang)||!Object.hasOwn(VOICE_PROMPTS[lang],id))return Promise.reject(Error("Fixed synthetic prompt required"));
   return exclusive(async()=>wavFromPcm(await render({synthetic:true,lang,text:VOICE_PROMPTS[lang][id]})))
  },
  run({synthetic,lang,store}={}){
   if(synthetic!==true||!["en","es"].includes(lang)||!store||busy||stopped||paused)return Promise.reject(Error("Synthetic voice test unavailable"));
   busy=true;runs++;
   active=(async()=>{
    let requestId=null,phase="start",call;
    const start=performance.now();
    try{
     call=new DemoCall({synthetic:true,store,autoTurns:true,recognize:req=>asr.recognize(req),synthesize:render});
     const greeting=(await call.feed(encodeFrame(1,Buffer.alloc(16,3))))[0];
     if(!greeting?.frames?.length||call.closed)throw Error("Greeting failed");
     if(lang==="es"){await call.feed(digit("9"));if(call.lang!=="es"||call.closed)throw Error("Language switch failed")}
     phase="speech";
     const phrase=lang==="en"?"call me back":"solicitud de cita";
     const pcm=await fixtureSpeech({synthetic:true,lang,text:phrase});
     if(!Buffer.isBuffer(pcm)||!pcm.length||pcm.length%2||pcm.length>128000)throw Error("Invalid fixture audio");
     let replies=[];
     for(let i=0;i<pcm.length;i+=320){if(stopped||call.closed)throw Error("Voice test stopped");replies.push(...await call.feed(encodeFrame(16,pcm.subarray(i,i+320))))}
     for(let i=0;i<35&&!replies.length;i++)replies.push(...await call.feed(encodeFrame(16,Buffer.alloc(320))));
     if(replies.length!==1)throw Error("Expected one synthetic speech turn");
     if(lang==="es"){if(call.phase!=="service")throw Error("Recognition did not select service");await call.feed(digit("1"))}
     if(call.phase!=="number"||call.closed)throw Error("Recognition did not select callback");
     phase="contact";
     for(const d of "2025550101#"){if(stopped||call.closed)throw Error("Voice test stopped");await call.feed(digit(d))}
     if(call.phase!=="confirm"||call.closed||stopped)throw Error("Readback unavailable");
     phase="confirmation";
     const r=(await call.feed(digit("1")))[0];
     requestId=r?.requestId??null;
     if(!requestId||r.action!=="create_request"||!r.frames.length)throw Error("Confirmation or response failed");
     phase="hangup";await call.feed(encodeFrame(0));
     last="PASSED";return {synthetic:true,ok:true,lang,requestId,elapsedMs:Math.round(performance.now()-start),phase:"completed"}
    }catch{
     last=requestId?"SAVED_AUDIO_OR_COMPLETION_FAILED":"FAILED";
     return {synthetic:true,ok:false,lang,requestId,phase,elapsedMs:Math.round(performance.now()-start),message:requestId?"A synthetic request was saved, but the audio test did not complete. Review the inbox.":"The voice test did not reach confirmed request submission. Use keypad or typed simulation."}
    }finally{call?.clearAudio();busy=false;active=null}
   })();
   return active
  },
  async stop(){stopped=true;await asr.stop();if(active)await active.catch(()=>{})}
 }
}
export async function startRuntime({synthetic,enModel,esModel,voicePack,port=8765,python,stateDir=null,piperRoot=null,whisperSmall=null,whisperContextual=false}={}){
 if(synthetic!==true||typeof whisperContextual!=="boolean"||whisperContextual&&whisperSmall===null)throw Error("Explicit synthetic runtime required");
 const ready=checkLocal({synthetic:true,enModel,esModel,python,piperRoot,whisperSmall});
 if(!ready.ready)throw Error("Prerequisites missing: "+ready.checks.filter(c=>!c.ok).map(c=>c.name).join(", "));
 const pack=voicePack?loadPromptPack({synthetic:true,directory:voicePack}):null;
 const primary=new RecoverableAsr({synthetic:true,create:()=>OfflineAsr.start({synthetic:true,enModel,esModel,python})});
 const asr=whisperSmall===null?primary:createSmallRecovery({synthetic:true,primary,root:whisperSmall,contextual:whisperContextual,python});
 const fallback=piperRoot===null?synthesizeLocal:createPiperRenderer({synthetic:true,root:piperRoot,python});
 const voice=createVoiceRuntime({synthetic:true,asr,render:createVoiceRenderer({synthetic:true,pack,fallback}),voiceLabel:piperRoot===null?"eSpeak NG":"Piper neural (candidate)"});
 try{return await startPreview({port,voiceRuntime:voice,stateDir})}catch(e){await voice.stop();throw e}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const {values}=parseArgs({strict:true,options:{synthetic:{type:"boolean"},"en-model":{type:"string"},"es-model":{type:"string"},"voice-pack":{type:"string"},"piper-root":{type:"string"},"whisper-small":{type:"string"},"whisper-contextual":{type:"boolean"},python:{type:"string"},port:{type:"string"}}});
 try{
  const app=await startRuntime({synthetic:values.synthetic,enModel:values["en-model"],esModel:values["es-model"],voicePack:values["voice-pack"],piperRoot:values["piper-root"]??null,whisperSmall:values["whisper-small"]??null,whisperContextual:values["whisper-contextual"]===true,python:values.python,port:values.port===undefined?8765:Number(values.port)});
  console.log("Synthetic voice and staff workspace: "+app.url+" — no live phone or SMS. Press Ctrl+C to stop.");
  let stopping=false;const stop=async()=>{if(stopping)return;stopping=true;await app.close();process.exitCode=0};
  process.once("SIGINT",stop);process.once("SIGTERM",stop);
 }catch(e){console.error(e.message);process.exitCode=1}
}
