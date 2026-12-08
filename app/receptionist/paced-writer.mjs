/* One bounded output writer. PCM frames are emitted at their 8 kHz sample duration. */
import {setTimeout as delay} from "node:timers/promises";
export class PacedWriter {
 constructor({write,onDrain=()=>{},onError=()=>{},sleep=delay}={}){
  if(typeof write!=="function"||typeof onDrain!=="function"||typeof onError!=="function"||typeof sleep!=="function")throw Error("Invalid paced writer");
  Object.assign(this,{write,onDrain,onError,sleep});this.queue=[];this.running=false;this.stopped=false;this.task=Promise.resolve();
 }
 get active(){return this.running||this.queue.length>0}
 enqueue(frames){
  if(this.stopped||!Array.isArray(frames)||this.queue.length+frames.length>3751)throw Error("Output queue limit");
  const batch=frames.map((frame,i)=>{
   if(!Buffer.isBuffer(frame)||frame.length<3||frame.readUInt16BE(1)!==frame.length-3)throw Error("Invalid output frame");
   if(frame[0]===0&&frame.length===3&&i===frames.length-1)return Buffer.from(frame);
   if(frame[0]!==16||frame.length<5||frame.length>323||(frame.length-3)%2)throw Error("Invalid paced PCM");
   return Buffer.from(frame)
  });
  if(this.queue.some(f=>f[0]===0)&&batch.length)throw Error("Output already terminating");
  this.queue.push(...batch);
  if(!this.running&&this.queue.length){this.running=true;this.task=this.pump()}
 }
 interrupt(){if(!this.stopped)this.queue=[]}
 stop(){this.stopped=true;this.queue=[];return this.task}
 async pump(){
  try{
   while(!this.stopped&&this.queue.length){
    const frame=this.queue.shift();await this.write(frame);
    if(frame[0]===16)await this.sleep((frame.length-3)/16);
   }
  }catch{this.stopped=true;this.queue=[];this.onError()}
  finally{this.running=false;if(!this.stopped)this.onDrain()}
 }
}
