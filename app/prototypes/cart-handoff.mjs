// Only the anonymous retail selection is read here. No account data, IVs or tokens in storage.
const key='oa-retail-reference-cart-v1';
export function pendingRetail(){
 try{
  const raw=sessionStorage.getItem(key);
  if(!raw)return [];
  if(raw.length>4096)throw Error('Invalid guest cart');
  const items=JSON.parse(raw);
  if(!Array.isArray(items)||items.length>13||items.some(r=>!Array.isArray(r)||r.length!==2||typeof r[0]!=='string'||!r[0].startsWith('neocutis_')||!Number.isSafeInteger(r[1])||r[1]<1||r[1]>10)||new Set(items.map(r=>r[0])).size!==items.length)throw Error('Invalid guest cart');
  return items;
 }catch{return [];}
}
export function clearImportedRetail(items){
 try{if(JSON.stringify(pendingRetail())===JSON.stringify(items))sessionStorage.removeItem(key);}catch{}
}
