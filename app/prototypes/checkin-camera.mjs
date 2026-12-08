// Local camera frames only. No network frame transmission, recording, image files or storage.
const codePattern=/^oa1_[A-Za-z0-9_-]{43}$/;
export function drawCheckinQr(canvas,matrix){
 if(!Array.isArray(matrix)||matrix.length!==33||matrix.some(row=>typeof row!=='string'||!/^[01]{33}$/.test(row)))throw Error('Invalid QR matrix');
 const scale=7,quiet=4,size=(33+quiet*2)*scale;
 canvas.width=canvas.height=size;
 const ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas unavailable');
 ctx.fillStyle='#fff';ctx.fillRect(0,0,size,size);ctx.fillStyle='#000';
 for(let y=0;y<33;y++)for(let x=0;x<33;x++)if(matrix[y][x]==='1')ctx.fillRect((x+quiet)*scale,(y+quiet)*scale,scale,scale);
}
export function createCheckinScanner({video,onStatus,onState,onCode}){
 if(!video||[onStatus,onState,onCode].some(f=>typeof f!=='function'))throw TypeError('Scanner controls required');
 let sequence=0,stream=null,frameTimer=null,deadline=null,running=false;
 const canvas=document.createElement('canvas'),context=canvas.getContext('2d',{willReadFrequently:true});
 const stopTracks=source=>source?.getTracks().forEach(track=>track.stop());
 function stop(message){
  sequence++;running=false;clearTimeout(frameTimer);clearTimeout(deadline);
  frameTimer=deadline=null;stopTracks(stream);stream=null;
  video.pause();video.srcObject=null;video.hidden=true;
  canvas.width=canvas.height=0;
  onState(false);if(message)onStatus(message);
 }
 async function start(){
  if(running)return;
  if(!context||!navigator.mediaDevices?.getUserMedia){onStatus('Camera unavailable. Enter the check-in code manually.');return;}
  const stamp=++sequence;running=true;onState(true);onStatus('Requesting camera access…');
  deadline=setTimeout(()=>{if(stamp===sequence)stop('Camera session ended. Start again or enter the code manually.');},90000);
  try{
   const {default:decode}=await import('/checkin-decoder.mjs');
   if(stamp!==sequence)return;
   if(typeof decode!=='function')throw Error('Decoder unavailable');
   const acquired=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:640},height:{ideal:480}}});
   if(stamp!==sequence){stopTracks(acquired);return;}
   stream=acquired;
   for(const track of stream.getVideoTracks())track.addEventListener('ended',()=>{if(stamp===sequence)stop('Camera disconnected. Enter the code manually.');},{once:true});
   video.srcObject=stream;video.hidden=false;await video.play();
   if(stamp!==sequence)return;
   onStatus('Point the camera at the member’s QR code.');
   const tick=()=>{
    if(stamp!==sequence)return;
    try{
     if(video.readyState>=2&&video.videoWidth>0&&video.videoHeight>0){
      const ratio=Math.min(1,640/Math.max(video.videoWidth,video.videoHeight));
      canvas.width=Math.max(1,Math.round(video.videoWidth*ratio));canvas.height=Math.max(1,Math.round(video.videoHeight*ratio));
      context.drawImage(video,0,0,canvas.width,canvas.height);
      const image=context.getImageData(0,0,canvas.width,canvas.height);
      const detected=decode(image.data,image.width,image.height,{inversionAttempts:'attemptBoth'});
      if(detected&&codePattern.test(detected.data)){
       const token=detected.data;stop('QR detected. Confirm the check-in below.');onCode(token);return;
      }
      if(detected)onStatus('Not an Orange Aesthetics check-in code. Try again or enter it manually.');
     }
     frameTimer=setTimeout(tick,200);
    }catch{if(stamp===sequence)stop('Camera scan unavailable. Enter the code manually.');}
   };
   tick();
  }catch{if(stamp===sequence)stop('Camera unavailable or permission denied. Enter the code manually.');}
 }
 return Object.freeze({start,stop});
}
