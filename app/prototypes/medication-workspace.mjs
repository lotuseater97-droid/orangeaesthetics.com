// Synthetic protected medication workspace. Only canonical server responses identify stock.
// No persisted browser data, actual administration, clinical clearance or automatic writes.
const root='/api/staff/medications/';
const el=(tag,text='',className='')=>{const n=document.createElement(tag);if(text!=='')n.textContent=String(text);if(className)n.className=className;return n;};
const human=v=>String(v??'Unavailable').replaceAll('_',' ');
const money=v=>Number.isSafeInteger(v)?new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(v/100):'Unknown';
function button(label,fn){const b=el('button',label);b.type='button';b.addEventListener('click',fn);return b;}
function section(parent,title,id){const s=el('section','','panel medication-panel');if(id)s.id=id;s.append(el('h2',title));parent.append(s);return s;}
function pair(parent,label,value){const row=el('p');row.append(el('strong',label+': '),document.createTextNode(String(value??'Unavailable')));parent.append(row);}
function table(parent,head,rows){if(!rows.length){parent.append(el('p','No retained records.','fine'));return;}const w=el('div','','table-scroll'),t=el('table'),h=el('thead'),tr=el('tr');for(const v of head){const cell=el('th',v);cell.scope='col';tr.append(cell);}h.append(tr);t.append(h);const b=el('tbody');for(const row of rows){const r=el('tr');for(const v of row){const cell=el('td');if(v instanceof Node)cell.append(v);else cell.textContent=String(v??'Unavailable');r.append(cell);}b.append(r);}t.append(b);w.append(t);parent.append(w);}
function field(form,label,{type='text',value='',required=true,maxLength=100,options,min,max,step,pattern}={}){
 const wrap=el('label',label),input=el(options?'select':'input');if(options){for(const [v,t] of options){const o=el('option',t);o.value=v;input.append(o);}}else{input.type=type;input.maxLength=maxLength;input.autocomplete='off';input.spellcheck=false;if(min!==undefined)input.min=String(min);if(max!==undefined)input.max=String(max);if(step!==undefined)input.step=String(step);if(pattern!==undefined)input.pattern=pattern;}input.value=value;input.required=required;wrap.append(input);form.append(wrap);return input;
}
function reviewed(form){const l=el('label','', 'guest-optin'),c=el('input');c.type='checkbox';l.append(c,document.createTextNode('I reviewed the exact invented medication evidence and intended inventory action.'));form.append(l);return c;}
function formAction(form,label,check,status,fn){form.addEventListener('submit',e=>e.preventDefault());form.append(button(label,()=>{if(!check.checked){status('Review the invented medication evidence first.');return;}if(!form.reportValidity())return;try{fn();}catch{status('Invalid input. Review the medication fields.');}}));}
const integer=(value,min,max)=>{if(!/^\d+$/.test(value)||!Number.isSafeInteger(Number(value))||Number(value)<min||Number(value)>max)throw Error('Invalid integer');return Number(value);};
const utc=value=>{if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)||!Number.isFinite(Date.parse(value)))throw Error('Invalid UTC timestamp');return new Date(value).toISOString();};
const fixtureRef=(value,prefix)=>{if(!value.startsWith(prefix)||!new RegExp('^[a-z0-9_-]+$').test(value))throw Error('Invented evidence reference required');return value;};
export function renderMedicationValuation(parent,report){
 const s=el('div','','medication-summary');s.append(el('h3','Medication inventory evidence (nonadditive)'),el('p','Current stock evidence only. Acquisition, usage, waste and shortage amounts are not additional period expenses or profit.','fine'));
 pair(s,'Inventory integrity',report.integrity_ok===true?'Verified in synthetic ledger':'Review required');
 pair(s,'As of',report.as_of);
 if(report.valuation===null)s.append(el('p','Valuation unavailable until discrepancies are resolved.'));
 else if(report.valuation){const v=report.valuation;table(s,['Value','Known subtotal','Complete total'],[['Acquisition',money(v.known_acquisition_cents),money(v.acquisition_cents)],['Simulated consumption',money(v.known_used_cents),money(v.used_cents)],['Physical waste',money(v.known_physical_waste_cents),money(v.physical_waste_cents)],['Inventory shortage',money(v.known_shortage_cents),money(v.shortage_cents)],['Remaining inventory',money(v.known_remaining_cents),money(v.remaining_cents)]]);pair(s,'Containers with unknown acquisition cost',v.unknown_cost_containers);}
 if(report.supplier_coverage){pair(s,'Matched supplier expenses',money(report.supplier_coverage.matched_expense_cents));}
 if(Object.hasOwn(report,'additional_expense_cents'))pair(s,'Additional expense posted',money(report.additional_expense_cents));
 parent.append(s);
}
function receiving(parent,catalog,write,status){
 const approved=catalog.records.filter(r=>r.status==='approved'),s=section(parent,'Receive medication containers','medication-receiving');
 s.append(el('p','Only approved invented catalog evidence is eligible. Record the exact label, expiry and BUD; no clinical clearance is provided.','fine'));
 if(!approved.length){s.append(el('p','No approved medication products.'));return;}
 const f=el('form'),product=field(f,'Approved medication product',{options:[['','Select product'],...approved.map(r=>[r.item_id,r.sku+' · revision '+r.revision])]}),receipt=field(f,'Synthetic receipt reference',{pattern:'fixture-receipt-[a-z0-9_-]{1,70}'}),lot=field(f,'Synthetic lot',{pattern:'FIXTURE-LOT-[A-Z0-9_-]{1,8}'}),expiry=field(f,'Label expiration date',{type:'date'}),bud=field(f,'Label beyond-use timestamp (UTC)',{maxLength:24}),storage=field(f,'Synthetic storage evidence reference',{pattern:'fixture-storage-[a-z0-9_-]{1,60}'}),qty=field(f,'Number of containers',{type:'number',min:1,max:100,step:1}),serials=field(f,'Serials, comma separated (blank if none)',{required:false,maxLength:2800}),cost=field(f,'Total acquisition cost in cents (blank if unknown)',{type:'number',required:false,min:0,max:1000000000,step:1}),expense=field(f,'Existing expense reference (optional)',{required:false,maxLength:36}),review=reviewed(f);
 formAction(f,'Receive reviewed containers',review,status,()=>{
  const r=approved.find(r=>r.item_id===product.value);if(!r)throw Error('Approved product required');const n=integer(qty.value,1,100);
  const refs=serials.value===''?Array(n).fill(null):serials.value.split(',').map(v=>v.trim()||null);if(refs.length!==n||refs.some(v=>v!==null&&!/^FIXTURE-SERIAL-[A-Z0-9_-]{1,5}$/.test(v)))throw Error('Exact serial list required');
  write(root+'receive',{item_id:r.item_id,request_id:crypto.randomUUID(),catalog_revision:r.revision,receipt_ref:fixtureRef(receipt.value,'fixture-receipt-'),lot:lot.value,expires_on:expiry.value,bud_at:utc(bud.value),storage_ref:fixtureRef(storage.value,'fixture-storage-'),serials:refs,total_cost_cents:cost.value===''?null:integer(cost.value,0,1000000000),expense_id:expense.value||null,reviewed:true});
 });s.append(f);
}
function lifecycle(s,v,role,qr,write,status){
 const admin=['owner','manager'].includes(role),actions=[];
 if(role==='clinician'&&v.state==='received_unopened'&&v.hold_reason==='clinical_use_disabled')actions.push('open');
 if(role==='clinician'&&v.state==='opened'&&v.hold_reason==='clinical_use_disabled')actions.push('use');
 if((admin||role==='clinician')&&v.state==='opened'&&v.hold_reason==='clinical_use_disabled')actions.push('waste');
 if(admin||role==='clinician'){if(!['depleted','discarded','missing'].includes(v.state))actions.push('discard');if(['received_unopened','opened'].includes(v.state))actions.push('expire','quarantine');if(admin&&!['depleted','discarded','missing','recalled'].includes(v.state))actions.push('recall');}
 if(admin&&v.revision>0)actions.push('addendum');if(!actions.length)return;
 const f=el('form','','medication-lifecycle-form'),choice=field(f,'Inventory action',{options:[['','Select action'],...actions.map(a=>[a,a==='use'?'Simulated use':a==='open'?'Simulated opening':human(a)])]}),amount=field(f,'Quantity in '+v.unit,{type:'number',required:false,min:1,max:v.remaining_units,step:1}),discard=field(f,'Reviewed discard deadline (UTC)',{required:false,maxLength:24}),policy=field(f,'Synthetic opening policy reference',{required:false,pattern:'fixture-policy-[a-z0-9_-]{1,60}'}),session=field(f,'Synthetic session reference',{required:false,pattern:'fixture-session-[a-z0-9_-]{1,60}'}),reason=field(f,'Synthetic event reason reference',{pattern:'fixture-event-[a-z0-9_-]{1,70}'}),review=reviewed(f);
 const toggle=(input,yes)=>{input.parentElement.hidden=!yes;input.disabled=!yes;input.required=yes;};
 const update=()=>{const a=choice.value;toggle(amount,['use','waste'].includes(a));toggle(discard,a==='open');toggle(policy,a==='open');toggle(session,['open','use'].includes(a));review.checked=false;};choice.addEventListener('change',update);update();
 formAction(f,'Save reviewed inventory action',review,status,()=>{const a=choice.value;if(!actions.includes(a))throw Error('Unknown action');
  write(root+'container/change',{qr,request_id:crypto.randomUUID(),expected_revision:v.revision,action:a,quantity_units:['use','waste'].includes(a)?integer(amount.value,1,v.remaining_units):null,unit:['use','waste'].includes(a)?v.unit:null,discard_at:a==='open'?utc(discard.value):null,policy_ref:a==='open'?fixtureRef(policy.value,'fixture-policy-'):null,session_ref:['open','use'].includes(a)?fixtureRef(session.value,'fixture-session-'):null,reason_ref:fixtureRef(reason.value,'fixture-event-'),reviewed:true});
 });s.append(el('h3','Reviewed inventory action'),el('p','Inventory simulation only. No administration or permission to treat is established.','fine'),f);
}
export function renderMedicationWorkspace({parent,overview,catalog,identified,history,code,receipt,role,write,status,selectCode,renderScanner}){
 const admin=['owner','manager'].includes(role);
 const s=section(parent,'Medication stock and alerts','medication-overview');
 s.append(el('p','Protected synthetic workspace. No actual administration, clinical clearance, real patient data or purchasing. Counts are containers; unlike medication units are never summed.','fine'));
 pair(s,'Inventory integrity',overview.integrity_ok?'Verified in synthetic ledger':'Review required');
 for(const [label,key] of [['Products','product_count'],['Physical remaining containers','physical_remaining_count'],['Unheld unopened containers','unheld_unopened_count'],['Held containers','held_count']])pair(s,label,overview.counts[key]);
 for(const [label,key] of [['Reorder review','reorder_product_count'],['Expiry review','expiry_review_count'],['Passed deadlines','deadline_passed_count'],['Recalled physical containers','recalled_physical_count'],['Pending inventory review','pending_inventory_review_count']])pair(s,label,overview.alerts[key]);
 table(s,['Product','Physical containers','Held','Reorder review','Exact quantity groups'],overview.products.map(p=>[p.description+' · '+p.sku,p.physical_remaining_count,p.held_count,p.alerts.reorder_review_needed?'Review needed':'—',p.quantity_groups.map(g=>g.unit).join(', ')]));
 if(admin)renderMedicationValuation(s,overview);
 renderScanner();
 const found=section(parent,'Verified medication identification','medication-identified');
 if(!identified)found.append(el('p','Review a medication code to request canonical identification.'));
 else if(identified.status==='mapped_for_review'){pair(found,'Verified catalog match',identified.sku);pair(found,'Catalog revision',identified.revision);found.append(el('p','Mapping is for review only. No clinical authorization.','fine'));}
 else if(identified.status==='container_found'){
  const v=identified.container;pair(found,'Medication',v.sku);pair(found,'Label evidence',v.label_ref);pair(found,'Lot',v.lot);pair(found,'Expiration',v.expires_on);pair(found,'Beyond-use deadline',v.bud_at);pair(found,'Opened',v.opened_at);pair(found,'Reviewed discard deadline',v.discard_at);pair(found,'State',human(v.state));pair(found,'Hold reason',human(v.hold_reason));pair(found,'Remaining quantity',v.remaining_units+' '+v.unit);pair(found,'Used quantity (simulated)',v.used_units+' '+v.unit);pair(found,'Non-use loss quantity',v.wasted_units+' '+v.unit);pair(found,'Container revision',v.revision);
  if(admin)pair(found,'Acquisition cost',money(v.acquisition_cost_cents));
  lifecycle(found,v,role,code,write,status);found.append(el('h3','Retained container history'));
  table(found,['Revision','Action','State','Time','Event reference','Shortage quantity'],(history?.records??[]).map(r=>[r.revision,human(r.action),human(r.state),r.occurred_at,r.request_id,r.result?.inventory_loss_delta??'—']));
 }else found.append(el('p','Unresolved medication code. Verify the exact label manually. No stock action or clinical authorization.'));
 if(receipt&&admin){const r=section(parent,'Saved receipt and individual vial codes','medication-receipt');pair(r,'Receipt reference',receipt.receipt_id);pair(r,'Lot',receipt.lot);r.append(el('p','Each code identifies a single synthetic container. No clinical authorization.','fine'));table(r,['Individual vial code','Position','Review'],receipt.containers.map(v=>[v.qr,v.position,button('Review vial '+v.position,()=>selectCode(v.qr))]));}
 const c=section(parent,'Medication catalog','medication-catalog');table(c,['Product','Revision','Review status','Label evidence','Unit'],catalog.records.map(r=>[r.sku,r.revision,human(r.status),r.evidence?.label_ref,r.evidence?.unit]));
 if(admin)receiving(parent,catalog,write,status);
}
