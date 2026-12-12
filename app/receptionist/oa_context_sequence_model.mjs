/* Reject-only sequence experiment, no runtime authority. */
import {createHash} from "node:crypto";
import {ORDER} from "./oa_context_veto_model.mjs";
const A="abcdefghijklmnopqrstuvwxyz0123456789áéíóúüñ ¿?¡!.,;:-'\"/()",MAX=160,E=12,C=24,K=5,V=A.length+2,D=C*4+2,COUNT=V*E+C*E*K+C+2*D+2;
export function loadSequence(m){
 if(m?.synthetic!==true||m.schema!=="oa-context-sequence-veto-v1"||m.canExecute!==false||m.parentOrderWeightsSha256!==ORDER||m.alphabet!==A||m.maxLength!==MAX||m.embedding!==E||m.channels!==C||m.kernel!==K||m.parameters!==COUNT||m.threshold!==.85||JSON.stringify(m.intents)!=='["price","service_request"]')throw Error("Invalid sequence");
 const b=Buffer.from(m.weights,"base64");
 if(b.length!==COUNT*4||createHash("sha256").update(b).digest("hex")!==m.weightsSha256)throw Error("Changed sequence weights");
 const w=new Float32Array(COUNT);for(let i=0;i<COUNT;i++)w[i]=b.readFloatLE(i*4);if(!w.every(Number.isFinite))throw Error("Nonfinite sequence");return w;
}
export function sequenceLogits(w,lang,text){
 const ids=Array.from(text.normalize("NFC").toLowerCase()).slice(0,MAX).map(c=>A.includes(c)?A.indexOf(c)+2:1);
 while(ids.length<K)ids.push(0);const n=ids.length-K+1,conv=V*E,bias=conv+C*E*K,out=bias+C,ob=out+2*D;
 const pool=new Float32Array(D);pool[C*4+(lang==="es"?1:0)]=1;
 for(let p=0;p<n;p++)for(let c=0;c<C;c++){let z=w[bias+c];for(let e=0;e<E;e++)for(let k=0;k<K;k++)z+=w[ids[p+k]*E+e]*w[conv+(c*E+e)*K+k];z=Math.max(0,z);pool[c]=Math.max(pool[c],z);let i=(1+Math.floor(3*p/n))*C+c;pool[i]=Math.max(pool[i],z)}
 return [0,1].map(i=>{let z=w[ob+i];for(let j=0;j<D;j++)z+=w[out+i*D+j]*pool[j];return z});
}
export function applySequence(result,w,req,cache){
 if(result.action!=="proposal")return result;
 const i=["price","service_request"].indexOf(result.intents[0]);
 if(i<0)return result;
 const k=req.lang+":"+req.prior;let z=cache.get(k);
 if(!z){z=sequenceLogits(w,req.lang,req.prior);cache.set(k,z)}
 if(Array.from(req.prior).length<=MAX&&z[i]>=Math.log(.85/.15))return result;
 return {...result,action:"clarify",intents:[],service:null,canExecute:false,requiresPhysicalKeypad:true,nextState:{lastService:null,age:0}};
}
