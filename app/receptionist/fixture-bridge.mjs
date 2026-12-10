/* Localhost-only, one-use synthetic AudioSocket bridge. Not a live Asterisk endpoint. */
import net from "node:net";
import {randomBytes,timingSafeEqual} from "node:crypto";
import {DemoCall} from "./call-controller.mjs";
import {AudioSocketDecoder} from "./audiosocket.mjs";
import {PacedWriter} from "./paced-writer.mjs";
const write=(socket,buffer)=>new Promise((resolve,reject)=>{
 if(socket.destroyed)return reject(Error("Socket closed"));
 socket.write(buffer,error=>error?reject(error):resolve())
});
export async function startFixtureBridge({synthetic,store,recognize,synthesize,onResult=()=>{},port=0,idleMs=15000,maxCallMs=180000,paced=false}={}){
 if(typeof paced!=="boolean"||synthetic!==true||!store||typeof recognize!=="function"||typeof synthesize!=="function"||typeof onResult!=="function"||!Number.isInteger(port)||port<0||port>65535||!Number.isInteger(idleMs)||idleMs<100||idleMs>60000||!Number.isInteger(maxCallMs)||maxCallMs<idleMs||maxCallMs>300000)throw Error("Explicit synthetic bridge configuration required");
 const ticket=randomBytes(16);
 let consumed=false,closing=false;
 const sockets=new Set(),jobs=new Set(),writers=new Set();
 const stats={accepted:0,rejected:0,completed:0,aborted:0,interrupted:0,ignoredPlaybackAudio:0,earlyConfirmations:0,idleExpirations:0};
 const server=net.createServer({pauseOnConnect:true},socket=>{
  if(closing||consumed||sockets.size>=1||socket.remoteAddress!=="127.0.0.1"){stats.rejected++;socket.destroy();return}
  sockets.add(socket);socket.setNoDelay(true);
  let authenticated=false,finished=false,call=null,first=Buffer.alloc(0),total=0,busy=false,terminalQueued=false;
  const inputDecoder=paced?new AudioSocketDecoder({includeWire:true}):null;
  const writer=paced?new PacedWriter({write:frame=>write(socket,frame),onDrain:()=>{if(terminalQueued)complete()},onError:()=>socket.destroy()}):null;
  if(writer)writers.add(writer);
  function complete(){if(!finished&&!socket.destroyed){finished=true;stats.completed++;socket.end()}}
  const deadline=setTimeout(()=>socket.destroy(),maxCallMs);
  socket.setTimeout(idleMs);
  socket.on("timeout",()=>{
   if(!paced||!authenticated||!call||busy||writer.active||call.closed){socket.destroy();return}
   stats.idleExpirations++;socket.pause();busy=true;
   const job=(async()=>{try{await send([await call.timeout()])}catch{socket.destroy()}})();jobs.add(job);
   job.finally(()=>{jobs.delete(job);busy=false;if(!socket.destroyed&&!closing&&!call.closed)socket.resume()});
  });
  socket.on("error",()=>socket.destroy());
  socket.on("close",()=>{clearTimeout(deadline);sockets.delete(socket);call?.clearAudio();if(writer){const stop=writer.stop();stop.finally(()=>writers.delete(writer))}if(authenticated&&!finished)stats.aborted++});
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
     if(paced){await processPaced(input)}else{
      await send(await call.feed(input.subarray(0,19)));
      if(input.length>19&&!call.closed&&!socket.destroyed)await send(await call.feed(input.subarray(19)));
     }
    }else if(!call.closed){if(paced)await processPaced(chunk);else await send(await call.feed(chunk))}
   }catch{socket.destroy()}
  }
  async function processPaced(chunk){
   for(const frame of inputDecoder.push(chunk)){
    if(socket.destroyed||call.closed)break;
    if(frame.kind==="audio"&&writer.active){stats.ignoredPlaybackAudio++;continue}
    if(frame.kind==="dtmf"&&writer.active){
     // A confirmation is meaningful only after the readback has finished.
     if(frame.digit==="1"&&["confirm","price_confirm"].includes(call.phase)){stats.earlyConfirmations++;continue}
     writer.interrupt();stats.interrupted++;
    }
    if(frame.kind==="end"||frame.kind==="error")writer.interrupt();
    await send(await call.feed(frame.wire));
   }
  }
  async function send(results){
   for(const result of results){
    if(socket.destroyed)break;
    if(paced){if(result.frames.some(frame=>frame[0]===0))terminalQueued=true;writer.enqueue(result.frames)}else{for(const frame of result.frames)await write(socket,frame)}
    // Synthetic test observation only, never exposed through the network.
    onResult({action:result.action,message:result.message,requestId:result.requestId,phase:call.phase,lang:call.lang,frames:result.frames.length});
   }
   if(call.closed&&!socket.destroyed&&(!paced||!writer.active))complete()
  }
  socket.on("data",chunk=>{
   socket.pause();busy=true;
   const job=process(chunk);jobs.add(job);
   job.finally(()=>{jobs.delete(job);busy=false;if(!socket.destroyed&&!closing&&!call?.closed)socket.resume()});
  });
  socket.resume();
 });
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(port,"127.0.0.1",resolve)});
 const address=server.address();
 if(!address||address.address!=="127.0.0.1"){server.close();throw Error("Unexpected bind address")}
 return {host:"127.0.0.1",port:address.port,ticket:Buffer.from(ticket),stats:()=>({...stats,playbackActive:[...writers].some(w=>w.active)}),async close(){closing=true;for(const s of sockets)s.destroy();await new Promise(resolve=>server.close(()=>resolve()));await Promise.allSettled([...jobs]);await Promise.allSettled([...writers].map(w=>w.stop()))}};
}
