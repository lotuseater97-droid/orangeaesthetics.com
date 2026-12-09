
import test from "node:test";import assert from "node:assert/strict";
import {contextFor,guidedText,guidedPrompt,phraseMap} from "../guided-speech.mjs";
import {fresh,step} from "../engine.mjs";
const speech=(text,confidence=.95)=>({text,confidence,synthetic:true});
test("guided main and selection use distinct exact vocabularies",()=>{
 assert.equal(guidedText(speech("could someone give me a call"),"en","menu"),"callback");
 assert.equal(guidedText(speech("botox"),"en","menu"),"");
 assert.equal(guidedText(speech("botox"),"en","price"),"botox");
 assert.equal(guidedText(speech("micro agujas"),"es","service"),"micro agujas");
 assert.equal(guidedText(speech("botox and dysport"),"en","price"),"");
 assert.equal(guidedText(speech("my botox question"),"en","price"),"");
 assert.equal(guidedText(speech("botox",.64),"en","price"),"");
 assert.equal(guidedText(speech("[unk] botox"),"en","price"),"");
});
test("restricted mode cannot confirm or enter a contact by voice",()=>{
 for(const phase of ["confirm","number","price_confirm"]){assert.equal(contextFor(phase),"restricted");for(const t of ["yes","one","1","confirm","2025550101","si","botox"])assert.equal(guidedText(speech(t),"en","restricted"),"")}
 assert.equal(guidedText(speech("I cannot breathe"),"en","restricted"),"emergency");
 assert.equal(guidedText(speech("me cuesta respirar"),"es","price"),"emergencia");
});
test("all supported phrase maps unambiguous and bilingual prompts available",()=>{
 for(const lang of ["en","es"])for(const phase of ["menu","price","service","restricted"]){assert.ok(phraseMap(lang,phase).size>0);assert.ok(guidedPrompt(lang,phase).length>10)}
});
test("spoken selected price still requires keypad before quote",()=>{
 const event=(text,type="speech")=>({synthetic:true,channel:"call",sessionId:"demo-guided",eventId:"demo-1",type,text,confidence:.95});
 let r=step(fresh(),event(guidedText(speech("pricing"),"en","menu")));
 assert.equal(r.state.phase,"price");r=step(r.state,event(guidedText(speech("botox"),"en","price")),{botox:{approved:true,en:"DEMO price"}});
 assert.equal(r.state.phase,"price_confirm");assert.match(r.message,/Price for Botox/);
 assert.notEqual(r.message,"DEMO price");r=step(r.state,event("1","keypad"),{botox:{approved:true,en:"DEMO price"}});assert.equal(r.message,"DEMO price")
});
