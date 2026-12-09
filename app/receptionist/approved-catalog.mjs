/* Versioned approved-content fixture. No shared backend, no real service prices. */
const labels=Object.freeze({botox:["Botox","Botox"],dysport:["Dysport","Dysport"],xeomin:["Xeomin","Xeomin"],fillers:["Fillers","Rellenos"],microneedling:["Microneedling","Microagujas"],prp:["PRP","PRP"],laser:["Laser hair removal","Depilación láser"],iv:["IV therapy","Terapia intravenosa"],nad:["NAD plus","NAD plus"]});
const units=Object.freeze({unit:["unit","unidad"],session:["session","sesión"],treatment:["treatment","tratamiento"],infusion:["infusion","infusión"]});
const validTime=n=>Number.isSafeInteger(n)&&n>=0;
function validText(s){return typeof s==="string"&&s.trim()===s&&s.length>0&&s.length<=90&&!/[\u0000-\u001f\u007f]/.test(s)}
function localized(obj){return obj&&validText(obj.en)&&validText(obj.es)}
function exact(obj,keys){return obj&&typeof obj==="object"&&!Array.isArray(obj)&&Object.keys(obj).every(k=>keys.includes(k))}
function validate(raw){
 if(!exact(raw,["synthetic","approved","approvedBy","version","validFrom","expiresAt","services"])||raw.synthetic!==true||raw.approved!==true||!/^demo-staff-[A-Za-z0-9_-]{1,40}$/.test(raw.approvedBy??"")||!Number.isSafeInteger(raw.version)||raw.version<1||!validTime(raw.validFrom)||!validTime(raw.expiresAt)||raw.expiresAt<=raw.validFrom||raw.expiresAt-raw.validFrom>90*86400000||!Array.isArray(raw.services)||raw.services.length>9)throw Error("Invalid approved synthetic catalog snapshot");
 const seen=new Set();
 const services=raw.services.map(s=>{
  if(!exact(s,["key","info","price"])||!Object.hasOwn(labels,s.key)||seen.has(s.key)||!exact(s.info,["en","es"])||!localized(s.info))throw Error("Invalid bilingual service information");
  seen.add(s.key);
  const p=s.price;
  if(p!==null&&(!exact(p,["amountCents","currency","unit"])||!Number.isSafeInteger(p.amountCents)||p.amountCents<1||p.amountCents>10000000||p.currency!=="USD"||!Object.hasOwn(units,p.unit)))throw Error("Invalid approved price or unit");
  return Object.freeze({key:s.key,info:Object.freeze({...s.info}),price:p===null?null:Object.freeze({...p})})
 });
 return Object.freeze({synthetic:true,approved:true,approvedBy:raw.approvedBy,version:raw.version,validFrom:raw.validFrom,expiresAt:raw.expiresAt,services:Object.freeze(services)})
}
export class ApprovedCatalog {
 #data=null;
 constructor({synthetic,snapshot=null}={}){if(synthetic!==true)throw Error("Synthetic catalog required");if(snapshot!==null)this.publish(snapshot)}
 publish(raw){
  const next=validate(raw);
  if(this.#data&&next.version<=this.#data.version)throw Error("Catalog version must increase");
  this.#data=next;return next.version
 }
 view(now=Date.now()){
  if(!validTime(now))throw Error("Invalid catalog clock");
  const s=this.#data,reason=!s?"unavailable":now<s.validFrom?"not_yet_valid":now>=s.expiresAt?"expired":"current";
  const current=reason==="current";
  const v={synthetic:true,version:current?s.version:null,lastVersion:s?.version??null,status:reason,expiresAt:s?.expiresAt??null,serviceKeys:[],prices:Object.create(null),serviceList:{en:null,es:null}};
  if(!current)return v;
  v.serviceKeys=s.services.map(r=>r.key);
  for(const r of s.services)if(r.price){const p=r.price,amount=(p.amountCents/100).toFixed(2);v.prices[r.key]={approved:true,en:"DEMO ONLY: "+labels[r.key][0]+" — USD "+amount+" per "+units[p.unit][0]+". Not a real quote.",es:"SOLO DEMO: "+labels[r.key][1]+" — USD "+amount+" por "+units[p.unit][1]+". No es una cotización real."}}
  if(s.services.length){v.serviceList.en="DEMO service information: "+s.services.map(r=>labels[r.key][0]+": "+r.info.en).join("; ")+". Staff confirms availability.";v.serviceList.es="Información de servicios de demostración: "+s.services.map(r=>labels[r.key][1]+": "+r.info.es).join("; ")+". El personal confirma disponibilidad."}
  return v
 }
 isCurrent(version,now){return Number.isSafeInteger(version)&&this.view(now).version===version}
 status(now=Date.now()){const v=this.view(now);return {synthetic:true,status:v.status,version:v.version,lastVersion:v.lastVersion,expiresAt:v.expiresAt,serviceCount:v.serviceKeys.length,priceCount:Object.keys(v.prices).length}}
}
export function demoSnapshot(now=Date.now()){
 return {synthetic:true,approved:true,approvedBy:"demo-staff-manager",version:1,validFrom:now,expiresAt:now+86400000,services:[
 {key:"botox",info:{en:"Example treatment information; staff confirms eligibility",es:"Información de ejemplo; el personal confirma elegibilidad"},price:{amountCents:1200,currency:"USD",unit:"unit"}},
 {key:"fillers",info:{en:"Example consultation request only",es:"Solo solicitud de consulta de ejemplo"},price:null},
 {key:"iv",info:{en:"Example service request; clinical authorization required",es:"Solicitud de ejemplo; requiere autorización clínica"},price:null}
 ]}
}
export function demoCatalog(now=Date.now()){return new ApprovedCatalog({synthetic:true,snapshot:demoSnapshot(now)})}
