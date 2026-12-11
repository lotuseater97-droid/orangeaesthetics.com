/* Separate learned position-sensitive residual. Experimental only.
   No service, confirmation, booking or action authority. */
import {createHash} from "node:crypto";
import {normalize,LABELS} from "./oa-dialogue.mjs";
export const DIM=2048,WIDTH=48;
export const BASE="e0f0bb479e54054ffa96ee1bfe40413276e1986f9585c5b03a9ff2875977f9e2";
const hash=s=>{let h=2166136261;for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619)>>>0;return h%DIM};
export function orderVector(lang,text){
 if(!["en","es"].includes(lang)||typeof text!=="string"||text.length>100)throw Error("Invalid bounded ordered prior");
 const n=normalize(text);if(!n)return [];
 const w=n.split(" "),ids=new Set(),add=s=>ids.add(hash(lang+":"+s));
 for(let i=0;i<w.length;i++){
   const region=Math.min(3,Math.floor(4*i/w.length));
   add("region:"+region+":"+w[i]);
   if(i<5)add("begin:"+i+":"+w[i]);
   if(w.length-i<=5)add("end:"+(w.length-i)+":"+w[i]);
   for(let d=1;d<=3&&i+d<w.length;d++)add("ordered:"+region+":"+d+":"+w[i]+":"+w[i+d]);
   for(let k=2;k<=4;k++){
     if(w[i].length>=k){add("prefix:"+region+":"+w[i].slice(0,k));add("suffix:"+region+":"+w[i].slice(-k))}
   }
 }
 const scale=1/Math.sqrt(ids.size);return [...ids].sort((a,b)=>a-b).map(i=>[i,scale])
}
export function loadOrder(m){
 const count=DIM*WIDTH+WIDTH+WIDTH*LABELS.length+LABELS.length;
 if(m?.synthetic!==true||m.schema!=="oa-context-ordered-residual-v1"||m.canExecute!==false||m.baseWeightsSha256!==BASE||m.dimension!==DIM||m.width!==WIDTH||m.parameters!==count||JSON.stringify(m.labels)!==JSON.stringify(LABELS))throw Error("Invalid ordered residual");
 const b=Buffer.from(m.weights,"base64");
 if(b.length!==count*4||createHash("sha256").update(b).digest("hex")!==m.weightsSha256)throw Error("Changed ordered weights");
 const w=new Float32Array(count);for(let i=0;i<count;i++)w[i]=b.readFloatLE(i*4);
 if(!w.every(Number.isFinite))throw Error("Nonfinite ordered weights");return w;
}
export function orderLogits(w,lang,text){
 const x=orderVector(lang,text),h=new Float32Array(WIDTH),b1=DIM*WIDTH,w2=b1+WIDTH,b2=w2+WIDTH*LABELS.length;
 for(let k=0;k<WIDTH;k++){let y=w[b1+k];for(const [j,v] of x)y+=w[k*DIM+j]*v;h[k]=Math.max(0,y)}
 return LABELS.map((_,k)=>{let y=w[b2+k];for(let j=0;j<WIDTH;j++)y+=w[w2+k*WIDTH+j]*h[j];return 3*Math.tanh(y)})
}
