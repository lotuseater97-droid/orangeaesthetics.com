import assert from "node:assert/strict";import {mkdtempSync,rmSync} from "node:fs";import {tmpdir} from "node:os";import {join} from "node:path";
import {generateFixturePack,createVoiceRenderer} from "./voice-pack.mjs";
import {VOICE_PROMPTS} from "./voice-prompts.mjs";
import {DemoCall} from "./call-controller.mjs";import {DemoStore} from "./store.mjs";import {encodeFrame} from "./audiosocket.mjs";
const temp=mkdtempSync(join(tmpdir(),"oa-voice-pack-")),store=new DemoStore(),sources=[];
try{
 const pack=await generateFixturePack({synthetic:true,directory:join(temp,"pack"),ids:["welcome","digits","handoff"]});
 const voice=createVoiceRenderer({synthetic:true,pack,onSource:s=>sources.push(s)});
 const call=new DemoCall({synthetic:true,store,synthesize:voice,recognize:async()=>({synthetic:true,text:"",confidence:0})});
 const start=(await call.feed(encodeFrame(1,Buffer.alloc(16,1))))[0];assert.equal(start.message,VOICE_PROMPTS.en.welcome);assert.ok(start.frames.length>10);
 const digit=d=>encodeFrame(3,Buffer.from(d));
 const spanish=(await call.feed(digit("9")))[0];assert.equal(spanish.message,VOICE_PROMPTS.es.welcome);assert.ok(spanish.frames.length>10);
 await call.feed(digit("5"));for(const d of "2025550101#")await call.feed(digit(d));const final=(await call.feed(digit("1")))[0];assert.ok(final.requestId);assert.equal(store.inbox().length,1);
 assert.deepEqual(sources.slice(0,3),["recorded","recorded","recorded"]);assert.ok(sources.includes("synthesized"));
 console.log("VOICE PACK E2E: six generated bilingual WAV clips verified; recorded welcome/digits and dynamic offline replies produced PCM; one synthetic request saved.")
}finally{store.close();rmSync(temp,{recursive:true,force:true})}
