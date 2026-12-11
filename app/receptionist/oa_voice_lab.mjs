/* Loopback-only synthetic voice laboratory. No store, carrier, external
   requests, arbitrary file reads, model download, or execution authority. */
import http from "node:http";
import {randomBytes} from "node:crypto";
import {readFileSync} from "node:fs";
import {spawn} from "node:child_process";
import {createInterface} from "node:readline";
import {fileURLToPath,pathToFileURL} from "node:url";
import {load} from "./oa_language_model.mjs";
import {proposeV4} from "./oa_language_v4.mjs";
import {VOICE_PROMPTS} from "./voice-prompts.mjs";
const page=readFileSync(new URL("./oa_voice_lab.html",import.meta.url),"utf8"),script=readFileSync(new URL("./oa_voice_lab_client.js",import.meta.url),"utf8");
const maxBody=185000;
export async function startVoiceLab({worker,predict,port=0}){
 if(!worker?.info?.synthetic||worker.info.canExecute!==false||!Array.isArray(worker.info.approved)||typeof worker.call!=="function"||typeof predict!=="function"||!Number.isInteger(port)||port<0||port>65535)throw Error("Invalid private lab");
 let authority,busy=false;const token=randomBytes(32).toString("hex");
 const send=(res,code,body,type="application/json; charset=utf-8")=>{
  res.writeHead(code,{"Content-Type":type,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","X-Frame-Options":"DENY","Permissions-Policy":"microphone=(self), camera=(), geolocation=()","Content-Security-Policy":"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; media-src blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});res.end(body)
 };
 const j=(res,code,body)=>send(res,code,JSON.stringify(body));
 const server=http.createServer(async(req,res)=>{
  if(req.headers.host!==authority||(req.headers.origin&&req.headers.origin!=="http://"+authority)||req.headers["sec-fetch-site"]==="cross-site")return j(res,403,{error:"Loopback origin required"});
  if(req.method==="GET"){
   if(req.url==="/")return send(res,200,page,"text/html; charset=utf-8");
   if(req.url==="/client.js")return send(res,200,script,"application/javascript; charset=utf-8");
   if(req.url==="/meta")return j(res,200,{...worker.info,token});
   return j(res,404,{error:"Not found"})
  }
  if(req.method!=="POST"||req.url!=="/diagnostic")return j(res,404,{error:"Not found"});
  if(req.headers.origin!=="http://"+authority||req.headers["x-oa-lab-token"]!==token||!String(req.headers["content-type"]??"").startsWith("application/json"))return j(res,403,{error:"Local consent token required"});
  if(busy)return j(res,409,{error:"One diagnostic at a time"});
  if(Number(req.headers["content-length"]??0)>maxBody)return j(res,413,{error:"Input too large"});
  busy=true;
  try{
   let chunks=[],n=0;
   for await(const c of req){n+=c.length;if(n>maxBody)throw Error("Oversized input");chunks.push(c)}
   const v=JSON.parse(Buffer.concat(chunks).toString("utf8"));
   if(v.synthetic!==true||!["en","es"].includes(v.lang)||!Number.isInteger(v.voice)||!worker.info.voice.some(w=>w.id===v.voice)||!["listen","speak"].includes(v.op))return j(res,400,{error:"Explicit synthetic lab input required"});
   if(v.op==="speak"){
    if(!Number.isInteger(v.response)||!worker.info.approved.some(q=>q.id===v.response&&q.lang===v.lang))return j(res,400,{error:"Select exact approved response"});
    const audio=await worker.call("speak",{voice:v.voice,response:v.response});
    if(audio.canExecute!==false)throw Error("Unsafe response");
    return j(res,200,{synthetic:true,canExecute:false,audio})
   }
   if(typeof v.pcm!=="string"||v.pcm.length>170668||!/^[A-Za-z0-9+/]+={0,2}$/.test(v.pcm))return j(res,400,{error:"Invalid PCM"});
   const b=Buffer.from(v.pcm,"base64");if(b.toString("base64")!==v.pcm||!b.length||b.length>128000||b.length%2)return j(res,400,{error:"Invalid bounded PCM"});
   const heard=await worker.call("listen",{lang:v.lang,pcm:v.pcm});
   if(heard.canExecute!==false||!Array.isArray(heard.rows))throw Error("Unsafe listener");
   const proposals=heard.rows.map(row=>{
    if(row.canExecute!==false||row.requiresPhysicalKeypad!==true)throw Error("Unsafe diagnostic");
    const p=row.text?predict(v.lang,row.text):null;
    if(p&&(p.canExecute!==false||p.requiresPhysicalKeypad!==true))throw Error("Unsafe proposal");
    return {...row,proposal:p?{action:p.action,intents:p.intents,service:p.service}:null}
   });
   // Even an exact diagnostic decode cannot confirm, book or quote.
   // Speak only fixed approved menu/handoff messages; never echo input.
   const actions=new Set(proposals.map(p=>p.proposal?.action));
   const key=actions.has("emergency_handoff")?"emergency":actions.has("clinical_handoff")?"clinical":actions.has("human_handoff")?"handoff":"menu";
   const chosen=worker.info.approved.find(q=>q.lang===v.lang&&q.text===VOICE_PROMPTS[v.lang][key]);
   if(!chosen)throw Error("No approved prompt");
   const audio=await worker.call("speak",{voice:v.voice,response:chosen.id});
   if(audio.canExecute!==false)throw Error("Unsafe voice response");
   return j(res,200,{synthetic:true,canExecute:false,requiresPhysicalKeypad:true,rows:proposals,audio,reason:heard.reason??null})
  }catch{return j(res,400,{error:"Private diagnostic failed. No action was taken."})}
  finally{busy=false}
 });
 server.requestTimeout=30000;server.headersTimeout=10000;
 await new Promise((ok,err)=>{server.once("error",err);server.listen(port,"127.0.0.1",ok)});
 authority="127.0.0.1:"+server.address().port;
 return {url:"http://"+authority,close:()=>new Promise(ok=>server.close(ok))}
}
export async function openWorker(args,{python=process.env.PYTHON??"python"}={}){
 const child=spawn(python,["-u",fileURLToPath(new URL("./oa_voice_lab_worker.py",import.meta.url)),...args],{stdio:["pipe","pipe","inherit"],windowsHide:true});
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
export function languagePredict(path){
 const b=JSON.parse(readFileSync(path,"utf8"));if(b.weightsSha256!=="dea19ba1808ac060ccd29e1be21b5127c4c64684f26598bf85628b844933d777")throw Error("Changed exact V4 model");
 const w=load(b);return (lang,text)=>proposeV4(w,{synthetic:true,lang,text,state:{lastService:null,age:0}})
}
async function main(){
 const args=process.argv.slice(2),i=args.indexOf("--language");
 if(!args.includes("--synthetic")||i<0||!args[i+1])throw Error("Usage: node oa_voice_lab.mjs --synthetic --language MODEL --plan DIR --asr DIR --voice DIR [--asr DIR] [--voice DIR] [--expansion DIR]");
 const predict=languagePredict(args[i+1]);args.splice(i,2);
 const w=await openWorker(args);let lab;
 try{lab=await startVoiceLab({worker:w,predict});console.log("Private synthetic voice lab: "+lab.url);const close=()=>{w.close();lab.close().finally(()=>process.exit(0))};process.once("SIGINT",close);process.once("SIGTERM",close)}
 catch(e){w.close();throw e}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)main().catch(e=>{console.error(e.message);process.exitCode=1});
