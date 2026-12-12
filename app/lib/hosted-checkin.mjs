// Unpublished hosted administrative check-in; no external calls or clinical authority.
import {issueOpaqueToken,isWellFormedToken,hashToken,credentialValid} from './qr-token.mjs';
import {canResolveQr} from './checkin-policy.mjs';
import {encodeCheckinQr} from './local-checkin-qr.mjs';
import {createPostgresTransactionRunner} from './postgres-transaction-runner.mjs';
import {BusinessError} from './business-api.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const fail=(code,message)=>{throw new BusinessError(code,message);};
const unavailable=()=>fail('NOT_FOUND','Check-in credential unavailable; request a new code');
const date=d=>d instanceof Date?d.toISOString():d;
const safeScan=row=>({id:row.id,username:row.username,scanned_at:date(row.scanned_at),status:'scanned',identity_verified:false,eligibility_verified:false,clinical_clearance:'not_granted',redemption:'disabled'});
export function createHostedCheckin(config={}){
 const pool=config.pool,org=config.organizationId,now=config.now===undefined?Date.now:config.now;
 if(typeof org!=='string'||!uuid.test(org))throw TypeError('Valid QR clinic UUID required');
 if(typeof pool?.query!=='function')throw TypeError('Dedicated QR database query function required');
 if(typeof pool?.connect!=='function')throw TypeError('Dedicated QR database transaction connection required');
 if(typeof now!=='function')throw TypeError('QR server clock function required');
 const run=createPostgresTransactionRunner({pool}),attempts=[];
 function limit(){const at=now();while(attempts.length&&attempts[0]<=at-60000)attempts.shift();if(attempts.length>=120)fail('RATE_LIMIT','Too many check-in attempts');attempts.push(at);}
 function staff(actor){
  if(actor?.organization_id!==org||actor.active!==true||actor.mfaVerified!==true||!uuid.test(actor.user_id??'')||!['owner','manager','clinician','ma','receptionist'].includes(actor.role))fail('FORBIDDEN','Verified staff required');
  return actor.user_id;
 }
 function member(actor){
  if(actor?.organization_id!==org||actor.active!==true||actor.hostedMember!==true||actor.role!=='member'||!uuid.test(actor.user_id??'')||!Buffer.isBuffer(actor.sessionHash)||actor.sessionHash.length!==32||!Number.isSafeInteger(actor.sessionExpiresAt))fail('UNAUTHENTICATED','Active member session required');
  return actor.user_id;
 }
 async function lock(q,id){await q('SELECT pg_advisory_xact_lock(hashtextextended($1::text,0))',['oa-hosted-checkin:'+org+':'+id]);}
 async function session(q,id,hash,at){
  return (await q("SELECT s.expires_at,m.display_name AS username FROM oa_private.checkin_sessions s JOIN oa_private.callback_member_directory m ON m.organization_id=s.organization_id AND m.member_id=s.member_id WHERE s.organization_id=$1 AND s.member_id=$2 AND s.session_hash=$3 AND s.revoked_at IS NULL AND s.issued_at<=$4 AND s.expires_at>$4 AND m.active AND m.status='active'",[org,id,hash,new Date(at)])).rows[0];
 }
 async function verifyStaff(q,id){
  if(!(await q('SELECT user_id FROM oa_private.callback_staff_directory WHERE organization_id=$1 AND user_id=$2',[org,id])).rows.length)fail('FORBIDDEN','Staff access changed');
 }
 async function issue(actor){
  const id=member(actor);limit();
  return run(async({query:q})=>{
   await lock(q,id);const at=now(),active=await session(q,id,actor.sessionHash,at);
   if(!active||actor.sessionExpiresAt<=at)fail('UNAUTHENTICATED','Active member session required');
   const issued_at=new Date(at).toISOString(),expires_at=new Date(Math.min(at+60000,Date.parse(date(active.expires_at)),actor.sessionExpiresAt)).toISOString();
   const count=(await q('SELECT count(*)::int AS n FROM oa_private.checkin_credentials WHERE organization_id=$1 AND member_id=$2 AND issued_at>$3',[org,id,new Date(at-60000)])).rows[0].n;
   if(count>=10)fail('RATE_LIMIT','Too many new check-in codes');
   await q('UPDATE oa_private.checkin_credentials SET revoked_at=$3 WHERE organization_id=$1 AND member_id=$2 AND revoked_at IS NULL AND consumed_at IS NULL',[org,id,issued_at]);
   const token=issueOpaqueToken(),qr_matrix=encodeCheckinQr(token);
   await q('INSERT INTO oa_private.checkin_credentials(organization_id,member_id,token_hash,session_hash,issued_at,expires_at) VALUES($1,$2,$3,$4,$5,$6)',[org,id,hashToken(token),actor.sessionHash,issued_at,expires_at]);
   return {token,qr_matrix,issued_at,expires_at,identity_verified:false,clinical_clearance:'not_granted'};
  });
 }
 async function scan(actor,{token}){
  const staffId=staff(actor);limit();if(!isWellFormedToken(token))fail('VALIDATION','Invalid check-in code');
  const digest=hashToken(token);
  return run(async({query:q})=>{
   await verifyStaff(q,staffId);
   const target=(await q('SELECT member_id FROM oa_private.checkin_credentials WHERE organization_id=$1 AND token_hash=$2',[org,digest])).rows[0];if(!target)unavailable();
   await lock(q,target.member_id);await verifyStaff(q,staffId);
   const row=(await q('SELECT id,member_id,session_hash,issued_at,expires_at,revoked_at,consumed_at FROM oa_private.checkin_credentials WHERE organization_id=$1 AND token_hash=$2 AND member_id=$3 FOR UPDATE',[org,digest,target.member_id])).rows[0],at=now();
   if(!row)unavailable();
   const active=await session(q,row.member_id,row.session_hash,at);
   if(!active||!credentialValid({issuedAt:date(row.issued_at),expiresAt:date(row.expires_at),revokedAt:row.revoked_at,consumedAt:row.consumed_at,now:new Date(at).toISOString()})||!canResolveQr({expired:Date.parse(date(row.expires_at))<=at,revoked:row.revoked_at!==null,used:row.consumed_at!==null,authenticatedStaff:true}))unavailable();
   const stamp=new Date(at).toISOString();
   const changed=await q('UPDATE oa_private.checkin_credentials SET consumed_at=$3 WHERE organization_id=$1 AND id=$2 AND consumed_at IS NULL AND revoked_at IS NULL',[org,row.id,stamp]);
   if(changed.rowCount!==1)unavailable();
   const inserted=(await q('INSERT INTO oa_private.checkin_scans(organization_id,member_id,credential_id,scanned_by,scanned_at) VALUES($1,$2,$3,$4,$5) RETURNING id,scanned_at',[org,row.member_id,row.id,staffId,stamp])).rows[0];
   return safeScan({...inserted,username:active.username});
  });
 }
 async function list(actor){
  const id=staff(actor);
  const rows=(await pool.query('SELECT s.id,s.scanned_at,m.display_name AS username FROM oa_private.checkin_scans s JOIN oa_private.callback_member_directory m ON m.organization_id=s.organization_id AND m.member_id=s.member_id WHERE s.organization_id=$1 AND s.scanned_by=$2 ORDER BY s.scanned_at DESC,s.id LIMIT 50',[org,id])).rows;
  return {records:rows.map(safeScan),station_arrivals:[],limit:50,complete:false};
 }
 return Object.freeze({issue,scan,list});
}
