import {pendingRetail} from '/cart-handoff.mjs';
const $=id=>document.getElementById(id),items=pendingRetail(),form=$('guest-form'),submit=$('guest-submit'),status=$('guest-status');
let pending=null,busy=false,done=false;
$('guest-cart-summary').textContent=items.length?items.reduce((n,[,qty])=>n+qty,0)+' retail items selected. Reference subtotal will be calculated by the server.':'Your cart is empty. Return to the skincare shop.';
submit.disabled=!items.length;
form.addEventListener('submit',async e=>{
 e.preventDefault();if(busy||done||!items.length||!form.reportValidity())return;
 const payload={first_name:$('guest-first').value,last_name:$('guest-last').value,email:$('guest-email').value,email_marketing:$('guest-email-optin').checked,items};
 const fingerprint=JSON.stringify(payload);
 if(pending&&pending.fingerprint!==fingerprint){status.textContent='A previous submission is unconfirmed. Restore its fields to retry or return to checkout.';return;}
 if(!pending)pending={fingerprint,request_id:crypto.randomUUID()};
 const controls=[...form.querySelectorAll('input,button')];
 busy=true;controls.forEach(c=>c.disabled=true);status.textContent='Saving fictional checkout…';
 try{
  const res=await fetch('/api/demo-guest-retail/checkout',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...payload,request_id:pending.request_id}),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'});
  if(!res.ok){if([400,403,409,413,415].includes(res.status)){pending=null;status.textContent='Demo fields or selections were not accepted. Review them and try again.';return;}throw Error('Unconfirmed response');}
  const data=await res.json();
  if(data.synthetic!==true||data.draft?.status!=='draft_only'||data.draft?.payment!=='disabled')throw Error('Unexpected response');
  done=true;pending=null;
  form.reset();form.hidden=true;
  const total=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(data.draft.subtotal_cents/100);
  status.textContent='Demo contact and preference saved. Reference subtotal '+total+'. No purchase, account or marketing message was created.';
 }catch{status.textContent='Result unconfirmed. Retry the same fields to avoid duplicate drafts. Your cart remains available.';}
 finally{busy=false;if(!done)controls.forEach(c=>c.disabled=false);}
});
