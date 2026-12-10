import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DIM,LABELS,serviceAliases} from "../oa-dialogue.mjs";
import {WIDTH} from "../oa_language_model.mjs";
import {proposeV3,reportedMention} from "../oa_language_v3.mjs";
const fake=(...active)=>{const w=new Float32Array(DIM*WIDTH+WIDTH+WIDTH*LABELS.length+LABELS.length),b=DIM*WIDTH+WIDTH+WIDTH*LABELS.length;for(let i=0;i<LABELS.length;i++)w[b+i]=active.includes(LABELS[i])?10:-10;return w};
const req=(lang,text,state={lastService:null,age:0})=>({synthetic:true,lang,text,state});
test("stable service keys survive source JSON order change",()=>{
 const raw=JSON.parse(readFileSync(new URL("../guided-phrases.json",import.meta.url),"utf8")),expected=serviceAliases(raw);
 for(const l of ["en","es"])raw.selection[l]=Object.fromEntries(Object.entries(raw.selection[l]).reverse());
 assert.deepEqual(serviceAliases(raw),expected);assert.ok(expected.es.iv.includes("suero"));
 delete raw.selection.es.rellenos;assert.throws(()=>serviceAliases(raw))
});
test("confirmed Spanish unrelated sign and generalized reported mentions clarify",()=>{
 const w=fake("hours");
 for(const [lang,text] of [["es","El letrero de la calle dice horario"],["es","Un cartel contiene la palabra horario"],["en","The sign at the library says opening hours"],["en","I read the term hours in a book"]]){
  assert.equal(reportedMention(lang,text),true);const r=proposeV3(w,req(lang,text));
  assert.equal(r.action,"clarify");assert.equal(r.canExecute,false);assert.deepEqual(r.intents,[])
 }
 assert.equal(proposeV3(w,req("es","Cuándo abre la clínica")).action,"proposal");
 assert.equal(proposeV3(w,req("en","When do you open")).action,"proposal")
});
test("handoff and explicit follow-up protections remain intact",()=>{
 const w=fake("price");
 assert.equal(proposeV3(w,req("en","The sign says chest pain")).action,"emergency_handoff");
 assert.equal(proposeV3(w,req("es","Cuánto cuesta ese tratamiento",{lastService:"xeomin",age:1})).service,"xeomin");
 assert.equal(proposeV3(w,req("es","Cuánto cuesta ese tratamiento",{lastService:"xeomin",age:3})).action,"clarify");
 assert.equal(proposeV3(w,req("es","No quiero Botox")).action,"clarify");
 assert.equal(proposeV3(w,{...req("en","Botox"),context:"restricted"}).action,"clarify")
});
