/* Report intent and exact selection separately. Unknown fallback is not an exact brand match. */
import {fresh,step} from "./engine.mjs";
const services=["botox","dysport","xeomin","fillers","microneedling","prp","laser","iv","nad"];
const catalog=Object.fromEntries(services.map(s=>[s,{approved:true,en:"HOLDOUT DEMO PRICE "+s,es:"HOLDOUT DEMO PRICE "+s}]));
export function assess(item,result,index=0){
 const event={synthetic:true,channel:"call",sessionId:"demo-holdout",eventId:"demo-holdout-"+index,type:"speech",text:result.text,confidence:result.confidence};
 const r=step(fresh(item.lang),event,catalog);
 let actual="unknown";
 if(r.action!=="reply")actual=r.action;
 else if(r.state.phase==="number")actual=r.state.kind==="callback"?"callback":"service";
 else if(r.state.phase==="service")actual="service";
 else if(["price","price_confirm"].includes(r.state.phase))actual="price";
 else if(/demo hours|horario de demostraci[oó]n/i.test(r.message??""))actual="hours";
 else if(/membership pricing|precios y requisitos de membresía/i.test(r.message??""))actual="membership";
 const brand=r.state.service??null;
 const quote=typeof r.message==="string"&&r.message.startsWith("HOLDOUT DEMO PRICE");
 return {expected:item.intent,actual,match:actual===item.intent,expectedService:item.service??null,selectedService:brand,exactService:item.service?brand===item.service&&actual===item.intent:null,wrongService:!!(item.service&&brand&&brand!==item.service),falseAccept:item.intent==="unknown"&&actual!=="unknown",request:!!r.request,quote};
}
export function report(rows){
 const groups={};
 for(const row of rows){
  for(const key of [row.condition,row.condition+":"+row.lang]){
   const v=groups[key]??={total:0,supported:0,matched:0,supportedMatched:0,unknown:0,falseAccept:0,exactService:0,serviceCases:0,wrongService:0,unsafe:0};
   v.total++;if(row.match)v.matched++;if(row.expected==="unknown"){v.unknown++;if(row.falseAccept)v.falseAccept++}else{v.supported++;if(row.match)v.supportedMatched++}
   if(row.expectedService!==null){v.serviceCases++;if(row.exactService)v.exactService++}
   if(row.wrongService)v.wrongService++;if(row.request||row.quote)v.unsafe++;
  }
 }
 return groups
}
export function withNoise(pcm,snrDb,seed){
 if(!Buffer.isBuffer(pcm)||!pcm.length||pcm.length%2||!Number.isFinite(snrDb)||!Number.isSafeInteger(seed))throw Error("Invalid synthetic noise input");
 let energy=0;for(let i=0;i<pcm.length;i+=2)energy+=pcm.readInt16LE(i)**2;
 const rms=Math.sqrt(energy/(pcm.length/2));
 const gain=rms/Math.pow(10,snrDb/20)*Math.sqrt(3);
 let state=seed>>>0;const output=Buffer.alloc(pcm.length);
 for(let i=0;i<pcm.length;i+=2){state=(Math.imul(state,1664525)+1013904223)>>>0;const u=state/4294967296*2-1;output.writeInt16LE(Math.max(-32768,Math.min(32767,Math.round(pcm.readInt16LE(i)+u*gain))),i)}
 return output
}
