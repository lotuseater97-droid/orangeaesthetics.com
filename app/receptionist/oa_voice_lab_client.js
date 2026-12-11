"use strict";
const el=id=>document.getElementById(id);
let meta,stream=null,rec=null,timer=null,busy=false,recordLang=null,recordVoice=null,url=null;
function update(){
 const allowed=!!meta&&el("consent").checked;
 el("start").disabled=!allowed||busy||!!rec;el("stop").disabled=!rec;el("file").disabled=!allowed||busy||!!rec;el("play").disabled=!allowed||busy||!!rec;
 el("lang").disabled=busy||!!rec;el("voice").disabled=busy||!!rec
}
function approved(){
 const l=el("lang").value;el("approved").replaceChildren();
 for(const q of meta.approved.filter(x=>x.lang===l)){const o=document.createElement("option");o.value=q.id;o.textContent=q.text.slice(0,125);el("approved").append(o)}
}
function status(t){el("status").textContent=t}
function disposeAudio(){if(url){URL.revokeObjectURL(url);url=null}el("audio").removeAttribute("src");el("audio").load();el("spoken").textContent=""}
function showAudio(a){
 disposeAudio();if(!a?.wav)return;
 const binary=atob(a.wav),bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));url=URL.createObjectURL(new Blob([bytes],{type:"audio/wav"}));
 el("audio").src=url;el("spoken").textContent=a.text;
 el("audio").play().catch(()=>{})
}
async function request(op,fields){
 if(!el("consent").checked)throw Error("Fictional test consent required.");
 const res=await fetch("/diagnostic",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json","X-OA-Lab-Token":meta.token},body:JSON.stringify({synthetic:true,op,lang:el("lang").value,voice:Number(el("voice").value),...fields})});
 const q=await res.json();if(!res.ok||q.canExecute!==false)throw Error(q.error??"Diagnostic failed");return q
}
async function pcm(blob){
 if(blob.size>8000000)throw Error("Recording exceeds the private lab limit.");
 const ctx=new AudioContext();let decoded;
 try{decoded=await ctx.decodeAudioData(await blob.arrayBuffer())}finally{await ctx.close()}
 if(decoded.duration<.1||decoded.duration>7.8)throw Error("Use a complete recording shorter than 7.8 seconds.");
 const off=new OfflineAudioContext(1,Math.ceil(decoded.duration*8000),8000),src=off.createBufferSource();
 src.buffer=decoded;src.connect(off.destination);src.start();
 const raw=(await off.startRendering()).getChannelData(0),b=new Uint8Array(raw.length*2),d=new DataView(b.buffer);
 for(let i=0;i<raw.length;i++)d.setInt16(i*2,Math.max(-32768,Math.min(32767,Math.round(raw[i]*32767))),true);
 let s="";for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(s)
}
async function listen(blob,lang,voice){
 if(busy)return;busy=true;update();disposeAudio();el("results").replaceChildren();status("Running own models locally...");
 try{
  const q=await request("listen",{pcm:await pcm(blob),lang,voice});
  if(!q.rows?.length)status("No usable speech detected. Try another complete question.");
  else status("Diagnostic complete. No action taken.");
  for(const row of q.rows??[]){
   const card=document.createElement("article"),h=document.createElement("strong"),t=document.createElement("p"),p=document.createElement("p");
   h.textContent="Hearing model "+(row.model+1)+" · "+row.decoder+(row.terminated?"":" · unfinished");
   t.textContent=row.phones||"(no phonetic output)";
   p.textContent=(row.text?"Exact diagnostic match: "+row.text:"No exact phrase match")+(row.proposal?" | Thinking: "+row.proposal.action+" "+row.proposal.intents.join(", "):"");
   card.append(h,t,p);el("results").append(card)
  }showAudio(q.audio)
 }catch(e){status(e.message)}finally{busy=false;update()}
}
el("start").onclick=async()=>{
 if(!el("consent").checked||rec||busy)return;
 busy=true;update();status("Requesting microphone...");
 try{
  stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1},video:false});
  if(!el("consent").checked){stream.getTracks().forEach(t=>t.stop());stream=null;throw Error("Consent withdrawn")}
  const local=new MediaRecorder(stream),parts=[];rec=local;recordLang=el("lang").value;recordVoice=Number(el("voice").value);
  local.ondataavailable=e=>{if(e.data.size)parts.push(e.data)};
  local.onstop=()=>{clearTimeout(timer);stream?.getTracks().forEach(t=>t.stop());stream=null;rec=null;update();if(el("consent").checked)listen(new Blob(parts,{type:local.mimeType}),recordLang,recordVoice)};
  local.onerror=()=>{stream?.getTracks().forEach(t=>t.stop());stream=null;rec=null;clearTimeout(timer);status("Microphone recording failed");update()};
  local.start();timer=setTimeout(()=>{if(rec?.state==="recording")rec.stop()},7000);status("Recording — stop after your question.")
 }catch(e){stream?.getTracks().forEach(t=>t.stop());stream=null;rec=null;status(e.message)}
 finally{busy=false;update()}
};
el("stop").onclick=()=>{if(rec?.state==="recording")rec.stop()};
el("file").onchange=()=>{const f=el("file").files?.[0];if(f)listen(f,el("lang").value,Number(el("voice").value));el("file").value=""};
el("play").onclick=async()=>{busy=true;update();disposeAudio();status("Generating our own voice...");try{const q=await request("speak",{response:Number(el("approved").value)});showAudio(q.audio);status("Approved synthetic response ready.")}catch(e){status(e.message)}finally{busy=false;update()}};
el("consent").onchange=()=>{if(!el("consent").checked){if(rec?.state==="recording")rec.stop();disposeAudio();el("results").replaceChildren()}update()};
el("lang").onchange=approved;
window.addEventListener("pagehide",()=>{stream?.getTracks().forEach(t=>t.stop());if(url)URL.revokeObjectURL(url)});
fetch("/meta",{cache:"no-store"}).then(r=>{if(!r.ok)throw Error("Lab metadata unavailable");return r.json()}).then(m=>{meta=m;for(const v of m.voice){const o=document.createElement("option");o.value=v.id;o.textContent="Voice "+(v.id+1)+" · "+v.sha.slice(0,12);el("voice").append(o)}el("models").textContent=m.asr.map(v=>"Hearing "+(v.id+1)+": "+v.sha.slice(0,12)).join(" | ");approved();update()}).catch(e=>status(e.message));
