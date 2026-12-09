import test from "node:test";import assert from "node:assert/strict";import {mkdtempSync,writeFileSync,rmSync,readFileSync} from "node:fs";import {join} from "node:path";import {tmpdir} from "node:os";import {configFromArgs,launch,loadConfig} from "../launch.mjs";
test("save verified one-time setup without opening listener, reuse and refuse overwrite",async()=>{
 const root=mkdtempSync(join(tmpdir(),"oa-setup-")),file=join(root,"receptionist.local.json");let starts=0;
 const deps={doctor:()=>({ready:true,checks:[]}),preview:async config=>{starts++;return config}};
 try{
 const args=["--port","0","--state-dir",join(root,"state"),"--save-config",file];
 const saved=await launch(configFromArgs(args),deps);assert.equal(saved.saved.saved,true);assert.equal(starts,0);
 const c=configFromArgs(["--config",file]);assert.equal(c.port,0);assert.equal(c.stateDir,join(root,"state"));assert.equal(c.synthetic,true);
 assert.equal((await launch(configFromArgs(["--config",file,"--check"]),deps)).check.ready,true);assert.equal(starts,0);
 assert.equal((await launch(c,deps)).app.stateDir,c.stateDir);assert.equal(starts,1);
 await assert.rejects(launch(configFromArgs(args),deps));assert.throws(()=>configFromArgs(["--config",file,"--voice"]));
 assert.equal(JSON.parse(readFileSync(file)).version,1)
 }finally{rmSync(root,{recursive:true,force:true})}
});
test("saved setup cannot introduce live mode or arbitrary extra settings",()=>{
 const root=mkdtempSync(join(tmpdir(),"oa-setup-")),file=join(root,"config.json"),base={version:1,synthetic:true,voice:false,port:8765};
 try{for(const change of [{synthetic:false},{live:true},{port:99999},{stateDir:"relative"},{python:"evil"},{voice:true}]){writeFileSync(file,JSON.stringify({...base,...change}));assert.throws(()=>loadConfig(file))}}finally{rmSync(root,{recursive:true,force:true})}
});
