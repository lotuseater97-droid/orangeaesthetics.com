
import test from "node:test";import assert from "node:assert/strict";import {checkLocal} from "../local-doctor.mjs";
const run=(bin,args)=>({ok:true,out:args[0]==="-c"?(args[1].includes("metadata")?"0.3.45\n":"3.11\n"):""});
test("preview readiness needs only Node and SQLite",()=>{const r=checkLocal({synthetic:true,previewOnly:true,nodeVersion:"22.13.0",run});assert.equal(r.ready,true);assert.equal(r.checks.length,2)});
test("voice readiness checks pinned dependencies and both models",()=>{const r=checkLocal({synthetic:true,nodeVersion:"22.13.0",run,enModel:"en",esModel:"es",modelExists:p=>Boolean(p)});assert.equal(r.ready,true);assert.equal(r.checks.length,8)});
test("wrong versions and missing model fail readiness; no automatic install",()=>{const r=checkLocal({synthetic:true,nodeVersion:"22.12.0",run:(bin,args)=>({ok:true,out:args[0]==="-c"?"3.13":"unknown"}),enModel:"en",modelExists:p=>Boolean(p)});assert.equal(r.ready,false);assert.ok(r.checks.filter(c=>!c.ok).length>=3);assert.throws(()=>checkLocal({synthetic:false}))});
