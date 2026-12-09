
const $=id=>document.getElementById(id),token=document.querySelector('meta[name="demo-token"]').content;
let sessions={call:"demo-"+crypto.randomUUID(),sms:"demo-"+crypto.randomUUID()},busy=false;
const contactId="demo-preview-contact";
async function api(path,body){
 const response=await fetch(path,{method:body?"POST":"GET",headers:{"x-demo-token":token,...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
 const data=await response.json();if(!response.ok)throw Error(data.error??"Demo error");return data;
}
function append(text){const p=document.createElement("p");p.textContent=text;$("transcript").append(p);$("transcript").scrollTop=$("transcript").scrollHeight}
async function guard(fn){if(busy)return;busy=true;$("error").textContent="";try{await fn()}catch(e){$("error").textContent=e.message}finally{busy=false}}
function button(label,fn){const b=document.createElement("button");b.textContent=label;b.addEventListener("click",()=>guard(fn));return b}
async function refreshVoice(){const s=await api("/api/voice-status");$("voice-tools").hidden=!s.enabled;if(s.enabled)$("voice-status").textContent="Local speech: "+s.worker.state+" · "+s.last+" · "+s.worker.remainingStarts+" starts remaining";}
async function runVoice(lang){const r=await api("/api/voice-test",{synthetic:true,lang});append("Offline "+lang.toUpperCase()+" voice test: "+(r.ok?"passed, synthetic request saved":r.message)+" ("+r.elapsedMs+" ms)");await refresh();await refreshVoice();}
async function refresh(){
 const {requests}=await api("/api/inbox");$("summary").textContent=requests.length+" request(s) · "+requests.filter(x=>x.status==="NEW").length+" new";
 const inbox=$("inbox");inbox.replaceChildren();
 const transitions={NEW:["ASSIGNED","CLOSED"],ASSIGNED:["CONTACT_ATTEMPTED","CLOSED"],CONTACT_ATTEMPTED:["WAITING","RESOLVED","CLOSED"],WAITING:["CONTACT_ATTEMPTED","RESOLVED","CLOSED"],RESOLVED:["ASSIGNED"],CLOSED:["ASSIGNED"]};
 for(const r of requests){const row=document.createElement("article"),h=document.createElement("strong"),p=document.createElement("p");h.textContent=(r.body.service??"General callback")+" · "+r.status;p.textContent=r.body.source.toUpperCase()+" | "+r.body.phone+" | "+r.notification;row.append(h,p);
 for(const next of transitions[r.status]??[])row.append(button(next.replaceAll("_"," "),async()=>{await api("/api/staff",{requestId:r.id,next});await refresh()}));
 if(!["SIMULATED_DELIVERED","SIMULATED_FAILED"].includes(r.notification)){row.append(button("Simulate email sent",async()=>{await api("/api/notification",{requestId:r.id,success:true});await refresh()}));row.append(button("Simulate email failure",async()=>{await api("/api/notification",{requestId:r.id,success:false});await refresh()}))}
 inbox.append(row)}
}
async function send(type){const channel=$("channel").value,text=type==="start"?"":$("text").value;const event={synthetic:true,channel,sessionId:sessions[channel],eventId:"demo-"+crypto.randomUUID(),type,text,...(channel==="sms"?{contactId}:{}),...(type==="speech"?{confidence:Number($("confidence").value)}:{})};if(type!=="start")append("You: "+text);const result=await api("/api/event",event);append("Receptionist: "+(result.message??"(no reply)")+" ["+result.action+"]");await refresh();$("text").value=""}

$("start").onclick=()=>guard(()=>send("start"));
$("send").onclick=()=>guard(()=>send($("channel").value==="sms"?"text":$("kind").value));
$("refresh").onclick=()=>guard(async()=>{await refresh();await refreshVoice()});
$("voice-en").onclick=()=>guard(()=>runVoice("en"));
$("voice-es").onclick=()=>guard(()=>runVoice("es"));
$("reset").onclick=()=>{if(busy)return;sessions[$("channel").value]="demo-"+crypto.randomUUID();$("transcript").replaceChildren()};
$("example").onclick=()=>{$("text").value="2025550101";$("kind").value=$("channel").value==="call"?"keypad":"text"};
$("text").addEventListener("keydown",e=>{if(e.key==="Enter")$("send").click()});
guard(async()=>{await refresh();await refreshVoice()});
