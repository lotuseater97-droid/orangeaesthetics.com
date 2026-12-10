import test from "node:test";
import assert from "node:assert/strict";
import {DIM,LABELS} from "../oa-dialogue.mjs";
import {WIDTH} from "../oa_language_model.mjs";
import {proposeV4,reportV4} from "../oa_language_v4.mjs";
const fake=(...active)=>{const w=new Float32Array(DIM*WIDTH+WIDTH+WIDTH*LABELS.length+LABELS.length),b=DIM*WIDTH+WIDTH+WIDTH*LABELS.length;for(let i=0;i<LABELS.length;i++)w[b+i]=active.includes(LABELS[i])?10:-10;return w};
const req=(lang,text,state={lastService:null,age:0})=>({synthetic:true,lang,text,state});
test("known English false proposal and unfamiliar report subjects reject even under forced high confidence",()=>{
 for(const [lang,text] of [["en","The museum placard reads street address"],["en","Our stage narrator recited street address"],["en","I copied street address"],["es","La placa del museo dice dirección"],["es","Mi compañero escribió dirección"],["es","Yo copié dirección"]]){
  assert.equal(reportV4(lang,text),true,text);const r=proposeV4(fake("location"),req(lang,text));assert.equal(r.action,"clarify",text);assert.deepEqual(r.intents,[]);assert.equal(r.service,null);assert.equal(r.canExecute,false);assert.equal(r.requiresPhysicalKeypad,true)
 }
});
test("genuine requests, exact treatment, context expiry and escalation remain protected",()=>{
 for(const [lang,text] of [["en","Could you give me the street address"],["es","Me puede dar la dirección"]]){
  assert.equal(reportV4(lang,text),false);assert.equal(proposeV4(fake("location"),req(lang,text)).action,"proposal")
 }
 assert.equal(proposeV4(fake("price"),req("en","What is the charge for Xeomin")).service,"xeomin");
 assert.equal(proposeV4(fake("price"),req("es","Cuánto cuesta ese tratamiento",{lastService:"dysport",age:1})).service,"dysport");
 assert.equal(proposeV4(fake("price"),req("es","Cuánto cuesta ese tratamiento",{lastService:"dysport",age:3})).action,"clarify");
 assert.equal(proposeV4(fake("location"),req("en","The actor said chest pain")).action,"emergency_handoff");
 assert.equal(proposeV4(fake("price"),{...req("en","Botox"),context:"restricted"}).action,"clarify");
});
