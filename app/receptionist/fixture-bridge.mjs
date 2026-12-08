/* Localhost-only, one-use synthetic AudioSocket bridge. Not a live Asterisk endpoint. */
import net from "node:net";
import {randomBytes,timingSafeEqual} from "node:crypto";
import {DemoCall} from "./call-controller.mjs";
const write=(socket,buffer)=>new Promise((resolve,reject)=>{
 if(socket.destroyed)return reject(Error("Socket closed"));
 socket.write(buffer,error=>error?reject(error):resolve())
});
export async function startFixtureBridge({synthetic,store,recognize,synthesize,onResult=()=>{},port=0,idleMs=15000,maxCallMs=180000}={}){
 if(synthetic!==true||!store||typeof recognize!=="function"||typeof synthesize!=="function"||typeof onResult!=="function"||!Number.isInteger(port)||port<0||port>65535||!Number.isInteger(idleMs)||idleMs<100||idleMs>60000||!Number.isInteger(maxCallMs)||maxCallMs<idleMs||maxCallMs>300000)throw Error("Explicit synthetic bridge configuration required");
 const ticket=randomBytes(16);
 let consumed=false,closing=false;
 const sockets=new Set(),jobs=new Set();
 const stats={accepted:0,rejected:0,completed:0,aborted:0};
 const server=net.createServer({pauseOnConnect:true},socket=>{
  if(closing||consumed||sockets.size>=1||socket.remoteAddress!=="127.0.0.1"){stats.rejected++;socket.destroy();return}
  sockets.add(socket);socket.setNoDelay(true);
  let authenticated=false,finished=false,call=null,first=Buffer.alloc(0),total=0;
  const deadline=setTimeout(()=>socket.destroy(),maxCallMs);
  socket.setTimeout(idleMs);
  socket.on("timeout",()=>socket.destroy());
  socket.on("error",()=>socket.destroy());
  socket.on("close",()=>{clearTimeout(deadline);sockets.delete(socket);call?.clearAudio();if(authenticated&&!finished)stats.aborted++});
  async function process(chunk){
   try{
    if(socket.destroyed||closing)return;
    total+=chunk.length;
    // Hard limit includes PCM, headers and DTMF; no unbounded fixture session.
    if(chunk.length>262144||total>16*1024*1024)throw Error("Fixture input limit");
    if(!authenticated){
     const input=Buffer.concat([first,chunk]);
     if(input.length<19){first=input;return}
     if(input[0]!==1||input.readUInt16BE(1)!==16||!timingSafeEqual(input.subarray(3,19),ticket)){stats.rejected++;socket.destroy();return}
     if(consumed)throw Error("Fixture already used");
     consumed=true;authenticated=true;stats.accepted++;first=Buffer.alloc(0);
     call=new DemoCall({synthetic:true,store,recognize,synthesize,autoTurns:true});
     // Feed greeting separately so no request is processed before the authenticated handshake.
     await send(await call.feed(input.subarray(0,19)));
     if(input.length>19&&!call.closed&&!socket.destroyed)await send(await call.feed(input.subarray(19)));
    }else if(!call.closed)await send(await call.feed(chunk));
   }catch{socket.destroy()}
  }
  async function send(results){
   for(const result of results){
    if(socket.destroyed)break;
    for(const frame of result.frames)await write(socket,frame);
    // Synthetic test observation only, never exposed through the network.
    onResult({action:result.action,message:result.message,requestId:result.requestId,phase:call.phase,lang:call.lang,frames:result.frames.length});
   }
   if(call.closed&&!socket.destroyed){finished=true;stats.completed++;socket.end()}
  }
  socket.on("data",chunk=>{
   socket.pause();
   const job=process(chunk);jobs.add(job);
   job.finally(()=>{jobs.delete(job);if(!socket.destroyed&&!closing&&!call?.closed)socket.resume()});
  });
  socket.resume();
 });
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(port,"127.0.0.1",resolve)});
 const address=server.address();
 if(!address||address.address!=="127.0.0.1"){server.close();throw Error("Unexpected bind address")}
 return {host:"127.0.0.1",port:address.port,ticket:Buffer.from(ticket),stats:()=>({...stats}),async close(){closing=true;for(const s of sockets)s.destroy();await new Promise(resolve=>server.close(()=>resolve()));await Promise.allSettled([...jobs])}};
}
