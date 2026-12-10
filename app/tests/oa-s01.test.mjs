import test from 'node:test';
import assert from 'node:assert/strict';
import {availableCredits} from '../lib/ledger.mjs';
import {chooseEligibleGrant} from '../lib/grant-selection.mjs';
import {projectBenefits,chooseOldestAvailableGrant} from '../lib/benefit-history.mjs';
const at='2026-12-10T00:00:00Z',g={id:'old',member_id:'m',subscription_id:'s',quantity:3,status:'paid',valid_from:'2026-09-01',expires_at:at,expiry_class:'membership_promotional'},s={id:'s',member_id:'m',state:'active',payment_verified:true,period_start:'2026-12-01',period_end:'2027-01-01'};
const select=(grants,now,other={})=>chooseEligibleGrant({grants,now,memberId:'m',subscriptions:[s],redemptions:[],...other});
test('before at and after proposed date no forfeiture absent explicit review',()=>{
 for(const now of ['2026-12-09T23:59:59Z',at,'2026-12-10T00:00:01Z']){
  assert.equal(availableCredits([g],[],now),3);
  assert.equal(select([g],now),'old');
  assert.equal(projectBenefits({grants:[g],now})[0].remaining,3);
 }
});
test('hypothetical promotional expiry cannot expire purchased or unclassified value',()=>{
 for(const row of [{...g,order_item_id:'paid-order'},{...g,protected_paid_value:true},{...g,expiry_class:undefined},{...g,source:'order'}]){
  assert.equal(availableCredits([row],[],at,{expirationApproved:true}),3);
  assert.equal(select([row],at,{expirationApproved:true}),'old');
 }
 assert.equal(availableCredits([g],[],at,{expirationApproved:true}),0);
 assert.equal(projectBenefits({grants:[g],now:at,expirationApproved:true})[0].remaining,3);
 assert.equal(select([g],at,{expirationApproved:true}),null);
});
test('FIFO oldest issuance first, nullable expiry, paid scope and quantities',()=>{
 const newer={...g,id:'new',valid_from:'2026-10-01',expires_at:'2026-11-01'},older={...g,expires_at:null};
 assert.equal(select([newer,older],at),'old');
 assert.equal(chooseOldestAvailableGrant(projectBenefits({grants:[newer,older],now:at})),'old');
 const r={id:'r',grant_id:'old',status:'confirmed',quantity:3};
 assert.equal(select([older],at,{redemptions:[r]}),null);
 assert.equal(availableCredits([older],[r],at),0);
 assert.equal(availableCredits([older],[r],at,{adjustments:[{grant_id:'old',kind:'reverse_redemption',redemption_id:'r',approved:true}]}),3);
 assert.equal(select([older],at,{redemptions:[r],reversals:[{redemption_id:'r',approved:true}]}),'old');
 assert.equal(select([{...older,member_id:'other'}],at),null);
 assert.equal(select([older],at,{subscriptions:[{...s,payment_verified:false}]}),null);
 assert.equal(availableCredits([{...older,status:'refunded'}],[],at),0);
});
