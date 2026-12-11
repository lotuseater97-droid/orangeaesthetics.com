// Own-account, SQL-backed draft cart. Reference prices only; no payment capability.
import {isDisposablePostgres} from './local-postgres-fixture.mjs';
import {projectCart,validateCartCommand,nextCartSelections} from '../lib/member-cart-policy.mjs';
import {BusinessError} from '../lib/business-api.mjs';
import {syntheticIds} from '../lib/synthetic-business-store.mjs';
import {createPostgresTransactionRunner} from '../lib/postgres-transaction-runner.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function scope(actor){
 if(actor?.localMember!==true||actor.organization_id!==syntheticIds.org||!uuid.test(actor.user_id??''))throw new BusinessError('FORBIDDEN','Registered demo member required');
 return actor.user_id;
}
export function createLocalMemberCart({db}={}){
 if(!isDisposablePostgres(db))throw TypeError('Verified disposable fixture required');
 const transaction=createPostgresTransactionRunner({pool:db.pool});
 async function read(actor){
  const member=scope(actor);
  const {rows}=await db.query('SELECT revision,items FROM oa_private.fixture_member_carts WHERE member_id=$1',[member]);
  return projectCart(rows[0]);
 }
 async function change(actor,{operation,items,expected_revision}){
  const member=scope(actor);
  const requested=validateCartCommand({operation,items,expected_revision});
  return transaction(async({query:q})=>{
   await q('INSERT INTO oa_private.fixture_member_carts(member_id) VALUES($1) ON CONFLICT(member_id) DO NOTHING',[member]);
   const current=(await q('SELECT revision,items FROM oa_private.fixture_member_carts WHERE member_id=$1 FOR UPDATE',[member])).rows[0];
   const next=nextCartSelections(current,operation,requested);
   if(JSON.stringify(current.items)===JSON.stringify(next))return projectCart(current);
   if(current.revision!==expected_revision)throw new BusinessError('CONFLICT','Cart changed; refresh and review');
   const changed=(await q('UPDATE oa_private.fixture_member_carts SET items=$2::jsonb,revision=revision+1 WHERE member_id=$1 RETURNING revision,items',[member,JSON.stringify(next)])).rows[0];
   return projectCart(changed);
  });
 }
 return Object.freeze({read,change});
}
