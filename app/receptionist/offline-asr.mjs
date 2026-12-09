/* Synthetic local subprocess client; one in-flight turn, bounded I/O and timeouts. */
import {spawn} from "node:child_process";
import {fileURLToPath} from "node:url";
export class OfflineAsr {
 static async start({synthetic,enModel,esModel,python=process.env.OA_DEMO_PYTHON||(process.platform==="win32"?"python":"python3"),workerPath=fileURLToPath(new URL("./asr-worker.py",import.meta.url)),timeoutMs=10000,startupMs=45000}={}){
  if(synthetic!==true||typeof enModel!=="string"||!enModel||typeof esModel!=="string"||!esModel||!Number.isInteger(timeoutMs)||timeoutMs<100||timeoutMs>30000||!Number.isInteger(startupMs)||startupMs<100||startupMs>60000)throw Error("Invalid synthetic speech configuration");
  const instance=new OfflineAsr({enModel,esModel,python,workerPath,timeoutMs,startupMs});
  try{await instance.ready;return instance}catch(e){instance.close();throw e}
 }
 constructor({enModel,esModel,python,workerPath,timeoutMs,startupMs}){
  this.timeoutMs=timeoutMs;this.closed=false;this.pending=null;this.seq=0;this.buffer="";this.isReady=false;
  this.child=spawn(python,[workerPath,"--synthetic","--en-model",enModel,"--es-model",esModel],{stdio:["pipe","pipe","pipe"],windowsHide:true});
  this.ready=new Promise((resolve,reject)=>{this.resolveReady=resolve;this.rejectReady=reject});
  this.startTimer=setTimeout(()=>this.fail("Speech worker startup timeout"),startupMs);
  this.child.stdout.setEncoding("utf8");
  this.child.stdout.on("data",chunk=>this.consume(chunk));
  this.child.stderr.resume();
  this.child.stdin.on("error",()=>this.fail("Speech worker input failed"));
  this.child.on("error",()=>this.fail("Speech worker unavailable"));
  this.child.on("exit",()=>this.fail("Speech worker exited"));
 }
 consume(chunk){
  if(this.closed)return;
  this.buffer+=chunk;
  if(this.buffer.length>16384){this.fail("Speech worker response exceeded limit");return}
  let idx;
  while((idx=this.buffer.indexOf("\n"))!==-1){
   const line=this.buffer.slice(0,idx);this.buffer=this.buffer.slice(idx+1);
   let r;try{r=JSON.parse(line)}catch{this.fail("Invalid speech worker response");return}
   if(!this.isReady){
    if(r?.ready!==true||r.synthetic!==true){this.fail("Invalid speech worker startup");return}
    this.isReady=true;clearTimeout(this.startTimer);this.missing=r.missing;this.resolveReady();continue
   }
   const p=this.pending;
   if(!p||r?.id!==p.id){this.fail("Unexpected speech worker response");return}
   this.pending=null;clearTimeout(p.timer);
   const v=r.result;
   if(r.ok===true&&v?.synthetic===true&&typeof v.text==="string"&&v.text.length<=256&&Number.isFinite(v.confidence)&&v.confidence>=0&&v.confidence<=1)p.resolve(v);
   else p.reject(Error("Speech recognition failed"))
  }
 }
 recognize({pcm,rate,lang,synthetic,context="legacy",conditioning="raw",decoding="guided"}={}){
  if(this.closed||!this.isReady||this.pending||synthetic!==true||!Buffer.isBuffer(pcm)||!["en","es"].includes(lang)||!["legacy","menu","price","service","restricted"].includes(context)||!["guided","unconstrained"].includes(decoding)||decoding==="unconstrained"&&(!["menu","price","service"].includes(context)||conditioning!=="raw")||!["raw","quiet-gate"].includes(conditioning)||conditioning!=="raw"&&!["menu","price","service"].includes(context)||![8000,16000].includes(rate)||!pcm.length||pcm.length%2||pcm.length>rate*2*8)return Promise.reject(Error("Invalid or busy synthetic speech turn"));
  const id=++this.seq;
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>this.fail("Speech turn timeout"),this.timeoutMs);
   this.pending={id,timer,resolve,reject};
   this.child.stdin.write(JSON.stringify({id,synthetic:true,lang,rate,context,conditioning,decoding,pcm:pcm.toString("base64")})+"\n",error=>{if(error)this.fail("Speech worker write failed")});
  })
 }
 fail(message){
  if(this.closed)return;
  this.closed=true;clearTimeout(this.startTimer);
  if(!this.isReady)this.rejectReady(Error(message));
  if(this.pending){const p=this.pending;this.pending=null;clearTimeout(p.timer);p.reject(Error(message))}
  this.child.kill();
 }
 close(){this.fail("Speech worker closed")}
}
