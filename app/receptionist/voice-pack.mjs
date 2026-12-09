/* Load reviewed fixed prompts with strict audio format and content checks. No network. */
import {readFileSync,writeFileSync,mkdirSync,realpathSync,statSync} from "node:fs";
import {join,dirname,resolve} from "node:path";
import {createHash} from "node:crypto";
import {VOICE_PROMPTS} from "./voice-prompts.mjs";
import {synthesizeLocal} from "./local-tts.mjs";
const digest=b=>createHash("sha256").update(b).digest("hex");
const MAX=8000*2*75;
function clipPath(root,file){
 if(!/^(en|es)-[a-z]+\.wav$/.test(file))throw Error("Invalid prompt file");
 const p=realpathSync(join(root,file));if(dirname(p)!==root||!statSync(p).isFile()||statSync(p).size>MAX+65536)throw Error("Unsafe or oversized prompt file");return p
}
export function wavFromPcm(pcm){
 if(!Buffer.isBuffer(pcm)||!pcm.length||pcm.length%2||pcm.length>MAX)throw Error("Invalid prompt PCM");
 const h=Buffer.alloc(44);h.write("RIFF");h.writeUInt32LE(36+pcm.length,4);h.write("WAVEfmt ",8);h.writeUInt32LE(16,16);h.writeUInt16LE(1,20);h.writeUInt16LE(1,22);h.writeUInt32LE(8000,24);h.writeUInt32LE(16000,28);h.writeUInt16LE(2,32);h.writeUInt16LE(16,34);h.write("data",36);h.writeUInt32LE(pcm.length,40);return Buffer.concat([h,pcm])
}
export function pcmFromWav(b){
 if(!Buffer.isBuffer(b)||b.length<44||b.length>MAX+65536||b.toString("ascii",0,4)!=="RIFF"||b.toString("ascii",8,12)!=="WAVE"||b.readUInt32LE(4)!==b.length-8)throw Error("Invalid WAV");
 let fmt=false,pcm=null,i=12;
 while(i+8<=b.length){
  const type=b.toString("ascii",i,i+4),n=b.readUInt32LE(i+4),start=i+8,end=start+n;
  if(end>b.length)throw Error("Truncated WAV chunk");
  if(type==="fmt "){if(fmt||n<16||b.readUInt16LE(start)!==1||b.readUInt16LE(start+2)!==1||b.readUInt32LE(start+4)!==8000||b.readUInt32LE(start+8)!==16000||b.readUInt16LE(start+12)!==2||b.readUInt16LE(start+14)!==16)throw Error("Expected 8 kHz mono PCM16 WAV");fmt=true}
  if(type==="data"){if(!fmt||pcm||!n||n%2||n>MAX)throw Error("Invalid prompt audio");pcm=Buffer.from(b.subarray(start,end))}
  i=end+(n%2);
 }
 if(i!==b.length||!pcm||!fmt)throw Error("Incomplete WAV");
 return pcm
}
export function loadPromptPack({synthetic,directory}={}){
 if(synthetic!==true||typeof directory!=="string"||!directory)throw Error("Explicit synthetic prompt pack required");
 const root=realpathSync(directory);
 const manifestPath=realpathSync(join(root,"manifest.json"));
 if(dirname(manifestPath)!==root||!statSync(manifestPath).isFile()||statSync(manifestPath).size>65536)throw Error("Invalid manifest");
 const m=JSON.parse(readFileSync(manifestPath,"utf8"));
 if(m.version!==1||m.synthetic!==true||!Array.isArray(m.entries)||m.entries.length>20)throw Error("Invalid prompt manifest");
 const clips=new Map();let total=0;
 for(const e of m.entries){
  if(!["en","es"].includes(e.lang)||!Object.hasOwn(VOICE_PROMPTS[e.lang],e.id)||e.file!==e.lang+"-"+e.id+".wav"||!["synthetic-generated","reviewed-nonpatient"].includes(e.source))throw Error("Unapproved prompt");
  const text=VOICE_PROMPTS[e.lang][e.id];
  if(e.textHash!==digest(Buffer.from(text,"utf8"))||!/^[a-f0-9]{64}$/.test(e.sha256??""))throw Error("Stale or invalid prompt manifest");
  const key=e.lang+"\n"+text;
  if(clips.has(key))throw Error("Duplicate prompt");
  const b=readFileSync(clipPath(root,e.file));if(digest(b)!==e.sha256)throw Error("Prompt checksum mismatch");
  const pcm=pcmFromWav(b);total+=pcm.length;if(total>16*1024*1024)throw Error("Prompt pack memory limit");clips.set(key,pcm)
 }
 return {size:clips.size,lookup({lang,text,synthetic}){if(synthetic!==true)return null;const pcm=clips.get(lang+"\n"+text);return pcm?Buffer.from(pcm):null}}
}
export function createVoiceRenderer({synthetic,pack=null,fallback=synthesizeLocal,onSource=()=>{}}={}){
 if(synthetic!==true||typeof fallback!=="function"||typeof onSource!=="function")throw Error("Synthetic renderer required");
 return async req=>{
  if(req?.synthetic!==true||!["en","es"].includes(req.lang)||typeof req.text!=="string"||!req.text||req.text.length>1200)throw Error("Invalid synthetic speech");
  const clip=pack?.lookup(req);if(clip){onSource("recorded");return clip}
  onSource("synthesized");return fallback(req)
 }
}
export async function generateFixturePack({synthetic,directory,synthesize=synthesizeLocal,ids=["welcome","menu","digits","handoff","clinical","emergency","timeout"]}={}){
 if(synthetic!==true||typeof directory!=="string"||!directory||!Array.isArray(ids)||ids.length>10||new Set(ids).size!==ids.length)throw Error("Invalid synthetic generation");
 for(const id of ids)if(!Object.hasOwn(VOICE_PROMPTS.en,id)||!Object.hasOwn(VOICE_PROMPTS.es,id))throw Error("Unknown prompt ID");
 const root=resolve(directory);mkdirSync(root);const entries=[];
 for(const lang of ["en","es"])for(const id of ids){
  const text=VOICE_PROMPTS[lang][id],file=lang+"-"+id+".wav",data=wavFromPcm(await synthesize({synthetic:true,text,lang}));
  writeFileSync(join(root,file),data,{flag:"wx"});entries.push({lang,id,file,source:"synthetic-generated",textHash:digest(Buffer.from(text,"utf8")),sha256:digest(data)})
 }
 writeFileSync(join(root,"manifest.json"),JSON.stringify({version:1,synthetic:true,entries},null,2)+"\n",{flag:"wx"});
 return loadPromptPack({synthetic:true,directory:root})
}
