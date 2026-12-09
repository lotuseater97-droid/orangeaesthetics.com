
import test from "node:test";import assert from "node:assert/strict";import {readFileSync} from "node:fs";import {runInNewContext} from "node:vm";import {randomUUID} from "node:crypto";
test("voice and refresh controls are wired immediately and call the intended local API",async()=>{
 const script=readFileSync(new URL("../preview.js",import.meta.url),"utf8"),nodes=new Map(),calls=[];
 const element=()=>({hidden:true,textContent:"",value:"",children:[],append(p){this.children.push(p)},replaceChildren(){this.children=[]},addEventListener(){},scrollHeight:0});
 const get=id=>{if(!nodes.has(id))nodes.set(id,element());return nodes.get(id)};
 const doc={getElementById:get,querySelector:()=>({content:"test-token"}),createElement:element};
 const fetch=async(url,opts)=>{calls.push({url,body:opts.body?JSON.parse(opts.body):null});return {ok:true,json:async()=>url==="/api/health"?{synthetic:true,persistent:false,uptimeSeconds:12,nodeRssMiB:50,voice:{enabled:true,worker:{state:"READY"}},requests:{NEW:1},messages:{SIMULATED_PENDING:2},notifications:{},catalog:{status:"current"},notices:["Demo health"],lastMaintenance:null}:url==="/api/inbox"?{requests:[]}:url==="/api/voice-status"?{enabled:true,worker:{state:"READY",remainingStarts:2},last:"PASSED"}:url==="/api/catalog-status"?{status:"current",version:1,serviceCount:3,priceCount:1}:url==="/api/sms"?{contacts:[{sender:"+12025550101",contact:"demo-sms-12025550101",lastSequence:2,stopped:false,seen:true}],inbound:[],outbox:[]}:{ok:true,elapsedMs:10,action:"reply"}}};
 runInNewContext(script,{document:doc,crypto:{randomUUID},fetch});
 await new Promise(r=>setImmediate(r));
 assert.equal(get("voice-tools").hidden,false);assert.equal(typeof get("voice-en").onclick,"function");assert.equal(typeof get("voice-es").onclick,"function");
 await get("voice-en").onclick();assert.equal(calls.filter(x=>x.url==="/api/voice-test").at(-1).body.lang,"en");
 await get("voice-es").onclick();assert.equal(calls.filter(x=>x.url==="/api/voice-test").at(-1).body.lang,"es");
 const n=calls.length;await get("refresh").onclick();assert.deepEqual(calls.slice(n).map(x=>x.url),["/api/inbox","/api/catalog-status","/api/voice-status","/api/sms","/api/health"]);
 assert.match(get("health-summary").textContent,/2 SMS queued/);await get("maintenance").onclick();assert.equal(calls.filter(x=>x.url==="/api/maintenance").at(-1).body.action,"review");
 get("channel").value="sms";get("sms-sender").value="+12025550101";get("text").value="STOP";get("channel").onchange();assert.equal(get("sms-sender-wrap").hidden,false);await get("send").onclick();const m=calls.filter(x=>x.url==="/api/sms/inbound").at(-1).body;assert.equal(m.sequence,3);assert.equal(m.sender,"+12025550101");assert.equal(m.text,"STOP");
});
