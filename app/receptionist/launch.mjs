/* Simple local synthetic launcher. No automatic installations, carrier or cloud. */
import {parseArgs} from "node:util";
import {resolve,join} from "node:path";
import {pathToFileURL} from "node:url";
import {checkLocal} from "./local-doctor.mjs";
import {startPreview} from "./local-preview.mjs";
import {startRuntime} from "./local-runtime.mjs";
const help="Orange Aesthetics synthetic receptionist\nDefault: local typed preview (Node.js 22.13+).\n--check : check prerequisites without starting\n--voice --model-root <folder> : optional offline voice test\n--python <path> : Python 3.11 executable\n--voice-pack <folder> : optional verified local prompt pack\n--piper-root <folder> : optional verified local neural reply voices\n--state-dir <folder> : optional persistent fictional workspace\n--port <port> : loopback port (default 8765)\n--help : show this message\nCtrl+C stops the local workspace. No live calls, SMS or patient data.";
export function configFromArgs(args){
 const {values}=parseArgs({args,strict:true,options:{help:{type:"boolean"},check:{type:"boolean"},voice:{type:"boolean"},"model-root":{type:"string"},python:{type:"string"},"voice-pack":{type:"string"},"piper-root":{type:"string"},port:{type:"string"},"state-dir":{type:"string"}}});
 if(values.help)return {help:true};
 const voice=values.voice===true,port=values.port===undefined?8765:Number(values.port);
 if(!Number.isInteger(port)||port<0||port>65535||values.port!==undefined&&!/^\d{1,5}$/.test(values.port))throw Error("Invalid local port");
 if(voice&&!values["model-root"])throw Error("Voice mode requires --model-root with the two local Vosk model folders");
 if(!voice&&(values["model-root"]!==undefined||values.python!==undefined||values["voice-pack"]!==undefined||values["piper-root"]!==undefined))throw Error("Voice options require --voice");
 if(values["state-dir"]!==undefined&&!values["state-dir"].trim())throw Error("Dedicated state directory required");
 const root=voice?resolve(values["model-root"]):null;
 return {synthetic:true,voice,check:values.check===true,port,...(values["state-dir"]!==undefined?{stateDir:resolve(values["state-dir"])}:{}),...(voice?{enModel:join(root,"vosk-model-small-en-us-0.15"),esModel:join(root,"vosk-model-small-es-0.42"),python:values.python,voicePack:values["voice-pack"],...(values["piper-root"]!==undefined?{piperRoot:resolve(values["piper-root"])}:{})}: {})}
}
export async function launch(config,{doctor=checkLocal,preview=startPreview,runtime=startRuntime}={}){
 if(config?.synthetic!==true||typeof config.voice!=="boolean")throw Error("Synthetic launcher configuration required");
 const ready=doctor({synthetic:true,previewOnly:!config.voice,enModel:config.enModel,esModel:config.esModel,python:config.python,piperRoot:config.piperRoot??null});
 if(config.check)return {check:ready};
 if(!ready.ready)throw Error("Missing prerequisites: "+ready.checks.filter(c=>!c.ok).map(c=>c.name).join(", "));
 return {app:config.voice?await runtime(config):await preview({port:config.port,stateDir:config.stateDir??null}),mode:config.voice?"voice":"preview"}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
 const config=configFromArgs(process.argv.slice(2));
 if(config.help)console.log(help);
 else{
  const result=await launch(config);
  if(result.check){console.log(JSON.stringify(result.check,null,2));process.exitCode=result.check.ready?0:1}
  else{
   console.log("Synthetic "+result.mode+" workspace: "+result.app.url+"\nOpen the URL in a browser. Ctrl+C stops it.");
   let stopping=false;
   const stop=async()=>{if(stopping)return;stopping=true;try{await result.app.close();console.log("Local synthetic workspace stopped.")}catch{console.error("Shutdown failed");process.exitCode=1}};
   process.once("SIGINT",stop);process.once("SIGTERM",stop)
  }
 }
 }catch(e){console.error(e.message);process.exitCode=1}
}
