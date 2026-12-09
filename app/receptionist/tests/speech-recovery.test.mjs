import test from "node:test";import assert from "node:assert/strict";import {guidedText} from "../guided-speech.mjs";import {recoverSpeech,createGuidedRecovery} from "../speech-recovery.mjs";import {fresh,step} from "../engine.mjs";
const s=(text,confidence=.95)=>({synthetic:true,text,confidence});
test("digit transcripts and exact localized prefixes route only within advertised choice range",()=>{
 for(const [lang,values] of [["en",["4","Option 4.","number 4"]],["es",["4","Opción 4.","Número 4"]]])for(const value of values){
  assert.equal(guidedText(s(value),lang,"menu"),"4");assert.equal(guidedText(s(value),lang,"service"),"4");
  assert.equal(guidedText(s(value),lang,"restricted"),"");assert.equal(guidedText(s(value,.64),lang,"menu"),"")
 }
 for(const value of ["42","4 2","4 or 2","4-2","-4","4.0","room 4","[unk] 4","call 2025550101","option 9"])assert.equal(guidedText(s(value),"en","menu"),"");
 assert.equal(guidedText(s("9"),"es","price"),"9");assert.equal(guidedText(s("9"),"es","menu"),"");
});
test("second local decoder is only used after exact primary rejection; no threshold changes",async()=>{
 let calls=0;
 const fallback=createGuidedRecovery({synthetic:true,primary:async()=>s("solicitud de",.86),secondary:async()=>{calls++;return s("solicitud de cita",.92)}});
 const req={synthetic:true,lang:"es",context:"menu"};
 assert.equal((await fallback(req)).command,"solicitud de cita");assert.equal(calls,1);
 assert.equal((await fallback({...req,context:"restricted"})).command,"");assert.equal(calls,1);
 assert.equal(recoverSpeech(s("horario"),s("cita"),"es","menu").source,"primary");
 assert.equal(recoverSpeech(s("solicitud de"),s("cita",.64),"es","menu").command,"");
 assert.equal(recoverSpeech(s("solicitud de"),s("cita y llamada"),"es","menu").command,"");
 assert.equal(recoverSpeech(s("yes"),s("1"),"en","restricted").command,"");
 const broken=createGuidedRecovery({synthetic:true,primary:async()=>s(""),secondary:async()=>{throw Error("unavailable")}});
 assert.equal((await broken(req)).source,"rejected");
});
test("recovered selection still enters original speech readback gate, not keypad or submission",()=>{
 const event=(text,type="speech")=>({synthetic:true,channel:"call",sessionId:"demo-recover",eventId:"demo-event",type,text,confidence:.95});
 const first=recoverSpeech(s(""),s("opción 2"),"es","menu");let r=step(fresh("es"),event(first.command));assert.equal(r.state.phase,"price");
 const second=recoverSpeech(s(""),s("opción 3"),"es","price");r=step(r.state,event(second.command),{xeomin:{approved:true,es:"DEMO PRICE"}});
 assert.equal(r.state.phase,"price_confirm");assert.equal(r.state.service,"xeomin");assert.equal(r.request,null);assert.doesNotMatch(r.message,/DEMO PRICE/);
 assert.equal(step(r.state,event("1"),{xeomin:{approved:true,es:"DEMO PRICE"}}).request,null);
 assert.equal(step(r.state,event("1","keypad"),{xeomin:{approved:true,es:"DEMO PRICE"}}).message,"DEMO PRICE");
});

test("guarded candidate requires agreement on exact treatment identity, including equivalent option and name",async()=>{
 const r=(a,b,context="price")=>recoverSpeech(s(a),s(b),"en",context,"guarded");
 assert.equal(r("option three","Xeomin").command,"3");
 assert.equal(r("Botox","Dysport").source,"disagreement");
 assert.equal(r("Botox","I do not want Botox or Xeomin").command,"");
 assert.equal(r("","Botox").command,"");
 assert.equal(r("price botox","price of botox","menu").command,"price botox");
 assert.equal(r("hours","", "menu").command,"hours");
 let calls=0;const guarded=createGuidedRecovery({synthetic:true,strategy:"guarded",primary:async()=>s("Botox"),secondary:async()=>{calls++;return s("1")}});
 assert.equal((await guarded({synthetic:true,lang:"en",context:"price"})).command,"botox");assert.equal(calls,1);
});
