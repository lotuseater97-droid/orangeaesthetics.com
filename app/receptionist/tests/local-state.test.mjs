import test from "node:test";import assert from "node:assert/strict";
import {mkdtempSync,mkdirSync,rmSync,writeFileSync} from "node:fs";import {tmpdir} from "node:os";import {join} from "node:path";import {DatabaseSync} from "node:sqlite";
import {openSyntheticStore} from "../local-state.mjs";import {FixtureSmsTransport} from "../sms-fixture.mjs";import {startPreview} from "../local-preview.mjs";
const sender="+12025550101";
test("dedicated file preserves requests, consent, receipts, retry and catalog expiry across close/reopen",()=>{
 const root=mkdtempSync(join(tmpdir(),"oa-state-")),dir=join(root,"workspace");let opened;
 try{
 opened=openSyntheticStore({synthetic:true,stateDir:dir,now:100});
 const transport=()=>new FixtureSmsTransport({synthetic:true,store:opened.store,senders:[sender]});let t=transport();
 const send=(sequence,text,now)=>t.receive({synthetic:true,sender,providerEventId:"demo-"+sequence,sequence,text,now});
 send(1,"callback",101);send(2,"2025550101",102);const confirmed=send(3,"yes",103);
 const r=send(4,"price botox",104),receipt={synthetic:true,messageId:r.smsMessageId,receiptId:"demo-failure",success:false,now:104};
 assert.equal(t.delivery(receipt).status,"SIMULATED_RETRY");
 opened.store.close();opened=null;opened=openSyntheticStore({synthetic:true,stateDir:dir,now:110});t=transport();
 assert.equal(opened.store.inbox().length,1);assert.equal(send(3,"yes",110).requestId,confirmed.requestId);
 assert.equal(t.delivery({...receipt,now:110}).replayed,true);assert.equal(t.outbox().find(x=>x.id===r.smsMessageId).attempts,1);assert.throws(()=>t.delivery({...receipt,receiptId:"demo-early",success:true,now:111}),/not due/);
 send(5,"STOP",112);opened.store.close();opened=null;opened=openSyntheticStore({synthetic:true,stateDir:dir,now:120});t=transport();
 assert.equal(t.dashboard(120).contacts[0].stopped,true);assert.equal(t.outbox().find(x=>x.id===r.smsMessageId).status,"SIMULATED_CANCELED");assert.equal(send(6,"hours",121).action,"suppressed");
 send(7,"START",122);const quoted=send(8,"price botox",123);
 opened.store.close();opened=null;opened=openSyntheticStore({synthetic:true,stateDir:dir,now:86400101});t=transport();assert.equal(opened.catalog.status(86400101).status,"expired");assert.ok(t.recoverPending(86400101).canceled>=1);assert.equal(t.outbox().find(x=>x.id===quoted.smsMessageId).status,"SIMULATED_CANCELED");
 }finally{opened?.store.close();rmSync(root,{recursive:true,force:true})}
});
test("refuses unrelated directory and unmarked database",()=>{
 const root=mkdtempSync(join(tmpdir(),"oa-state-"));try{writeFileSync(join(root,"other.txt"),"unrelated");assert.throws(()=>openSyntheticStore({synthetic:true,stateDir:root}),/empty/);const dir=join(root,"unmarked");mkdirSync(dir);const db=new DatabaseSync(join(dir,"synthetic-receptionist.sqlite"));db.exec("CREATE TABLE unrelated(x)");db.close();assert.throws(()=>openSyntheticStore({synthetic:true,stateDir:dir}),/Not an Orange/)}finally{rmSync(root,{recursive:true,force:true})}
});
test("HTTP preview restores contact and queue on restart without restoring old local token",async()=>{
 const root=mkdtempSync(join(tmpdir(),"oa-state-")),dir=join(root,"demo");let app;
 try{app=await startPreview({stateDir:dir});const token=app.token,headers={"x-demo-token":token,"Content-Type":"application/json",Origin:app.url};const response=await fetch(app.url+"/api/sms/inbound",{method:"POST",headers,body:JSON.stringify({synthetic:true,sender,providerEventId:"demo-stop",sequence:1,text:"STOP"})});assert.equal(response.status,200);
 await app.close();app=null;app=await startPreview({stateDir:dir});assert.notEqual(app.token,token);assert.equal((await fetch(app.url+"/api/sms",{headers:{"x-demo-token":token}})).status,403);const d=await(await fetch(app.url+"/api/sms",{headers:{"x-demo-token":app.token}})).json();assert.equal(d.persistent,true);assert.equal(d.contacts[0].stopped,true);assert.equal(d.outbox.length,1);assert.ok(d.outbox[0].segmentCount>=1)
 }finally{await app?.close();rmSync(root,{recursive:true,force:true})}
});
