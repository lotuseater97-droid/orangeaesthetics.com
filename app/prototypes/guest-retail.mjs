import {pendingRetail,clearImportedRetail} from '/cart-handoff.mjs';
const $=id=>document.getElementById(id),items=pendingRetail(),form=$('guest-form'),submit=$('guest-submit'),status=$('guest-status'),confirm=$('guest-confirm'),mode=$('guest-test-purchase');
let pending=null,busy=false,done=false,quote=null,recovered=false;
const hostedReview=document.documentElement.dataset.mode==='hosted-review';
const money=cents=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
const post=(path,body)=>fetch((hostedReview?'/api/guest-retail/':'/api/demo-guest-retail/')+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'});
$('guest-cart-summary').textContent=items.length?items.reduce((n,[,qty])=>n+qty,0)+' retail items selected. Reference subtotal will be calculated by the server.':'Your cart is empty. Return to the skincare shop.';
submit.disabled=!items.length;
if(!hostedReview)fetch('/api/health',{credentials:'omit',cache:'no-store',redirect:'error'}).then(r=>r.json()).then(d=>{
 if(d.synthetic===true&&d.guestPurchaseSimulation===true&&!busy&&!done&&!quote){$('guest-test-option').hidden=false;mode.disabled=false;$('guest-recovery').hidden=false;}
}).catch(()=>{});
const revealProof=()=>{
 $('guest-proof-code').value=quote.id+'.'+pending.checkout_token;
 $('guest-proof').hidden=false;
};
$('guest-hide-code').addEventListener('click',()=>{$('guest-proof-code').value='';$('guest-proof').hidden=true;});
function presentRecovered(o){
 const label=o.status.replaceAll('_',' '),stock=o.retail_status.replaceAll('_',' ');
 status.textContent='Recovered test order '+o.id+'. Status: '+label+'. Total '+money(o.amount_cents)+'; recorded refunds '+money(o.refunded_cents)+'. Skincare: '+stock+'. '+(o.invoice_id?'Invoice '+o.invoice_id+'. ':'')+'No real payment or identity verification.';
}
$('guest-recovery-form').addEventListener('submit',async e=>{
 e.preventDefault();
 if(busy||quote||done)return;
 const raw=$('guest-recovery-code').value.trim();
 if(!/^[a-f0-9-]{36}\.[a-f0-9]{64}$/i.test(raw)){status.textContent='Enter the private test order recovery code.';return;}
 const [order_id,checkout_token]=raw.split('.');
 busy=true;$('guest-recover').disabled=true;submit.disabled=true;
 try{
  const res=await post('test-recover',{order_id,checkout_token});
  if(!res.ok){status.textContent='Test order unavailable. Check the private code.';return;}
  const data=await res.json(),o=data.checkout;
  if(data.synthetic!==true||o?.mode!=='synthetic_test'||o.id!==order_id||!['pending','paid','partially_refunded','refunded','expired'].includes(o.status))throw Error('Unexpected order');
  quote=o;pending={checkout_token};recovered=true;done=o.status!=='pending';
  $('guest-recovery-code').value='';$('guest-recovery').hidden=true;
  form.reset();form.hidden=true;confirm.hidden=done;
  revealProof();presentRecovered(o);
 }catch{status.textContent='Recovery unconfirmed. Retry with the same private code.';}
 finally{busy=false;$('guest-recover').disabled=false;if(!quote)submit.disabled=!items.length;}
});
form.addEventListener('submit',async e=>{
 e.preventDefault();if(busy||done||quote||!items.length||!form.reportValidity())return;
 const test=!hostedReview&&!mode.disabled&&mode.checked;
 const payload={first_name:$('guest-first').value,last_name:$('guest-last').value,email:$('guest-email').value,email_marketing:$('guest-email-optin').checked,items};
 const fingerprint=JSON.stringify([payload,test]);
 if(pending&&pending.fingerprint!==fingerprint){status.textContent='A previous submission is unconfirmed. Restore its fields to retry or return to checkout.';return;}
 if(!pending)pending={fingerprint,request_id:crypto.randomUUID(),...((test||hostedReview)?{checkout_token:Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('')}: {})};
 const controls=[...form.querySelectorAll('input,button')],previous=controls.map(c=>c.disabled);
 busy=true;controls.forEach(c=>c.disabled=true);status.textContent=test?'Reserving fictional stock…':'Saving fictional checkout…';
 try{
  const res=await post(test?'test-reserve':'checkout',{...payload,request_id:pending.request_id,...((test||hostedReview)?{checkout_token:pending.checkout_token}:{})});
  if(!res.ok){if([400,403,409,413,415].includes(res.status)){pending=null;status.textContent='Demo fields or stock selections were not accepted. Review them and try again.';return;}throw Error('Unconfirmed response');}
  const data=await res.json(),draft=data.draft;
  if(data.synthetic!==true)throw Error('Unexpected response');
  if(test){
   if(draft?.status!=='test_purchase'||draft?.payment!=='simulation_only'||draft.checkout?.mode!=='synthetic_test'||!['pending','paid'].includes(draft.checkout.state))throw Error('Unexpected quote');
   quote=draft.checkout;form.reset();form.hidden=true;confirm.hidden=false;$('guest-recovery').hidden=true;revealProof();
   status.textContent='Reserved test skincare: '+money(quote.amount_cents)+'. No real payment, tax or shipping. Save your private recovery code before leaving this page.';
  }else{
   if(draft?.status!=='draft_only'||draft?.payment!=='disabled')throw Error('Unexpected response');
   if(hostedReview){if(!draft.id||draft.email_verified!==false||draft.marketing_eligible!==false)throw Error('Unexpected draft');quote=draft;revealProof();}
   done=true;pending=null;form.reset();form.hidden=true;$('guest-recovery').hidden=true;
   status.textContent='Demo contact and preference saved. Reference subtotal '+money(draft.subtotal_cents)+'. No purchase, account or marketing message was created.';
  }
 }catch{status.textContent='Result unconfirmed. Retry the same fields to avoid duplicate drafts. Your cart remains available.';}
 finally{busy=false;if(!done&&!quote)controls.forEach((c,i)=>c.disabled=previous[i]);}
});
confirm.addEventListener('click',async()=>{
 if(busy||done||!quote||!pending)return;
 busy=true;confirm.disabled=true;status.textContent='Confirming fictional payment…';
 try{
  const res=await post('test-confirm',{order_id:quote.id,checkout_token:pending.checkout_token,expected_amount_cents:quote.amount_cents});
  if(!res.ok){status.textContent=res.status===409?'Test quote changed or expired. Return to checkout for a new selection.':'Payment not confirmed. Retry in this tab.';return;}
  const data=await res.json();
  if(data.synthetic!==true||data.checkout?.id!==quote.id||data.checkout?.state!=='paid'||data.checkout?.amount_cents!==quote.amount_cents)throw Error('Unexpected confirmation');
  done=true;pending=null;if(!recovered)clearImportedRetail(items);confirm.hidden=true;
  status.textContent='Simulated payment verified: '+money(quote.amount_cents)+'. Order '+quote.id+'. Pending staff skincare handoff. No real charge or account created.';
 }catch{status.textContent='Payment unconfirmed. Retry in this tab; no new order is needed.';}
 finally{busy=false;confirm.disabled=done;}
});
