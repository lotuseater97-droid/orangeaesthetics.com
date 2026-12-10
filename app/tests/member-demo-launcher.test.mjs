import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {createMemberDemoSessions,startMemberDemo} from '../server/member-demo.mjs';
import {syntheticIds as i} from '../lib/synthetic-business-store.mjs';

const keys=['OA_SYNTHETIC_OWNER_TOKEN','OA_SYNTHETIC_MANAGER_TOKEN','OA_SYNTHETIC_CLINICIAN_TOKEN','OA_SYNTHETIC_MA_TOKEN'];
const token=()=>randomBytes(32).toString('base64url');
const env=()=>({OA_DEMO_WORKFORCE_REHEARSAL:'1',...Object.fromEntries(keys.map(key=>[key,token()]))});
test('standalone member demo preserves member-only and owner-only defaults',()=>{
 assert.deepEqual(createMemberDemoSessions({}),[]);
 const sessions=createMemberDemoSessions({OA_SYNTHETIC_OWNER_TOKEN:token()},1000);
 assert.equal(sessions.length,1);assert.equal(sessions[0].user_id,i.owner);
 assert.equal(sessions[0].expiresAt,1000+8*60*60*1000);
});
test('explicit workforce rehearsal maps distinct fixture tokens to fixed organization and identities',()=>{
 const config=env(),sessions=createMemberDemoSessions(config,1000);
 assert.deepEqual(sessions.map(s=>s.user_id),[i.owner,i.manager,i.clinician,i.ma]);
 assert.deepEqual(sessions.map(s=>s.token),keys.map(k=>config[k]));
 assert.ok(sessions.every(s=>s.organization_id===i.org&&s.mfaVerified===true&&s.active===true));
});
test('standalone workforce rehearsal rejects missing, duplicated, malformed and unapproved tokens',()=>{
 for(const override of [{OA_DEMO_WORKFORCE_REHEARSAL:'0'},{OA_DEMO_WORKFORCE_REHEARSAL:'yes'},{OA_SYNTHETIC_MA_TOKEN:undefined},{OA_SYNTHETIC_MANAGER_TOKEN:'weak'}]){
  assert.throws(()=>createMemberDemoSessions({...env(),...override}));
 }
 const config=env();
 assert.throws(()=>createMemberDemoSessions({...config,OA_SYNTHETIC_MA_TOKEN:config.OA_SYNTHETIC_OWNER_TOKEN}));
 assert.throws(()=>createMemberDemoSessions({...config,OA_DEMO_STATION_TOKEN:config.OA_SYNTHETIC_OWNER_TOKEN}));
});
test('invalid mode, hosted credentials, non-loopback and incomplete rehearsal fail before fixture connection',async()=>{
 const config={...env(),OA_SYNTHETIC_BACKEND:'1',OA_DISPOSABLE_POSTGRES:'1'};
 for(const override of [{OA_SYNTHETIC_BACKEND:'0'},{HOST:'0.0.0.0'},{DATABASE_URL:'postgresql://example.invalid/fixture'},{OA_SYNTHETIC_MA_TOKEN:undefined},{OA_SYNTHETIC_PORT:''},{OA_DEMO_RETAIL_OPERATIONS:'1'}]){
  await assert.rejects(()=>startMemberDemo({env:{...config,...override}}));
 }
});
