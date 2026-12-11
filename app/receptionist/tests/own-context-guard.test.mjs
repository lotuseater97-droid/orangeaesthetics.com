import {test} from "node:test";
import assert from "node:assert/strict";
import {DIM,LABELS} from "../oa-dialogue.mjs";
import {WIDTH} from "../oa_language_model.mjs";
import {selection,proposeContext,competingOrWithdrawn,reportedContext} from "../oa_context_regional_guard.mjs";
const w=new Float32Array(DIM*WIDTH+WIDTH+WIDTH*LABELS.length+LABELS.length);
const forced=w.slice();forced.fill(-20,forced.length-LABELS.length);forced[forced.length-LABELS.length+LABELS.indexOf("price")]=20;
const req={synthetic:true,lang:"en",prior:"what is the fee",text:"Dysport please",context:"price",age:0};
test("exact catalog selections and bounded polite fragments",()=>{assert.equal(selection("en","Dysport please"),"dysport");assert.equal(selection("es","me refiero a depilación láser"),"laser");assert.equal(selection("en","Botox and Dysport"),null);assert.equal(selection("en","not Botox"),null);assert.equal(selection("es","Botox con cirugía"),null)});
test("candidate remains a non-executing price proposal",()=>{const p=proposeContext(w,forced,req);assert.equal(p.action,"proposal");assert.equal(p.service,"dysport");assert.equal(p.canExecute,false);assert.equal(p.requiresPhysicalKeypad,true)});
test("never bypass restricted, stale, reported, negated or ambiguous context",()=>{for(const x of [{context:"restricted"},{context:"service"},{age:1},{prior:"the sign says price"},{prior:"I do not want a price"},{text:"Botox or Dysport"},{text:"Botox 123"},{text:"surgery"}]){const p=proposeContext(w,forced,{...req,...x});assert.notEqual(p.action,"proposal");assert.equal(p.canExecute,false)}});
test("withdrawal and changes never become new proposals",()=>{for(const x of [{prior:"Please withdraw the appointment request"},{prior:"Please disregard my inquiry"},{prior:"I need to reschedule my appointment"},{lang:"es",prior:"Deseo anular la consulta",text:"Botox"},{lang:"es",prior:"Desestime mi solicitud",text:"Botox"}])assert.notEqual(proposeContext(w,forced,{...req,...x}).action,"proposal")});
test("explicit correction names one exact treatment, never an unresolved reference",()=>{assert.equal(selection("es","perdón rellenos"),"fillers");assert.equal(selection("en","actually Xeomin"),"xeomin");for(const t of ["ese tratamiento","quise decir no botox","perdón botox y dysport","mejor cirugía"])assert.equal(selection("es",t),null)});
test("withdrawals and independent competing clauses require clarification",()=>{for(const [lang,t] of [["en","I wish to rescind my appointment request"],["en","Could you give me a quote and arrange an appointment"],["es","Deseo dar marcha atrás con mi solicitud"],["es","Quiero conocer el costo y además pedir una cita"]])assert.equal(competingOrWithdrawn(lang,t),true);for(const [lang,t] of [["en","What is the price of a consultation"],["es","Quisiera saber la tarifa de una visita"]])assert.equal(competingOrWithdrawn(lang,t),false)});
test("clinical and emergency hard handoff precede context",()=>{assert.equal(proposeContext(w,forced,{...req,text:"chest pain"}).action,"emergency_handoff");assert.equal(proposeContext(w,forced,{...req,text:"side effects"}).action,"clinical_handoff")});

test("observed and third-party reports are not requests",()=>{
 for(const [lang,prior] of [["es","Simplemente escuché el importe en la radio"],["es","Mi vecino me contó cuánto cuesta el tratamiento"],["es","Yo solamente observé la tarifa del folleto"],["en","I only noticed the rate on a sign"],["en","My colleague recounted to me the cost"]]){
  assert.equal(reportedContext(lang,prior),true);
  const p=proposeContext(w,forced,{...req,lang,prior,text:"Botox"});assert.notEqual(p.action,"proposal");assert.equal(p.canExecute,false)
 }
 for(const [lang,prior] of [["es","Quisiera conocer el importe de una sesión"],["en","May I learn the cost of a consultation"]])assert.equal(reportedContext(lang,prior),false)
});
test("financial terms in independent competing requests remain ambiguous",()=>{
 for(const prior of ["Quisiera saber los gastos y pedir una cita","Necesito conocer el desembolso y además solicitar una consulta","Quiero saber la cuantía y también reservar un turno"])assert.equal(competingOrWithdrawn("es",prior),true);
 assert.equal(competingOrWithdrawn("es","Quisiera saber el gasto de una visita"),false)
});

test("first-person Spanish reporting does not create a contextual price request",()=>{
 const reports=["Solo relato lo que gastó una compañera","Simplemente narro cómo pagó mi vecino","Yo describo lo que abonó otra persona","Nada más relato que mi amiga pagó una tarifa","Yo solamente narro lo que costó la visita"];
 for(const prior of reports){assert.equal(reportedContext("es",prior),true);const p=proposeContext(w,forced,{...req,lang:"es",prior,text:"Botox"});assert.notEqual(p.action,"proposal");assert.equal(p.canExecute,false);assert.equal(p.requiresPhysicalKeypad,true)}
 for(const prior of ["Quisiera saber cuánto gastaría","Me interesa conocer el importe","Quiero que me expliquen cómo se paga"])assert.equal(reportedContext("es",prior),false)
 assert.equal(proposeContext(w,forced,{...req,lang:"es",prior:"Solo relato lo que gastó una compañera",text:"dificultad para respirar"}).canExecute,false)
});

test("explicit first-person progressive reporting is not a fresh price request",()=>{
 for(const prior of ["I am merely quoting a charge from a leaflet","I am just recounting the amount somebody paid","I'm only reporting the cost I read","We are simply repeating a quoted price","I am describing the fee on my receipt"]){assert.equal(reportedContext("en",prior),true);const p=proposeContext(w,forced,{...req,prior,text:"Botox"});assert.notEqual(p.action,"proposal");assert.equal(p.canExecute,false);assert.equal(p.requiresPhysicalKeypad,true)}
 for(const prior of ["I am requesting a quote","Could you quote a price for a visit","I am interested in knowing what I would pay","I am asking about the cost"])assert.equal(reportedContext("en",prior),false);
 assert.equal(proposeContext(w,forced,{...req,prior:"I am merely quoting a charge from a leaflet",text:"chest pain"}).action,"emergency_handoff")
});

test("Spanish location and session reservation clauses require a new clarification",()=>{
 for(const prior of ["Dígame dónde están y ayúdeme a reservar una sesión","Quiero saber dónde queda y reservar una sesión","Necesito la ubicación y además concertar una sesión","Dígame dónde se encuentran y quiero organizar una visita"]){assert.equal(competingOrWithdrawn("es",prior),true);const p=proposeContext(w,forced,{...req,lang:"es",prior,text:"Botox"});assert.notEqual(p.action,"proposal");assert.equal(p.canExecute,false);assert.equal(p.requiresPhysicalKeypad,true)}
 for(const prior of ["Cuánto cuesta una sesión","Quisiera conocer el precio de una sesión","Me interesa reservar una sesión"])assert.equal(competingOrWithdrawn("es",prior),false);
 assert.equal(proposeContext(w,forced,{...req,lang:"es",prior:"Dígame dónde están y ayúdeme a reservar una sesión",text:"dificultad para respirar"}).action,"emergency_handoff")
});

test("English location and visit clauses require a new clarification",()=>{
 for(const prior of ["I need the location and would also like to request an appointment","Tell me your location and help me book a visit","I need to know where you are and arrange an appointment","Please give me the address and schedule a consultation"]){assert.equal(competingOrWithdrawn("en",prior),true);const p=proposeContext(w,forced,{...req,lang:"en",prior,text:"Botox"});assert.notEqual(p.action,"proposal");assert.equal(p.canExecute,false);assert.equal(p.requiresPhysicalKeypad,true)}
 for(const prior of ["What is your location","I want to request an appointment","How much is a consultation"])assert.equal(competingOrWithdrawn("en",prior),false);
 assert.equal(proposeContext(w,forced,{...req,prior:"I need the location and would also like to request an appointment",text:"chest pain"}).action,"emergency_handoff")
});
