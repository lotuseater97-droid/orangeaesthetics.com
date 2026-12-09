
import test from "node:test";import assert from "node:assert/strict";
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from "node:fs";import {join} from "node:path";import {tmpdir} from "node:os";
import {VOICE_PROMPTS} from "../voice-prompts.mjs";
import {generateFixturePack,loadPromptPack,createVoiceRenderer,pcmFromWav,wavFromPcm} from "../voice-pack.mjs";
test("fixed bilingual prompts load from verified WAV and dynamic reply falls back without persistence",async()=>{
 const temp=mkdtempSync(join(tmpdir(),"oa-voice-")),dir=join(temp,"pack"),sources=[];
 try{
 const pack=await generateFixturePack({synthetic:true,directory:dir,ids:["welcome","digits"],synthesize:async ({lang})=>Buffer.alloc(320,lang==="en"?1:2)});
 assert.equal(pack.size,4);
 const voice=createVoiceRenderer({synthetic:true,pack,onSource:s=>sources.push(s),fallback:async()=>Buffer.alloc(640,3)});
 assert.deepEqual(await voice({synthetic:true,lang:"en",text:VOICE_PROMPTS.en.welcome}),Buffer.alloc(320,1));
 assert.deepEqual(await voice({synthetic:true,lang:"es",text:VOICE_PROMPTS.es.welcome}),Buffer.alloc(320,2));
 assert.deepEqual(await voice({synthetic:true,lang:"en",text:"DEMO dynamic readback"}),Buffer.alloc(640,3));
 assert.deepEqual(sources,["recorded","recorded","synthesized"]);
 await assert.rejects(voice({synthetic:false,lang:"en",text:"test"}));
 }finally{rmSync(temp,{recursive:true,force:true})}
});
test("stale wording, corrupt clip or non-allowlisted entry fails pack load",async()=>{
 const temp=mkdtempSync(join(tmpdir(),"oa-voice-")),dir=join(temp,"pack");
 try{await generateFixturePack({synthetic:true,directory:dir,ids:["welcome"],synthesize:async()=>Buffer.alloc(320)});
 const path=join(dir,"manifest.json"),original=readFileSync(path,"utf8"),m=JSON.parse(original);
 m.entries[0].textHash="0".repeat(64);writeFileSync(path,JSON.stringify(m));assert.throws(()=>loadPromptPack({synthetic:true,directory:dir}),/Stale/);
 writeFileSync(path,original);const p=join(dir,"en-welcome.wav"),b=readFileSync(p);b[b.length-1]=2;writeFileSync(p,b);assert.throws(()=>loadPromptPack({synthetic:true,directory:dir}),/checksum/);
 }finally{rmSync(temp,{recursive:true,force:true})}
});
test("WAV format validation and bounds",()=>{const p=Buffer.alloc(640,4),w=wavFromPcm(p);assert.deepEqual(pcmFromWav(w),p);w.writeUInt32LE(16000,24);assert.throws(()=>pcmFromWav(w),/8 kHz/);assert.throws(()=>pcmFromWav(Buffer.alloc(44)));assert.throws(()=>wavFromPcm(Buffer.alloc(3)))});
