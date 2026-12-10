import test from "node:test";
import assert from "node:assert/strict";
import {DIM,LABELS,exportModel,loadModel,planTurn,explicitServices} from "./oa-dialogue.mjs";
function forced(...labels){
 const w=new Float32Array(DIM*LABELS.length),b=new Float32Array(LABELS.length).fill(-10);
 for(const k of labels)b[LABELS.indexOf(k)]=10;
 return loadModel(exportModel(w,b,{}))
}
const req=(text,lang="en",state={lastService:null,age:0},context="menu")=>({synthetic:true,lang,text,state,context});
test("model identity and bounded model weights",()=>{
 const w=new Float32Array(DIM*LABELS.length),b=new Float32Array(LABELS.length);
 const bundle=exportModel(w,b,{});
 assert.equal(loadModel(bundle).weights.length,w.length);
 assert.throws(()=>loadModel({...bundle,weightsSha256:"0".repeat(64)}));
 assert.throws(()=>loadModel({...bundle,dimension:3}));
});
test("two intents, exact approved entity, no execution authority",()=>{
 const r=planTurn(forced("price","callback"),req("What does Botox cost and can someone call me"));
 assert.equal(r.action,"proposal");assert.deepEqual(r.intents,["price","callback"]);assert.equal(r.service,"botox");
 assert.equal(r.canExecute,false);assert.equal(r.requiresPhysicalKeypad,true);
 assert.deepEqual(r.nextState,{lastService:"botox",age:0});
});
test("follow-up service context is explicit and expires",()=>{
 const m=forced("price");
 assert.equal(planTurn(m,req("How much is that treatment","en",{lastService:"xeomin",age:1})).service,"xeomin");
 assert.equal(planTurn(m,req("How much is that treatment","en",{lastService:"xeomin",age:3})).action,"clarify");
 assert.equal(planTurn(m,req("How much","en",{lastService:"xeomin",age:0})).action,"clarify");
 assert.equal(planTurn(m,req("Cuánto cuesta ese tratamiento","es",{lastService:"iv",age:1})).service,"iv");
});
test("ambiguous, negated, unknown and restricted requests cannot execute",()=>{
 const m=forced("price");
 for(const s of ["Not Botox","Botox or Xeomin","Botox and Xeomin","Botox 2025550101"])assert.equal(planTurn(m,req(s)).action,"clarify");
 assert.equal(planTurn(m,req("Botox","en",{lastService:null,age:0},"restricted")).action,"clarify");
 assert.equal(planTurn(forced("price","unknown"),req("Botox")).action,"clarify");
 assert.equal(planTurn(m,req("No quiero Botox","es")).action,"clarify");
});
test("emergency and clinical escalation override proposals",()=>{
 const m=forced("price","callback");
 assert.equal(planTurn(m,req("I have chest pain and want Botox")).action,"emergency_handoff");
 assert.equal(planTurn(m,req("No puedo respirar","es")).action,"emergency_handoff");
 assert.equal(planTurn(m,req("What are the side effects of Botox")).action,"clinical_handoff");
});
test("approved service aliases use exact word boundaries",()=>{
 assert.deepEqual(explicitServices("en","NAD plus and laser hair removal"),["laser","nad"]);
 assert.deepEqual(explicitServices("es","rellenos dérmicos"),["fillers"]);
 assert.deepEqual(explicitServices("en","nadine"),[]);
});
