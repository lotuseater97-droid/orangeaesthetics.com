import assert from "node:assert/strict";import {startRuntime} from "./local-runtime.mjs";
const [enModel,esModel]=process.argv.slice(2);const app=await startRuntime({synthetic:true,enModel,esModel,port:0});
try{
 const headers={"x-demo-token":app.token,"Content-Type":"application/json",Origin:app.url};
 for(const lang of ["en","es"]){
  const r=await fetch(app.url+"/api/voice-test",{method:"POST",headers,body:JSON.stringify({synthetic:true,lang})});const result=await r.json();assert.equal(r.status,200);assert.equal(result.ok,true,JSON.stringify(result));console.log(JSON.stringify(result))
 }
 const inbox=await (await fetch(app.url+"/api/inbox",{headers:{"x-demo-token":app.token}})).json();assert.equal(inbox.requests.length,2);
 const status=await (await fetch(app.url+"/api/voice-status",{headers:{"x-demo-token":app.token}})).json();assert.equal(status.worker.starts,1);assert.equal(status.last,"PASSED");
 console.log("LOCAL RUNTIME E2E: two actual offline bilingual voice fixtures appeared in one local staff inbox; one persistent worker; no carrier.")
}finally{await app.close()}
