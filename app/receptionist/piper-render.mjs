/* Opt-in local neural reply voice, using the already evaluated pinned Piper candidates. */
import {spawn} from "node:child_process";
import {createHash} from "node:crypto";
import {readFileSync,lstatSync,realpathSync} from "node:fs";
import {join,dirname} from "node:path";
import {fileURLToPath} from "node:url";
const voices=Object.freeze({
 en:["en_US-ljspeech-medium","6f52a751e2349abe7a76735eb09dc1875298c77ea2342ffd2fef79ff81b87f22","141d612cc0a95ed7efc1ca936b845c2364967f2e9217c5dbfcf69fc4d6c65860"],
 es:["es_MX-ald-medium","6ca4b9bc22b3fa19792c212822186fa0f34cb73c1bdced6be83e4038aa946e10","f0c958eed7d2de607746a9b3b140f0eafa9c58ab08eef472d0105f852ed5d3c4"]
});
export function verifyPiperModels(root){
 if(typeof root!=="string"||!root.trim())throw Error("Explicit local Piper folder required");
 const base=realpathSync(root),paths={};
 for(const [lang,[name,modelHash,configHash]] of Object.entries(voices)){
  for(const [suffix,expected,cap] of [[".onnx",modelHash,128*1024*1024],[".onnx.json",configHash,65536]]){
   const p=join(base,name+suffix),s=lstatSync(p);
   if(!s.isFile()||s.isSymbolicLink()||s.size<1||s.size>cap||dirname(realpathSync(p))!==base)throw Error("Invalid local Piper file");
   if(createHash("sha256").update(readFileSync(p)).digest("hex")!==expected)throw Error("Piper model or configuration checksum mismatch")
  }
  paths[lang]=join(base,name+".onnx")
 }
 return Object.freeze(paths)
}
export function createPiperRenderer({synthetic,root,python=process.env.OA_DEMO_PYTHON||(process.platform==="win32"?"python":"python3"),verify=verifyPiperModels,run=renderProcess}={}){
 if(synthetic!==true||typeof verify!=="function"||typeof run!=="function"||typeof python!=="string"||!python)throw Error("Synthetic Piper configuration required");
 const paths=verify(root);
 return async req=>{
  if(req?.synthetic!==true||!["en","es"].includes(req.lang)||typeof req.text!=="string"||!req.text.length||req.text.length>1200||Buffer.byteLength(req.text)>4800)throw Error("Invalid synthetic Piper response");
  const pcm=await run(python,paths[req.lang],req.text);
  if(!Buffer.isBuffer(pcm)||!pcm.length||pcm.length%2||pcm.length>1200000)throw Error("Invalid Piper response");
  return pcm
 }
}
function renderProcess(python,model,text){
 return new Promise((resolve,reject)=>{
  const child=spawn(python,[fileURLToPath(new URL("./piper_render.py",import.meta.url)),"--synthetic","--model",model],{stdio:["pipe","pipe","pipe"],windowsHide:true});
  let chunks=[],size=0,settled=false;
  const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);if(error){child.kill();reject(Error(error))}else resolve(value)};
  const timer=setTimeout(()=>finish("Local neural reply timed out"),20000);
  child.stderr.resume();child.stdin.on("error",()=>finish("Local neural input failed"));
  child.stdout.on("data",b=>{if(settled)return;size+=b.length;if(size>1200000)finish("Local neural reply exceeds limit");else chunks.push(b)});
  child.on("error",()=>finish("Local neural engine unavailable"));
  child.on("close",code=>code===0?finish(null,Buffer.concat(chunks)):finish("Local neural reply failed"));
  child.stdin.end(text,"utf8");
 })
}
