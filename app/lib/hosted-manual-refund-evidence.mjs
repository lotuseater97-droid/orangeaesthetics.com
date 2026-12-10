// Retained synthetic refund evidence over canonical immutable gross receipts.
// No refund provider, credential, payout or payment mutation. Use only static SQL aliases.
import {BusinessError} from './business-api.mjs';
import {createPostgresPaymentReconciliation} from './postgres-payment-reconciliation.mjs';
const checkedAlias=a=>{if(!['i','oa_invoices','p'].includes(a))throw TypeError('Static canonical alias required');return a;};
export function manualRefundTotalSql(invoiceAlias,receiptAlias=null){
 const i=checkedAlias(invoiceAlias),p=receiptAlias===null?null:checkedAlias(receiptAlias);
 return "(SELECT COALESCE(sum((rk.result_json->>'refund_amount_cents')::bigint),0) FROM public.oa_payments rp JOIN public.oa_idempotency_keys rk ON rk.organization_id=rp.organization_id AND rk.result_ref=rp.id::text AND rk.status='committed' AND rk.result_json->>'evidence_kind'='manual_receipt_refund' AND rk.result_json->>'id'=rp.id::text AND rk.result_json->>'invoice_id'=rp.invoice_id::text AND rk.result_json->>'expected_amount_cents'=rp.amount_cents::text JOIN public.oa_audit_events ra ON ra.organization_id=rk.organization_id AND ra.id::text=rk.result_json->>'audit_id' AND ra.entity_type='payment' AND ra.entity_id=rp.id AND ra.action='reviewed_manual_refund' AND ra.actor_id::text=rk.result_json->>'actor_id' WHERE rp.organization_id="+i+".organization_id AND rp.invoice_id="+i+".id AND rp.status='succeeded'"+(p?" AND rp.id="+p+".id":"")+")";
}
export function manualInvoiceNetSql(invoiceAlias){
 const i=checkedAlias(invoiceAlias);
 return "((SELECT COALESCE(sum(gp.amount_cents),0) FROM public.oa_payments gp WHERE gp.organization_id="+i+".organization_id AND gp.invoice_id="+i+".id AND gp.status='succeeded')-"+manualRefundTotalSql(i)+")";
}
const cents=n=>{const v=Number(n);if(!Number.isSafeInteger(v)||v<0)throw new BusinessError('INTERNAL','Invalid canonical refund evidence');return v;};
export async function inspectHostedManualInvoice({query,organization_id,invoice_id}){
 const recon=await createPostgresPaymentReconciliation({query}).inspectInvoice({organization_id,invoice_id});
 const {rows}=await query("SELECT i.id,i.status,i.total_cents,i.balance_cents,"+manualRefundTotalSql('i')+" AS refunded_cents FROM public.oa_invoices i WHERE i.organization_id=$1 AND i.id=$2",[organization_id,invoice_id]);
 if(rows.length!==1)throw new BusinessError('NOT_FOUND','Invoice unavailable');
 const row=rows[0],refunded=cents(row.refunded_cents),total=cents(row.total_cents),balance=cents(row.balance_cents),net=recon.observed_succeeded_cents-refunded;
 const balanced=refunded===0?recon.balanced:recon.observed_refunded_cents===0&&Number.isSafeInteger(net)&&net>=0&&total-net===balance&&recon.discrepancies.every(x=>['OVERPAID','BALANCE_MISMATCH'].includes(x))&&row.status===(net===0?'issued':balance===0?'paid':'partially_paid');
 return {row,recon,refunded_cents:refunded,net_cents:net,balanced};
}
