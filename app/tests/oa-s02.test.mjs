import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createMemberBenefitsHandler} from '../lib/member-benefits-handler.mjs';
test('catalog records only proposed rollover, no enforceable policy',()=>{
 const c=JSON.parse(readFileSync(new URL('../catalog.json',import.meta.url),'utf8'));
 for(const p of c.memberships){assert.equal(p.rollover_days,null);assert.equal(p.proposed_rollover_days,90);assert.equal(p.expiration_approved,false);}
});
test('legacy benefits HTTP preserves retained balance',async()=>{
 const id='00000000-0000-4000-8000-000000000001',row={id,sku:'test_item',granted_quantity:5,redeemed_quantity:2,expires_at:'2000-01-01T00:00:00Z'};
 const handle=createMemberBenefitsHandler({enabled:true,verifySession:async()=>({id,active:true}),query:async()=>({rows:[row]})});
 const res=await handle({method:'GET'}),benefit=JSON.parse(res.body).benefits[0];
 assert.equal(res.status,200);assert.equal(benefit.remaining,3);assert.equal(benefit.expired,false);assert.equal(benefit.expiryPassed,true);
});
