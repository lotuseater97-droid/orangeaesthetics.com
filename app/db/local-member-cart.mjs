// Own-account, SQL-backed draft cart. Reference prices only; no payment capability.
import {isDisposablePostgres} from './local-postgres-fixture.mjs';
import {referenceCartCatalog} from '../lib/reference-member-cart-catalog.mjs';
import {BusinessError} from '../lib/business-api.mjs';
import {syntheticIds} from '../lib/synthetic-business-store.mjs';
import {createPostgresTransactionRunner} from '../lib/postgres-transaction-runner.mjs';
const catalog=new Map(referenceCartCatalog.map(i=>[i.sku,i]));
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const invalid=()=>{throw new BusinessError('VALIDATION','Invalid cart selection');};
function scope(actor){
 if(actor?.localMember!==true||actor.organization_id!==syntheticIds.org||!uuid.test(actor.user_id??''))throw new BusinessError('FORBIDDEN','Registered demo member required');
 return actor.user_id;
}
function validate(items,retailOnly=false){
 if(!Array.isArray(items)||items.length>15)invalid();
 const seen=new Set();let membership=0,iv=0;
 return items.map(row=>{
  if(!Array.isArray(row)||row.length!==2)invalid();
  const [sku,quantity]=row,item=catalog.get(sku);
  if(!item||seen.has(sku)||!Number.isSafeInteger(quantity)||quantity<1||quantity>item.max||(retailOnly&&item.kind!=='retail'))invalid();
  seen.add(sku);
  if(item.kind==='membership'&&++membership>1)invalid();
  if(item.kind==='iv'&&++iv>1)invalid();
  return [sku,quantity];
 });
}
const result=(row={revision:0,items:[]})=>{
 const selections=validate(row.items);
 const lines=selections.map(([sku,quantity])=>({...catalog.get(sku),quantity,total_cents:catalog.get(sku).cents*quantity}));
 return {revision:row.revision,selections,lines,catalog:referenceCartCatalog,one_time_cents:lines.filter(i=>i.kind!=='membership').reduce((n,i)=>n+i.total_cents,0),recurring_monthly_cents:lines.filter(i=>i.kind==='membership').reduce((n,i)=>n+i.total_cents,0),billing:'disabled',order:'draft_only',clinical_clearance:'not_granted',discount:'not_verified',tax_shipping:'not_calculated'};
};
export function createLocalMemberCart({db}={}){
 if(!isDisposablePostgres(db))throw TypeError('Verified disposable fixture required');
 const transaction=createPostgresTransactionRunner({pool:db.pool});
 async function read(actor){
  const member=scope(actor);
  const {rows}=await db.query('SELECT revision,items FROM oa_private.fixture_member_carts WHERE member_id=$1',[member]);
  return result(rows[0]);
 }
 async function change(actor,{operation,items,expected_revision}){
  const member=scope(actor);
  if(!['replace','import_retail'].includes(operation)||!Number.isSafeInteger(expected_revision)||expected_revision<0)invalid();
  const requested=validate(items,operation==='import_retail');
  return transaction(async({query:q})=>{
   await q('INSERT INTO oa_private.fixture_member_carts(member_id) VALUES($1) ON CONFLICT(member_id) DO NOTHING',[member]);
   const current=(await q('SELECT revision,items FROM oa_private.fixture_member_carts WHERE member_id=$1 FOR UPDATE',[member])).rows[0];
   let next=requested;
   if(operation==='import_retail'){
    // Max quantity, not addition: retry cannot duplicate a guest cart.
    const merged=new Map(validate(current.items));
    for(const [sku,qty] of requested)merged.set(sku,Math.max(qty,merged.get(sku)??0));
    next=validate([...merged]);
   }
   if(JSON.stringify(current.items)===JSON.stringify(next))return result(current);
   if(current.revision!==expected_revision)throw new BusinessError('CONFLICT','Cart changed; refresh and review');
   const changed=(await q('UPDATE oa_private.fixture_member_carts SET items=$2::jsonb,revision=revision+1 WHERE member_id=$1 RETURNING revision,items',[member,JSON.stringify(next)])).rows[0];
   return result(changed);
  });
 }
 return Object.freeze({read,change});
}
