import test from 'node:test';
import assert from 'node:assert/strict';
import {exactMemberOrderLines,exactMemberOrderAllocation} from '../lib/hosted-member-order-evidence.mjs';
const u=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const sku='neocutis_neo_cleanse_gentle_125ml';
const cart={revision:1,items:[[sku,2],['iv_basic_hydration',1],['membership_wellness',1]]};
const row=(n,service_code,quantity,unit_price_cents)=>({id:u(n),service_code,description:'Invented review',quantity,unit_price_cents,total_cents:quantity*unit_price_cents});
const rows=[row(1,sku,2,4000),row(2,'iv_basic_hydration',1,5000),row(3,'membership_wellness',1,9900)];
const receipts=[{payment_id:u(4),amount_cents:10000},{payment_id:u(5),amount_cents:12900}];
const allocations=[[u(4),u(1),8000],[u(4),u(2),2000],[u(5),u(2),3000],[u(5),u(3),9900]];
test('registered mixed cart retains exact integer-cent invoice lines and all receipt allocations',()=>{
 const lines=exactMemberOrderLines(cart,rows,22900);
 assert.deepEqual(lines.map(x=>[x.kind,x.total_cents]),[['retail',8000],['iv',5000],['membership',9900]]);
 const a=exactMemberOrderAllocation(lines,receipts,allocations);
 assert.equal(a.reduce((n,x)=>n+x.amount_cents,0),22900);
 assert.deepEqual(a,exactMemberOrderAllocation(lines,receipts,[...allocations].reverse()));
});
test('registered mixed settlement denies stale, changed, membership-only or duplicated line evidence',()=>{
 for(const [c,r,total] of [[cart,rows.slice(1),22900],[cart,[rows[0],rows[0],rows[2]],25900],[cart,[rows[0],{...rows[1],id:rows[0].id},rows[2]],22900],[cart,[rows[0],{...rows[1],unit_price_cents:4999,total_cents:4999},rows[2]],22899],[cart,rows,22901],[{revision:1,items:[['membership_wellness',1]]},[rows[2]],9900]])assert.throws(()=>exactMemberOrderLines(c,r,total),{code:'CONFLICT'});
});
test('registered mixed settlement denies missing, cross-source, duplicate, zero or imbalanced allocation',()=>{
 const lines=exactMemberOrderLines(cart,rows,22900);
 for(const a of [allocations.slice(1),[...allocations,[u(4),u(1),1]],[[u(9),u(1),8000],...allocations.slice(1)],[[u(4),u(9),8000],...allocations.slice(1)],[[u(4),u(1),0],...allocations.slice(1)],[[u(4),u(1),8001],...allocations.slice(1)],[[u(4),u(1),7999],...allocations.slice(1)],[[u(4),u(1),8000],[u(5),u(2),5000],[u(5),u(3),9900]]])assert.throws(()=>exactMemberOrderAllocation(lines,receipts,a));
});
