import test from "node:test";import assert from "node:assert/strict";import {mkdtempSync,mkdirSync,writeFileSync,existsSync,rmSync} from "node:fs";import {join} from "node:path";import {tmpdir} from "node:os";import {configure} from "../setup-local.mjs";import {launch,configFromArgs,loadConfig} from "../launch.mjs";import {openSyntheticStore} from "../local-state.mjs";
const deps={doctor:()=>({ready:true,checks:[]})};
test("interactive setup saves one confirmed config with spaced absolute folder and leaves workspace unopened",async()=>{
 const root=mkdtempSync(join(tmpdir(),"oa wizard ")),file=join(root,"receptionist.local.json"),workspace=join(root,"local data");
 try{
 const answers=["1",'"'+workspace+'"',"0","yes"];const r=await configure({file,ask:async()=>answers.shift(),show:()=>{},start:c=>launch(c,deps)});
 assert.equal(r.saved,true);assert.equal(loadConfig(file).stateDir,workspace);assert.equal(existsSync(workspace),false);
 await assert.rejects(configure({file,ask:async()=>{throw Error("must not prompt")},show:()=>{}}),/already exist/);
 const app=(await launch(configFromArgs(["--config",file]),deps)).app;try{assert.equal((await fetch(app.url)).status,200)}finally{await app.close()}
 assert.equal(existsSync(workspace),true)
 }finally{rmSync(root,{recursive:true,force:true})}
});
test("setup preflight rejects unrelated workspace, invalid voice pack and cancellation without writing config",async()=>{
 const root=mkdtempSync(join(tmpdir(),"oa-preflight-")),file=join(root,"config.json"),dir=join(root,"unrelated");mkdirSync(dir);writeFileSync(join(dir,"other"),"unrelated");
 try{
 const answers=["1",dir,"0","yes"];await assert.rejects(configure({file,ask:async()=>answers.shift(),show:()=>{},start:c=>launch(c,deps)}),/not saved/);assert.equal(existsSync(file),false);
 const canceled=["1","","0","no"];assert.equal((await configure({file,ask:async()=>canceled.shift(),show:()=>{},start:c=>launch(c,deps)})).saved,false);
 const opened=openSyntheticStore({synthetic:true,stateDir:join(root,"state")});opened.store.close();
 assert.equal((await launch(configFromArgs(["--check","--state-dir",join(root,"state")]),deps)).check.ready,true);
 assert.equal((await launch(configFromArgs(["--voice","--model-root",root,"--voice-pack",dir,"--check"]),deps)).check.ready,false);
 assert.deepEqual(configFromArgs(["--preview"]),{synthetic:true,voice:false,check:false,port:0});assert.throws(()=>configFromArgs(["--preview","--state-dir",dir]))
 }finally{rmSync(root,{recursive:true,force:true})}
});
