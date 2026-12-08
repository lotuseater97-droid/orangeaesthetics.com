// Serve only fixed, non-public local portal assets. No arbitrary file lookup.
import {readFile} from 'node:fs/promises';
const definitions=Object.freeze({
 '/portal':['../prototypes/synthetic-portal.html','text/html; charset=utf-8'],
 '/portal.css':['../prototypes/synthetic-portal.css','text/css; charset=utf-8'],
 '/portal.mjs':['../prototypes/synthetic-portal.mjs','text/javascript; charset=utf-8']
});
const headers=Object.freeze({'cache-control':'no-store','x-content-type-options':'nosniff','x-frame-options':'DENY','referrer-policy':'no-referrer','x-robots-tag':'noindex, nofollow','cross-origin-resource-policy':'same-origin','content-security-policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'"});
export async function createPortalAssetHandler(){
 const assets=new Map(await Promise.all(Object.entries(definitions).map(async ([path,[file,type]])=>[path,{type,body:await readFile(new URL(file,import.meta.url))}])));
 return (req,origin)=>{
  const asset=assets.get(req.url);if(!asset)return null;
  const reject=(status,extra={})=>({status,headers:{...headers,...extra},body:''});
  const seen=new Set();
  for(let k=0;k<req.rawHeaders.length;k+=2){const name=req.rawHeaders[k].toLowerCase();if(['host','origin','sec-fetch-site','content-length','transfer-encoding'].includes(name)){if(seen.has(name))return reject(400);seen.add(name);}}
  if(req.headers.host!==new URL(origin).host||(req.headers.origin!==undefined&&req.headers.origin!==origin)||(req.headers['sec-fetch-site']!==undefined&&!['same-origin','none'].includes(req.headers['sec-fetch-site'])))return reject(403);
  if(!['GET','HEAD'].includes(req.method))return reject(405,{allow:'GET, HEAD'});
  if((req.headers['content-length']!==undefined&&req.headers['content-length']!=='0')||req.headers['transfer-encoding']!==undefined)return reject(400);
  return {status:200,headers:{...headers,'content-type':asset.type},body:req.method==='HEAD'?'':asset.body};
 };
}
