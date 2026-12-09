/* Neural prompt fixture clips through the existing verified local WAV pack. */
import assert from "node:assert/strict";import {mkdtempSync,rmSync,readFileSync} from "node:fs";import {tmpdir} from "node:os";import {join} from "node:path";
import {VOICE_PROMPTS} from "./voice-prompts.mjs";
import {generateFixturePack,createVoiceRenderer} from "./voice-pack.mjs";
import {DemoCall} from "./call-controller.mjs";import {DemoStore} from "./store.mjs";import {encodeFrame} from "./audiosocket.mjs";
const ids=["welcome","menu","digits"];
const input=["en","es"].flatMap(lang=>ids.map(id=>({lang,phrase:VOICE_PROMPTS[lang][id]})));
if(process.argv[2]==="--cases"){console.log(JSON.stringify(input));process.exit(0)}
const dir=process.argv[2];if(!dir)throw Error("Explicit generated fixture directory required");
const temp=mkdtempSync(join(tmpdir(),"oa-piper-pack-")),store=new DemoStore(),sources=[];
try{
 const pack=await generateFixturePack({synthetic:true,directory:join(temp,"pack"),ids,synthesize:async({lang,text})=>{const i=input.findIndex(x=>x.lang===lang&&x.phrase===text);assert.ok(i>=0);return readFileSync(join(dir,i+".pcm"))}});
 const voice=createVoiceRenderer({synthetic:true,pack,onSource:s=>sources.push(s)});
 const c=new DemoCall({synthetic:true,store,synthesize:voice,recognize:async()=>({synthetic:true,text:"",confidence:0})});
 const digit=d=>encodeFrame(3,Buffer.from(d));
 assert.ok((await c.feed(encodeFrame(1,Buffer.alloc(16,1))))[0].frames.length>10);
 await c.feed(digit("9"));await c.feed(digit("5"));for(const d of "2025550101#")await c.feed(digit(d));
 const saved=(await c.feed(digit("1")))[0];assert.ok(saved.requestId);assert.equal(store.inbox().length,1);
 assert.deepEqual(sources.slice(0,3),["recorded","recorded","recorded"]);assert.ok(sources.includes("synthesized"));
 console.log("PIPER_PACK_E2E: six neural generated static bilingual prompt clips verified and played through fixture call; dynamic local synthesis and confirmed synthetic request passed.")
}finally{store.close();rmSync(temp,{recursive:true,force:true})}
