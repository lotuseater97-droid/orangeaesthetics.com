#!/usr/bin/env node
// Standalone loopback-only synthetic development server. No provider credentials.
import {createServer} from 'node:http';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createSyntheticBusinessStore,syntheticIds} from '../lib/synthetic-business-store.mjs';
import {createSyntheticRouter} from './backend-router.mjs';
import {createPortalAssetHandler} from './synthetic-portal-assets.mjs';
export async function startLocalBackend({sessions,port=0,now,memberAuth=null}={}){
 if(!Number.isInteger(port)||port<0||port>65535)throw TypeError('Invalid local port');
 const store=createSyntheticBusinessStore(),handle=createSyntheticRouter({store,sessions,now,memberAuth});
 const portal=await createPortalAssetHandler({memberPreview:!!memberAuth});
 let origin;
 const server=createServer({requestTimeout:8000,headersTimeout:4000,keepAliveTimeout:1000,maxHeaderSize:8192},async(req,res)=>{
  try{
   const result=portal(req,origin)??await handle(req,origin);
   res.writeHead(result.status,result.headers);res.end(result.body);
  }catch{if(!res.headersSent)res.writeHead(503,{'cache-control':'no-store','content-type':'application/json'});res.end('{"synthetic":true,"error":"INTERNAL"}');}
 });
 server.maxRequestsPerSocket=100;
 await new Promise((done,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',()=>{server.off('error',reject);done();});});
 origin='http://127.0.0.1:'+server.address().port;
 return Object.freeze({origin,close:()=>new Promise((done,reject)=>server.close(e=>e?reject(e):done()))});
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  if(process.env.OA_SYNTHETIC_BACKEND!=='1')throw Error('Explicit synthetic development mode required');
  if(['DATABASE_URL','STRIPE_SECRET_KEY','STRIPE_TEST_SECRET_KEY','STRIPE_WEBHOOK_SECRET','NEON_DEV_DATABASE_URL','OIDC_ISSUER','OIDC_AUDIENCE','OIDC_JWKS_URL','STRIPE_PUBLISHABLE_KEY','SESSION_SECRET'].some(k=>process.env[k])||process.env.STRIPE_LIVEMODE==='true')throw Error('Remove provider credentials before starting synthetic runtime');
  if(process.env.HOST&&process.env.HOST!=='127.0.0.1')throw Error('Synthetic runtime requires loopback host');
  const token=process.env.OA_SYNTHETIC_OWNER_TOKEN,rawPort=process.env.OA_SYNTHETIC_PORT??'8789';
  if(!/^\d+$/.test(rawPort))throw Error('Invalid port');
  const runtime=await startLocalBackend({port:Number(rawPort),sessions:[{token,user_id:syntheticIds.owner,organization_id:syntheticIds.org,active:true,mfaVerified:true,expiresAt:Date.now()+60*60*1000}]});
  console.log('Orange Aesthetics synthetic portal: '+runtime.origin+'/portal (loopback only; no real data)');
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>runtime.close().then(()=>process.exit(0),()=>process.exit(1)));
 }catch(e){console.error('Synthetic runtime startup refused; check local-only mode, token and port.');process.exitCode=1;}
}
