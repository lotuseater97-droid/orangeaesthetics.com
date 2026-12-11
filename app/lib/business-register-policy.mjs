// Shared rules for invented operational records; no DB or identity dependencies.
export const isDemoTaskTitle=value=>typeof value==='string'&&/^Demo: [A-Za-z0-9][A-Za-z0-9 ._/-]{0,119}$/.test(value);
export const isDemoVendorName=value=>typeof value==='string'&&/^Demo: [A-Za-z0-9][A-Za-z0-9 ._/-]{0,79}$/.test(value);
export const isReviewNote=value=>typeof value==='string'&&value.trim().length>0&&value.length<=240;
const next=Object.freeze({open:['in_progress','done','cancelled'],in_progress:['open','done','cancelled'],done:[],cancelled:[]});
export const taskTransitionAllowed=(from,to,role)=>Object.hasOwn(next,from)&&next[from].includes(to)&&!(role==='clinician'&&to==='cancelled');

export const manualInvoiceTransitionAllowed=(from,to)=>from==='draft'&&['issued','void'].includes(to)||from==='issued'&&to==='void';
export const manualReceiptMethods=Object.freeze(['cash','check','other']);

// Shared integer-cent recognition allocation. A recorded receipt is not earned by default.
export function manualReceiptAllocation({gross,refunded,earned}={}){
 if(![gross,refunded,earned].every(n=>Number.isSafeInteger(n)&&n>=0)||gross===0||refunded>gross||earned>gross-refunded)return null;
 return {earned_cents:earned,deferred_cents:gross-refunded-earned};
}
export const manualInvoiceReviewLockKey=(organizationId,invoiceId)=>'oa-manual-invoice-review:'+organizationId+':'+invoiceId;

// Shared allocation for evidence of funds already returned, never refund execution.
export function manualReceiptRefundAllocation({gross,refunded,earned,amount,earnedRefund}={}){
 const prior=manualReceiptAllocation({gross,refunded,earned});
 if(!prior||![amount,earnedRefund].every(n=>Number.isSafeInteger(n)&&n>=0)||amount===0||earnedRefund>amount||earnedRefund>earned||amount-earnedRefund>prior.deferred_cents)return null;
 const deferredRefund=amount-earnedRefund,next=manualReceiptAllocation({gross,refunded:refunded+amount,earned:earned-earnedRefund});
 if(!next)return null;
 return {refund_amount_cents:amount,earned_refund_cents:earnedRefund,deferred_refund_cents:deferredRefund,refunded_cents:refunded+amount,...next};
}

// Ordinary operating and unresolved equipment/other costs only. Specialist inventory, fee,
// and payroll evidence remains separate and cannot be reclassified through this review.
export const ordinaryExpenseCategories=Object.freeze(['supplies','rent','utilities','marketing','insurance','professional_services','software','other','equipment']);
export const isBusinessDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
export const expensePaymentDateAllowed=({paidOn,incurredOn,today})=>[paidOn,incurredOn,today].every(isBusinessDate)&&paidOn>=incurredOn&&paidOn<=today;
export const expenseClassificationAllowed=(original,category)=>['other','equipment'].includes(original)&&ordinaryExpenseCategories.includes(category);
