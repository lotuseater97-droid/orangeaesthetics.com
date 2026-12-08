// Disposable-only credential issuance and staff scan. Scanning is NOT identity verification.
import {createHash} from 'node:crypto';
import {isDisposablePostgres} from './local-postgres-fixture.mjs';
import {issueOpaqueToken,isWellFormedToken,hashToken,credentialValid} from '../lib/qr-token.mjs';
import {canResolveQr} from '../lib/checkin-policy.mjs';
import {encodeCheckinQr} from '../lib/local-checkin-qr.mjs';
import {createPostgresTransactionRunner} from '../lib/postgres-transaction-runner.mjs';
import {BusinessError} from '../lib/business-api.mjs';
import {syntheticIds} from '../lib/synthetic-business-store.mjs';
const org=syntheticIds.org;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const stationPattern=/^oas1_[A-Za-z0-9_-]{43}$/;
const stationDigest=token=>createHash('sha256').update(token).digest('hex');
const stationUnavailable=()=>fail('UNAUTHENTICATED','Station authorization unavailable');
const staffRoles=new Set(['owner','manager','clinician','ma']);
const fail=(code,message)=>{throw new BusinessError(code,message);};
const unavailable=()=>fail('NOT_FOUND','Check-in credential unavailable; request a new code');
const date=d=>d instanceof Date?d.toISOString():d;
function memberScope(actor){
 if(actor?.role!=='member'||actor.localMember!==true||actor.organization_id!==org||!uuid.test(actor.user_id??'')||!Buffer.isBuffer(actor.sessionHash)||actor.sessionHash.length!==32)fail('FORBIDDEN','Verified demo member required');
 return actor.user_id;
}
function staffScope(actor){
 if(!staffRoles.has(actor?.role)||actor.mfaVerified!==true||actor.active!==true||actor.organization_id!==org||!uuid.test(actor.user_id??''))fail('FORBIDDEN','Verified demo staff required');
 return actor.user_id;
}
function safeScan(row){
 return {id:row.id,username:row.username,scanned_at:date(row.scanned_at),status:'scanned',identity_verified:false,eligibility_verified:false,clinical_clearance:'not_granted',redemption:'disabled'};
}
export function createLocalMemberCheckin({db,now=()=>Date.now()}={}){
 if(!isDisposablePostgres(db)||typeof now!=='function')throw TypeError('Verified disposable fixture required');
 const run=createPostgresTransactionRunner({pool:db.pool}),attempts=[];
 function limit(){
  const at=now();
  while(attempts.length&&attempts[0]<=at-60000)attempts.shift();
  if(attempts.length>=120)fail('RATE_LIMIT','Too many demo check-in attempts');
  attempts.push(at);
 }
 // Consistent account -> session -> credential lock ordering for both issuance and scan.
 async function lockAccount(q,member){
  return (await q('SELECT id,username FROM oa_private.fixture_member_accounts WHERE id=$1 FOR NO KEY UPDATE',[member])).rows[0];
 }
 async function lockSession(q,member){
  return (await q('SELECT token_hash,expires_at FROM oa_private.fixture_member_sessions WHERE member_id=$1 FOR SHARE',[member])).rows[0];
 }
 const active=(session,at,hash)=>session&&Buffer.isBuffer(hash)&&session.token_hash.equals(hash)&&Date.parse(date(session.expires_at))>at;
 async function issue(actor){
  const member=memberScope(actor);limit();
  return run(async({query:q})=>{
   if(!(await lockAccount(q,member)))fail('UNAUTHENTICATED','Demo account unavailable');
   const session=await lockSession(q,member),at=now();
   if(!active(session,at,actor.sessionHash))fail('UNAUTHENTICATED','Demo session unavailable');
   const issuedAt=new Date(at).toISOString(),expiresAt=new Date(Math.min(at+60000,Date.parse(date(session.expires_at)))).toISOString();
   const count=(await q('SELECT count(*)::int AS n FROM oa_private.fixture_checkin_credentials WHERE organization_id=$1 AND member_id=$2 AND issued_at>$3',[org,member,new Date(at-60000).toISOString()])).rows[0].n;
   if(count>=10)fail('RATE_LIMIT','Too many new check-in codes');
   await q('UPDATE oa_private.fixture_checkin_credentials SET revoked_at=$3 WHERE organization_id=$1 AND member_id=$2 AND revoked_at IS NULL AND consumed_at IS NULL',[org,member,issuedAt]);
   const token=issueOpaqueToken(),qr_matrix=encodeCheckinQr(token);
   await q('INSERT INTO oa_private.fixture_checkin_credentials(organization_id,member_id,token_hash,session_hash,issued_at,expires_at) VALUES($1,$2,$3,$4,$5,$6)',[org,member,hashToken(token),actor.sessionHash,issuedAt,expiresAt]);
   return {token,qr_matrix,issued_at:issuedAt,expires_at:expiresAt,identity_verified:false,clinical_clearance:'not_granted'};
  });
 }
 // Local operator only, no HTTP provisioning or revocation route.
 async function provisionStation(token){
  if(typeof token!=='string'||!stationPattern.test(token))fail('VALIDATION','Invalid demo station credential');
  const at=now(),created=new Date(at).toISOString(),expires=new Date(at+8*60*60*1000).toISOString();
  const row=(await db.query('INSERT INTO oa_private.fixture_checkin_stations(organization_id,token_hash,created_at,expires_at) VALUES($1,$2,$3,$4) RETURNING id,expires_at',[org,stationDigest(token),created,expires])).rows[0];
  return {id:row.id,expires_at:date(row.expires_at)};
 }
 async function revokeStation(id){
  if(!uuid.test(id??''))fail('VALIDATION','Invalid station');
  await db.query('UPDATE oa_private.fixture_checkin_stations SET revoked_at=$3 WHERE organization_id=$1 AND id=$2 AND revoked_at IS NULL',[org,id,new Date(now()).toISOString()]);
 }
 async function consume({staff,stationToken,token}){
  limit();
  if(!isWellFormedToken(token))fail('VALIDATION','Invalid check-in code');
  const digest=hashToken(token);
  return run(async({query:q})=>{
   let stationId=null;
   if(stationToken!==undefined){
    const station=(await q('SELECT id,expires_at,revoked_at FROM oa_private.fixture_checkin_stations WHERE organization_id=$1 AND token_hash=$2 FOR UPDATE',[org,stationDigest(stationToken)])).rows[0];
    if(!station||station.revoked_at!==null||Date.parse(date(station.expires_at))<=now())stationUnavailable();
    stationId=station.id;
   }
   const target=(await q('SELECT member_id FROM oa_private.fixture_checkin_credentials WHERE organization_id=$1 AND token_hash=$2',[org,digest])).rows[0];
   if(!target)unavailable();
   const account=await lockAccount(q,target.member_id);
   if(!account)unavailable();
   const session=await lockSession(q,account.id);
   const row=(await q('SELECT id,member_id,session_hash,issued_at,expires_at,revoked_at,consumed_at FROM oa_private.fixture_checkin_credentials WHERE organization_id=$1 AND token_hash=$2 AND member_id=$3 FOR UPDATE',[org,digest,account.id])).rows[0],at=now();
   if(!row||!active(session,at,row.session_hash)||!credentialValid({issuedAt:date(row.issued_at),expiresAt:date(row.expires_at),revokedAt:row.revoked_at,consumedAt:row.consumed_at,now:new Date(at).toISOString()})||!canResolveQr({expired:Date.parse(date(row.expires_at))<=at,revoked:row.revoked_at!==null,used:row.consumed_at!==null,authenticatedStaff:true}))unavailable();
   const stamped=new Date(at).toISOString();
   const changed=await q('UPDATE oa_private.fixture_checkin_credentials SET consumed_at=$3 WHERE organization_id=$1 AND id=$2 AND consumed_at IS NULL AND revoked_at IS NULL',[org,row.id,stamped]);
   if(changed.rowCount!==1)unavailable();
   const inserted=(await q('INSERT INTO oa_private.fixture_checkin_scans(organization_id,member_id,credential_id,scanned_by,scanned_at,station_id) VALUES($1,$2,$3,$4,$5,$6) RETURNING id,scanned_at',[org,account.id,row.id,stationId??staff,stamped,stationId])).rows[0];
   return stationId?{status:'recorded',identity_verified:false,eligibility_verified:false,clinical_clearance:'not_granted',redemption:'disabled'}:safeScan({...inserted,username:account.username});
  });
 }
 async function scan(actor,{token}){return consume({staff:staffScope(actor),token});}
 async function scanStation(stationToken,{token}){
  if(typeof stationToken!=='string'||!stationPattern.test(stationToken))stationUnavailable();
  return consume({stationToken,token});
 }
 async function list(actor){
  const staff=staffScope(actor);
  const {rows}=await db.query('SELECT s.id,s.scanned_at,a.username FROM oa_private.fixture_checkin_scans s JOIN oa_private.fixture_member_accounts a ON a.id=s.member_id WHERE s.organization_id=$1 AND s.scanned_by=$2 AND s.station_id IS NULL ORDER BY s.scanned_at DESC,s.id LIMIT 50',[org,staff]);
  const stationRows=(await db.query('SELECT s.id,s.scanned_at,a.username FROM oa_private.fixture_checkin_scans s JOIN oa_private.fixture_member_accounts a ON a.id=s.member_id WHERE s.organization_id=$1 AND s.station_id IS NOT NULL ORDER BY s.scanned_at DESC,s.id LIMIT 50',[org])).rows;
  return {records:rows.map(safeScan),station_arrivals:stationRows.map(safeScan),limit:50,complete:false};
 }
 return Object.freeze({issue,scan,list,provisionStation,revokeStation,scanStation});
}
