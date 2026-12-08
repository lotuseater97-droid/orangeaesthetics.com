"use strict";
// Retail reference cart, not a payment/order service. Server-approved quotes must replace these
// illustrative prices before live checkout. No medical services, member identifiers or payment data.
(()=> {
 const rows=[["neocutis_bio_serum_firm_30ml","Bio Serum Firm","30 mL",29000],["neocutis_bio_cream_firm_50ml","Bio Cream Firm","50 mL",18800],["neocutis_bio_cream_firm_riche_50ml","Bio Cream Firm Riche","50 mL",20800],["neocutis_lumiere_firm_15ml","Lumière Firm","15 mL",11400],["neocutis_lumiere_firm_riche_15ml","Lumière Firm Riche","15 mL",12500],["neocutis_neo_firm_50g","Neo Firm","50 g",14200],["neocutis_hyalis_plus_30ml","Hyalis+","30 mL",12700],["neocutis_neo_cleanse_gentle_125ml","Neo Cleanse Gentle","125 mL",4000],["neocutis_neo_cleanse_exfoliating_125ml","Neo Cleanse Exfoliating","125 mL",4000],["neocutis_bio_cream_firm_15ml","Bio Cream Firm","15 mL",7700],["neocutis_bio_cream_firm_riche_15ml","Bio Cream Firm Riche","15 mL",8300],["neocutis_bio_gel_firm_15ml","Bio Gel Firm","15 mL",8300],["neocutis_neo_restore_masks_6pack","Neo Restore Masks","6-pack",12900]];

 const catalog=new Map(rows.map(([sku,name,size,cents])=>[sku,Object.freeze({sku,name,size,cents})]));
 const items=document.getElementById('bag-items'),total=document.getElementById('bag-total'),copy=document.getElementById('bag-copy'),clear=document.getElementById('bag-clear'),status=document.getElementById('bag-status');
 if(!items||!total||!copy||!clear||!status)return;
 const storageKey='oa-retail-reference-cart-v1',maxQuantity=10;
 const bag=new Map();
 const money=cents=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
 const el=(tag,text,klass)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(klass)node.className=klass;return node;};
 const list=()=>[...bag].map(([sku,quantity])=>({...catalog.get(sku),quantity}));
 const subtotal=()=>list().reduce((sum,p)=>sum+p.cents*p.quantity,0);
 const count=()=>[...bag.values()].reduce((sum,n)=>sum+n,0);
 function load(){
  try{
   const raw=sessionStorage.getItem(storageKey);
   if(!raw)return;
   if(raw.length>4096)throw Error('Invalid reference cart');
   const decoded=JSON.parse(raw);
   if(!Array.isArray(decoded)||decoded.length>catalog.size)throw Error('Invalid reference cart');
   const next=new Map();
   for(const row of decoded){
    if(!Array.isArray(row)||row.length!==2||!catalog.has(row[0])||next.has(row[0])||!Number.isSafeInteger(row[1])||row[1]<1||row[1]>maxQuantity)throw Error('Invalid reference cart');
    next.set(row[0],row[1]);
   }
   for(const [sku,quantity] of next)bag.set(sku,quantity);
  }catch{bag.clear();try{sessionStorage.removeItem(storageKey);}catch{}}
 }
 function persist(){
  try{if(bag.size)sessionStorage.setItem(storageKey,JSON.stringify([...bag]));else sessionStorage.removeItem(storageKey);}catch{}
 }
 function button(label,accessible,action,sku,disabled=false){
  const b=el('button',label,'oa-cart-control');b.type='button';b.setAttribute('aria-label',accessible);b.dataset.cartAction=action;b.dataset.sku=sku;b.disabled=disabled;
  return b;
 }
 function update(sku,action,restore=false){
  if(!catalog.has(sku))return;
  const before=bag.get(sku)??0;
  if(action==='remove'){if(!before)return;bag.delete(sku);}
  else if(action==='plus'){
   if(before>=maxQuantity){status.textContent='Maximum '+maxQuantity+' of this reference product per cart.';return;}
   bag.set(sku,before+1);
  }else if(action==='minus'){
   if(before<=1)return;
   bag.set(sku,before-1);
  }else return;
  persist();copy.textContent='Copy product list';render();
  status.textContent=action==='remove'?catalog.get(sku).name+' removed.':catalog.get(sku).name+': quantity '+bag.get(sku)+'.';
  if(restore){
   const next=[...items.querySelectorAll('button')].find(b=>b.dataset.sku===sku&&b.dataset.cartAction===action&&!b.disabled);
   (next??items.querySelector('button:not([disabled])')??document.getElementById('cart-heading'))?.focus({preventScroll:true});
  }
 }
 function render(){
  items.replaceChildren();
  if(!bag.size)items.append(el('p','Choose products in the skincare shop to create a list.'));
  else{
   const ul=el('ul',undefined,'oa-cart-list');
   for(const p of list()){
    const li=el('li',undefined,'oa-cart-row');li.dataset.sku=p.sku;
    const description=el('div');description.append(el('strong',p.name),el('span',p.size+' · '+money(p.cents)+' each','fineprint'));
    const controls=el('div',undefined,'oa-cart-quantity');
    const label=p.name+' '+p.size;
    const minus=button('−','Decrease quantity of '+label,'minus',p.sku,p.quantity<=1);
    const plus=button('+','Increase quantity of '+label,'plus',p.sku,p.quantity>=maxQuantity);
    const quantity=el('span',String(p.quantity),'oa-cart-qty');quantity.setAttribute('aria-label','Quantity '+p.quantity);
    const remove=button('Remove','Remove '+label,'remove',p.sku);
    for(const b of [minus,plus,remove])b.addEventListener('click',()=>update(p.sku,b.dataset.cartAction,true));
    controls.append(minus,quantity,plus,remove);
    li.append(description,controls,el('strong',money(p.cents*p.quantity),'oa-cart-line-total'));
    ul.append(li);
   }
   items.append(ul);
  }
  total.textContent=bag.size?'Estimated reference subtotal: '+money(subtotal())+' (excludes tax and shipping)':'Estimated reference subtotal: '+money(0);
  for(const node of document.querySelectorAll('[data-cart-count]'))node.textContent=String(count());
  copy.disabled=clear.disabled=!bag.size;
 }
 load();render();
 for(const b of document.querySelectorAll('#products .catalog-add[data-sku]')){
  if(!catalog.has(b.dataset.sku))continue;
  b.disabled=false;b.addEventListener('click',()=>update(b.dataset.sku,'plus'));
 }
 copy.addEventListener('click',async()=>{
  if(!bag.size)return;
  const lines=['Orange Aesthetics — skincare inquiry (not an order)',...list().map(p=>p.quantity+' × '+p.name+' ('+p.size+') — '+money(p.cents*p.quantity)),'Reference subtotal (before tax/shipping): '+money(subtotal()),'Confirm availability and current pricing: (714) 921-3870'];
  try{await navigator.clipboard.writeText(lines.join('\n'));copy.textContent='Copied product list';}
  catch{status.textContent='Copy unavailable — please call the clinic.';}
 });
 clear.addEventListener('click',()=>{bag.clear();persist();copy.textContent='Copy product list';render();status.textContent='Cart cleared.';document.getElementById('cart-heading')?.focus({preventScroll:true});});
})();
