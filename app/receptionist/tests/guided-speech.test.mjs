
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

test("spoken options are exact, bilingual, context-bound and preserve confidence",()=>{
 for(const [lang,word] of [["en","option three"],["es","opción tres"]]){
  assert.equal(guidedText(speech(word),lang,"menu"),"3");assert.equal(guidedText(speech(word),lang,"price"),"3");
  assert.equal(guidedText(speech(word),lang,"restricted"),"");assert.equal(guidedText(speech(word,.64),lang,"price"),"");
 }
 assert.equal(guidedText(speech("nine"),"en","menu"),"");assert.equal(guidedText(speech("nine"),"en","service"),"9");
 assert.equal(guidedText(speech("one or two"),"en","price"),"");
});
test("engine never treats spoken selection as keypad confirmation or a contact number",()=>{
 const e=(text,type="speech")=>({synthetic:true,channel:"call",sessionId:"demo-digit",eventId:"demo-1",type,text,confidence:.95});
 const catalog={xeomin:{approved:true,en:"DEMO Xeomin quote"}};
 let r=step(fresh(),e("2"));assert.equal(r.state.phase,"price");
 r=step(r.state,e("3"),catalog);assert.equal(r.state.phase,"price_confirm");assert.equal(r.state.service,"xeomin");assert.doesNotMatch(r.message,/DEMO Xeomin quote/);
 const no=step(r.state,e("1"),catalog);assert.equal(no.state.phase,"price_confirm");assert.equal(no.request,null);assert.doesNotMatch(no.message,/DEMO Xeomin quote/);
 assert.equal(step(no.state,e("1","keypad"),catalog).message,"DEMO Xeomin quote");
 r=step(fresh(),e("4"));r=step(r.state,e("3"));assert.equal(r.state.service,"xeomin");
 assert.equal(step(r.state,e("2025550101")).state.phase,"number");
 r=step(r.state,e("2025550101","keypad"));assert.equal(r.state.phase,"confirm");assert.equal(step(r.state,e("1")).request,null);
 assert.equal(step(r.state,e("1","keypad")).request.service,"xeomin");
});

test("announced visit-request phrase is recognized exactly in both menu languages",()=>{
 for(const [lang,phrase] of [["en","request a visit"],["es","solicitar cita"]]){
  const text=guidedText(speech(phrase),lang,"menu");
  assert.ok(text);
  const r=step(fresh(lang),{synthetic:true,channel:"call",sessionId:"demo-advertised",eventId:"demo-1",type:"speech",text,confidence:.95});
  assert.equal(r.state.phase,"service");assert.equal(r.request,null);
  for(const wrong of [phrase+" tomorrow",phrase+" or callback",lang==="en"?"do not "+phrase:"no "+phrase,lang==="en"?"request a":"solicitud de"]){
   assert.equal(guidedText(speech(wrong),lang,"menu"),"")
  }
  assert.equal(guidedText(speech(phrase,.64),lang,"menu"),"");assert.equal(guidedText(speech(phrase),lang,"restricted"),"");
 }
});
test("spoken language changes are main-menu-only and cannot reset an in-progress request or quote",()=>{
 const event=(text,type="speech")=>({synthetic:true,channel:"call",sessionId:"demo-lang",eventId:"demo-1",type,text,confidence:.95});
 for(const [lang,words] of [["en",["English","Spanish"]],["es",["inglés","español"]]]){
  for(const word of words){
   const canonical=guidedText(speech(word),lang,"menu");
   assert.ok(canonical,word);
   for(const phase of ["price","service","restricted"])assert.equal(guidedText(speech(word),lang,phase),"");
   const catalog={botox:{approved:true,en:"DEMO quote",es:"PRECIO DEMO"}};
   for(const digit of ["2","4","5"]){
    let r=step(fresh(lang),event(digit,"keypad"),catalog);
    const original=r.state;
    const rejected=step(original,event(canonical),catalog);
    assert.equal(rejected.state.phase,original.phase);assert.equal(rejected.state.lang,lang);
    assert.equal(rejected.state.service,original.service);assert.equal(rejected.request,null);
    assert.equal(rejected.state.retries,original.retries+1);
   }
   let r=step(fresh(lang),event("2","keypad"),catalog);
   r=step(r.state,event("1"),catalog);
   assert.equal(r.state.phase,"price_confirm");
   const rejected=step(r.state,event(canonical),catalog);
   assert.equal(rejected.state.phase,"price_confirm");assert.equal(rejected.state.service,"botox");assert.equal(rejected.request,null);
   assert.doesNotMatch(rejected.message,/DEMO quote|PRECIO DEMO/);
   r=step(fresh(lang),event("4","keypad"),catalog);
   r=step(r.state,event("1","keypad"),catalog);
   r=step(r.state,event("2025550101","keypad"),catalog);
   assert.equal(r.state.phase,"confirm");
   const pending=step(r.state,event(canonical),catalog);
   assert.equal(pending.state.phase,"confirm");assert.equal(r.state.phone,"+12025550101");assert.equal(pending.state.phone,r.state.phone);assert.equal(pending.state.service,"botox");assert.equal(pending.request,null);
   assert.equal(step(pending.state,event("1","keypad"),catalog).request.service,"botox");
  }
  assert.equal(step(fresh(lang),event("9","keypad")).state.lang,lang==="en"?"es":"en");
 }
});
