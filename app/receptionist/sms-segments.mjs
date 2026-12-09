/* Local SMS segment planning; no carrier encoding, transmission or billing claim. */
const basic=new Set(Array.from("@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà"));
const extended=new Set(Array.from("^{}\\[~]|€\f"));
export function planSmsSegments(body){
 if(typeof body!=="string"||!body.length||body.length>1200||!body.isWellFormed())throw Error("Invalid bounded SMS text");
 const chars=Array.from(body),gsm=chars.every(c=>basic.has(c)||extended.has(c)),cost=c=>gsm?(extended.has(c)?2:1):c.length;
 const units=chars.reduce((n,c)=>n+cost(c),0),single=gsm?160:70,multi=gsm?153:67,limit=units<=single?single:multi;
 const segments=[];let text="",used=0;
 for(const c of chars){const n=cost(c);if(used+n>limit){segments.push({text,units:used});text="";used=0}text+=c;used+=n}
 if(text)segments.push({text,units:used});
 return {encoding:gsm?"GSM-7":"Unicode UTF-16",units,segmentCount:segments.length,segments}
}
export function joinFixtureSegments(parts){
 if(!Array.isArray(parts)||parts.length<2||parts.length>8||parts.some((s,i)=>!s||s.index!==i+1||s.total!==parts.length||typeof s.text!=="string"||!s.text.length||s.text.length>160))throw Error("Complete ordered synthetic multipart message required");
 const text=parts.map(s=>s.text).join("");if(text.length>256)throw Error("Inbound synthetic SMS too long");
 const p=planSmsSegments(text);
 if(p.segmentCount!==parts.length||p.segments.some((s,i)=>s.text!==parts[i].text))throw Error("Inconsistent synthetic segment boundaries");
 return text
}
