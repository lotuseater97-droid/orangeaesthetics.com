
import test from "node:test";import assert from "node:assert/strict";
import {startPreview} from "../local-preview.mjs";
test("loopback browser API creates and resolves synthetic request; blocks missing token/origin",async()=>{
 const demo=await startPreview();
 try{
 const page=await fetch(demo.url);assert.equal(page.status,200);assert.match(await page.text(),/Simulation only/);assert.equal((await fetch(demo.url+"/api/inbox")).status,403);
 const headers={"x-demo-token":demo.token,"Content-Type":"application/json",Origin:demo.url};
 const post=async(path,body,h=headers)=>fetch(demo.url+path,{method:"POST",headers:h,body:JSON.stringify(body)});
 assert.equal((await post("/api/event",{},{...headers,Origin:"https://other.example"})).status,403);
 let r;for(const [i,text] of ["callback","2025550101","yes"].entries()){const response=await post("/api/event",{synthetic:true,channel:"call",sessionId:"demo-local",eventId:"demo-"+i,type:"text",text});assert.equal(response.status,200);r=await response.json()}
 const id=r.requestId;assert.ok(id);
 for(const next of ["ASSIGNED","CONTACT_ATTEMPTED","RESOLVED"])assert.equal((await post("/api/staff",{requestId:id,next})).status,200);
 assert.equal((await post("/api/notification",{requestId:id,success:true})).status,200);
 const inbox=await (await fetch(demo.url+"/api/inbox",{headers:{"x-demo-token":demo.token}})).json();assert.equal(inbox.requests[0].status,"RESOLVED");assert.equal(inbox.requests[0].notification,"SIMULATED_DELIVERED");
 assert.equal((await post("/api/event",{synthetic:false})).status,400);
 }finally{await demo.close()}
});
