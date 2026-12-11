import {openWorker,startVoiceLab,languagePredict} from "./oa_voice_lab.mjs";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
const [flag,asr,prior,voice,plan,language,fixtures]=process.argv.slice(2);
if(flag!=="--synthetic"||!fixtures)throw Error("Synthetic smoke paths required");
const m=JSON.parse(readFileSync(join(fixtures,"manifest.json"),"utf8")),r=m.rows[0],pcm=readFileSync(join(fixtures,r.file));
assert.equal(m.synthetic,true);assert.equal(r.sha256,createHash("sha256").update(pcm).digest("hex"));assert.equal(r.rate,8000);
const w=await openWorker(["--synthetic","--asr",asr,"--asr",prior,"--voice",voice,"--plan",plan]);let lab;
try{
 lab=await startVoiceLab({worker:w,predict:languagePredict(language)});
 const meta=await (await fetch(lab.url+"/meta")).json();
 const response=await fetch(lab.url+"/diagnostic",{method:"POST",headers:{"content-type":"application/json",origin:lab.url,"x-oa-lab-token":meta.token},body:JSON.stringify({synthetic:true,op:"listen",lang:r.lang,voice:0,pcm:pcm.toString("base64")})});
 const q=await response.json();assert.equal(response.status,200);assert.equal(q.canExecute,false);assert.equal(q.rows.length,2);assert.equal(Buffer.from(q.audio.wav,"base64").toString("ascii",0,4),"RIFF");
 assert.ok(q.rows.every(x=>x.canExecute===false));console.log("OA_PRIVATE_LAB_SMOKE "+JSON.stringify({synthetic:true,models:meta.asr.length,decoders:q.rows.map(x=>x.decoder),actualAudioBytes:Buffer.from(q.audio.wav,"base64").length,canExecute:q.canExecute}));
}finally{w.close();if(lab)await lab.close()}
