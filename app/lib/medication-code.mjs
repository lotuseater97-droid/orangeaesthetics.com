// Read-only barcode interpretation. Never approves stock, medication, treatment or a supplier mapping.
const invalid=()=>({kind:'invalid'});
const identifier=/^[A-Za-z0-9._-]{1,80}$/;
const variable=/^[A-Za-z0-9!%"&'*+,\-./:;<=>?_ ]{1,20}$/;
const gs='\x1d';
const aiLengths={'01':14,'17':6,'10':null,'21':null};
export function validGtin(value){
 if(typeof value!=='string'||!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(value))return false;
 let sum=0;for(let i=value.length-2,w=3;i>=0;i--,w=4-w)sum+=Number(value[i])*w;
 return (10-sum%10)%10===Number(value.at(-1));
}
function expiry(value){
 if(!/^\d{6}$/.test(value))return null;
 const iso='20'+value.slice(0,2)+'-'+value.slice(2,4)+'-'+value.slice(4,6);
 const date=new Date(iso+'T00:00:00.000Z');
 return Number.isFinite(+date)&&date.toISOString().slice(0,10)===iso?iso:null;
}
function elements(value,bracketed){
 const fields=Object.create(null);let i=0;
 while(i<value.length){
  let ai,part;
  if(bracketed){
   const m=/^\((\d{2})\)/.exec(value.slice(i));if(!m)return null;
   ai=m[1];i+=m[0].length;
   const end=value.indexOf('(',i);part=value.slice(i,end===-1?value.length:end);i=end===-1?value.length:end;
  }else{
   ai=value.slice(i,i+2);i+=2;if(!Object.hasOwn(aiLengths,ai))return null;
   const n=aiLengths[ai];
   if(n===null){const end=value.indexOf(gs,i);part=value.slice(i,end===-1?value.length:end);i=end===-1?value.length:end+1;if(end!==-1&&i===value.length)return null;}
   else{part=value.slice(i,i+n);i+=n;}
  }
  if(!Object.hasOwn(aiLengths,ai)||Object.hasOwn(fields,ai))return null;
  if(aiLengths[ai]!==null?part.length!==aiLengths[ai]||!/^\d+$/.test(part):!variable.test(part))return null;
  fields[ai]=part;
 }
 return fields;
}
export function parseMedicationCode(value){
 if(typeof value!=='string'||value.length<1||value.length>256)return invalid();
 // Do not strip internal delimiters, navigate URLs or confuse a patient credential with a vial.
 if(value.startsWith('oa1_'))return invalid();
 if(/^oam1_[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value))return {kind:'clinic_vial',vialId:value.slice(5)};
 if(value.startsWith('oam1_'))return invalid();
 const bracketed=value.startsWith('('),aim=/^\](?:d2|C1|Q3)/.test(value);
 const raw=aim?value.slice(3):value;
 if(bracketed||aim||raw.includes(gs)||/^01\d{14}.+/.test(raw)){
  const f=elements(raw,bracketed);if(!f||!validGtin(f['01'])||f['01'].length!==14)return invalid();
  const expiresOn=f['17']===undefined?null:expiry(f['17']);if(f['17']!==undefined&&!expiresOn)return invalid();
  return {kind:'gs1',gtin:f['01'],lot:f['10']??null,expiresOn,serial:f['21']??null};
 }
 if(/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(value))return validGtin(value)?{kind:'gtin',gtin:value.padStart(14,'0')}:invalid();
 if(!identifier.test(value))return invalid();
 return {kind:'supplier_code',code:value};
}
// Only exact, independently verified mappings from a trusted supplier catalog are eligible.
// No network lookup, implicit aliases, stock action, or treatment authority.
export function resolveMedicationCode(parsed,mappings){
 if(!parsed||!Array.isArray(mappings))return {status:'unresolved'};
 const key=['gtin','gs1'].includes(parsed.kind)&&validGtin(parsed.gtin)&&parsed.gtin.length===14?'gtin':parsed.kind==='supplier_code'&&identifier.test(parsed.code??'')?'supplierCode':null;
 if(!key)return {status:'unresolved'};
 const value=key==='gtin'?parsed.gtin:parsed.code;
 const hits=mappings.filter(m=>m&&m[key]===value);
 if(hits.length!==1||hits[0].verified!==true||typeof hits[0].sku!=='string'||!identifier.test(hits[0].sku))return {status:'unresolved'};
 return {status:'mapped_for_review',sku:hits[0].sku};
}
