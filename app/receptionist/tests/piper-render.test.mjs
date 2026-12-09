import test from "node:test";import assert from "node:assert/strict";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";import {tmpdir} from "node:os";import {join} from "node:path";
import {verifyPiperModels,createPiperRenderer} from "../piper-render.mjs";import {configFromArgs} from "../launch.mjs";import {checkLocal} from "../local-doctor.mjs";
test("unverified local Piper model and non-synthetic settings rejected",()=>{
 const dir=mkdtempSync(join(tmpdir(),"oa-piper-"));try{writeFileSync(join(dir,"en_US-ljspeech-medium.onnx"),"invalid");assert.throws(()=>verifyPiperModels(dir),/checksum/);assert.throws(()=>createPiperRenderer({synthetic:false,root:dir}));assert.throws(()=>configFromArgs(["--piper-root",dir]));assert.ok(configFromArgs(["--voice","--model-root",dir,"--piper-root",dir]).piperRoot)}finally{rmSync(dir,{recursive:true,force:true})}
});
test("neural renderer uses exact selected local model, rejects malformed or oversized results",async()=>{
 const calls=[],render=createPiperRenderer({synthetic:true,root:"fixture",verify:()=>({en:"en.onnx",es:"es.onnx"}),run:async(...args)=>{calls.push(args);return Buffer.alloc(320)}});
 assert.equal((await render({synthetic:true,lang:"es",text:"Solo demostración."})).length,320);assert.equal(calls[0][1],"es.onnx");assert.equal(calls[0][2],"Solo demostración.");
 await assert.rejects(render({synthetic:false,lang:"es",text:"Demo"}));await assert.rejects(render({synthetic:true,lang:"fr",text:"Demo"}));assert.equal(calls.length,1);
 const bad=createPiperRenderer({synthetic:true,root:"fixture",verify:()=>({en:"en.onnx"}),run:async()=>Buffer.alloc(3)});await assert.rejects(bad({synthetic:true,lang:"en",text:"Demo"}),/Invalid Piper/)
});
test("optional voice readiness validates pinned Piper version and both checksums",()=>{
 const run=(bin,args)=>({ok:true,out:args[0]==="-c"?(args[1].includes("piper-tts")?"1.9.0":args[1].includes("metadata")?"0.3.45":"3.11"):""});
 const opts={synthetic:true,run,modelExists:()=>true,piperRoot:"fixture",verifyPiper:()=>({en:"en",es:"es"})};assert.equal(checkLocal(opts).ready,true);assert.equal(checkLocal({...opts,verifyPiper:()=>{throw Error("checksum")}}).ready,false)
});
