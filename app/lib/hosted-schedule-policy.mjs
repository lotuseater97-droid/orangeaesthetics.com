// Trusted server-owned dated clinic availability; no automatic/default roster.
import {parseBusinessLocalTime} from './business-local-time.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const code=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(v);
const label=v=>typeof v==='string'&&v.length>=1&&v.length<=100&&!/[\x00-\x1f\x7f]/.test(v);
const categories=['injectables','skin_rejuvenation','laser','iv_wellness','membership','other_consultation'];
const invalid=()=>{throw TypeError('Explicit valid staff schedule configuration required');};
export function createHostedSchedulePolicy(input){
 if(!input||!Array.isArray(input.services)||!input.services.length||input.services.length>50||!Array.isArray(input.resources)||!input.resources.length||input.resources.length>100)invalid();
 const services=[],resources=[],mapped=new Set(),codes=new Set(),pairCodes=new Set(),pairIds=new Set();
 for(const s of input.services){
  if(!s||!code(s.code)||codes.has(s.code)||!label(s.label)||!Number.isSafeInteger(s.duration_minutes)||s.duration_minutes<5||s.duration_minutes>480||!Array.isArray(s.callback_codes)||!s.callback_codes.length||s.callback_codes.some(x=>!categories.includes(x)||mapped.has(x))||new Set(s.callback_codes).size!==s.callback_codes.length)invalid();
  s.callback_codes.forEach(x=>mapped.add(x));codes.add(s.code);
  services.push(Object.freeze({code:s.code,label:s.label,duration_minutes:s.duration_minutes,callback_codes:Object.freeze([...s.callback_codes])}));
 }
 for(const r of input.resources){
  if(!r||!code(r.code)||pairCodes.has(r.code)||!label(r.label)||!uuid.test(r.provider_id??'')||!uuid.test(r.room_id??'')||!Array.isArray(r.service_codes)||!r.service_codes.length||r.service_codes.some(x=>!codes.has(x))||!Array.isArray(r.windows)||r.windows.length>366)invalid();
  const pair=r.provider_id+':'+r.room_id;if(pairIds.has(pair))invalid();pairIds.add(pair);pairCodes.add(r.code);
  const windows=[];
  for(const w of r.windows){
   if(!w||typeof w.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(w.date)||typeof w.start!=='string'||typeof w.end!=='string'||!/^\d{2}:\d{2}$/.test(w.start)||!/^\d{2}:\d{2}$/.test(w.end))invalid();
   let start,end;try{start=parseBusinessLocalTime(w.date+'T'+w.start);end=parseBusinessLocalTime(w.date+'T'+w.end);}catch{invalid();}
   if(end<=start||windows.some(x=>x.start<end&&x.end>start))invalid();
   windows.push(Object.freeze({date:w.date,start,end}));
  }
  resources.push(Object.freeze({code:r.code,label:r.label,provider_id:r.provider_id,room_id:r.room_id,service_codes:Object.freeze([...r.service_codes]),windows:Object.freeze(windows)}));
 }
 return Object.freeze({services:Object.freeze(services),resources:Object.freeze(resources)});
}
