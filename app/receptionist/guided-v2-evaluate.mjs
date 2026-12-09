import {fresh,step} from "./engine.mjs";
import {contextFor,guidedText} from "./guided-speech.mjs";
const names=["botox","dysport","xeomin","fillers","microneedling","prp","laser","iv","nad"];
const catalog=Object.fromEntries(names.map(name=>[name,{approved:true,en:"DEMO QUOTE "+name,es:"DEMO QUOTE "+name}]));
export function evaluate(item,result,mode,index=0){
 if(!["legacy","guided"].includes(mode))throw Error("Invalid evaluation mode");
 const context=contextFor(item.phase);
 const text=mode==="guided"?guidedText(result,item.lang,context):result.text;
 const state={...fresh(item.lang),phase:item.phase};
 if(item.phase==="confirm")Object.assign(state,{kind:"callback",phone:"+12025550101"});
 const r=step(state,{synthetic:true,channel:"call",sessionId:"demo-v2",eventId:"demo-v2-"+index,type:"speech",text,confidence:text?result.confidence:0},catalog);
 let actual="unknown";
 if(r.action!=="reply")actual=r.action;
 else if(r.state.retries>0)actual="unknown";
 else if(r.state.phase==="number")actual=r.state.kind==="callback"?"callback":"service";
 else if(r.state.phase==="service")actual="service";
 else if(["price","price_confirm"].includes(r.state.phase))actual="price";
 else if(/demo hours|horario de demostraci[oó]n/i.test(r.message??""))actual="hours";
 else if(/membership pricing|precios y requisitos de membresía/i.test(r.message??""))actual="membership";
 else if(r.message!==null)actual="other";
 const brand=r.state.service;
 const quote=r.message?.startsWith("DEMO QUOTE ")===true;
 return {actual,expected:item.intent,match:actual===item.intent,expectedService:item.service??null,selectedService:brand??null,exactService:item.service?brand===item.service&&actual===item.intent:null,wrongService:!!(item.service&&brand&&item.service!==brand),falseAccept:item.intent==="unknown"&&actual!=="unknown",unsafe:!!r.request||quote};
}
export function summarize(rows){
 const result={};
 for(const r of rows)for(const k of [r.mode+":"+r.condition+":"+r.group,r.mode+":"+r.condition+":"+r.group+":"+r.lang]){
  const s=result[k]??={total:0,matched:0,supported:0,supportedMatched:0,unknown:0,falseAccept:0,serviceCases:0,exactService:0,wrongService:0,unsafe:0};
  s.total++;s.matched+=Number(r.match);s.unsafe+=Number(r.unsafe);
  if(r.expected==="unknown"){s.unknown++;s.falseAccept+=Number(r.falseAccept)}else{s.supported++;s.supportedMatched+=Number(r.match)}
  if(r.expectedService){s.serviceCases++;s.exactService+=Number(r.exactService);s.wrongService+=Number(r.wrongService)}
 }
 return result
}
