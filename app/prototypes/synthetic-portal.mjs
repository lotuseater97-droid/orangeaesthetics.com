// Loopback-only preview; server authorizes every API request. No credential persistence.
import {pendingRetail,clearImportedRetail} from '/cart-handoff.mjs';
import {drawCheckinQr,createCheckinScanner} from '/checkin-camera.mjs';
import {parseMedicationCode} from '/medication-code.mjs';
import {createMedicationScanner} from '/medication-camera.mjs';
import {renderMedicationWorkspace,renderMedicationValuation} from '/medication-workspace.mjs';
const hostedReview=document.documentElement.dataset.mode==='hosted-review';
const oidcEntrance=hostedReview&&document.documentElement.dataset.oidcEntrance==='true';
let hostedViews=[],hostedDrafts=false,hostedRegisterWrites=false,hostedInvoiceReview=false,hostedMedication=false,medicationCode='',medicationReceipt=null,medicationSupplierExpense='';
const $=id=>document.getElementById(id);
const nav=$('workspace-nav'),content=$('content'),status=$('status'),login=$('login-panel'),workspace=$('workspace'),retry=$('retry-write');
const roles={owner:['overview','appointments','tasks','inventory','invoices','expenses','audit'],manager:['appointments','tasks','inventory'],clinician:['appointments','tasks','inventory'],ma:['appointments','inventory'],member:['account']};
const labels={overview:'Overview',appointments:'Appointments',tasks:'Tasks',inventory:'Inventory',invoices:'Invoices',payments:'Payment receipts',expenses:'Expenses',audit:'Audit history',account:'My account',membership:'Membership',benefits:'IV benefits',memberVisits:'Appointments',receipts:'Receipts',cart:'My cart',customers:'Customers & marketing',guestHistory:'Guest skincare drafts',customerRecords:'Registered customers',pickups:'Skincare pickups (test)',memberCheckin:'My check-in',staffCheckin:'Member check-in',schedule:'Scheduling',callbacks:'Service requests',reception:'Daily reception',membershipReview:'Membership administration',commerceReview:'Orders & payments',paidIv:'Paid IV workflow (test)',staffTime:'Staff time & payroll (test)',retailStock:'Skincare inventory and pickup review',team:'Employee administration (test)',workforceRoster:'Employee administration (test)',workforceCalendar:'Workforce calendar',vendors:'Suppliers (test)',businessContacts:'Customer contacts',businessCatalog:'Service price register'};
let token='',role='',view='',epoch=0,busy=false,pending=null,registeredMember=false;
const memberViews=['account','membership','benefits','memberVisits','receipts','cart','memberCheckin'];
let planIntent=/^#plan-(wellness|performance|elite)$/.exec(location.hash)?.[1]??null;
let checkoutIntent=['#checkout','#checkout-login'].includes(location.hash)||!!planIntent;
let cartMode='edit',checkoutSimulation=false,commerceReview=false,retailOperations=false,procurementEnabled=false,paidIvFulfillment=false,staffTimekeeping=false,persistentExpenses=false,persistentRegisters=false;
let guestRetailEnabled=false,staffCheckinEnabled=false,scheduleEnabled=false,memberTimeSelection=false,scheduleDate='',checkinScanner=null;
let guestSearch='',guestOffset=0,accountSearch='',accountOffset=0,pickupOrder='',pickupOffset=0,callbackFilter='all',callbackSearch='',callbackOffset=0;
let workforceDate='',workforceView='week';
let receptionGeneration=0,receptionTimer=null,receptionController=null,arrivalSnapshot=null;
function stopCheckinCamera(message){if(checkinScanner){checkinScanner.stop(message);checkinScanner=null;}}
window.addEventListener('pagehide',()=>{stopCheckinCamera();stopReceptionPolling();});
window.addEventListener('pageshow',e=>{if(e.persisted&&token)startReceptionPolling();});
document.addEventListener('visibilitychange',()=>{
 if(document.hidden){
  checkinScanner?.stop('Camera stopped. Start again when ready.');
  clearTimeout(receptionTimer);receptionTimer=null;
  receptionController?.abort();
 }else queueReceptionPoll(0);
});
const activeViews=()=>{if(hostedReview)return [...hostedViews,...(['owner','manager','clinician','ma'].includes(role)?[hostedMedication?'medicationInventory':'medicationScan']:[])];const base=role==='member'&&registeredMember?memberViews:roles[role]??[];return [...base,...(persistentRegisters&&role==='owner'?['payments']:[]),...(persistentRegisters&&['owner','manager'].includes(role)?['team','vendors']:[]),...(guestRetailEnabled?['customers','customerRecords','membershipReview']:[]),...(procurementEnabled?['pickups']:[]),...(commerceReview?['commerceReview']:[]),...(paidIvFulfillment?['paidIv']:[]),...(staffTimekeeping?['staffTime']:[]),...(staffCheckinEnabled?['staffCheckin']:[]),...(scheduleEnabled?['callbacks','schedule','reception']:[])];};
const viewLabel=name=>name==='medicationInventory'?'Medication inventory':name==='medicationScan'?'Medication scan (review)':hostedReview&&name==='staffTime'?'Staff time & payroll preparation':hostedReview&&name==='pickups'?'Skincare pickups':name==='memberVisits'&&!memberTimeSelection?'Service requests':labels[name];
const el=(tag,text='',className='')=>{const node=document.createElement(tag);if(text!=='')node.textContent=String(text);if(className)node.className=className;return node;};
const money=cents=>Number.isSafeInteger(cents)?new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100):'Unavailable';
const human=value=>String(value??'—').replaceAll('_',' ');
const setStatus=message=>{status.textContent=message;};
const textDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}/.test(value)?value.replace('T',' ').replace('Z',' UTC'):'—';
class ApiError extends Error{constructor(status){super('Request failed');this.status=status;}}
async function api(path,{method='GET',body,key,credential=token,signal}={}){
 const headers={};if(credential&&!hostedReview)headers.authorization='Bearer '+credential;
 if(method==='POST'){headers['content-type']='application/json';if(key)headers['idempotency-key']=key;}
 const response=await fetch(path,{method,headers,signal,body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',credentials:hostedReview?'same-origin':'omit',redirect:'error',referrerPolicy:'no-referrer'});
 if(!response.ok)throw new ApiError(response.status);
 const data=await response.json();if(!hostedReview&&data?.synthetic!==true)throw Error('Unexpected response');return data;
}
function lock(value){busy=value;for(const b of nav.querySelectorAll('button'))b.disabled=value||!!pending;$('refresh').disabled=value||!!pending;$('reception-open-queue').disabled=value||!!pending;for(const control of content.querySelectorAll('button,input,select')){if(value&&!control.disabled){control.dataset.locked='true';control.disabled=true;}else if(!value&&!pending&&control.dataset.locked==='true'){delete control.dataset.locked;control.disabled=false;}}retry.disabled=value;}
function signout(message='Signed out.'){
 stopCheckinCamera();stopReceptionPolling();$('reception-requests').hidden=true;$('reception-requests-text').textContent='Checking callback queue…';
 if(registeredMember){planIntent=null;cartMode='edit';}checkoutSimulation=false;commerceReview=false;retailOperations=false;procurementEnabled=false;paidIvFulfillment=false;staffTimekeeping=false;persistentExpenses=false;persistentRegisters=false;
 guestSearch=accountSearch=pickupOrder=callbackSearch=businessContactSearch='';guestOffset=accountOffset=pickupOffset=callbackOffset=0;callbackFilter='all';guestRetailEnabled=false;staffCheckinEnabled=false;scheduleEnabled=false;memberTimeSelection=false;scheduleDate='';workforceDate='';workforceView='week';epoch++;token='';registeredMember=false;role='';view='';pending=null;busy=false;nav.replaceChildren();nav.hidden=true;content.replaceChildren();workspace.hidden=true;login.hidden=hostedReview;hostedViews=[];hostedDrafts=false;hostedRegisterWrites=false;hostedInvoiceReview=false;hostedMedication=false;medicationCode='';medicationReceipt=null;medicationSupplierExpense='';$('sign-out').hidden=true;$('role-label').textContent='Private workspace preview';$('fixture-token').value='';$('sign-in').disabled=false;retry.hidden=true;for(const id of ['member-login-password','member-signup-password'])$(id).value='';memberLock(false);setStatus(message);
}
// Read-only, foreground polling. Never refresh the entire workspace or submit a write.
function stopReceptionPolling(){
 receptionGeneration++;clearTimeout(receptionTimer);receptionTimer=null;
 receptionController?.abort();receptionController=null;arrivalSnapshot=null;
}
function queueReceptionPoll(delay=5000){
 if(!token||(!scheduleEnabled&&!staffCheckinEnabled)||document.hidden||receptionTimer!==null||receptionController)return;
 receptionTimer=setTimeout(()=>{receptionTimer=null;void pollReception();},delay);
}
function startReceptionPolling(){
 stopReceptionPolling();$('reception-requests').hidden=!scheduleEnabled;
 queueReceptionPoll(0);
}
function setReceptionText(id,message){const node=$(id);if(node&&node.textContent!==message)node.textContent=message;}
async function pollReception(){
 if(document.hidden||!token)return;
 if(busy||pending){queueReceptionPoll();return;}
 const generation=receptionGeneration,credential=token,viewStamp=epoch;
 const controller=new AbortController();receptionController=controller;
 const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(8000)]);
 const current=()=>generation===receptionGeneration&&credential===token&&!document.hidden&&!controller.signal.aborted;
 const arrivalCurrent=()=>current()&&view==='staffCheckin'&&epoch===viewStamp&&!busy&&!pending;
 try{
  const jobs=[];
  if(scheduleEnabled)jobs.push((async()=>{
   try{
    const {summary}=await api('/api/staff/service-requests/summary',{credential,signal});
    if(!Number.isSafeInteger(summary?.awaiting)||summary.awaiting<0||!Number.isSafeInteger(summary?.contacted)||summary.contacted<0)throw Error('Invalid callback counts');
    if(current())setReceptionText('reception-requests-text',summary.awaiting+' awaiting callback · '+summary.contacted+' contacted');
   }catch(e){if(current()){if(e.status===401)signout(errorText(e));else setReceptionText('reception-requests-text','Callback counts unavailable. Refresh or open the queue.');}}
  })());
  if(staffCheckinEnabled&&view==='staffCheckin')jobs.push((async()=>{
   try{
    const data=await api('/api/staff/check-in/history',{credential,signal});
    if(arrivalCurrent())updateArrivalTables(data);
   }catch(e){if(arrivalCurrent()){if(e.status===401)signout(errorText(e));else setReceptionText('arrival-refresh-status','Arrival list may be out of date. Refresh to retry.');}}
  })());
  await Promise.all(jobs);
 }finally{
  if(receptionController===controller){receptionController=null;queueReceptionPoll();}
 }
}
const errorText=e=>e.status===401?'Session expired or invalid. Sign in again.':e.status===403?'This action is not permitted.':e.status===409?'Record changed or request conflicts. Refresh and review.':e.status===400?'Invalid input. Review the fields.':e.status===404?'Record is unavailable.':e.status===429?'Too many demo attempts. Try again shortly.':'The local service could not confirm the request.';
function panel(title){const p=el('section','','panel');p.append(el('h2',title));content.append(p);return p;}
function table(parent,head,rows){if(!rows.length){parent.append(el('p','No records in this synthetic view.','empty'));return;}const wrap=el('div','','table-scroll'),t=el('table'),thead=el('thead'),tr=el('tr');for(const label of head){const th=el('th',label);th.scope='col';tr.append(th);}thead.append(tr);t.append(thead);const tbody=el('tbody');for(const row of rows){const r=el('tr');for(const item of row){const td=el('td');if(item instanceof Node)td.append(item);else td.textContent=String(item??'—');r.append(td);}tbody.append(r);}t.append(tbody);wrap.append(t);parent.append(wrap);}
const chip=value=>el('span',human(value),'status-chip');
function metric(grid,label,value){const card=el('div','','metric');card.append(el('span',label),el('strong',value));grid.append(card);}
function renderPeriodReport(parent,r){
 parent.replaceChildren(el('h3',r.start+' through '+r.end+(r.partial_period?' (through today)':'')));
 const cash=el('div','','metrics');
 for(const [label,value] of [['Gross recorded collections',r.cash.gross_cents],['Refunds recorded',r.cash.refund_cents],['Paid expenses with recorded dates',r.cash.expenses_cents],['Recorded net cash',r.cash.net_cash_before_other_costs_cents],['Earned recognition movement',r.movement.earned],['Membership recognition movement',r.movement.membership_earned],['Net FIFO cost movement',r.movement.retail_cost],['Reviewed IV direct cost movement',r.movement.iv_cost],['Known result after recorded costs (partial)',r.known_result_after_recorded_costs_cents]])metric(cash,label,money(value));
 if(r.labor)metric(cash,'Current approved wages by approval date',money(r.labor.known_approved_gross_cents));
 if(r.manual_recognition)metric(cash,'Reviewed manual receipt recognition movement',money(r.manual_recognition.movement.earned_cents));
 parent.append(cash,el('h3','Recognition balance movements'));
 if(r.manual_recognition){const m=r.manual_recognition;table(parent,['Other receipts','Opening','Movement','Closing'],Object.keys(m.opening).map(k=>[human(k),money(m.opening[k]),money(m.movement[k]),money(m.closing[k])]));}
 table(parent,['Balance','Opening','Movement','Closing'],[['Collected less refunds',r.opening.gross-r.opening.refunds,r.movement.gross-r.movement.refunds,r.closing.gross-r.closing.refunds],['Reviewed earned',r.opening.earned,r.movement.earned,r.closing.earned],['Deferred',r.opening.deferred,r.movement.deferred,r.closing.deferred],['Unresolved refund allocation',r.opening.unresolved,r.movement.unresolved,r.closing.unresolved]].map(([label,a,b,c])=>[label,money(a),money(b),money(c)]));
 parent.append(el('h3','Expense classification'));
 table(parent,['Category','Paid by payment date','Approved/paid by incurred date'],Object.keys(r.paid_expense_breakdown).map(k=>[human(k),money(r.paid_expense_breakdown[k]),money(r.incurred_expense_breakdown[k])]));
 if(r.merchant_coverage){const m=r.merchant_coverage;parent.append(el('h3','Current synthetic deposit coverage'));table(parent,['Evidence','Value'],[['Matched net',money(m.matched_net_cents)],['Unmatched eligible net',money(m.unmatched_eligible_net_cents)],['Unmatched payments',m.unmatched_payment_count],['Unsupported payments',m.unsupported_payment_count],['Stale batches',m.stale_batch_count]]);parent.append(el('p',m.basis,'fine'));}
 if(r.cash_deposit_coverage){const m=r.cash_deposit_coverage;parent.append(el('h3','Current gross cash/check deposit coverage'));table(parent,['Evidence','Value'],[['Matched gross',money(m.matched_gross_cents)],['Unmatched cash',money(m.unmatched_cash_cents)],['Unmatched checks',money(m.unmatched_check_cents)],['Unsupported receipts',m.unsupported_receipt_count],['Stale batches',m.stale_batch_count]]);parent.append(el('p',m.basis,'fine'));}
 parent.append(el('h3','Current supplier evidence (not a historical balance)'));supplierCoverage(parent,r.supplier_coverage);costCoverage(parent,r.cost_coverage);if(r.payroll_coverage){parent.append(el('h3','Current payroll expense evidence'));payrollCoverage(parent,r.payroll_coverage);}
 parent.append(el('p','Undated paid expense records: '+money(r.undated_paid_expense_cents)+'; other refunded payment records without dated refund evidence: '+money(r.other_refunded_payment_cents)+'; paid orders without settlement link: '+r.unlinked_paid_orders+'. These require review and are excluded from unsupported period totals.','fine'),el('p',r.basis,'fine'));
}
function renderHostedSupplierMatches(parent,x){
 const d=el('details');d.append(el('summary','Review supplier receipt matching'),el('p','Match only reviewed receipts from the named supplier. Unknown costs cannot be matched. No expense payment or inventory mutation.','fine'));
 const expense=timeSelect('Supplier expense to match',[['','Select approved supplier expense'],...x.expenses.map(e=>[e.id,e.id.slice(-8)+' · '+money(e.amount_cents)+' · '+e.incurred_on])]);d.append(expense);
 const choices=[];for(const r of x.receipts.filter(r=>r.amount_cents!==null)){
  const check=el('input'),label=el('label',r.sku+' · '+money(r.amount_cents)+' · '+r.id.slice(-8)+' ');check.type='checkbox';check.setAttribute('aria-label','Stock receipt '+r.id);label.append(check);d.append(label);choices.push([check,r.id]);
 }
 const f=financialReviewFields(d);d.append(action('Save reviewed supplier match',()=>{const receipt_ids=choices.filter(([check])=>check.checked).map(([,id])=>id);if(!expense.value||!receipt_ids.length||!f.check.checked||!f.note.value.trim()){setStatus('Select and review exact supplier evidence.');return;}beginWrite('/api/business/expenses/'+expense.value+'/supplier-match',{receipt_ids,review_note:f.note.value,reviewed:true});}));
 for(const v of x.records.filter(v=>v.active)){
  const box=el('details');box.append(el('summary','Release supplier match '+v.id.slice(-8)+' · '+money(v.matched_cents)+(v.current?'':' · stale')));const f=financialReviewFields(box);box.append(action('Release reviewed supplier match',()=>{if(!f.check.checked||!f.note.value.trim()){setStatus('Review the match correction.');return;}beginWrite('/api/business/expenses/'+v.id+'/supplier-release',{expected_match_id:v.review_id,review_note:f.note.value,reviewed:true});}));d.append(box);
 }
 if(!x.complete)d.append(el('p','Showing a bounded selection of evidence. Totals include the full supported current register.','fine'));parent.append(d);
}
function renderHostedPayrollMatches(parent,x){
 const d=el('details');d.append(el('summary','Review payroll expense matching'),el('p','Load the complete approved weekly gross preparation, then explicitly review the exact matching expense. No wages are paid.','fine'));
 const week=timeInput('date','Payroll match week beginning Monday'),expense=timeSelect('Gross payroll expense to match',[['','Select gross payroll expense'],...x.expenses.map(e=>[e.id,e.id.slice(-8)+' · '+money(e.amount_cents)+' · '+e.incurred_on])]),preview=el('p','No current export loaded.','fine');let prepared=null;
 week.addEventListener('change',()=>{prepared=null;preview.textContent='Load the selected week.';});
 d.append(week,expense,action('Load reviewed weekly gross',async()=>{if(busy||pending||!week.value)return;const stamp=epoch;lock(true);prepared=null;try{const {export:p}=await api('/api/owner/time/export?'+new URLSearchParams({week_start:week.value}));if(stamp===epoch){prepared=p;preview.textContent='Current approved gross: '+money(p.gross_preparation_cents);setStatus('Weekly gross loaded.');}}catch(e){if(stamp===epoch){preview.textContent='Complete current approval unavailable.';setStatus(errorText(e));}}finally{if(stamp===epoch)lock(false);}}),preview);
 const f=financialReviewFields(d);d.append(action('Save reviewed payroll match',()=>{if(!prepared||prepared.week_start!==week.value||!expense.value||!f.check.checked||!f.note.value.trim()){setStatus('Load current weekly approval and review the expense.');return;}beginWrite('/api/business/expenses/'+expense.value+'/payroll-match',{week_start:week.value,expected_match_id:x.records.find(v=>v.week_start===week.value)?.review_id??null,expected_approval_digest:prepared.approval_digest,review_note:f.note.value,reviewed:true});}));
 table(d,['Workweek','Expense','Gross','Current evidence'],x.records.map(v=>[v.week_start,v.id.slice(-8),money(v.matched_cents),v.current?'Current':'Stale']));if(!x.complete)d.append(el('p','Showing a bounded selection. Totals include the full supported current register.','fine'));parent.append(d);
}
function renderHostedPeriodReport(parent,r){
 parent.replaceChildren(el('h3',r.start+' through '+r.end+(r.partial_period?' (through today)':'')));
 const grid=el('div','','metrics');
 for(const [label,value] of [['Reviewed gross recorded receipts',r.cash.gross_cents],['Retained refunds',r.cash.refund_cents],['Dated ordinary paid expenses',r.cash.expenses_cents],['Partial recorded cash movement',r.cash.net_cash_before_other_costs_cents],['Earned recognition movement',r.movement.earned],['Deferred recognition movement',r.movement.deferred],['Current recorded receivables',r.current_recorded_receivables_cents]])metric(grid,label,money(value));
 parent.append(grid,el('h3','Recognition balances'));
 table(parent,['Balance','Opening','Movement','Closing'],['gross','refunds','earned','deferred','unreviewed'].map(k=>[human(k),money(r.opening[k]),money(r.movement[k]),money(r.closing[k])]));
 parent.append(el('h3','Ordinary expenses'));
 table(parent,['Category','Paid by reviewed date','Approved/paid by incurred date'],[...new Set([...r.paid_expenses.categories,...r.incurred_categories].map(x=>x.category))].map(k=>[human(k),money(r.paid_expenses.categories.find(x=>x.category===k)?.amount_cents??0),money(r.incurred_categories.find(x=>x.category===k)?.amount_cents??0)]));
 const c=r.coverage;
 parent.append(el('h3','Incomplete evidence — profitability unavailable'),el('p','Undated ordinary paid expenses: '+money(c.undated_ordinary_paid_cents)+'; unresolved dated ordinary classification: '+money(c.unclassified_paid_cents)+'; excluded succeeded receipts in period: '+money(c.excluded_succeeded_cents)+'; undated refunded payment records: '+money(c.undated_refunded_cents)+'.','fine'));
 table(parent,['Specialist register category','Current status','Recorded amount (not period cost)'],c.specialist_expenses_current.map(x=>[human(x.category),human(x.status),money(x.amount_cents)]));
 if(r.inventory){
  const x=r.inventory,g=el('div','','metrics');parent.append(el('h3','Retail FIFO cost evidence'));
  for(const [label,value] of [['Known fulfilled FIFO cost',x.known_fulfilled_cents],['Known resellable return cost reversal',x.known_resellable_return_cents],['Known net FIFO cost movement',x.known_net_cost_cents],['Known stock receipts in period (not expense deduction)',x.period_known_receipt_cents]])metric(g,label,money(value));
  parent.append(g,el('p','Unknown fulfilled units: '+x.unknown_fulfilled_units+'; unknown resellable return units: '+x.unknown_resellable_return_units+'; nonresellable returned units: '+x.not_resellable_return_units+'; incomplete allocations: '+x.incomplete_allocation_count+'. '+x.basis,'fine'));
 }
 if(r.supplier){const x=r.supplier;parent.append(el('h3','Current supplier evidence'));table(parent,['Evidence','Value'],[['Matched supplier expenses',money(x.matched_supplier_expense_cents)],['Unmatched known stock receipt cost',money(x.unmatched_known_receipt_cents)],['Stock receipt units with unknown cost',x.unknown_receipt_units],['Unmatched skincare inventory expenses',money(x.unmatched_inventory_expense_cents)],['Unmatched IV inventory expenses',money(x.unmatched_iv_inventory_expense_cents)],['Stale matches',x.stale_match_count]]);parent.append(el('p',x.basis,'fine'));if(x.match_available)renderHostedSupplierMatches(parent,x);}
 if(r.labor){const x=r.labor,g=el('div','','metrics');parent.append(el('h3','Approved workforce evidence'));metric(g,'Current approved gross by review date',money(x.known_approved_gross_cents));metric(g,'Current approvals',x.current_approved_count);metric(g,'Stale approvals in period',x.stale_approved_count);metric(g,'Missing workweek approvals',x.missing_approval_weeks);metric(g,'Pending workweek approvals',x.pending_approval_weeks);metric(g,'Stale workweek approvals',x.stale_workweeks);parent.append(g,el('p',x.basis,'fine'));}
 if(r.payroll){const x=r.payroll;parent.append(el('h3','Current payroll expense evidence'));table(parent,['Evidence','Value'],[['Matched gross payroll expenses',money(x.matched_gross_cents)],['Unmatched gross payroll expenses',money(x.unmatched_gross_expense_cents)],['Unmatched employer payroll expenses',money(x.unmatched_employer_expense_cents)],['Stale matches',x.stale_match_count]]);parent.append(el('p',x.basis,'fine'));if(x.match_available)renderHostedPayrollMatches(parent,x);}
 if(r.medication_inventory)renderMedicationValuation(parent,r.medication_inventory);
 parent.append(el('p','Unmatched specialist evidence, merchant fees and incomplete cost coverage require review. No complete profit or bank balance is available.','fine'),el('p',r.basis,'fine'));
}
function periodControls(d){
 const p=panel('Financial reports'),period=timeSelect('Financial reporting period',[['day','Daily'],['week','Weekly'],['month','Monthly'],['quarter','Quarterly'],['year','Annual'],['custom','Custom date range']]),anchor=timeInput('date','Reporting anchor date',d.today),start=timeInput('date','Financial report start',d.month.start),end=timeInput('date','Financial report end',d.today),result=el('div');
 period.value='month';anchor.max=start.max=end.max=d.today;
 const update=()=>{anchor.hidden=period.value==='custom';start.hidden=end.hidden=period.value!=='custom';};period.addEventListener('change',update);update();
 p.append(el('p','Choose a Pacific calendar period. Weeks begin Monday; quarter and year are calendar periods. Today is partial.','fine'),period,anchor,start,end,action('Load financial report',async()=>{
  if(busy||pending)return;const stamp=epoch;lock(true);setStatus('Loading financial report…');
  try{const params=period.value==='custom'?{period:period.value,start:start.value,end:end.value}:{period:period.value,anchor:anchor.value};
   const report=(await api((hostedReview?'/api/owner/financial-report?':'/api/owner/test-financial-report?')+new URLSearchParams(params))).report;
   if(stamp===epoch){(hostedReview?renderHostedPeriodReport:renderPeriodReport)(result,report);setStatus('Financial report loaded.');}
  }catch(e){if(stamp===epoch){if(e.status===401){signout(errorText(e));return;}if(hostedReview)result.replaceChildren(el('p','Report unavailable. Review the dates and try again.'));setStatus(errorText(e));}}finally{if(stamp===epoch)lock(false);}
 }),result);
 (hostedReview?renderHostedPeriodReport:renderPeriodReport)(result,d.month);
}
function renderClosePreparation(today){
 const p=panel('Financial close preparation (test)'),start=timeInput('date','Close preparation start'),end=timeInput('date','Close preparation end'),result=el('div');start.max=end.max=today;
 p.append(el('p','Select a completed historical range up to 366 days. This is a retained review of partial accounting evidence, not an accounting close or final profit. Current evidence can change later.','fine'),start,end,action('Load close preparation',async()=>{
  if(busy||pending)return;const stamp=epoch;lock(true);
  try{
   const data=(await api('/api/owner/test-close-preparation?'+new URLSearchParams({start:start.value,end:end.value}))).preparation;if(stamp!==epoch)return;
   const s=data.snapshot,r=s.report;
   result.replaceChildren(el('h3',r.start+' through '+r.end),el('p','Known result after recorded costs (partial): '+money(r.known_result_after_recorded_costs_cents)),el('p','Recorded net cash: '+money(r.cash.net_cash_before_other_costs_cents)),el('p','Deferred balance at boundary: '+money(r.closing.deferred)),el('p','Current internal exceptions: '+s.issues.length));
   table(result,['Evidence to review','Amount or count','Scope'],s.issues.map(x=>[x.label,x.unit==='cents'?money(x.value):x.value,human(x.scope)]));
   if(s.labor_readiness)table(result,['Employee','Workweek','Review needed','Flags'],s.labor_readiness.records.map(x=>[staffLabel(x.staff_id),x.week_start,human(x.reason),x.flags.map(human).join(', ')]));
   for(const gate of s.external_gates)result.append(el('p','External review required: '+gate,'fine'));
   if(data.latest){result.append(el('p','Latest retained preparation revision '+data.latest.revision+(data.latest.stale?' — evidence changed; review again':' — current evidence matches'), 'fine'));
    result.append(el('p','Prior recorded partial result: '+money(data.latest.snapshot.report.known_result_after_recorded_costs_cents)));
    table(result,['Revision','When','Review'],data.history.map(h=>[h.revision,textDate(h.recorded_at),h.review_note]));
   }
   if(!data.latest||data.latest.stale){const f=financialReviewFields(result);
    result.append(action('Save reviewed close preparation',()=>{
     if(start.value!==r.start||end.value!==r.end||!f.check.checked||!f.note.value.trim()){setStatus('Review the current historical range and outstanding evidence.');return;}
     registerWrite('/api/owner/test-close-preparation/review',{start:r.start,end:r.end,expected_revision_id:data.latest?.id??null,evidence_digest:data.evidence_digest,review_note:f.note.value,reviewed:true},'Test close preparation retained; not finalized.');
    }));
   }
   setStatus('Close preparation loaded.');
  }catch(e){if(stamp===epoch)setStatus(errorText(e));}finally{if(stamp===epoch)lock(false);}
 }),result);
}
function renderAccountingExceptions(){
 const p=panel('Reviewed accounting exceptions (test)');
 p.append(el('p','Record recognition of existing invented receipts, correct paid dates or classify ordinary costs. Original records remain intact. No new receipts, expenses or payments are created.','fine'));
 const result=el('div');p.append(action('Load accounting exceptions',async()=>{
  if(busy||pending)return;const stamp=epoch;lock(true);
  try{const {options}=await api('/api/owner/test-accounting-options');if(stamp!==epoch)return;
   result.replaceChildren(el('h3','Manual receipt recognition'));
   for(const r of options.receipts){
    const d=el('details');d.dataset.manualRecognition=r.id;d.append(el('summary',money(r.amount_cents)+' · '+r.id.slice(-8)),el('p',textDate(r.created_at)+' · '+human(r.method)+' · '+(r.review?'Reviewed earned '+money(r.review.earned_cents)+'; deferred '+money(r.review.deferred_cents):'Recognition not reviewed')));
    const net=r.amount_cents-r.refunded_cents;d.append(el('p','Original receipt '+money(r.amount_cents)+'; reviewed returned amount '+money(r.refunded_cents)+'; remaining net '+money(net)));const amount=timeInput('number','Reviewed manual earned USD',((r.review?.earned_cents??0)/100).toFixed(2));amount.min='0';amount.step='0.01';amount.max=(net/100).toFixed(2);d.append(amount);const f=financialReviewFields(d);
    d.append(action('Save reviewed manual recognition',()=>{const earned=reviewCents(amount,true);if(earned===null||earned>net||!f.check.checked||!f.note.value.trim()){setStatus('Review the exact manual receipt and earned amount.');return;}registerWrite('/api/owner/test-manual-recognition',{payment_id:r.id,expected_review_id:r.review_id,expected_amount_cents:r.amount_cents,earned_cents:earned,review_note:f.note.value,reviewed:true},'Manual recognition retained.');}));
    if(r.review&&net>0){
     const box=el('details');box.dataset.manualRefund=r.id;box.append(el('summary','Review already-returned receipt'),el('p','This records an invented refund already made, reopens the original receivable and retains the original gross receipt. Review recognition first; do not use for waived charges or real refunds.','fine'));
     const returned=timeInput('number','Recorded refund USD'),earned=timeInput('number','Refund allocated to earned USD','0.00');returned.min='0.01';returned.step='0.01';returned.max=(net/100).toFixed(2);earned.min='0';earned.step='0.01';earned.max=(r.review.earned_cents/100).toFixed(2);box.append(returned,earned);
     const accept=el('input'),label=el('label','I confirm the invented money was returned and the original receivable remains due. ');accept.type='checkbox';label.append(accept);box.append(label);const rf=financialReviewFields(box);
     box.append(action('Retain reviewed manual refund',()=>{const value=reviewCents(returned,false),allocation=reviewCents(earned,true);if(value===null||allocation===null||value>net||allocation>value||allocation>r.review.earned_cents||value-allocation>r.review.deferred_cents||!accept.checked||!rf.check.checked||!rf.note.value.trim()){setStatus('Review returned amount, earned/deferred allocation and reopened receivable.');return;}registerWrite('/api/owner/test-manual-refund',{payment_id:r.id,expected_review_id:r.review_id,expected_amount_cents:r.amount_cents,expected_refunded_cents:r.refunded_cents,amount_cents:value,earned_refund_cents:allocation,receivable_reopened:true,review_note:rf.note.value,reviewed:true},'Manual refund evidence retained.');}));d.append(box);
    }
    result.append(d);
   }
   result.append(el('h3','Expense date and ordinary classification review'));
   for(const e of options.expenses){
    const d=el('details');d.dataset.expenseAccounting=e.id;d.append(el('summary',human(e.category)+' · '+money(e.amount_cents)+' · '+e.id.slice(-8)),el('p','Original category '+human(e.original_category)+'; incurred '+e.incurred_on+'; original paid date '+(e.original_paid_on??'Unknown')+'; current paid date '+(e.paid_on??'Unknown')));
    if(e.status==='paid'){const box=el('div'),date=timeInput('date','Corrected paid date',e.paid_on??'');box.dataset.expenseDateReview='true';date.min=e.incurred_on;box.append(date);const f=financialReviewFields(box);
     box.append(action('Save reviewed expense date',()=>{if(!date.value||!f.check.checked||!f.note.value.trim()){setStatus('Review the corrected paid date.');return;}registerWrite('/api/owner/test-expense-date-review',{expense_id:e.id,expected_evidence_id:e.payment_evidence_id,paid_on:date.value,review_note:f.note.value,reviewed:true},'Expense date correction retained.');}));d.append(box);}
    if(['other','equipment'].includes(e.original_category)){const box=el('div'),category=timeSelect('Reviewed ordinary expense category',options.categories.map(c=>[c,human(c)]));box.dataset.expenseClassificationReview='true';category.value=e.category;box.append(el('p','Only supported ordinary categories or return to unresolved equipment/other review. No capital depreciation, inventory, wage or fee classification is inferred.','fine'),category);const f=financialReviewFields(box);
     box.append(action('Save reviewed expense classification',()=>{if(!f.check.checked||!f.note.value.trim()){setStatus('Review the ordinary expense classification.');return;}registerWrite('/api/owner/test-expense-classification-review',{expense_id:e.id,expected_review_id:e.classification_review_id,category:category.value,review_note:f.note.value,reviewed:true},'Expense classification retained.');}));d.append(box);}
    result.append(d);
   }
   result.append(el('h3','Retained accounting reviews'));table(result,['Record','Review','Revision','When','Note'],options.history.map(h=>[h.result.id.slice(-8),human(h.kind),h.result.revision,textDate(h.recorded_at),h.evidence.review_note]));if(!options.complete)result.append(el('p','Showing latest 100 records in each view; prior evidence retained.','fine'));
   setStatus('Accounting exceptions loaded.');
  }catch(e){if(stamp===epoch)setStatus(errorText(e));}finally{if(stamp===epoch)lock(false);}
 }),result);
}
function renderMerchantEvidence(){
 const p=panel('Synthetic merchant deposit reconciliation');
 p.append(el('p','Match an invented statement to whole verified test settlements, less existing refunds and reviewed fee allocations. This is a current net-to-date rehearsal, not actual provider payout verification. No cash or profit posting.','fine'));
 const result=el('div');p.append(action('Load deposit evidence',async()=>{
  if(busy||pending)return;const stamp=epoch;lock(true);
  try{const {options}=await api('/api/owner/test-merchant-evidence');if(stamp!==epoch)return;
   result.replaceChildren(el('p','Matched net '+money(options.coverage.matched_net_cents)+'; unmatched eligible net '+money(options.coverage.unmatched_eligible_net_cents)+'; stale batches '+options.coverage.stale_batch_count+'; unsupported '+options.coverage.unsupported_payment_count));
   const form=(prior=null)=>{
    const d=el('details');d.dataset.depositBatch=prior?.id??'new';d.append(el('summary',prior?prior.statement_ref+' · '+money(prior.net_cents)+(prior.stale?' · stale':prior.released?' · released':' · reviewed'):'Review a new invented deposit'));
    if(prior?.released){d.append(el('p','Original evidence retained; review released.'));return d;}
    const reference=timeInput('text','Invented statement reference',prior?.statement_ref??'demo-'),date=timeInput('date','Recorded synthetic deposit date',prior?.deposited_on??''),amount=timeInput('number','Statement net USD',prior?(prior.net_cents/100).toFixed(2):'');reference.readOnly=!!prior;amount.min='0.01';amount.step='0.01';d.append(reference,date,amount);
    const selection=[],preview=el('p');
    const update=()=>{const chosen=selection.filter(x=>x.check.checked).map(x=>x.payment);preview.textContent='Selected gross '+money(chosen.reduce((n,x)=>n+x.gross_cents,0))+' − refunds '+money(chosen.reduce((n,x)=>n+x.refund_cents,0))+' − fees '+money(chosen.reduce((n,x)=>n+x.fee_cents,0))+' = net '+money(chosen.reduce((n,x)=>n+x.net_cents,0));};
    for(const payment of options.payments.filter(x=>x.eligible&&(!x.batch_id||x.batch_id===prior?.id))){
     const check=el('input'),label=el('label','Match settlement '+payment.payment_id.slice(-8)+' · net '+money(payment.net_cents));check.type='checkbox';check.checked=!!prior?.lines.some(l=>l.payment_id===payment.payment_id);check.addEventListener('change',update);label.append(check);selection.push({payment,check});d.append(label);
    }
    update();d.append(preview,el('p','Review actual synthetic fee evidence, including zero-fee cases. Missing, split, negative and later adjustment payouts are not assumed reconciled.','fine'));const f=financialReviewFields(d);
    const save=operation=>{
     const released=operation==='release',net=reviewCents(amount,false);
     if(!f.check.checked||!f.note.value.trim()||!released&&(!date.value||net===null||!selection.some(x=>x.check.checked))){setStatus('Review the selected deposit and supporting evidence.');return;}
     registerWrite('/api/owner/test-merchant-deposit-review',{operation,batch_id:prior?.id??null,expected_review_id:prior?.review_id??null,statement_ref:reference.value,deposited_on:released?null:date.value,net_cents:released?0:net,lines:released?[]:selection.filter(x=>x.check.checked).map(({payment:p})=>({payment_id:p.payment_id,evidence_digest:p.evidence_digest})),review_note:f.note.value,reviewed:true},'Synthetic deposit review retained.');
    };
    d.append(action('Save reviewed deposit evidence',()=>save('match')));if(prior)d.append(action('Release reviewed deposit match',()=>save('release')));return d;
   };
   result.append(form());for(const batch of options.batches)result.append(form(batch));
   result.append(el('h3','Retained deposit evidence revisions'));table(result,['Statement','Revision','Recorded date','Gross','Refunds','Fees','Net','Review'],(options.history??[]).map(h=>[h.result.statement_ref,h.result.revision,h.result.deposited_on??'Released',money(h.result.gross_cents),money(h.result.refund_cents),money(h.result.fee_cents),money(h.result.net_cents),h.evidence.review_note]));
   if(!options.complete)result.append(el('p','Showing bounded current records; full retained evidence remains in the database.','fine'));setStatus('Deposit evidence loaded.');
  }catch(e){if(stamp===epoch)setStatus(errorText(e));}finally{if(stamp===epoch)lock(false);}
 }),result);
}
function renderCashDeposits(){
 const p=panel('Synthetic cash and check deposits');
 p.append(el('p','Review gross receipts against an invented deposit slip. Refunds are separate recorded outflows; this does not prove actual funds on hand, create another sale, or send money.','fine'));
 const result=el('div');p.append(action('Load cash/check deposit evidence',async()=>{
  if(busy||pending)return;const stamp=epoch;lock(true);
  try{const {options}=await api('/api/owner/test-cash-deposit-evidence');if(stamp!==epoch)return;
   const c=options.coverage;result.replaceChildren(el('p','Matched gross '+money(c.matched_gross_cents)+'; unmatched cash '+money(c.unmatched_cash_cents)+'; unmatched checks '+money(c.unmatched_check_cents)+'; stale '+c.stale_batch_count+'; unsupported '+c.unsupported_receipt_count));
   const form=(prior=null)=>{
    const d=el('details');d.dataset.cashDepositBatch=prior?.id??'new';d.append(el('summary',prior?prior.statement_ref+' · '+money(prior.gross_cents)+(prior.stale?' · stale':prior.released?' · released':' · reviewed'):'Review new gross cash/check deposit'));
    if(prior?.released)return d;
    const reference=timeInput('text','Invented deposit slip reference',prior?.statement_ref??'demo-cash-'),date=timeInput('date','Gross deposit date',prior?.deposited_on??''),cash=timeInput('number','Deposit cash USD',((prior?.cash_cents??0)/100).toFixed(2)),checks=timeInput('number','Deposit checks USD',((prior?.check_cents??0)/100).toFixed(2));reference.readOnly=!!prior;for(const v of [cash,checks]){v.min='0';v.step='0.01';}d.append(reference,date,cash,checks);
    const choices=[],preview=el('p'),update=()=>{const total=method=>choices.filter(x=>x.check.checked&&x.payment.method===method).reduce((n,x)=>n+x.payment.gross_cents,0);preview.textContent='Selected cash '+money(total('cash'))+'; selected checks '+money(total('check'));};
    for(const payment of options.payments.filter(x=>x.eligible&&(!x.batch_id||x.batch_id===prior?.id))){
     const check=el('input'),label=el('label','Match '+payment.method+' receipt '+payment.payment_id.slice(-8)+' · '+money(payment.gross_cents));check.type='checkbox';check.checked=!!prior?.lines.some(l=>l.payment_id===payment.payment_id);check.addEventListener('change',update);label.append(check);choices.push({payment,check});d.append(label);
    }
    update();d.append(preview);
    const confirmed=el('input'),label=el('label','I reviewed the invented gross deposit slip separately from any refund outflows. ');confirmed.type='checkbox';label.append(confirmed);d.append(label);const f=financialReviewFields(d);
    const save=operation=>{const release=operation==='release',cash_cents=reviewCents(cash,true),check_cents=reviewCents(checks,true);
     if(!confirmed.checked||!f.check.checked||!f.note.value.trim()||!release&&(!date.value||cash_cents===null||check_cents===null||cash_cents+check_cents<1||!choices.some(x=>x.check.checked))){setStatus('Review the exact gross deposit slip and selected receipts.');return;}
     registerWrite('/api/owner/test-cash-deposit-review',{operation,batch_id:prior?.id??null,expected_review_id:prior?.review_id??null,statement_ref:reference.value,deposited_on:release?null:date.value,cash_cents:release?0:cash_cents,check_cents:release?0:check_cents,lines:release?[]:choices.filter(x=>x.check.checked).map(({payment})=>({payment_id:payment.payment_id,evidence_digest:payment.evidence_digest})),review_note:f.note.value,reviewed:true,gross_deposit_confirmed:true},'Gross cash/check deposit review retained.');
    };
    d.append(action('Save reviewed gross deposit',()=>save('match')));if(prior)d.append(action('Release gross deposit match',()=>save('release')));return d;
   };
   result.append(form());for(const batch of options.batches)result.append(form(batch));
   result.append(el('h3','Retained cash/check deposit revisions'));table(result,['Slip','Revision','Deposit date','Cash','Checks','Gross','Review'],options.history.map(h=>[h.result.statement_ref,h.result.revision,h.result.deposited_on??'Released',money(h.result.cash_cents),money(h.result.check_cents),money(h.result.gross_cents),h.evidence.review_note]));
   if(!options.complete)result.append(el('p','Showing bounded records; original evidence retained.','fine'));setStatus('Cash/check deposit evidence loaded.');
  }catch(e){if(stamp===epoch)setStatus(errorText(e));}finally{if(stamp===epoch)lock(false);}
 }),result);
}
function overview(data){
 const d=data.overview,grid=el('div','','metrics');
 const entries=[['Gross cash receipts',money(d.gross_cents)],['Recorded refunds',money(d.refunds_cents??d.refund_cents)],['Paid expenses',money(d.expenses_cents)],['Net cash before other costs',money(d.net_cash_before_other_costs_cents)],['Outstanding receivables',money(d.receivables_cents)],['Pending appointment requests',d.pending_appointment_requests],['Open tasks',d.open_tasks],['Low-stock items',d.low_stock_count],['Draft expenses',d.draft_expenses],['Submitted expenses',d.submitted_expenses]];
 if(d.persistent)entries.push(['Confirmed appointments today',d.confirmed_appointments_today],['Pending service callbacks',d.pending_callbacks],['Member accounts',d.member_accounts],['Active verified memberships',d.active_verified_memberships],['Paid IV orders awaiting completion',d.paid_iv_review_pending]);
 for(const [label,value] of entries)metric(grid,label,value);
 content.append(grid,el('p',d.accounting_basis,'fine'));
 if(d.persistent){periodControls(d);renderClosePreparation(d.today);renderAccountingExceptions();renderMerchantEvidence();renderCashDeposits();}
 const p=panel('Daily workspaces');p.append(el('p','Use the menu to review local API records. Draft approval is not payment or posting. Financial figures are not complete profit, taxes or payroll.'));
}
function action(label,callback){const b=el('button',label);b.type='button';b.addEventListener('click',callback);return b;}
function expenseControls(record){
 const box=el('div'),transitions=record.status==='draft'?[['Submit for review','submitted']]:record.status==='submitted'?[['Approve draft','approved'],['Reject draft','rejected']]:persistentExpenses&&record.status==='rejected'?[['Reopen draft','draft']]:[];
 for(const [label,to] of transitions)box.append(action(label,()=>beginWrite('/api/business/expenses/'+record.id+'/transition',{to})));
 if(persistentExpenses&&record.status==='approved'){
  const date=timeInput('date','Recorded expense payment date'),note=timeInput('text','Invented payment review note'),confirm=el('input'),label=el('label','I reviewed this invented payment evidence. ');confirm.type='checkbox';label.append(confirm);
  box.append(date,note,label,action('Record simulated expense payment',()=>{if(!confirm.checked||!date.value||!note.value.trim()){setStatus('Review payment evidence, date and note first.');return;}beginWrite('/api/owner/test-expenses/paid',{id:record.id,request_id:crypto.randomUUID(),paid_on:date.value,review_note:note.value,reviewed:true});}));
 }
 return box.childNodes.length?box:'—';
}
function renderExpenseReport(){
 const p=panel('Dated paid-expense report (test)'),start=timeInput('date','Expense report start'),end=timeInput('date','Expense report end'),result=el('div');
 p.append(el('p','Reports use the actual recorded synthetic payment date, not the expense incurred date. Unknown historical payment dates are reported separately. No money is transferred.','fine'),start,end,action('Review paid expense report',async()=>{if(busy||pending)return;const stamp=epoch;lock(true);try{
  const r=(await api('/api/owner/test-expenses/report?'+new URLSearchParams({start:start.value,end:end.value}))).report;if(stamp!==epoch)return;
  result.replaceChildren(el('p','Paid expenses in period: '+money(r.total_cents)),el('p','Paid records without known date: '+money(r.undated_paid_cents)));
  table(result,['Category','Records','Paid amount'],r.categories.map(x=>[human(x.category),x.count,money(x.amount_cents)]));setStatus('Expense report loaded.');
 }catch(e){if(stamp===epoch)setStatus(errorText(e));}finally{if(stamp===epoch)lock(false);}}),result);
}
function field(form,label,id,control){const l=el('label',label);l.htmlFor=id;control.id=id;control.required=true;form.append(l,control);return control;}
function option(value,label){const o=el('option',label);o.value=value;return o;}
function expenseForm(options){const p=panel('Create synthetic expense draft'),form=el('form');form.id='expense-form';const vendor=field(form,'Synthetic vendor','expense-vendor',el('select'));for(const v of options.vendors)vendor.append(option(v.id,v.label));const category=field(form,'Category','expense-category',el('select'));for(const c of options.categories)category.append(option(c,human(c)));const amount=field(form,'Amount (USD)','expense-amount',el('input'));amount.type='text';amount.inputMode='decimal';amount.pattern='[0-9]{1,6}(\\.[0-9]{1,2})?';amount.placeholder='12.34';amount.maxLength=9;const date=field(form,'Expense date','expense-date',el('input'));date.type='date';date.value=new Date().toISOString().slice(0,10);const submit=el('button','Save draft');submit.type='submit';form.append(submit);p.append(form,el('p','No actual charge or payment is made. Drafts do not count as paid operating expenses.','fine'));form.addEventListener('submit',event=>{event.preventDefault();if(!form.reportValidity())return;const m=/^(\d{1,6})(?:\.(\d{1,2}))?$/.exec(amount.value);if(!m){setStatus('Enter a valid dollar amount.');return;}const cents=Number(m[1])*100+Number((m[2]??'').padEnd(2,'0'));if(cents<=0||cents>10000000){setStatus('Enter an amount from $0.01 to $100,000.00.');return;}beginWrite('/api/business/expenses',{vendor_id:vendor.value,category:category.value,amount_cents:cents,incurred_on:date.value});});}
function registerWrite(path,body,message){return stockWrite(path,{request_id:crypto.randomUUID(),...body},message);}
function taskForm(){
 const p=panel('Create invented operational task'),title=timeInput('text','Demo task title','Demo: '),assignee=timeSelect('Task assignee',[['','Unassigned'],['manager','Manager'],['clinician','Clinician'],['ma','Medical assistant']]),date=timeInput('date','Task due date');
 p.append(title,assignee,date,action('Create test task',()=>{if(!/^Demo: .+/.test(title.value)){setStatus('Enter an invented task title starting with Demo:');return;}registerWrite('/api/staff/test-task-create',{title:title.value,assignee:assignee.value||null,due_on:date.value||null},'Test task created.');}));
}
function taskControls(r){
 const p=el('div'),next=r.status==='open'?[['in_progress','Start task'],['done','Complete task']]:r.status==='in_progress'?[['open','Reopen task'],['done','Complete task']]:[];
 if(['owner','manager'].includes(role)&&['open','in_progress'].includes(r.status))next.push(['cancelled','Cancel task']);
 for(const [to,label] of next)p.append(action(label,()=>registerWrite('/api/staff/test-task-change',{id:r.id,expected_status:r.status,to},'Test task updated.')));
 if(['owner','manager'].includes(role)&&['open','in_progress'].includes(r.status)){const d=el('details');d.append(el('summary','Review task handoff'));const assignee=timeSelect('New task assignee',[['','Unassigned'],['manager','Manager'],['clinician','Clinician'],['ma','Medical assistant']]);d.append(assignee);const f=financialReviewFields(d);d.append(action('Save reviewed task handoff',()=>{if(!f.check.checked||!f.note.value.trim()){setStatus('Review the task handoff evidence.');return;}registerWrite('/api/staff/test-task-reassign',{id:r.id,expected_assigned_to:r.assigned_to,assignee:assignee.value||null,review_note:f.note.value,reviewed:true},'Test task handoff saved.');}));p.append(d);}
 return p;
}
function invoiceForm(options){
 const p=panel('Prepare an invented invoice draft'),account=timeSelect('Invoice demo account',[['','Select invented account'],...options.accounts.map(x=>[x.id,x.username])]),quantity=timeInput('number','Invented invoice quantity','1'),due=timeInput('date','Invoice due date');
 quantity.min='1';quantity.max='10';quantity.step='1';
 p.append(el('p',options.price.label+' · '+money(options.price.unit_price_cents)+' per unit, server priced. No clinical service or actual bill.','fine'),account,quantity,due);const f=financialReviewFields(p);
 p.append(action('Create test invoice draft',()=>{if(!account.value||!f.check.checked||!f.note.value.trim()){setStatus('Choose an invented account and review the evidence.');return;}registerWrite('/api/owner/test-invoice-create',{member_id:account.value,quantity:Number(quantity.value),due_on:due.value||null,review_note:f.note.value,reviewed:true},'Test invoice draft created.');}));
}
function invoiceControls(r){
 const d=el('details');d.dataset.invoiceRecord=r.id;d.append(el('summary','Review invoice'),el('p','Source: '+human(r.source)+'; recorded receipts '+money(r.gross_recorded_cents)+'; '+(r.refunded_cents===null?'no verified linked refund ledger':'verified refunds '+money(r.refunded_cents))+'. '+(r.reconciliation_required?'Reconciliation required.':'Current balance reconciled.')));
 if(r.commerce_linked){d.append(el('p','Checkout-linked invoices must be managed through Orders & payments.','fine'));return d;}
 if(!r.can_issue&&!r.can_void&&!r.can_record_receipt)return d;
 const f=financialReviewFields(d);
 const ready=()=>{if(!f.check.checked||!f.note.value.trim()){setStatus('Review the invented accounting evidence first.');return false;}return true;};
 for(const [allowed,to,label] of [[r.can_issue,'issued','Issue test invoice'],[r.can_void,'void','Void unpaid test invoice']])if(allowed)d.append(action(label,()=>{if(ready())registerWrite('/api/owner/test-invoice-change',{id:r.id,expected_status:r.status,to,review_note:f.note.value,reviewed:true},'Test invoice status recorded.');}));
 if(r.can_record_receipt){
  const amount=timeInput('number','Recorded receipt USD',(r.balance_cents/100).toFixed(2)),method=timeSelect('Recorded receipt method',[['cash','Cash'],['check','Check'],['other','Other recorded receipt']]);amount.min='0.01';amount.step='0.01';
  d.append(el('p','Record an already received invented payment only; no funds are moved.','fine'),amount,method,action('Record reviewed test receipt',()=>{const amount_cents=reviewCents(amount,false);if(!ready()||amount_cents===null||amount_cents>r.balance_cents){setStatus('Review a receipt amount within the outstanding balance.');return;}registerWrite('/api/owner/test-invoice-receipt',{id:r.id,expected_balance_cents:r.balance_cents,amount_cents,method:method.value,review_note:f.note.value,reviewed:true},'Test receipt recorded.');}));
 }
 return d;
}
function payrollCoverage(parent,r){if(!r)return;const grid=el('div','','metrics');metric(grid,'Current matched gross payroll evidence',money(r.matched_gross_cents));metric(grid,'Unmatched approved gross payroll expense',money(r.unmatched_gross_expense_cents));metric(grid,'Payroll matches requiring review',r.stale_match_count);parent.append(grid,el('p',r.basis,'fine'));}
function supplierCoverage(parent,r){
 if(!r)return;const grid=el('div','','metrics');for(const [label,value] of [['Matched inventory purchase evidence',r.matched_receipt_cents],['Unmatched known stock receipts',r.unmatched_known_receipt_cents],['Unmatched approved supplier expenses',r.unmatched_inventory_expense_cents]])metric(grid,label,money(value));metric(grid,'Receipt units missing cost',r.unknown_receipt_units);parent.append(grid,el('p',(r.complete?'Current skincare purchase evidence reconciles. ':'Supplier matching remains incomplete. ')+r.basis,'fine'));
}
function costCoverage(parent,r){
 if(!r)return;
 const grid=el('div','','metrics');
 for(const [label,value] of [['IV inventory expense evidence',r.iv_inventory_expense_cents],['IV linked cost evidence',r.iv_matched_cents],['IV unused or unallocated inventory expense',r.iv_unallocated_inventory_cents],['Reviewed IV direct cost missing inventory linkage',r.iv_unlinked_cost_cents],['Recorded processing fee expense',r.fee_expense_cents],['Linked processing fee evidence',r.fee_matched_cents],['Unallocated processing fees',r.fee_unallocated_cents]])metric(grid,label,money(value));
 metric(grid,'Stale cost evidence allocations',r.stale_allocation_count);metric(grid,'Completed IV without reviewed cost',r.unreviewed_completed_iv_count);
 parent.append(el('h3','Current IV inventory and fee evidence'),grid,el('p',r.basis,'fine'));
}
function renderCostEvidence(data){
 const root=panel('Review IV inventory and processing fee evidence (test)');
 costCoverage(root,data.coverage);
 for(const e of data.expenses){
  const d=el('details');d.dataset.costEvidence=e.id;d.append(el('summary',human(e.category)+' · '+money(e.amount_cents)+' · '+e.id.slice(-8)),el('p','Recorded '+e.status+' expense · '+e.incurred_on+' · '+(e.vendor??'Unspecified')));
  const targets=data.targets.filter(t=>t.category===e.category);
  const lines=el('div'),controls=[];
  const add=(prior=null)=>{
   const row=el('div','','metric'),target=timeSelect('Cost evidence target',[['','Choose current cost or settlement'],...targets.map(t=>[t.target_id,t.source_id.slice(-8)+' · '+money(t.amount_cents)+' · '+textDate(t.occurred_at)])]);
   if(prior&&!targets.some(t=>t.target_id===prior.target_id))target.append(option(prior.target_id,'Stale or outside displayed targets · '+prior.target_id.slice(-8)));
   target.value=prior?.target_id??'';const amount=timeInput('number','Allocated expense USD',prior?(prior.amount_cents/100).toFixed(2):'');amount.min='0.01';amount.step='0.01';
   const entry={target,amount,row};controls.push(entry);row.append(target,amount,action('Remove allocation',()=>{controls.splice(controls.indexOf(entry),1);row.remove();}));lines.append(row);
  };
  for(const a of e.allocations)add(a);if(!controls.length)add();
  d.append(lines,action('Add cost allocation',()=>{if(controls.length<30)add();}));
  if(e.history.length){
   const history=el('details');history.append(el('summary','Retained cost review history (latest 20)'));
   for(const h of e.history){history.append(el('p','Revision '+h.revision+' · '+h.review_note+' · '+textDate(h.recorded_at)));table(history,['Target','Amount'],h.allocations.map(l=>[l.target_id.slice(-8),money(l.amount_cents)]));}d.append(history);
  }
  const r=financialReviewFields(d);
  d.append(action('Record reviewed cost evidence',()=>{
   const allocations=controls.map(x=>({target_id:x.target.value,amount_cents:reviewCents(x.amount,false)}));
   if(!r.check.checked||!r.note.value.trim()||allocations.some(l=>!l.target_id||l.amount_cents===null)||new Set(allocations.map(l=>l.target_id)).size!==allocations.length||allocations.reduce((n,l)=>n+l.amount_cents,0)>e.amount_cents||!allocations.length&&!e.review_id){setStatus('Review unique allocations within the recorded expense.');return;}
   registerWrite('/api/owner/test-cost-evidence/review',{expense_id:e.id,expected_review_id:e.review_id,allocations,review_note:r.note.value,reviewed:true},'Test cost evidence recorded.');
  }));root.append(d);
 }
 if(!data.expenses.length)root.append(el('p','No approved IV inventory or fee expenses.'));
 if(!data.complete)root.append(el('p','Limited recent expense and target display. Totals include all current evidence.','fine'));
}
function supplierMatchForm(options){
 const p=panel('Supplier invoice matching (test)');
 p.append(el('p','Match received stock at its recorded unit cost to an approved or paid skincare inventory expense. This links evidence only, not another payment or cost deduction.','fine'));
 supplierCoverage(p,options.coverage);
 table(p,['Stock receipt','Quantity','Known receipt cost','Matched expense'],options.receipts.map(r=>[r.sku+' · '+r.request_id.slice(-8),r.quantity,r.unit_cost_cents===null?'Unknown':money(r.quantity*r.unit_cost_cents),r.expense_id?.slice(-8)??'Unmatched']));
 const expense=timeSelect('Supplier expense',[['','Choose approved or paid inventory expense'],...options.expenses.filter(e=>!e.matched).map(e=>[e.id,(e.vendor??'Vendor')+' · '+money(e.amount_cents)+' · '+e.id.slice(-8)])]);
 p.append(expense);
 const choices=options.receipts.filter(r=>!r.expense_id&&r.unit_cost_cents!==null).map(r=>{const check=el('input');check.type='checkbox';const label=el('label',' Match stock receipt '+r.request_id.slice(-8)+' · '+human(r.sku)+' · '+money(r.quantity*r.unit_cost_cents));label.prepend(check);p.append(label);return {r,check};});
 const discrepancy=el('p');p.append(discrepancy);
 const update=()=>{const e=options.expenses.find(x=>x.id===expense.value),selected=choices.filter(x=>x.check.checked).map(x=>x.r),sum=selected.reduce((n,x)=>n+x.quantity*x.unit_cost_cents,0);discrepancy.textContent=e?'Selected receipt value '+money(sum)+'; expense '+money(e.amount_cents)+'; difference '+money(e.amount_cents-sum)+(selected.some(r=>r.purchase_vendor_id&&r.purchase_vendor_id!==e.vendor_id)?'; vendor mismatch.':'; exact vendor/amount evidence required.'):'Select an expense to inspect the difference.';};expense.addEventListener('change',update);for(const c of choices)c.check.addEventListener('change',update);update();
 const f=financialReviewFields(p);
 p.append(action('Record reviewed supplier match',()=>{const receipt_ids=choices.filter(x=>x.check.checked).map(x=>x.r.request_id);if(!expense.value||!receipt_ids.length||!f.check.checked||!f.note.value.trim()){setStatus('Choose the expense and its received stock, then review evidence.');return;}registerWrite('/api/owner/test-supplier-match',{expense_id:expense.value,receipt_ids,review_note:f.note.value,reviewed:true},'Supplier expense matched.');}));
 for(const e of options.expenses.filter(e=>e.matched&&e.match_action_id)){
  const d=el('details');d.append(el('summary','Correct supplier match '+e.id.slice(-8)+' · '+money(e.amount_cents)),el('p','Release only the current evidence links. Original receipt, expense and recorded payment remain unchanged. Re-match corrected evidence separately.','fine'));const r=financialReviewFields(d);
  d.append(action('Release reviewed supplier match',()=>{if(!r.check.checked||!r.note.value.trim()){setStatus('Review why the evidence link is incorrect.');return;}registerWrite('/api/owner/test-supplier-release',{expense_id:e.id,expected_action_id:e.match_action_id,review_note:r.note.value,reviewed:true},'Supplier match released; original evidence retained.');}));p.append(d);
 }
 if(options.history.length){const history=el('details');history.append(el('summary','Retained supplier matching history'));table(history,['Action','Expense','When','Review'],options.history.map(h=>[human(h.kind),h.evidence.expense_id.slice(-8),textDate(h.recorded_at),h.evidence.review_note]));p.append(history);}
 if(!options.complete||!options.history_complete)p.append(el('p','Showing up to 100 recent records per type.','fine'));
}
function renderProcurement(data){
 const root=panel('Supplier purchases and reorder management (test)');
 root.append(el('p','Invented skincare orders only. Approval must be independent; manager limit '+money(data.manager_limit_cents)+'. Recorded deliveries reuse existing stock receipts. Nothing is sent to vendors or paid.','fine'));
 const vendor=timeSelect('Purchase supplier',data.vendors.map(v=>[v.id,v.label])),lines=el('div'),inputs=[];
 const addLine=()=>{
  const row=el('div','','metric'),sku=timeSelect('Purchase SKU',data.stock.map(s=>[s.sku,s.name])),qty=timeInput('number','Purchase quantity','1'),cost=timeInput('number','Purchase unit cost USD');
  qty.min='1';qty.max='10000';cost.min='0.01';cost.step='0.01';
  const item={row,sku,qty,cost};inputs.push(item);
  row.append(sku,qty,cost,action('Remove purchase line',()=>{if(inputs.length>1){inputs.splice(inputs.indexOf(item),1);row.remove();}}));lines.append(row);
 };
 addLine();const fields=el('div'),review=financialReviewFields(fields);
 root.append(vendor,lines,action('Add purchase line',()=>{if(inputs.length<13)addLine();}),fields,action('Submit test purchase request',()=>{
  const items=inputs.map(x=>({sku:x.sku.value,quantity:Number(x.qty.value),unit_cost_cents:reviewCents(x.cost,false)}));
  if(!vendor.value||items.some(l=>!Number.isSafeInteger(l.quantity)||l.quantity<1||l.unit_cost_cents===null)||new Set(items.map(l=>l.sku)).size!==items.length||!review.check.checked||!review.note.value.trim()){setStatus('Review unique skincare items, quantities, unit costs and supplier evidence.');return;}
  registerWrite('/api/staff/test-purchase-create',{vendor_id:vendor.value,lines:items,review_note:review.note.value,reviewed:true},'Test purchase submitted.');
 }));
 table(root,['Purchase','Supplier','Status','Original value','Current commitment','Received value','Matched value','Review'],data.records.map(o=>{
  const d=el('details');d.dataset.supplierPurchase=o.id;d.append(el('summary','Review purchase'),el('p','Delivery: '+human(o.delivery_status)+(o.supplier_match_complete?' · receipt/expense evidence reconciled':' · supplier matching incomplete')));
  table(d,['SKU','Original','Cancelled','Current','Received','Matched','Unit cost'],o.lines.map(l=>[human(l.sku),l.quantity,l.cancelled_quantity,l.effective_quantity,l.received_quantity,l.matched_quantity,money(l.unit_cost_cents)]));
  d.append(el('p','Cancelled value '+money(o.cancelled_cents)+'; outstanding delivery '+money(o.remaining_cents)+'. Original approval is retained.'));
  if(o.reductions.length)table(d,['Reviewed reduction','Quantity','Recorded','Evidence'],o.reductions.map(h=>[human(h.sku),h.quantity,textDate(h.recorded_at),h.review_note]));
  const r=financialReviewFields(d),ready=()=>r.check.checked&&r.note.value.trim();
  for(const [to,allowed,label] of [['approved',o.can_approve,'Approve test purchase'],['ordered',o.can_order,'Record test order placed'],['cancelled',o.can_cancel,'Cancel unreceived test purchase']]){
   if(allowed)d.append(action(label,()=>{if(!ready()){setStatus('Review the invented purchase evidence.');return;}registerWrite('/api/staff/test-purchase-change',{id:o.id,expected_status:o.status,to,review_note:r.note.value,reviewed:true},'Test purchase status recorded.');}));
  }
  if(role==='owner'&&o.status==='ordered')for(const l of o.lines.filter(l=>l.received_quantity<l.effective_quantity)){
   const qty=timeInput('number','Delivery quantity '+human(l.sku),'1');qty.min='1';qty.max=String(l.effective_quantity-l.received_quantity);
   d.append(el('p','Partial delivery: '+human(l.sku)),qty,action('Record test delivery '+human(l.sku),()=>{
    const quantity=Number(qty.value);if(!ready()||!Number.isSafeInteger(quantity)||quantity<1||quantity>l.effective_quantity-l.received_quantity){setStatus('Review delivery evidence within the outstanding quantity.');return;}
    registerWrite('/api/owner/test-purchase-receive',{id:o.id,sku:l.sku,quantity,expected_received:l.received_quantity,review_note:r.note.value,reviewed:true},'Test supplier delivery recorded.');
   }));
  }
  if(o.can_reduce){
   const fields=o.lines.filter(l=>l.effective_quantity>l.received_quantity).map(l=>{
    const qty=timeInput('number','Reduce outstanding '+human(l.sku),'0');qty.min='0';qty.max=String(l.effective_quantity-l.received_quantity);qty.step='1';
    d.append(el('p','Undelivered units: '+human(l.sku)+' — '+qty.max),qty);return {l,qty};
   });
   d.append(el('p','Reduce only undelivered quantities. Additional units or price changes require a new independently approved order. No vendor communication or payment is made.','fine'),action('Review cancellation of all remaining units',()=>{for(const x of fields)x.qty.value=x.qty.max;}),action('Record reviewed purchase reduction',()=>{
    const reductions=fields.map(({l,qty})=>({sku:l.sku,quantity:Number(qty.value),expected_effective:l.effective_quantity,expected_received:l.received_quantity}));
    if(!ready()||reductions.some((l,j)=>!Number.isSafeInteger(l.quantity)||l.quantity<0||l.quantity>Number(fields[j].qty.max))||!reductions.some(l=>l.quantity>0)){setStatus('Review valid undelivered quantities and evidence.');return;}
    registerWrite('/api/owner/test-purchase-reduce',{id:o.id,expected_status:o.status,reductions:reductions.filter(l=>l.quantity>0),review_note:r.note.value,reviewed:true},'Test purchase reduction recorded.');
   }));
  }
  return [o.id.slice(-8),o.vendor,chip(o.status),money(o.total_cents),money(o.effective_cents),money(o.received_cents),money(o.matched_cents),d];
 }));
 if(!data.reduction_history_complete)root.append(el('p','Reduction history display limited to 500 recent lines; original records remain retained.','fine'));
 if(!data.complete)root.append(el('p','Showing most recent 100 orders. Suggestions include all current pending/committed quantities.','fine'));
 const p=panel('Stock reorder policies (test)');
 p.append(el('p','Suggestions use available inventory plus pending and committed quantities, not a separate stock count. No order is created automatically.','fine'));
 table(p,['Skincare item','Available','Pending','Committed','Reorder at','Target','Suggested','Policy'],data.stock.map(s=>{
  const d=el('details');d.append(el('summary','Reorder policy'));
  if(role==='owner'){
   const threshold=timeInput('number','Reorder threshold '+s.name,String(s.reorder_threshold)),target=timeInput('number','Target stock '+s.name,String(s.target_stock??s.reorder_threshold)),pack=timeInput('number','Pack size '+s.name,String(s.pack_size));
   for(const input of [threshold,target,pack])input.min='0';pack.min='1';
   d.append(threshold,target,pack);const r=financialReviewFields(d);
   d.append(action('Save reorder policy',()=>{
    const reorder_threshold=Number(threshold.value),target_stock=Number(target.value),pack_size=Number(pack.value);
    if(!r.check.checked||!r.note.value.trim()||![reorder_threshold,target_stock,pack_size].every(Number.isSafeInteger)||reorder_threshold<0||target_stock<reorder_threshold||pack_size<1){setStatus('Review valid reorder thresholds and target quantities.');return;}
    registerWrite('/api/owner/test-reorder-policy',{sku:s.sku,reorder_threshold,target_stock,pack_size,expected_revision:s.revision_id,review_note:r.note.value,reviewed:true},'Test reorder policy saved.');
   }));
  }else d.append(el('p','Owner review required to change policy.'));
  return [s.name,s.available,s.pending,s.committed,s.reorder_threshold,s.target_stock??'Not set',s.suggested_quantity??'Not set',d];
 }));
}
function renderTeam(options){
 const p=panel('Persistent synthetic employee roster');
 p.append(el('p','Fixed invented staff identities only. Operational availability is a planning record; it does not change permissions, assignments, clock history, employment classification or payroll obligations.','fine'));
 for(const r of options.records){
  const d=el('div','','metric');d.dataset.teamStaff=r.user_id;
  d.append(el('h3',r.role==='owner'?'Owner':staffLabel(r.user_id)),el('p','Fixture identity '+r.user_id.slice(-8)+' · '+human(r.availability)+' · start '+(r.start_on??'Not recorded')),el('p',r.open_tasks+' open tasks · '+r.active_appointments+' active appointments'));
  d.append(el('p',r.active?'Fixture access active':'Fixture access revoked — historical obligations retained'));
  if(role==='owner'&&r.role!=='owner'){
   d.append(el('p','Clock '+human(r.clock_status)+' · '+r.pending_corrections+' correction requests · '+r.pending_timesheets+' pending timesheets'));
   const edit=el('details');edit.append(el('summary','Review operational roster'));
   const availability=timeSelect('Operational availability',[['available','Available'],['not_scheduled','Not scheduled'],['leave','On leave']]);availability.value=r.availability;
   const start=timeInput('date','Synthetic employment start date',r.start_on??'');edit.append(availability,start);
   const f=financialReviewFields(edit);
   edit.append(action('Save reviewed roster record',()=>{if(!f.check.checked||!f.note.value.trim()){setStatus('Review invented roster evidence.');return;}
    registerWrite('/api/owner/test-team-review',{staff_id:r.user_id,availability:availability.value,start_on:start.value||null,expected_revision:r.revision_id,review_note:f.note.value,reviewed:true},'Test roster record saved.');
   }));d.append(edit);
   if(r.active){const revoke=el('details');revoke.append(el('summary','Revoke fixture access'),el('p','This prevents subsequent authenticated requests using the existing fixture identity. It does not cancel appointments, tasks, wages or existing obligations. Re-enrollment is not supported in this fixture.','fine'));const acknowledge=el('input'),label=el('label','I acknowledge that all existing time, payroll and operational obligations remain. ');acknowledge.type='checkbox';label.append(acknowledge);revoke.append(label);const review=financialReviewFields(revoke);revoke.append(action('Revoke reviewed fixture access',()=>{if(!review.check.checked||!review.note.value.trim()||!acknowledge.checked){setStatus('Review access and acknowledge outstanding obligations.');return;}registerWrite('/api/owner/test-team-revoke',{staff_id:r.user_id,expected_active:true,review_note:review.note.value,reviewed:true,obligations_acknowledged:true},'Fixture access revoked; obligations retained.');}));d.append(revoke);}
  }p.append(d);
 }
 if(role==='owner'){
  const history=panel('Retained employee administration history');
  table(history,['Staff','When','Availability','Start date','Review'],options.history.map(h=>[staffLabel(h.result.staff_id),textDate(h.recorded_at),human(h.result.availability),h.result.start_on??'—',h.evidence.review_note]));
  if(!options.history_complete)history.append(el('p','Showing latest 100 reviews; prior evidence retained.','fine'));
  table(history,['Staff access action','When','Review'],(options.access_history??[]).map(h=>[staffLabel(h.result.staff_id)+' — revoked',textDate(h.recorded_at),h.evidence.review_note]));
 }
}
function renderVendors(options){
 const p=panel('Persistent supplier directory');
 p.append(el('p','Invented suppliers only. These are the same vendor records used by expense and purchasing workspaces. No vendor communication, order submission or payment.','fine'));
 table(p,['Supplier','Reference','Expenses','Open purchases'],options.records.map(v=>[v.name,v.id.slice(-8),v.expense_count,v.open_purchase_count]));
 if(!options.complete)p.append(el('p','Showing the first 100 suppliers.','fine'));
 if(role==='owner'){
  const form=panel('Add an invented supplier'),name=timeInput('text','Demo supplier name','Demo: ');name.maxLength=86;form.append(name);
  const r=financialReviewFields(form);
  form.append(action('Save reviewed supplier',()=>{if(!/^Demo: .+/.test(name.value)||!r.check.checked||!r.note.value.trim()){setStatus('Review invented supplier name and evidence.');return;}registerWrite('/api/owner/test-vendor-create',{name:name.value,review_note:r.note.value,reviewed:true},'Test supplier saved.');}));
 }
}
function collection(name,data){const p=panel(labels[name]),r=data.records;
 if(name==='appointments')table(p,['Requested time','Service','Status'],r.map(x=>[textDate(x.requested_at),human(x.service_code),chip(x.status)]));
 if(name==='tasks'){if(data.persistent)table(p,['Task','Assigned','Due','Status','Action'],r.map(x=>[x.title,x.assigned_to?staffLabel(x.assigned_to):'Unassigned',textDate(x.due_at),chip(x.status),taskControls(x)]));else table(p,['Task','Due','Status'],r.map(x=>[x.title,textDate(x.due_at),chip(x.status)]));}
 if(name==='inventory'){if(data.persistent)table(p,['SKU','Item','On hand','Reserved','Available','Reorder at','Stock'],r.map(x=>[x.sku,x.description,x.on_hand,x.reserved,x.available,x.reorder_threshold,chip(x.discrepancy?'Review discrepancy':x.available<=x.reorder_threshold?'Low stock':'Available')]));else table(p,['SKU','Item','On hand','Reorder at','Stock'],r.map(x=>[x.sku,x.description,x.on_hand,x.reorder_threshold,chip(x.on_hand<=x.reorder_threshold?'Low stock':'Available')]));}
 if(name==='invoices'){if(data.persistent)table(p,['Invoice','Source','Status','Due','Total','Outstanding','Review'],r.map(x=>[x.id.slice(-8),human(x.source),chip(x.overdue?'Overdue · '+human(x.status):x.status),textDate(x.due_at),money(x.total_cents),money(['issued','partially_paid'].includes(x.status)?x.balance_cents:0),invoiceControls(x)]));else table(p,['Invoice','Status','Total','Balance'],r.map(x=>[x.id.slice(-8),chip(x.status),money(x.total_cents),money(x.balance_cents)]));}
 if(name==='payments')table(p,['Receipt','Invoice','Date','Source','Method','Status','Recorded amount','Verified refunds','Reviewed gross deposit'],r.map(x=>[x.id.slice(-8),x.invoice_id.slice(-8),textDate(x.created_at),human(x.source),human(x.method),chip(x.status),money(x.amount_cents),x.refund_cents===null?'Not established':money(x.refund_cents),x.reviewed_deposited_on??'—']));
 if(name==='expenses'){if(persistentExpenses)table(p,['Incurred','Vendor','Category','Treatment','Amount','Status','Paid on','Review'],r.map(x=>[x.incurred_on,x.vendor??'Unspecified',human(x.category),human(x.treatment),money(x.amount_cents),chip(x.status),x.paid_on??'—',expenseControls(x)]));else table(p,['Date','Category','Amount','Status','Review'],r.map(x=>[textDate(x.incurred_on),human(x.category),money(x.amount_cents),chip(x.status),expenseControls(x)]));}
 p.append(el('p',data.persistent?(data.complete?'All records within this persistent register limit.':'Showing latest records only; summary may include additional records.'):'Example preview records; not the persistent register.','fine'));
}
const clinicDate=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',dateStyle:'medium',timeStyle:'short'}).format(new Date(value)):'—';
async function appointmentWrite(path,body,name,success){
 if(busy)return;const stamp=++epoch;lock(true);setStatus('Saving demo appointment…');
 let message='';
 try{await api(path,{method:'POST',body});message=success;}
 catch(e){if(stamp===epoch&&e.status===401){signout(errorText(e));return;}message=e.status===409?'Slot or appointment changed. Review updated availability.':errorText(e)+' Review appointment history before retrying.';}
 finally{if(stamp===epoch)lock(false);}
 if(stamp===epoch)await show(name,message);
}
function appointmentField(form,tag,id,label){
 const l=el('label',label),control=el(tag);l.htmlFor=id;control.id=id;control.required=true;form.append(l,control);return control;
}
function renderServiceRequests(data){
 const p=panel('Request a service');
 p.append(el('p','Choose the service you are interested in. Our staff will call you to discuss availability and arrange a visit. There is no online appointment selection or booking.','fine'),el('p','Local demo: use only an invented 202-555-01XX phone number. No calls or messages are actually sent.','fine'));
 const form=el('form','','appointment-form'),service=appointmentField(form,'select','callback-service','Service of interest');
 const placeholder=el('option','Choose a service');placeholder.value='';service.append(placeholder);
 for(const item of data.services){const option=el('option',item.label);option.value=item.code;service.append(option);}
 const phone=appointmentField(form,'input','callback-phone','Demo callback number');phone.type='tel';phone.placeholder='202-555-0100';phone.maxLength=12;phone.autocomplete='off';phone.pattern='202\\x2d555\\x2d01[0-9]{2}';
 const submit=el('button','Request a callback');submit.type='submit';form.append(submit);
 form.addEventListener('submit',e=>{e.preventDefault();if(busy||!form.reportValidity())return;appointmentWrite('/api/member/service-requests/create',{service_code:service.value,callback_phone:phone.value,request_id:crypto.randomUUID()},'memberVisits','Demo service request received. Staff callback pending.');});
 p.append(form);
 const list=panel('Your service requests'),names=new Map(data.services.map(s=>[s.code,s.label]));
 table(list,['Service','Requested on','Callback status'],data.records.map(r=>[names.get(r.service_code),clinicDate(r.created_at),chip(r.status==='new'?'awaiting_callback':r.status)]));
 list.append(el('p','A service request does not create an appointment, reserve a room, authorize treatment, or grant marketing permission.','fine'));
}
function callbackBooking(row){
 const p=panel('Arrange a visit for '+row.username);
 p.append(el('p','Staff only. Call the customer and agree on a time before confirming. The sample clinic time, visit type and resources are validated by the server.','fine'));
 const form=el('form','','appointment-form'),date=appointmentField(form,'input','callback-booking-date','Agreed visit date (Pacific time)');date.type='date';
 const area=el('div','','appointment-slots');
 const find=action('Find staff appointment times',async()=>{
  if(busy||!date.reportValidity())return;
  const stamp=++epoch;area.replaceChildren();lock(true);setStatus('Checking staff availability…');
  try{
   const {options}=await api('/api/staff/service-requests/slots?'+new URLSearchParams({id:row.id,date:date.value}));
   if(stamp!==epoch)return;
   area.append(el('p',options.service.label+' · '+options.service.duration_minutes+' minutes','fine'));
   if(!options.slots.length){area.append(el('p','No sample times available. Choose another date.'));setStatus('No staff times available.');return;}
   const select=appointmentField(area,'select','callback-booking-time','Agreed time and resources');
   for(const [i,slot] of options.slots.entries()){
    const label=hostedReview?(slot.resource_label??slot.resource):(slot.resource==='pair_a'?'Sample provider A / Room A':'Sample provider B / Room B');
    const opt=el('option',clinicDate(slot.start_at)+' · '+label);opt.value=String(i);select.append(opt);
   }
   const agreed=el('input');agreed.type='checkbox';agreed.id='callback-booking-agreed';agreed.required=true;
   const label=el('label','I have discussed this time with the customer and they agreed.');label.htmlFor=agreed.id;
   const confirm=action('Confirm staff appointment',()=>{
    if(!agreed.reportValidity()||!select.reportValidity())return;
    const slot=options.slots[Number(select.value)];if(!slot)return;
    appointmentWrite('/api/staff/service-requests/book',{id:row.id,starts_at:slot.start_at,resource:slot.resource,agreed:agreed.checked},'callbacks','Demo appointment confirmed by staff.');
   });
   const assent=el('div','','guest-optin');assent.append(agreed,label);area.append(assent,confirm);
   setStatus('Staff appointment times loaded.');
  }catch(e){if(stamp===epoch){if(e.status===401)signout(errorText(e));else setStatus(errorText(e));}}
  finally{if(stamp===epoch)lock(false);}
 });
 date.addEventListener('change',()=>area.replaceChildren());
 form.append(find,area,action('Back to callback queue',()=>show('callbacks')));
 form.addEventListener('submit',e=>e.preventDefault());p.append(form);
}
function renderCallbackQueue(data){
 const p=panel('Service requests — callback queue'),summary=el('div','','metrics'),names=new Map(data.services.map(s=>[s.code,s.label]));
 metric(summary,'Awaiting callback',data.summary.awaiting);metric(summary,'Contacted',data.summary.contacted);p.append(summary,el('p','Call the customer to discuss available times. Record contact only after it occurs; a status change is not an appointment or automated notification.','fine'));
 const filter=timeSelect('Callback status filter',[['all','All requests'],['new','Awaiting callback'],['contacted','Contacted'],['closed','Closed history']]);filter.value=data.status;const search=timeInput('text','Find callback customer or request',data.search);search.maxLength=80;
 p.append(filter,search,action('Apply callback filters',()=>{callbackFilter=filter.value;callbackSearch=search.value.trim();callbackOffset=0;show('callbacks');}),action('Clear callback filters',()=>{callbackFilter='all';callbackSearch='';callbackOffset=0;show('callbacks');}));
 table(p,['Received','Demo customer','Requested service','Callback contact','Status','Actions'],data.records.map(r=>{
  const actions=el('div','','appointment-actions'),change=to_status=>appointmentWrite('/api/staff/service-requests/change',{id:r.id,from_status:r.status,to_status},'callbacks','Demo callback queue updated.');
  if(r.status==='new')actions.append(action('Mark contacted',()=>change('contacted')));
  if(r.status==='contacted')actions.append(action('Arrange appointment',()=>{if(busy)return;content.replaceChildren();callbackBooking(r);}));
  if(r.status!=='closed')actions.append(action('Close request',()=>change('closed')));
  const customer=el('div');customer.append(el('strong',r.username),el('p',r.source==='public_guest'?'Guest · public website':'Registered member','fine'));
  const contact=el('div');contact.append(el('p',r.callback_phone));if(r.email)contact.append(el('p',r.email,'fine'));
  return [clinicDate(r.created_at),customer,names.get(r.service_code),contact,r.appointment_id?el('div','Appointment '+human(r.appointment_status)+' · '+clinicDate(r.appointment_at)):chip(r.status==='new'?'awaiting_callback':r.status),actions];
 }));
 pageButtons(p,data.offset,data.next_offset,100,n=>{callbackOffset=n;show('callbacks');});
 p.append(el('p','Sample requests only. Public guests and members share this queue. Call the customer before arranging a visit. Internal booking is available for both demo members and unverified public guests. No account is automatically created for a guest. No calls are placed and customers cannot select times.','fine'));
}
function renderAppointmentRequest(options){
 const p=panel('Request an appointment');
 p.append(el('p','Sample availability only, in clinic Pacific time. No real booking, payment, treatment approval or message is sent. Requests need staff review.','fine'));
 const form=el('form','','appointment-form');
 const service=appointmentField(form,'select','appointment-service','Visit type');
 for(const item of options.services){const option=el('option',item.label+' · '+item.duration_minutes+' min');option.value=item.code;service.append(option);}
 const date=appointmentField(form,'input','appointment-date','Preferred date');date.type='date';date.min=options.today;date.max=options.last_date;date.value=options.today;
 const lookup=action('Find appointment times',async()=>{
  if(busy||!date.reportValidity())return;
  const stamp=++epoch;lock(true);slots.replaceChildren();setStatus('Checking sample availability…');
  try{
   const {options:found}=await api('/api/member/appointment-options?'+new URLSearchParams({date:date.value,service_code:service.value}));
   if(stamp!==epoch)return;
   if(!found.slots.length){slots.append(el('p','No sample times available on this date. Choose another date.'));setStatus('No sample times available.');return;}
   const select=appointmentField(slots,'select','appointment-time','Available request time');
   for(const item of found.slots){const option=el('option',clinicDate(item.start_at));option.value=item.start_at;select.append(option);}
   const submit=action('Send demo request',()=>{
    const body={service_code:service.value,requested_at:select.value,request_id:crypto.randomUUID()};
    appointmentWrite('/api/member/appointment-request',body,'memberVisits','Demo appointment requested. Await staff review.');
   });slots.append(submit);setStatus('Sample appointment times loaded.');
  }catch(e){if(stamp===epoch){if(e.status===401)signout(errorText(e));else setStatus(errorText(e));}}
  finally{if(stamp===epoch)lock(false);}
 });
 form.append(lookup);const slots=el('div','','appointment-slots');form.append(slots);form.addEventListener('submit',e=>e.preventDefault());
 for(const control of [date,service])control.addEventListener('change',()=>slots.replaceChildren());
 p.append(form);
}
function renderReception(data){
 const p=panel('Today’s reception · '+data.date);
 p.append(el('p','Pacific time. Record arrival only after reviewing the person and correct confirmed appointment. A recorded arrival does not verify clinical identity, authorize treatment, consume IV credits or settle payment.','fine'));
 const grid=el('div','','metrics'),confirmed=data.records.filter(r=>r.status==='confirmed'),arrived=confirmed.filter(r=>r.arrival).length;
 for(const [label,value] of [['Confirmed appointments shown',confirmed.length],['Arrived',arrived],['Awaiting arrival',confirmed.length-arrived],['Unlinked QR scans shown',data.unlinked.length]])metric(grid,label,value);
 p.append(grid);
 if(!data.complete)p.append(el('p','This view is truncated. Not all appointments or scans are shown; do not rely on displayed counts for completeness.','fine'));
 const record=(id,scan,form,reviewed)=>{
  if(busy||!form.reportValidity())return;
  appointmentWrite('/api/staff/reception/arrive',{appointment_id:id,scan_id:scan,reviewed:reviewed.checked},'reception','Demo appointment arrival recorded.');
 };
 function reviewForm(id,scan,choices){
  const form=el('form','','appointment-form');let select=null;
  if(choices){
   select=el('select');select.required=true;select.setAttribute('aria-label','Confirmed appointment');
   const placeholder=el('option','Choose the correct visit');placeholder.value='';select.append(placeholder);
   for(const choice of choices){const option=el('option',clinicDate(choice.starts_at)+' · '+human(choice.service_code));option.value=choice.appointment_id;select.append(option);}
   form.append(select);
  }
  const box=el('label','','guest-optin'),reviewed=el('input');reviewed.type='checkbox';reviewed.required=true;
  box.append(reviewed,el('span','I have reviewed the person present and selected the correct appointment.'));
  const button=el('button',scan?'Link QR arrival':'Record guest arrival');button.type='submit';form.append(box,button);
  form.addEventListener('submit',e=>{e.preventDefault();record(select?select.value:id,scan,form,reviewed);});
  return form;
 }
 const schedule=panel('Today’s appointments');
 table(schedule,['Time','Customer','Visit','Appointment','Arrival','Action'],data.records.map(r=>[
  clinicDate(r.starts_at??r.requested_at),r.username+' · '+(r.source==='public_guest'?'Guest':'Member'),human(r.service_code),chip(r.status),
  r.arrival?'Recorded · '+(r.arrival.method==='qr'?'QR':'Staff guest')+' · '+clinicDate(r.arrival.recorded_at):'Not recorded',
  r.can_record_guest?reviewForm(r.id,null,null):r.status==='confirmed'&&!r.arrival&&r.source==='member'?'Review QR below':'—'
 ]));
 const scans=panel('Unlinked QR scans');
 table(scans,['Member','Scanned','Match review'],data.unlinked.map(s=>[s.username,clinicDate(s.scanned_at),s.candidates.length?reviewForm(null,s.id,s.candidates):'No eligible same-day visit shown; review with staff']));
 scans.append(el('p','Unmatched scans are retained. No automatic match, no assignment by name, no guest account creation. Refresh data to view new scans; this page does not overwrite an active review form.','fine'));
 p.append(action('Open member check-in',()=>show('staffCheckin')),action('Open appointment schedule',()=>show('schedule')));
}
function rescheduleForm(row,data){
 const d=el('details');d.dataset.appointmentReschedule=row.id;
 d.append(el('summary','Review a new appointment time'),el('p','Staff must agree on the replacement time with the invented customer. Keep the original appointment, reservation and service. No actual notification or treatment approval.','fine'));
 const date=timeInput('date','Replacement appointment date',data.date);date.min=data.today;date.max=data.last_date;d.append(date);
 const area=el('div','','appointment-slots');date.addEventListener('change',()=>area.replaceChildren());
 d.append(action('Find replacement times',async()=>{
  if(busy||!date.value)return;const stamp=++epoch;lock(true);area.replaceChildren();
  try{const {options}=await api('/api/staff/schedule/reschedule-slots?'+new URLSearchParams({appointment_id:row.id,date:date.value}));if(stamp!==epoch)return;
   if(options.expected_revision!==row.reschedule_revision||options.expected_starts_at!==row.starts_at||options.expected_resource!==row.resource){setStatus('Appointment changed. Refresh the schedule.');return;}
   if(!options.slots.length){area.append(el('p','No replacement times available.'));setStatus('No replacement times available.');return;}
   const select=timeSelect('Replacement time and resources',options.slots.map((s,i)=>[String(i),clinicDate(s.start_at)+' · '+(data.resources.find(r=>r.code===s.resource)?.label??s.resource)]));area.append(select);
   const note=data.review_reasons?timeSelect('Administrative reschedule reason',[['','Select reason'],...data.review_reasons.map(code=>[code,human(code)])]):timeInput('text','Invented reschedule review note');note.maxLength=240;
   const reviewed=el('input'),label=el('label','I reviewed the replacement reservation and confirmed the invented customer agreed. ');reviewed.type='checkbox';label.append(reviewed);area.append(note,label);
   area.append(action('Save reviewed appointment reschedule',()=>{const slot=options.slots[Number(select.value)];if(!slot||!note.value.trim()||!reviewed.checked){setStatus('Review the replacement time and customer agreement.');return;}
    appointmentWrite('/api/staff/schedule/reschedule',{request_id:crypto.randomUUID(),appointment_id:row.id,expected_starts_at:options.expected_starts_at,expected_resource:options.expected_resource,expected_revision:options.expected_revision,starts_at:slot.start_at,resource:slot.resource,review_note:note.value,reviewed:true,agreed:true},'schedule','Reviewed appointment reschedule saved.');
   }));setStatus('Replacement times loaded.');
  }catch(e){if(stamp===epoch){if(e.status===401)signout(errorText(e));else setStatus(errorText(e));}}finally{if(stamp===epoch)lock(false);}
 }),area);return d;
}
function renderSchedule(data){
 scheduleDate=data.date;
 const p=panel('Clinic appointment schedule');
 p.append(el('p','Disposable sample provider and room assignments. Times shown in America/Los_Angeles. Confirming a sample reservation is not treatment authorization.','fine'));
 const form=el('form','','appointment-form');
 const date=appointmentField(form,'input','schedule-date','Schedule date (Pacific time)');date.type='date';date.value=data.date;
 const load=action('View date',()=>{if(!date.reportValidity())return;scheduleDate=date.value;show('schedule');});form.append(load);form.addEventListener('submit',e=>e.preventDefault());p.append(form);
 const summary=el('div','','metrics');
 metric(summary,'Requested',data.records.filter(r=>r.status==='requested').length);metric(summary,'Under review',data.records.filter(r=>r.status==='under_review').length);metric(summary,'Confirmed',data.records.filter(r=>r.status==='confirmed').length);p.append(summary);
 const names=new Map(data.services.map(x=>[x.code,x.label]));
 table(p,['Requested time','Demo member','Visit','Status','Assigned resources','Actions'],data.records.map(row=>{
  const controls=el('div','','appointment-actions');
  const change=(to_status,resource=null)=>appointmentWrite('/api/staff/schedule/change',{appointment_id:row.id,from_status:row.status,to_status,resource},'schedule','Demo schedule updated.');
  if(row.status==='requested'){
   const select=el('select');select.setAttribute('aria-label','Resources for '+row.username);
   for(const r of data.active_resources??data.resources){const option=el('option',r.label);option.value=r.code;select.append(option);}
   controls.append(select,action('Reserve for review',()=>change('under_review',select.value)),action('Decline',()=>change('declined')));
  }
  if(row.status==='under_review'){if(!row.provider_inactive)controls.append(action('Confirm',()=>change('confirmed')));controls.append(action('Decline',()=>change('declined')));}
  if(row.provider_inactive&&['under_review','confirmed'].includes(row.status))controls.append(el('p','Assigned provider access revoked; review handoff or cancellation.','fine'));
  if(row.handoff_allowed){
   const d=el('details');d.dataset.appointmentHandoff=row.id;d.append(el('summary','Review same-time handoff'),el('p','Keep the existing appointment time, status and record. Confirm the invented replacement and customer agreement. No treatment clearance or actual communication.','fine'));
   const target=timeSelect('Replacement resources',(data.active_resources??data.resources).filter(r=>r.code!==row.resource).map(r=>[r.code,r.label]));d.append(target);
   const agreed=el('input'),label=el('label','I confirmed the invented same-time handoff and customer agreement. ');agreed.type='checkbox';label.append(agreed);d.append(label);const f=data.review_reasons?(()=>{const note=timeSelect('Administrative handoff reason',[['','Select reason'],...data.review_reasons.map(code=>[code,human(code)])]),check=el('input'),review=el('label','I reviewed the administrative reason. ');check.type='checkbox';review.append(check);d.append(note,review);return {note,check};})():financialReviewFields(d);
   d.append(action('Save reviewed appointment handoff',()=>{
    if(!target.value||!agreed.checked||!f.check.checked||!f.note.value.trim()){setStatus('Review replacement resources and agreement.');return;}
    appointmentWrite('/api/staff/schedule/handoff',{request_id:crypto.randomUUID(),appointment_id:row.id,expected_status:row.status,expected_resource:row.resource,resource:target.value,review_note:f.note.value,reviewed:true,agreed:true},'schedule','Reviewed appointment handoff saved.');
   }));controls.append(d);
  }
  if(row.reschedule_allowed)controls.append(rescheduleForm(row,data));
  if(row.reschedule_history?.length)controls.append(el('p','Retained reschedule: '+row.reschedule_history.map(h=>clinicDate(h.prior_starts_at)+' → '+clinicDate(h.starts_at)).join('; '),'fine'));
  if(row.handoff_history?.length)controls.append(el('p','Retained handoff: '+row.handoff_history.map(h=>human(h.prior_resource)+' → '+human(h.resource)).join('; '),'fine'));
  if(['requested','under_review','confirmed'].includes(row.status))controls.append(action('Cancel',()=>change('cancelled')));
  return [clinicDate(row.requested_at),row.username,names.get(row.service_code)??human(row.service_code),chip(row.status),data.resources.find(r=>r.code===row.resource)?.label??'Not allocated',controls];
 }));
 p.append(el('p','Up to '+data.limit+' requests for the chosen date. Reservation conflicts are checked on the server. Declining or cancelling releases the sample resources.','fine'));
}

function renderSyntheticMembershipPeriods(parent,data,{member=false}={}){
 if(!data.synthetic_membership_periods_enabled)return;
 const periods=data.synthetic_membership_periods;
 parent.append(el('h3','Reviewed synthetic membership periods'),el('p','Retained invoice-backed period history. Provider billing, redemption, clinical clearance and forfeiture remain disabled.','fine'));
 if(!periods.length)parent.append(el('p','No reviewed paid membership periods.','fine'));
 table(parent,['Plan','Source','Period start','Period end','Original amount','Recorded credits','Current settlement'],periods.map(p=>[human(p.plan_code),p.order_evidence_id?'Mixed order membership line':'Membership-only invoice',textDate(p.period_start),textDate(p.period_end),money(p.total_cents),p.quantity,p.current_settlement_verified?'Verified synthetic settlement':'Refund or settlement review required']));
 for(const period of periods.filter(p=>p.order_evidence_id)){
  const detail=el('details');detail.append(el('summary','Mixed membership allocation · '+period.order_evidence_id.slice(-8)),el('p','Only the membership line receives a recorded grant; original gross receipts remain unchanged. Any unresolved returned funds hold settlement review.','fine'));
  table(detail,['Receipt','Original gross receipt','Membership allocation'],period.receipts.map(r=>[r.payment_id.slice(-8),money(r.original_amount_cents),money(r.amount_cents)]));parent.append(detail);
 }
 if(!data.synthetic_membership_periods_complete)parent.append(el('p','First 50 retained periods shown.','fine'));
 const latest=periods[0];
 if(latest?.cancellation_requested_at)parent.append(el('p','Future renewal cancellation retained, effective '+textDate(latest.cancellation_effective_at)+'. Historical credits remain recorded.','fine'));
 else if(member&&latest){
  const review=el('input'),label=el('label','I request cancellation of future synthetic renewals. Historical credits are retained. ');review.type='checkbox';label.append(review);
  parent.append(label,action('Request future renewal cancellation',()=>{if(!review.checked){setStatus('Review the cancellation request first.');return;}beginWrite('/api/member/membership/cancel-period',{membership_id:latest.membership_id,reviewed:true});}));
 }
}
function renderRegisteredOrderHistory(parent,data){
 if(!data.registered_order_history_enabled)return;
 parent.append(el('h3','Reviewed registered orders'),el('p','Retained synthetic orders: original paid-at-review amounts and receipt allocations never change. Current invoice balance and returned-funds evidence are separate. No treatment, payment, benefit or fulfillment is authorized.','fine'));
 if(!data.registered_order_history.length)parent.append(el('p','No reviewed registered order history.','fine'));
 for(const order of data.registered_order_history){
  const detail=el('details');detail.append(el('summary','Registered order · '+order.evidence_id.slice(-8)+' · Paid at review · '+money(order.total_cents)));
  detail.append(el('p','Invoice '+order.invoice_id.slice(-8)+' · Cart revision '+order.cart_revision+' · '+textDate(order.recorded_at),'fine'));
  detail.append(el('p',order.current_settlement_verified?'Original registered settlement remains verified':'Original registered settlement requires review','fine'));
  detail.append(el('p','Current invoice: '+human(order.current_invoice_status)+' · Balance '+money(order.current_balance_cents),'fine'));
  detail.append(el('p',order.current_reconciled?'Current net receipt evidence '+money(order.current_net_cents)+' · Retained returned funds '+money(order.current_refunded_cents):'Current receipt and refund evidence requires reconciliation.','fine'));
  if(order.retained_membership_period_id)detail.append(el('p','Retained membership period: '+human(order.retained_membership_period_status)+' · '+order.retained_membership_period_id.slice(-8)+'. Historical grant is not treatment authorization.','fine'));
  if(order.current_refunded_cents>0)detail.append(el('p','Refund line attribution not reviewed; original paid amounts are not current line balances.','fine'));
  table(detail,['Line','Item','Kind','Quantity','Original unit','Original total'],order.lines.map(l=>[l.line_id.slice(-8),l.description,human(l.kind),l.quantity,money(l.unit_price_cents),money(l.total_cents)]));
  table(detail,['Original receipt','Method','Amount','Recorded'],order.receipts.map(r=>[r.payment_id.slice(-8),human(r.method),money(r.amount_cents),textDate(r.recorded_at)]));
  table(detail,['Original receipt','Line','Original allocation'],order.allocations.map(a=>[a.payment_id.slice(-8),a.line_id.slice(-8),money(a.amount_cents)]));
  parent.append(detail);
 }
 if(!data.registered_order_history_complete)parent.append(el('p','First 50 reviewed registered orders shown.','fine'));
}
function renderRecordedMemberDashboard(name,d,requests){
 const safety=panel('Hosted candidate — recorded history only');
 safety.append(el('p','Billing, redemption and automatic expiration remain disabled. Recorded payments and unused quantities are not treatment authorization. No actual payment processing or clinical clearance.','fine'));
 const qty=v=>v===null?'Review required':v;
 if(name==='membership'){
  const p=panel('Membership options');table(p,['Plan','Monthly reference price','Included IV entitlement','Eligible discount'],d.plans.map(x=>[x.name,money(x.price_cents),x.credits,x.discount_percent+'%']));
  const h=panel('Recorded subscriptions');table(h,['Plan','Status','Period start','Period end','Payment review'],d.subscriptions.map(s=>[human(s.plan),chip(s.state),textDate(s.period_start),textDate(s.period_end),s.period_review?'Missing or invalid period':'Provider not independently verified']));
  if(d.synthetic_membership_periods_enabled){const p=panel('Synthetic paid period history');renderSyntheticMembershipPeriods(p,d,{member:true});}
 }else if(name==='benefits'){
  const p=panel('Retained entitlement history'),grid=el('div','','metrics');
  metric(grid,'Recorded unused quantity',qty(d.recorded_unused_quantity));metric(grid,'Unused quantity from recorded paid orders',qty(d.recorded_paid_order_unused_quantity));metric(grid,'Redemption available',d.available_credits);
  p.append(grid,el('p','Membership payment and legal expiration policy remain under review; historical quantities are not forfeited by this view.','fine'));
  table(p,['Source','Benefit / plan','Recorded payment state','Issued','Used','Reversed history','Remaining','Recorded expiry'],d.grants.map(g=>[human(g.source),g.catalog_name??human(g.plan??'unclassified'),human(g.payment_state),g.quantity,g.used,g.reversed,qty(g.remaining),textDate(g.proposed_expiry)]));
  const h=panel('Redemption history');table(h,['Date','Grant','Quantity','Recorded status'],d.redemptions.map(r=>[textDate(r.redeemed_at),r.grant_id.slice(-8),r.quantity,chip(r.status)]));
 }else if(name==='memberVisits'){
  renderServiceRequests(requests);
  const p=panel('Your appointment history');table(p,['Requested time','Service','Status'],d.appointments.map(x=>[clinicDate(x.requested_at),human(x.service_code),chip(x.status)]));p.append(el('p','Contact staff to change a confirmed appointment.','fine'));
 }else if(name==='receipts'){
  const p=panel('Recorded invoices');table(p,['Invoice','Date','Status','Total','Balance'],d.invoices.map(x=>[x.id.slice(-8),textDate(x.created_at),chip(x.status),money(x.total_cents),money(x.balance_cents)]));
  const h=panel('Recorded receipts');table(h,['Receipt','Invoice','Date','Status','Amount'],d.receipts.map(x=>[x.id.slice(-8),x.invoice_id.slice(-8),textDate(x.created_at),chip(x.status),money(x.amount_cents)]));
  if(d.registered_order_history_enabled)renderRegisteredOrderHistory(panel('Registered order history'),d);
  const o=panel('Recorded order history');for(const order of d.orders){const detail=el('details');detail.append(el('summary',order.id.slice(-8)+' · '+human(order.status)+' · '+money(order.total_cents)),el('p',order.payment_event_recorded?'Recorded checkout event; not independent payment verification.':'No recorded checkout completion.','fine'));table(detail,['Item','Kind','Quantity','Recorded unit price'],order.lines.map(l=>[l.name,human(l.kind),l.quantity,money(l.unit_price_cents)]));if(!order.lines_complete)detail.append(el('p','First 100 lines shown.','fine'));o.append(detail);}
 }
 if(!d.history_complete)content.append(el('p','Some histories exceed the display limit; quantities needing a complete review are not reported as totals.','fine'));
}
function renderRecordedMembershipReview(data){
 const p=panel('Recorded membership administration');
 p.append(el('p','Owner review of canonical member history. When explicitly enabled, reviewed fictional receipts can record synthetic paid periods and retained grants. No actual billing, redemption, expiration or clinical authorization.','fine'));
 table(p,['Member','Account status','Recorded plans','Unused quantity','Payment review','History'],data.records.map(r=>{
  const details=el('details');details.append(el('summary','Review history'));
  table(details,['Plan','State','Period end','Payment'],r.subscriptions.map(s=>[human(s.plan),chip(s.state),textDate(s.period_end),'Unverified']));
  table(details,['Source','Benefit','Quantity','Used','Remaining','Recorded expiry','Payment state'],r.grants.map(g=>[human(g.source),g.catalog_name??human(g.plan??'unclassified'),g.quantity,g.used,g.remaining===null?'Review required':g.remaining,textDate(g.proposed_expiry),human(g.payment_state)]));
  renderSyntheticMembershipPeriods(details,r);
  renderRegisteredOrderHistory(details,r);
  if(r.synthetic_membership_periods_enabled&&r.active&&r.status==='active'&&r.membership_invoice_candidates?.length){
   const controls=el('details');controls.append(el('summary','Review membership paid period'),el('p','Select an already recorded, exact membership-only invoice. The server independently verifies original settlement, prior periods and member identity. No funds move.','fine'));
   const invoice=timeSelect('Membership settlement invoice',[['','Choose existing invoice'],...r.membership_invoice_candidates.map(v=>[v.invoice_id,human(v.plan)+' · '+money(v.total_cents)+' · '+v.invoice_id.slice(-8)])]);
   const note=timeInput('text','Membership period review note'),check=el('input'),label=el('label','I reviewed the fictional membership invoice and original receipt evidence. ');note.maxLength=240;check.type='checkbox';label.append(check);
   controls.append(invoice,note,label,action('Save reviewed membership period',()=>{if(!invoice.value||!note.value.trim()||!check.checked){setStatus('Review the existing membership settlement evidence first.');return;}beginWrite('/api/business/members/'+r.member_id+'/paid-period',{invoice_id:invoice.value,review_note:note.value,reviewed:true});}));details.append(controls);
   if(!r.membership_invoice_candidates_complete)details.append(el('p','First 20 invoice candidates shown.','fine'));
  }
  if(r.active&&r.status==='active'&&r.mixed_membership_candidates?.length){
   const controls=el('details');controls.append(el('summary','Review mixed membership paid period'),el('p','Select the original registered order. Only its explicitly allocated membership line is eligible. The server checks prior periods, cancellation and any returned funds. No funds move.','fine'));
   const selected=timeSelect('Mixed membership order',[['','Choose retained mixed order'],...r.mixed_membership_candidates.map(v=>[v.order_evidence_id,human(v.plan)+' · '+money(v.total_cents)+' · '+v.order_evidence_id.slice(-8)])]);
   const note=timeInput('text','Mixed membership review note'),check=el('input'),label=el('label','I reviewed the fictional mixed order membership allocation and receipt evidence. ');note.maxLength=240;check.type='checkbox';label.append(check);
   controls.append(selected,note,label,action('Save reviewed mixed membership period',()=>{const candidate=r.mixed_membership_candidates.find(v=>v.order_evidence_id===selected.value);if(!candidate||!note.value.trim()||!check.checked){setStatus('Review the retained mixed order allocation first.');return;}beginWrite('/api/business/members/'+r.member_id+'/paid-period',{invoice_id:candidate.invoice_id,order_evidence_id:candidate.order_evidence_id,review_note:note.value,reviewed:true});}));details.append(controls);
  }
  return [r.username,human(r.status),r.subscriptions.map(s=>human(s.plan)).join(', ')||'None',r.recorded_unused_quantity===null?'Review required':r.recorded_unused_quantity,r.payment_review?'Review required':'No pending flag',details];
 }));
 if(!data.complete)p.append(el('p','Showing up to 50 accounts and 50 records per history. No clinic-wide totals.','fine'));
}
function renderMemberDashboard(name,d,appointmentOptions){
 if(d.mode==='hosted_candidate')return renderRecordedMemberDashboard(name,d,appointmentOptions);
 const safety=panel('Development preview');
 safety.append(el('p','Invented records only. Billing, treatment redemption and automatic expiration are disabled. Sample credits are not a treatment authorization.','fine'));
 if(name==='membership'){
  const p=panel('Membership options');
  p.append(el('p','Enrollment: '+human(d.enrollment)),el('p','Plan interest: '+human(d.plan_interest)));
  const grid=el('div','','metrics');
  for(const plan of d.plans){const box=el('div','','metric');box.append(el('span',plan.name+(plan.code===d.plan_interest?' · Your preference':'')),el('strong',money(plan.price_cents)+'/mo'),el('p',plan.credits+' included IV entitlement'+(plan.credits===1?'':'s')+' per month'),el('p',plan.discount_percent+'% eligible Orange Aesthetics discount'),action('Review '+plan.name+' in cart',()=>{planIntent=plan.code;cartMode='edit';show('cart');}));grid.append(box);}
  p.append(grid,el('p','Wellness includes Mini PlenishIV; Performance and Elite include qualifying drips. NAD+ is separate. Terms and eligibility are subject to review. No online activation.','fine'));
  const h=panel('Simulated subscription history');table(h,['Plan','Status','Period start','Period end','Sample payment'],d.sample_subscriptions.map(x=>[human(x.plan),chip(x.state),textDate(x.period_start),textDate(x.period_end),x.payment_verified?'Verified fixture':'Not verified']));
 }else if(name==='benefits'){
  const p=panel('Sample IV benefit balance'),grid=el('div','','metrics');
  metric(grid,'Current-period sample credits',d.sample_credit_balance);
  metric(grid,'Unused paid sample credits',d.sample_paid_remaining);
  p.append(grid,el('p','The proposed expiration date is informational only. Paid value is retained pending legal review. No credits can be redeemed in this demo.','fine'));
  table(p,['Plan','Grant status','Issued','Used','Ledger remaining','Issue date','Proposed expiry'],d.sample_grants.map(g=>[human(g.plan),chip(g.status),g.quantity,g.redeemed,g.remaining,textDate(g.valid_from),textDate(g.proposed_expiry)]));
 }else if(name==='memberVisits'){
  if(memberTimeSelection)renderAppointmentRequest(appointmentOptions);else renderServiceRequests(appointmentOptions);
  const p=panel('Your appointment history');table(p,['Requested time (Pacific)','Service','Status','Action'],d.appointments.map(x=>[clinicDate(x.requested_at),human(x.service_code),chip(x.status),x.managed&&['requested','under_review','confirmed'].includes(x.status)?action('Cancel request',()=>appointmentWrite('/api/member/appointment-cancel',{appointment_id:x.id,from_status:x.status},'memberVisits','Demo appointment cancelled.')):'—']));
  p.append(el('p','Only your own sample appointments. Staff review is required; cancellation does not initiate a refund. No actual request or treatment is sent.','fine'));
 }else if(name==='receipts'){
  const p=panel('Your invoices');table(p,['Invoice','Date','Status','Total','Balance'],d.invoices.map(x=>[x.id.slice(-8),textDate(x.created_at),chip(x.status),money(x.total_cents),money(x.balance_cents)]));
  const r=panel('Sample payment receipts');table(r,['Receipt','Invoice','Date','Status','Original amount','Reviewed manual refunds'],d.receipts.map(x=>[x.id.slice(-8),x.invoice_id.slice(-8),textDate(x.created_at),chip(x.status),money(x.amount_cents),x.manual_refunded_cents==null?'—':money(x.manual_refunded_cents)]));
  r.append(el('p','No real charge or payment receipt has been issued.','fine'));
 }
 content.append(el('p','History displays up to '+d.history_limit+' records per appointment, invoice and receipt list.','fine'));
}
function cartTotals(parent,cart){
 const grid=el('div','','metrics');
 metric(grid,'One-time reference subtotal',money(cart.one_time_cents));
 metric(grid,'Recurring monthly estimate',money(cart.recurring_monthly_cents));
 parent.append(grid,el('p','Tax, shipping, stock and eligible discounts are not yet verified. No amount is due today.','fine'));
}
function renderCheckoutReview(cart,orders){
 const p=panel('Review checkout');
 p.append(el('p','This is a draft review, not an order or payment. No monthly membership is required.','fine'));
 table(p,['One-time items','Quantity','Reference total'],cart.lines.filter(i=>i.kind!=='membership').map(i=>[i.name+(i.size?' · '+i.size:''),i.quantity,money(i.total_cents)]));
 table(p,['Monthly membership','Quantity','Monthly estimate'],cart.lines.filter(i=>i.kind==='membership').map(i=>[i.name,i.quantity,money(i.total_cents)]));
 cartTotals(p,cart);
 if(cart.lines.some(i=>i.kind==='iv'))p.append(el('p','IV treatment is pending clinical screening and authorization. A cart selection is not a medical order.'));
 if(cart.lines.some(i=>i.kind==='membership'))p.append(el('p','A paid membership requires approved terms and separate recurring billing authorization. No subscription has started.'));
 const back=action('Back to my cart',()=>{cartMode='edit';show('cart');});
 const disabled=el('button','Secure payment not available');disabled.disabled=true;
 const controls=el('div','','cart-review-actions');controls.append(back,disabled);p.append(controls);
 if(checkoutSimulation){
  p.append(el('p','Local checkout simulation only. No card details, real charge, automatic renewal, or treatment authorization.','fine'));
  const open=orders.records.filter(o=>['pending','provider_pending'].includes(o.status));
  if(!open.length&&cart.lines.length){const membership=cart.lines.some(i=>i.kind==='membership');p.append(action(membership?'Prepare membership test payment':'Prepare one-time test payment',()=>prepareTestCheckout(cart,membership)));if(membership&&cart.one_time_cents>0)p.append(el('p','Membership is reviewed separately first. Your one-time selections remain in the cart.','fine'));}
  renderTestOrders(orders,true);
 }
}
function renderCart(cart,orders,stock){
 if(cartMode==='review'){renderCheckoutReview(cart,orders);return;}
 const p=panel('Your account cart');
 p.append(el('p','Free account. No monthly plan required. Reference estimates only; no payment, booking or treatment authorization.','fine'));
 const guest=pendingRetail();
 if(guest.length)p.append(action('Import skincare selections',()=>importCart(cart,guest)));
 const selected=new Map(cart.selections);
 const change=(sku,delta)=>{
  const item=cart.catalog.find(i=>i.sku===sku);
  if(!item)return;
  const n=(selected.get(sku)??0)+delta;
  if(n<=0)selected.delete(sku);
  else{
   if(item.kind!=='retail')for(const other of cart.catalog)if(other.kind===item.kind&&other.sku!==sku)selected.delete(other.sku);
   selected.set(sku,Math.min(n,item.max));
  }
  planIntent=null;saveCart(cart,[...selected]);
 };
 if(planIntent){
  const candidate=cart.catalog.find(i=>i.sku==='membership_'+planIntent);
  if(candidate){const offer=el('div','','cart-plan-review');offer.append(el('h3','Review selected plan'),el('p',candidate.name+' · '+money(candidate.cents)+'/month. Your existing cart will remain unchanged unless you confirm this selection.'),action('Add '+candidate.name+' to cart',()=>change(candidate.sku,1)),action('Continue without this plan',()=>{planIntent=null;show('cart');}));p.append(offer);}
 }
 table(p,['Item','Quantity','Reference total','Edit'],cart.lines.map(i=>{
  const controls=el('div');
  if(i.kind==='retail'){
   const minus=action('−',()=>change(i.sku,-1));minus.setAttribute('aria-label','Decrease '+i.name+' '+i.size);minus.disabled=i.quantity<=1;
   const plus=action('+',()=>change(i.sku,1));plus.setAttribute('aria-label','Increase '+i.name+' '+i.size);plus.disabled=i.quantity>=i.max;
   controls.append(minus,plus);
  }
  const remove=action('Remove',()=>change(i.sku,-i.quantity));remove.setAttribute('aria-label','Remove '+i.name+(i.size?' '+i.size:''));controls.append(remove);
  return [i.name+(i.size?' · '+i.size:'')+(i.kind==='membership'?' / month':''),i.quantity,money(i.total_cents),controls];
 }));
 cartTotals(p,cart);
 const review=action('Review checkout',()=>{cartMode='review';show('cart');});review.disabled=!cart.lines.length;p.append(review);
 for(const [kind,title] of [['retail','Skincare'],['iv','Individual IV selections'],['membership','Optional paid membership']]){
  const list=panel(title);
  if(kind==='iv')list.append(el('p','Select one intended IV visit at a time in this demo. No treatment or combination is authorized. Variable-price and add-on treatments require separate clinician review.','fine'));
  if(kind==='membership')list.append(el('p','Choose at most one monthly plan. Registration remains free; choosing a plan does not activate a subscription.','fine'));
  const options=cart.catalog.filter(i=>i.kind===kind);
  const inventory=kind==='retail'&&stock?new Map(stock.records.map(r=>[r.sku,r.available])):null;
  table(list,inventory?['Item','Reference price','Test stock','Select']:['Item','Reference price','Select'],options.map(i=>{
   const b=action((kind==='membership'?'Choose ':kind==='iv'?'Select ':'Add ')+i.name+(i.size?' '+i.size:''),()=>change(i.sku,1));
   if((selected.get(i.sku)??0)>=i.max||inventory&&(selected.get(i.sku)??0)>=(inventory.get(i.sku)??0))b.disabled=true;
   const columns=[i.name+(i.size?' · '+i.size:''),money(i.cents)+(kind==='membership'?' / month':'')];if(inventory)columns.push((inventory.get(i.sku)??0)+' available');return [...columns,b];
  }));
 }
 const b=el('button','Secure payment not available');b.disabled=true;p.append(b);
 if(checkoutSimulation&&orders.records.length)renderTestOrders(orders,false);
}
async function saveCart(cart,items){
 if(busy)return;const stamp=++epoch;lock(true);setStatus('Saving account cart…');let message='';
 try{await api('/api/member/cart/update',{method:'POST',body:{operation:'replace',items,expected_revision:cart.revision}});message='Account cart saved.';}
 catch(e){if(e.status===401){if(stamp===epoch)signout(errorText(e));return;}message=errorText(e);}
 finally{if(stamp===epoch)lock(false);}
 if(stamp===epoch)await show('cart',message);
}
async function importCart(cart,guest){
 if(busy)return;const stamp=++epoch;lock(true);let message='';
 try{await api('/api/member/cart/update',{method:'POST',body:{operation:'import_retail',items:guest,expected_revision:cart.revision}});if(stamp===epoch)clearImportedRetail(guest);message='Skincare selections imported.';}
 catch(e){if(e.status===401){if(stamp===epoch)signout(errorText(e));return;}message='Cart import not confirmed. Your anonymous selections remain available. '+errorText(e);}
 finally{if(stamp===epoch)lock(false);}
 if(stamp===epoch)await show('cart',message);
}
async function prepareTestCheckout(cart,membership){
 if(busy)return;
 const stamp=++epoch;lock(true);setStatus('Preparing test quote…');let message='';
 try{
  await api(membership?'/api/member/test-membership-checkout':'/api/member/test-purchase-checkout',{method:'POST',body:membership?{expected_revision:cart.revision,separate:true}:{expected_revision:cart.revision}});
  message='Test quote ready. Review the amount before confirming.';
 }catch(e){if(stamp===epoch&&e.status===401){signout(errorText(e));return;}message=errorText(e);}
 finally{if(stamp===epoch)lock(false);}
 if(stamp===epoch)await show('cart',message);
}
async function confirmTestCheckout(order,returnView){
 if(busy)return;
 const stamp=++epoch;lock(true);setStatus('Confirming simulated payment…');let message='';
 try{
  const {checkout}=await api('/api/member/test-checkout-confirm',{method:'POST',body:{kind:order.kind,order_id:order.id,expected_amount_cents:order.amount_cents}});
  message=checkout.state==='paid'?'Simulated payment confirmed. No real charge or treatment authorization.':'Test checkout state: '+human(checkout.state);
 }catch(e){if(stamp===epoch&&e.status===401){signout(errorText(e));return;}message='Payment result not confirmed. Review saved test orders before retrying. '+errorText(e);}
 finally{if(stamp===epoch)lock(false);}
 if(stamp===epoch)await show(returnView,message);
}
function renderGuestOrderLink(){
 const p=panel('Link an earlier guest skincare order'),code=el('textarea'),review=el('input'),label=el('label',' I have the private code for this test order and want to link only its purchase history to this demo account.');
 p.append(el('p','A paid or refunded synthetic guest order can be linked once using the private recovery code and your authenticated account. This does not verify an email address, merge customer records or authorize marketing or treatment.','fine'));
 code.rows=3;code.maxLength=101;code.autocomplete='off';code.spellcheck=false;code.setAttribute('aria-label','Private guest recovery code');
 review.type='checkbox';label.prepend(review);
 const save=action('Link guest purchase history',async()=>{
  if(busy)return;
  const raw=code.value.trim();
  if(!review.checked||!/^[a-f0-9-]{36}\.[a-f0-9]{64}$/.test(raw)){setStatus('Enter the private order code and acknowledge the history link.');return;}
  const [order_id,checkout_token]=raw.split('.');
  const stamp=++epoch;lock(true);setStatus('Linking fictional guest purchase history…');let message='';
  try{await api('/api/member/test-guest-order-link',{method:'POST',body:{order_id,checkout_token,reviewed:true}});code.value='';message='Guest purchase history linked. Email remains unverified.';}
  catch(e){if(stamp===epoch&&e.status===401){signout(errorText(e));return;}message=errorText(e);}
  finally{if(stamp===epoch)lock(false);}
  if(stamp===epoch)await show('receipts',message);
 });
 p.append(code,label,save);
}
function renderTestOrders(data,confirm,returnView='cart'){
 const p=panel('Test orders and payment history');
 p.append(el('p','Reference-price test records only. Pending quotes are not debts. No actual receipt, tax, shipping, stock reservation or clinical clearance.','fine'));
 if(!data.complete)p.append(el('p','Showing the most recent 50 records.','fine'));
 for(const o of data.records){
  const card=el('div','','metric');card.append(el('h3',(o.kind==='membership'?human(o.label)+' membership':'One-time purchase')+' · '+human(o.status)),el('p','Order '+o.id.slice(-8)+' · '+textDate(o.created_at)),el('p','Subtotal '+money(o.subtotal_cents)+' · Discount '+money(o.discount_cents)),el('strong',money(o.amount_cents)+(o.kind==='membership'?' / simulated month':'')+' USD'));
  if(o.kind==='membership')card.append(el('p',o.credit_quantity+' IV entitlements on verified test payment. No automatic renewal or live enrollment.'));
  if(o.lines.length)table(card,['Item','Quantity','Discount','Test total'],o.lines.map(l=>[human(l.sku),l.quantity,money(l.discount_cents),money(l.total_cents)]));
  if(o.stock_managed)card.append(el('p','Skincare: '+human(o.retail_status)+(o.iv_pending?' · IV clinical review pending':'')+' (test only).'));
  if(o.refunded_cents>0)card.append(el('p','Recorded synthetic refund: '+money(o.refunded_cents)));
  if(o.failure_count>0)card.append(el('p','Recorded payment failures: '+o.failure_count));
  if(o.cancellation_effective_at)card.append(el('p','Future simulated renewal cancelled effective '+textDate(o.cancellation_effective_at)+'.'));
  if(o.status==='provider_pending')card.append(el('p','Provider-bound test order awaiting signed invoice evidence. The local payment simulator cannot settle it.','fine'));
  if(o.status==='pending'){
   card.append(el('p','Quote expires '+textDate(o.expires_at)+'. Your confirmation applies only to this saved quote.'));
   if(confirm)card.append(action('Confirm simulated '+(o.kind==='membership'?'membership':'one-time')+' payment',()=>confirmTestCheckout(o,returnView)));
   else if(returnView==='cart')card.append(action('Review pending test payment',()=>{cartMode='review';show('cart');}));
  }
  p.append(card);
 }
 if(!data.records.length)p.append(el('p','No test orders.'));
}
function renderTestMembershipLifecycle(orders){
 const p=panel('Simulated membership renewal');
 p.append(el('p','This controls local test records only. There is no automatic charge or real subscription cancellation. Stopping future renewal preserves the already paid period and credit history.','fine'));
 const latest=orders.records.find(o=>o.kind==='membership'&&o.subscription_id);
 if(!latest){p.append(el('p','No paid test membership.'));return;}
 if(latest.payment_source==='stripe_test'){p.append(el('p','Provider-bound test subscription: cancellation must be confirmed by its provider.','fine'));return;}
 if(latest.cancellation_effective_at){p.append(el('p','Future simulated renewal stopped effective '+textDate(latest.cancellation_effective_at)+'.'));return;}
 p.append(action('Stop future simulated renewals',async()=>{
  if(busy)return;const stamp=++epoch;lock(true);let message='';
  try{await api('/api/member/test-membership-cancel',{method:'POST',body:{subscription_id:latest.subscription_id}});message='Future simulated renewals stopped.';}
  catch(e){if(stamp===epoch&&e.status===401){signout(errorText(e));return;}message=errorText(e);}
  finally{if(stamp===epoch)lock(false);}
  if(stamp===epoch)await show('membership',message);
 }));
}
function renderOwnerRefund(order,details){
 const remaining=order.amount_cents-order.refunded_cents;
 if(order.state!=='paid'||remaining<=0||order.payment_source!=='fixture')return;
 const section=el('div','','metric'),amount=el('input'),reason=el('select'),confirm=el('button','Confirm simulated refund'),summary=el('p');
 amount.type='number';amount.min='0.01';amount.max=(remaining/100).toFixed(2);amount.step='0.01';amount.setAttribute('aria-label','Refund amount in dollars');amount.value=(remaining/100).toFixed(2);
 for(const [value,label] of [['customer_request','Customer request'],['test_correction','Test correction'],['stock_unavailable','Stock unavailable']]){const option=el('option',label);option.value=value;reason.append(option);}
 reason.setAttribute('aria-label','Refund reason');confirm.hidden=true;
 let draft=null;
 const review=action('Review simulated refund',()=>{
  const n=Math.round(Number(amount.value)*100);
  if(!/^\d+(?:\.\d{1,2})?$/.test(amount.value)||!Number.isSafeInteger(n)||n<1||n>remaining){summary.textContent='Enter a valid amount up to '+money(remaining)+'.';return;}
  draft={kind:order.kind,order_id:order.id,request_id:crypto.randomUUID(),amount_cents:n,expected_refunded_cents:order.refunded_cents,reason:reason.value};
  amount.disabled=true;reason.disabled=true;review.disabled=true;summary.textContent='Confirm '+money(n)+' synthetic refund. No actual provider refund or stock return.';confirm.hidden=false;
 });
 confirm.addEventListener('click',async()=>{
  if(busy||!draft)return;
  const stamp=++epoch;lock(true);let message='';
  try{await api('/api/owner/test-refund',{method:'POST',body:draft});message='Simulated refund recorded.';}
  catch(e){if(stamp===epoch&&e.status===401){signout(errorText(e));return;}message='Refund result unconfirmed. Review the current retained balance before retrying. '+errorText(e);}
  finally{if(stamp===epoch)lock(false);}
  if(stamp===epoch)await show('commerceReview',message);
 });
 section.append(el('h3','Test refund'),el('p','Remaining refundable '+money(remaining)),amount,reason,review,summary,confirm);details.append(section);
}
async function stockWrite(path,body,message){
 if(hostedReview&&path==='/api/owner/test-retail-receive')path='/api/owner/retail/receive';
 if(hostedReview&&path==='/api/staff/test-retail-fulfill'){path='/api/staff/retail/handoff';body={invoice_id:body.order_id,reviewed:true};}
 if(busy)return;const stamp=++epoch;lock(true);setStatus('Saving synthetic stock or accounting action…');let result='';
 try{await api(path,{method:'POST',body});result=message;}
 catch(e){if(stamp===epoch&&e.status===401){signout(errorText(e));return;}result=errorText(e);}
 finally{if(stamp===epoch)lock(false);}
 if(stamp===epoch)await show(view,result);
}
function renderStockManagement(stock){
 const p=panel('Skincare inventory — test stock');
 p.append(el('p','Invented inventory only. Pending quotes reserve stock for 30 minutes. Paid reservations are retained until handoff or full refund. Refunds never automatically restock handed-off items.','fine'));
 table(p,['Product','On hand','Reserved','Available','Receive test stock'],stock.records.map(r=>{
  const controls=el('div'),qty=el('input');qty.type='number';qty.min='1';qty.max='10000';qty.step='1';qty.value='1';qty.setAttribute('aria-label','Receive quantity '+r.name);
  const cost=el('input');cost.type='number';cost.min='0';cost.step='0.01';cost.placeholder='Unit cost USD (optional)';cost.setAttribute('aria-label','Unit cost USD '+r.name);
  const button=action('Receive '+r.name,()=>{const n=Number(qty.value),c=cost.value===''?null:Math.round(Number(cost.value)*100);if(!Number.isSafeInteger(n)||n<1||n>10000||c!==null&&(!/^\d+(?:\.\d{1,2})?$/.test(cost.value)||!Number.isSafeInteger(c)||c<0||c>99999999)){setStatus('Enter a valid stock quantity and optional unit cost.');return;}stockWrite('/api/owner/test-retail-receive',{sku:r.sku,quantity:n,unit_cost_cents:c,request_id:crypto.randomUUID()},'Test stock received.');});
  controls.append(qty,cost,button);
  return [r.name,r.on_hand,r.reserved,r.available,controls];
 }));
}
async function ivWrite(path,body,message){
 if(busy)return;const stamp=++epoch;lock(true);let outcome='';
 try{await api(path,{method:'POST',body});outcome=message;}
 catch(e){if(stamp===epoch&&e.status===401){signout(errorText(e));return;}outcome=errorText(e);}
 finally{if(stamp===epoch)lock(false);}
 if(stamp===epoch)await show('paidIv',outcome);
}
async function timeWrite(path,body,message){
 if(hostedReview)path=path.replace('/test-time/','/time/');
 if(busy)return;const stamp=++epoch;lock(true);setStatus('Saving synthetic time action…');let outcome='';
 try{await api(path,{method:'POST',body});outcome=message;}
 catch(e){if(stamp===epoch&&e.status===401){signout(errorText(e));return;}outcome=errorText(e);}
 finally{if(stamp===epoch)lock(false);}
 if(stamp===epoch)await show('staffTime',outcome);
}
function timeInput(type,label,value=''){const input=el('input');input.type=type;input.setAttribute('aria-label',label);input.value=value;return input;}
function timeSelect(label,options){const select=el('select');select.setAttribute('aria-label',label);for(const [value,text] of options){const o=el('option',text);o.value=value;select.append(o);}return select;}
function staffLabel(id){if(hostedReview)return 'Staff '+id.slice(-8);return ({'00000000-0000-4000-8000-000000000004':'Manager','00000000-0000-4000-8000-000000000005':'Clinician','00000000-0000-4000-8000-000000000006':'Medical assistant'})[id]??'Fixture staff';}
function renderStaffTime(data,sheets,matches){
 const root=panel('Disposable staff clock and payroll preparation');
 root.append(el('p','Invented staff only. Unpaid meals require explicit off-duty confirmation; paid rest remains paid. Standard nonexempt hourly preview assumes a Monday–Sunday Pacific calendar workweek. Ordinary overnight splits require retained owner review. Different effective hourly rates require explicit hourly-only weighted-rate review. DST, split breaks, multi-day shifts and alternative workday policies remain blocked. No payroll disbursement.','fine'));
 const own=role!=='owner',records=own?[data.clock]:data.records;
 for(const s of records){
  const card=el('div','','metric');card.append(el('h3',staffLabel(s.staff_id)),el('p','Clock status: '+human(s.status)));
  if(own){
   const actions={out:[['in','Clock in']],working:[['break-start','Start unpaid meal'],['rest-start','Start paid rest'],['out','Clock out']],break:[['break-end','End unpaid meal']],paid_rest:[['rest-end','End paid rest']]}[s.status]??[];
   const off=el('input'),label=el('label','I am relieved of all duties for this unpaid meal. ');off.type='checkbox';label.append(off);if(s.status==='working')card.append(label);
   for(const [value,name] of actions)card.append(action(name,()=>{if(value==='break-start'&&!off.checked){setStatus('Confirm off-duty meal before starting it.');return;}timeWrite('/api/staff/test-time/clock',{action:value,request_id:crypto.randomUUID(),off_duty_reviewed:value==='break-start'},'Test clock recorded.');}));
   const date=timeInput('date','Correction date'),kind=timeSelect('Correction kind',[['missed-in','Missed clock in'],['missed-out','Missed clock out'],['break','Meal correction'],['rest','Paid rest correction'],['other','Timestamp correction']]),reason=timeInput('text','Invented correction reason');
   card.append(el('h4','Request correction'),date,kind,reason,action('Submit time correction request',()=>timeWrite('/api/staff/test-time/correction',{request_id:crypto.randomUUID(),date:date.value,kind:kind.value,reason:reason.value},'Correction requested.')));
  }else{
   const date=timeInput('date','Effective pay rate date'),rate=timeInput('number','Hourly rate USD'),note=timeInput('text','Invented pay rate reason');rate.min='0.01';rate.step='0.01';
   card.append(el('h4','Synthetic hourly rate'),date,rate,note,action('Record test hourly rate',()=>timeWrite('/api/owner/test-time/rate',{staff_id:s.staff_id,request_id:crypto.randomUUID(),effective_date:date.value,hourly_cents:Math.round(Number(rate.value)*100),reason:note.value},'Test pay rate recorded.')));
  }
  if(s.rates.length){
   const rateHistory=el('details');rateHistory.append(el('summary','Retained hourly rate history'));
   const latest=new Map(s.rates.map(r=>[r.effective_date,r.id]));
   table(rateHistory,['Effective date','Hourly rate','Record','Status','Reason'],s.rates.map(r=>[r.effective_date,money(r.hourly_cents),r.id,latest.get(r.effective_date)===r.id?'Current':'Superseded',r.reason]));
   if(!own){
    const select=timeSelect('Current rate to correct',s.rates.filter(r=>latest.get(r.effective_date)===r.id).map(r=>[r.id,r.effective_date+' · '+money(r.hourly_cents)])),amount=timeInput('number','Corrected hourly rate USD');amount.min='0.01';amount.step='0.01';
    rateHistory.append(select,amount);const f=financialReviewFields(rateHistory);
    rateHistory.append(action('Record reviewed rate correction',()=>{
     const current=s.rates.find(r=>r.id===select.value),hourly_cents=reviewCents(amount,false);
     if(!current||hourly_cents===null||!f.check.checked||!f.note.value.trim()){setStatus('Review the current rate and correction evidence.');return;}
     timeWrite('/api/owner/test-time/rate-correction',{staff_id:s.staff_id,request_id:crypto.randomUUID(),effective_date:current.effective_date,expected_rate_id:current.id,hourly_cents,review_note:f.note.value,reviewed:true},'Test rate correction recorded.');
    }));
   }card.append(rateHistory);
  }
  if(!own&&s.access_active===false){const d=el('details');d.append(el('summary','Prepare retained time correction for inactive staff'),el('p','Owner-entered evidence, not an employee attestation. Do not infer missing punches.','fine'));const date=timeInput('date','Retained correction date'),kind=timeSelect('Retained correction kind',[['missed-in','Missed clock in'],['missed-out','Missed clock out'],['break','Meal correction'],['rest','Paid rest correction'],['other','Timestamp correction']]);d.append(date,kind);const f=financialReviewFields(d);d.append(action('Record reviewed owner correction request',()=>{if(!f.check.checked||!date.value||!f.note.value.trim()){setStatus('Review historical correction evidence.');return;}timeWrite('/api/owner/test-time/offboard-correction',{staff_id:s.staff_id,request_id:crypto.randomUUID(),date:date.value,kind:kind.value,reason:f.note.value,reviewed:true},'Owner correction request retained.');}));card.append(d);}
  table(card,['Clock action','Recorded instant'],s.events.slice(-30).map(e=>[human(e.action),textDate(e.instant)]));
  for(const c of s.corrections.slice(-20)){
   const box=el('div','','metric');box.dataset.correctionId=c.id;box.append(el('p',c.date+' · '+human(c.kind)+' · '+human(c.status)),el('p',c.reason));if(c.source==='owner_offboarded_staff')box.append(el('p','Owner-entered request; no employee attestation.','fine'));if(c.removed_rest?.length||c.inserted_rest?.length){table(box,['Retained evidence','Clock action','UTC instant'],[...(c.removed_rest??[]).map(e=>['Original',human(e.action),textDate(e.instant)]),...(c.inserted_rest??[]).map(e=>['Corrected',human(e.action),textDate(e.instant)])]);}
   if(!own&&c.status==='pending'){
    const operation=timeSelect('Correction operation',c.kind==='rest'?[['insert-rest','Insert missing paid rest'],['remove-rest','Remove incorrect paid rest'],['replace-rest','Replace paid-rest interval']]:[['insert-punch','Insert missed punch'],['insert-meal','Insert off-duty meal'],['replace-punch','Replace timestamp'],['remove-meal','Remove recorded meal']]),first=timeInput('text','First UTC ISO timestamp'),second=timeInput('text','Second UTC ISO timestamp (if needed)'),third=timeInput('text','Third UTC ISO timestamp (rest replacement end)'),review=timeInput('text','Owner correction audit note');
    box.append(operation,first,second);if(c.kind==='rest')box.append(third,el('p','Insert: start and end. Remove: original start. Replace: original start, corrected start, corrected end. Paid rest remains paid, and only completed same-day intervals are supported.','fine'));box.append(review,el('p','Use UTC ISO timestamps from the clock record. Inserting an unpaid meal requires reviewed off-duty evidence in the audit note.','fine'));
    const decide=decision=>{const op=decision==='rejected'?null:operation.value;const body={staff_id:s.staff_id,request_id:crypto.randomUUID(),correction_id:c.id,decision,note:review.value,operation:op,instant:op==='insert-punch'?first.value:null,start:op==='replace-rest'?second.value:['insert-meal','remove-meal','insert-rest','remove-rest'].includes(op)?first.value:null,end:op==='replace-rest'?third.value:['insert-meal','insert-rest'].includes(op)?second.value:null,original:['replace-punch','replace-rest'].includes(op)?first.value:null,replacement:op==='replace-punch'?second.value:null};timeWrite('/api/owner/test-time/correction',body,'Correction decision recorded.');};
    box.append(action('Apply reviewed correction',()=>decide('accepted-for-correction')),action('Reject correction request',()=>decide('rejected')));
   }card.append(box);
  }
  const week=timeInput('date','Workweek Monday '+staffLabel(s.staff_id)),preview=el('div');
  card.append(el('h4','Weekly time and wages'),week,action('Preview week',async()=>{if(busy)return;const stamp=epoch;lock(true);try{
   const result=await api((hostedReview?'/api/staff/time/week?':'/api/staff/test-time/week?')+new URLSearchParams({staff_id:s.staff_id,week_start:week.value})),r=hostedReview?result.preview:result.week;if(stamp!==epoch)return;
   preview.replaceChildren(el('p','Regular '+r.regular_minutes+' min · overtime '+r.overtime_minutes+' min · double time '+r.doubletime_minutes+' min'),el('p','Gross hourly wage preview: '+money(r.base_and_overtime_cents)),el('p',r.flags.length?r.flags.map(human).join(' · '):'No preview flags'));
   table(preview,['Day','Worked hours','Overtime hours','Double time hours','Break review'],r.daily.map(d=>[d.date,(d.worked_ms/3600000).toFixed(2),(d.overtime_ms/3600000).toFixed(2),(d.doubletime_ms/3600000).toFixed(2),d.issues.map(human).join(', ')]));
   if(r.weighted_rate_candidate||r.rate_calculation){
    const c=r.weighted_rate_candidate,calc=c?.calculation??r.rate_calculation;
    preview.append(el('h4',c?'Proposed weighted hourly rate — not yet approved':'Reviewed weighted hourly rate'),el('p','Straight time '+money(calc.straight_time_cents)+'; overtime premium '+money(calc.overtime_premium_cents)+'; gross before break premiums '+money(calc.base_and_overtime_cents)+'; weighted regular rate (display rounded) '+money(calc.display_hourly_cents)+'.'));
    table(preview,['Pacific date','Rate evidence','Hourly rate','Hours worked'],calc.daily.map(d=>[d.date,d.rate_id,money(d.hourly_cents),(d.worked_ms/3600000).toFixed(2)]));
    if(r.weighted_rate_review)preview.append(el('p',r.weighted_rate_review.review_note));
    if(c&&!own){
     const hourly=el('input'),label=el('label','I confirmed this invented workweek has established hourly rates only, with no other includable remuneration. ');hourly.type='checkbox';label.append(hourly);preview.append(label);
     const f=financialReviewFields(preview),selectedWeek=r.week_start;
     preview.append(action('Record reviewed weighted hourly rate',()=>{
      if(week.value!==selectedWeek||!hourly.checked||!f.check.checked||!f.note.value.trim()){setStatus('Review hourly-only compensation and current workweek evidence.');return;}
      timeWrite('/api/owner/test-time/weighted-rate-review',{staff_id:s.staff_id,week_start:selectedWeek,request_id:crypto.randomUUID(),expected_review_id:c.expected_review_id,evidence_digest:c.evidence_digest,review_note:f.note.value,reviewed:true,hourly_only_confirmed:true},'Test weighted hourly rate reviewed.');
     }));
    }
   }
   if(r.overnight_review)preview.append(el('p','Reviewed overnight allocation · '+textDate(r.overnight_review.reviewed_at)+' · '+r.overnight_review.review_note));
   if(r.overnight_candidate){
    const c=r.overnight_candidate;
    preview.append(el('h4','Proposed ordinary overnight allocation — not yet approved'),el('p','The original UTC punches stay unchanged. Review all affected dates and the complete original meal/rest evidence, including any adjacent workweek. '+(c.prior_review_stale?'Earlier review is stale.':'')));
    table(preview,['Source shift start','Source shift end','Proposed Pacific workday','Segment start (UTC)','Segment end (UTC)'],c.sessions.flatMap(s=>s.segments.map(x=>[textDate(s.start),textDate(s.end),x.date,textDate(x.start),textDate(x.end)])));
    table(preview,['Source shift','Break type','Start (UTC)','End (UTC)'],c.sessions.flatMap(s=>[...s.meals.map(b=>[textDate(s.start),'Unpaid meal',textDate(b.start),textDate(b.end)]),...s.rests.map(b=>[textDate(s.start),'Paid rest',textDate(b.start),textDate(b.end)])]));
    table(preview,['Day','Proposed worked hours','Proposed overtime','Proposed double time','Review flags'],c.time.daily.map(d=>[d.date,(d.worked_ms/3600000).toFixed(2),(d.overtime_ms/3600000).toFixed(2),(d.doubletime_ms/3600000).toFixed(2),d.issues.map(human).join(', ')]));
    if(!own){const review=financialReviewFields(preview),selectedWeek=r.week_start;
     preview.append(action('Record reviewed overnight allocation',()=>{
      if(week.value!==selectedWeek||!review.check.checked||!review.note.value.trim()){setStatus('Review the current week and complete overnight evidence.');return;}
      timeWrite('/api/owner/test-time/overnight-review',{staff_id:s.staff_id,week_start:selectedWeek,request_id:crypto.randomUUID(),expected_review_id:c.expected_review_id,evidence_digest:c.evidence_digest,review_note:review.note.value,reviewed:true},'Test overnight allocation reviewed.');
     }));
    }
   }
   if(!own&&s.access_active===false&&r.worked_minutes>0&&!r.flags.some(f=>['OPEN_CLOCK_SESSION','CROSS_MIDNIGHT_REVIEW','DST_WORKWEEK_REVIEW','MULTIPLE_RATE_REVIEW'].includes(f))){const d=el('details');d.append(el('summary','Prepare closed week for inactive staff'),el('p','Owner preparation only; not an employee submission or approved payroll. Review actual evidence and any final wage obligations.','fine'));const f=financialReviewFields(d),selectedWeek=r.week_start;d.append(action('Retain reviewed inactive staff workweek',()=>{if(week.value!==selectedWeek||!f.check.checked||!f.note.value.trim()){setStatus('Review the current time evidence.');return;}timeWrite('/api/owner/test-time/offboard-submit',{staff_id:s.staff_id,week_start:selectedWeek,request_id:crypto.randomUUID(),expected_time_digest:r.time_evidence_digest,review_note:f.note.value,reviewed:true},'Owner workweek preparation retained.');}));preview.append(d);}
  }catch(e){if(stamp===epoch)setStatus(errorText(e));}finally{if(stamp===epoch)lock(false);}}),preview);
  if(own)card.append(action('Submit closed workweek',()=>timeWrite('/api/staff/test-time/submit',{week_start:week.value,request_id:crypto.randomUUID()},'Test timesheet submitted.')));
  root.append(card);
 }
 const list=panel('Retained weekly timesheets');
 for(const row of sheets.records){
  const c=el('div','','metric');c.dataset.weekSheet=row.id;c.append(el('h3',staffLabel(row.staff_id)+' · '+row.week_start),el('p',human(row.status)+(row.stale?' — changed; resubmit required':'')),el('p',row.time_snapshot.worked_minutes+' worked minutes'));
  if(row.submission_source&&row.submission_source!=='employee')c.append(el('p',row.submission_source==='owner_offboarded_staff'?'Owner-prepared for inactive staff; no employee attestation.':'Owner reopened prior review.'),el('p',row.submission_note??''));
  if(row.payroll_snapshot)c.append(el('p','Approved gross preparation '+money(row.payroll_snapshot.gross_preparation_cents)));
  if(!own&&row.status==='pending'&&!row.stale){
   const meal=timeInput('number','Reviewed meal premium days','0'),rest=timeInput('number','Reviewed rest premium days','0'),note=timeInput('text','Timesheet review note'),confirm=el('input'),label=el('label','I reviewed actual hours, rates and meal/rest premium obligations for this invented workweek. ');meal.min=rest.min='0';meal.max=rest.max='7';confirm.type='checkbox';label.append(confirm);c.append(meal,rest,note,label);
   const decide=decision=>{if(!confirm.checked){setStatus('Explicit weekly and premium review required.');return;}timeWrite('/api/owner/test-time/decide',{id:row.id,request_id:crypto.randomUUID(),decision,note:note.value,meal_premium_days:decision==='approved'?Number(meal.value):0,rest_premium_days:decision==='approved'?Number(rest.value):0,reviewed:true},'Test timesheet decision recorded.');};
   c.append(action('Approve test timesheet',()=>decide('approved')),action('Reject test timesheet',()=>decide('rejected')));
  }
  if(!own&&row.status==='approved'&&!row.stale){const correction=el('details');correction.append(el('summary','Correct reviewed premium decision'),el('p','Retain the original approved snapshot and require a new approval. This does not change any punches or authorize an exceptional workweek.','fine'));const f=financialReviewFields(correction);correction.append(action('Reopen approved test review',()=>{if(!f.check.checked||!f.note.value.trim()){setStatus('Explicit approval correction review required.');return;}timeWrite('/api/owner/test-time/reopen',{id:row.id,request_id:crypto.randomUUID(),note:f.note.value,reviewed:true},'Prior approval retained; new review pending.');}));c.append(correction);}
  list.append(c);
 }
 if(!own){
  const week=timeInput('date','Export workweek Monday'),csv=el('textarea');csv.readOnly=true;csv.setAttribute('aria-label','Synthetic payroll preparation CSV');csv.hidden=true;
  let prepared=null;const download=action('Download prepared payroll CSV',async()=>{
   if(busy||!prepared||prepared.week!==week.value)return;
   const stamp=epoch,prior=prepared;lock(true);setStatus('Revalidating approved payroll…');
   try{
    const current=(await api((hostedReview?'/api/owner/time/export?':'/api/owner/test-time/export?')+new URLSearchParams({week_start:prior.week}))).export;
    if(stamp!==epoch)return;
    if(current.csv!==prior.csv||current.approval_digest!==prior.digest){prepared=null;csv.value='';csv.hidden=true;download.hidden=true;setStatus('Payroll changed. Prepare and review the updated CSV before downloading.');return;}
    const href=URL.createObjectURL(new Blob([current.csv],{type:'text/csv;charset=utf-8'})),link=el('a');
    link.href=href;link.download='orange-aesthetics-synthetic-payroll-'+prior.week+'.csv';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(href),1000);
    setStatus('Synthetic payroll preparation ready. No disbursement.');
   }catch(e){if(stamp===epoch){prepared=null;csv.value='';csv.hidden=true;download.hidden=true;setStatus(errorText(e));}}
   finally{if(stamp===epoch)lock(false);}
  });download.hidden=true;
  week.addEventListener('input',()=>{prepared=null;csv.value='';csv.hidden=true;download.hidden=true;});
  list.append(week,action('Prepare payroll CSV',async()=>{if(busy)return;const stamp=epoch;lock(true);prepared=null;download.hidden=true;csv.hidden=true;setStatus('Preparing synthetic payroll…');try{
   const result=(await api((hostedReview?'/api/owner/time/export?':'/api/owner/test-time/export?')+new URLSearchParams({week_start:week.value}))).export;
   if(stamp===epoch){prepared={week:result.week_start,csv:result.csv,digest:result.approval_digest,gross:result.gross_preparation_cents};csv.value=result.csv;csv.hidden=false;download.hidden=false;setStatus('Synthetic payroll preparation ready. No disbursement.');}
  }catch(e){if(stamp===epoch)setStatus(errorText(e));}finally{if(stamp===epoch)lock(false);}}),download,csv);
  if(matches){
   const matchPanel=panel('Reviewed gross payroll matching (test)');payrollCoverage(matchPanel,matches);
   matchPanel.append(el('p','Prepare the selected workweek above, then match an approved or paid gross payroll expense for exactly the reviewed preparation amount. A changed approval invalidates its match; prior evidence is retained.','fine'));
   table(matchPanel,['Workweek','Gross evidence','Revision','Match status'],matches.records.map(r=>[r.week_start,money(r.matched_cents),r.revision,chip(r.current?'Current':'Review required')]));
   const expense=timeSelect('Gross payroll expense',[['','Choose gross payroll expense'],...matches.expenses.map(r=>[r.id,r.incurred_on+' · '+money(r.amount_cents)+' · '+human(r.status)+(r.matched?' · matched':'')])]);matchPanel.append(expense);
   const f=financialReviewFields(matchPanel);
   matchPanel.append(action('Match reviewed gross payroll',()=>{const e=matches.expenses.find(x=>x.id===expense.value),prior=matches.records.find(r=>r.week_start===week.value);if(!prepared||prepared.week!==week.value||!e||e.amount_cents!==prepared.gross||!f.check.checked||!f.note.value.trim()){setStatus('Prepare current payroll and choose an exact reviewed expense.');return;}timeWrite('/api/owner/test-time/payroll-match',{request_id:crypto.randomUUID(),week_start:prepared.week,expense_id:e.id,expected_match_id:prior?.id??null,expected_approval_digest:prepared.digest,review_note:f.note.value,reviewed:true},'Gross payroll expense matched.');}));
  }
 }
}
async function rosterWrite(body,message){
 if(busy||pending)return;const stamp=++epoch;lock(true);setStatus('Saving reviewed synthetic workforce action…');let outcome='';
 try{await api('/api/owner/roster/change',{method:'POST',body});outcome=message;}
 catch(e){if(stamp===epoch&&e.status===401){signout(errorText(e));return;}outcome=errorText(e);}
 finally{if(stamp===epoch)lock(false);}
 if(stamp===epoch)await show('workforceRoster',outcome);
}
function renderHostedWorkforceRoster(data){
 const p=panel('Canonical workforce roster rehearsal');
 p.append(el('p','Invented mapped staff only. Role changes and offboarding affect only this disposable clinic review. No account creation, actual employee provisioning, payroll or employment classification. Offboarding requires a closed clock and resolved assigned appointments; original records remain.','fine'));
 if(!data.complete)p.append(el('p','Showing up to 500 roster records.','fine'));
 for(const r of data.records){
  const row=el('div','','metric');row.dataset.rosterStaff=r.staff_id;
  row.append(el('h3',r.role==='owner'?'Owner':staffLabel(r.staff_id)),el('p','Current role: '+human(r.role)),el('p',r.access_active?'Fixture access active':'Fixture access inactive — historical obligations retained'),el('p','Roster revision '+r.revision+' · '+(r.workweek_policy?'Reviewed hourly test profile':'No reviewed hourly test profile')));
  if(role==='owner'&&r.role!=='owner'&&r.roster_active&&r.mapping_active){
   const select=timeSelect('New synthetic staff role',[['manager','Manager'],['clinician','Clinician'],['ma','Medical assistant'],['receptionist','Receptionist']].filter(([key])=>key!==r.role));
   const note=timeInput('text','Synthetic workforce review note');note.maxLength=240;
   const label=el('label','I reviewed the exact invented employee and intended access change. '),reviewed=el('input');reviewed.type='checkbox';label.append(reviewed);
   const base={staff_id:r.staff_id,expected_role:r.role,expected_active:true,expected_revision:r.revision,reviewed:true};
   const changeId=crypto.randomUUID(),offboardId=crypto.randomUUID();
   const submit=(to_role,to_active,request_id,message)=>{if(!reviewed.checked||!note.value.trim()){setStatus('Review the invented workforce evidence first.');return;}rosterWrite({...base,request_id,to_role,to_active,review_note:note.value},message);};
   row.append(select,note,label,action('Save reviewed role change',()=>submit(select.value,true,changeId,'Reviewed synthetic role change saved.')),action('Record reviewed offboarding',()=>submit(r.role,false,offboardId,'Reviewed synthetic offboarding saved.')));
  }
  p.append(row);
 }
 if(role==='owner'){
  const history=panel('Retained workforce transition history');
  if(!data.history_complete)history.append(el('p','Showing the most recent 100 retained transitions.','fine'));
  if(!data.history.length)history.append(el('p','No reviewed transitions recorded.'));
  for(const h of data.history){
   const item=el('div','','metric');item.dataset.rosterAction=h.request_id;
   item.append(el('p',staffLabel(h.staff_id)+' · Revision '+h.revision+' · '+human(h.result.previous_role)+' to '+human(h.result.role)+(h.result.roster_active?' · Access active':' · Offboarded')),el('p','Reviewed by '+staffLabel(h.result.actor_id)+' · '+textDate(h.result.recorded_at)),el('p',h.payload.review_note));
   history.append(item);
  }
 }
}

const workforcePath='/api/staff/workforce-calendar';
function pacificDateTime(value){
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(value)).map(p=>[p.type,p.value]));
 return parts.year+'-'+parts.month+'-'+parts.day+'T'+parts.hour+':'+parts.minute;
}
function calendarField(parent,label,input){const wrap=el('label',label+' ');wrap.className='workforce-field';wrap.append(input);parent.append(wrap);return input;}
function calendarReview(parent){
 const note=calendarField(parent,'Review note',timeInput('text','Calendar review note'));note.maxLength=240;
 const label=el('label','I reviewed the exact invented scheduling or planning evidence. ','guest-optin'),check=el('input');check.type='checkbox';label.prepend(check);parent.append(label);
 return ()=>{if(!check.checked||!note.value.trim()){setStatus('Review the invented calendar evidence first.');return null;}return {review_note:note.value.trim(),reviewed:true};};
}
function calendarWrite(endpoint,body,review){
 const evidence=review();if(!evidence)return;
 const payload={...body,request_id:crypto.randomUUID(),...evidence};
 if(new TextEncoder().encode(JSON.stringify(payload)).length>4096){setStatus('Planning request exceeds the reviewed transport limit. Reduce the number of rules.');return;}
 beginWrite(workforcePath+endpoint,payload);
}
async function calendarHistory(target,path){
 if(busy||pending)return;const stamp=epoch;lock(true);
 try{const data=await api(workforcePath+path);if(stamp!==epoch)return;
  target.replaceChildren(el('h4','Retained revision history'));
  for(const row of data.records){
   const result=row.result??{},payload=row.payload??{},state=result.state??payload.state;
   const item=el('div','','metric');item.append(el('p','Revision '+row.revision+' · '+human(result.status??state?.status??payload.action)),el('p',payload.review_note??result.review_note??'Retained reviewed evidence'));
   if(result.actor_id)item.append(el('p','Reviewed by '+staffLabel(result.actor_id)));
   if(result.recorded_at)item.append(el('p',textDate(result.recorded_at)));
   if(state?.rules)item.append(el('p',state.rules.map(r=>['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][r.weekday]+' '+r.start+'–'+r.end).join('; ')||'No recurring restrictions'));
   if(state?.start)item.append(el('p',state.start+' through '+state.end));
   if(result.starts_at&&result.ends_at)item.append(el('p',pacificDateTime(result.starts_at)+' – '+pacificDateTime(result.ends_at)));
   target.append(item);
  }
  setStatus('Retained calendar history loaded.');
 }catch(e){if(stamp===epoch){if(e.status===401){signout(errorText(e));return;}setStatus(errorText(e));}}
 finally{if(stamp===epoch)lock(false);}
}
function renderHostedWorkforceCalendar(data){
 const admin=['owner','manager'].includes(role),staff=data.staff??[],self=data.self_id;
 const staffName=id=>{const s=staff.find(r=>r.staff_id===id);return (s?.role==='owner'?'Owner':human(s?.role??'staff')+' · '+staffLabel(id))+(id===self?' (you)':'');};
 const targets=staff.filter(s=>s.active&&s.role!=='owner'&&(admin||s.staff_id===self));
 const local=(date)=>pacificDateTime(date).replace('T',' ');
 workforceDate=workforceDate||data.calendar.flat().find(d=>d.date===data.today)?.date||pacificDateTime(new Date()).slice(0,10);
 const p=panel('Planned workforce calendar');
 p.append(el('p','Pacific time · Invented staff only. Planned shifts are not worked time, payroll, clinical clearance or actual employee actions. Approved leave is shown separately; cancelled shifts remain in retained records.','fine'));
 const controls=el('div','','workforce-controls');
 const date=calendarField(controls,'Calendar date',timeInput('date','Calendar date',workforceDate));
 const mode=calendarField(controls,'Calendar view',timeSelect('Calendar view',[['week','Weekly'],['month','Monthly']]));mode.value=workforceView;
 controls.append(action('Show calendar',()=>{if(!date.value)return;workforceDate=date.value;workforceView=mode.value;show('workforceCalendar');}),action('Today',()=>{workforceDate=data.today;workforceView=mode.value;show('workforceCalendar');}));
 const move=delta=>{const d=new Date(workforceDate+'T00:00:00Z');if(workforceView==='month'){d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+delta);}else d.setUTCDate(d.getUTCDate()+7*delta);workforceDate=d.toISOString().slice(0,10);show('workforceCalendar');};
 controls.append(action('Previous period',()=>move(-1)),action('Next period',()=>move(1)));p.append(controls);
 const grid=el('div','','workforce-grid');grid.dataset.calendarView=workforceView;
 for(const day of data.calendar.flat()){
  const cell=el('section','','workforce-day');cell.dataset.calendarDay=day.date;if(day.inMonth===false)cell.classList.add('workforce-outside');
  const heading=new Intl.DateTimeFormat('en-US',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(day.date+'T00:00:00Z'));
  cell.append(el('h3',heading));if(!day.shifts.length&&!day.absentStaff.length)cell.append(el('p','No planned shifts','fine'));
  for(const s of day.shifts)cell.append(el('p',staffName(s.staff_id)+' · '+s.localStart.replace('T',' ')+' – '+s.localEnd.replace('T',' '),'workforce-shift'));
  for(const id of day.absentStaff)cell.append(el('p',staffName(id)+' · Approved leave','workforce-absence'));
  grid.append(cell);
 }
 p.append(grid);
 if(admin&&targets.length){
  const create=panel('Create reviewed shift'),form=el('div','','workforce-form');create.append(form);
  const target=calendarField(form,'Staff member',timeSelect('Shift staff',targets.map(s=>[s.staff_id,staffName(s.staff_id)])));
  const start=calendarField(form,'Pacific start',timeInput('datetime-local','Shift start',workforceDate+'T09:00')),end=calendarField(form,'Pacific end',timeInput('datetime-local','Shift end',workforceDate+'T17:00'));
  const review=calendarReview(form);
  form.append(action('Create reviewed shift',()=>{if(!start.value||!end.value){setStatus('Enter Pacific shift start and end.');return;}calendarWrite('/shift',{staff_id:target.value,shift_id:crypto.randomUUID(),expected_revision:0,action:'create',local_start:start.value,local_end:end.value},review);}));
 }
 const records=panel('Planned shifts and retained cancellations');
 if(!data.records.length)records.append(el('p','No shift records in this period.'));
 for(const s of data.records){
  const row=el('section','','metric workforce-record');row.dataset.calendarShift=s.id;
  row.append(el('h3',staffName(s.staff_id)),el('p',human(s.status)+' · Revision '+s.revision),el('p',local(s.clock_in)+' – '+local(s.clock_out)));
  if(admin){
   const history=el('div');row.append(action('View shift history',()=>calendarHistory(history,'/shift-history?'+new URLSearchParams({shift_id:s.id}))),history);
   if(s.status==='scheduled'&&pacificDateTime(s.clock_out).slice(0,10)>=data.today&&targets.some(x=>x.staff_id===s.staff_id)){
    const form=el('div','','workforce-form');row.append(form);
    const start=calendarField(form,'Pacific start',timeInput('datetime-local','Edited shift start',pacificDateTime(s.clock_in))),end=calendarField(form,'Pacific end',timeInput('datetime-local','Edited shift end',pacificDateTime(s.clock_out))),review=calendarReview(form);
    const common={staff_id:s.staff_id,shift_id:s.id,expected_revision:s.revision};
    form.append(action('Save reviewed shift edit',()=>{if(start.value&&end.value)calendarWrite('/shift',{...common,action:'edit',local_start:start.value,local_end:end.value},review);else setStatus('Enter Pacific shift start and end.');}),action('Cancel reviewed shift',()=>calendarWrite('/shift',{...common,action:'cancel',local_start:null,local_end:null},review)));
   }
  }
  records.append(row);
 }
 const availability=panel('Recurring availability');
 availability.append(el('p','No rules means no recurring restriction, not proof of clinical capacity. Saving replaces the complete reviewed rule set; prior revisions remain.','fine'));
 for(const s of staff.filter(s=>s.role!=='owner'&&(admin||s.staff_id===self))){
  const current=data.availability.find(r=>r.staff_id===s.staff_id),row=el('section','','metric workforce-record');row.dataset.calendarAvailability=s.staff_id;
  row.append(el('h3',staffName(s.staff_id)),el('p','Revision '+(current?.revision??0)+(s.active?'':' · Inactive (history only)')));
  const history=el('div');
  if(current)row.append(action('View availability history',()=>calendarHistory(history,'/planning-history?'+new URLSearchParams({kind:'availability',record_id:current.id}))),history);
  if(!s.active){row.append(el('p',(current?.rules??[]).map(r=>r.weekday+': '+r.start+'–'+r.end).join('; ')||'No rules'));availability.append(row);continue;}
  const form=el('div','','workforce-form'),list=el('div');row.append(form);form.append(list);
  const addRule=(r={weekday:1,start:'09:00',end:'17:00'})=>{
   if(list.children.length>=100){setStatus('Maximum 100 recurring rules.');return;}
   const line=el('div','','workforce-rule'),weekday=calendarField(line,'Weekday',timeSelect('Availability weekday',[['0','Sunday'],['1','Monday'],['2','Tuesday'],['3','Wednesday'],['4','Thursday'],['5','Friday'],['6','Saturday']]));weekday.value=String(r.weekday);
   calendarField(line,'Start (HH:MM)',timeInput('time','Availability start',r.start));const end=calendarField(line,'End (HH:MM or 24:00)',timeInput('text','Availability end',r.end));end.maxLength=5;
   line.append(action('Remove availability rule',()=>line.remove()));list.append(line);
  };
  for(const r of current?.rules??[])addRule(r);
  form.append(action('Add availability rule',()=>addRule()));const review=calendarReview(form);
  form.append(action('Save reviewed availability',()=>{
   const rules=[...list.children].map(line=>{const [weekday,start,end]=line.querySelectorAll('select,input');return {staff_id:s.staff_id,weekday:Number(weekday.value),start:start.value,end:end.value};});
   calendarWrite('/planning',{staff_id:s.staff_id,record_id:s.staff_id,expected_revision:current?.revision??0,action:'availability_replace',state:{rules}},review);
  }));availability.append(row);
 }
 const leave=panel('Leave requests and independent review');
 if(role!=='owner'&&targets.some(s=>s.staff_id===self)){
  const form=el('div','','workforce-form');leave.append(form);
  const start=calendarField(form,'First day',timeInput('date','Leave start',data.today)),end=calendarField(form,'Last day (inclusive)',timeInput('date','Leave end',data.today)),review=calendarReview(form);
  form.append(action('Submit reviewed leave request',()=>{if(!start.value||!end.value){setStatus('Enter both leave dates.');return;}calendarWrite('/planning',{staff_id:self,record_id:crypto.randomUUID(),expected_revision:0,action:'leave_request',state:{start:start.value,end:end.value}},review);}));
 }
 if(!data.leave.length)leave.append(el('p','No retained leave requests.'));
 for(const r of data.leave){
  const row=el('section','','metric workforce-record');row.dataset.calendarLeave=r.id;
  row.append(el('h3',staffName(r.staff_id)),el('p',r.start+' through '+r.end+' · '+human(r.status)+' · Revision '+r.revision));
  const history=el('div');row.append(action('View leave history',()=>calendarHistory(history,'/planning-history?'+new URLSearchParams({kind:'leave',record_id:r.id}))),history);
  const target=staff.find(s=>s.staff_id===r.staff_id);
  if(admin&&r.staff_id!==self&&target?.active&&(role==='owner'||target.role!=='manager')&&r.status==='pending'&&r.end>=data.today){
   const form=el('div','','workforce-form'),review=calendarReview(form);row.append(form);
   const decide=status=>calendarWrite('/planning',{staff_id:r.staff_id,record_id:r.id,expected_revision:r.revision,action:'leave_decide',state:{status}},review);
   if(r.start>=data.today)form.append(action('Approve reviewed leave',()=>decide('approved')));
   form.append(action('Reject reviewed leave',()=>decide('rejected')));
  }
  leave.append(row);
 }
}

function renderHostedRegisteredIv(data){
 const p=panel('Registered IV review rehearsal');
 p.append(el('p','Invented cases only. Financial settlement and arrival are not clinical clearance. No treatment, actual clinical authorization, redemption or payment is enabled.','fine'));
 if(!data.complete)p.append(el('p','Showing up to 50 linked cases.','fine'));
 for(const r of data.records){
  const item=el('div','','metric');item.dataset.ivOrder=r.order_id;item.dataset.ivAppointment=r.appointment_id;
  item.append(el('h3','Registered IV order · '+r.order_id.slice(-8)),el('p','Member '+r.member_id.slice(-8)+' · Original IV line '+r.line_id.slice(-8)),el('p','Arrived appointment '+r.appointment_id.slice(-8)+' · '+clinicDate(r.requested_at)),el('p',r.completed_at?'Simulated completion recorded':r.review_id?'Separate synthetic clinician review recorded':'Independent review pending'));
  if(r.hold)item.append(el('p',r.hold==='settlement_review_required'?'Refund or settlement review required; further simulation blocked.':'Current appointment or review evidence required; further simulation blocked.'));
  const identity={member_id:r.member_id,order_id:r.order_id,line_id:r.line_id,appointment_id:r.appointment_id};
  const check=text=>{const label=el('label',text+' '),input=el('input');input.type='checkbox';label.append(input);item.append(label);return input;};
  if(r.can_review){
   const checks=['Invented identity verified','Independent simulated clinical review documented','Single test base and formulation checks reviewed','Synthetic contraindication review complete','Synthetic medication review complete','Synthetic lab review complete','Synthetic clinician order reviewed'].map(check);
   const reviewId=crypto.randomUUID();
   item.append(action('Record separate synthetic clinician review',()=>{if(!checks.every(c=>c.checked)){setStatus('Complete all separate synthetic review checks.');return;}ivWrite('/api/clinician/registered-iv/review',{...identity,review_id:reviewId,identity_reviewed:true,clinical_reviewed:true,single_base_reviewed:true,clinical_checks:{contraindicationsCleared:true,medicationsReviewed:true,labsReviewed:true,clinicianOrderVerified:true}},'Separate synthetic clinician review recorded.');}));
  }else if(r.can_complete){
   const reviewed=check('I confirm completion of the invented test visit only.');
   item.append(action('Record simulated IV completion',()=>{if(!reviewed.checked){setStatus('Confirm simulated completion first.');return;}ivWrite('/api/clinician/registered-iv/complete',{...identity,review_id:r.review_id,reviewed_completion:true},'Simulated IV completion recorded.');}));
  }
  p.append(item);
 }
 if(!data.records.length)p.append(el('p','No assigned arrived registered IV cases.'));
}
function renderPaidIv(data){
 const p=panel('Paid IV fulfillment rehearsal');
 p.append(el('p','Disposable simulation only: no treatment order, actual clinical clearance or real formulation approval. Only invented Basic Hydration single-base cases are enabled. Payment and arrival are not clinical authorization.','fine'));
 if(!data.complete)p.append(el('p','Most recent 50 test orders shown.','fine'));
 for(const o of data.records){
  const item=el('div','','metric');item.append(el('h3',o.username+' · '+human(o.sku)),el('p','Order '+o.id.slice(-8)+' · '+human(o.state)),el('p',o.completed_at?'Simulated completion recorded':o.authorized_at?'Separate synthetic clinician review recorded':'Clinical review pending'));
  if(o.has_refund)item.append(el('p','Refund recorded; further test fulfillment requires review.'));
  else if(role==='clinician'&&o.state==='paid'&&o.eligible_fixture&&!o.completed_at){
   if(o.authorized_at){const label=el('label','I confirm completion of the invented test visit only. '),check=el('input');check.type='checkbox';label.append(check);item.append(label,action('Record simulated IV completion',()=>{if(!check.checked){setStatus('Confirm simulated completion first.');return;}ivWrite('/api/staff/test-paid-iv/complete',{order_id:o.id,reviewed_completion:true},'Simulated IV completion recorded.');}));}
   else if(o.candidates.length){
    const appointment=el('select');appointment.setAttribute('aria-label','Arrived test IV appointment');for(const ap of o.candidates){const option=el('option',clinicDate(ap.requested_at));option.value=ap.id;appointment.append(option);}
    const checks=['Invented identity verified','Independent simulated clinical review documented','Single test base and formulation checks reviewed'].map(text=>{const label=el('label',text+' '),input=el('input');input.type='checkbox';label.append(input);item.append(label);return input;});
    item.append(appointment,action('Record separate synthetic clinician review',()=>{if(!checks.every(c=>c.checked)){setStatus('Complete all separate synthetic review checks.');return;}ivWrite('/api/staff/test-paid-iv/authorize',{order_id:o.id,appointment_id:appointment.value,identity_reviewed:true,clinical_reviewed:true,single_base_reviewed:true},'Separate synthetic clinician review recorded.');}));
   }else item.append(el('p','No matching arrived appointment assigned to this clinician.'));
  }else if(!o.eligible_fixture)item.append(el('p','Outside the single-base test policy; no simulated completion allowed.'));
  p.append(item);
 }
 if(!data.records.length)p.append(el('p','No paid test IV orders.'));
}
function renderRetailReturn(o,d,returns){
 if(o.retail_status!=='fulfilled')return;
 const section=el('div','','metric');section.append(el('h3','Reviewed physical return'),el('p','Return and refund are separate. Resellable means inspected, unopened and suitable for resale in this invented test. Damaged or opened items must not be restocked.','fine'));
 for(const line of o.lines.filter(l=>l.kind==='retail')){
  const retained=returns.filter(r=>r.purchase_id===o.id&&r.sku===line.sku).reduce((n,r)=>n+r.quantity,0);
  if(retained>=line.quantity)continue;
  const field=el('div'),qty=el('input'),disposition=el('select'),reason=el('select'),review=el('input'),label=el('label','I reviewed the invented physical return and disposition. ');
  qty.type='number';qty.min='1';qty.max=String(line.quantity-retained);qty.value='1';qty.setAttribute('aria-label','Return quantity '+human(line.sku));
  for(const [value,text] of [['not_resellable','Not resellable'],['resellable','Inspected and resellable']]){const option=el('option',text);option.value=value;disposition.append(option);}
  disposition.setAttribute('aria-label','Return disposition');
  for(const [value,text] of [['customer_return','Customer return'],['wrong_item','Wrong item'],['damaged','Damaged'],['test_correction','Test correction']]){const option=el('option',text);option.value=value;reason.append(option);}
  reason.setAttribute('aria-label','Return reason');review.type='checkbox';label.append(review);
  const record=action('Record simulated physical return',()=>{const n=Number(qty.value);if(!review.checked||!Number.isSafeInteger(n)||n<1||n>line.quantity-retained){setStatus('Review the return and enter a valid quantity.');return;}stockWrite('/api/owner/test-retail-return',{order_id:o.id,sku:line.sku,quantity:n,disposition:disposition.value,reason:reason.value,request_id:crypto.randomUUID(),reviewed:true},'Simulated physical return recorded.');});
  field.append(el('p',human(line.sku)+' — '+(line.quantity-retained)+' units available for return'),qty,disposition,reason,label,record);section.append(field);
 }
 d.append(section);
}
function financialReviewFields(parent){
 const note=timeInput('text','Invented accounting review note'),check=el('input'),label=el('label','I reviewed the supporting synthetic accounting evidence. ');check.type='checkbox';label.append(check);parent.append(note,label);return {note,check};
}
function reviewCents(input,allowZero=true){if(!/^\d+(?:\.\d{1,2})?$/.test(input.value))return null;const n=Math.round(Number(input.value)*100);return Number.isSafeInteger(n)&&n<100000000&&(allowZero?n>=0:n>0)?n:null;}
function renderFinancialReviews(data){
 const root=panel('Reviewed financial attribution (test)');
 root.append(el('p','These controls record accounting evidence only. They never move money, change treatment or expire credits. Membership earned amounts require reviewed delivery/access evidence; this is not an approved automatic accounting policy.','fine'));
 if(!data.complete)root.append(el('p','Showing most recent 100 records per type.','fine'));
 for(const r of data.refunds){
  const d=el('details');d.dataset.refundReview=r.refund_ref;d.append(el('summary','Refund '+r.refund_ref.slice(-8)+' · '+money(r.amount_cents)),el('p','Allocate the exact already recorded refund to original net order lines; optionally link the matching physical return.'));
  if(r.review_id){
   d.append(el('p','Current reviewed allocation, revision '+r.review_revision));
   table(d,['Item','Allocated amount','Return'],r.allocations.map(x=>[human(x.sku),money(x.amount_cents),x.return_id?.slice(-8)??'—']));
   const history=el('details');history.append(el('summary','Retained refund review history (latest 20)'));
   for(const h of r.review_history){history.append(el('p','Revision '+h.revision+' · '+textDate(h.reviewed_at)+' · '+h.review_note));table(history,['Item','Amount','Return'],h.allocations.map(x=>[human(x.sku),money(x.amount_cents),x.return_id?.slice(-8)??'—']));}d.append(history);
  }
  {
   const inputs=r.lines.map(l=>{const field=el('div'),previous=r.allocations.find(x=>x.sku===l.sku),amount=timeInput('number','Refund allocation USD '+human(l.sku),((previous?.amount_cents??0)/100).toFixed(2)),select=timeSelect('Physical return '+human(l.sku),[['','No linked return'],...r.available_returns.filter(t=>t.sku===l.sku).map(t=>[t.request_id,t.request_id.slice(-8)+' · '+t.quantity+' units'])]);amount.min='0';amount.step='0.01';select.value=previous?.return_id??'';field.append(el('p',human(l.sku)+' · original '+money(l.total_cents)),amount,select);d.append(field);return {l,amount,select};});
   const f=financialReviewFields(d);
   d.append(action(r.review_id?'Record reviewed refund correction':'Record reviewed refund allocation',()=>{const allocations=inputs.map(x=>({sku:x.l.sku,amount_cents:reviewCents(x.amount),return_id:x.select.value||null}));if(allocations.some(x=>x.amount_cents===null||x.amount_cents===0&&x.return_id)||allocations.reduce((n,x)=>n+x.amount_cents,0)!==r.amount_cents||!f.check.checked||!f.note.value.trim()){setStatus('Allocate exact refund total and review evidence.');return;}stockWrite('/api/owner/test-finance-reviews/refund',{request_id:crypto.randomUUID(),refund_ref:r.refund_ref,expected_review_id:r.review_id??null,allocations:allocations.filter(x=>x.amount_cents>0),review_note:f.note.value,reviewed:true},'Refund allocation recorded.');}));
  }
  root.append(d);
 }
 for(const m of data.memberships){
  const d=el('details');d.dataset.membershipReview=m.id;d.append(el('summary','Membership '+human(m.plan_code)+' · '+m.id.slice(-8)),el('p','Net collected '+money(m.amount_cents-m.refunded_cents)+' · period '+textDate(m.period_start)+' to '+textDate(m.period_end)));
  if(m.review_id)d.append(el('p','Prior reviewed amount '+money(m.earned_cents)+(m.expected_refunded_cents!==m.refunded_cents?' — refund changed; new review required.':'')));
  const amount=timeInput('number','Reviewed net earned USD',m.review_id&&m.expected_refunded_cents===m.refunded_cents?(m.earned_cents/100).toFixed(2):'0');amount.min='0';amount.step='0.01';d.append(amount);const f=financialReviewFields(d);
  d.append(action('Record membership recognition review',()=>{const earned_cents=reviewCents(amount);if(earned_cents===null||earned_cents>m.amount_cents-m.refunded_cents||!f.note.value.trim()||!f.check.checked){setStatus('Review net earned amount and evidence.');return;}stockWrite('/api/owner/test-finance-reviews/membership',{request_id:crypto.randomUUID(),checkout_id:m.id,expected_review_id:m.review_id,expected_refunded_cents:m.refunded_cents,earned_cents,review_note:f.note.value,reviewed:true},'Membership recognition recorded.');}));root.append(d);
 }
 for(const v of data.iv){
  const d=el('details');d.dataset.ivCostReview=v.purchase_id;d.append(el('summary','Completed IV direct cost · '+v.purchase_id.slice(-8)),el('p','Reviewed aggregate nonclinical direct cost of the completed invented service. Exclude wages, fees and separately counted expenses.'));
  const amount=timeInput('number','Reviewed IV direct cost USD',v.review_id?(v.cost_cents/100).toFixed(2):'');amount.min='0';amount.step='0.01';d.append(amount);const f=financialReviewFields(d);
  d.append(action('Record IV direct cost review',()=>{const cost_cents=reviewCents(amount);if(cost_cents===null||!f.note.value.trim()||!f.check.checked){setStatus('Review direct cost and evidence.');return;}stockWrite('/api/owner/test-finance-reviews/iv-cost',{request_id:crypto.randomUUID(),purchase_id:v.purchase_id,expected_review_id:v.review_id,cost_cents,review_note:f.note.value,reviewed:true},'IV direct cost recorded.');}));root.append(d);
 }
}
function renderCommerceReview(data,stock,reviews){
 const p=panel('Orders & payments — test accounting'),grid=el('div','','metrics');
 for(const [name,amount] of [['Simulated gross payments',data.totals.gross_cents],['Recorded refunds',data.totals.refund_cents],['Net simulated payments',data.totals.net_cents],['Open test quotes (not receivables)',data.totals.pending_cents]])metric(grid,name,money(amount));
 p.append(grid,el('p','Disposable records only. Not revenue, accounts receivable, tax records or real payments. '+data.totals.order_count+' orders; '+data.totals.expired_count+' expired quotes.','fine'));
 if(!data.orders_complete)p.append(el('p','Most recent 100 orders shown; summary covers all test orders.','fine'));
 const finance=panel('Business financial reconciliation — test records'),summary=el('div','','metrics');
 for(const [name,amount] of [['Outstanding issued invoices',data.finance.outstanding_invoice_cents],['Overdue invoice balances',data.finance.overdue_invoice_cents],['Other settled receipts (not double counted)',data.finance.other_settled_receipts_cents],['Recorded paid expenses (all categories)',data.finance.paid_operating_expenses_cents],['Recorded cash before other costs',data.finance.net_recorded_cash_before_other_costs_cents]])metric(summary,name,money(amount));
 finance.append(summary,el('p',data.finance.linked_orders+' verified test orders linked to business invoices and payment records. Open quotes are not invoice debt. This is a cash reconciliation, not recognized revenue or profit. '+data.finance.reason,'fine'));
 const recognition=panel('Delivered sales and skincare costs — test records'),costGrid=el('div','','metrics');
 for(const [name,amount] of [['Delivered sales gross',data.finance.delivered_gross_cents],['Known net earned sales',data.finance.earned_net_known_cents],['Known deferred collections',data.finance.deferred_net_known_cents],['Mixed refunds awaiting allocation',data.finance.unallocated_refund_net_cents],['Membership collections awaiting recognition',data.finance.membership_net_unrecognized_cents],['Known net FIFO skincare COGS',data.finance.known_cogs_cents],['Reviewed membership earned amount',data.finance.reviewed_membership_earned_cents],['Known completed IV direct cost',data.finance.known_iv_direct_cost_cents],['Known result after recorded costs (partial)',data.finance.known_result_after_recorded_costs_cents],['Known delivered margin before other costs',data.finance.known_delivered_margin_before_other_costs_cents]])metric(costGrid,name,money(amount));
 recognition.append(costGrid,el('p','Unknown or unallocated retail cost units: '+(data.finance.unknown_cost_units+data.finance.unallocated_fulfilled_units)+'; completed IV visits missing direct cost: '+data.finance.unknown_iv_cost_count+'; physical returns not linked to a refund: '+data.finance.unlinked_physical_return_count+'. Known result deducts allocated product/IV costs, approved or paid operating/employer/fee expenses and current approved gross wages once. Inventory purchases and gross payroll payment records are not deducted again. This is not complete profit.','fine'));
 if(data.finance.labor){const labor=data.finance.labor,laborGrid=el('div','','metrics');metric(laborGrid,'Current approved gross wage preparation',money(labor.known_approved_gross_cents));metric(laborGrid,'Pending weekly timesheets',labor.pending_count);metric(laborGrid,'Stale approved weeks',labor.stale_approved_count);finance.append(laborGrid,el('p','Approved wage preparation is not a payroll payment or paid operating expense. No double subtraction. '+(labor.history_complete?'Listed approval history only; unsubmitted work and employer costs are not included.':'Partial approval history; total is incomplete.'),'fine'));}
 if(data.finance.manual_recognition){const m=data.finance.manual_recognition.closing;finance.append(el('h3','Separate manual receipt recognition'));table(finance,['Evidence','Amount'],Object.keys(m).map(k=>[human(k),money(m[k])]));}
 finance.append(el('h3','Current supplier purchase reconciliation'));supplierCoverage(finance,data.finance.supplier_coverage);costCoverage(finance,data.finance.cost_coverage);if(data.finance.payroll_coverage){finance.append(el('h3','Current payroll expense reconciliation'));payrollCoverage(finance,data.finance.payroll_coverage);}
 finance.append(el('h3','Recorded paid expense categories'));table(finance,['Category','Treatment','Records','Amount'],data.finance.paid_expense_categories.map(x=>[human(x.category),human(x.treatment),x.count,money(x.amount_cents)]));
 finance.append(el('p','Inventory purchases, gross payroll, employer costs, processing fees and capital-review expenses are kept separate from operating expense categories to avoid duplicate profit deductions.','fine'));
 if(data.finance.other_refunded_payment_cents>0)finance.append(el('p','Other refunded payments need historical reconciliation: '+money(data.finance.other_refunded_payment_cents)+'. They are excluded from the cash proxy.','fine'));
 const detail=o=>{const d=el('details');d.append(el('summary','Review order'));d.append(el('p','Order '+o.id.slice(-8)+' · '+textDate(o.created_at)),el('p','Payment event deliveries: '+o.event_count+'; duplicate deliveries are not additional payments.'),el('p','Subtotal '+money(o.subtotal_cents)+'; discount '+money(o.discount_cents)),el('p',o.invoice_id?'Linked test invoice '+o.invoice_id.slice(-8):'No posted invoice'));
  if(o.kind==='membership')d.append(el('p','Issued quantity per paid period: '+o.credit_quantity),el('p','Period '+textDate(o.period_start)+' to '+textDate(o.period_end)),el('p','Credits consumed at refund (recorded maximum): '+o.refunded_consumed_credits),el('p','Recorded payment failures: '+o.failure_count),el('p',o.cancellation_effective_at?'Future renewal stopped effective '+textDate(o.cancellation_effective_at):'No cancellation recorded'));
  if(o.lines.length)table(d,['Item','Qty','Discount','Total'],o.lines.map(l=>[human(l.sku),l.quantity,money(l.discount_cents),money(l.total_cents)]));
  if(o.stock_managed){d.append(el('p','Skincare: '+human(o.retail_status)+(o.iv_pending?' · IV '+human(o.iv_status):o.iv_status==='completed_test'?' · IV simulated completion recorded':'')+'.'));if(stock&&o.retail_status==='reserved'&&o.state==='paid'&&o.refunded_cents===0)d.append(action('Record simulated skincare handoff',()=>stockWrite('/api/staff/test-retail-fulfill',{order_id:o.id},'Simulated skincare handoff recorded.')));}
  if(stock&&data.returns_complete)renderRetailReturn(o,d,data.returns);
  renderOwnerRefund(o,d);return d;};
 table(p,['Demo member','Order','Status','Amount','Refund','Net received','Details'],data.records.map(o=>[o.username,human(o.kind)+' · '+human(o.label),chip(o.status),money(o.amount_cents),money(o.refunded_cents),money(['paid','refunded'].includes(o.state)?o.amount_cents-o.refunded_cents:0),detail(o)]));
 const audit=panel('IV credit transaction audit');
 audit.append(el('p','Test credit actions only. A reversal retains the original redemption. No automatic expiration.','fine'));
 table(audit,['Demo member','Action','Reason','When','Grant','Redemption','Current state'],data.credit_actions.map(a=>[a.username,human(a.kind),human(a.reason),textDate(a.occurred_at),a.grant_id.slice(-8),a.redemption_id.slice(-8),chip(a.status)]));
 if(!data.credit_actions_complete)audit.append(el('p','Most recent 100 credit actions shown.','fine'));
 const refunds=panel('Owner refund actions');table(refunds,['Order','Kind','Reason','Amount','When'],data.refund_actions.map(x=>[x.order_id.slice(-8),human(x.kind),human(x.reason),money(x.amount_cents),textDate(x.recorded_at)]));
 if(!data.refund_actions_complete)refunds.append(el('p','Most recent 100 owner actions shown.','fine'));
 if(stock){const returns=panel('Physical skincare returns');table(returns,['Order','SKU','Qty','Disposition','Reason','When'],data.returns.map(x=>[x.purchase_id.slice(-8),human(x.sku),x.quantity,human(x.disposition),human(x.reason),textDate(x.recorded_at)]));if(!data.returns_complete)returns.append(el('p','Return controls paused because the displayed history is incomplete.','fine'));renderStockManagement(stock);}
}
function renderMembershipReview(data){
 if(data.mode==='hosted_candidate')return renderRecordedMembershipReview(data);
 const p=panel('Membership administration');
 p.append(el('p','Free account, draft membership choice and verified sample subscription are separate. This is a read-only disposable ledger; real billing, enrollment, redemption and automatic expiry are disabled.','fine'));
 const grid=el('div','','metrics'),rows=data.records;
 for(const [label,value] of [['Accounts shown',rows.length],['Accounts with current sample plan',rows.filter(r=>r.eligible_plans.length>0).length],['Unused paid credits retained',rows.reduce((n,r)=>n+r.retained_paid_credits,0)],['Payment or overlap review',rows.filter(r=>r.payment_review).length]])metric(grid,label,value);
 p.append(grid);
 if(!data.complete)p.append(el('p','Showing the first 50 accounts only; totals are not clinic-wide.','fine'));
 function history(r){
  const details=el('details'),summary=el('summary','Review sample history');details.append(summary);
  details.append(el('h3','Subscriptions'));
  table(details,['Plan','State','Period ends','Payment'],r.subscriptions.map(s=>[human(s.plan),chip(s.state),clinicDate(s.period_end),s.payment_verified?'Verified fixture':'Not verified']));
  details.append(el('h3','Retained IV grants'));
  table(details,['Plan','Status','Issued','Used','Remaining','Proposed expiry'],r.grants.map(g=>[human(g.plan),chip(g.status),g.quantity,g.used,g.remaining,clinicDate(g.proposed_expiry)]));
  details.append(el('p','Proposed expiry is informational. No automatic forfeiture has been applied.','fine'));
  return details;
 }
 table(p,['Demo member','Plan interest','Draft cart plan','Current sample plan','Current-period sample credits','Retained paid credits','Review','History'],rows.map(r=>[
  r.username,human(r.plan_interest),r.draft_plan?human(r.draft_plan):'None',r.eligible_plans.map(human).join(', ')||'None',r.current_sample_credits,r.retained_paid_credits,r.payment_review?'Review required':'—',history(r)
 ]));
}
function pageButtons(parent,offset,next,size,go){if(offset>0)parent.append(action('Previous page',()=>go(Math.max(0,offset-size))));if(next!==null)parent.append(action('Next page',()=>go(next)));}
function renderCustomers(data){
 const p=panel('Guest retail contacts');
 const search=timeInput('text','Find guest contact or order',data.search??'');search.maxLength=80;p.append(search,action('Search guest contacts',()=>{guestSearch=search.value.trim();guestOffset=0;show('customers');}),action('Clear guest search',()=>{guestSearch='';guestOffset=0;show('customers');}));
 const grid=el('div','','metrics');metric(grid,'Displayed guest contacts',data.records.length);metric(grid,'Marketing-ready recipients',data.eligible_recipients);p.append(grid);
 p.append(el('p',hostedReview?'Canonical fictional guest contacts and separate reviewed purchase evidence, not verified identities. No campaigns, email delivery or clinical information. Requested preferences are not permission to send.':'Demo contact records and linked simulated purchases, not verified identities. No campaigns, SMS, email delivery, account linking or clinical information. A requested email preference is not permission to send until verification and review.','fine'));
 table(p,['Name','Email','Reference subtotal','Purchase status',hostedReview?'Draft account link':'Order / invoice','Email preference','Recorded','Action'],data.records.map(r=>{
  const b=action('Suppress email',async()=>{
   if(busy)return;const stamp=++epoch;lock(true);
   let message='';
   try{await api('/api/owner/guest-retail/suppress',{method:'POST',body:{draft_id:r.id}});message='Demo email suppressed.';}
   catch(e){if(stamp===epoch&&e.status===401){signout(errorText(e));return;}message=errorText(e);}
   finally{if(stamp===epoch)lock(false);}
   if(stamp===epoch)await show('customers',message);
  });b.disabled=r.email_preference==='suppressed';
  const controls=el('div');controls.append(b);
  if(hostedReview&&data.purchase_review_enabled){
   if(r.purchase_evidence_id){controls.append(el('p','Retained paid-at-review evidence '+r.purchase_evidence_id.slice(-8)+'. Current invoice: '+human(r.current_invoice_status)+'; outstanding '+money(r.current_balance_cents)+'.','fine'));}
   else if(r.invoice_candidates?.length){
    const details=el('details');details.append(el('summary','Review guest order evidence'),el('p','Only an existing fully reconciled, exact-price retail invoice can qualify. This records history; it does not charge or fulfill.','fine'));
    const invoice=timeSelect('Guest settlement invoice',[['','Choose existing invoice'],...r.invoice_candidates.map(v=>[v.invoice_id,v.invoice_id.slice(-8)+' · '+money(Number(v.total_cents))])]);
    const note=timeInput('text','Guest purchase review note'),check=el('input'),label=el('label','I reviewed the exact fictional guest invoice and original receipt evidence. ');note.maxLength=240;check.type='checkbox';label.append(check);
    details.append(invoice,note,label,action('Save immutable guest order evidence',()=>{if(!invoice.value||!note.value.trim()||!check.checked){setStatus('Review the existing guest settlement evidence first.');return;}beginWrite('/api/business/guest-retail/'+r.id+'/order-evidence',{invoice_id:invoice.value,review_note:note.value,reviewed:true});}));controls.append(details);
   }
  }
  return [r.first_name+' '+r.last_name,r.email,money(r.reference_subtotal_cents),chip(r.status),hostedReview?(r.account_linked?'Linked draft only':'Unlinked'):(r.order_id?r.order_id.slice(-8)+' / '+(r.invoice_id?.slice(-8)??'—'):'—'),chip(r.email_preference),textDate(r.preference_recorded_at),controls];
 }));
 p.append(el('p','Up to '+data.limit+' guest submissions per page. Unverified repeated addresses are not merged into accounts. Suppression persists across subsequent requests.','fine'));
 pageButtons(p,data.offset,data.next_offset,100,n=>{guestOffset=n;show('customers');});
}
function renderHostedGuestHistory(data){
 const p=panel('Guest skincare drafts');
 p.append(el('p','Only explicitly linked fictional drafts are shown. Drafts are not orders or receipts; linking does not verify email, merge identities, authorize marketing or grant treatment.','fine'));
 table(p,['Draft','Items','Reference subtotal','Linked'],data.records.map(r=>[r.id.slice(-8),r.items.map(([sku,qty])=>human(sku)+' × '+qty).join(', '),money(r.reference_subtotal_cents),textDate(r.linked_at)]));
 if(!data.complete)p.append(el('p','Showing the most recent 50 links.','fine'));
 const code=el('textarea');code.rows=3;code.maxLength=101;code.autocomplete='off';code.spellcheck=false;
 field(p,'Private guest draft code','hosted-guest-code',code);
 const label=el('label',' I hold the private draft code and request a draft history link only.'),review=el('input');review.type='checkbox';label.prepend(review);p.append(label);
 p.append(action('Link guest draft',async()=>{
  if(busy)return;
  const raw=code.value.trim();
  if(!review.checked||!/^[a-f0-9-]{36}\.[a-f0-9]{64}$/.test(raw)){setStatus('Enter the private draft code and acknowledge the history link.');return;}
  const [draft_id,checkout_token]=raw.split('.'),stamp=++epoch;lock(true);setStatus('Linking fictional guest draft…');let message='';
  try{const {link}=await api('/api/member/guest-retail/link',{method:'POST',body:{draft_id,checkout_token,reviewed:true}});if(link.status!=='linked_draft_only')throw Error('Unexpected link');code.value='';message='Guest draft linked. Email remains unverified.';}
  catch(e){if(stamp===epoch&&e.status===401){signout(errorText(e));return;}message=errorText(e);}
  finally{if(stamp===epoch)lock(false);}
  if(stamp===epoch)await show('guestHistory',message);
 }));
}
function renderGuestPaidHistory(data){
 if(!data.paid_history_enabled)return;
 const p=panel('Separately linked guest purchase evidence');
 p.append(el('p','Fictional historical invoice and receipt snapshots only. A draft link does not grant paid history. Current invoice status is shown separately; no payment or treatment is authorized.','fine'));
 if(data.purchases.length===0)p.append(el('p','No paid guest history linked.','fine'));
 for(const purchase of data.purchases){
  const detail=el('details');detail.append(el('summary','Paid at review · '+money(purchase.total_cents)),el('p','Invoice '+purchase.invoice_id.slice(-8)+' · Current invoice: '+human(purchase.current_invoice_status)+' · Outstanding '+money(purchase.current_balance_cents)),el('p',purchase.current_settlement_verified?'Original settlement remains verified.':'Original snapshot retained; current settlement is not fully verified.','fine'));
  table(detail,['Item','Qty','Unit price','Total'],purchase.lines.map(l=>[l.description,l.quantity,money(l.unit_price_cents),money(l.total_cents)]));
  table(detail,['Receipt','Recorded amount','Method'],purchase.receipts.map(r=>[r.payment_id.slice(-8),money(r.amount_cents),human(r.method)]));
  p.append(detail);
 }
 if(!data.purchase_history_complete)p.append(el('p','Showing most recent 50 purchase links.','fine'));
 const code=el('textarea');code.rows=3;code.maxLength=101;code.autocomplete='off';code.spellcheck=false;
 field(p,'Private paid guest draft code','hosted-guest-paid-code',code);
 const label=el('label',' I explicitly request this verified guest purchase history.'),review=el('input');review.type='checkbox';label.prepend(review);p.append(label);
 p.append(action('Link verified guest purchase',async()=>{
  if(busy)return;
  const raw=code.value.trim();
  if(!review.checked||!/^[a-f0-9-]{36}\.[a-f0-9]{64}$/.test(raw)){setStatus('Enter the private draft code and acknowledge the paid history link.');return;}
  const [draft_id,checkout_token]=raw.split('.'),stamp=++epoch;lock(true);setStatus('Linking verified fictional purchase…');let message='';
  try{const {link}=await api('/api/member/guest-retail/paid-link',{method:'POST',body:{draft_id,checkout_token,reviewed:true}});if(link.status!=='linked_paid_history')throw Error('Unexpected purchase link');code.value='';message='Verified guest purchase history linked.';}
  catch(e){if(stamp===epoch&&e.status===401){signout(errorText(e));return;}message=errorText(e);}
  finally{if(stamp===epoch)lock(false);}
  if(stamp===epoch)await show('guestHistory',message);
 }));
}
function renderCustomerRecords(directory){
 const p=panel('Registered customer retail history');
 p.append(el('p','Administrative lookup only. Free registered accounts remain separate from unverified guest contacts. An explicit purchase-history grant is not verified real-world identity. No clinical selections or marketing permissions.','fine'));
 const search=timeInput('text','Find registered username or account ID',directory.search);search.maxLength=80;p.append(search,action('Search registered customers',()=>{accountSearch=search.value.trim();accountOffset=0;show('customerRecords');}),action('Clear registered search',()=>{accountSearch='';accountOffset=0;show('customerRecords');}));
 const result=el('div');
 const load=async(member_id,offset=0)=>{
  if(busy||pending)return;const stamp=epoch;lock(true);
  try{const {history:h}=await api('/api/owner/test-customer-history?'+new URLSearchParams({member_id,offset}));if(stamp!==epoch)return;
   result.replaceChildren(el('h3',h.account.username+' — recorded skincare purchases'));
   table(result,['Order / invoice','Source','Recorded state','Skincare items','Paid date'],h.records.map(r=>[r.id+' / '+(r.invoice_id??'—'),human(r.source),human(r.payment_status),r.items.map(x=>human(x.sku)+' × '+x.quantity).join('; '),textDate(r.paid_at)]));
   if(!h.records.length)result.append(el('p','No linked settled skincare purchases.'));
   pageButtons(result,h.offset,h.next_offset,50,n=>load(member_id,n));setStatus('Registered customer history loaded.');
  }catch(e){if(stamp===epoch){result.replaceChildren();if(e.status===401)signout(errorText(e));else setStatus(errorText(e));}}finally{if(stamp===epoch)lock(false);}
 };
 table(p,['Username','Account ID','Created','Recorded skincare orders','History'],directory.records.map(r=>[r.username,r.id,textDate(r.created_at),r.retail_order_count,action('View skincare history',()=>load(r.id))]));
 if(!directory.records.length)p.append(el('p','No matching registered accounts.'));
 pageButtons(p,directory.offset,directory.next_offset,50,n=>{accountOffset=n;show('customerRecords');});p.append(result);
}
function renderPickups(data){
 const p=panel('Paid skincare pickup queue');
 p.append(el('p','Staff-only test handoffs. Match the exact order reference and verify the invented customer separately. This is not a real identity check, actual delivery, payment operation, shipping or treatment clearance.','fine'));
 const search=timeInput('text',hostedReview?'Exact skincare invoice ID':'Exact skincare order ID',hostedReview?pickupOrder:data.order_id??'');search.maxLength=36;p.append(search,action('Find skincare order',()=>{pickupOrder=search.value.trim();pickupOffset=0;show('pickups');}),action('Show outstanding pickups',()=>{pickupOrder='';pickupOffset=0;show('pickups');}));
 for(const r of data.records){
  const d=el('div','','metric');d.dataset.pickupOrder=r.id;
  d.append(el('h3',r.customer_label+' · '+human(r.source)),el('p','Order '+r.id),el('p',(hostedReview?'Admitted '+textDate(r.admitted_at):'Paid '+textDate(r.paid_at))+' · '+human(r.status)));
  table(d,['Skincare product','Quantity'],r.items.map(x=>[x.name,x.quantity]));
  if(r.can_handoff){const reviewed=el('input'),label=el('label','I matched this invented order and customer and reviewed the reserved skincare items. ');reviewed.type='checkbox';label.append(reviewed);d.append(label,action('Complete reviewed skincare pickup',()=>{if(!reviewed.checked){setStatus('Review the exact order and skincare items before handoff.');return;}stockWrite('/api/staff/test-retail-fulfill',{order_id:r.id},'Reviewed skincare pickup recorded.');}));}
  else d.append(el('p',r.status==='fulfilled'?'Recorded handoff '+textDate(r.fulfilled_at):'Hold for owner review. No stock may be handed over from this record.','fine'));
  p.append(d);
 }
 if(!data.records.length)p.append(el('p',data.order_id?'No matching settled skincare order.':'No outstanding paid skincare pickups.'));
 pageButtons(p,data.offset,data.next_offset,50,n=>{pickupOffset=n;show('pickups');});
}
function renderMemberCheckin(){
 const p=panel('My check-in code');
 p.append(el('p','Show this one-time demo code to an authorized staff member at the clinic. It contains no name or medical information, expires within 60 seconds and is invalid after generating another code or confirmed session revocation.','fine'));
 const output=el('div','','checkin-code');output.setAttribute('aria-live','polite');
 const generate=action('Generate check-in code',async()=>{
  if(busy)return;const stamp=++epoch;lock(true);output.replaceChildren();
  try{
   const {credential}=await api('/api/member/check-in/issue',{method:'POST',body:{}});
   if(stamp!==epoch)return;
   if(!/^oa1_[A-Za-z0-9_-]{43}$/.test(credential.token))throw Error('Invalid code');
   const code=el('code',credential.token);code.id='member-checkin-code';
   const qr=el('canvas');qr.id='member-checkin-qr';qr.setAttribute('role','img');qr.setAttribute('aria-label','One-time member check-in QR code');
   drawCheckinQr(qr,credential.qr_matrix);
   output.append(qr,el('p','Manual-entry fallback','fine'),code,el('p','Expires: '+textDate(credential.expires_at),'fine'));
   setStatus('Demo check-in code ready.');
   setTimeout(()=>{if(output.isConnected&&code.isConnected){output.replaceChildren(el('p','Code expired. Generate a new one.'));}},Math.max(0,Math.min(60000,Date.parse(credential.expires_at)-Date.now())));
  }catch(e){if(stamp===epoch){if(e.status===401)signout(errorText(e));else setStatus(errorText(e));}}
  finally{if(stamp===epoch)lock(false);}
 });
 p.append(generate,output,el('p','Local QR and manual-code preview. Do not save or share the code. Actual patient identity verification is not enabled. A scan never approves treatment or consumes credits.','fine'));
}
function renderStaffCheckin(data){
 const p=panel('Member check-in');
 p.append(el('p','Scan the member’s current one-time QR code or enter it manually, then confirm arrival. A successful match records arrival only. Staff must separately verify identity and eligibility before any clinical decision.','fine'));
 const form=el('form'),label=el('label','One-time check-in code'),input=el('input');
 label.htmlFor='staff-checkin-code';input.id='staff-checkin-code';input.required=true;input.maxLength=47;input.autocomplete='off';input.spellcheck=false;
 input.setAttribute('pattern','oa1_[A-Za-z0-9_\\x2d]{43}');
 const submit=el('button','Check in demo member');submit.type='submit';form.append(label,input,submit);p.append(form);
 const camera=el('div','','checkin-camera'),video=el('video'),cameraStatus=el('p','Camera off.','fine');
 video.id='staff-checkin-video';video.hidden=true;video.muted=true;video.playsInline=true;video.setAttribute('aria-label','Local QR camera preview');
 cameraStatus.id='checkin-camera-status';cameraStatus.setAttribute('role','status');
 const start=action('Start QR scanner',()=>{if(!busy){input.value='';checkinScanner?.start();}}),stop=action('Stop camera',()=>checkinScanner?.stop('Camera stopped. Enter the code manually or restart.'));
 stop.disabled=true;
 camera.append(start,stop,cameraStatus,video,el('p','Camera starts only on request. Frames are decoded on this device, never uploaded or recorded. Manual entry works without a camera.','fine'));
 p.insertBefore(camera,form);
 checkinScanner=createCheckinScanner({video,onState:active=>{start.disabled=active;stop.disabled=!active;},onStatus:message=>{cameraStatus.textContent=message;},onCode:code=>{if(!busy&&view==='staffCheckin'&&input.isConnected){input.value=code;submit.focus();}}});
 form.addEventListener('submit',async e=>{
  e.preventDefault();if(busy||!form.reportValidity())return;
  checkinScanner?.stop();const code=input.value;input.value='';const stamp=++epoch;lock(true);
  let message='';
  try{
   const {checkin}=await api('/api/staff/check-in/scan',{method:'POST',body:{token:code}});
   message='Demo arrival recorded for '+checkin.username+'. Identity, benefits and clinical clearance are not verified.';
  }catch(e){if(stamp===epoch&&e.status===401){signout(errorText(e));return;}message=e.status===404?'Code unavailable. Ask the member to generate a fresh code. Check recent arrivals before retrying.':errorText(e);}
  finally{if(stamp===epoch)lock(false);}
  if(stamp===epoch)await show('staffCheckin',message);
 });
 const h=panel('Your recent demo arrivals'),ownRows=el('div');ownRows.id='own-arrival-rows';h.append(ownRows);
 h.append(el('p','Own staff scan history only. No clinical identity check, treatment clearance, payment confirmation or benefit redemption.','fine'));
 const arrivals=panel('Reception scanner arrivals'),stationRows=el('div');stationRows.id='station-arrival-rows';arrivals.append(stationRows);
 const freshness=el('p','','fine');freshness.id='arrival-refresh-status';freshness.setAttribute('role','status');arrivals.append(freshness);
 arrivals.append(el('p','Arrival-only scanner records for this organization. Automatically refreshed while this page is visible. The station cannot read this list.','fine'));
 arrivalSnapshot=null;updateArrivalTables(data);
}
function updateArrivalTables(data){
 const own=$('own-arrival-rows'),station=$('station-arrival-rows');if(!own||!station)return;
 const records=data.records,stationRecords=data.station_arrivals??[];
 if(!Array.isArray(records)||!Array.isArray(stationRecords))throw Error('Invalid arrival records');
 const snapshot=JSON.stringify([records,stationRecords]);
 if(snapshot!==arrivalSnapshot){
  const head=['Demo member','Arrival time','Status','Next step'];
  const rows=list=>list.map(r=>[r.username,textDate(r.scanned_at),chip(r.status),'Identity verification required']);
  own.replaceChildren();station.replaceChildren();
  table(own,head,rows(records));table(station,head,rows(stationRecords));arrivalSnapshot=snapshot;
 }
 setReceptionText('arrival-refresh-status','Arrival list is up to date. Automatic refresh is active.');
}

function renderHostedRetail(stock){
 renderStockManagement(stock);
 const p=panel('Review existing retail invoice for pickup');
 p.append(el('p','Use exact canonical invoice and order identifiers. An empty order ID is allowed only for an explicitly linked guest invoice. Settlement and inventory are checked by the server; no payment or customer account is created.','fine'));
 const invoice=timeInput('text','Canonical invoice ID'),order=timeInput('text','Registered order ID (blank for guest)'),check=el('input'),label=el('label','I reviewed the exact customer, paid records and requested skincare items. ');check.type='checkbox';label.append(check);p.append(invoice,order,label,action('Reserve reviewed retail pickup',()=>{if(!check.checked){setStatus('Review the pickup evidence first.');return;}stockWrite('/api/owner/retail/admit',{invoice_id:invoice.value.trim(),order_id:order.value.trim()||null,reviewed:true},'Reviewed pickup reserved.');}));
 if(stock.registered_order_evidence_enabled){
  const registered=panel('Reserve skincare from reviewed registered order'),invoiceId=timeInput('text','Reviewed registered invoice ID'),evidenceId=timeInput('text','Retained registered order evidence ID'),confirmed=el('input'),confirmation=el('label','I reviewed the original registered order and its exact skincare lines. No IV or membership fulfillment is authorized. ');confirmed.type='checkbox';confirmation.append(confirmed);
  registered.append(el('p','Only original fully settled retail lines are reserved. Changed settlement or retained returned funds hold fulfillment. The owner can release an unfulfilled reservation only after the complete original receipt set has been reviewed as returned. Partial refunds cannot authorize a line-level release.','fine'),invoiceId,evidenceId,confirmation,action('Reserve registered skincare pickup',()=>{if(!confirmed.checked){setStatus('Review the original registered order first.');return;}stockWrite('/api/owner/retail/admit-evidence',{invoice_id:invoiceId.value.trim(),order_evidence_id:evidenceId.value.trim(),reviewed:true},'Reviewed pickup reserved.');}));
 }
 const release=panel('Review unfulfilled refunded pickup');
 const releaseId=timeInput('text','Refunded invoice ID'),review=el('input'),reviewLabel=el('label','I reviewed the recorded full refund and confirmed no handoff occurred. ');review.type='checkbox';reviewLabel.append(review);release.append(releaseId,reviewLabel,action('Release reviewed reservation',()=>{if(!review.checked){setStatus('Review recorded refund evidence first.');return;}stockWrite('/api/owner/retail/release',{invoice_id:releaseId.value.trim(),reviewed:true},'Reviewed reservation released.');}));
 const returns=panel('Record physical skincare return'),id=timeInput('text','Fulfilled invoice ID'),sku=timeSelect('Returned skincare product',stock.records.map(r=>[r.sku,r.name])),quantity=timeInput('number','Returned quantity','1'),disposition=timeSelect('Physical condition',[['not_resellable','Not resellable'],['resellable','Resellable after inspection']]),reason=timeSelect('Return reason',[['customer_return','Customer return'],['wrong_item','Wrong item'],['damaged','Damaged'],['record_correction','Record correction']]),verified=el('input'),verifiedLabel=el('label','I inspected the physical returned items and reviewed the retained handoff. This is not a financial refund. ');verified.type='checkbox';verifiedLabel.append(verified);quantity.min='1';quantity.max='100';
 returns.append(id,sku,quantity,disposition,reason,verifiedLabel,action('Record reviewed physical return',()=>{if(!verified.checked){setStatus('Review the physical return first.');return;}stockWrite('/api/owner/retail/return',{invoice_id:id.value.trim(),sku:sku.value,quantity:Number(quantity.value),disposition:disposition.value,reason:reason.value,request_id:crypto.randomUUID(),reviewed:true},'Physical return recorded.');}));
}
const hostedBusinessCollections=Object.freeze({businessContacts:'contacts',businessCatalog:'catalog',invoices:'invoices',payments:'payments',expenses:'expenses',vendors:'vendors',tasks:'tasks'});
const recordedMoney=value=>((typeof value==='number'||typeof value==='string'&&/^\d+$/.test(value))&&Number.isSafeInteger(Number(value)))?money(Number(value)):'Review required';
let businessContactSearch='';
function hostedReviewCheck(parent,label){
 const check=el('input'),wrapper=el('label');check.type='checkbox';wrapper.append(check,el('span',label));parent.append(wrapper);return check;
}
function renderHostedDraftForm(name,options){
 if(!hostedDrafts||!options)return;
 if(name==='expenses'){
  const p=panel('Prepare reviewed expense draft'),vendor=timeSelect('Draft expense supplier',[['','Choose supplier'],...options.vendors.map(x=>[x.id,x.name])]),category=timeSelect('Draft expense category',[['supplies','Supplies'],['rent','Rent'],['utilities','Utilities'],['insurance','Insurance'],['inventory','Inventory'],['skincare_inventory','Skincare inventory'],['iv_inventory','IV inventory'],['gross_payroll','Gross payroll'],['employer_payroll_cost','Employer payroll cost'],['other','Other']]),amount=timeInput('text','Draft expense amount USD'),date=timeInput('date','Draft expense incurred date');
  amount.inputMode='decimal';date.value=new Date().toISOString().slice(0,10);p.append(vendor,category,amount,date);
  const check=hostedReviewCheck(p,'I reviewed the invented expense evidence.');
  p.append(action('Save reviewed expense draft',()=>{const cents=reviewCents(amount,false);if(!check.checked||!vendor.value||!date.value||cents===null||cents>10000000){setStatus('Choose a supplier, valid date and amount, and review the evidence.');return;}beginWrite('/api/business/expenses',{vendor_id:vendor.value,category:category.value,amount_cents:cents,incurred_on:date.value,reviewed:true});}));
 }else if(name==='invoices'){
  const p=panel('Prepare reviewed invoice draft'),customer=timeSelect('Draft invoice customer',[['','Choose customer'],...options.contacts.map(x=>[x.id,x.display_name])]),item=timeSelect('Draft invoice service',[['','Choose recorded active service'],...options.catalog.filter(x=>x.active).map(x=>[x.code,x.description+' · '+recordedMoney(x.unit_price_cents)])]),quantity=timeInput('number','Draft invoice quantity','1'),date=timeInput('date','Draft invoice due date');
  quantity.min='1';quantity.max='100';quantity.step='1';p.append(customer,item,quantity,date,el('p',hostedInvoiceReview?'Price is calculated on the server. Issue only after reviewed synthetic evidence; never collect money here.':'Price is calculated on the server; this draft cannot be issued or paid.','fine'));
  const check=hostedReviewCheck(p,'I reviewed the invented customer and service evidence.');
  p.append(action('Save reviewed invoice draft',()=>{const n=Number(quantity.value);if(!check.checked||!customer.value||!item.value||!Number.isSafeInteger(n)||n<1||n>100){setStatus('Choose a customer and service, validate quantity and review evidence.');return;}beginWrite('/api/business/invoices',{customer_id:customer.value,currency:'USD',line_items:[{code:item.value,quantity:n}],...(date.value?{due_on:date.value}:{}),reviewed:true});}));
 }
}
function hostedExpenseReview(record,options){
 if(!hostedDrafts)return '—';
 const next=record.status==='draft'?[['Submit for review','submitted'],['Reject draft','rejected']]:record.status==='submitted'?[['Approve draft','approved'],['Reject draft','rejected']]:record.status==='rejected'?[['Reopen draft','draft']]:[];
 if(!next.length)return hostedExpenseReconciliation(record,options);
 const p=el('div'),check=hostedReviewCheck(p,'I reviewed this expense record.');
 for(const [label,to] of next)p.append(action(label,()=>{if(!check.checked){setStatus('Review the expense evidence before changing status.');return;}beginWrite('/api/business/expenses/'+record.id+'/transition',{to,reviewed:true});}));
 return p;
}
function hostedExpenseReconciliation(record,options){
 const r=options?.reconciliation?.find(x=>x.id===record.id);
 if(!hostedInvoiceReview||!r)return '—';
 const p=el('details');p.append(el('summary','Review expense reconciliation'),el('p','Record invented already-paid evidence or review existing dates and ordinary expense categories. This does not pay an expense or process payroll.','fine'));
 const f=financialReviewFields(p),base='/api/business/expenses/'+r.id;
 const ready=()=>{if(!f.check.checked||!f.note.value.trim()){setStatus('Review the invented expense evidence first.');return false;}return true;};
 if(r.status==='paid')p.append(el('p','Reviewed paid date: '+(r.paid_on??'Unknown')+' · Original paid date: '+(r.original_paid_on??'Unknown'),'fine'));
 if(r.can_record_paid||r.status==='paid'){
  const date=timeInput('date','Reviewed expense payment date',r.paid_on??'');date.min=r.incurred_on;p.append(date);
  if(r.can_record_paid){
   const paid=hostedReviewCheck(p,'I confirm this invented expense has already been paid.');
   p.append(action('Save already-paid expense evidence',()=>{if(!ready()||!paid.checked||!date.value){setStatus('Confirm already-paid evidence and choose its historical date.');return;}beginWrite(base+'/paid-evidence',{expected_amount_cents:r.amount_cents,paid_on:date.value,already_paid:true,review_note:f.note.value,reviewed:true});}));
  }else p.append(action('Save reviewed expense date',()=>{if(!ready()||!date.value||date.value===r.paid_on){setStatus('Review a different historical payment date.');return;}beginWrite(base+'/date-review',{expected_amount_cents:r.amount_cents,expected_evidence_id:r.payment_evidence_id,paid_on:date.value,review_note:f.note.value,reviewed:true});}));
 }
 if(['other','equipment'].includes(r.original_category)){
  p.append(el('p','Original category: '+human(r.original_category)+' · Reviewed category: '+human(r.category),'fine'));
  const category=timeSelect('Reviewed ordinary expense category',['supplies','rent','utilities','marketing','insurance','professional_services','software','other','equipment'].map(x=>[x,human(x)]));category.value=r.category;p.append(category);
  p.append(action('Save reviewed expense classification',()=>{if(!ready()||category.value===r.category){setStatus('Review a different ordinary classification.');return;}beginWrite(base+'/classification-review',{expected_amount_cents:r.amount_cents,expected_review_id:r.classification_review_id,category:category.value,review_note:f.note.value,reviewed:true});}));
 }
 return p;
}
function hostedAssigneeOptions(options){return [['','Unassigned'],...(options?.assignees??[]).map(x=>[x.id,human(x.role)+' · '+x.id.slice(-8)])];}
function renderHostedOperationalForm(name,options){
 if(!hostedRegisterWrites)return;
 if(name==='vendors'&&role==='owner'){
  const p=panel('Add reviewed supplier'),input=timeInput('text','Invented supplier name','Demo: '),f=financialReviewFields(p);
  input.maxLength=86;p.append(input,action('Save reviewed supplier',()=>{if(!/^Demo: .+/.test(input.value)||!f.check.checked||!f.note.value.trim()){setStatus('Review invented supplier name and evidence.');return;}beginWrite('/api/business/vendors',{name:input.value,review_note:f.note.value,reviewed:true});}));
 }
 if(name==='tasks'){
  const p=panel('Create operational task'),title=timeInput('text','Invented task title','Demo: '),assigned=timeSelect('New task assignee',hostedAssigneeOptions(options)),due=timeInput('date','New task due date');
  title.maxLength=126;p.append(title,assigned,due);const check=hostedReviewCheck(p,'I reviewed this invented task.');
  p.append(action('Save reviewed task',()=>{if(!/^Demo: .+/.test(title.value)||!check.checked){setStatus('Review the invented task first.');return;}beginWrite('/api/business/tasks',{title:title.value,assignee_id:assigned.value||null,due_on:due.value||null,reviewed:true});}));
 }
}
function hostedTaskReview(record,options){
 if(!hostedRegisterWrites||!['open','in_progress'].includes(record.status))return '—';
 const p=el('div'),check=hostedReviewCheck(p,'I reviewed this task status.');
 const next=record.status==='open'?[['in_progress','Start task'],['done','Complete task'],['cancelled','Cancel task']]:[['open','Reopen task'],['done','Complete task'],['cancelled','Cancel task']];
 for(const [to,label] of next)p.append(action(label,()=>{if(!check.checked){setStatus('Review task status first.');return;}beginWrite('/api/business/tasks/'+record.id+'/transition',{expected_status:record.status,to,reviewed:true});}));
 const detail=el('details');detail.append(el('summary','Review task handoff'));const target=timeSelect('Handoff task assignee',hostedAssigneeOptions(options));target.value=record.assigned_to??'';detail.append(target);
 const f=financialReviewFields(detail);
 detail.append(action('Save reviewed task handoff',()=>{if(!f.check.checked||!f.note.value.trim()||(target.value||null)===record.assigned_to){setStatus('Choose a different assignee and review handoff evidence.');return;}beginWrite('/api/business/tasks/'+record.id+'/reassign',{expected_assigned_to:record.assigned_to??null,assignee_id:target.value||null,review_note:f.note.value,reviewed:true});}));p.append(detail);
 return p;
}
function hostedInvoiceReviewControls(record){
 if(!hostedInvoiceReview||!['draft','issued','partially_paid'].includes(record.status))return '—';
 const p=el('details');p.append(el('summary','Review invoice lifecycle'),el('p','Invented records only. Record evidence of an already received receipt, never collect or return money. Unreviewed historical or commerce-linked invoices are blocked.','fine'));
 const f=financialReviewFields(p),base='/api/business/invoices/'+record.id;
 const ready=()=>{if(!f.check.checked||!f.note.value.trim()){setStatus('Review the invented invoice evidence first.');return false;}return true;};
 if(['draft','issued'].includes(record.status)){
  const changes=record.status==='draft'?[['issued','Issue reviewed synthetic invoice'],['void','Void reviewed synthetic invoice']]:[['void','Void reviewed synthetic invoice']];
  for(const [to,label] of changes)p.append(action(label,()=>{if(ready())beginWrite(base+'/transition',{expected_status:record.status,to,review_note:f.note.value,reviewed:true});}));
 }
 if(['issued','partially_paid'].includes(record.status)){
  const amount=timeInput('text','Already received synthetic amount USD'),method=timeSelect('Recorded receipt method',[['cash','Cash'],['check','Check'],['other','Other']]);amount.inputMode='decimal';p.append(amount,method);
  p.append(action('Save reviewed receipt evidence',()=>{const cents=reviewCents(amount,false),balance=Number(record.balance_cents);if(!ready())return;if(cents===null||!Number.isSafeInteger(balance)||cents>balance||cents>10000000){setStatus('Enter a valid invented amount within the recorded balance.');return;}beginWrite(base+'/receipt',{expected_balance_cents:balance,amount_cents:cents,method:method.value,review_note:f.note.value,reviewed:true});}));
 }
 return p;
}
function hostedReceiptRecognitionControls(record,options){
 const review=options?.recognition?.find(x=>x.id===record.id);
 if(!review)return 'Not eligible for manual recognition';
 const p=el('details');p.append(el('summary','Review receipt recognition'));
 p.append(el('p',review.review_id?'Reviewed earned: '+recordedMoney(review.earned_cents)+' · Reviewed deferred: '+recordedMoney(review.deferred_cents)+' · Revision '+review.revision:'Unreviewed receipt: '+recordedMoney(review.unreviewed_cents),'fine'));
 p.append(el('p','Recognition allocates the net recorded receipt. A separate reviewed correction below records evidence of already-returned invented funds only. No money is moved.','fine'));
 const net=review.amount_cents-review.refunded_cents;
 if(review.refunded_cents>0)p.append(el('p','Retained returned amount: '+recordedMoney(review.refunded_cents)+' · Net receipt: '+recordedMoney(net),'fine'));
 const earned=timeInput('text','Reviewed earned receipt amount USD',review.earned_cents===null?'0.00':(review.earned_cents/100).toFixed(2));earned.inputMode='decimal';p.append(earned);
 const f=financialReviewFields(p);
 p.append(action('Save reviewed receipt recognition',()=>{const cents=reviewCents(earned,true);if(cents===null||cents>net||!f.check.checked||!f.note.value.trim()){setStatus('Review the evidence and enter earned cents within the recorded amount.');return;}beginWrite('/api/business/receipts/'+record.id+'/recognition',{expected_review_id:review.review_id,expected_amount_cents:review.amount_cents,earned_cents:cents,review_note:f.note.value,reviewed:true});}));
 if(review.review_id&&net>0){
  p.append(el('p','Record already-returned synthetic funds and the corresponding reopened receivable. Original receipt stays unchanged.','fine'));
  const returned=timeInput('text','Already returned synthetic amount USD'),earnedReturned=timeInput('text','Returned earned amount USD','0.00');returned.inputMode=earnedReturned.inputMode='decimal';p.append(returned,earnedReturned);
  const reopen=hostedReviewCheck(p,'I confirm the invented funds were already returned and the receivable must reopen.');
  p.append(action('Save reviewed returned-funds evidence',()=>{const amount=reviewCents(returned,false),part=reviewCents(earnedReturned,true);if(amount===null||part===null||amount>net||part>amount||part>review.earned_cents||amount-part>review.deferred_cents||!f.check.checked||!f.note.value.trim()||!reopen.checked){setStatus('Review returned funds, allocation and reopened receivable evidence.');return;}beginWrite('/api/business/receipts/'+record.id+'/refund-evidence',{expected_review_id:review.review_id,expected_amount_cents:review.amount_cents,expected_refunded_cents:review.refunded_cents,amount_cents:amount,earned_refund_cents:part,receivable_reopened:true,review_note:f.note.value,reviewed:true});}));
 }
 return p;
}
function renderHostedRegister(name,data,options){
 const p=panel(name==='vendors'?'Recorded suppliers':labels[name]),r=data.records;
 p.append(el('p',(hostedDrafts&&['expenses','invoices'].includes(name)?(hostedInvoiceReview&&name==='invoices'?'Canonical synthetic invoice review and already-received receipt evidence. No collection, refund execution, booking or price activation.':'Canonical records and reviewed synthetic drafts. No payment, invoice issuance, booking or price activation.'):hostedRegisterWrites&&['tasks','vendors'].includes(name)?'Canonical records and reviewed operational actions. No payment or booking.':'Canonical records, read-only review. No payment, booking, price activation or financial posting.')+' Showing up to 100 matching records.','fine'));
 if(name==='businessContacts'){
  const input=timeInput('search','Find customer contact',businessContactSearch);input.maxLength=80;
  p.append(input,action('Search contacts',()=>{businessContactSearch=input.value.trim();show(name);}),action('Clear search',()=>{businessContactSearch='';show(name);}));
  table(p,['Reference','Customer','Email','Phone'],r.map(x=>[x.id,x.display_name,x.email,x.phone]));
 }else if(name==='businessCatalog')table(p,['Service code','Description','Recorded price','Register state'],r.map(x=>[x.code,x.description,recordedMoney(x.unit_price_cents),x.active?'Active record':'Inactive record']));
 else if(name==='invoices')table(p,['Invoice reference','Status','Recorded total','Recorded balance',...(hostedInvoiceReview?['Review']:[])],r.map(x=>[x.id,chip(x.status),recordedMoney(x.total_cents),recordedMoney(x.balance_cents),...(hostedInvoiceReview?[hostedInvoiceReviewControls(x)]:[])]));
 else if(name==='payments'){
  p.append(el('p','Recorded payment evidence only. Status and deposit date are not independent proof of settlement or dated refund allocation. No aggregate revenue is calculated here.','fine'));
  table(p,['Payment reference','Invoice reference','Method','Status','Amount','Recorded date','Deposit date',...(hostedInvoiceReview?['Recognition']:[])],r.map(x=>[x.id,x.invoice_id,human(x.method),chip(x.status),recordedMoney(x.amount_cents),textDate(x.created_at),textDate(x.deposited_at),...(hostedInvoiceReview?[hostedReceiptRecognitionControls(x,options)]:[])]));
 }else if(name==='expenses')table(p,['Expense reference','Incurred date','Category','Amount','Status',...(hostedInvoiceReview?['Reviewed paid date']:[]),'Review'],r.map(x=>{const e=options?.reconciliation?.find(z=>z.id===x.id);return [x.id,textDate(x.incurred_on),human(e?.category??x.category),recordedMoney(x.amount_cents),chip(x.status),...(hostedInvoiceReview?[e?.paid_on??'—']:[]),hostedExpenseReview(x,options)];}));
 else if(name==='vendors')table(p,['Supplier reference','Name','Created'],r.map(x=>[x.id,x.name,textDate(x.created_at)]));
 else if(name==='tasks')table(p,['Task','Assignee','Due','Status','Review'],r.map(x=>[x.title,x.assigned_to?(options?.assignees??[]).find(a=>a.id===x.assigned_to)?.role??staffLabel(x.assigned_to):'Unassigned',textDate(x.due_at),chip(x.status),hostedTaskReview(x,options)]));
 renderHostedDraftForm(name,options);renderHostedOperationalForm(name,options);
}
function renderMedicationScan(canonical=false){
 const p=panel(canonical?'Medication identification':'Medication scan — review only');
 p.append(el('p',canonical?'Use invented medication codes only. Camera decoding is local; explicitly review the code to request canonical identification. Scanning never authorizes treatment or posts inventory.':'Use an invented medication code for this preview. Scanning only reads the code locally. No catalog identity, inventory change, expiration clearance or clinical authorization is established.','fine'));
 const input=el('input');input.id='medication-code-input';input.type='text';input.maxLength=256;input.autocomplete='off';input.spellcheck=false;if(canonical)input.value=medicationCode;
 const label=el('label','Medication barcode or clinic vial code');label.htmlFor=input.id;
 const output=el('div');output.id='medication-scan-result';output.setAttribute('aria-live','polite');
 const msg=el('p','Camera not started.','fine');msg.setAttribute('aria-live','polite');
 const video=el('video');video.hidden=true;video.muted=true;video.playsInline=true;video.setAttribute('width','280');
 const review=()=>{
  output.replaceChildren();const result=parseMedicationCode(input.value);
  if(result.kind==='invalid'){output.append(el('p','Unsupported or invalid medication code. Verify the label manually.'));return;}
  if(canonical){medicationCode=input.value;void show('medicationInventory');return;}
  output.append(el('p','Code type: '+human(result.kind)),el('p','Verified catalog match: not established.'));
  if(result.gtin)output.append(el('p','Product GTIN: '+result.gtin));
  if(result.kind==='gs1')output.append(el('p','Lot: '+(result.lot??'Not encoded')),el('p','Expiration: '+(result.expiresOn??'Not encoded')),el('p','Serial: '+(result.serial??'Not encoded')));
  if(result.kind==='clinic_vial')output.append(el('p','Vial reference: '+result.vialId));
  if(result.kind==='supplier_code')output.append(el('p','Supplier reference: '+result.code));
  output.append(el('p','Verify exact label and inventory record before any future stock action.','fine'));
 };
 const start=action('Start medication camera',()=>{if(!checkinScanner)checkinScanner=createMedicationScanner({video,onStatus:v=>{msg.textContent=v;},onState:v=>{start.disabled=v;stop.disabled=!v;},onCode:value=>{input.value=value;if(canonical){output.replaceChildren(el('p','Code detected. Select Review medication code to identify it.'));}else review();}});checkinScanner.start();});
 const stop=action('Stop medication camera',()=>stopCheckinCamera('Camera stopped.'));stop.disabled=true;
 p.append(label,input,action('Review medication code',review),start,stop,video,msg,output);
}
async function showHosted(name){
 if(name==='medicationScan')return {render:renderMedicationScan};
 if(name==='medicationInventory'&&hostedMedication){
  const [overview,catalog,recalls]=await Promise.all([api('/api/staff/medications/overview'),api('/api/staff/medications/catalog'),api('/api/staff/medications/recalls')]);
  const code=medicationCode,identified=code?await api('/api/staff/medications/identify',{method:'POST',body:{code}}):null;
  const history=identified?.status==='container_found'?await api('/api/staff/medications/container/history',{method:'POST',body:{qr:code}}):null;
  const [corrections,counts]=identified?.status==='container_found'&&['owner','manager'].includes(role)?await Promise.all([api('/api/staff/medications/correction/history',{method:'POST',body:{qr:code}}),api('/api/staff/medications/physical-count/history',{method:'POST',body:{qr:code}})]):[null,null];
  const supplierExpense=['owner','manager'].includes(role)?medicationSupplierExpense:'',supplierHistory=supplierExpense?await api('/api/staff/medications/supplier/history?'+new URLSearchParams({expense_id:supplierExpense})):null;
  return {render:()=>renderMedicationWorkspace({parent:content,overview,catalog,recalls,identified,history,corrections,counts,supplierExpense,supplierHistory,code,receipt:medicationReceipt,role,write:beginWrite,read:readMedicationEvidence,status:setStatus,selectCode:value=>{medicationCode=value;void show('medicationInventory');},selectExpense:value=>{if(!busy&&!pending&&['owner','manager'].includes(role)&&hostedMedication&&view==='medicationInventory'){medicationSupplierExpense=value;void show('medicationInventory');}},renderScanner:()=>renderMedicationScan(true)})};
 }
 if(name==='workforceRoster'){const data=await api('/api/staff/roster');return {render:()=>renderHostedWorkforceRoster(data)};}
 if(name==='workforceCalendar'){const data=await api(workforcePath+'?'+new URLSearchParams({date:workforceDate||pacificDateTime(new Date()).slice(0,10),view:workforceView}));return {render:()=>renderHostedWorkforceCalendar(data)};}
 if(name==='paidIv'){const data=await api('/api/clinician/registered-iv');return {render:()=>renderHostedRegisteredIv(data)};}
 if(name==='customers'){const data=await api('/api/owner/guest-retail?'+new URLSearchParams({search:guestSearch,offset:guestOffset}));return {render:()=>renderCustomers(data)};}
 if(name==='guestHistory'){const {history}=await api('/api/member/guest-retail');return {render:()=>{renderHostedGuestHistory(history);renderGuestPaidHistory(history);}};}
 if(name==='cart'){const {cart}=await api('/api/member/cart');return {render:()=>renderCart(cart,{records:[]},null)};}
 if(name==='overview'){const {report}=await api('/api/owner/financial-report?period=month');return {render:()=>periodControls({today:report.today,month:report})};}
 if(Object.hasOwn(hostedBusinessCollections,name)){
  const params=new URLSearchParams({collection:hostedBusinessCollections[name],limit:'100'});if(name==='businessContacts'&&businessContactSearch)params.set('search',businessContactSearch);
  const data=await api('/api/owner/records?'+params);let options=null;
  if(hostedDrafts&&name==='expenses'){
   options={vendors:(await api('/api/owner/records?collection=vendors&limit=100')).records};
   if(hostedInvoiceReview)options.reconciliation=(await api('/api/owner/records?collection=expenseReconciliation&limit=100')).records;
  }
  if(hostedDrafts&&name==='invoices'){const [contacts,catalog]=await Promise.all([api('/api/owner/records?collection=contacts&limit=100'),api('/api/owner/records?collection=catalog&limit=100')]);options={contacts:contacts.records,catalog:catalog.records};}
  if(hostedRegisterWrites&&name==='tasks')options={assignees:(await api('/api/owner/records?collection=taskAssignees&limit=100')).records};
  if(hostedInvoiceReview&&name==='payments')options={recognition:(await api('/api/owner/records?collection=manualReceiptRecognition&limit=100')).records};
  return {render:()=>renderHostedRegister(name,data,options)};
 }
 if(name==='staffTime'){const data=await api(role==='owner'?'/api/owner/time':'/api/staff/time'),sheets=await api('/api/staff/time/sheets');return {render:()=>renderStaffTime(data,sheets,null)};}
 if(name==='retailStock'){const {stock}=await api('/api/owner/retail/stock');return {render:()=>renderHostedRetail(stock)};}
 if(name==='pickups'){const {pickups}=await api('/api/staff/retail/pickups?'+new URLSearchParams(pickupOrder?{invoice_id:pickupOrder}:{offset:pickupOffset}));return {render:()=>renderPickups(pickups)};}
 if(name==='membershipReview'){const {review}=await api('/api/owner/membership-review');return {render:()=>renderMembershipReview(review)};}
 if(name==='memberCheckin')return {render:renderMemberCheckin};
 if(name==='staffCheckin'){const data=await api('/api/staff/check-in/history');return {render:()=>renderStaffCheckin(data)};}
 if(name==='callbacks'){const {requests}=await api('/api/staff/service-requests?'+new URLSearchParams({status:callbackFilter,search:callbackSearch,offset:callbackOffset}));return {render:()=>renderCallbackQueue(requests)};}
 if(name==='schedule'){const {schedule}=await api('/api/staff/schedule'+(scheduleDate?'?'+new URLSearchParams({date:scheduleDate}):''));return {render:()=>renderSchedule(schedule)};}
 if(name==='reception'){const {reception}=await api('/api/staff/reception');return {render:()=>renderReception(reception)};}
 if(['membership','benefits','memberVisits','receipts'].includes(name)){
  const {dashboard}=await api('/api/member/dashboard'),requests=name==='memberVisits'?(await api('/api/member/service-requests')).requests:null;
  return {render:()=>renderRecordedMemberDashboard(name,dashboard,requests)};
 }
 throw Error('Unsupported hosted workspace');
}
async function show(name,message=''){
 if(!activeViews().includes(name)||busy||pending)return;
 stopCheckinCamera();if(name!=='medicationInventory'&&view==='medicationInventory'){medicationCode='';medicationReceipt=null;medicationSupplierExpense='';}const stamp=++epoch;view=name;content.replaceChildren();$('page-title').textContent=viewLabel(name);for(const b of nav.querySelectorAll('button'))b.setAttribute('aria-current',b.dataset.view===name?'page':'false');setStatus('Loading synthetic records…');lock(true);
 try{
  if(hostedReview){const candidate=await showHosted(name);if(stamp!==epoch)return;candidate.render();setStatus(message||'Hosted review records loaded.');return;}
  const data=name==='overview'?await api('/api/owner/overview'):name==='audit'?await api('/api/owner/audit?limit=50'):name==='team'?await api('/api/staff/test-team'):name==='vendors'?await api('/api/staff/test-vendors'):name==='account'?await api('/api/member/me'):name==='cart'?await api('/api/member/cart'):name==='customers'?await api('/api/owner/guest-retail?'+new URLSearchParams({search:guestSearch,offset:guestOffset})):name==='customerRecords'?await api('/api/owner/test-customer-accounts?'+new URLSearchParams({search:accountSearch,offset:accountOffset})):name==='pickups'?await api('/api/staff/test-retail-pickups?'+new URLSearchParams(pickupOrder?{order_id:pickupOrder}:{offset:pickupOffset})):name==='membershipReview'?await api('/api/owner/membership-review'):name==='commerceReview'?await api('/api/owner/test-commerce'):name==='paidIv'?await api('/api/staff/test-paid-iv'):name==='staffTime'?await api(role==='owner'?'/api/owner/test-time':'/api/staff/test-time'):name==='memberCheckin'?{}:name==='staffCheckin'?await api('/api/staff/check-in/history'):name==='callbacks'?await api('/api/staff/service-requests?'+new URLSearchParams({status:callbackFilter,search:callbackSearch,offset:callbackOffset})):name==='reception'?await api('/api/staff/reception'):name==='schedule'?await api('/api/staff/schedule'+(scheduleDate?'?'+new URLSearchParams({date:scheduleDate}):'')):memberViews.includes(name)?await api('/api/member/dashboard'):await api('/api/owner/records?collection='+name+'&limit=50');
  const orders=checkoutSimulation&&['cart','receipts','membership'].includes(name)?(await api('/api/member/test-orders')).orders:null;
  const sheets=name==='staffTime'?(await api('/api/staff/test-time/sheets')).sheets:null;
  const matches=name==='staffTime'&&role==='owner'?(await api('/api/owner/test-time/payroll-matches')).matches:null;
  const reviews=name==='commerceReview'?(await api('/api/owner/test-finance-reviews')).reviews:null;
  const costEvidence=name==='commerceReview'?(await api('/api/owner/test-cost-evidence')).options:null;
  const stock=retailOperations&&name==='cart'?(await api('/api/member/test-stock')).stock:retailOperations&&['commerceReview','inventory'].includes(name)&&role==='owner'?(await api('/api/owner/test-retail')).stock:null;
  const invoiceOpts=persistentRegisters&&name==='invoices'?(await api('/api/owner/test-invoice-options')).options:null;
  const supplierOpts=persistentRegisters&&name==='inventory'&&role==='owner'?(await api('/api/owner/test-supplier-options')).options:null;
  const procurement=procurementEnabled&&name==='inventory'?(await api('/api/staff/test-purchasing')).options:null;
  const opts=name==='expenses'?await api('/api/owner/expense-options'):name==='memberVisits'?await api(memberTimeSelection?'/api/member/appointment-options':'/api/member/service-requests'):null;if(stamp!==epoch)return;
  if(name==='overview')overview(data);
  else if(name==='account'){const p=panel('Your synthetic account');if(data.account.username)p.append(el('p','Demo username: '+data.account.username));p.append(el('p','Account status: '+human(data.account.status)),el('p','Benefits: '+human(data.account.benefits)),el('p','Billing: '+human(data.account.billing)));if(data.account.membership)p.append(el('p','Membership: '+human(data.account.membership)),el('p','Plan interest: '+human(data.account.plan_interest)),el('p','Account creation is not paid enrollment. View the separate membership, IV benefits, appointments and receipts sections. No real membership or clinical treatment is activated.','fine'));}
  else if(name==='cart')renderCart(data.cart,orders,stock);
  else if(name==='commerceReview'){renderCommerceReview(data.commerce,stock,reviews);if(reviews)renderFinancialReviews(reviews);if(costEvidence)renderCostEvidence(costEvidence);}
  else if(name==='paidIv')renderPaidIv(data.iv);
  else if(name==='staffTime')renderStaffTime(data.time,sheets,matches);
  else if(name==='membershipReview')renderMembershipReview(data.review);
  else if(name==='customers')renderCustomers(data);
  else if(name==='customerRecords')renderCustomerRecords(data.directory);
  else if(name==='pickups')renderPickups(data.pickups);
  else if(name==='memberCheckin')renderMemberCheckin();
  else if(name==='staffCheckin')renderStaffCheckin(data);
  else if(name==='reception')renderReception(data.reception);
  else if(name==='schedule')renderSchedule(data.schedule);
  else if(name==='callbacks')renderCallbackQueue(data.requests);
  else if(memberViews.includes(name)){renderMemberDashboard(name,data.dashboard,memberTimeSelection?opts?.options:opts?.requests);if(name==='receipts'&&orders){renderTestOrders(orders,true,'receipts');if(retailOperations)renderGuestOrderLink();}if(name==='membership'&&orders)renderTestMembershipLifecycle(orders);}
  else if(name==='team')renderTeam(data.options);
  else if(name==='vendors')renderVendors(data.options);
  else if(name==='audit'){const p=panel(data.persistent?'Persistent synthetic audit history':'Synthetic audit trail');if(data.persistent){p.append(el('p',data.coverage,'fine'));table(p,['When','Source','Record','Action','Actor'],data.records.map(x=>[textDate(x.occurred_at),human(x.source),x.record_id.slice(-8),human(x.operation),x.actor_id?.slice(-8)??'—']));if(!data.complete)p.append(el('p','Most recent 50 indexed events; original evidence remains retained.','fine'));}else table(p,['When','Record','Action','From','To'],data.records.map(x=>[textDate(x.occurred_at),x.record_id.slice(-8),human(x.operation),human(x.from),human(x.to)]));}
  else{collection(name,data);if(opts)expenseForm(opts.options);if(name==='expenses'&&persistentExpenses)renderExpenseReport();if(name==='tasks'&&data.persistent&&['owner','manager'].includes(role))taskForm();if(invoiceOpts)invoiceForm(invoiceOpts);if(name==='inventory'&&stock)renderStockManagement(stock);if(supplierOpts)supplierMatchForm(supplierOpts);if(procurement)renderProcurement(procurement);}
  setStatus(message||'Synthetic records loaded.');
 }catch(e){if(stamp!==epoch)return;if(e.status===401){signout(errorText(e));return;}content.replaceChildren();setStatus(errorText(e));}
 finally{if(stamp===epoch)lock(false);}
}
async function readMedicationEvidence(path,body,render){
 if(!hostedReview||!hostedMedication||view!=='medicationInventory'||busy||pending||typeof render!=='function')return;
 const endpoint=path.split('?')[0],base='/api/staff/medications/';
 const admin=['owner','manager'].includes(role);
 if(!((body===undefined&&endpoint===base+'recalls')||(body!==undefined&&endpoint===base+'recalls/affected')||(admin&&body===undefined&&[base+'catalog/history',base+'threshold/history'].includes(endpoint))||(admin&&body!==undefined&&endpoint===base+'directory')))return;
 const stamp=epoch;stopCheckinCamera();lock(true);setStatus('Loading medication evidence…');
 try{const result=await api(path,body===undefined?{}:{method:'POST',body});if(stamp===epoch){render(result);setStatus('Medication evidence loaded.');}}
 catch(e){if(stamp===epoch){if(e.status===401){signout(errorText(e));return;}setStatus(errorText(e));}}
 finally{if(stamp===epoch)lock(false);}
}
const canSubmitWrite=path=>path.startsWith('/api/staff/medications/')?hostedReview&&hostedMedication&&view==='medicationInventory'&&((['/api/staff/medications/receive','/api/staff/medications/catalog/change','/api/staff/medications/recalls/record','/api/staff/medications/threshold/change','/api/staff/medications/correction','/api/staff/medications/physical-count','/api/staff/medications/supplier/change'].includes(path)&&['owner','manager'].includes(role))||(path==='/api/staff/medications/container/change'&&['owner','manager','clinician'].includes(role))):hostedReview&&hostedViews.includes('workforceCalendar')&&['owner','manager','clinician','ma'].includes(role)&&view==='workforceCalendar'&&['/api/staff/workforce-calendar/shift','/api/staff/workforce-calendar/planning'].includes(path)||role==='owner'||hostedReview&&role==='member'&&path==='/api/member/membership/cancel-period'||hostedReview&&role==='manager'&&hostedRegisterWrites&&typeof path==='string'&&/^\/api\/business\/tasks(?:\/[0-9a-f-]+\/(?:transition|reassign))?$/.test(path);
function beginWrite(path,body){if(!canSubmitWrite(path)||busy||pending)return;pending={path,body,key:crypto.randomUUID()};submitWrite();}
async function submitWrite(){
 if(busy||!pending||!canSubmitWrite(pending.path))return;
 const stamp=++epoch,request=pending;retry.hidden=true;lock(true);setStatus('Saving synthetic action…');let message='';
 try{const result=await api(request.path,{method:'POST',body:request.body,key:request.key});if(stamp!==epoch)return;if(request.path==='/api/staff/medications/receive')medicationReceipt=result;pending=null;message='Synthetic action saved.';}
 catch(e){if(stamp!==epoch)return;if(e.status===401){signout(errorText(e));return;}
  if(e instanceof ApiError&&[400,403,404,409,413,415].includes(e.status)){pending=null;message=errorText(e);}
  else{retry.hidden=false;setStatus('Result unconfirmed. Retry the same action with its original idempotency key, or sign out.');}
 }finally{if(stamp===epoch)lock(false);}
 if(stamp===epoch&&!pending)await show(view,message);
}
function memberLock(value){
 for(const c of $('member-access').querySelectorAll('button,input,select'))c.disabled=value;
 $('sign-in').disabled=value;
}
function memberTab(signup){
 $('member-login-form').hidden=signup;$('member-signup-form').hidden=!signup;
 for(const [id,active] of [['member-login-tab',!signup],['member-signup-tab',signup]]){
  $(id).setAttribute('aria-pressed',String(active));$(id).classList.toggle('secondary',!active);
 }
}
async function openWorkspace(candidate,stamp,member=false){
 const session=await api('/api/private/session',{credential:candidate});if(stamp!==epoch)return;
 if((!Object.hasOwn(roles,session.role)&&!(hostedReview&&session.role==='receptionist'))||(member&&session.role!=='member'))throw Error('Unknown role');
 if(hostedReview){if(session.mode!=='hosted_candidate'||!Array.isArray(session.workspaces)||!session.workspaces.length||session.workspaces.some(v=>!['overview','cart','customers','guestHistory','membership','benefits','memberVisits','receipts','memberCheckin','staffCheckin','staffTime','paidIv','workforceRoster','workforceCalendar','callbacks','schedule','reception','pickups','membershipReview','retailStock','businessContacts','businessCatalog','invoices','payments','expenses','vendors','tasks'].includes(v)))throw Error('Invalid hosted workspace configuration');hostedViews=session.workspaces.slice();hostedDrafts=session.role==='owner'&&session.businessDraftsEnabled===true;hostedRegisterWrites=['owner','manager'].includes(session.role)&&session.businessRegistersWriteEnabled===true;hostedInvoiceReview=session.role==='owner'&&session.businessInvoiceReviewEnabled===true;hostedMedication=['owner','manager','clinician','ma'].includes(session.role)&&session.medicationInventoryEnabled===true;checkoutIntent=false;planIntent=null;}
 token=candidate;role=session.role;registeredMember=session.registeredMember===true;guestRetailEnabled=session.guestRetailEnabled===true;staffCheckinEnabled=session.staffCheckinEnabled===true;scheduleEnabled=session.scheduleEnabled===true;memberTimeSelection=session.memberTimeSelection===true;checkoutSimulation=session.checkoutSimulation===true;commerceReview=session.commerceReview===true;retailOperations=session.retailOperations===true;procurementEnabled=session.procurementEnabled===true;paidIvFulfillment=session.paidIvFulfillment===true;staffTimekeeping=session.staffTimekeeping===true;persistentExpenses=session.persistentExpenses===true;persistentRegisters=session.persistentRegisters===true;login.hidden=true;workspace.hidden=false;nav.hidden=false;$('sign-out').hidden=false;
 $('role-label').textContent=human(role)+(hostedReview?' · protected review session':' · synthetic session');nav.replaceChildren();
 for(const name of activeViews()){const b=action(viewLabel(name),()=>{if(name==='cart')cartMode='edit';show(name);});b.dataset.view=name;nav.append(b);}
 busy=false;startReceptionPolling();
 if(registeredMember&&checkoutIntent){
  checkoutIntent=false;history.replaceState(null,'','/portal');
  const guest=pendingRetail();
  if(guest.length){
   lock(true);setStatus('Saving your skincare selections…');
   let message='';
   try{
    const {cart}=await api('/api/member/cart');
    if(stamp!==epoch)return;
    await api('/api/member/cart/update',{method:'POST',body:{operation:'import_retail',items:guest,expected_revision:cart.revision}});
    if(stamp===epoch){clearImportedRetail(guest);message='Skincare selections imported.';}
   }catch(e){if(stamp===epoch)message='Cart import not confirmed. Your selections remain available. '+errorText(e);}
   finally{if(stamp===epoch)lock(false);}
   if(stamp===epoch)await show('cart',message);
  }else await show('cart');
 }else await show(activeViews()[0]);
}
$('login-form').addEventListener('submit',async event=>{
 event.preventDefault();if(hostedReview||busy)return;const input=$('fixture-token'),candidate=input.value;input.value='';
 if(!/^[A-Za-z0-9_-]{43,128}$/.test(candidate)){setStatus('Enter a valid local fixture token.');return;}
 const stamp=++epoch;busy=true;memberLock(true);setStatus('Checking synthetic session…');
 try{await openWorkspace(candidate,stamp);}catch(e){if(stamp===epoch)signout(errorText(e));}
 finally{memberLock(false);if(stamp===epoch)busy=false;}
});
$('member-login-tab').addEventListener('click',()=>memberTab(false));
$('member-signup-tab').addEventListener('click',()=>memberTab(true));
$('member-signup-form').addEventListener('submit',async event=>{
 event.preventDefault();if(busy||$('member-access').hidden)return;
 const username=$('member-signup-username').value,password=$('member-signup-password').value;
 $('member-signup-password').value='';const stamp=++epoch;busy=true;memberLock(true);setStatus('Creating demo account…');
 let created=false,candidate='';
 try{
  await api('/api/demo-member/signup',{method:'POST',credential:'',body:{username,password}});created=true;if(stamp!==epoch)return;
  $('member-login-username').value=username;$('member-signup-username').value='';memberTab(false);
  const response=await api('/api/demo-member/login',{method:'POST',credential:'',body:{username,password}});
  candidate=response.token;if(!/^[A-Za-z0-9_-]{43}$/.test(candidate))throw Error('Invalid demo session');
  if(stamp===epoch)await openWorkspace(candidate,stamp,true);
 }catch(e){if(candidate)try{await api('/api/demo-member/logout',{method:'POST',credential:candidate,body:{}});}catch{}if(stamp===epoch)setStatus(created?'Free demo account created. Sign in to continue.':e.status===409?'Unable to create demo account. Try another demo username or sign in.':errorText(e));}
 finally{memberLock(false);if(stamp===epoch)busy=false;}
});
$('member-login-form').addEventListener('submit',async event=>{
 event.preventDefault();if(busy||$('member-access').hidden)return;
 const username=$('member-login-username').value,password=$('member-login-password').value;$('member-login-password').value='';
 const stamp=++epoch;busy=true;memberLock(true);setStatus('Checking demo credentials…');let candidate='';
 try{const response=await api('/api/demo-member/login',{method:'POST',credential:'',body:{username,password}});candidate=response.token;if(!/^[A-Za-z0-9_-]{43}$/.test(candidate))throw Error('Invalid demo session');if(stamp!==epoch)return;await openWorkspace(candidate,stamp,true);}
 catch(e){if(candidate)try{await api('/api/demo-member/logout',{method:'POST',credential:candidate,body:{}});}catch{}if(stamp===epoch)signout(e.status===401?'Invalid demo username or password.':errorText(e));}
 finally{memberLock(false);if(stamp===epoch)busy=false;}
});
$('sign-out').addEventListener('click',async()=>{
 if(hostedReview){signout('Ending protected session…');try{const response=await fetch('/api/private/logout',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error'});if(!response.ok||(await response.json()).signed_out!==true)throw Error('Revocation unconfirmed');setStatus('Signed out. Protected session ended.');if(oidcEntrance)location.replace('/login');}catch{setStatus('Workspace cleared. Server session termination could not be confirmed; contact your session provider.');}return;}
 const revoke=registeredMember?token:'';
 signout(revoke?'Signing out…':'Signed out.');
 if(revoke){
  const stamp=epoch;busy=true;memberLock(true);
  try{await api('/api/demo-member/logout',{method:'POST',credential:revoke,body:{}});if(stamp===epoch)setStatus('Signed out. Demo session revoked.');}
  catch{if(stamp===epoch)setStatus('Local session cleared. Server revocation could not be confirmed; session expires automatically.');}
  finally{if(stamp===epoch){busy=false;memberLock(false);}}
 }
});
$('reception-open-queue').addEventListener('click',()=>show('callbacks'));
$('refresh').addEventListener('click',()=>show(view));retry.addEventListener('click',submitWrite);$('sign-in').disabled=false;
if(hostedReview){const stamp=++epoch;busy=true;openWorkspace('server-session',stamp).catch(e=>{if(stamp===epoch)signout(errorText(e));});}else api('/api/health',{credential:''}).then(data=>{
 const members=data.memberRegistration===true,fixtures=data.fixtureTokenAccess===true;
 $('member-access').hidden=!members;
 if(members&&(location.hash==='#checkout'||planIntent))memberTab(true);
 if(members&&!fixtures){
  $('login-form').hidden=true;$('fixture-description').hidden=true;
  $('login-heading').textContent='Welcome to member access.';
  $('member-access').classList.add('member-only');
 }
}).catch(()=>{});
