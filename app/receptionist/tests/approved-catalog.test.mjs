import test from "node:test";import assert from "node:assert/strict";import {ApprovedCatalog} from "../approved-catalog.mjs";import {DemoStore} from "../store.mjs";import {FixtureSmsTransport} from "../sms-fixture.mjs";import {startPreview} from "../local-preview.mjs";
const make=(version=1,amountCents=1200,validFrom=100,expiresAt=200)=>({synthetic:true,approved:true,approvedBy:"demo-staff-manager",version,validFrom,expiresAt,services:[{key:"botox",info:{en:"Example only",es:"Solo ejemplo"},price:{amountCents,currency:"USD",unit:"unit"}},{key:"fillers",info:{en:"Consultation example",es:"Ejemplo de consulta"},price:null}]});
test("catalog validates immutable bilingual service content, version, time, price unit and currency",()=>{const src=make();const c=new ApprovedCatalog({synthetic:true,snapshot:src});src.services[0].price.amountCents=99999;assert.match(c.view(100).prices.botox.en,/USD 12.00 per unit/);assert.match(c.view(100).prices.botox.es,/USD 12.00 por unidad/);assert.equal(c.view(99).version,null);assert.equal(c.view(200).status,"expired");assert.throws(()=>c.publish(make()),/increase/);
 for(const change of [{approved:false},{synthetic:false},{approvedBy:"real"},{expiresAt:100},{services:[{...make().services[0],info:{en:"Only English"}}]},{services:[{...make().services[0],price:{amountCents:12,currency:"EUR",unit:"unit"}}]},{services:[{...make().services[0],price:{amountCents:12,currency:"USD",unit:"unknown"}}]}])assert.throws(()=>c.publish({...make(2),...change}));
});
function event(text,type="text",n=1,session="demo-call"){return {synthetic:true,channel:"call",sessionId:session,eventId:"demo-"+n,type,text,...(type==="speech"?{confidence:.95}:{})}}
test("approved service list and withheld price are versioned, bilingual, fail closed after expiry",()=>{const c=new ApprovedCatalog({synthetic:true,snapshot:make()}),s=new DemoStore(":memory:",c);try{
 let r=s.handle(event("services","text",1),100);assert.match(r.message,/Botox: Example only/);assert.equal(r.contentVersion,1);assert.doesNotMatch(r.message,/Dysport/);
 r=s.handle(event("price fillers","text",2),101);assert.match(r.message,/not available/);assert.equal(r.contentVersion,undefined);
 r=s.handle(event("espanol","text",3),102);r=s.handle(event("servicios","text",4),103);assert.match(r.message,/Solo ejemplo/);assert.equal(r.contentVersion,1);
 r=s.handle(event("precio botox","text",5),200);assert.match(r.message,/No hay un precio/);assert.equal(r.contentVersion,undefined)
 }finally{s.close()}});
test("spoken price readback is invalidated if content changes before keypad confirmation",()=>{const c=new ApprovedCatalog({synthetic:true,snapshot:make()}),s=new DemoStore(":memory:",c);try{
 let r=s.handle(event("price botox","speech",1),100);assert.equal(r.phase,"price_confirm");assert.doesNotMatch(r.message,/USD/);
 c.publish(make(2,1800,101,300));r=s.handle(event("1","keypad",2),102);assert.match(r.message,/not available/);assert.equal(r.contentVersion,undefined);
 r=s.handle(event("price botox","speech",3),103);assert.equal(r.phase,"price_confirm");r=s.handle(event("1","keypad",4),104);assert.match(r.message,/USD 18.00/);assert.equal(r.contentVersion,2)
 }finally{s.close()}});
test("queued approved SMS content is canceled if changed or expired before simulated delivery",()=>{const c=new ApprovedCatalog({synthetic:true,snapshot:make()}),s=new DemoStore(":memory:",c),sender="+12025550101",t=new FixtureSmsTransport({synthetic:true,store:s,senders:[sender]});try{
 const send=(seq,text,now)=>t.receive({synthetic:true,sender,providerEventId:"demo-"+seq,sequence:seq,text,now});
 const first=send(1,"price botox",100);assert.equal(first.contentVersion,1);assert.equal(t.outbox()[0].content_version,1);
 c.publish(make(2,1800,101,300));assert.equal(t.dashboard(102).outbox[0].contentStale,true);
 const receipt=(id,n,now)=>t.delivery({synthetic:true,messageId:id,receiptId:"demo-rec-"+n,success:true,now});
 assert.equal(receipt(first.smsMessageId,1,102).status,"SIMULATED_CANCELED");
 const fresh=send(2,"price botox",103);assert.equal(receipt(fresh.smsMessageId,2,104).status,"SIMULATED_DELIVERED");
 const info=send(3,"services",105);assert.equal(receipt(info.smsMessageId,3,300).status,"SIMULATED_CANCELED");
 const neutral=send(4,"callback",301);assert.equal(receipt(neutral.smsMessageId,4,302).status,"SIMULATED_DELIVERED");
 }finally{s.close()}});
test("catalog dashboard status and synthetic quotes share the approved version",async()=>{const d=await startPreview();try{const headers={"x-demo-token":d.token,"Content-Type":"application/json",Origin:d.url};
 const info=await(await fetch(d.url+"/api/catalog-status",{headers})).json();assert.equal(info.version,1);assert.equal(info.priceCount,1);
 const r=await(await fetch(d.url+"/api/sms/inbound",{method:"POST",headers,body:JSON.stringify({synthetic:true,sender:"+12025550101",sequence:1,providerEventId:"demo-catalog",text:"price botox"})})).json();assert.equal(r.contentVersion,info.version);assert.match(r.message,/DEMO ONLY/);
 }finally{await d.close()}});

test("catalog-backed selection prompts cannot be delivered after expiry or repeated from a stale readback",()=>{const c=new ApprovedCatalog({synthetic:true,snapshot:make()}),s=new DemoStore(":memory:",c),sender="+12025550101",t=new FixtureSmsTransport({synthetic:true,store:s,senders:[sender]});try{
 const incoming=t.receive({synthetic:true,sender,providerEventId:"demo-select",sequence:1,text:"pricing",now:100});assert.equal(incoming.contentVersion,1);assert.equal(incoming.phase,"price");
 const stale=t.delivery({synthetic:true,messageId:incoming.smsMessageId,receiptId:"demo-stale",success:true,now:200});assert.equal(stale.status,"SIMULATED_CANCELED");
 const next=t.receive({synthetic:true,sender,providerEventId:"demo-next",sequence:2,text:"repeat",now:201});assert.equal(next.phase,"menu");assert.match(next.message,/not available/);assert.equal(next.contentVersion,undefined);
 const pending=s.handle(event("price botox","speech",1,"demo-other"),150);assert.equal(pending.phase,"price_confirm");
 const r=s.handle(event("repeat","speech",2,"demo-other"),201);assert.equal(r.phase,"menu");assert.match(r.message,/not available/);assert.doesNotMatch(r.message,/USD/)
 }finally{s.close()}});
