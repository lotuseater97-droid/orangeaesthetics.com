/* Experimental bounded PCM endpoint detector. Synthetic fixtures only; not a clinical or carrier VAD. */
const WINDOW_MS=20, PRE_WINDOWS=15, START_WINDOWS=3, END_WINDOWS=30, WAIT_WINDOWS=600, MAX_WINDOWS=400;
function rms(pcm){let energy=0;for(let i=0;i<pcm.length;i+=2){const s=pcm.readInt16LE(i);energy+=s*s}return Math.sqrt(energy/(pcm.length/2))}
export class TurnDetector {
 constructor(){this.reset()}
 reset(){this.rate=null;this.remainder=Buffer.alloc(0);this.pre=[];this.frames=[];this.active=false;this.voiced=0;this.quiet=0;this.wait=0;this.noise=80}
 push(pcm,rate){
  if(!Buffer.isBuffer(pcm)||!pcm.length||pcm.length%2||![8000,16000].includes(rate)||pcm.length>65535)throw Error("Invalid PCM frame");
  if(this.rate!==null&&this.rate!==rate)throw Error("PCM rate changed within turn");
  this.rate=rate;
  const size=rate*2*WINDOW_MS/1000;
  let data=Buffer.concat([this.remainder,pcm]);const results=[];
  this.remainder=Buffer.alloc(0);
  for(let offset=0;offset+size<=data.length;offset+=size){
   const frame=Buffer.from(data.subarray(offset,offset+size));
   const level=rms(frame), threshold=Math.max(230,Math.min(1800,this.noise*3));
   const voiced=level>=threshold;
   if(!this.active){
    this.wait++;this.pre.push(frame);if(this.pre.length>PRE_WINDOWS)this.pre.shift();
    if(voiced)this.voiced++;else{this.voiced=0;this.noise=.95*this.noise+.05*Math.min(level,600)}
    if(this.voiced>=START_WINDOWS){
     this.active=true;this.frames=this.pre.slice();this.pre=[];this.quiet=0;
    }else if(this.wait>=WAIT_WINDOWS){
     this.reset();results.push({kind:"no_input"});return results;
    }
   }else{
    this.frames.push(frame);this.quiet=voiced?0:this.quiet+1;
    if(this.quiet>=END_WINDOWS){
     // Retain 120 ms of trailing silence, discard only the excess.
     const audio=Buffer.concat(this.frames.slice(0,this.frames.length-(END_WINDOWS-6)));
     this.reset();results.push({kind:"speech",pcm:audio,rate});return results;
    }
    if(this.frames.length>=MAX_WINDOWS){this.reset();results.push({kind:"limit"});return results}
   }
  }
  this.remainder=Buffer.from(data.subarray(data.length-data.length%size));
  return results
 }
}
