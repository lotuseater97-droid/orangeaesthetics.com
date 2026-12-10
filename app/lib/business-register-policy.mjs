// Shared rules for invented operational records; no DB or identity dependencies.
export const isDemoTaskTitle=value=>typeof value==='string'&&/^Demo: [A-Za-z0-9][A-Za-z0-9 ._/-]{0,119}$/.test(value);
export const isDemoVendorName=value=>typeof value==='string'&&/^Demo: [A-Za-z0-9][A-Za-z0-9 ._/-]{0,79}$/.test(value);
export const isReviewNote=value=>typeof value==='string'&&value.trim().length>0&&value.length<=240;
const next=Object.freeze({open:['in_progress','done','cancelled'],in_progress:['open','done','cancelled'],done:[],cancelled:[]});
export const taskTransitionAllowed=(from,to,role)=>Object.hasOwn(next,from)&&next[from].includes(to)&&!(role==='clinician'&&to==='cancelled');

export const manualInvoiceTransitionAllowed=(from,to)=>from==='draft'&&['issued','void'].includes(to)||from==='issued'&&to==='void';
export const manualReceiptMethods=Object.freeze(['cash','check','other']);
