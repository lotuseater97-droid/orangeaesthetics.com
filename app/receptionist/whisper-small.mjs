/* Optional, explicitly installed and checksum-verified local Small recognizer.
   Synthetic only. No model downloads, live calls, or automatic profile promotion. */
import {createHash} from "node:crypto";
import {lstatSync,realpathSync,openSync,readSync,closeSync} from "node:fs";
import {join,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {OfflineAsr} from "./offline-asr.mjs";
import {RecoverableAsr} from "./recoverable-asr.mjs";
import {createGuidedRecovery} from "./speech-recovery.mjs";
const assets=Object.freeze({
 "model.bin":[483546902,"3e305921506d8872816023e4c273e75d2419fb89b24da97b4fe7bce14170d671"],
 "config.json":[2370,"b55496ac7940a7ae47d2c01eab40edfd8701feec1229d9cce3b40014383fb828"],
 "tokenizer.json":[2203239,"fb7b63191e9bb045082c79fd742a3106a12c99513ab30df4a0d47fa6cb6fd0ab"],
 "vocabulary.txt":[459861,"34ce3fe1c5041027b3f8d42912270993f986dbc4bb34cf27f951e34a1e453913"]
});
export function verifyWhisperSmall(root){
 if(typeof root!=="string"||!root.trim())throw Error("Explicit local Small model folder required");
 const base=realpathSync(root),buffer=Buffer.alloc(1024*1024);
 for(const [name,[size,expected]] of Object.entries(assets)){
  const path=join(base,name),stat=lstatSync(path);
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size!==size||dirname(realpathSync(path))!==base)throw Error("Invalid pinned Small model file");
  const fd=openSync(path,"r"),hash=createHash("sha256");let total=0;
  try{for(;;){const n=readSync(fd,buffer,0,buffer.length,null);if(!n)break;total+=n;if(total>size)throw Error("Small model changed during verification");hash.update(buffer.subarray(0,n))}}finally{closeSync(fd)}
  if(total!==size||hash.digest("hex")!==expected)throw Error("Small model checksum mismatch")
 }
 return base
}
export function createRecoveryRuntime({synthetic,primary,secondary,profile="small-greedy"}={}){
 if(synthetic!==true||!["small-greedy","small-contextual"].includes(profile)||![primary,secondary].every(w=>w&&["status","prepare","restart","recognize","stop"].every(k=>typeof w[k]==="function")))throw Error("Explicit synthetic recovery runtime required");
 let attempts=0,recovered=0,unavailable=0,lastRecovery="NOT_RUN",busy=false,stopped=false;
 const status=()=>({...primary.status(),profile,secondary:secondary.status(),recovery:{attempts,recovered,unavailable,last:lastRecovery},degraded:secondary.status().state!=="READY"});
 const recover=createGuidedRecovery({synthetic:true,primary:req=>primary.recognize(req),secondary:async req=>{
  if(stopped||secondary.status().state!=="READY"){unavailable++;lastRecovery="UNAVAILABLE";throw Error("Secondary not prepared")}
  attempts++;lastRecovery="REJECTED";
  try{return await secondary.recognize(req)}catch(e){lastRecovery="FAILED";throw e}
 }});
 async function exclusive(fn){if(stopped||busy)throw Error("Synthetic recovery operation unavailable");busy=true;try{return await fn()}finally{busy=false}}
 return {
  status,
  prepare:()=>exclusive(async()=>{await primary.prepare();try{await secondary.prepare();lastRecovery="READY"}catch{lastRecovery="UNAVAILABLE"}return status()}),
  restart:()=>exclusive(async()=>{await primary.restart();try{await secondary.restart();lastRecovery="READY"}catch{lastRecovery="UNAVAILABLE"}return status()}),
  recognize:req=>exclusive(async()=>{
   const result=await recover(req);
   if(result.source==="secondary"){recovered++;lastRecovery="RECOVERED"}
   return result.result
  }),
  async stop(){stopped=true;await Promise.all([primary.stop(),secondary.stop()])}
 }
}
export function createSmallRecovery({synthetic,primary,root,contextual=false,python,verify=verifyWhisperSmall}={}){
 if(synthetic!==true||typeof contextual!=="boolean"||typeof verify!=="function")throw Error("Explicit synthetic Small model required");
 const model=verify(root);
 const workerPath=fileURLToPath(new URL(contextual?"./whisper_context_worker.py":"./whisper_worker.py",import.meta.url));
 const secondary=new RecoverableAsr({synthetic:true,create:()=>OfflineAsr.start({synthetic:true,enModel:model,esModel:model,python,workerPath,timeoutMs:3000,startupMs:45000})});
 return createRecoveryRuntime({synthetic:true,primary,secondary,profile:contextual?"small-contextual":"small-greedy"})
}
