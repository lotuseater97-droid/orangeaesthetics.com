// Shared reference-only draft cart policy; never authorizes payment, stock, entitlement or treatment.
import {referenceCartCatalog} from './reference-member-cart-catalog.mjs';
import {BusinessError} from './business-api.mjs';
const catalog=new Map(referenceCartCatalog.map(i=>[i.sku,i]));
const invalid=()=>{throw new BusinessError('VALIDATION','Invalid cart selection');};
export function validateCartItems(items,retailOnly=false){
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
export const projectCart=(row={revision:0,items:[]})=>{
 const selections=validateCartItems(row.items);
 const lines=selections.map(([sku,quantity])=>({...catalog.get(sku),quantity,total_cents:catalog.get(sku).cents*quantity}));
 return {revision:row.revision,selections,lines,catalog:referenceCartCatalog,one_time_cents:lines.filter(i=>i.kind!=='membership').reduce((n,i)=>n+i.total_cents,0),recurring_monthly_cents:lines.filter(i=>i.kind==='membership').reduce((n,i)=>n+i.total_cents,0),billing:'disabled',order:'draft_only',clinical_clearance:'not_granted',discount:'not_verified',tax_shipping:'not_calculated'};
};
export function validateCartCommand({operation,items,expected_revision}={}){
 if(!['replace','import_retail'].includes(operation)||!Number.isSafeInteger(expected_revision)||expected_revision<0)invalid();
 return validateCartItems(items,operation==='import_retail');
}
export function nextCartSelections(current,operation,requested){
 if(operation!=='import_retail')return requested;
 const merged=new Map(validateCartItems(current.items));
 for(const [sku,qty] of requested)merged.set(sku,Math.max(qty,merged.get(sku)??0));
 return validateCartItems([...merged]);
}
