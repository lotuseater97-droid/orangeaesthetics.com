import test from "node:test";import assert from "node:assert/strict";
import {planSmsSegments,joinFixtureSegments} from "../sms-segments.mjs";import {DemoStore} from "../store.mjs";import {FixtureSmsTransport} from "../sms-fixture.mjs";
test("SMS segment planner accounts for GSM extension and Unicode surrogate boundaries",()=>{
 assert.equal(planSmsSegments("a".repeat(160)).segmentCount,1);
 assert.deepEqual(planSmsSegments("a".repeat(161)).segments.map(x=>x.units),[153,8]);
 assert.equal(planSmsSegments("^".repeat(80)).segmentCount,1);
 assert.deepEqual(planSmsSegments("^".repeat(81)).segments.map(x=>x.units),[152,10]);
 const u=planSmsSegments("a".repeat(66)+"😀"+"x".repeat(4));assert.equal(u.encoding,"Unicode UTF-16");assert.deepEqual(u.segments.map(x=>x.units),[66,6]);assert.equal(u.segments.map(x=>x.text).join(""),"a".repeat(66)+"😀"+"x".repeat(4));
 assert.throws(()=>planSmsSegments("\uD800"));assert.throws(()=>planSmsSegments(""));
});
test("complete ordered synthetic multipart assembly preserves event idempotency",()=>{
 const store=new DemoStore();try{
 const sender="+12025550101",t=new FixtureSmsTransport({synthetic:true,store,senders:[sender]});
 const text="x".repeat(161),parts=planSmsSegments(text).segments.map((s,i)=>({index:i+1,total:2,text:s.text}));
 assert.equal(joinFixtureSegments(parts),text);assert.throws(()=>joinFixtureSegments(parts.slice(1)));assert.throws(()=>joinFixtureSegments([...parts].reverse()));
 const event={synthetic:true,providerEventId:"demo-multipart",sender,sequence:1,now:100,parts};
 const r=t.receiveMultipart(event);assert.ok(r.smsMessageId);assert.equal(t.receiveMultipart(event).replayed,true);assert.equal(t.outbox().length,1)
 }finally{store.close()}
});
