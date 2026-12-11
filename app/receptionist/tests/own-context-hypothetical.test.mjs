import test from "node:test";
import assert from "node:assert/strict";
import {hypotheticalContext,applyHypotheticalGuard} from "../oa_context_hypothetical_guard.mjs";
test("new non-real request types and genuine conditional inquiries",()=>{
 for(const t of ["For a training exercise I might ask for a reservation","It is a fictional consultation","That is not a real booking","Imagine that a customer needs to visit","It is merely a demonstration"])assert.equal(hypotheticalContext("en",t),true,t);
 for(const t of ["Si me atienden mañana cuánto pago","Es una consulta inventada","Durante un ensayo solicitaría una cita","No es una reserva real","Imaginemos que alguien pide una cita"].slice(1))assert.equal(hypotheticalContext("es",t),true,t);
 for(const t of ["If I reserve a visit what would it cost","Could I request a visit tomorrow","Would you tell me the actual cost of a visit"])assert.equal(hypotheticalContext("en",t),false,t);
 for(const t of ["Si reservo una cita cuánto cuesta","Podría solicitar una consulta mañana"])assert.equal(hypotheticalContext("es",t),false,t);
});
test("clarifies only proposals, never interrupts handoff or grants execution",()=>{
 const req={lang:"en",prior:"This is a mock appointment",text:"botox"};
 const proposal={action:"proposal",intents:["service_request"],service:"botox",canExecute:false,requiresPhysicalKeypad:true};
 const result=applyHypotheticalGuard(proposal,req);
 assert.equal(result.action,"clarify");assert.deepEqual(result.intents,[]);assert.equal(result.service,null);assert.equal(result.canExecute,false);assert.equal(result.requiresPhysicalKeypad,true);
 for(const action of ["emergency_handoff","clinical_handoff","human_handoff","clarify"]){const r={...proposal,action};assert.equal(applyHypotheticalGuard(r,req),r)}
});
