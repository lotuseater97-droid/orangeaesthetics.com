// Canonical guest draft contact and preference review. No order, merchant or message.
import {createPostgresTransactionRunner} from './postgres-transaction-runner.mjs';
import {BusinessError} from './business-api.mjs';
import {validateGuestRetail,guestSearchArgs,guestDisclosureVersion,guestProofHash} from './guest-retail-policy.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,message)=>{throw new BusinessError(code,message);};
export function createHostedGuestRetail({pool,organizationId:org,now=Date.now,allowSyntheticGuestOrders=false}={}){
 if(typeof allowSyntheticGuestOrders!=='boolean')throw TypeError('Explicit guest order review flag required');
 if(!uuid.test(org??'')||typeof now!=='function')throw TypeError('Scoped guest review configuration required');
 const run=createPostgresTransactionRunner({pool}),attempts=[];
 async function lock(q){await q('SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))',['oa-hosted-guest-retail:'+org]);}
 async function owner(q,actor){
  if(actor?.active!==true||actor.role!=='owner'||actor.mfaVerified!==true||actor.organization_id!==org||!uuid.test(actor.user_id??''))fail('FORBIDDEN','Verified owner required');
  if(!(await q("SELECT user_id FROM oa_private.callback_staff_directory WHERE organization_id=$1 AND user_id=$2 AND role='owner'",[org,actor.user_id])).rows.length)fail('FORBIDDEN','Owner access changed');
 }
 const project=r=>({id:r.id,subtotal_cents:r.subtotal_cents,status:'draft_only',account_created:false,payment:'disabled',email_verified:false,marketing_eligible:false,identity_merged:false});
 async function capture(payload){
  const d=validateGuestRetail(payload),proof=guestProofHash(payload.checkout_token),at=now();
  while(attempts.length&&attempts[0]<=at-60000)attempts.shift();
  if(attempts.length>=60)fail('RATE_LIMIT','Wait before another demo submission');attempts.push(at);
  const stamp=new Date(at).toISOString();
  return run(async({query:q})=>{
   await lock(q);
   const prior=(await q('SELECT id,subtotal_cents,request_hash,proof_hash FROM oa_private.guest_retail_drafts WHERE organization_id=$1 AND request_id=$2',[org,d.request_id])).rows[0];
   if(prior){if(prior.request_hash!==d.hash||prior.proof_hash!==proof)fail('CONFLICT','Request already used; review checkout');return project(prior);}
   if((await q('SELECT id FROM oa_private.guest_retail_drafts WHERE organization_id=$1 AND proof_hash=$2',[org,proof])).rows.length)fail('CONFLICT','Use a new private draft code');
   const contact=(await q('INSERT INTO public.oa_contacts(organization_id,display_name,email) VALUES($1,$2,$3) RETURNING id',[org,d.first_name+' '+d.last_name,d.email])).rows[0];
   const row=(await q('INSERT INTO oa_private.guest_retail_drafts(organization_id,contact_id,request_id,request_hash,proof_hash,first_name,last_name,email,items,subtotal_cents,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11) RETURNING id,subtotal_cents',[org,contact.id,d.request_id,d.hash,proof,d.first_name,d.last_name,d.email,JSON.stringify(d.items),d.subtotal,stamp])).rows[0];
   await q('INSERT INTO oa_private.guest_retail_preferences(organization_id,draft_id,requested,disclosure_version,recorded_at) VALUES($1,$2,$3,$4,$5)',[org,row.id,d.email_marketing,guestDisclosureVersion,stamp]);
   return project(row);
  });
 }
 async function list(actor,{search='',offset='0'}={}){
  if(typeof offset==='string'){if(!/^\d{1,6}$/.test(offset))fail('VALIDATION','Invalid guest search offset');offset=Number(offset);}
  ({search,offset}=guestSearchArgs({search,offset}));
  return run(async({query:q})=>{
   await owner(q,actor);
   const {rows}=await q(`SELECT d.id,d.contact_id,d.first_name,d.last_name,d.email,d.subtotal_cents,d.created_at,p.requested,p.disclosure_version,p.recorded_at,
    (s.email IS NOT NULL) AS suppressed,l.member_id,l.linked_at
    ${allowSyntheticGuestOrders?",o.evidence_id,o.invoice_id,o.current_invoice_status,o.current_balance_cents,o.recorded_at AS purchase_recorded_at,o.claimable,COALESCE((SELECT jsonb_agg(to_jsonb(v) ORDER BY v.created_at DESC,v.invoice_id) FROM (SELECT c.invoice_id,c.total_cents,c.created_at FROM oa_private.guest_order_invoice_candidates c WHERE c.organization_id=d.organization_id AND c.draft_id=d.id ORDER BY c.created_at DESC,c.invoice_id LIMIT 20) v),'[]'::jsonb) AS invoice_candidates":""}
    FROM oa_private.guest_retail_drafts d JOIN oa_private.guest_retail_preferences p ON p.organization_id=d.organization_id AND p.draft_id=d.id
    LEFT JOIN oa_private.guest_retail_suppressions s ON s.organization_id=d.organization_id AND s.email=d.email
    LEFT JOIN oa_private.guest_retail_links l ON l.organization_id=d.organization_id AND l.draft_id=d.id
    ${allowSyntheticGuestOrders?'LEFT JOIN oa_private.guest_order_review o ON o.organization_id=d.organization_id AND o.draft_id=d.id':''}
    WHERE d.organization_id=$1 AND ($2='' OR strpos(lower(d.email),$2)>0 OR strpos(lower(d.first_name||' '||d.last_name),$2)>0 OR strpos(d.id::text,$2)>0 OR strpos(d.contact_id::text,$2)>0)
    ORDER BY d.created_at DESC,d.id LIMIT 101 OFFSET $3`,[org,search,offset]);
   return {records:rows.slice(0,100).map(r=>({id:r.id,contact_id:r.contact_id,first_name:r.first_name,last_name:r.last_name,email:r.email,reference_subtotal_cents:r.subtotal_cents,created_at:r.created_at.toISOString(),source:'guest_retail_checkout',status:r.evidence_id?'paid_at_review':'draft_only',order_id:null,invoice_id:r.invoice_id??null,purchase_evidence_id:r.evidence_id??null,purchase_recorded_at:r.purchase_recorded_at??null,current_invoice_status:r.current_invoice_status??null,current_balance_cents:r.current_balance_cents===undefined||r.current_balance_cents===null?null:Number(r.current_balance_cents),invoice_candidates:r.invoice_candidates??[],email_verified:false,email_preference:r.suppressed?'suppressed':r.requested?'requested_pending_verification':'not_requested',requested:r.requested,disclosure_version:r.disclosure_version,preference_recorded_at:r.recorded_at.toISOString(),account_linked:r.member_id!==null,marketing_eligible:false})),eligible_recipients:0,delivery:'disabled',purchase_review_enabled:allowSyntheticGuestOrders,limit:100,complete:rows.length<=100,search,offset,next_offset:rows.length>100?offset+100:null};
  });
 }
 async function suppress(actor,{draft_id}={}){
  if(!uuid.test(draft_id??''))fail('VALIDATION','Draft required');
  return run(async({query:q})=>{
   await lock(q);await owner(q,actor);
   const row=(await q('SELECT email FROM oa_private.guest_retail_drafts WHERE organization_id=$1 AND id=$2',[org,draft_id])).rows[0];
   if(!row)fail('NOT_FOUND','Guest contact unavailable');
   await q('INSERT INTO oa_private.guest_retail_suppressions(organization_id,email,recorded_by,recorded_at) VALUES($1,$2,$3,$4) ON CONFLICT(organization_id,email) DO NOTHING',[org,row.email,actor.user_id,new Date(now()).toISOString()]);
   return {status:'suppressed',delivery:'disabled'};
  });
 }
 return Object.freeze({capture,list,suppress});
}
