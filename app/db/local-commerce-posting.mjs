// Shared transaction-scoped settlement posting. Called only after verified disposable order settlement.
import {syntheticIds} from '../lib/synthetic-business-store.mjs';
import {BusinessError} from '../lib/business-api.mjs';
const org=syntheticIds.org;
const fail=(message)=>{throw new BusinessError('CONFLICT',message);};
const column=kind=>kind==='membership'?'membership_id':kind==='purchase'?'purchase_id':null;
export async function postCommerceSettlement(q,{kind,order,at}){
 const field=column(kind);
 if(!field||order?.state!=='paid'||!Number.isSafeInteger(order.amount_cents)||order.amount_cents<1)fail('Invalid verified test settlement');
 // Caller already holds the same member lock as appointment/contact creation and refund reconciliation.
 const existing=(await q('SELECT l.*,i.total_cents::text AS total FROM oa_private.fixture_commerce_invoice_links l JOIN public.oa_invoices i ON i.id=l.invoice_id AND i.organization_id=l.organization_id WHERE l.'+field+'=$1',[order.id])).rows[0];
 if(existing){if(existing.organization_id!==org||existing.member_id!==order.member_id||existing.guest_draft_id!==(order.guest_draft_id??null)||Number(existing.total)!==order.amount_cents)fail('Test invoice link mismatch');return existing.invoice_id;}
 await q("INSERT INTO public.oa_organizations(id,name) VALUES($1,'Member demo organization') ON CONFLICT(id) DO NOTHING",[org]);
 let contact;
 if(order.member_id===null){
  if(kind!=='purchase'||!order.guest_draft_id||!order.stock_managed||order.lines.some(l=>l.kind!=='retail'))fail('Invalid guest settlement');
  const draft=(await q('SELECT first_name,last_name FROM oa_private.fixture_guest_retail_drafts WHERE organization_id=$1 AND id=$2',[org,order.guest_draft_id])).rows[0];
  if(!draft)fail('Guest draft unavailable');
  // Separate unverified contact for each paid draft; never merge by unverified email.
  const row=(await q('INSERT INTO public.oa_contacts(organization_id,display_name) VALUES($1,$2) RETURNING id',[org,draft.first_name+' '+draft.last_name])).rows[0];
  contact={contact_id:row.id};
 }else{
 const account=(await q('SELECT username FROM oa_private.fixture_member_accounts WHERE id=$1',[order.member_id])).rows[0];if(!account)fail('Test account unavailable');
 contact=(await q('SELECT contact_id FROM oa_private.fixture_member_contacts WHERE organization_id=$1 AND member_id=$2',[org,order.member_id])).rows[0];
 if(!contact){
  const row=(await q('INSERT INTO public.oa_contacts(organization_id,display_name) VALUES($1,$2) RETURNING id',[org,account.username])).rows[0];
  await q('INSERT INTO oa_private.fixture_member_contacts(member_id,organization_id,contact_id) VALUES($1,$2,$3)',[order.member_id,org,row.id]);contact={contact_id:row.id};
 }
 }
 const invoice=(await q("INSERT INTO public.oa_invoices(organization_id,contact_id,status,total_cents,balance_cents,created_at) VALUES($1,$2,'paid',$3,0,$4) RETURNING id",[org,contact.contact_id,order.amount_cents,at])).rows[0];
 const payment=(await q("INSERT INTO public.oa_payments(organization_id,invoice_id,amount_cents,method,status,external_reference,created_at) VALUES($1,$2,$3,'other','succeeded',$4,$5) RETURNING id",[org,invoice.id,order.amount_cents,'fixture-commerce-'+order.id,at])).rows[0];
 await q('INSERT INTO oa_private.fixture_commerce_invoice_links(organization_id,member_id,'+field+',invoice_id,payment_id,posted_at,guest_draft_id) VALUES($1,$2,$3,$4,$5,$6,$7)',[org,order.member_id,order.id,invoice.id,payment.id,at,order.guest_draft_id??null]);
 return invoice.id;
}
export async function markCommerceFullyRefunded(q,{kind,order}){
 const field=column(kind);if(!field)fail('Invalid test refund kind');
 const link=(await q('SELECT * FROM oa_private.fixture_commerce_invoice_links WHERE '+field+'=$1',[order.id])).rows[0];
 // Legacy pre-posting fixtures may have no linked invoice; never synthesize a settlement during refund.
 if(!link)return;
 if(link.organization_id!==org||link.member_id!==order.member_id||link.guest_draft_id!==(order.guest_draft_id??null))fail('Test refund invoice scope mismatch');
 const invoice=(await q("UPDATE public.oa_invoices SET status='refunded',balance_cents=0 WHERE organization_id=$1 AND id=$2 AND status IN ('paid','refunded') AND total_cents=$3 RETURNING id",[org,link.invoice_id,order.amount_cents])).rows[0];
 const payment=(await q("UPDATE public.oa_payments SET status='refunded' WHERE organization_id=$1 AND id=$2 AND invoice_id=$3 AND amount_cents=$4 AND status IN ('succeeded','refunded') RETURNING id",[org,link.payment_id,link.invoice_id,order.amount_cents])).rows[0];
 if(!invoice||!payment)fail('Linked test settlement requires review');
}
