/* Synthetic, offline, half-duplex call controller. No listener, carrier or live data. */
import {randomUUID} from "node:crypto";
import {AudioSocketDecoder,encodeFrame} from "./audiosocket.mjs";
import {TurnDetector} from "./turn-detector.mjs";
import {contextFor,guidedText,guidedPrompt} from "./guided-speech.mjs";
const terminal=new Set(["handoff","clinical_handoff","emergency","end"]);
const prompts={
 en:{digits:"Enter the fictional ten digit callback number, then press pound. Press star for the main menu.",confirm:"Press 1 on your keypad to confirm, or 2 to correct the number.",unsupported:"I could not process that audio. Please use the keypad.",failure:"The system could not complete that action. Please contact staff directly.",limit:"This simulated call has reached its limit. Please contact staff."},
 es:{digits:"Marque el número ficticio de diez dígitos y luego numeral. Marque asterisco para el menú principal.",confirm:"Marque 1 para confirmar, o 2 para corregir el número.",unsupported:"No pude procesar el audio. Use el teclado.",failure:"No se pudo completar la acción. Contacte al personal.",limit:"La llamada simulada alcanzó su límite. Contacte al personal."}
};
export class DemoCall {
 constructor({synthetic,store,recognize,synthesize,maxTurns=40,autoTurns=false}={}){
  if(synthetic!==true||!store||typeof recognize!=="function"||typeof synthesize!=="function"||!Number.isInteger(maxTurns)||maxTurns<1||maxTurns>80)throw Error("Synthetic call configuration required");
  if(typeof autoTurns!=="boolean")throw Error("Invalid turn mode");
  Object.assign(this,{store,recognize,synthesize,maxTurns,autoTurns});
  this.detector=autoTurns?new TurnDetector():null;
  this.decoder=new AudioSocketDecoder();this.id="demo-"+randomUUID();this.phase="menu";this.lang="en";this.digits="";this.turns=0;this.started=false;this.closed=false;this.busy=false;this.audio=[];this.bytes=0;this.rate=null;
 }
 clearAudio(){this.audio=[];this.bytes=0;this.rate=null;this.detector?.reset()}
 async say(message,action="reply",requestId=null){
  const frames=[];
  if(message!==null){
   try{
    const pcm=await this.synthesize({text:message,lang:this.lang,synthetic:true});
    if(!Buffer.isBuffer(pcm)||!pcm.length||pcm.length%2||pcm.length>8000*2*75)throw Error("Invalid synthesized audio");
    for(let i=0;i<pcm.length;i+=320)frames.push(encodeFrame(16,pcm.subarray(i,i+320)));
   }catch{this.closed=true;this.clearAudio();this.digits="";return {message:null,action:"audio_failure",requestId,frames:[encodeFrame(0)],synthetic:true}}
  }
  if(terminal.has(action)||action==="failure"||action==="limit"){this.closed=true;this.clearAudio();this.digits="";frames.push(encodeFrame(0))}
  return {message,action,requestId,frames,synthetic:true};
 }
 async dispatch(type,text="",confidence){
  if(this.turns>=this.maxTurns&&type!=="hangup")return this.say(prompts[this.lang].limit,"limit");
  this.turns++;
  let r;
  try{r=this.store.handle({synthetic:true,channel:"call",sessionId:this.id,eventId:"demo-"+randomUUID(),type,text,...(type==="speech"?{confidence}:{})})}
  catch{return this.say(prompts[this.lang].failure,"failure")}
  this.phase=r.phase;this.lang=r.lang;
  if(this.phase!=="number")this.digits="";
  let message=r.message;
  if(type==="speech"&&!text&&r.action==="reply"&&message)message+=" "+guidedPrompt(this.lang,this.phase);
  if(this.phase==="number")message=prompts[this.lang].digits;
  if(this.phase==="confirm"&&message)message=message+" "+prompts[this.lang].confirm;
  return this.say(message,r.action,r.requestId);
 }
 async digit(d){
  this.clearAudio();
  if(d==="*"){this.digits="";return this.dispatch("text","menu")}
  if(this.phase==="number"){
   if(d==="#"){const value=this.digits;this.digits="";return value.length===10?this.dispatch("keypad",value):this.dispatch("text","")}
   if(!/^\d$/.test(d))return this.dispatch("text","");
   if(this.digits.length>=10){this.digits="";return this.dispatch("text","")}
   this.digits+=d;return null
  }
  if(d==="#")return this.dispatch("text","repeat");
  if(!/^\d$/.test(d))return this.dispatch("text","");
  return this.dispatch("keypad",d)
 }
 async feed(chunk){
  if(this.busy||this.closed)throw Error("Call busy or closed");
  this.busy=true;
  try{
   const events=[];
   for(const frame of this.decoder.push(chunk)){
    if(this.closed)break;
    if(frame.kind==="uuid"){this.started=true;events.push(await this.dispatch("start"))}
    else if(frame.kind==="dtmf"){const r=await this.digit(frame.digit);if(r)events.push(r)}
    else if(frame.kind==="audio"){
     if(this.autoTurns){
      let turns;try{turns=this.detector.push(frame.pcm,frame.rate)}catch{this.clearAudio();turns=[{kind:"limit"}]}
      for(const turn of turns){
       if(this.closed)break;
       if(turn.kind==="speech")events.push(await this.recognizeTurn(turn.pcm,turn.rate));
       else events.push(await this.dispatch("speech","",0));
      }
      continue
     }
     if(![8000,16000].includes(frame.rate)||this.rate!==null&&this.rate!==frame.rate){this.clearAudio();events.push(await this.dispatch("speech","",0));continue}
     if(this.bytes+frame.pcm.length>frame.rate*2*8){this.clearAudio();events.push(await this.dispatch("speech","",0));continue}
     this.rate=frame.rate;this.bytes+=frame.pcm.length;this.audio.push(frame.pcm)
    }
    else if(frame.kind==="end"||frame.kind==="error"){this.clearAudio();this.digits="";events.push(await this.dispatch("hangup"));this.closed=true}
   }
   return events
  }catch{this.closed=true;this.clearAudio();this.digits="";return [await this.say(null,"failure")]}
  finally{this.busy=false}
 }
 async recognizeTurn(pcm,rate){
   if(!pcm.length)return await this.dispatch("speech","",0);
   let r;try{r=await this.recognize({pcm,rate,lang:this.lang,synthetic:true,context:contextFor(this.phase)})}catch{return await this.dispatch("speech","",0)}
   if(r?.synthetic!==true||typeof r.text!=="string"||r.text.length>256||!Number.isFinite(r.confidence)||r.confidence<0||r.confidence>1)return await this.dispatch("speech","",0);
   // Exact context-specific command mapping; unknown speech cannot become a guessed service.
   const text=guidedText(r,this.lang,contextFor(this.phase));
   return await this.dispatch("speech",text,text?r.confidence:0)
 }
 async finishSpeech(){
  if(this.autoTurns||this.busy||this.closed||!this.started)throw Error("Explicit turn unavailable");
  this.busy=true;
  try{const pcm=Buffer.concat(this.audio),rate=this.rate;this.clearAudio();return await this.recognizeTurn(pcm,rate)}finally{this.busy=false}
 }
 async timeout(){if(this.busy||this.closed||!this.started)throw Error("Call unavailable");this.busy=true;try{this.clearAudio();this.digits="";return await this.dispatch("timeout")}finally{this.busy=false}}
}
