import test from "node:test";import assert from "node:assert/strict";
import {mkdtempSync,rmSync,readFileSync,writeFileSync,existsSync} from "node:fs";import {tmpdir} from "node:os";import {join} from "node:path";
import {spawn} from "node:child_process";import {once} from "node:events";
import {openSyntheticStore} from "../local-state.mjs";import {backupState,restoreState} from "../state-backup.mjs";import {FixtureSmsTransport} from "../sms-fixture.mjs";
const sender="+12025550101";
function transport(store){return new FixtureSmsTransport({synthetic:true,store,senders:[sender]})}
function incoming(t,sequence,text,now=sequence+100){return t.receive({synthetic:true,sender,providerEventId:"demo-"+sequence,sequence,text,now})}
test("verified backup and isolated restore retain request IDs, receipt results and original expiry",()=>{
 const root=mkdtempSync(join(tmpdir(),"oa-backup-")),source=join(root,"source"),backup=join(root,"backup"),restored=join(root,"restored");let open;
 try{
 open=openSyntheticStore({synthetic:true,stateDir:source,now:100});let t=transport(open.store);
 incoming(t,1,"callback");incoming(t,2,"2025550101");const confirmed=incoming(t,3,"yes"),receipt={synthetic:true,messageId:confirmed.smsMessageId,receiptId:"demo-receipt",success:true,now:104};
 t.delivery(receipt);incoming(t,4,"STOP");open.store.close();open=null;
 assert.equal(backupState({synthetic:true,source,destination:backup}).verified,true);
 assert.throws(()=>backupState({synthetic:true,source,destination:backup}));
 assert.equal(restoreState({synthetic:true,source:backup,destination:restored}).isolatedRestore,true);
 assert.throws(()=>restoreState({synthetic:true,source:backup,destination:source}));
 open=openSyntheticStore({synthetic:true,stateDir:restored,now:200});t=transport(open.store);
 assert.equal(open.store.inbox().length,1);assert.equal(incoming(t,3,"yes",201).requestId,confirmed.requestId);
 assert.equal(t.delivery({...receipt,now:201}).replayed,true);assert.equal(t.dashboard(201).contacts[0].stopped,true);assert.equal(incoming(t,5,"hours",202).action,"suppressed");assert.equal(open.catalog.status(86400101).status,"expired");
 open.store.close();open=null;
 const manifest=join(backup,"manifest.json"),m=JSON.parse(readFileSync(manifest,"utf8"));m.sha256="0".repeat(64);writeFileSync(manifest,JSON.stringify(m));
 const bad=join(root,"bad");assert.throws(()=>restoreState({synthetic:true,source:backup,destination:bad}),/checksum/);assert.equal(existsSync(bad),false)
 }finally{open?.store.close();rmSync(root,{recursive:true,force:true})}
});
test("abrupt child termination preserves committed request but rolls back uncommitted changes",{timeout:15000},async()=>{
 const root=mkdtempSync(join(tmpdir(),"oa-crash-")),dir=join(root,"workspace");let child,open;
 try{
 const local=new URL("../local-state.mjs",import.meta.url).href,sms=new URL("../sms-fixture.mjs",import.meta.url).href;
 const script='import {openSyntheticStore} from '+JSON.stringify(local)+';import {FixtureSmsTransport} from '+JSON.stringify(sms)+';const {store}=openSyntheticStore({synthetic:true,stateDir:process.argv[1],now:100});const t=new FixtureSmsTransport({synthetic:true,store,senders:["+12025550101"]});for(const [sequence,text] of [[1,"callback"],[2,"2025550101"],[3,"yes"]])t.receive({synthetic:true,sender:"+12025550101",providerEventId:"demo-"+sequence,sequence,text,now:100+sequence});store.db.exec("BEGIN IMMEDIATE; UPDATE requests SET status=\'UNCOMMITTED\'; UPDATE sms_fixture_outbox SET status=\'SIMULATED_DELIVERED\';");console.log("READY");setInterval(()=>{},1000);';
 child=spawn(process.execPath,["--input-type=module","-e",script,dir],{stdio:["ignore","pipe","pipe"],windowsHide:true});
 const exited=once(child,"exit");let err="",buf="";child.stderr.on("data",b=>{err+=b});
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error("Child readiness timeout "+err)),8000);child.once("error",e=>{clearTimeout(timer);reject(e)});child.once("exit",code=>{clearTimeout(timer);reject(Error("Child exited before readiness "+code+" "+err))});child.stdout.on("data",b=>{buf+=b;if(buf.includes("READY")){clearTimeout(timer);resolve()}})});
 child.kill("SIGKILL");await exited;child=null;
 open=openSyntheticStore({synthetic:true,stateDir:dir,now:200});const t=transport(open.store),requests=open.store.inbox();
 assert.equal(requests.length,1);assert.equal(requests[0].status,"NEW");assert.equal(t.outbox().every(r=>r.status==="SIMULATED_PENDING"),true);assert.equal(incoming(t,3,"yes",201).requestId,requests[0].id);assert.equal(open.store.inbox().length,1)
 }finally{if(child){const ended=once(child,"exit");child.kill("SIGKILL");await ended.catch(()=>{})}open?.store.close();rmSync(root,{recursive:true,force:true})}
});
