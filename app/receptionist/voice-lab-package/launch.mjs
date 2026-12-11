import {readFileSync,existsSync} from "node:fs";
import {createHash} from "node:crypto";
import {join,resolve,sep} from "node:path";
import {fileURLToPath} from "node:url";
import {spawn} from "node:child_process";
import assert from "node:assert/strict";
import {openWorker,startVoiceLab,languagePredict} from "./app/oa_voice_lab.mjs";
const root=fileURLToPath(new URL(".",import.meta.url)),models=join(root,"models"),sha=b=>createHash("sha256").update(b).digest("hex");
const m=JSON.parse(readFileSync(join(root,"PACKAGE-MANIFEST.json"),"utf8"));
if(m.synthetic!==true||m.diagnosticOnly!==true||!m.files||Number(process.versions.node.split(".")[0])<22)throw Error("Node.js 22+ and the exact private package are required");
for(const [name,hash] of Object.entries(m.files)){
 const p=resolve(root,name);
 if(!p.startsWith(resolve(root)+sep)||!existsSync(p)||sha(readFileSync(p))!==hash)throw Error("Changed package file: "+name);
}
if(process.argv.includes("--check")){console.log("Exact private lab package verified: "+m.source);process.exit(0)}
const python=process.env.OA_LAB_PYTHON??join(root,".venv","Scripts","python.exe");
const args=["--synthetic","--plan",join(models,"frontend"),"--asr",join(models,"hearing-current"),"--asr",join(models,"hearing-previous"),"--voice",join(models,"voice-current"),"--voice",join(models,"voice-previous")];
for(const name of ["en-v1","es-v1","en-v2","es-v2"])args.push("--expansion",join(models,name));
const w=await openWorker(args,{python});let lab;
try{
 lab=await startVoiceLab({worker:w,predict:languagePredict(join(models,"language","model.json"))});
 if(process.argv.includes("--smoke")){
  const meta=await (await fetch(lab.url+"/meta")).json();assert.equal(meta.asr.length,2);assert.equal(meta.voice.length,2);
  const f=JSON.parse(readFileSync(join(root,"fixtures","manifest.json"),"utf8")),results=[];
  for(const lang of ["en","es"]){
   const r=f.rows.find(x=>x.lang===lang),pcm=readFileSync(join(root,"fixtures",r.file));assert.equal(sha(pcm),r.sha256);
   for(const voice of [0,1]){
    const req=await fetch(lab.url+"/diagnostic",{method:"POST",headers:{"content-type":"application/json",origin:lab.url,"x-oa-lab-token":meta.token},body:JSON.stringify({synthetic:true,op:"listen",lang,voice,pcm:pcm.toString("base64")})});
    const q=await req.json();assert.equal(req.status,200);assert.equal(q.canExecute,false);assert.equal(q.rows.length,4);assert.ok(q.rows.every(x=>x.canExecute===false));
    const bytes=Buffer.from(q.audio.wav,"base64");assert.equal(bytes.toString("ascii",0,4),"RIFF");assert.ok(bytes.length>1000);
    results.push({lang,voice,decoders:q.rows.map(x=>x.decoder),audioBytes:bytes.length,canExecute:false});
   }
  }
  console.log("OA_WINDOWS_LAB_SMOKE "+JSON.stringify({source:m.source,results,models:meta.asr,voices:meta.voice}));
  w.close();await lab.close();
 }else{
  console.log("Private synthetic voice lab: "+lab.url+"\nClose this window or press Ctrl+C to stop.");
  if(process.platform==="win32"){const browser=spawn("rundll32.exe",["url.dll,FileProtocolHandler",lab.url],{stdio:"ignore",windowsHide:true});browser.on("error",()=>{});browser.unref()}
  const close=()=>{w.close();lab.close().finally(()=>process.exit(0))};process.once("SIGINT",close);process.once("SIGTERM",close);
 }
}catch(e){w.close();if(lab)await lab.close();throw e}
