import {spawn} from "node:child_process";
import {createInterface} from "node:readline";
import {fileURLToPath,pathToFileURL} from "node:url";
import {startVoiceLab,languagePredict} from "./oa_voice_lab.mjs";
export async function openExperimentalWorker(args,{python=process.env.PYTHON??"python"}={}){
 const child=spawn(python,["-u",fileURLToPath(new URL("./oa_experimental_lab_worker.py",import.meta.url)),...args],{stdio:["pipe","pipe","inherit"],windowsHide:true});
 const lines=createInterface({input:child.stdout,crlfDelay:Infinity}),iter=lines[Symbol.asyncIterator]();let id=0,dead=false;
 child.on("error",()=>{dead=true;lines.close()});child.on("exit",()=>{dead=true;lines.close()});
 async function next(timeout=90000){
  let timer;
  try{const r=await Promise.race([iter.next(),new Promise((_,no)=>{timer=setTimeout(()=>no(Error("Local model timeout")),timeout)})]);if(r.done||r.value.length>4000000)throw Error("Closed or oversized local worker");return JSON.parse(r.value)}
  catch(e){dead=true;child.kill();throw e}finally{clearTimeout(timer)}
 }
 try{
  const info=await next();if(info.ready!==true||info.synthetic!==true||info.canExecute!==false)throw Error("Invalid model startup");
  return {info,async call(op,payload){if(dead)throw Error("Model worker stopped");const current=++id;child.stdin.write(JSON.stringify({id:current,synthetic:true,op,...payload})+"\n");const q=await next();if(q.id!==current||q.ok!==true||q.synthetic!==true||q.canExecute!==false)throw Error("Local model rejected diagnostic");return q},close(){dead=true;child.kill();lines.close()}}
 }catch(e){child.kill();throw e}
}

async function main(){
 const args=process.argv.slice(2),i=args.indexOf("--language");if(!args.includes("--synthetic")||i<0||!args[i+1])throw Error("Explicit synthetic inputs required");
 const predict=languagePredict(args[i+1]);args.splice(i,2);const w=await openExperimentalWorker(args);
 try{const lab=await startVoiceLab({worker:w,predict});console.log("Experimental private voice lab: "+lab.url);const close=()=>{w.close();lab.close().finally(()=>process.exit(0))};process.once("SIGINT",close);process.once("SIGTERM",close)}catch(e){w.close();throw e}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error(e.message);process.exitCode=1});
