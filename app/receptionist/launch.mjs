/* Simple local synthetic launcher. No automatic installations, carrier or cloud. */
import {parseArgs} from "node:util";
import {createInterface} from "node:readline";
import {resolve,join,isAbsolute} from "node:path";
import {existsSync,lstatSync,readFileSync,writeFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {pathToFileURL} from "node:url";
import {checkLocal} from "./local-doctor.mjs";
import {startPreview} from "./local-preview.mjs";
import {startRuntime} from "./local-runtime.mjs";
import {inspectSyntheticState} from "./local-state.mjs";
import {loadPromptPack} from "./voice-pack.mjs";
const help="Orange Aesthetics synthetic receptionist\nDefault: local typed preview (Node.js 22.13+).\n--check : check prerequisites without starting\n--save-config <file> : verify and save one-time local settings (new file only)\n--config <file> : use saved synthetic settings\n--preview : use memory-only typed mode, ignoring saved settings\n--voice --model-root <folder> : optional offline voice test\n--python <path> : Python 3.11 executable\n--voice-pack <folder> : optional verified local prompt pack\n--piper-root <folder> : optional verified local neural reply voices\n--whisper-small <folder> : optional experimental offline recovery\n--whisper-contextual : experimental contextual variant (requires --whisper-small)\n--state-dir <folder> : optional persistent fictional workspace\n--port <port> : loopback port (default 8765)\n--help : show this message\nType stop and press Enter, or use Ctrl+C, to stop the local workspace. No live calls, SMS or patient data.";
export function configFromArgs(args){
 const {values}=parseArgs({args,strict:true,options:{help:{type:"boolean"},check:{type:"boolean"},preview:{type:"boolean"},config:{type:"string"},"save-config":{type:"string"},voice:{type:"boolean"},"model-root":{type:"string"},python:{type:"string"},"voice-pack":{type:"string"},"piper-root":{type:"string"},"whisper-small":{type:"string"},"whisper-contextual":{type:"boolean"},port:{type:"string"},"state-dir":{type:"string"}}});
 if(values.help)return {help:true};
 if(values.preview){if(Object.keys(values).some(k=>!["preview","check"].includes(k)))throw Error("Preview recovery cannot be combined with other settings");return {synthetic:true,voice:false,check:values.check===true,port:0}}
 if(values.config!==undefined){
  if(Object.keys(values).some(k=>!["config","check"].includes(k)))throw Error("Saved configuration cannot be combined with other launch settings");
  return {...loadConfig(values.config),check:values.check===true}
 }
 if(values["save-config"]!==undefined&&(!values["save-config"].trim()||values.check))throw Error("Choose a new configuration file without --check");
 const voice=values.voice===true,port=values.port===undefined?8765:Number(values.port);
 if(!Number.isInteger(port)||port<0||port>65535||values.port!==undefined&&!/^\d{1,5}$/.test(values.port))throw Error("Invalid local port");
 if(voice&&!values["model-root"])throw Error("Voice mode requires --model-root with the two local Vosk model folders");
 if(!voice&&(values["model-root"]!==undefined||values.python!==undefined||values["voice-pack"]!==undefined||values["piper-root"]!==undefined||values["whisper-small"]!==undefined||values["whisper-contextual"]!==undefined))throw Error("Voice options require --voice");
 if(values["state-dir"]!==undefined&&!values["state-dir"].trim())throw Error("Dedicated state directory required");
 if(values["whisper-contextual"]&&!values["whisper-small"])throw Error("Contextual recovery requires --whisper-small");
 for(const key of ["model-root","python","voice-pack","piper-root","whisper-small"])if(values[key]!==undefined&&!values[key].trim())throw Error("Empty local dependency path");
 const root=voice?resolve(values["model-root"]):null;
 return {synthetic:true,voice,check:values.check===true,port,...(values["save-config"]!==undefined?{saveConfig:resolve(values["save-config"])}:{}),...(values["state-dir"]!==undefined?{stateDir:resolve(values["state-dir"])}:{}),...(voice?{enModel:join(root,"vosk-model-small-en-us-0.15"),esModel:join(root,"vosk-model-small-es-0.42"),python:values.python===undefined?undefined:/[\\/]/.test(values.python)?resolve(values.python):values.python,voicePack:values["voice-pack"]===undefined?undefined:resolve(values["voice-pack"]),...(values["piper-root"]!==undefined?{piperRoot:resolve(values["piper-root"])}:{}),...(values["whisper-small"]!==undefined?{whisperSmall:resolve(values["whisper-small"]),whisperContextual:values["whisper-contextual"]===true}:{})}: {})}
}
function configFile(config){
 const data={version:1,synthetic:true,voice:config.voice,port:config.port};
 for(const key of ["stateDir","enModel","esModel","python","voicePack","piperRoot","whisperSmall"])if(config[key]!==undefined&&config[key]!==null)data[key]=key==="python"&&!/[\\/]/.test(config[key])?config[key]:resolve(config[key]);
 if(config.whisperSmall!==undefined)data.whisperContextual=config.whisperContextual===true;
 return data
}
function validateSaved(data){
 const allowed=["version","synthetic","voice","port","stateDir","enModel","esModel","python","voicePack","piperRoot","whisperSmall","whisperContextual"];
 if(!data||typeof data!=="object"||Array.isArray(data)||Object.keys(data).some(k=>!allowed.includes(k))||data.version!==1||data.synthetic!==true||typeof data.voice!=="boolean"||!Number.isInteger(data.port)||data.port<0||data.port>65535)throw Error("Invalid synthetic launch configuration");
 for(const key of ["stateDir","enModel","esModel","voicePack","piperRoot","whisperSmall"])if(data[key]!==undefined&&(typeof data[key]!=="string"||!isAbsolute(data[key])||data[key].length>4096))throw Error("Saved dependency paths must be absolute");
 if(data.python!==undefined&&(typeof data.python!=="string"||!data.python.trim()||data.python.length>4096||!isAbsolute(data.python)&&!["python","python3","python3.11"].includes(data.python)))throw Error("Invalid Python executable");
 if(data.whisperContextual!==undefined&&(typeof data.whisperContextual!=="boolean"||!data.whisperSmall))throw Error("Invalid saved experimental speech profile");
 if(data.voice&&(!data.enModel||!data.esModel)||!data.voice&&["enModel","esModel","python","voicePack","piperRoot","whisperSmall","whisperContextual"].some(k=>data[k]!==undefined))throw Error("Invalid saved voice settings");
 const {version,...config}=data;return config
}
export function loadConfig(file){
 if(typeof file!=="string"||!file.trim())throw Error("Explicit local configuration file required");
 const st=lstatSync(file);if(!st.isFile()||st.isSymbolicLink()||st.size<1||st.size>16384)throw Error("Invalid bounded local configuration");
 return validateSaved(JSON.parse(readFileSync(file,"utf8")))
}
export function saveConfig(file,config){
 const data=configFile(config);validateSaved(data);writeFileSync(file,JSON.stringify(data,null,2)+"\n",{flag:"wx",mode:0o600});return {synthetic:true,saved:true,file}
}
export async function launch(config,{doctor=checkLocal,preview=startPreview,runtime=startRuntime}={}){
 if(config?.synthetic!==true||typeof config.voice!=="boolean")throw Error("Synthetic launcher configuration required");
 const ready=doctor({synthetic:true,previewOnly:!config.voice,enModel:config.enModel,esModel:config.esModel,python:config.python,piperRoot:config.piperRoot??null,whisperSmall:config.whisperSmall??null});
 const preflight=(name,fn)=>{try{ready.checks.push({name,ok:true,detail:fn()})}catch{ready.ready=false;ready.checks.push({name,ok:false,detail:"Invalid or unavailable local input; review SETUP.md"})}};
 if(config.stateDir!==undefined)preflight("Fictional workspace",()=>inspectSyntheticState(config.stateDir));
 if(config.voicePack!==undefined)preflight("Fixed voice pack",()=>loadPromptPack({synthetic:true,directory:config.voicePack}).size+" verified announcements");
 if(config.check)return {check:ready};
 if(!ready.ready)throw Error("Missing prerequisites: "+ready.checks.filter(c=>!c.ok).map(c=>c.name).join(", "));
 if(config.saveConfig)return {saved:saveConfig(config.saveConfig,config)};
 return {app:config.voice?await runtime(config):await preview({port:config.port,stateDir:config.stateDir??null}),mode:config.voice?"voice":"preview"}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
 const args=process.argv.slice(2),defaultFile=fileURLToPath(new URL("./receptionist.local.json",import.meta.url));
 const config=configFromArgs((!args.length||args.length===1&&args[0]==="--check")&&existsSync(defaultFile)?["--config",defaultFile,...args]:args);
 if(config.help)console.log(help);
 else{
  const result=await launch(config);
  if(result.check){console.log(JSON.stringify(result.check,null,2));process.exitCode=result.check.ready?0:1}
  else if(result.saved)console.log(JSON.stringify(result.saved,null,2));
  else{
   console.log("Synthetic "+result.mode+" workspace: "+result.app.url+"\nOpen the URL in a browser. Type stop and press Enter, or use Ctrl+C.");
   const input=createInterface({input:process.stdin,terminal:false});
   let stopping=false;
   const stop=async()=>{if(stopping)return;stopping=true;input.close();try{await result.app.close();console.log("Local synthetic workspace stopped.")}catch{console.error("Shutdown failed");process.exitCode=1}};
   input.on("line",line=>{if(line.trim().toLowerCase()==="stop")void stop()});
   process.once("SIGINT",stop);process.once("SIGTERM",stop)
  }
 }
 }catch(e){console.error(e.message);process.exitCode=1}
}
