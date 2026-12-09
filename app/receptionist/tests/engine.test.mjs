
import assert from "node:assert/strict";
import test from "node:test";
import {fresh,step,fictionalPhone,serviceOf} from "../engine.mjs";
let seq=0;
const e=(text,type="text",extra={})=>({synthetic:true,channel:"call",sessionId:"demo-call",eventId:"demo-"+(++seq),type,text,...extra});
const sms=(text)=>e(text,"text",{channel:"sms"});
const demoCatalog={botox:{approved:true,en:"DEMO ONLY: sample price 12 per unit.",es:"SOLO DEMO: precio de ejemplo 12 por unidad."}};
test("approved quote and withheld price",()=>{assert.match(step(fresh(),e("How much does Botox cost?"),demoCatalog).message,/sample price/);assert.match(step(fresh(),e("How much does Dysport cost?"),demoCatalog).message,/not available/);assert.match(step(fresh(),e("price botox"),{botox:{approved:false,en:"leak"}}).message,/not available/)});
test("callback requires number and explicit confirmation",()=>{let r=step(fresh(),e("5","keypad"));assert.equal(r.state.phase,"number");r=step(r.state,e("2025550101","keypad"));assert.equal(r.request,null);assert.equal(r.state.phase,"confirm");r=step(r.state,e("1","keypad"));assert.equal(r.action,"create_request");assert.deepEqual(r.request,{kind:"callback",service:null,phone:"+12025550101",lang:"en",source:"call",status:"NEW",synthetic:true})});
test("service request by speech",()=>{let r=step(fresh(),e("request Botox appointment","speech",{confidence:.9}));assert.equal(r.state.service,"botox");r=step(r.state,e("2025550102","keypad"));r=step(r.state,e("yes","speech",{confidence:.9}));assert.equal(r.request,null);r=step(r.state,e("1","keypad"));assert.equal(r.request.service,"botox");assert.equal(r.request.status,"NEW")});
test("low confidence refuses request",()=>{const r=step(fresh(),e("book Botox","speech",{confidence:.2}));assert.equal(r.request,null);assert.equal(r.state.phase,"menu")});
test("Spanish pricing and request",()=>{let r=step(fresh(),e("Español"));assert.equal(r.state.lang,"es");assert.match(step(r.state,e("cuánto cuesta botox"),demoCatalog).message,/SOLO DEMO/);r=step(r.state,e("solicitud de cita"));r=step(r.state,e("microagujas"));r=step(r.state,e("2025550103"));r=step(r.state,e("sí"));assert.equal(r.request.lang,"es");assert.equal(r.request.service,"microneedling")});
test("STOP persists and START reenables",()=>{let r=step(fresh(),sms("STOP"));assert.equal(r.action,"opt_out");r=step(r.state,sms("Botox"));assert.equal(r.action,"suppressed");assert.equal(r.message,null);r=step(r.state,sms("HELP"));assert.equal(r.action,"help");assert.equal(r.state.stopped,true);r=step(r.state,sms("START"));assert.equal(r.state.stopped,false)});
test("clinical, emergency, human and cancellation routing",()=>{for(const [input,action] of [["chest pain","emergency"],["side effects of Botox","clinical_handoff"],["0","handoff"],["cancel appointment","handoff"]])assert.equal(step(fresh(),e(input)).action,action)});
test("ambiguous service and invalid contact rejected",()=>{assert.equal(serviceOf("botox and dysport"),null);assert.equal(fictionalPhone("7142222222"),null);assert.equal(fictionalPhone("+1 (202) 555-0101"),"+12025550101");assert.equal(fictionalPhone("my number 2025550101"),null)});
test("repeated unknown leads to handoff",()=>{let r={state:fresh()};for(let i=0;i<3;i++)r=step(r.state,e("blarg"));assert.equal(r.action,"handoff")});
test("synthetic guard and no unsupported events",()=>{assert.throws(()=>step(fresh(),{...e("hello"),synthetic:false}));assert.throws(()=>step(fresh(),{...e("hello"),sessionId:"customer"}));assert.throws(()=>step(fresh(),e("hello","speech")));assert.throws(()=>step(fresh(),e("x".repeat(257))))});
test("correction and hangup don't create requests",()=>{let r=step(fresh(),e("callback"));r=step(r.state,e("2025550101"));r=step(r.state,e("no"));assert.equal(r.state.phase,"number");r=step(r.state,e("","hangup"));assert.equal(r.request,null);assert.equal(r.action,"end")});

test("call confirmation reads digits individually in both languages, repeat retains full readback and no request",()=>{
 for(const lang of ["en","es"]){let r=step(fresh(lang),e("5","keypad"));r=step(r.state,e("2025550101","keypad"));const first=r.message;
 assert.match(first,lang==="en"?/two, zero, two, five, five, five, zero, one, zero, one/:/dos, cero, dos, cinco, cinco, cinco, cero, uno, cero, uno/);
 r=step(r.state,e("repeat"));assert.equal(r.message,first);assert.equal(r.request,null);r=step(r.state,e("1","speech",{confidence:.99}));assert.equal(r.request,null);
 assert.equal(step(r.state,e("1","keypad")).request.phone,"+12025550101")}
});
