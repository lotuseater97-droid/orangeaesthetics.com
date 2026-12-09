/* Run only against an isolated extracted source package. Exercises the actual launcher CLI. */
import assert from "node:assert/strict";
import {spawn,spawnSync} from "node:child_process";
import {existsSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,dirname} from "node:path";
import {fileURLToPath} from "node:url";
if(process.argv.length!==3||process.argv[2]!=="--synthetic-extracted")throw Error("Explicit extracted synthetic package required");
const moduleRoot=dirname(fileURLToPath(import.meta.url)),launcher=join(moduleRoot,"launch.mjs"),config=join(moduleRoot,"receptionist.local.json");
if(existsSync(config))throw Error("Refusing to modify an existing saved configuration");
const root=mkdtempSync(join(tmpdir(),"oa portable smoke ")),workspace=join(root,"fictional state");
let child=null,created=false;
function cli(args){
 const p=spawnSync(process.execPath,[launcher,...args],{cwd:root,encoding:"utf8",timeout:30000,windowsHide:true});
 assert.equal(p.status,0,p.stderr||p.error?.message);return p.stdout
}
function deadline(p,ms,message){
 let timer;return Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(message)),ms)})]).finally(()=>clearTimeout(timer))
}
async function open(){
 child=spawn(process.execPath,[launcher],{cwd:root,stdio:["pipe","pipe","pipe"],windowsHide:true});
 let stdout="",stderr="";
 const c=child;
 c.stderr.on("data",b=>{stderr+=b.toString()});
 const closed=new Promise((resolve,reject)=>{c.once("error",reject);c.once("close",code=>resolve(code))});
 const ready=new Promise((resolve,reject)=>{
  c.stdout.on("data",b=>{stdout+=b.toString();const m=stdout.match(/workspace: (http:\/\/127\.0\.0\.1:\d+)/);if(m)resolve(m[1])});
  c.once("error",reject);c.once("close",code=>reject(Error("Launcher exited before startup: "+code+" "+stderr)))
 });
 const url=await deadline(ready,30000,"Saved-config launcher startup timeout");
 const page=await (await fetch(url,{signal:AbortSignal.timeout(5000)})).text();
 const token=page.match(/name="demo-token" content="([a-f0-9]{64})"/)?.[1];assert.ok(token);assert.match(page,/Local runtime health/);
 const headers={"x-demo-token":token,"Content-Type":"application/json",Origin:url};
 return {url,token,headers,get:async path=>(await fetch(url+path,{headers,signal:AbortSignal.timeout(5000)})).json(),post:async(path,body)=>(await fetch(url+path,{method:"POST",headers,body:JSON.stringify(body),signal:AbortSignal.timeout(5000)})).json(),stop:async()=>{
  c.stdin.end("stop\n");assert.equal(await deadline(closed,15000,"Graceful stop timeout"),0,stderr);assert.match(stdout,/workspace stopped/);child=null
 }}
}
try{
 const saved=JSON.parse(cli(["--state-dir",workspace,"--port","0","--save-config",config]));created=true;assert.equal(saved.saved,true);assert.equal(existsSync(workspace),false);
 const check=JSON.parse(cli(["--check"]));assert.equal(check.ready,true);assert.ok(check.checks.some(c=>c.name==="Fictional workspace"&&c.detail==="new"));
 let app=await open();const firstToken=app.token;const health=await app.get("/api/health");assert.equal(health.persistent,true);assert.equal(health.liveTransport,false);
 let result;for(const [i,text] of ["callback","2025550101","yes"].entries())result=await app.post("/api/event",{synthetic:true,channel:"call",sessionId:"demo-package",eventId:"demo-package-"+i,type:"text",text});
 assert.ok(result.requestId);const requestId=result.requestId;assert.equal((await app.get("/api/inbox")).requests.length,1);
 await app.stop();
 app=await open();assert.notEqual(app.token,firstToken);assert.equal((await app.get("/api/inbox")).requests[0].id,requestId);
 const replay=await app.post("/api/event",{synthetic:true,channel:"call",sessionId:"demo-package",eventId:"demo-package-2",type:"text",text:"yes"});assert.equal(replay.replayed,true);assert.equal(replay.requestId,requestId);assert.equal((await app.get("/api/inbox")).requests.length,1);
 await app.stop();
 const recovery=JSON.parse(cli(["--preview","--check"]));assert.equal(recovery.mode,"preview");assert.ok(!recovery.checks.some(c=>c.name==="Fictional workspace"));
 console.log("PORTABLE_SAVED_CONFIG_SMOKE "+JSON.stringify({synthetic:true,platform:process.platform,otherWorkingDirectory:true,readiness:true,savedConfigDiscovery:true,gracefulStops:2,persistentRequest:true,replayWithoutDuplicate:true,typedRecovery:true}))
}finally{if(child){child.kill();await new Promise(r=>child.once("close",r))}if(created)rmSync(config,{force:true});rmSync(root,{recursive:true,force:true})}
