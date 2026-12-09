/* No installs or networking: check the local synthetic preview/voice prerequisites. */
import {spawnSync} from "node:child_process";
import {accessSync,constants} from "node:fs";
import {join} from "node:path";
import {parseArgs} from "node:util";
import {pathToFileURL} from "node:url";
import {verifyPiperModels} from "./piper-render.mjs";
import {verifyWhisperSmall} from "./whisper-small.mjs";
const defaultPython=()=>process.env.OA_DEMO_PYTHON||(process.platform==="win32"?"python":"python3");
function exec(bin,args){
 const p=spawnSync(bin,args,{encoding:"utf8",timeout:6000,maxBuffer:65536,windowsHide:true});
 return {ok:!p.error&&p.status===0,out:p.stdout??""}
}
function modelReadable(path){
 if(typeof path!=="string"||!path)return false;
 try{for(const file of ["am/final.mdl","conf/model.conf"])accessSync(join(path,file),constants.R_OK);return true}catch{return false}
}
export function checkLocal({synthetic,previewOnly=false,enModel,esModel,python=defaultPython(),nodeVersion=process.versions.node,run=exec,modelExists=modelReadable,piperRoot=null,verifyPiper=verifyPiperModels,whisperSmall=null,verifySmall=verifyWhisperSmall}={}){
 if(synthetic!==true||typeof previewOnly!=="boolean"||typeof python!=="string"||!python)throw Error("Explicit synthetic readiness check required");
 const checks=[];
 const add=(name,ok,detail)=>checks.push({name,ok:Boolean(ok),detail});
 const [major,minor]=String(nodeVersion).split(".").map(Number);
 add("Node.js",major===22&&minor>=13||major>22,"Node 22.13+ required");
 try{const r=run(process.execPath,["--input-type=module","-e","import {DatabaseSync} from 'node:sqlite'; const db=new DatabaseSync(':memory:'); db.close();"]);add("Node SQLite",r.ok,"Built-in in-memory SQLite") }catch{add("Node SQLite",false,"Built-in in-memory SQLite unavailable")}
 if(previewOnly&&whisperSmall!==null)throw Error("Small recovery requires voice mode");
 if(!previewOnly){
  const probe=(bin,args)=>{try{return run(bin,args)}catch{return {ok:false,out:""}}};
  const py=probe(python,["-c","import sys; print(str(sys.version_info.major)+'.'+str(sys.version_info.minor))"]);
  add("Python 3.11",py.ok&&py.out.trim()==="3.11","Prototype requires Python 3.11");
  const vosk=py.ok?probe(python,["-c","import importlib.metadata,vosk; print(importlib.metadata.version('vosk'))"]):{ok:false,out:""};
  add("Vosk 0.3.45",vosk.ok&&vosk.out.trim()==="0.3.45","Pinned tested ASR package");
  add("eSpeak NG",probe("espeak-ng",["--version"]).ok,"Executable on PATH");
  add("FFmpeg",probe("ffmpeg",["-version"]).ok,"Executable on PATH");
  add("English model",modelExists(enModel),"Local model files readable; model content not verified by this check");
  add("Spanish model",modelExists(esModel),"Local model files readable; model content not verified by this check");
  if(whisperSmall!==null){const p=probe(python,["-c","import importlib.metadata,faster_whisper; print(importlib.metadata.version('faster-whisper'))"]);add("Faster-Whisper 1.2.1",p.ok&&p.out.trim()==="1.2.1","Optional experimental offline recovery package");let verified=false;try{verifySmall(whisperSmall);verified=true}catch{}add("Whisper Small model",verified,"Four pinned local model files must match; no downloads")}
  if(piperRoot!==null){const p=probe(python,["-c","import importlib.metadata,piper_tts; print(importlib.metadata.version('piper-tts'))"]);add("Piper 1.9.0",p.ok&&p.out.trim()==="1.9.0","Optional pinned offline neural reply engine");let verified=false;try{verifyPiper(piperRoot);verified=true}catch{}add("Piper voices",verified,"Both pinned local ONNX and configuration checksums must match") }
 }
 return {synthetic:true,mode:previewOnly?"preview":"voice",ready:checks.every(c=>c.ok),checks}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const {values}=parseArgs({options:{synthetic:{type:"boolean"},"preview-only":{type:"boolean"},"en-model":{type:"string"},"es-model":{type:"string"},python:{type:"string"}},strict:true});
 try{const result=checkLocal({synthetic:values.synthetic,previewOnly:values["preview-only"]??false,enModel:values["en-model"],esModel:values["es-model"],python:values.python});console.log(JSON.stringify(result,null,2));process.exitCode=result.ready?0:1}catch(e){console.error(e.message);process.exitCode=1}
}
