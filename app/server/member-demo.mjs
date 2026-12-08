#!/usr/bin/env node
// Explicit disposable database; no actual signup, passwords or patient records.
import {startDisposablePostgres} from '../db/local-postgres-fixture.mjs';
import {createLocalMemberAuth} from '../db/local-member-auth.mjs';
import {startLocalBackend} from './local-backend.mjs';
let db,runtime;
try{
 if(process.env.OA_SYNTHETIC_BACKEND!=='1'||(process.env.HOST&&process.env.HOST!=='127.0.0.1'))throw Error('Local synthetic mode required');
 const port=Number(process.env.OA_SYNTHETIC_PORT??8789);
 if(!Number.isInteger(port)||port<0||port>65535)throw Error('Invalid local port');
 db=await startDisposablePostgres();
 runtime=await startLocalBackend({sessions:[],memberAuth:createLocalMemberAuth({db}),port});
 console.log('Orange Aesthetics demo member access: '+runtime.origin+'/portal (fake credentials only)');
 let closing=false;
 const close=async()=>{if(closing)return;closing=true;try{await runtime.close();}finally{await db.close();}};
 for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>close().then(()=>process.exit(0),()=>process.exit(1)));
}catch{if(runtime)await runtime.close().catch(()=>{});if(db)await db.close().catch(()=>{});console.error('Local member demo startup refused. Verify the disposable fixture configuration.');process.exitCode=1;}
