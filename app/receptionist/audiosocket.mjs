
/* AudioSocket decoder: fixture parser only. No sockets are opened. */
const rates={16:8000,17:12000,18:16000,19:24000,20:32000,21:44100,22:48000,23:96000,24:192000};
export function validateFrame(type,payload){
 if(!Buffer.isBuffer(payload))throw Error("Invalid payload");
 if(type===0&&payload.length===0)return {kind:"end"};
 if(type===1&&payload.length===16)return {kind:"uuid",value:payload.toString("hex")};
 if(type===3&&payload.length===1&&/^[0-9*#ABCD]$/.test(payload.toString("ascii")))return {kind:"dtmf",digit:payload.toString("ascii")};
 if(Object.hasOwn(rates,type)&&payload.length>0&&payload.length%2===0)return {kind:"audio",rate:rates[type],pcm:Buffer.from(payload)};
 if(type===255&&payload.length<=1)return {kind:"error",code:payload[0]??null};
 throw Error("Invalid or unsupported AudioSocket frame");
}
export function encodeFrame(type,payload=Buffer.alloc(0)){
 validateFrame(type,payload);if(payload.length>65535)throw Error("Oversize frame");
 const h=Buffer.alloc(3);h[0]=type;h.writeUInt16BE(payload.length,1);return Buffer.concat([h,payload]);
}
export class AudioSocketDecoder{
 constructor({includeWire=false}={}){this.includeWire=includeWire;this.pending=Buffer.alloc(0);this.ended=false;this.failed=false;this.seenUuid=false}
 push(chunk){
  if(!Buffer.isBuffer(chunk)||chunk.length>262144||this.failed||this.ended)throw Error("Decoder closed or invalid chunk");
  try{
   this.pending=Buffer.concat([this.pending,chunk]);const frames=[];
   while(this.pending.length>=3){const type=this.pending[0],len=this.pending.readUInt16BE(1);if(this.pending.length<3+len)break;
    const frame=validateFrame(type,this.pending.subarray(3,3+len));if(this.includeWire)frame.wire=Buffer.from(this.pending.subarray(0,3+len));this.pending=this.pending.subarray(3+len);
    if(frame.kind==="uuid"){if(this.seenUuid)throw Error("Duplicate stream UUID");this.seenUuid=true}
    else if(!this.seenUuid&&frame.kind!=="error"&&frame.kind!=="end")throw Error("Missing stream UUID");
    frames.push(frame);if(["end","error"].includes(frame.kind)){this.ended=true;if(this.pending.length)throw Error("Trailing data after termination");break}
   }
   if(this.pending.length>65538)throw Error("Oversize buffer");
   return frames;
  }catch(e){this.failed=true;this.pending=Buffer.alloc(0);throw e}
 }
 finish(){if(this.pending.length||this.failed)throw Error("Truncated or invalid stream");this.ended=true}
}
