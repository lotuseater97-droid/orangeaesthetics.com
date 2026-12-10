// Shared signed OIDC subject verification; no client-supplied role or organization.
import {createRemoteJWKSet,jwtVerify} from 'jose';
import {createHash} from 'node:crypto';
export const hashHostedSession=({issuer,audience,subject,sid})=>createHash('sha256').update(JSON.stringify([issuer,audience,subject,sid]),'utf8').digest();
export function createHostedSubjectVerifier({issuer,audience,jwksUrl,keySet,requireMfa=false,requireSession=false}={}){
 if(typeof issuer!=='string'||typeof audience!=='string'||!audience||typeof jwksUrl!=='string'||typeof requireMfa!=='boolean'||typeof requireSession!=='boolean')throw TypeError('Explicit OIDC configuration required');
 const issuerURL=new URL(issuer),keysURL=new URL(jwksUrl);
 if(issuerURL.protocol!=='https:'||keysURL.protocol!=='https:'||issuerURL.username||issuerURL.password||issuerURL.search||issuerURL.hash||keysURL.username||keysURL.password||keysURL.search||keysURL.hash||keysURL.origin!==issuerURL.origin)throw Error('Invalid issuer or JWKS');
 const jwks=keySet??createRemoteJWKSet(keysURL,{timeoutDuration:5000,cooldownDuration:30000});
 return async token=>{
  if(typeof token!=='string'||token.length>8192||!/^([A-Za-z0-9_-]+\.){2}[A-Za-z0-9_-]+$/.test(token))return null;
  let payload;
  try{({payload}=await jwtVerify(token,jwks,{issuer,audience,algorithms:['RS256','ES256'],requiredClaims:['sub','exp','iat',...(requireMfa?['amr']:[]),...(requireSession?['sid']:[])],clockTolerance:5,maxTokenAge:'1h'}));}catch{return null;}
  if(typeof payload.sub!=='string'||payload.sub.length<1||payload.sub.length>255||(requireMfa&&(!Array.isArray(payload.amr)||!payload.amr.includes('mfa'))))return null;
  if(!requireSession)return {subject:payload.sub};
  if(typeof payload.sid!=='string'||payload.sid.length<1||payload.sid.length>512||/[\x00-\x1f\x7f]/.test(payload.sid)||!(payload.aud===audience||(Array.isArray(payload.aud)&&payload.aud.length===1&&payload.aud[0]===audience))||!Number.isSafeInteger(payload.exp))return null;
  return {subject:payload.sub,sessionHash:hashHostedSession({issuer,audience,subject:payload.sub,sid:payload.sid}),expiresAt:payload.exp*1000};
 };
}
