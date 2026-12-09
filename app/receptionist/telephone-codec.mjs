/* G.711 mu-law quantization of synthetic 8 kHz PCM; no carrier or audio capture. */
export function muLawRoundTrip(pcm){
 if(!Buffer.isBuffer(pcm)||!pcm.length||pcm.length%2||pcm.length>128000)throw Error("Bounded synthetic PCM required");
 const out=Buffer.alloc(pcm.length);
 for(let i=0;i<pcm.length;i+=2){
  const sample=pcm.readInt16LE(i),sign=sample<0?128:0;
  const magnitude=Math.min(32635,Math.abs(sample))+132;
  let exponent=7,mask=16384;while(exponent>0&&!(magnitude&mask)){exponent--;mask>>=1}
  const mantissa=(magnitude>>(exponent+3))&15;
  const encoded=(~(sign|(exponent<<4)|mantissa))&255;
  const u=(~encoded)&255,t=((u&15)<<3)+132,scaled=t<<((u&112)>>4);
  out.writeInt16LE(u&128?132-scaled:scaled-132,i)
 }
 return out
}
