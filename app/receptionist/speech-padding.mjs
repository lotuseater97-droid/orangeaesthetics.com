/* Experimental speech front end for synthetic diagnostics only.
 * Strip exact digital zero samples at the outer edges, never nonzero audio.
 * This is NOT a voice activity detector, denoiser, or live transport. */
export function digitalEdges(pcm,rate){
 if(!Buffer.isBuffer(pcm)||![8000,16000].includes(rate)||!pcm.length||pcm.length%2||pcm.length>rate*16)
  throw Error("Bounded mono PCM required");
 let start=0,end=pcm.length;
 while(start<end&&pcm.readInt16LE(start)===0)start+=2;
 if(start===end)return {pcm,leadingSamples:0,trailingSamples:0,allSilent:true};
 while(end>start&&pcm.readInt16LE(end-2)===0)end-=2;
 return {pcm:pcm.subarray(start,end),leadingSamples:start/2,trailingSamples:(pcm.length-end)/2,allSilent:false}
}
export function diagnosticCondition(pcm,rate,mode){
 if(!["raw","digital-edge-trim"].includes(mode))throw Error("Invalid diagnostic conditioning");
 const edges=digitalEdges(pcm,rate);
 return {...edges,pcm:mode==="raw"?pcm:edges.pcm}
}
