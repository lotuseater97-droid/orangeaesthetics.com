import test from "node:test";import assert from "node:assert/strict";import {mkdtempSync,rmSync,writeFileSync} from "node:fs";import {tmpdir} from "node:os";import {join} from "node:path";
import {openSyntheticStore} from "../local-state.mjs";import {demoSnapshot} from "../approved-catalog.mjs";import {FixtureSmsTransport} from "../sms-fixture.mjs";import {importSyntheticCatalog} from "../catalog-sync.mjs";
const sender="+12025550101";
test("approved snapshot import persists across connections and cancels stale queue and readback atomically",()=>{
 const root=mkdtempSync(join(tmpdir(),"oa-catalog-sync-")),dir=join(root,"workspace"),file=join(root,"catalog.json");let first,second;
 try{
 first=openSyntheticStore({synthetic:true,stateDir:dir,now:100});const t=new FixtureSmsTransport({synthetic:true,store:first.store,senders:[sender]});
 const send=(sequence,text,now)=>t.receive({synthetic:true,sender,sequence,text,now,providerEventId:"demo-"+sequence});
 const quote=send(1,"price botox",101);assert.match(quote.message,/USD 12.00/);
 const neutral=send(2,"callback",102);const e=(text,type,n)=>({synthetic:true,channel:"call",sessionId:"demo-readback",eventId:"demo-call-"+n,type,text,...(type==="speech"?{confidence:.95}:{})});
 assert.equal(first.store.handle(e("price botox","speech",1),103).phase,"price_confirm");
 const snapshot=demoSnapshot(104);snapshot.version=2;snapshot.services[0].price.amountCents=1800;writeFileSync(file,JSON.stringify(snapshot));
 const published=importSyntheticCatalog({synthetic:true,stateDir:dir,snapshotPath:file,now:104});assert.equal(published.version,2);assert.equal(published.canceled,1);
 assert.equal(importSyntheticCatalog({synthetic:true,stateDir:dir,snapshotPath:file,now:104}).replayed,true);
 assert.equal(first.catalog.status(105).version,2);assert.equal(t.outbox().find(x=>x.id===quote.smsMessageId).status,"SIMULATED_CANCELED");assert.equal(t.outbox().find(x=>x.id===neutral.smsMessageId).status,"SIMULATED_PENDING");
 const replay=send(1,"price botox",105);assert.equal(replay.replayed,true);assert.equal(replay.message,null);assert.equal(replay.smsMessageId,quote.smsMessageId);assert.equal(replay.contentStale,true);
 assert.match(first.store.handle(e("1","keypad",2),106).message,/not available/);
 second=openSyntheticStore({synthetic:true,stateDir:dir,now:107});assert.match(second.catalog.view(107).prices.botox.en,/USD 18.00/);
 snapshot.services[0].price.amountCents=1;writeFileSync(file,JSON.stringify(snapshot));assert.throws(()=>importSyntheticCatalog({synthetic:true,stateDir:dir,snapshotPath:file,now:108}),/version must increase/);
 assert.match(second.catalog.view(109).prices.botox.en,/USD 18.00/);
 }finally{second?.store.close();first?.store.close();rmSync(root,{recursive:true,force:true})}
});
test("invalid or stale import fails without replacing existing approved content",()=>{
 const root=mkdtempSync(join(tmpdir(),"oa-catalog-sync-")),dir=join(root,"workspace"),file=join(root,"catalog.json");let opened;
 try{opened=openSyntheticStore({synthetic:true,stateDir:dir,now:100});const base=demoSnapshot(100);
 for(const invalid of [{...base,version:2,approved:false},{...base,version:2,expiresAt:101},{...base,version:2,validFrom:500},{...base,version:2,approvedBy:"unauthorized"}]){writeFileSync(file,JSON.stringify(invalid));assert.throws(()=>importSyntheticCatalog({synthetic:true,stateDir:dir,snapshotPath:file,now:200}))}
 assert.equal(opened.catalog.status(200).version,1);
 }finally{opened?.store.close();rmSync(root,{recursive:true,force:true})}
});
