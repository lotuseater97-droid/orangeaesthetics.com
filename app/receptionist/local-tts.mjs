/* Local synthesized PCM output using eSpeak NG + FFmpeg, no shell or cloud. */
import {spawnSync} from "node:child_process";
const checked=(bin,args,input,maxBuffer)=>{
 const r=spawnSync(bin,args,{input,timeout:10000,maxBuffer,windowsHide:true});
 if(r.error||r.status!==0||!Buffer.isBuffer(r.stdout)||!r.stdout.length)throw Error("Offline audio tool unavailable");
 return r.stdout
};
export async function synthesizeLocal({text,lang,synthetic}){
 if(synthetic!==true||typeof text!=="string"||!text.length||text.length>1200||!["en","es"].includes(lang))throw Error("Invalid synthetic prompt");
 const wav=checked("espeak-ng",["-v",lang==="en"?"en-us":"es-419","-s","145","--stdout","--stdin"],Buffer.from(text,"utf8"),4*1024*1024);
 return checked("ffmpeg",["-v","error","-i","pipe:0","-ac","1","-ar","8000","-f","s16le","pipe:1"],wav,2*1024*1024)
}
