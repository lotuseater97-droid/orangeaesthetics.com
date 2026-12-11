// Local-only camera scan, no image upload, persistence, automatic inventory action or clinical authority.
import {parseMedicationCode} from './medication-code.mjs';
export function createMedicationScanner({video,onStatus,onState,onCode}){
 if(!video||[onStatus,onState,onCode].some(f=>typeof f!=='function'))throw TypeError('Scanner controls required');
 let sequence=0,stream=null,frameTimer=null,deadline=null,running=false;
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
 const stopTracks=s=>s?.getTracks().forEach(t=>t.stop());
 function stop(message){
  sequence++;running=false;clearTimeout(frameTimer);clearTimeout(deadline);frameTimer=deadline=null;
  stopTracks(stream);stream=null;video.pause();video.srcObject=null;video.hidden=true;
  canvas.width=canvas.height=0;onState(false);if(message)onStatus(message);
 }
 async function start(){
  if(running)return;
  if(!navigator.mediaDevices?.getUserMedia){onStatus('Camera unavailable. Enter the medication code manually.');return;}
  const stamp=++sequence;running=true;onState(true);onStatus('Requesting camera access…');
  deadline=setTimeout(()=>{if(stamp===sequence)stop('Camera session ended. Enter the code manually or start again.');},90000);
  try{
   let native=null,decode=null;
   try{
    if(typeof globalThis.BarcodeDetector==='function'){
     const supported=await globalThis.BarcodeDetector.getSupportedFormats();
     const formats=['data_matrix','qr_code','code_128','ean_13','ean_8','upc_a','upc_e'].filter(f=>supported.includes(f));
     if(formats.length)native=new globalThis.BarcodeDetector({formats});
    }
   }catch{}
   if(ctx)try{const m=await import('/checkin-decoder.mjs');if(typeof m.default==='function')decode=m.default;}catch{}
   if(stamp!==sequence)return;
   if(!native&&!decode){stop('Barcode decoder unavailable. Enter the medication code manually.');return;}
   const acquired=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}});
   if(stamp!==sequence){stopTracks(acquired);return;}
   stream=acquired;for(const track of stream.getVideoTracks())track.addEventListener('ended',()=>{if(stamp===sequence)stop('Camera disconnected. Enter the code manually.');},{once:true});
   video.srcObject=stream;video.hidden=false;await video.play();if(stamp!==sequence)return;
   onStatus(native?'Point the camera at the medication barcode or QR.':'QR scanning available. For other barcodes enter the code manually.');
   const tick=async()=>{
    if(stamp!==sequence)return;
    try{
     if(video.readyState>=2&&video.videoWidth>0&&video.videoHeight>0){
      let values=[];
      if(native)try{values=(await native.detect(video)).map(x=>x.rawValue);}catch{native=null;}
      if(stamp!==sequence)return;
      if(decode&&!values.length){
       const ratio=Math.min(1,960/Math.max(video.videoWidth,video.videoHeight));canvas.width=Math.max(1,Math.round(video.videoWidth*ratio));canvas.height=Math.max(1,Math.round(video.videoHeight*ratio));
       ctx.drawImage(video,0,0,canvas.width,canvas.height);const image=ctx.getImageData(0,0,canvas.width,canvas.height);
       const hit=decode(image.data,image.width,image.height,{inversionAttempts:'attemptBoth'});if(hit)values=[hit.data];
      }
      if(values.length===1&&parseMedicationCode(values[0]).kind!=='invalid'){const value=values[0];stop('Code detected. Review the information below.');onCode(value);return;}
      if(values.length)onStatus('Show one supported medication code at a time, or enter it manually.');
      if(!native&&!decode){stop('Decoder unavailable. Enter the medication code manually.');return;}
     }
     if(stamp===sequence)frameTimer=setTimeout(tick,200);
    }catch{if(stamp===sequence)stop('Camera scan unavailable. Enter the code manually.');}
   };
   tick();
  }catch{if(stamp===sequence)stop('Camera unavailable or permission denied. Enter the code manually.');}
 }
 return Object.freeze({start,stop});
}
