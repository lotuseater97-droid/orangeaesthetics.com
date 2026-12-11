// Existing disposable retail-only selection, fictional contact, reference price and preference rules.
import {createHash} from 'node:crypto';
import {referenceCartCatalog} from './reference-member-cart-catalog.mjs';
import {BusinessError} from './business-api.mjs';
const catalog=new Map(referenceCartCatalog.filter(x=>x.kind==='retail').map(x=>[x.sku,x]));
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const invalid=()=>{throw new BusinessError('VALIDATION','Invented retail checkout fields required');};
export const guestDisclosureVersion='guest-email-demo-v1';
export function validateGuestRetail({request_id,first_name,last_name,email,items,email_marketing}){
 if(typeof request_id!=='string'||!uuid.test(request_id)||first_name!=='Demo'||typeof last_name!=='string'||!/^Customer [A-Za-z0-9-]{1,32}$/.test(last_name)||typeof email!=='string'||!/^demo-[a-z0-9-]{3,48}@example\.invalid$/.test(email)||typeof email_marketing!=='boolean'||!Array.isArray(items)||items.length<1||items.length>13)invalid();
 const seen=new Set();
 const lines=items.map(row=>{
  if(!Array.isArray(row)||row.length!==2)invalid();
  const [sku,quantity]=row,product=catalog.get(sku);
  if(!product||seen.has(sku)||!Number.isSafeInteger(quantity)||quantity<1||quantity>product.max)invalid();
  seen.add(sku);
  return [sku,quantity];
 }).sort(([a],[b])=>a.localeCompare(b));
 const canonical={request_id,first_name,last_name,email,items:lines,email_marketing};
 return {...canonical,subtotal:lines.reduce((n,[sku,q])=>n+catalog.get(sku).cents*q,0),hash:createHash('sha256').update(JSON.stringify(canonical)).digest('hex')};
}
export const guestSearchArgs=({search='',offset=0}={})=>{if(typeof search!=='string'||search.length>80||/[^ -~]/.test(search)||!Number.isSafeInteger(offset)||offset<0||offset>100000)invalid();return {search:search.trim().toLowerCase(),offset};};
export const validGuestProof=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
export const guestProofHash=value=>{if(!validGuestProof(value))invalid();return createHash('sha256').update(value,'utf8').digest('hex');};
