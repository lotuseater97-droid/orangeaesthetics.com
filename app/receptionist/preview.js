
const $=id=>document.getElementById(id),token=document.querySelector('meta[name="demo-token"]').content;
let sessions={call:"demo-"+crypto.randomUUID()},busy=false,smsState=null,voiceState=null,sampleUrl=null;
const fixtureId=()=>"demo-"+crypto.randomUUID();
async function api(path,body){
 const response=await fetch(path,{method:body?"POST":"GET",headers:{"x-demo-token":token,...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
 const data=await response.json();if(!response.ok)throw Error(data.error??"Demo error");return data;
}
function append(text){const p=document.createElement("p");p.textContent=text;$("transcript").append(p);$("transcript").scrollTop=$("transcript").scrollHeight}
async function refreshHealth(){
 try{
 const s=await api("/api/health");
 const total=values=>Object.values(values??{}).reduce((a,b)=>a+b,0),pending=values=>(values?.SIMULATED_PENDING??0)+(values?.SIMULATED_RETRY??0);
 $("health-summary").textContent=(s.persistent?"Saved fictional workspace":"Memory-only workspace")+" · "+(s.voice?.enabled?(s.voice.paused?"Voice paused":s.voice.worker?.state??"Voice enabled"):"Typed preview")+" · Uptime "+s.uptimeSeconds+" sec · Node "+s.nodeRssMiB+" MiB · "+total(s.requests)+" requests · "+pending(s.messages)+" SMS queued/retry · "+pending(s.notifications)+" notifications queued/retry · Catalog "+s.catalog.status;
 $("health-notices").textContent=s.notices.join(" ");
 const m=s.lastMaintenance;$("maintenance-result").textContent=m?"Last maintenance: "+m.integrity+(m.integrity==="OK"?" · "+m.canceled+" canceled · "+m.redactedInbound+" inbound texts redacted · "+m.redactedOutbox+" outbound texts redacted":" — stop and review backup"):"Maintenance not run during this session.";
 }catch{$("health-summary").textContent="Local health unavailable. Refresh or restart the synthetic preview."; $("health-notices").textContent="No actual phone or SMS service is connected."}
}
async function guard(fn){if(busy)return;busy=true;$("error").textContent="";try{await fn()}catch(e){$("error").textContent=e.message}finally{try{await refreshHealth()}finally{busy=false}}}
function button(label,fn){const b=document.createElement("button");b.textContent=label;b.addEventListener("click",()=>guard(fn));return b}
async function refreshVoice(){const s=await api("/api/voice-status");voiceState=s;$("voice-tools").hidden=!s.enabled;if(s.enabled){
 $("voice-status").textContent="Local speech: "+s.worker.state+" · "+s.last+" · "+s.worker.remainingStarts+" starts remaining · "+(s.voiceLabel??"Offline voice")+(s.paused?" · PAUSED":"")+(s.worker.profile?" · Experimental "+s.worker.profile+" · Secondary "+s.worker.secondary.state+" · "+s.worker.recovery.recovered+"/"+s.worker.recovery.attempts+" recovered"+(s.worker.degraded?" · Prepare secondary":""):"");
 $("voice-en").disabled=$("voice-es").disabled=!!(s.busy||s.paused);
 $("voice-prepare").disabled=!!s.busy||s.worker.state==="EXHAUSTED";
 $("voice-restart").disabled=!!s.busy||!s.worker.remainingStarts;
 $("voice-pause").disabled=!!s.busy;$("voice-pause").textContent=s.paused?"Resume voice tests":"Pause voice tests";
 $("voice-listen").disabled=!!s.busy
 }}
async function voiceControl(action){try{await api("/api/voice-control",{synthetic:true,action})}finally{await refreshVoice()}}
async function listenPrompt(){
 const audio=$("voice-audio");audio.hidden=true;if(sampleUrl){URL.revokeObjectURL(sampleUrl);sampleUrl=null;audio.removeAttribute("src")}
 $("voice-sample-status").textContent="Preparing local audio…";
 try{
 const response=await fetch("/api/voice-sample",{method:"POST",headers:{"x-demo-token":token,"Content-Type":"application/json"},body:JSON.stringify({synthetic:true,lang:$("sample-lang").value,id:$("sample-prompt").value})});
 if(!response.ok)throw Error("Local audio sample unavailable");
 sampleUrl=URL.createObjectURL(await response.blob());audio.src=sampleUrl;audio.hidden=false;$("voice-sample-status").textContent="Ready. Press play to listen. This is a synthetic announcement, not a caller recording.";
 }catch(e){$("voice-sample-status").textContent="Sample unavailable";throw e}
}
function selectedContact(){return smsState?.contacts?.find(c=>c.sender===$("sms-sender").value)}
function showChannel(){const isSms=$("channel").value==="sms";$("sms-sender-wrap").hidden=!isSms;$("kind").disabled=isSms;$("confidence").disabled=isSms;$("start").disabled=isSms;$("reset").textContent=isSms?"Clear transcript":"New session";const contact=selectedContact();$("sms-consent").textContent=contact?(contact.stopped?"Opted out — ordinary messages blocked":contact.seen?"Simulated contact active":"No inbound messages yet"):"Select a fictional sender";}
async function refreshSms(){
 smsState=await api("/api/sms");showChannel();
 const {contacts,inbound,outbox}=smsState;
 $("sms-summary").textContent=(smsState.persistent?"Persistent fictional workspace · ":"Memory-only workspace · ")+inbound.length+" recent inbound · "+outbox.filter(r=>["SIMULATED_PENDING","SIMULATED_RETRY"].includes(r.status)).length+" recent queued/retry · "+outbox.filter(r=>r.status==="SIMULATED_FAILED").length+" recent failed";
 const cbox=$("sms-contacts");cbox.replaceChildren();
 for(const c of contacts){const row=document.createElement("article"),p=document.createElement("p");p.textContent=c.sender+" · "+(c.stopped?"OPTED OUT":c.seen?"ACTIVE":"NOT STARTED")+" · sequence "+c.lastSequence;row.append(p);for(const lang of ["en","es"]){const b=button("Queue staff reply "+lang.toUpperCase(),async()=>{await api("/api/sms/staff",{synthetic:true,sender:c.sender,messageId:fixtureId(),lang});await refreshSms()});b.disabled=c.stopped||!c.seen;row.append(b)}cbox.append(row)}
 const ib=$("sms-inbound");ib.replaceChildren();for(const m of inbound){const p=document.createElement("p");p.textContent=m.contact.replace("demo-sms-","+")+" · #"+m.sequence+" · "+m.body;ib.append(p)}
 const ob=$("sms-outbox");ob.replaceChildren();for(const m of outbox){const row=document.createElement("article"),p=document.createElement("p"),body=document.createElement("p");p.textContent=m.contact.replace("demo-sms-","+")+" · "+m.status+" · "+m.attempts+"/3 attempts · "+m.segmentCount+" segment(s), "+m.encoding+(m.status==="SIMULATED_RETRY"?" · retry "+new Date(m.next_at).toLocaleTimeString():"");body.textContent=m.body;if(m.contentStale){p.textContent+=" · STALE CONTENT — delivery will be canceled"}row.append(p,body);if(["SIMULATED_PENDING","SIMULATED_RETRY"].includes(m.status)){for(const success of [true,false]){const b=button(success?"Simulate delivered":"Simulate failure",async()=>{await api("/api/sms/delivery",{synthetic:true,messageId:m.id,receiptId:fixtureId(),success});await refreshSms()});b.disabled=!m.due;row.append(b)}}ob.append(row)}
}
async function runVoice(lang){const r=await api("/api/voice-test",{synthetic:true,lang});append("Offline "+lang.toUpperCase()+" voice test: "+(r.ok?"passed, synthetic request saved":r.message)+" ("+r.elapsedMs+" ms)");await refresh();await refreshVoice();}
async function refresh(){
 const {requests}=await api("/api/inbox");const catalog=await api("/api/catalog-status");$("catalog-status").textContent="Approved demo content: "+catalog.status+" · version "+(catalog.version??"unavailable")+" · "+catalog.serviceCount+" services / "+catalog.priceCount+" prices";$("summary").textContent=requests.length+" request(s) · "+requests.filter(x=>x.status==="NEW").length+" new";
 const inbox=$("inbox");inbox.replaceChildren();
 const transitions={NEW:["ASSIGNED","CLOSED"],ASSIGNED:["CONTACT_ATTEMPTED","CLOSED"],CONTACT_ATTEMPTED:["WAITING","RESOLVED","CLOSED"],WAITING:["CONTACT_ATTEMPTED","RESOLVED","CLOSED"],RESOLVED:["ASSIGNED"],CLOSED:["ASSIGNED"]};
 for(const r of requests){const row=document.createElement("article"),h=document.createElement("strong"),p=document.createElement("p");h.textContent=(r.body.service??"General callback")+" · "+r.status;p.textContent=r.body.source.toUpperCase()+" | "+r.body.phone+" | "+r.notification;row.append(h,p);
 for(const next of transitions[r.status]??[])row.append(button(next.replaceAll("_"," "),async()=>{await api("/api/staff",{requestId:r.id,next});await refresh()}));
 if(!["SIMULATED_DELIVERED","SIMULATED_FAILED"].includes(r.notification)){row.append(button("Simulate email sent",async()=>{await api("/api/notification",{requestId:r.id,success:true});await refresh()}));row.append(button("Simulate email failure",async()=>{await api("/api/notification",{requestId:r.id,success:false});await refresh()}))}
 inbox.append(row)}
}
async function send(type){
 const channel=$("channel").value,text=type==="start"?"":$("text").value;
 let result;
 if(channel==="sms"){
  if(type==="start")return;
  await refreshSms();const c=selectedContact();if(!c)throw Error("Choose a fictional SMS sender");
  result=await api("/api/sms/inbound",{synthetic:true,sender:c.sender,providerEventId:fixtureId(),sequence:c.lastSequence+1,text});
 }else{
  result=await api("/api/event",{synthetic:true,channel,sessionId:sessions.call,eventId:fixtureId(),type,text,...(type==="speech"?{confidence:Number($("confidence").value)}:{})});
 }
 if(type!=="start")append("You: "+text);append("Receptionist: "+(result.message??"(no reply)")+" ["+result.action+"]");
 $("text").value="";await refresh();await refreshSms();
}

$("start").onclick=()=>guard(()=>send("start"));
$("send").onclick=()=>guard(()=>send($("channel").value==="sms"?"text":$("kind").value));
$("refresh").onclick=()=>guard(async()=>{await refresh();await refreshVoice();await refreshSms()});
$("health-refresh").onclick=()=>guard(async()=>{});
$("maintenance").onclick=()=>guard(async()=>{await api("/api/maintenance",{synthetic:true,action:"review"});await refreshSms();await refresh()});
$("voice-en").onclick=()=>guard(()=>runVoice("en"));
$("voice-es").onclick=()=>guard(()=>runVoice("es"));
$("voice-prepare").onclick=()=>guard(()=>voiceControl("prepare"));
$("voice-restart").onclick=()=>guard(()=>voiceControl("restart"));
$("voice-pause").onclick=()=>guard(()=>voiceControl(voiceState?.paused?"resume":"pause"));
$("voice-listen").onclick=()=>guard(listenPrompt);
$("reset").onclick=()=>{if(busy)return;if($("channel").value==="call")sessions.call=fixtureId();$("transcript").replaceChildren()};
$("channel").onchange=showChannel;$("sms-sender").onchange=showChannel;
$("example").onclick=()=>{$("text").value="2025550101";$("kind").value=$("channel").value==="call"?"keypad":"text"};
$("text").addEventListener("keydown",e=>{if(e.key==="Enter")$("send").click()});
guard(async()=>{await refresh();await refreshVoice();await refreshSms()});
