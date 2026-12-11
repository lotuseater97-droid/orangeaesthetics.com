/* Experimental reject-only veto. The retained guard and model are immutable. */
import {createHash} from "node:crypto";
import {logits} from "./oa_language_model.mjs";
import {conceptText} from "./oa_context_regional_model.mjs";
import {orderVector,orderLogits,BASE} from "./oa_context_order_model.mjs";
export const ORDER="e9a1c7d697d6ecf4af3419d01c61c4e30bb929ac121cb9a8c330144e33b02d4b";
const DIM=2061,WIDTH=32,COUNT=DIM*WIDTH+WIDTH+2*WIDTH+2;
export function loadVeto(m){
 if(m?.synthetic!==true||m.schema!=="oa-context-veto-v1"||m.canExecute!==false||m.baseWeightsSha256!==BASE||m.parentOrderWeightsSha256!==ORDER||m.dimension!==DIM||m.width!==WIDTH||m.parameters!==COUNT||m.threshold!==.85||JSON.stringify(m.intents)!=='["price","service_request"]')throw Error("Invalid veto");
 const b=Buffer.from(m.weights,"base64");
 if(b.length!==COUNT*4||createHash("sha256").update(b).digest("hex")!==m.weightsSha256)throw Error("Changed veto weights");
 const w=new Float32Array(COUNT);for(let i=0;i<COUNT;i++)w[i]=b.readFloatLE(i*4);if(!w.every(Number.isFinite))throw Error("Nonfinite veto");return w
}
export function vetoLogits(w,base,order,lang,text){
 const x=orderVector(lang,text),z=logits(base,lang,conceptText(lang,text)).map((v,i)=>v+orderLogits(order,lang,text)[i]);
 const vec=[...x,...z.map((v,i)=>[2048+i,v]),[2059+(lang==="es"?1:0),1]],h=new Float32Array(WIDTH);
 const b1=DIM*WIDTH,w2=b1+WIDTH,b2=w2+2*WIDTH;
 for(let i=0;i<WIDTH;i++){let v=w[b1+i];for(const [j,a] of vec)v+=w[i*DIM+j]*a;h[i]=Math.max(0,v)}
 return [0,1].map(i=>{let v=w[b2+i];for(let j=0;j<WIDTH;j++)v+=w[w2+i*WIDTH+j]*h[j];return v})
}
export function applyVeto(result,weights,base,order,req){
 if(result.action!=="proposal")return result;
 const i=["price","service_request"].indexOf(result.intents[0]);
 const z=vetoLogits(weights,base,order,req.lang,req.prior);
 if(i>=0&&z[i]>=Math.log(.85/.15))return result;
 return {...result,action:"clarify",intents:[],service:null,canExecute:false,requiresPhysicalKeypad:true,nextState:{lastService:null,age:0}}
}
