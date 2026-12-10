import test from "node:test";
import assert from "node:assert/strict";
import {DIM,LABELS} from "./oa-dialogue.mjs";
import {WIDTH,semanticText,encode,propose} from "./oa_language_model.mjs";
test("semantic features share treatment slots but preserve full text",()=>{
 assert.equal(semanticText("en","How much is Botox?"),semanticText("en","How much is Xeomin?"));
 assert.notDeepEqual(encode("en","I do not want Botox"),encode("en","I want Botox"));
});
test("all model scores remain proposals with original safety gates",()=>{
 const w=new Float32Array(DIM*WIDTH+WIDTH+WIDTH*LABELS.length+LABELS.length),bias=DIM*WIDTH+WIDTH+WIDTH*LABELS.length;
 for(let i=0;i<LABELS.length;i++)w[bias+i]=LABELS[i]==="price"?10:-10;
 const req=text=>({synthetic:true,lang:"en",text,state:{lastService:null,age:0}});
 const r=propose(w,req("How much is Botox"));assert.equal(r.action,"proposal");assert.equal(r.service,"botox");assert.equal(r.canExecute,false);
 for(const text of ["Not Botox","Botox and Xeomin","Botox 1234567890"])assert.equal(propose(w,req(text)).action,"clarify");
 assert.equal(propose(w,req("I have chest pain")).action,"emergency_handoff");
 assert.equal(propose(w,{...req("Botox"),context:"restricted"}).action,"clarify");
});
