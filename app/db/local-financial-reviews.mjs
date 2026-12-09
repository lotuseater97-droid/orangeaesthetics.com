// Disposable owner bookkeeping reviews. No real revenue policy, merchant transport, or clinical actions.
import {isDisposablePostgres} from './local-postgres-fixture.mjs';
import {createPostgresTransactionRunner} from '../lib/postgres-transaction-runner.mjs';
import {BusinessError} from '../lib/business-api.mjs';
import {syntheticIds as ids} from '../lib/synthetic-business-store.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,refundRef=/^re_fixture_[a-f0-9]{32}$/;
const fail=(code,message)=>{throw new BusinessError(code,message);};
const owner=a=>{if(a?.role!=='owner'||a.organization_id!==ids.org||a.user_id!==ids.owner||a.active!==true||a.mfaVerified!==true)fail('FORBIDDEN','Verified fixture owner required');};
const money=n=>Number.isSafeInteger(n)&&n>=0&&n<=99999999;
const clean=x=>typeof x==='string'&&x.trim().length>0&&x.length<=240;
const keys=(x,k)=>x&&Object.getPrototypeOf(x)===Object.prototype&&Object.keys(x).sort().join('|')===k.slice().sort().join('|');
const currentMembershipRefund=`COALESCE((SELECT r.amount_cents FROM oa_private.fixture_membership_refunds r WHERE r.checkout_id=c.id),(SELECT sum(r.amount_cents)::int FROM oa_private.fixture_membership_incremental_refunds r WHERE r.checkout_id=c.id),0)`;
export function createLocalFinancialReviews({db,now=()=>Date.now()}={}){
 if(!isDisposablePostgres(db)||typeof now!=='function')throw TypeError('Disposable financial review required');
 const tx=createPostgresTransactionRunner({pool:db.pool}),stamp=()=>new Date(now()).toISOString();
 const validate=(actor,id,note,reviewed)=>{owner(actor);if(!uuid.test(id??'')||!clean(note)||reviewed!==true)fail('VALIDATION','Explicit reviewed test evidence required');};
 async function lockMember(q,member){await q('SELECT id FROM oa_private.fixture_member_accounts WHERE id=$1 FOR UPDATE',[member]);}
 async function allocateRefund(actor,{request_id,refund_ref,expected_review_id=null,allocations,review_note,reviewed}={}){
  validate(actor,request_id,review_note,reviewed);
  if(!refundRef.test(refund_ref??'')||expected_review_id!==null&&!uuid.test(expected_review_id??'')||!Array.isArray(allocations)||allocations.length<1||allocations.length>15||allocations.some(x=>!keys(x,['sku','amount_cents','return_id'])||typeof x.sku!=='string'||!money(x.amount_cents)||x.amount_cents===0||x.return_id!==null&&!uuid.test(x.return_id??''))||new Set(allocations.map(x=>x.sku)).size!==allocations.length)fail('VALIDATION','Distinct reviewed order-line allocations required');
  const lines=allocations.slice().sort((a,b)=>a.sku.localeCompare(b.sku));
  return tx(async({query:q})=>{
   const initial=(await q('SELECT p.member_id,p.id FROM oa_private.fixture_test_purchase_refunds r JOIN oa_private.fixture_member_test_purchases p ON p.id=r.purchase_id WHERE r.refund_ref=$1',[refund_ref])).rows[0];
   if(!initial)fail('NOT_FOUND','Verified refund unavailable');
   await lockMember(q,initial.member_id);
   const order=(await q('SELECT * FROM oa_private.fixture_member_test_purchases WHERE id=$1 FOR UPDATE',[initial.id])).rows[0];
   const refund=(await q('SELECT * FROM oa_private.fixture_test_purchase_refunds WHERE refund_ref=$1',[refund_ref])).rows[0];
   const prior=(await q('SELECT id,refund_ref,review_note,revision,supersedes_id FROM oa_private.fixture_purchase_refund_reviews WHERE id=$1',[request_id])).rows;
   if(prior.length){
    if(prior[0].refund_ref!==refund_ref||prior[0].review_note!==review_note||prior[0].supersedes_id!==expected_review_id)fail('CONFLICT','Refund allocation request identity mismatch');
    const saved=(await q('SELECT sku,amount_cents,return_id FROM oa_private.fixture_purchase_refund_lines WHERE review_id=$1 ORDER BY sku',[request_id])).rows;
    if(JSON.stringify(saved.map(x=>[x.sku,x.amount_cents,x.return_id]))!==JSON.stringify(lines.map(x=>[x.sku,x.amount_cents,x.return_id])))fail('CONFLICT','Refund allocation identity mismatch');
    return {id:request_id,refund_ref,revision:prior[0].revision,allocated_cents:refund.amount_cents,mode:'synthetic_test'};
   }
   const latest=(await q('SELECT id,revision,reviewed_at FROM oa_private.fixture_current_purchase_refund_reviews WHERE refund_ref=$1',[refund_ref])).rows[0];
   if((latest?.id??null)!==expected_review_id)fail('CONFLICT','Refund review changed; refresh before correction');
   const reviewedAt=stamp();if(latest&&Date.parse(reviewedAt)<Date.parse(latest.reviewed_at))fail('CONFLICT','Correction cannot precede prior review');
   const revision=(latest?.revision??0)+1;
   if(lines.reduce((n,l)=>n+l.amount_cents,0)!==refund.amount_cents)fail('VALIDATION','Allocate the exact verified refund amount');
   for(const l of lines){
    const item=order.lines.find(x=>x.sku===l.sku);
    if(!item)fail('VALIDATION','Refund line is not in the order');
    const used=Number((await q('SELECT COALESCE(sum(l.amount_cents),0) AS n FROM oa_private.fixture_purchase_refund_lines l JOIN oa_private.fixture_current_purchase_refund_reviews v ON v.id=l.review_id JOIN oa_private.fixture_test_purchase_refunds r ON r.refund_ref=v.refund_ref WHERE r.purchase_id=$1 AND l.sku=$2 AND r.refund_ref<>$3',[order.id,l.sku,refund_ref])).rows[0].n);
    if(used+l.amount_cents>item.total_cents)fail('CONFLICT','Allocated refunds exceed original net line amount');
    if(l.return_id!==null){
     const returned=(await q('SELECT t.quantity,i.sku FROM oa_private.fixture_retail_returns t JOIN public.oa_inventory_items i ON i.organization_id=t.organization_id AND i.id=t.item_id WHERE t.request_id=$1 AND t.purchase_id=$2 AND t.organization_id=$3',[l.return_id,order.id,ids.org])).rows[0];
     if(!returned||item.kind!=='retail'||returned.sku!==l.sku||l.amount_cents>Math.ceil(item.total_cents*returned.quantity/item.quantity))fail('CONFLICT','Return identity, item or amount mismatch');
     if((await q('SELECT 1 FROM oa_private.fixture_purchase_refund_lines l JOIN oa_private.fixture_current_purchase_refund_reviews v ON v.id=l.review_id WHERE l.return_id=$1 AND v.refund_ref<>$2',[l.return_id,refund_ref])).rows.length)fail('CONFLICT','Physical return already linked to a refund');
    }
   }
   await q('INSERT INTO oa_private.fixture_purchase_refund_reviews(id,refund_ref,revision,supersedes_id,review_note,reviewed_by,reviewed_at) VALUES($1,$2,$3,$4,$5,$6,$7)',[request_id,refund_ref,revision,expected_review_id,review_note,actor.user_id,reviewedAt]);
   for(const l of lines)await q('INSERT INTO oa_private.fixture_purchase_refund_lines(review_id,sku,amount_cents,return_id) VALUES($1,$2,$3,$4)',[request_id,l.sku,l.amount_cents,l.return_id]);
   return {id:request_id,refund_ref,revision,allocated_cents:refund.amount_cents,mode:'synthetic_test'};
  });
 }
 async function membership(actor,{request_id,checkout_id,expected_review_id,expected_refunded_cents,earned_cents,review_note,reviewed}={}){
  validate(actor,request_id,review_note,reviewed);
  if(!uuid.test(checkout_id??'')||expected_review_id!==null&&!uuid.test(expected_review_id??'')||!money(expected_refunded_cents)||!money(earned_cents))fail('VALIDATION','Valid reviewed membership allocation required');
  return tx(async({query:q})=>{
   const initial=(await q('SELECT member_id FROM oa_private.fixture_membership_checkouts WHERE id=$1',[checkout_id])).rows[0];if(!initial)fail('NOT_FOUND','Membership checkout unavailable');
   await lockMember(q,initial.member_id);
   const row=(await q('SELECT c.*, '+currentMembershipRefund+' AS refunded_cents FROM oa_private.fixture_membership_checkouts c WHERE c.id=$1 FOR UPDATE OF c',[checkout_id])).rows[0];
   if(!['paid','refunded'].includes(row.state)||row.refunded_cents!==expected_refunded_cents||earned_cents>row.amount_cents-row.refunded_cents||Date.parse(row.period_start)>now())fail('CONFLICT','Verified membership net amount or period changed');
   const prior=(await q('SELECT * FROM oa_private.fixture_membership_earned_reviews WHERE id=$1',[request_id])).rows[0];
   if(prior){if(prior.checkout_id!==checkout_id||prior.expected_refunded_cents!==expected_refunded_cents||prior.earned_cents!==earned_cents||prior.review_note!==review_note)fail('CONFLICT','Membership review identity mismatch');return {id:prior.id,revision:prior.revision,earned_cents:prior.earned_cents,mode:'synthetic_test'};}
   const latest=(await q('SELECT id,revision FROM oa_private.fixture_membership_earned_reviews WHERE checkout_id=$1 ORDER BY revision DESC LIMIT 1',[checkout_id])).rows[0];
   if((latest?.id??null)!==expected_review_id)fail('CONFLICT','Membership review changed; refresh');
   const revision=(latest?.revision??0)+1;
   await q('INSERT INTO oa_private.fixture_membership_earned_reviews(id,checkout_id,revision,expected_refunded_cents,earned_cents,review_note,reviewed_by,reviewed_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[request_id,checkout_id,revision,expected_refunded_cents,earned_cents,review_note,actor.user_id,stamp()]);
   return {id:request_id,revision,earned_cents,mode:'synthetic_test'};
  });
 }
 async function ivCost(actor,{request_id,purchase_id,expected_review_id,cost_cents,review_note,reviewed}={}){
  validate(actor,request_id,review_note,reviewed);
  if(!uuid.test(purchase_id??'')||expected_review_id!==null&&!uuid.test(expected_review_id??'')||!money(cost_cents))fail('VALIDATION','Valid reviewed direct test cost required');
  return tx(async({query:q})=>{
   const initial=(await q('SELECT member_id FROM oa_private.fixture_member_test_purchases WHERE id=$1',[purchase_id])).rows[0];if(!initial)fail('NOT_FOUND','Test order unavailable');
   await lockMember(q,initial.member_id);
   await q('SELECT id FROM oa_private.fixture_member_test_purchases WHERE id=$1 FOR UPDATE',[purchase_id]);
   if(!(await q('SELECT 1 FROM oa_private.fixture_paid_iv_fulfillment WHERE purchase_id=$1 AND organization_id=$2 AND completed_at IS NOT NULL',[purchase_id,ids.org])).rows.length)fail('CONFLICT','Completed simulated IV visit required');
   const prior=(await q('SELECT * FROM oa_private.fixture_iv_cost_reviews WHERE id=$1',[request_id])).rows[0];
   if(prior){if(prior.purchase_id!==purchase_id||prior.cost_cents!==cost_cents||prior.review_note!==review_note)fail('CONFLICT','IV cost identity mismatch');return {id:prior.id,revision:prior.revision,cost_cents:prior.cost_cents,mode:'synthetic_test'};}
   const latest=(await q('SELECT id,revision FROM oa_private.fixture_iv_cost_reviews WHERE purchase_id=$1 ORDER BY revision DESC LIMIT 1',[purchase_id])).rows[0];
   if((latest?.id??null)!==expected_review_id)fail('CONFLICT','IV cost review changed; refresh');
   const revision=(latest?.revision??0)+1;
   await q('INSERT INTO oa_private.fixture_iv_cost_reviews(id,purchase_id,revision,cost_cents,review_note,reviewed_by,reviewed_at) VALUES($1,$2,$3,$4,$5,$6,$7)',[request_id,purchase_id,revision,cost_cents,review_note,actor.user_id,stamp()]);
   return {id:request_id,revision,cost_cents,mode:'synthetic_test'};
  });
 }
 async function list(actor){
  owner(actor);
  const refunds=(await db.query(`SELECT r.refund_ref,r.purchase_id,r.amount_cents,p.lines,v.id AS review_id,v.revision AS review_revision,
   COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.sku) FROM (SELECT l.sku,l.amount_cents,l.return_id FROM oa_private.fixture_purchase_refund_lines l WHERE l.review_id=v.id) x),'[]'::jsonb) AS allocations,
   COALESCE((SELECT jsonb_agg(to_jsonb(h) ORDER BY h.revision DESC) FROM (SELECT x.id,x.revision,x.review_note,x.reviewed_at,COALESCE((SELECT jsonb_agg(jsonb_build_object('sku',l.sku,'amount_cents',l.amount_cents,'return_id',l.return_id) ORDER BY l.sku) FROM oa_private.fixture_purchase_refund_lines l WHERE l.review_id=x.id),'[]'::jsonb) AS allocations FROM oa_private.fixture_purchase_refund_reviews x WHERE x.refund_ref=r.refund_ref ORDER BY x.revision DESC LIMIT 20) h),'[]'::jsonb) AS review_history,
   COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.recorded_at,x.request_id) FROM (SELECT t.request_id,t.quantity,i.sku,t.recorded_at FROM oa_private.fixture_retail_returns t JOIN public.oa_inventory_items i ON i.organization_id=t.organization_id AND i.id=t.item_id WHERE t.purchase_id=r.purchase_id AND t.organization_id=$1 AND NOT EXISTS(SELECT 1 FROM oa_private.fixture_purchase_refund_lines l JOIN oa_private.fixture_current_purchase_refund_reviews z ON z.id=l.review_id WHERE l.return_id=t.request_id AND z.refund_ref<>r.refund_ref)) x),'[]'::jsonb) AS available_returns
   FROM oa_private.fixture_test_purchase_refunds r JOIN oa_private.fixture_member_test_purchases p ON p.id=r.purchase_id LEFT JOIN oa_private.fixture_current_purchase_refund_reviews v ON v.refund_ref=r.refund_ref ORDER BY r.refunded_at DESC,r.refund_ref LIMIT 101`,[ids.org])).rows;
  const memberships=(await db.query(`SELECT c.id,c.plan_code,c.amount_cents,c.period_start,c.period_end,${currentMembershipRefund} AS refunded_cents,v.id AS review_id,v.earned_cents,v.expected_refunded_cents
   FROM oa_private.fixture_membership_checkouts c LEFT JOIN LATERAL (SELECT * FROM oa_private.fixture_membership_earned_reviews x WHERE x.checkout_id=c.id ORDER BY revision DESC LIMIT 1) v ON true
   WHERE c.state IN ('paid','refunded') ORDER BY c.period_start DESC,c.id LIMIT 101`)).rows;
  const iv=(await db.query(`SELECT f.purchase_id,f.sku,f.completed_at,v.id AS review_id,v.cost_cents FROM oa_private.fixture_paid_iv_fulfillment f LEFT JOIN LATERAL (SELECT * FROM oa_private.fixture_iv_cost_reviews x WHERE x.purchase_id=f.purchase_id ORDER BY revision DESC LIMIT 1) v ON true
   WHERE f.organization_id=$1 AND f.completed_at IS NOT NULL ORDER BY f.completed_at DESC,f.purchase_id LIMIT 101`,[ids.org])).rows;
  return {refunds:refunds.slice(0,100),memberships:memberships.slice(0,100),iv:iv.slice(0,100),complete:[refunds,memberships,iv].every(r=>r.length<=100),mode:'synthetic_test'};
 }
 return Object.freeze({allocateRefund,membership,ivCost,list});
}
