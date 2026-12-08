
import test from "node:test";import assert from "node:assert/strict";
import {DemoStore} from "../store.mjs";
test("stable SMS contact opt-out survives conversation rotation; another contact unaffected",()=>{const s=new DemoStore();let n=0;const event=(session,text,contact="demo-contact-a")=>({synthetic:true,channel:"sms",sessionId:"demo-"+session,contactId:contact,eventId:"demo-"+(++n),type:"text",text});try{
 assert.equal(s.handle(event("one","STOP")).action,"opt_out");
 assert.equal(s.handle(event("two","callback")).action,"suppressed");
 assert.notEqual(s.handle(event("three","callback","demo-contact-b")).action,"suppressed");
 assert.equal(s.handle(event("four","START")).action,"opt_in");
 assert.notEqual(s.handle(event("five","callback")).action,"suppressed");
 assert.throws(()=>s.handle(event("six","callback","real-contact")));
}finally{s.close()}});
