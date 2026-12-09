
import http from "node:http";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {openSyntheticStore} from "./local-state.mjs";
import { FixtureSmsTransport } from "./sms-fixture.mjs";
const page=readFileSync(new URL("./preview.html",import.meta.url),"utf8");
const script=readFileSync(new URL("./preview.js",import.meta.url),"utf8");
export async function startPreview({port=0,voiceRuntime=null,stateDir=null}={}){
 if(!Number.isInteger(port)||port<0||port>65535||voiceRuntime!==null&&(!["status","run","stop"].every(k=>typeof voiceRuntime[k]==="function")))throw Error("Invalid local runtime configuration");
 const {store,catalog,persistent}=openSyntheticStore({synthetic:true,stateDir});
 const sms=new FixtureSmsTransport({synthetic:true,store,senders:["+12025550101","+12025550102"]});
 if(persistent){try{sms.recoverPending()}catch(e){store.close();throw e}}
 const token=randomBytes(32).toString("hex");
 let authority,lastMaintenance=null;
 const started=performance.now();
 function health(){
  const aggregate=sql=>Object.fromEntries(store.db.prepare(sql).all().map(r=>[r.status,r.n]));
  const requests=aggregate("SELECT status,count(*) AS n FROM requests GROUP BY status");
  const notifications=aggregate("SELECT status,count(*) AS n FROM outbox GROUP BY status");
  const messages=aggregate("SELECT status,count(*) AS n FROM sms_fixture_outbox GROUP BY status");
  const status=catalog.status(),v=voiceRuntime?.status()??{enabled:false,synthetic:true};
  const notices=[];
  if(status.status!=="current")notices.push("Approved demo content unavailable or expired. Import a currently effective approved synthetic snapshot; do not bypass expiry.");
  if(!persistent)notices.push("Memory-only workspace. Records are discarded when stopped.");
  if(!v.enabled)notices.push("Typed preview only. Use the local setup wizard for optional offline voice.");
  else if(v.paused)notices.push("Voice self-tests paused; typed simulator and staff workspace remain available.");
  else if(v.worker?.state==="EXHAUSTED")notices.push("Speech restart budget exhausted. Stop, check local dependencies and start a new supervised test.");
  else if(v.last==="WORKER_UNAVAILABLE"||v.last==="FAILED"||v.last==="SAVED_AUDIO_OR_COMPLETION_FAILED")notices.push("Review the inbox before retrying; check the voice engine and setup prerequisites.");
  else if(v.worker?.state==="IDLE")notices.push("Speech worker is idle. Prepare it or run a synthetic voice self-test.");
  if(v.worker?.profile&&v.worker.degraded)notices.push("Experimental secondary recognizer is not ready. Prepare or restart within the local worker budget; ordinary Vosk and keypad remain available.");
  if((messages.SIMULATED_FAILED??0)+(notifications.SIMULATED_FAILED??0)>0)notices.push("Failed simulated deliveries require staff review. No real messages were sent.");
  if((messages.SIMULATED_RETRY??0)+(notifications.SIMULATED_RETRY??0)>0)notices.push("Review retry due times in the communications workspace.");
  return {synthetic:true,liveTransport:false,uptimeSeconds:Math.floor((performance.now()-started)/1000),persistent,catalog:{status:status.status,version:status.version,expiresAt:status.expiresAt},voice:v,requests,notifications,messages,nodeRssMiB:Math.round(process.memoryUsage().rss/1048576),lastMaintenance,notices}
 }
 const server=http.createServer(async(req,res)=>{
  const send=(code,body,type="application/json; charset=utf-8")=>{
   res.writeHead(code,{"Content-Type":type,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Content-Security-Policy":"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; media-src blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});res.end(body);
  };
  const j=(code,body)=>send(code,JSON.stringify(body));
  if(req.headers.host!==authority||(req.headers.origin&&req.headers.origin!=="http://"+authority)||req.headers["sec-fetch-site"]==="cross-site")return j(403,{error:"Local preview only"});
  if(req.method==="GET"&&req.url==="/")return send(200,page.replace("TOKEN_PLACEHOLDER",token),"text/html; charset=utf-8");
  if(req.method==="GET"&&req.url==="/preview.js")return send(200,script,"text/javascript; charset=utf-8");
  if(req.headers["x-demo-token"]!==token)return j(403,{error:"Invalid demo token"});
  if(req.method==="GET"&&req.url==="/api/inbox")return j(200,{requests:store.inbox()});
  if(req.method==="GET"&&req.url==="/api/sms")return j(200,{...sms.dashboard(),persistent});
  if(req.method==="GET"&&req.url==="/api/catalog-status")return j(200,catalog.status());
  if(req.method==="GET"&&req.url==="/api/voice-status")return j(200,voiceRuntime?.status()??{enabled:false,synthetic:true});
  if(req.method==="GET"&&req.url==="/api/health"){try{return j(200,health())}catch{return j(503,{error:"Local workspace health unavailable. Stop and review setup or backup."})}}
  if(req.method!=="POST"||!["/api/event","/api/staff","/api/notification","/api/voice-test","/api/voice-control","/api/voice-sample","/api/maintenance","/api/sms/inbound","/api/sms/staff","/api/sms/delivery"].includes(req.url))return j(404,{error:"Not found"});
  if(req.headers.origin!=="http://"+authority||req.headers["content-type"]!=="application/json")return j(403,{error:"Invalid local request"});
  try{
   let size=0;const parts=[];for await(const chunk of req){size+=chunk.length;if(size>4096){return j(413,{error:"Payload too large"})}parts.push(chunk)}
   const body=JSON.parse(Buffer.concat(parts).toString("utf8"));
   if(!body||typeof body!=="object"||Array.isArray(body))throw Error("Bad request");
   let result;
   const only=keys=>{if(body.synthetic!==true||Object.keys(body).some(k=>!keys.includes(k)))throw Error("Invalid synthetic SMS input")};
   if(req.url==="/api/sms/inbound"){only(["synthetic","providerEventId","sender","sequence","text"]);result=sms.receive(body)}
   else if(req.url==="/api/sms/staff"){only(["synthetic","sender","messageId","lang"]);result=sms.staffReply({...body,actor:"demo-staff-manager"})}
   else if(req.url==="/api/sms/delivery"){only(["synthetic","messageId","receiptId","success"]);result=sms.delivery(body)}
   else if(req.url==="/api/voice-control"){only(["synthetic","action"]);if(typeof voiceRuntime?.control!=="function")throw Error("Voice controls unavailable");result=await voiceRuntime.control(body)}
   else if(req.url==="/api/voice-sample"){only(["synthetic","lang","id"]);if(typeof voiceRuntime?.sample!=="function")throw Error("Voice sample unavailable");return send(200,await voiceRuntime.sample(body),"audio/wav")}
   else if(req.url==="/api/maintenance"){
    only(["synthetic","action"]);if(body.action!=="review"||voiceRuntime?.status().busy)throw Error("Maintenance unavailable during voice operation");
    const integrity=store.db.prepare("PRAGMA quick_check").all();
    if(integrity.some(r=>Object.values(r)[0]!=="ok")||store.db.prepare("PRAGMA foreign_key_check").all().length){lastMaintenance={checkedAt:Date.now(),integrity:"FAILED"};throw Error("Workspace integrity check failed")}
    const recovery=sms.recoverPending();
    lastMaintenance={...recovery,checkedAt:Date.now(),integrity:"OK"};result=lastMaintenance
   }
   else if(req.url==="/api/event"){if(body.channel!=="call")throw Error("Use the synthetic SMS transport");result=store.handle(body)}
   else if(req.url==="/api/staff")result=store.transition({requestId:body.requestId,actor:"demo-staff-manager",next:body.next,assignee:"demo-staff-manager"});
   else if(req.url==="/api/notification")result=store.notification({requestId:body.requestId,success:body.success});
   else {if(!voiceRuntime||body.synthetic!==true||!["en","es"].includes(body.lang)||Object.keys(body).some(k=>!["synthetic","lang"].includes(k)))throw Error("Invalid synthetic voice test");result=await voiceRuntime.run({synthetic:true,lang:body.lang,store})}
   return j(200,result);
  }catch{return j(400,{error:req.url==="/api/maintenance"?"Maintenance unavailable or failed. Stop and inspect local setup or backup; no real messages sent.":req.url.startsWith("/api/sms/")?"Synthetic SMS action rejected. Check contact consent, message status, sequence and retry due time.":"Invalid or unavailable demo action. No request confirmed."})}
 });
 server.requestTimeout=5000;server.headersTimeout=5000;
 try{await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(port,"127.0.0.1",resolve)})}catch(e){store.close();throw e}
 authority="127.0.0.1:"+server.address().port;
 let closed=null;
 return {url:"http://"+authority,token,close(){if(!closed)closed=(async()=>{try{await voiceRuntime?.stop();await new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve()))}finally{store.close()}})();return closed}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const demo=await startPreview({port:8765});
 console.log("Synthetic-only preview: "+demo.url+" — no live calls or SMS. Press Ctrl+C to stop.");
 process.once("SIGINT",async()=>{await demo.close();process.exit(0)});
}
