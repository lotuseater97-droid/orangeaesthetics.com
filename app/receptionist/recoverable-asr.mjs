/* Bounded local ASR lifecycle. Never replay a failed utterance or silently switch to cloud ASR. */
export class RecoverableAsr {
 constructor({synthetic,create,maxStarts=3,backoffMs=1000,clock=Date.now}={}){
  if(synthetic!==true||typeof create!=="function"||!Number.isInteger(maxStarts)||maxStarts<1||maxStarts>4||!Number.isInteger(backoffMs)||backoffMs<0||backoffMs>30000||typeof clock!=="function")throw Error("Invalid synthetic recovery configuration");
  Object.assign(this,{create,maxStarts,backoffMs,clock});this.worker=null;this.starts=0;this.failures=0;this.nextStart=0;this.stopped=false;this.busy=false;this.pending=null;this.peakRssKiB=null;this.cpuSeconds=null;
 }
 status(){return {synthetic:true,state:this.stopped?"STOPPED":this.pending?"STARTING":this.busy?"BUSY":this.worker&&!this.worker.closed?"READY":this.starts>=this.maxStarts?"EXHAUSTED":"IDLE",starts:this.starts,failures:this.failures,remainingStarts:Math.max(0,this.maxStarts-this.starts),peakRssKiB:this.peakRssKiB,cpuSeconds:this.cpuSeconds}}
 async prepare(){
  if(this.stopped)throw Error("Speech runtime stopped");
  if(this.worker&&!this.worker.closed)return this.worker;
  if(this.pending)return this.pending;
  if(this.starts>=this.maxStarts||this.clock()<this.nextStart)throw Error("Speech restart unavailable");
  this.starts++;
  const task=(async()=>{
   let worker;
   try{
    worker=await this.create();
    if(this.stopped){worker?.close();throw Error("Speech runtime stopped")}
    if(!worker||worker.closed||typeof worker.recognize!=="function"||typeof worker.close!=="function")throw Error("Invalid speech worker");
    this.worker=worker;return worker
   }catch(e){if(!this.stopped){this.failures++;this.nextStart=this.clock()+this.backoffMs}throw e}
  })();
  this.pending=task;
  try{return await task}finally{if(this.pending===task)this.pending=null}
 }
 async recognize(req){
  if(this.stopped||this.busy||req?.synthetic!==true)throw Error("Synthetic speech runtime unavailable");
  this.busy=true;
  let worker;
  try{worker=await this.prepare();const result=await worker.recognize(req);if(Number.isFinite(result.peakRssKiB))this.peakRssKiB=Math.max(this.peakRssKiB??0,result.peakRssKiB);if(Number.isFinite(result.cpuSeconds))this.cpuSeconds=result.cpuSeconds;return result}
  catch(e){
   if(worker){worker.close();if(this.worker===worker)this.worker=null;if(!this.stopped){this.failures++;this.nextStart=this.clock()+this.backoffMs}}
   // Never repeat this audio turn after a crash.
   throw e
  }finally{this.busy=false}
 }
 async restart(){
  if(this.stopped||this.busy||this.pending||this.starts>=this.maxStarts||this.clock()<this.nextStart)throw Error("Speech restart unavailable");
  this.worker?.close();this.worker=null;
  await this.prepare();return this.status()
 }
 async stop(){
  this.stopped=true;this.worker?.close();this.worker=null;
  if(this.pending)await this.pending.catch(()=>{});
 }
}
