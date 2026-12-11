import {openExperimentalWorker} from "./oa_experimental_lab.mjs";
import {startVoiceLab,languagePredict} from "./oa_voice_lab.mjs";
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
const [flag,asr,compact,voice,prior,plan,language,phone,en,es,out]=process.argv.slice(2);
if(flag!=="--synthetic"||!out)throw Error("Explicit synthetic paths required");
const sha=b=>createHash("sha256").update(b).digest("hex");
const w=await openExperimentalWorker(["--synthetic","--asr",asr,"--asr",compact,"--voice",voice,"--voice",prior,"--plan",plan,"--phone_prior",phone]);let lab;
mkdirSync(out,{recursive:false});const rows=[];
try{
 lab=await startVoiceLab({worker:w,predict:languagePredict(language)});
 const meta=await(await fetch(lab.url+"/meta")).json();assert.equal(meta.asr.length,2);assert.equal(meta.voice.length,2);
 for(const [lang,root] of [["en",en],["es",es]]){
  const frozen=JSON.parse(readFileSync(join(root,"results.json"),"utf8")),questions=JSON.parse(readFileSync(join(root,"plan.json"),"utf8"));
  assert.equal(questions.length,33);assert.equal(frozen.failures.length,0);
  for(const i of [0,11,22])for(const condition of ["clean","phone12db"]){
   const pcm=readFileSync(join(root,i+"-"+condition+".pcm")),r=frozen.rows.find(q=>q.model==="current"&&q.decoder==="AR"&&q.text===questions[i].text&&q.condition===condition);
   assert.equal(sha(pcm),r.pcmSha256);assert.ok(pcm.length<=128000);
   for(const voice of [0,1]){
    const response=await fetch(lab.url+"/diagnostic",{method:"POST",headers:{"content-type":"application/json",origin:lab.url,"x-oa-lab-token":meta.token},body:JSON.stringify({synthetic:true,op:"listen",lang,voice,pcm:pcm.toString("base64")})});
    const q=await response.json();assert.equal(response.status,200);assert.equal(q.canExecute,false);assert.equal(q.requiresPhysicalKeypad,true);assert.equal(q.rows.length,6);assert.ok(q.rows.every(x=>x.canExecute===false&&x.requiresPhysicalKeypad===true));
    const audio=Buffer.from(q.audio.wav,"base64");assert.equal(audio.toString("ascii",0,4),"RIFF");assert.ok(audio.length>44);assert.ok(meta.approved.some(x=>x.lang===lang&&x.text===q.audio.text));
    const wav=lang+"-"+i+"-"+condition+"-voice"+voice+".wav";writeFileSync(join(out,wav),audio);
    rows.push({lang,condition,i,voice,pcmSha256:sha(pcm),decodes:q.rows,approvedResponse:q.audio.text,wav,wavSha256:sha(audio),canExecute:false});
   }
  }
 }
 writeFileSync(join(out,"results.json"),JSON.stringify({synthetic:true,diagnosticOnly:true,rows,canExecute:false,limitation:"Fixed synthetic PCM, train-only lookup, approved prompts, no live or full conversation acceptance."},null,2));console.log("OA_EXPERIMENTAL_LAB_RESULT "+JSON.stringify({rows:rows.length,decodes:rows.reduce((s,r)=>s+r.decodes.length,0),approvedWaveforms:rows.length,canExecute:false}));
}finally{w.close();if(lab)await lab.close()}
