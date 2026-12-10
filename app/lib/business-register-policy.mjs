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
