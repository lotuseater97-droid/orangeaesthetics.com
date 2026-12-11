import test from "node:test";
import assert from "node:assert/strict";
import {startVoiceLab} from "../oa_voice_lab.mjs";
import {VOICE_PROMPTS} from "../voice-prompts.mjs";
test("private lab allows diagnostics only with exact local origin, consent and approved prompt",async()=>{
 const calls=[];
 const worker={info:{synthetic:true,canExecute:false,asr:[{id:0}],voice:[{id:0}],approved:[{id:0,lang:"en",text:VOICE_PROMPTS.en.menu}]},async call(op,p){calls.push({op,p});return op==="listen"?{canExecute:false,rows:[{text:"How much is Botox",canExecute:false,requiresPhysicalKeypad:true,decoder:"AR",model:0}]}:{canExecute:false,wav:"UklGRg==",text:VOICE_PROMPTS.en.menu}}};
 const lab=await startVoiceLab({worker,predict:()=>({action:"proposal",intents:["price"],service:"botox",canExecute:false,requiresPhysicalKeypad:true})});
 try{
  const m=await (await fetch(lab.url+"/meta")).json(),body={synthetic:true,op:"listen",lang:"en",voice:0,pcm:Buffer.alloc(1600).toString("base64")};
  const post=(b,origin=lab.url,token=m.token)=>fetch(lab.url+"/diagnostic",{method:"POST",headers:{"content-type":"application/json",origin,"x-oa-lab-token":token},body:JSON.stringify(b)});
  assert.equal((await post(body,"https://outside.example")).status,403);
  assert.equal((await post(body,lab.url,"bad")).status,403);
  assert.equal((await post({...body,synthetic:false})).status,400);
  assert.equal((await post({...body,op:"book"})).status,400);
  assert.equal((await post({...body,pcm:"invalid"})).status,400);
  assert.equal(calls.length,0);
  const q=await (await post(body)).json();assert.equal(q.canExecute,false);assert.equal(q.rows[0].proposal.action,"proposal");assert.equal(q.audio.text,VOICE_PROMPTS.en.menu);
  assert.deepEqual(calls.map(c=>c.op),["listen","speak"]);
  assert.equal((await post({synthetic:true,op:"speak",lang:"en",voice:0,response:9})).status,400);
 }finally{await lab.close()}
});
