import {drawCheckinQr} from '/checkin-camera.mjs';
import {parseMedicationCode} from '/medication-code.mjs';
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
 if(report.supplier_coverage){const c=report.supplier_coverage;const coverage=el('div');coverage.append(el('h3','Supplier expense coverage (nonadditive)'));pair(coverage,'Matched supplier expenses',money(c.matched_expense_cents));pair(coverage,'Matched receipt acquisitions',money(c.matched_receipt_cents));pair(coverage,'Unmatched known receipt acquisitions',money(c.unmatched_known_receipt_cents));pair(coverage,'Unmatched existing supplier expenses',money(c.unmatched_expense_cents));pair(coverage,'Receipt containers with unknown cost',c.unknown_receipt_containers);pair(coverage,'Pending supplier reviews',c.pending_review_count);pair(coverage,'Invalid active matches requiring review',c.invalid_active_match_count);coverage.append(el('p','Matched expenses and matched receipt acquisitions describe the same evidence, not two expenses.','fine'));s.append(coverage);}
 if(Object.hasOwn(report,'additional_expense_cents'))pair(s,'Additional expense posted',money(report.additional_expense_cents));
 parent.append(s);
}

function fillRecordReference(input,id){input.value=uuid(id);input.dispatchEvent(new Event('input',{bubbles:true}));}
function directoryPicker(parent,{kind,title,read,status,onSelect,describe}){
 const details=el('details','','medication-directory-picker');details.append(el('summary',title));
 const search=namedField(details,'Search '+title.toLowerCase(),{required:false,maxLength:80}),result=el('div'),selection=el('p','','fine');
 search.placeholder='Name, SKU, lot or reference';
 const load=(after=null,query=search.value.trim())=>{
  if(query.length>80||/[\u0000-\u001f\u007f-\u009f]/.test(query)){status('Enter a bounded record search.');return;}
  result.replaceChildren();read(root+'directory',{kind,after,search:query},data=>{
   if(!details.isConnected||data.kind!==kind)return;
   result.replaceChildren();
   if(!data.records.length)result.append(el('p','No matching canonical records.','fine'));
   else{
    const select=namedField(result,title+' record',{required:false,options:[['','Select existing record'],...data.records.map(r=>[r.id,describe(r)])]});
    result.append(button('Choose '+title.toLowerCase()+' record',()=>{
     const r=data.records.find(r=>r.id===select.value);if(!r){status('Select an existing canonical record first.');return;}
     if(onSelect(r)!==false){selection.textContent='Selected: '+describe(r);details.open=false;}
    }));
   }
   if(data.next_cursor)result.append(button('Next records',()=>load(data.next_cursor,query)));
   if(after)result.append(button('First records',()=>load(null,query)));
   result.append(el('p','Current evidence for review only. The server rechecks all eligibility, revisions and independent approvals when a reviewed action is submitted.','fine'));
  });
 };
 details.append(button('Find '+title.toLowerCase(),()=>load()),result,selection);
 search.addEventListener('input',()=>result.replaceChildren());
 parent.append(details);
}
const describeExpense=r=>(r.vendor_name??'Supplier unavailable')+' · '+money(r.amount_cents)+' · '+r.incurred_on+' · '+human(r.status)+' / '+human(r.match_status)+(r.eligible_expense_evidence?'':' · stale evidence, review required')+' · '+r.id;
const describeReceipt=r=>r.receipt_ref+' · '+r.sku+' · '+r.lot+' · '+(r.vendor_name??'Supplier unavailable')+' · '+money(r.total_cost_cents)+' · '+human(r.match_status)+(r.legacy_expense_id?' · existing expense link':'')+' · '+r.id;

function receiving(parent,catalog,write,read,status){
 const approved=catalog.records.filter(r=>r.status==='approved'),s=section(parent,'Receive medication containers','medication-receiving');
 s.append(el('p','Only approved invented catalog evidence is eligible. Record the exact label, expiry and BUD; no clinical clearance is provided.','fine'));
 if(!approved.length){s.append(el('p','No approved medication products.'));return;}
 const f=el('form'),product=field(f,'Approved medication product',{options:[['','Select product'],...approved.map(r=>[r.item_id,r.sku+' · revision '+r.revision])]}),receipt=field(f,'Synthetic receipt reference',{pattern:'fixture-receipt-[a-z0-9_-]{1,70}'}),lot=field(f,'Synthetic lot',{pattern:'FIXTURE-LOT-[A-Z0-9_-]{1,8}'}),expiry=field(f,'Label expiration date',{type:'date'}),bud=field(f,'Label beyond-use timestamp (UTC)',{maxLength:24}),storage=field(f,'Synthetic storage evidence reference',{pattern:'fixture-storage-[a-z0-9_-]{1,60}'}),qty=field(f,'Number of containers',{type:'number',min:1,max:100,step:1}),serials=field(f,'Serials, comma separated (blank if none)',{required:false,maxLength:2800}),cost=field(f,'Total acquisition cost in cents (blank if unknown)',{type:'number',required:false,min:0,max:1000000000,step:1}),expense=field(f,'Existing expense reference (optional)',{required:false,maxLength:36}),review=reviewed(f);
 directoryPicker(f,{kind:'expenses',title:'Receiving expense',read,status,describe:describeExpense,onSelect:r=>{if(!r.eligible_expense_evidence){status('Review current eligible expense evidence first.');return false;}fillRecordReference(expense,r.id);review.checked=false;}});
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

const uuid=value=>{if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value))throw Error('Exact existing record reference required');return value.toLowerCase();};
function namedField(form,label,options){const input=field(form,label,options);input.setAttribute('aria-label',label);return input;}
function reviewCurrentForm(form){const check=reviewed(form);form.addEventListener('input',e=>{if(e.target!==check)check.checked=false;});form.addEventListener('change',e=>{if(e.target!==check)check.checked=false;});return check;}
function catalogEvidence(parent,e){if(!e)return;for(const [label,key] of [['Supplier reference','vendor_id'],['Label reference','label_ref'],['Supplier product code','supplier_code'],['GTIN','gtin'],['Container classification','container_type'],['Exact quantity unit','unit'],['Quantity per container','quantity_units']])pair(parent,label,e[key]??'Not verified');}
function catalogReview(parent,catalog,write,read,status){
 const s=section(parent,'Catalog evidence and independent review','medication-catalog-review');
 s.append(el('p','Existing canonical inventory and supplier references only. Use invented label evidence in this review environment. Catalog mapping does not establish clinical authorization.','fine'));
 const f=el('form'),item=namedField(f,'Canonical inventory item reference',{maxLength:36}),vendor=namedField(f,'Canonical supplier reference',{maxLength:36}),label=namedField(f,'Synthetic label evidence reference',{pattern:'fixture-label-[a-z0-9_-]{1,60}'}),supplier=namedField(f,'Synthetic supplier product code',{pattern:'FIXTURE-MED-[A-Z0-9_-]{1,60}'}),gtin=namedField(f,'GTIN if verified (optional)',{required:false,maxLength:14,pattern:'[0-9]{14}'}),type=namedField(f,'Container classification',{options:[['','Select classification'],['sdv','Single-dose vial'],['mdv','Multi-dose vial']]}),unit=namedField(f,'Catalog quantity unit',{options:[['','Select exact unit'],['microliter','Microliter'],['each','Each']]}),quantity=namedField(f,'Exact quantity per container',{type:'number',min:1,max:999999999,step:1}),current=el('p','Enter an existing inventory reference to review its catalog state.','fine');
 f.append(current);item.addEventListener('input',()=>{const r=catalog.records.find(x=>x.item_id===item.value.toLowerCase());current.textContent=r?'Current catalog: '+r.sku+', '+r.status+', revision '+r.revision:'No matching catalog revision in this current snapshot. Server must verify the existing inventory reference.';});
 directoryPicker(f,{kind:'products',title:'Catalog product',read,status,describe:r=>r.sku+' · '+r.description+' · '+human(r.catalog_status),onSelect:r=>{fillRecordReference(item,r.id);}});
 directoryPicker(f,{kind:'suppliers',title:'Catalog supplier',read,status,describe:r=>r.name+' · '+r.id,onSelect:r=>{fillRecordReference(vendor,r.id);}});
 const check=reviewCurrentForm(f);
 formAction(f,'Propose catalog evidence',check,status,()=>{const id=uuid(item.value),r=catalog.records.find(x=>x.item_id===id);if(r&&!['retired','rejected'].includes(r.status))throw Error('Retire or review existing record first');write(root+'catalog/change',{item_id:id,request_id:crypto.randomUUID(),expected_revision:r?.revision??0,action:'propose',evidence:{vendor_id:uuid(vendor.value),label_ref:fixtureRef(label.value,'fixture-label-'),supplier_code:supplier.value,gtin:gtin.value||null,container_type:type.value,unit:unit.value,quantity_units:integer(quantity.value,1,999999999)},reviewed:true});});
 s.append(f,el('h3','Current records and retained revisions'));
 const chooser=el('form'),selected=namedField(chooser,'Catalog record to review',{options:[['','Select catalog record'],...catalog.records.map(r=>[r.item_id,r.sku+' · '+r.status+' · revision '+r.revision])]}),detail=el('div');
 chooser.addEventListener('submit',e=>e.preventDefault());s.append(chooser,detail);
 const draw=()=>{detail.replaceChildren();const r=catalog.records.find(x=>x.item_id===selected.value);if(!r)return;
  pair(detail,'Canonical inventory item reference',r.item_id);pair(detail,'Current revision',r.revision);pair(detail,'Current status',r.status);catalogEvidence(detail,r.evidence);
  if(['pending','approved'].includes(r.status)){const reviewForm=el('form');reviewForm.append(el('p',r.status==='pending'?'A different authorized administrator must independently review the retained proposal.':'Retirement preserves prior catalog evidence and does not clear any lot hold.','fine'));const reviewed=reviewCurrentForm(reviewForm);
   const actions=r.status==='pending'?[['approve','Approve catalog proposal'],['reject','Reject catalog proposal']]:[['retire','Retire catalog mapping']];
   for(const [action,title] of actions)formAction(reviewForm,title,reviewed,status,()=>write(root+'catalog/change',{item_id:r.item_id,request_id:crypto.randomUUID(),expected_revision:r.revision,action,evidence:{},reviewed:true}));
   detail.append(reviewForm);
  }
  const history=el('div');history.id='medication-catalog-history';
  detail.append(button('Load catalog history',()=>{history.replaceChildren();read(root+'catalog/history?'+new URLSearchParams({item_id:r.item_id}),undefined,result=>{
    history.replaceChildren(el('h3','Retained catalog evidence'));
    for(const revision of result.records){const block=el('div','','workforce-record');pair(block,'Revision',revision.revision);pair(block,'Action',revision.action);pair(block,'Status',revision.status);pair(block,'Actor reference',revision.actor_id);pair(block,'Proposer reference',revision.proposer_id);pair(block,'Request reference',revision.request_id);pair(block,'Recorded at',revision.occurred_at);catalogEvidence(block,revision.evidence);history.append(block);}
   });}),history);
 };
 selected.addEventListener('change',draw);
}
function recallRegister(parent,catalog,initial,admin,write,read,status,selectCode){
 const s=section(parent,'Persistent medication lot recalls','medication-recall-register');
 s.append(el('p','A retained lot hold blocks future receiving and simulated use. A recall notice is not physical disposal or clinical clearance. Counts below reflect the original notice; affected-container lookup shows current retained stock.','fine'));
 if(admin){
  const f=el('form'),item=namedField(f,'Recall inventory item reference',{maxLength:36}),rev=namedField(f,'Previously approved catalog revision',{type:'number',min:1,max:2147483646,step:1}),lot=namedField(f,'Recalled lot',{pattern:'FIXTURE-LOT-[A-Z0-9_-]{1,8}'}),source=namedField(f,'Synthetic recall source reference',{pattern:'fixture-recall-[a-z0-9_-]{1,70}'}),check=reviewCurrentForm(f);
  const known=catalog.records.filter(r=>r.status==='approved');
  if(known.length){const options=el('div');options.append(el('p','Choose a current approved product, or enter a previously approved revision from retained catalog history.','fine'));
   const pick=namedField(options,'Approved recall product',{required:false,options:[['','Select current approved product'],...known.map(r=>[r.item_id,r.sku+' · revision '+r.revision])]});
   pick.addEventListener('change',()=>{const r=known.find(r=>r.item_id===pick.value);if(r){item.value=r.item_id;rev.value=r.revision;check.checked=false;}});s.append(options);
  }
  formAction(f,'Record reviewed lot recall',check,status,()=>write(root+'recalls/record',{item_id:uuid(item.value),request_id:crypto.randomUUID(),catalog_revision:integer(rev.value,1,2147483646),lot:lot.value,source_ref:fixtureRef(source.value,'fixture-recall-'),reviewed:true}));s.append(f);
 }
 const list=el('div'),affected=el('div');affected.id='medication-recall-affected';s.append(list,affected);
 const showAffected=(id,after=null)=>{affected.replaceChildren();read(root+'recalls/affected',{recall_id:id,after},data=>{
  affected.replaceChildren(el('h3','Affected containers for '+data.recall.lot));
  table(affected,['Vial reference','State','Remaining','Previously used','Non-use loss','Review'],data.records.map(v=>[v.vial_id,human(v.state),v.remaining_units+' '+v.unit,v.used_units+' '+v.unit,v.wasted_units+' '+v.unit,button('Review affected vial',()=>selectCode(v.qr))]));
  if(data.next_cursor)affected.append(el('p','More affected containers are retained.','fine'),button('Next affected containers',()=>showAffected(id,data.next_cursor)));
  if(after)affected.append(button('First affected containers',()=>showAffected(id)));
 });};
 const draw=(data,after=null)=>{list.replaceChildren();affected.replaceChildren();
  table(list,['Product reference','Lot','Source','Recorded','Affected at notice','Hold','Review'],data.records.map(r=>[catalog.records.find(c=>c.item_id===r.item_id)?.sku??r.item_id,r.lot,r.source_ref,r.recorded_at,r.affected_count,r.hold_active?'Active':'Review required',button('Review affected containers',()=>showAffected(r.recall_id))]));
  if(data.next_cursor)list.append(el('p','More recall notices are retained.','fine'),button('Next recall notices',()=>read(root+'recalls?'+new URLSearchParams({after:data.next_cursor}),undefined,next=>draw(next,data.next_cursor))));
  if(after)list.append(button('First recall notices',()=>read(root+'recalls',undefined,next=>draw(next))));
 };
 draw(initial);
}
function thresholdReview(parent,overview,catalog,write,read,status){
 const s=section(parent,'Independent reorder threshold review','medication-threshold-review');
 s.append(el('p','Thresholds are whole unopened-container counts, not medication doses. Only independent approval changes the existing inventory threshold. No automatic purchase or notification.','fine'));
 const options=el('form'),selected=namedField(options,'Reorder threshold product',{options:[['','Select product'],...overview.products.map(p=>[p.item_id,p.sku])]}),detail=el('div');options.addEventListener('submit',e=>e.preventDefault());s.append(options,detail);
 selected.addEventListener('change',()=>{detail.replaceChildren();const p=overview.products.find(p=>p.item_id===selected.value);if(!p)return;
  pair(detail,'Current reorder threshold',p.alerts.reorder_threshold);pair(detail,'Unheld unopened containers',p.unheld_unopened_count);pair(detail,'Review revision',p.threshold_revision);
  const current=p.threshold_review;
  if(current?.status==='pending'){
   const f=el('form');pair(f,'Proposed threshold',current.new_threshold);pair(f,'Original threshold',current.old_threshold);pair(f,'Retained reason',current.reason_ref);pair(f,'Proposer reference',current.proposer_id);f.append(el('p','Independent administrator decision required.','fine'));const check=reviewCurrentForm(f);
   for(const [action,title] of [['approve','Approve threshold proposal'],['reject','Reject threshold proposal']])formAction(f,title,check,status,()=>write(root+'threshold/change',{item_id:p.item_id,request_id:crypto.randomUUID(),expected_revision:current.revision,action,old_threshold:current.old_threshold,new_threshold:current.new_threshold,reason_ref:current.reason_ref,reviewed:true}));
   detail.append(f);
  }else if(catalog.records.some(r=>r.item_id===p.item_id&&r.status==='approved')){
   const f=el('form'),value=namedField(f,'Proposed reorder threshold',{type:'number',min:0,max:100000,step:1}),reason=namedField(f,'Synthetic threshold reason reference',{pattern:'fixture-threshold-[a-z0-9_-]{1,60}'}),check=reviewCurrentForm(f);
   formAction(f,'Propose reorder threshold',check,status,()=>{const next=integer(value.value,0,100000);if(next===p.alerts.reorder_threshold)throw Error('New threshold required');write(root+'threshold/change',{item_id:p.item_id,request_id:crypto.randomUUID(),expected_revision:p.threshold_revision,action:'propose',old_threshold:p.alerts.reorder_threshold,new_threshold:next,reason_ref:fixtureRef(reason.value,'fixture-threshold-'),reviewed:true});});detail.append(f);
  }else detail.append(el('p','No current approved catalog mapping. New threshold proposal unavailable.'));
  const history=el('div');history.id='medication-threshold-history';detail.append(button('Load threshold history',()=>{history.replaceChildren();read(root+'threshold/history?'+new URLSearchParams({item_id:p.item_id}),undefined,data=>{
   history.replaceChildren(el('h3','Retained threshold review history'));
   table(history,['Revision','Action','Status','Old','Proposed','Reason','Actor','Request','Recorded'],data.records.map(r=>[r.revision,r.action,r.status,r.old_threshold,r.new_threshold,r.reason_ref,r.actor_id,r.request_id,r.occurred_at]));
  });}),history);
 });
}


function currentReviewRecords(records,key){
 const latest=new Map();
 for(const r of records)if(!latest.has(r[key])||latest.get(r[key]).revision<r.revision)latest.set(r[key],r);
 return [...latest.values()];
}
function reviewHistory(parent,title,id,records,kind){
 const h=el('div');h.id=id;h.append(el('h3',title));
 const correction=kind==='correction';
 table(h,['Review reference','Review revision','Status','Container revision','Original quantity','Proposed quantity','Evidence reference','Actor','Proposer','Request','Recorded','Applied revision'],records.map(r=>[correction?r.correction_id:r.count_id,r.revision,r.status,r.expected_container_revision,correction?r.original_used+' used / '+r.original_wasted+' waste '+r.unit:r.prior_remaining+' '+r.unit,correction?r.corrected_used+' used / '+r.corrected_wasted+' waste '+r.unit:r.observed_remaining+' '+r.unit,correction?r.reason_ref:r.source_ref,r.actor_id,r.proposer_id,r.request_id,r.occurred_at,r.applied_revision??'Not applied']));
 parent.append(h);
}
function correctionReview(parent,v,qr,history,data,write,status){
 const s=section(parent,'Independent simulated quantity correction','medication-correction-review');
 s.append(el('p','Correct only a retained simulated use event. The original total used plus wasted must remain unchanged. This never changes physical remaining stock, confirms administration or authorizes treatment.','fine'));
 pair(s,'Current container revision',v.revision);pair(s,'Physical remaining quantity',v.remaining_units+' '+v.unit);
 const current=currentReviewRecords(data.records,'correction_id');
 const eligible=(history?.records??[]).filter(r=>r.action==='use'&&Number.isSafeInteger(r.result?.used_delta)&&r.result.used_delta>0&&Number.isSafeInteger(r.result?.waste_delta)&&r.result.waste_delta>=0&&!current.some(p=>p.target_revision===r.revision&&['pending','approved'].includes(p.status)));
 if(eligible.length){
  const f=el('form'),target=namedField(f,'Original simulated use event',{options:[['','Select original use event'],...eligible.map(r=>[String(r.revision),'Revision '+r.revision+' · '+r.result.used_delta+' used / '+r.result.waste_delta+' waste '+v.unit])]}),original=el('p','Select the exact retained use event.','fine');
  f.append(original);
  const used=namedField(f,'Corrected simulated used quantity',{type:'number',min:0,max:999999999,step:1}),wasted=namedField(f,'Corrected physical waste quantity',{type:'number',min:0,max:999999999,step:1}),reason=namedField(f,'Synthetic correction evidence reference',{pattern:'fixture-correction-[a-z0-9_-]{1,70}'}),check=reviewCurrentForm(f);
  target.addEventListener('change',()=>{const r=eligible.find(r=>String(r.revision)===target.value);original.textContent=r?'Original recorded allocation: '+r.result.used_delta+' used + '+r.result.waste_delta+' waste = '+(r.result.used_delta+r.result.waste_delta)+' '+v.unit:'Select the exact retained use event.';used.value=r?String(r.result.used_delta):'';wasted.value=r?String(r.result.waste_delta):'';if(r){used.max=wasted.max=String(r.result.used_delta+r.result.waste_delta);}check.checked=false;});
  formAction(f,'Propose quantity correction',check,status,()=>{
   const r=eligible.find(r=>String(r.revision)===target.value);if(!r)throw Error('Retained event required');
   const total=r.result.used_delta+r.result.waste_delta,u=integer(used.value,0,total),w=integer(wasted.value,0,total);
   if(u+w!==total||u===r.result.used_delta)throw Error('Exact conserved changed allocation required');
   write(root+'correction',{qr,correction_id:crypto.randomUUID(),request_id:crypto.randomUUID(),target_revision:r.revision,expected_container_revision:v.revision,action:'propose',corrected_used:u,corrected_wasted:w,unit:v.unit,reason_ref:fixtureRef(reason.value,'fixture-correction-'),reviewed:true});
  });s.append(f);
 }else s.append(el('p','No original simulated use event is eligible for a new correction in this snapshot.'));
 for(const r of current.filter(r=>r.status==='pending')){
  const f=el('form');f.append(el('h3','Pending quantity correction'));pair(f,'Review reference',r.correction_id);pair(f,'Original use revision',r.target_revision);pair(f,'Reviewed container revision',r.expected_container_revision);pair(f,'Original allocation',r.original_used+' used / '+r.original_wasted+' waste '+r.unit);pair(f,'Proposed allocation',r.corrected_used+' used / '+r.corrected_wasted+' waste '+r.unit);pair(f,'Proposer reference',r.proposer_id);pair(f,'Retained reason',r.reason_ref);
  const fresh=r.expected_container_revision===v.revision;
  f.append(el('p',fresh?'A different authorized administrator must independently decide this exact proposal.':'Container revision changed. Approval requires a fresh proposal; reject the stale proposal without rebasing.','fine'));
  const check=reviewCurrentForm(f),decide=action=>write(root+'correction',{qr,correction_id:r.correction_id,request_id:crypto.randomUUID(),target_revision:r.target_revision,expected_container_revision:r.expected_container_revision,action,corrected_used:r.corrected_used,corrected_wasted:r.corrected_wasted,unit:r.unit,reason_ref:r.reason_ref,reviewed:true});
  if(fresh)formAction(f,'Approve quantity correction',check,status,()=>decide('approve'));
  formAction(f,'Reject quantity correction',check,status,()=>decide('reject'));s.append(f);
 }
 reviewHistory(s,'Retained quantity correction history','medication-correction-history',data.records,'correction');
}
function physicalCountReview(parent,v,qr,data,write,status){
 const s=section(parent,'Independent physical shortage review','medication-count-review');
 s.append(el('p','A retained quarantine, recall or expired container state is required before a shortage proposal. A count never restores quantity, releases a safety hold, confirms administration or attests physical disposal.','fine'));
 pair(s,'Current container state',human(v.state));pair(s,'Current container revision',v.revision);pair(s,'Recorded physical remaining quantity',v.remaining_units+' '+v.unit);
 const current=currentReviewRecords(data.records,'count_id'),pending=current.filter(r=>r.status==='pending');
 if(['quarantined','recalled','expired'].includes(v.state)&&v.remaining_units>0&&!pending.length){
  const f=el('form'),observed=namedField(f,'Observed physical remaining quantity',{type:'number',min:0,max:v.remaining_units-1,step:1}),source=namedField(f,'Synthetic physical count evidence reference',{pattern:'fixture-count-[a-z0-9_-]{1,70}'}),check=reviewCurrentForm(f);
  formAction(f,'Propose physical shortage',check,status,()=>write(root+'physical-count',{qr,count_id:crypto.randomUUID(),request_id:crypto.randomUUID(),expected_container_revision:v.revision,action:'propose',observed_remaining:integer(observed.value,0,v.remaining_units-1),unit:v.unit,source_ref:fixtureRef(source.value,'fixture-count-'),reviewed:true}));s.append(f);
 }else s.append(el('p',pending.length?'Resolve the retained pending count review before proposing another.':'New shortage proposal unavailable: positive remaining quantity and a retained safety-held state are required.'));
 for(const r of pending){
  const f=el('form');f.append(el('h3','Pending physical shortage review'));pair(f,'Review reference',r.count_id);pair(f,'Reviewed container revision',r.expected_container_revision);pair(f,'Original remaining quantity',r.prior_remaining+' '+r.unit);pair(f,'Observed remaining quantity',r.observed_remaining+' '+r.unit);pair(f,'Proposed inventory shortage',(r.prior_remaining-r.observed_remaining)+' '+r.unit);pair(f,'Proposer reference',r.proposer_id);pair(f,'Retained source',r.source_ref);
  const fresh=r.expected_container_revision===v.revision&&r.prior_remaining===v.remaining_units&&['quarantined','recalled','expired'].includes(v.state);
  f.append(el('p',fresh?'Independent administrator approval is required to post the shortage.':'Container evidence changed. Reject the stale proposal without rebasing.','fine'));
  const check=reviewCurrentForm(f),decide=action=>write(root+'physical-count',{qr,count_id:r.count_id,request_id:crypto.randomUUID(),expected_container_revision:r.expected_container_revision,action,observed_remaining:r.observed_remaining,unit:r.unit,source_ref:r.source_ref,reviewed:true});
  if(fresh)formAction(f,'Approve physical shortage',check,status,()=>decide('approve'));
  formAction(f,'Reject physical shortage',check,status,()=>decide('reject'));s.append(f);
 }
 reviewHistory(s,'Retained physical shortage history','medication-count-history',data.records,'count');
}


function supplierReview(parent,selected,data,identified,receipt,write,read,status,selectExpense){
 const s=section(parent,'Medication supplier expense reconciliation','medication-supplier-review');
 s.append(el('p','Reconcile existing approved or paid IV inventory expenses against exact retained receipt lines. This review never creates a new expense, executes payment, changes stock or authorizes treatment. Review original synthetic invoice evidence before submitting.','fine'));
 const selector=el('form'),expense=namedField(selector,'Existing supplier expense reference',{maxLength:36,value:selected??''});
 selector.addEventListener('submit',e=>e.preventDefault());
 directoryPicker(selector,{kind:'expenses',title:'Supplier expense',read,status,describe:describeExpense,onSelect:r=>{fillRecordReference(expense,r.id);}});
 selector.append(button('Load supplier expense review',()=>{try{if(!selector.reportValidity())return;selectExpense(uuid(expense.value));}catch{status('Enter an exact existing expense reference.');}}));s.append(selector);
 if(!selected||!data){s.append(el('p','Select an existing expense reference to load its retained match history.','fine'));return;}
 pair(s,'Selected expense',selected);
 const current=data.records.at(-1);
 if(current){
  pair(s,'Match status',human(current.status));pair(s,'Current review revision',current.revision);pair(s,'Retained supplier reference',current.vendor_id);pair(s,'Retained matched amount',money(current.amount_cents));pair(s,'Retained receipt references',current.receipt_ids.join(', '));pair(s,'Proposer reference',current.proposer_id);pair(s,'Retained reason',current.reason_ref);
 }else s.append(el('p','No retained match history for this reference. This does not verify that an expense exists or is eligible.','fine'));
 if(!current||['released','rejected'].includes(current.status)){
  const f=el('form'),receipts=namedField(f,'Existing receipt references (comma separated)',{maxLength:3699}),options=el('div');
  f.append(options);
  const addReceipt=id=>{try{const valid=uuid(id),ids=receipts.value.trim()?receipts.value.split(',').map(v=>uuid(v.trim())):[];if(!ids.includes(valid)){if(ids.length>=100)throw Error('Too many references');receipts.value=[...ids,valid].join(',');receipts.dispatchEvent(new Event('input',{bubbles:true}));}return true;}catch{status('Review exact receipt references before adding another.');return false;}};
  const add=(id,label)=>{if(id)options.append(button(label,()=>addReceipt(id)));};
  directoryPicker(f,{kind:'receipts',title:'Supplier receipt',read,status,describe:describeReceipt,onSelect:r=>addReceipt(r.id)});
  if(identified?.status==='container_found')add(identified.container.receipt_id,'Add selected vial receipt');
  if(receipt?.receipt_id&&receipt.receipt_id!==identified?.container?.receipt_id)add(receipt.receipt_id,'Add latest received receipt');
  const reason=namedField(f,'Synthetic supplier match evidence reference',{pattern:'fixture-supplier-match-[a-z0-9_-]{1,60}'}),check=reviewCurrentForm(f);
  formAction(f,'Propose supplier match',check,status,()=>{const ids=receipts.value.split(',').map(v=>uuid(v.trim()));if(!ids.length||ids.length>100||new Set(ids).size!==ids.length)throw Error('Unique receipt references required');write(root+'supplier/change',{expense_id:selected,request_id:crypto.randomUUID(),expected_revision:current?.revision??0,action:'propose',receipt_ids:ids,reason_ref:fixtureRef(reason.value,'fixture-supplier-match-'),reviewed:true});});s.append(f);
 }else if(['pending','approved','release_pending'].includes(current.status)){
  const f=el('form');f.append(el('p',current.status==='approved'?'Propose a release of this exact retained match. Coverage is retained until a different authorized administrator approves the release.':'A different authorized administrator must independently decide this exact retained proposal. The server rechecks eligibility and the current revision.','fine'));
  const reason=namedField(f,'Synthetic supplier review evidence reference',{pattern:'fixture-supplier-match-[a-z0-9_-]{1,60}'}),check=reviewCurrentForm(f);
  const actions=current.status==='pending'?[['approve','Approve supplier match'],['reject','Reject supplier match']]:current.status==='approved'?[['propose_release','Propose supplier match release']]:[['approve_release','Approve supplier release'],['reject_release','Reject supplier release']];
  for(const [action,title] of actions)formAction(f,title,check,status,()=>write(root+'supplier/change',{expense_id:selected,request_id:crypto.randomUUID(),expected_revision:current.revision,action,receipt_ids:current.receipt_ids,reason_ref:fixtureRef(reason.value,'fixture-supplier-match-'),reviewed:true}));s.append(f);
 }
 const h=el('div');h.id='medication-supplier-history';h.append(el('h3','Retained supplier reconciliation history'));
 table(h,['Revision','Action','Status','Supplier','Amount','Receipt references','Reason','Actor','Proposer','Request','Recorded'],data.records.map(r=>[r.revision,human(r.action),human(r.status),r.vendor_id,money(r.amount_cents),r.receipt_ids.join(', '),r.reason_ref,r.actor_id,r.proposer_id,r.request_id,r.occurred_at]));
 s.append(h);
}


function previewVialLabel(parent,code,matrix,status){
 if(!CSS.supports('selector(:has(*))')){status('Isolated label printing is unavailable in this browser. Use a supported browser.');return;}
 if(parseMedicationCode(code).kind!=='clinic_vial'){status('Verified vial identity required.');return;}
 const canvas=el('canvas');canvas.setAttribute('role','img');canvas.setAttribute('aria-label','QR code for the selected synthetic medication vial');
 try{drawCheckinQr(canvas,matrix);}catch{status('Verified label matrix unavailable. Review the vial again.');return;}
 parent.querySelector('#medication-print-sheet')?.remove();
 const s=el('section','','panel medication-panel medication-label-preview');s.id='medication-print-sheet';s.tabIndex=-1;
 const controls=el('div','','medication-label-controls');controls.append(el('h2','Individual vial label preview'),el('p','Synthetic label only. Suggested 50 × 30 mm stock; verify printer size, margins and legibility locally. Never cover the original manufacturer label, concentration, lot, expiration or instructions. A QR code only identifies a retained container.','fine'));
 const label=el('div','','medication-label');label.append(canvas);
 const text=el('div','','medication-label-text');text.append(el('strong','SYNTHETIC — NOT FOR CLINICAL USE'),el('span',code,'medication-label-code'));label.append(text);
 controls.append(button('Print this vial label',()=>{if(!s.isConnected||parent.querySelector('#medication-print-sheet')!==s)return;try{window.print();}catch{status('Browser printing unavailable. Review the label.');}}),button('Close label preview',()=>s.remove()));
 s.append(controls,label);parent.prepend(s);s.focus();s.scrollIntoView({block:'start'});
}

export function renderMedicationWorkspace({parent,overview,catalog,recalls,identified,history,corrections,counts,supplierExpense,supplierHistory,code,receipt,role,write,read,status,selectCode,selectExpense,renderScanner}){
 const admin=['owner','manager'].includes(role);
 const s=section(parent,'Medication stock and alerts','medication-overview');
 s.append(el('p','Protected synthetic workspace. No actual administration, clinical clearance, real patient data or purchasing. Counts are containers; unlike medication units are never summed.','fine'));
 pair(s,'Inventory integrity',overview.integrity_ok?'Verified in synthetic ledger':'Review required');
 for(const [label,key] of [['Products','product_count'],['Physical remaining containers','physical_remaining_count'],['Unheld unopened containers','unheld_unopened_count'],['Held containers','held_count']])pair(s,label,overview.counts[key]);
 const alertBox=el('div','','medication-alerts');alertBox.id='medication-consolidated-alerts';alertBox.append(el('h3','Consolidated inventory review alerts'),el('p','Counts may overlap. Holds and review flags are not clearance, dose availability, purchasing instructions or notifications.','fine'));
 const alertKeys=[['Inventory discrepancies','discrepancy_product_count'],['Passed deadlines','deadline_passed_count'],['Recalled physical containers','recalled_physical_count'],['Expiry review','expiry_review_count'],['Catalog evidence review','catalog_review_product_count'],['Pending inventory review','pending_inventory_review_count'],['Pending threshold review','pending_threshold_count'],['Reorder review','reorder_product_count']];
 for(const [label,key] of alertKeys){const row=el('div','','medication-alert-row');row.append(el('span',label),el('strong',overview.alerts[key]??'Unavailable'));if(Number(overview.alerts[key])>0)row.classList.add('needs-review');alertBox.append(row);}
 s.append(alertBox);
 const flags=p=>{const a=p.alerts,labels=[];if(!p.integrity_ok)labels.push('Ledger discrepancy');if(a.recalled_physical_count>0)labels.push('Recalled '+a.recalled_physical_count);if(a.deadline_passed_count>0)labels.push('Passed deadline '+a.deadline_passed_count);if(a.expiry_review_count>0)labels.push('Expiry review '+a.expiry_review_count);if(a.catalog_review_needed)labels.push('Catalog review');if(a.pending_review_count>0)labels.push('Pending inventory review '+a.pending_review_count);if(p.threshold_review_pending)labels.push('Threshold decision pending');if(a.reorder_review_needed)labels.push('Reorder review');return labels.join(' · ')||'No listed review alerts';};
 table(s,['Product','Physical containers','Held','Inventory review alerts','Exact quantity groups'],overview.products.map(p=>[p.description+' · '+p.sku,p.physical_remaining_count,p.held_count,flags(p),p.quantity_groups.map(g=>g.unit).join(', ')]));
 if(admin)renderMedicationValuation(s,overview);
 renderScanner();
 const found=section(parent,'Verified medication identification','medication-identified');
 if(!identified)found.append(el('p','Review a medication code to request canonical identification.'));
 else if(identified.status==='mapped_for_review'){pair(found,'Verified catalog match',identified.sku);pair(found,'Catalog revision',identified.revision);found.append(el('p','Mapping is for review only. No clinical authorization.','fine'));}
 else if(identified.status==='container_found'){
  const v=identified.container;pair(found,'Medication',v.sku);pair(found,'Label evidence',v.label_ref);pair(found,'Lot',v.lot);pair(found,'Expiration',v.expires_on);pair(found,'Beyond-use deadline',v.bud_at);pair(found,'Opened',v.opened_at);pair(found,'Reviewed discard deadline',v.discard_at);pair(found,'State',human(v.state));pair(found,'Hold reason',human(v.hold_reason));pair(found,'Remaining quantity',v.remaining_units+' '+v.unit);pair(found,'Used quantity (simulated)',v.used_units+' '+v.unit);pair(found,'Non-use loss quantity',v.wasted_units+' '+v.unit);pair(found,'Container revision',v.revision);
  if(admin){pair(found,'Acquisition cost',money(v.acquisition_cost_cents));pair(found,'Retained receipt reference',v.receipt_id);if(v.qr_matrix)found.append(button('Preview retained vial label',()=>previewVialLabel(parent,code,v.qr_matrix,status)));}
  lifecycle(found,v,role,code,write,status);found.append(el('h3','Retained container history'));
  table(found,['Revision','Action','State','Time','Event reference','Shortage quantity'],(history?.records??[]).map(r=>[r.revision,human(r.action),human(r.state),r.occurred_at,r.request_id,r.result?.inventory_loss_delta??'—']));
 }else found.append(el('p','Unresolved medication code. Verify the exact label manually. No stock action or clinical authorization.'));
 if(admin&&identified?.status==='container_found'&&corrections&&counts){correctionReview(parent,identified.container,code,history,corrections,write,status);physicalCountReview(parent,identified.container,code,counts,write,status);}
 if(receipt&&admin){const r=section(parent,'Saved receipt and individual vial codes','medication-receipt');pair(r,'Receipt reference',receipt.receipt_id);pair(r,'Lot',receipt.lot);r.append(el('p','Each code identifies a single synthetic container. No clinical authorization.','fine'));table(r,['Individual vial code','Position','Review','Label'],receipt.containers.map(v=>[v.qr,v.position,button('Review vial '+v.position,()=>selectCode(v.qr)),v.qr_matrix?button('Preview label for vial '+v.position,()=>previewVialLabel(parent,v.qr,v.qr_matrix,status)):'Unavailable']));}
 const c=section(parent,'Medication catalog','medication-catalog');table(c,['Product','Revision','Review status','Label evidence','Unit'],catalog.records.map(r=>[r.sku,r.revision,human(r.status),r.evidence?.label_ref,r.evidence?.unit]));
 if(admin){receiving(parent,catalog,write,read,status);catalogReview(parent,catalog,write,read,status);}
 recallRegister(parent,catalog,recalls,admin,write,read,status,selectCode);
 if(admin){thresholdReview(parent,overview,catalog,write,read,status);supplierReview(parent,supplierExpense,supplierHistory,identified,receipt,write,read,status,selectExpense);}
}
