#!/usr/bin/env node
// Explicit disposable database; no actual signup, passwords or patient records.
import {randomBytes} from 'node:crypto';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {startDisposablePostgres,requireDisposableConfig} from '../db/local-postgres-fixture.mjs';
import {createLocalMemberAuth} from '../db/local-member-auth.mjs';
import {startLocalBackend} from './local-backend.mjs';
import {syntheticIds} from '../lib/synthetic-business-store.mjs';

const workforce=[
 ['OA_SYNTHETIC_OWNER_TOKEN',syntheticIds.owner],
 ['OA_SYNTHETIC_MANAGER_TOKEN',syntheticIds.manager],
 ['OA_SYNTHETIC_CLINICIAN_TOKEN',syntheticIds.clinician],
 ['OA_SYNTHETIC_MA_TOKEN',syntheticIds.ma]
];
const tokenPattern=/^[A-Za-z0-9_-]{43,128}$/;

// Each token is a separate, locally generated fixture credential, not real MFA.
export function createMemberDemoSessions(env=process.env,now=Date.now()){
 const rehearsal=env.OA_DEMO_WORKFORCE_REHEARSAL==='1';
 if(env.OA_DEMO_WORKFORCE_REHEARSAL&&!['0','1'].includes(env.OA_DEMO_WORKFORCE_REHEARSAL))throw Error('Invalid workforce rehearsal flag');
 if(!rehearsal&&workforce.slice(1).some(([key])=>env[key]))throw Error('Explicit workforce rehearsal required');
 const selected=rehearsal?workforce:workforce.slice(0,1).filter(([key])=>env[key]);
 const tokens=selected.map(([key])=>env[key]);
 if(tokens.some(token=>typeof token!=='string'||!tokenPattern.test(token))||new Set(tokens).size!==tokens.length||
    (env.OA_DEMO_STATION_TOKEN&&tokens.includes(env.OA_DEMO_STATION_TOKEN)))throw Error('Distinct valid fixture tokens required');
 return selected.map(([key,user_id])=>({token:env[key],user_id,organization_id:syntheticIds.org,active:true,mfaVerified:true,expiresAt:now+8*60*60*1000}));
}

export async function startMemberDemo({env=process.env}={}){
 let db,runtime,closing;
 const close=()=>closing??=(async()=>{try{if(runtime)await runtime.close();}finally{if(db)await db.close();}})();
 try{
  if(env.OA_SYNTHETIC_BACKEND!=='1'||(env.HOST&&env.HOST!=='127.0.0.1'))throw Error('Local synthetic mode required');
  requireDisposableConfig(env);
  const rawPort=env.OA_SYNTHETIC_PORT??'8789',port=Number(rawPort);
  if(!/^\d+$/.test(rawPort)||!Number.isInteger(port)||port<0||port>65535)throw Error('Invalid local port');
  const sessions=createMemberDemoSessions(env);
  const simulate=env.OA_DEMO_CHECKOUT_SIMULATION==='1';
  const retail=env.OA_DEMO_RETAIL_OPERATIONS==='1';
  if(retail&&!simulate)throw Error('Retail operations require checkout simulation');
  db=await startDisposablePostgres({env});
  const memberAuth=createLocalMemberAuth({db,enableExpenseOperationsForTests:env.OA_DEMO_EXPENSE_OPERATIONS==='1',enableStaffTimekeepingForTests:env.OA_DEMO_STAFF_TIMEKEEPING==='1',...(simulate?{membershipTestSecret:'fixture_'+randomBytes(32).toString('hex'),enableCheckoutSimulationForTests:true,enableRetailOperationsForTests:retail}:{})});
  if(env.OA_DEMO_STATION_TOKEN)await memberAuth.checkin.provisionStation(env.OA_DEMO_STATION_TOKEN);
  runtime=await startLocalBackend({sessions,memberAuth,port});
  return Object.freeze({origin:runtime.origin,close});
 }catch(error){try{await close();}catch(cleanup){throw new AggregateError([error,cleanup],'Member demo startup and cleanup failed');}throw error;}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const runtime=await startMemberDemo();
  console.log('Orange Aesthetics demo member access: '+runtime.origin+'/portal (fake credentials only)');
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>runtime.close().then(()=>process.exit(0),()=>process.exit(1)));
 }catch{console.error('Local member demo startup refused. Verify the disposable fixture configuration.');process.exitCode=1;}
}
