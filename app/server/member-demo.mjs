#!/usr/bin/env node
// Explicit disposable database; no actual signup, passwords or patient records.
import {randomBytes} from 'node:crypto';
import {startDisposablePostgres} from '../db/local-postgres-fixture.mjs';
import {createLocalMemberAuth} from '../db/local-member-auth.mjs';
import {startLocalBackend} from './local-backend.mjs';
import {syntheticIds} from '../lib/synthetic-business-store.mjs';
let db,runtime;
try{
 if(process.env.OA_SYNTHETIC_BACKEND!=='1'||(process.env.HOST&&process.env.HOST!=='127.0.0.1'))throw Error('Local synthetic mode required');
 const port=Number(process.env.OA_SYNTHETIC_PORT??8789);
 if(!Number.isInteger(port)||port<0||port>65535)throw Error('Invalid local port');
 db=await startDisposablePostgres();
 const simulate=process.env.OA_DEMO_CHECKOUT_SIMULATION==='1';
 const retail=process.env.OA_DEMO_RETAIL_OPERATIONS==='1';if(retail&&!simulate)throw Error('Retail operations require checkout simulation');
 const memberAuth=createLocalMemberAuth({db,enableExpenseOperationsForTests:process.env.OA_DEMO_EXPENSE_OPERATIONS==='1',enableStaffTimekeepingForTests:process.env.OA_DEMO_STAFF_TIMEKEEPING==='1',...(simulate?{membershipTestSecret:'fixture_'+randomBytes(32).toString('hex'),enableCheckoutSimulationForTests:true,enableRetailOperationsForTests:retail}:{})});
 if(process.env.OA_DEMO_STATION_TOKEN)await memberAuth.checkin.provisionStation(process.env.OA_DEMO_STATION_TOKEN);
 const sessions=[];
 if(process.env.OA_SYNTHETIC_OWNER_TOKEN)sessions.push({token:process.env.OA_SYNTHETIC_OWNER_TOKEN,user_id:syntheticIds.owner,organization_id:syntheticIds.org,active:true,mfaVerified:true,expiresAt:Date.now()+8*60*60*1000});
 runtime=await startLocalBackend({sessions,memberAuth,port});
 console.log('Orange Aesthetics demo member access: '+runtime.origin+'/portal (fake credentials only)');
 let closing=false;
 const close=async()=>{if(closing)return;closing=true;try{await runtime.close();}finally{await db.close();}};
 for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>close().then(()=>process.exit(0),()=>process.exit(1)));
}catch{if(runtime)await runtime.close().catch(()=>{});if(db)await db.close().catch(()=>{});console.error('Local member demo startup refused. Verify the disposable fixture configuration.');process.exitCode=1;}
