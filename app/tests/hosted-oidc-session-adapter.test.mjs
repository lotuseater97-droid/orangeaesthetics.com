import assert from 'node:assert/strict';
import test from 'node:test';
import {randomBytes,createHash} from 'node:crypto';
import {createHostedOidcSessionAdapter,createSyntheticOidcSessionAdapter} from '../server/hosted-oidc-session-adapter.mjs';
const origin='https://preview.example.invalid',issuer='https://identity.example.invalid';
const config=()=>({mode:'synthetic_protocol_rehearsal',pool:{query:async()=>({rows:[]})},origin,issuer,jwksUrl:issuer+'/keys',authorizationEndpoint:issuer+'/authorize',tokenEndpoint:issuer+'/token',clientId:'fictional-client',clientSecret:randomBytes(32).toString('base64url'),workforceAudience:'fictional-workforce',memberAudience:'fictional-member',encryptionKey:randomBytes(32)});
const dependencies={keySet:async()=>{throw Error('Not a real key');},fetchToken:async()=>{throw Error('No network');}};
test('OIDC review adapter rejects ambiguous endpoints and unsafe configurations',()=>{
 for(const patch of [{origin:'https://portal.orangeaesthetics.com'},{origin:'http://preview.example.invalid'},{origin:origin+'/'},{jwksUrl:'https://foreign.example.invalid/keys'},{tokenEndpoint:issuer+'/keys'},{authorizationEndpoint:issuer+'/authorize?redirect=bad'},{workforceAudience:'fictional-member'},{clientId:'fictional-member'},{idleSeconds:1801},{encryptionKey:Buffer.alloc(31)},{mode:'review_candidate'}])assert.throws(()=>createSyntheticOidcSessionAdapter({...config(),...patch},dependencies));
 assert.throws(()=>createHostedOidcSessionAdapter({...config(),mode:'review_candidate'}));
 assert.throws(()=>createSyntheticOidcSessionAdapter({...config(),origin:'https://preview.example.com'},dependencies));
});
test('authorization begin pins callback, uses PKCE and stores digests and opaque ciphertext only',async()=>{
 const inputs=[];const c=config();c.pool.query=async(sql,args)=>{inputs.push({sql,args});return {rows:[{issued:true}]}};
 const a=createSyntheticOidcSessionAdapter(c,dependencies);
 const r=await a.begin(new Request(origin+'/auth/start',{method:'POST',headers:{origin}}),'workforce');
 assert.equal(r.status,303);const u=new URL(r.headers.get('location'));
 assert.equal(u.origin,issuer);assert.equal(u.pathname,'/authorize');
 assert.equal(u.searchParams.get('redirect_uri'),origin+'/auth/callback');
 assert.equal(u.searchParams.get('response_type'),'code');assert.equal(u.searchParams.get('code_challenge_method'),'S256');
 assert.equal(u.searchParams.get('audience'),c.workforceAudience);assert.equal(u.searchParams.get('max_age'),'0');
 const cookies=r.headers.getSetCookie();assert.match(cookies[0],/^__Host-oa-staging-auth=[A-Za-z0-9_-]{43}; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=600$/);
 assert.match(cookies[1],/SameSite=Strict; Max-Age=0$/);
 const hash=x=>createHash('sha256').update(x).digest(),args=inputs[0].args;
 assert.deepEqual(args[0],hash(u.searchParams.get('state')));assert.deepEqual(args[1],hash(cookies[0].split(';')[0].split('=')[1]));assert.deepEqual(args[2],hash(u.searchParams.get('nonce')));
 assert.equal(args[3].length,32);assert.ok(args[4].length>=32&&args[4].length<=4096);assert.equal(args[5],600);
 assert.ok(!args[4].includes(Buffer.from(u.searchParams.get('nonce'))));assert.ok(!r.headers.get('location').includes(c.clientSecret));
});
test('OIDC public boundaries reject cross-site start, bearer, malformed callbacks and duplicate cookies before SQL or exchange',async()=>{
 const c=config();let calls=0;c.pool.query=async()=>{calls++;throw Error('Unexpected SQL');};
 const a=createSyntheticOidcSessionAdapter(c,dependencies),value=randomBytes(32).toString('base64url');
 for(const r of [new Request(origin+'/auth/start',{method:'POST',headers:{origin:'https://foreign.example.invalid'}}),new Request(origin+'/auth/start',{method:'POST',headers:{origin,authorization:'Bearer fake'}}),new Request(origin+'/auth/start',{method:'POST',headers:{origin,'sec-fetch-site':'cross-site'}}),new Request(origin+'/auth/start')])assert.equal((await a.begin(r,'member')).status,403);
 assert.equal((await a.begin(new Request(origin+'/auth/start',{method:'POST',headers:{origin}}),'owner')).status,403);
 for(const suffix of ['?state=x&code=y','?state='+value+'&state='+value+'&code=y','?state='+value+'&code=y&role=owner','?state='+value+'&code=y&iss=https://other.example.invalid'])assert.ok((await a.callback(new Request(origin+'/auth/callback'+suffix,{headers:{cookie:'__Host-oa-staging-auth='+value}}))).status>=400);
 assert.equal(await a.resolveSession(new Request(origin+'/portal',{headers:{cookie:'__Host-oa-staging='+value+'; __Host-oa-staging='+value}})),null);
 assert.equal(await a.endSession(new Request(origin+'/api/private/logout',{method:'POST',headers:{origin:'https://foreign.example.invalid',cookie:'__Host-oa-staging='+value}})),false);
 assert.equal(calls,0);assert.match(a.clearSessionCookie(),/^__Host-oa-staging=; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=0$/);
});
