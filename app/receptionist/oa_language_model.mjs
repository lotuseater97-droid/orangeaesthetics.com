/* Our own learned dialogue V2: semantic delexicalization, compact MLP,
   full-utterance and clause composition; original proposal safety unchanged. */
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {DIM,LABELS,normalize,vector,planTurn} from "./oa-dialogue.mjs";
export const SCHEMA="oa-own-dialogue-mlp-v2";
export const WIDTH=96;
const raw=JSON.parse(readFileSync(new URL("./guided-phrases.json",import.meta.url),"utf8"));
const aliases=Object.fromEntries(["en","es"].map(l=>[l,[...new Set(Object.values(raw.selection[l]).flat().map(normalize))].sort((a,b)=>b.length-a.length)]));
export function semanticText(lang,text){
 if(!["en","es"].includes(lang)||typeof text!=="string"||text.length>256)throw Error("Invalid text");
 let s=" "+normalize(text)+" ";
 for(const phrase of aliases[lang])s=s.replaceAll(" "+phrase+" "," serviceentity ");
 return s.trim()
}
export const encode=(lang,text)=>vector(lang,semanticText(lang,text));
const sha=b=>createHash("sha256").update(b).digest("hex");
const sigmoid=x=>1/(1+Math.exp(-Math.max(-30,Math.min(30,x))));
export function load(bundle){
 const n=DIM*WIDTH+WIDTH+WIDTH*LABELS.length+LABELS.length;
 if(bundle?.synthetic!==true||bundle.schema!==SCHEMA||bundle.dimension!==DIM||bundle.width!==WIDTH||bundle.parameters!==n||JSON.stringify(bundle.labels)!==JSON.stringify(LABELS)||typeof bundle.weights!=="string"||bundle.weights.length>1500000)throw Error("Invalid bounded dialogue V2 model");
 const b=Buffer.from(bundle.weights,"base64");
 if(b.length!==n*4||sha(b)!==bundle.weightsSha256)throw Error("Changed V2 model");
 const w=new Float32Array(n);
 for(let i=0;i<n;i++)w[i]=b.readFloatLE(i*4);
 if(!w.every(Number.isFinite))throw Error("Nonfinite V2 model");
 return w
}
export function logits(w,lang,text){
 const x=encode(lang,text),h=new Float32Array(WIDTH),b1=DIM*WIDTH,w2=b1+WIDTH,b2=w2+WIDTH*LABELS.length;
 for(let k=0;k<WIDTH;k++){let y=w[b1+k];for(const [j,v] of x)y+=w[k*DIM+j]*v;h[k]=Math.max(0,y)}
 return LABELS.map((_,k)=>{let y=w[b2+k];for(let j=0;j<WIDTH;j++)y+=w[w2+k*WIDTH+j]*h[j];return y})
}
const UNKNOWN=LABELS.indexOf("unknown");
const zero=new Float32Array(DIM*LABELS.length);
function one(logit){
 const p=logit.map(sigmoid);
 if(p[UNKNOWN]>.15||p.some((v,i)=>i!==UNKNOWN&&v>.35&&v<.85))return false;
 return p.filter((v,i)=>i!==UNKNOWN&&v>=.85).length===1
}
export function composedLogits(w,lang,text){
 const full=logits(w,lang,text);
 const parts=text.split(lang==="en"?/\s+(?:and also|and then|and)\s+|;\s*(?:additionally\s+)?/i:/\s+(?:y además|y también|y)\s+|;\s*(?:también\s+)?/i).map(s=>s.trim()).filter(Boolean);
 if(parts.length===1)return full;
 if(parts.length!==2||parts.some(s=>s.length<3))return full.map((v,i)=>i===UNKNOWN?20:v);
 const a=logits(w,lang,parts[0]),b=logits(w,lang,parts[1]);
 if(!one(a)||!one(b))return full.map((v,i)=>i===UNKNOWN?20:v);
 // Preserve unknown and escalation evidence from the full utterance, so a
 // recognized first clause never hides an unrelated or dangerous second one.
 return LABELS.map((label,i)=>["unknown","human","clinical","emergency"].includes(label)?Math.max(a[i],b[i],full[i]):Math.max(a[i],b[i]))
}
export function propose(w,req){
 const l=composedLogits(w,req.lang,req.text);
 // Reuse exact verified full-text safety/context planner by supplying our
 // own learned logits as bias-only input. No new authority or store writes.
 return planTurn({weights:zero,bias:l},req)
}
export const probabilities=(w,lang,text)=>composedLogits(w,lang,text).map(sigmoid);
