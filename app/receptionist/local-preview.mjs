
import http from "node:http";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { DemoStore } from "./store.mjs";
const sampleCatalog={botox:{approved:true,en:"DEMO: sample price 12 per unit. Not a real quote.",es:"DEMO: precio de ejemplo 12 por unidad. No es una cotización real."}};
const page=readFileSync(new URL("./preview.html",import.meta.url),"utf8");
const script=readFileSync(new URL("./preview.js",import.meta.url),"utf8");
export async function startPreview({port=0}={}){
 const store=new DemoStore(":memory:",sampleCatalog);
 const token=randomBytes(32).toString("hex");
 let authority;
 const server=http.createServer(async(req,res)=>{
  const send=(code,body,type="application/json; charset=utf-8")=>{
   res.writeHead(code,{"Content-Type":type,"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Content-Security-Policy":"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});res.end(body);
  };
  const j=(code,body)=>send(code,JSON.stringify(body));
  if(req.headers.host!==authority||(req.headers.origin&&req.headers.origin!=="http://"+authority)||req.headers["sec-fetch-site"]==="cross-site")return j(403,{error:"Local preview only"});
  if(req.method==="GET"&&req.url==="/")return send(200,page.replace("TOKEN_PLACEHOLDER",token),"text/html; charset=utf-8");
  if(req.method==="GET"&&req.url==="/preview.js")return send(200,script,"text/javascript; charset=utf-8");
  if(req.headers["x-demo-token"]!==token)return j(403,{error:"Invalid demo token"});
  if(req.method==="GET"&&req.url==="/api/inbox")return j(200,{requests:store.inbox()});
  if(req.method!=="POST"||!["/api/event","/api/staff","/api/notification"].includes(req.url))return j(404,{error:"Not found"});
  if(req.headers.origin!=="http://"+authority||req.headers["content-type"]!=="application/json")return j(403,{error:"Invalid local request"});
  try{
   let size=0;const parts=[];for await(const chunk of req){size+=chunk.length;if(size>4096){return j(413,{error:"Payload too large"})}parts.push(chunk)}
   const body=JSON.parse(Buffer.concat(parts).toString("utf8"));
   if(!body||typeof body!=="object"||Array.isArray(body))throw Error("Bad request");
   let result;
   if(req.url==="/api/event")result=store.handle(body);
   else if(req.url==="/api/staff")result=store.transition({requestId:body.requestId,actor:"demo-staff-manager",next:body.next,assignee:"demo-staff-manager"});
   else result=store.notification({requestId:body.requestId,success:body.success});
   return j(200,result);
  }catch{return j(400,{error:"Invalid or unavailable demo action. No request confirmed."})}
 });
 server.requestTimeout=5000;server.headersTimeout=5000;
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(port,"127.0.0.1",resolve)});
 authority="127.0.0.1:"+server.address().port;
 return {url:"http://"+authority,token,close:()=>new Promise((resolve,reject)=>server.close(err=>{store.close();err?reject(err):resolve()}))};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const demo=await startPreview({port:8765});
 console.log("Synthetic-only preview: "+demo.url+" — no live calls or SMS. Press Ctrl+C to stop.");
 process.once("SIGINT",async()=>{await demo.close();process.exit(0)});
}
