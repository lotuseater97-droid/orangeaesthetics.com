
import test from "node:test";
import assert from "node:assert/strict";
import {DemoStore} from "../store.mjs";
import {mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
const e=(id,text,extra={})=>({synthetic:true,channel:"call",sessionId:"demo-session",eventId:"demo-"+id,type:"text",text,...extra});
test("atomic request/outbox and durable event replay across restart",()=>{const dir=mkdtempSync(join(tmpdir(),"oa-demo-"));const path=join(dir,"demo.db");let s=new DemoStore(path);try{s.handle(e(1,"callback"),1);s.handle(e(2,"2025550101"),2);const r=s.handle(e(3,"yes"),3);assert.ok(r.requestId);assert.equal(s.inbox().length,1);assert.equal(s.inbox()[0].notification,"SIMULATED_PENDING");s.close();s=new DemoStore(path);assert.equal(s.handle(e(3,"yes"),4).requestId,r.requestId);assert.equal(s.inbox().length,1);assert.throws(()=>s.handle(e(3,"no"),4),/conflict/);assert.equal(s.inbox().length,1)}finally{s.close();rmSync(dir,{recursive:true,force:true})}});
test("failed outbox insertion rolls back request and session",()=>{const s=new DemoStore();try{s.handle(e(1,"callback"),1);s.handle(e(2,"2025550101"),2);s.db.exec("CREATE TRIGGER deny_outbox BEFORE INSERT ON outbox BEGIN SELECT RAISE(ABORT,'fixture failure'); END");assert.throws(()=>s.handle(e(3,"yes"),3));assert.equal(s.inbox().length,0);assert.equal(s.db.prepare("SELECT count(*) AS n FROM requests").get().n,0);s.db.exec("DROP TRIGGER deny_outbox");assert.ok(s.handle(e(3,"yes"),3).requestId)}finally{s.close()}});
test("expired sessions do not confirm old requests and opt-out survives expiry",()=>{const s=new DemoStore();try{s.handle(e(1,"callback"),1);s.handle(e(2,"2025550101"),2);assert.equal(s.handle(e(3,"yes"),900003).requestId,null);s.handle(e(4,"STOP",{channel:"sms"}),1);assert.equal(s.handle(e(5,"botox",{channel:"sms"}),900002).action,"suppressed");assert.equal(s.inbox().length,0)}finally{s.close()}});
test("channel isolation and distinct legitimate repeat requests",()=>{const s=new DemoStore();try{for(const channel of ["sms","call"]){s.handle(e(1,"callback",{channel}),1);s.handle(e(2,"2025550101",{channel}),2);s.handle(e(3,"yes",{channel}),3)}assert.equal(s.inbox().length,2)}finally{s.close()}});
