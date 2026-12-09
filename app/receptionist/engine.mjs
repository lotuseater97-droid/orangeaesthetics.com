import {VOICE_PROMPTS} from "./voice-prompts.mjs";
/* Synthetic-only deterministic receptionist. No carrier, LLM or network dependency. */
const labels = {
  "en": {
    "welcome": "DEMO only. Thank you for calling Orange Aesthetics. For emergencies call 911. Say or press 1 for services, 2 for pricing, 3 for hours, 4 for a service request, 5 for a callback, 6 for memberships, 0 for staff. Press 9 or say Spanish for Spanish.",
    "menu": "Say or press 1 services, 2 pricing, 3 hours, 4 request, 5 callback, 6 memberships, 0 staff, 9 Spanish.",
    "services": "Demo services: Botox, Dysport, Xeomin, fillers, microneedling, PRP, laser hair removal and IV therapy.",
    "which": "Which service? Say its name or its announced option number, or press that number. You may also say general callback.",
    "pricing": "Which service price would you like? Say its name or its announced option number, or press that number.",
    "hours": "Demo hours: Monday to Friday 8 AM to 5 PM; Saturday 8 AM to 2 PM; Sunday closed. Confirm hours with staff.",
    "memberships": "Membership pricing and eligibility require staff confirmation. Would you like a callback?",
    "number": "Enter a callback number using your keypad or type it. This simulator accepts only fictional US 555-0100 through 555-0199 numbers.",
    "confirm": "Press 1 to submit this callback request, or press 2 to correct it. For text messages, reply yes or no. This is not an appointment booking.",
    "saved": "Your simulated request was saved. Staff would contact you to confirm availability. No appointment is booked.",
    "unknown": "I could not identify that request. Please repeat, use the keypad, or press 0 for staff.",
    "human": "Staff assistance is requested. In this simulation no call is transferred.",
    "clinical": "For medical or treatment-specific concerns, please speak with clinical staff. If this is an emergency, call 911.",
    "emergency": "If this is an emergency, call 911 now. This system cannot provide emergency care.",
    "noquote": "An approved price is not available. Please ask staff for current pricing.",
    "end": "Goodbye. No appointment has been booked.",
    "stopped": "Automated messages are stopped. Reply START if you want to opt back in. No appointment is booked.",
    "help": "For help, contact office staff. Do not send medical or payment information. Reply STOP to opt out.",
    "started": "You have opted in to this simulated administrative conversation.",
    "change": "For changes or cancellations, speak with staff. No appointment is changed by this system.",
    "location": "Demo location: 1520 E Lincoln Ave, Orange, California. Confirm with staff.",
    "failed": "The request was not saved. Please contact staff directly.",
    "expired": "This conversation expired. Please start a new request."
  },
  "es": {
    "welcome": "Solo demostración. Gracias por llamar a Orange Aesthetics. Para emergencias llame al 911. Diga o marque 1 servicios, 2 precios, 3 horario, 4 solicitud, 5 devolución de llamada, 6 membresías, 0 personal, 9 inglés.",
    "menu": "Diga o marque 1 servicios, 2 precios, 3 horario, 4 solicitud, 5 devolución de llamada, 6 membresías, 0 personal, 9 inglés.",
    "services": "Servicios de demostración: Botox, Dysport, Xeomin, rellenos, microneedling, PRP, depilación láser y terapia intravenosa.",
    "which": "¿Qué servicio? Diga su nombre o el número anunciado, o marque ese número. También puede pedir una devolución de llamada.",
    "pricing": "¿De qué servicio quiere conocer el precio? Diga su nombre o el número anunciado, o marque ese número.",
    "hours": "Horario de demostración: lunes a viernes 8 a 5; sábado 8 a 2; domingo cerrado. Confirme con el personal.",
    "memberships": "Confirme precios y requisitos de membresía con el personal. ¿Desea una llamada?",
    "number": "Marque o escriba un número ficticio de devolución de llamada de EE. UU. con 555-0100 a 555-0199.",
    "confirm": "Marque 1 para enviar la solicitud, o 2 para corregirla. Por mensaje de texto, responda sí o no. No es una cita confirmada.",
    "saved": "Su solicitud de demostración se guardó. El personal confirmaría disponibilidad. No se reservó una cita.",
    "unknown": "No entendí la solicitud. Repita, use el teclado o marque 0 para hablar con el personal.",
    "human": "Se solicitó ayuda del personal. Esta demostración no transfiere llamadas.",
    "clinical": "Para asuntos médicos, consulte al personal clínico. Si es una emergencia, llame al 911.",
    "emergency": "Si es una emergencia, llame al 911 ahora. Este sistema no ofrece atención de emergencia.",
    "noquote": "No hay un precio aprobado disponible. Consulte al personal.",
    "end": "Hasta luego. No se reservó una cita.",
    "stopped": "Mensajes automáticos detenidos. Responda START para volver a activarlos. No se reservó una cita.",
    "help": "Para ayuda, contacte al personal. No envíe información médica ni de pago. Responda STOP para dejar de recibir mensajes.",
    "started": "Aceptó participar en esta conversación administrativa simulada.",
    "change": "Para cambios o cancelaciones, hable con el personal. Este sistema no modifica citas.",
    "location": "Ubicación de demostración: 1520 E Lincoln Ave, Orange, California. Confirme con el personal.",
    "failed": "No se guardó la solicitud. Contacte al personal directamente.",
    "expired": "La conversación venció. Inicie otra solicitud."
  }
};
const services = {
  "botox": [
    "botox",
    "botulinum toxin",
    "toxina botulinica"
  ],
  "dysport": [
    "dysport",
    "disport"
  ],
  "xeomin": [
    "xeomin",
    "zeomin"
  ],
  "fillers": [
    "filler",
    "fillers",
    "rellenos",
    "relleno"
  ],
  "microneedling": [
    "microneedling",
    "microneedle",
    "micro needling",
    "micro agujas",
    "microagujas"
  ],
  "prp": [
    "prp",
    "platelet rich plasma",
    "plasma rico en plaquetas"
  ],
  "laser": [
    "laser hair removal",
    "depilacion laser",
    "depilacion con laser",
    "hair removal"
  ],
  "iv": [
    "iv therapy",
    "iv",
    "intravenous therapy",
    "terapia intravenosa",
    "suero"
  ],
  "nad": [
    "nad",
    "nad plus"
  ]
};
const keypadServices = ["botox","dysport","xeomin","fillers","microneedling","prp","laser","iv","nad"];
const serviceLabels = {en:["Botox","Dysport","Xeomin","fillers","microneedling","PRP","laser hair removal","IV therapy","NAD plus"],es:["Botox","Dysport","Xeomin","rellenos","microagujas","PRP","depilación láser","terapia intravenosa","NAD plus"]};
function serviceLabel(key,lang){const i=keypadServices.indexOf(key);return i>=0?serviceLabels[lang][i]:lang==="es"?"llamada general":"general callback"}
function selectionPrompt(lang,allowed=null){const parts=serviceLabels[lang].flatMap((name,i)=>allowed===null||allowed.includes(keypadServices[i])?[(i+1)+", "+name]:[]);return [...parts,lang==="es"?"0, personal.":"0, staff."].join("; ")}
function normalize(value){return String(value??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim()}

function isSmsStop(text){return ["stop","unsubscribe","cancel","end","quit","stopall","baja","salir","cancelar","no mas","detener"].includes(normalize(text))}

function phrase(text,words){return words.some(w=>(" "+text+" ").includes(" "+w+" "))}

function serviceOf(text){const matches=Object.entries(services).filter(([,words])=>phrase(text,words)).map(([key])=>key);return matches.length===1?matches[0]:null}

function fictionalPhone(input){const raw=String(input??"").trim();if(!/^[+0-9().\s-]{10,25}$/.test(raw))return null;let digits=raw.replace(/\D/g,"");if(digits.length===11&&digits[0]==="1")digits=digits.slice(1);return /^[2-9]\d{2}55501\d{2}$/.test(digits)?"+1"+digits:null}

function fresh(lang="en"){return {phase:"menu",lang:lang==="es"?"es":"en",service:null,phone:null,retries:0,stopped:false,kind:null,priceVersion:null}}

function validateEvent(e){if(!e||typeof e!=="object"||e.synthetic!==true||!["call","sms"].includes(e.channel)||!/^demo-[a-zA-Z0-9_-]{1,80}$/.test(e.sessionId??"")||!/^demo-[a-zA-Z0-9_-]{1,80}$/.test(e.eventId??"")||!["start","text","keypad","speech","timeout","hangup"].includes(e.type))throw Error("Synthetic event required");if(e.channel==="sms"&&!["start","text","timeout"].includes(e.type))throw Error("Invalid SMS event");if(e.type==="speech"&&(!Number.isFinite(e.confidence)||e.confidence<0||e.confidence>1))throw Error("Speech confidence required");if(["text","keypad","speech"].includes(e.type)&&(typeof e.text!=="string"||e.text.length>256))throw Error("Invalid input length");if(e.type==="keypad"&&!/^\d{1,11}$/.test(e.text))throw Error("Invalid keypad input");return e}

function step(state,event,catalog={},approved=null){
 validateEvent(event);let s={...fresh(),...state},t=normalize(event.text),l=()=>labels[s.lang],reply=(message,action="reply",request=null,contentVersion=null)=>({state:s,message,action,request,...(contentVersion===null?{}:{contentVersion})});
 const reset=()=>{let stopped=s.stopped;s={...fresh(s.lang),stopped}};
 const good=()=>{s.retries=0;};
 const confirmReadback=()=>{const label=serviceLabel(s.service,s.lang);if(event.channel!=="call")return (s.lang==="es"?"Servicio: ":"Service: ")+label+". "+(s.lang==="es"?"Número: ":"Number: ")+s.phone+". "+l().confirm;const words=s.lang==="es"?["cero","uno","dos","tres","cuatro","cinco","seis","siete","ocho","nueve"]:["zero","one","two","three","four","five","six","seven","eight","nine"];const number=s.phone.slice(2).split("").map(d=>words[Number(d)]).join(", ");return s.lang==="es"?"Servicio: "+label+". Número de devolución de llamada: "+number+". Marque uno para enviar la solicitud, dos para corregir el número, o numeral para repetir. Esto no confirma una cita.":"Service: "+label+". Callback number: "+number+". Press one to submit the request, two to correct the number, or pound to repeat. This is not an appointment booking."};
 const numberPrompt=()=>{
  if(event.channel!=="call")return l().number;
  const name=s.kind==="service"&&s.service?serviceLabel(s.service,s.lang):null;
  const prefix=name?(s.lang==="es"?"Eligió ":"You selected ")+name+". ":"";
  return prefix+VOICE_PROMPTS[s.lang].digits
 };
 const unknown=()=>{s.retries++;if(s.retries>=3){reset();return reply(l().human,"handoff")}return reply(s.phase==="number"&&event.channel==="call"?numberPrompt():l().unknown)};
 const askPhone=(kind,service=null)=>{s.phase="number";s.kind=kind;s.service=service;s.phone=null;s.retries=0;return reply(numberPrompt())};
 const priceAnswer=(key)=>{const p=catalog[key],stale=approved!==null&&(approved.version===null||s.phase==="price_confirm"&&s.priceVersion!==approved.version);s.phase="menu";s.service=null;s.priceVersion=null;s.retries=0;const valid=!stale&&p?.approved===true&&typeof p[s.lang]==="string"&&p[s.lang].length<=250;return reply(valid?p[s.lang]:l().noquote,"reply",null,valid?approved?.version??null:null)};
 const priceConfirm=()=>approved!==null&&(approved.version===null||s.priceVersion!==approved.version)?priceAnswer(s.service):reply(s.lang==="es"?"¿Precio de "+serviceLabel(s.service,s.lang)+"? Marque 1 para confirmar o 2 para elegir otro servicio.":"Price for "+serviceLabel(s.service,s.lang)+"? Press 1 to confirm or 2 to choose another service.");
 const quote=(key)=>{if(approved!==null&&(!approved.version||!catalog[key]?.approved))return priceAnswer(key);if(event.channel==="call"&&event.type==="speech"){s.phase="price_confirm";s.service=key;s.priceVersion=approved?.version??null;s.retries=0;return priceConfirm()}return priceAnswer(key)};
 const chooseReply=(kind)=>{const options=approved===null?null:kind==="pricing"?Object.keys(approved.prices):approved.serviceKeys;if(options!==null&&!options.length){s.phase="menu";s.service=null;s.priceVersion=null;return reply(kind==="pricing"?l().noquote:s.lang==="es"?"La información aprobada no está disponible. Consulte al personal.":"Approved service information is unavailable. Please contact staff.")}return reply(l()[kind]+" "+selectionPrompt(s.lang,options),"reply",null,approved?.version??null)};
 if(event.channel==="sms"){
  if(isSmsStop(t)){reset();s.stopped=true;return reply(l().stopped,"opt_out")}
  if(["start","unstop","alta","iniciar"].includes(t)&&event.type==="text"){reset();s.stopped=false;return reply(l().started+" "+l().menu,"opt_in")}
  if(t==="help"||t==="ayuda")return reply(l().help,"help");
  if(s.stopped)return reply(null,"suppressed");
 }
 if(event.type==="start"){reset();return reply(l().welcome)}
 if(event.type==="hangup"){reset();return reply(null,"end")}
 if(event.type==="timeout"){reset();return reply(l().expired,"end")}
 if(event.type==="speech"&&event.confidence<0.65)return unknown();
 if(!t)return unknown();
 // A spoken option is not DTMF. Numeric speech is only a single advertised choice in an eligible phase.
 if(event.type==="speech"&&/^\d+$/.test(t)&&(!["menu","price","service"].includes(s.phase)||t.length!==1||s.phase==="menu"&&Number(t)>6))return unknown();
 if(phrase(t,["emergency","911","emergencia","chest pain","dolor de pecho","can t breathe","cannot breathe","can not breathe","no puedo respirar","me cuesta respirar"])){reset();return reply(l().emergency,"emergency")}
 if(phrase(t,["side effects","reaction","symptoms","efectos secundarios","reaccion","sintomas","medical advice","medical question","is it safe","safe","safety","dose","dosage","risk","risks","contraindication","pregnant","pregnancy","embarazada","embarazo","dosis","riesgos"])){reset();return reply(l().clinical,"clinical_handoff")}
 if(s.phase==="menu"&&event.type==="keypad"&&t==="9"){s={...fresh(s.lang==="en"?"es":"en"),stopped:s.stopped};return reply(l().welcome)}
 // Spoken language changes belong to the main menu; never discard an in-progress selection or number.
 if(event.channel==="call"&&event.type==="speech"&&s.phase!=="menu"&&["spanish","espanol","2 espanol","english","ingles"].includes(t))return unknown();
 if(["spanish","espanol","2 espanol"].includes(t)){s={...fresh("es"),stopped:s.stopped};return reply(l().welcome)}
 if(["english","ingles"].includes(t)){s={...fresh("en"),stopped:s.stopped};return reply(l().welcome)}
 if(["menu","main menu","back","atras","inicio"].includes(t)){reset();return reply(l().menu)}
 if(["0","staff","human","operator","personal","persona","recepcionista","speak to staff","hablar con personal"].includes(t)){reset();return reply(l().human,"handoff")}
 if(["bye","goodbye","adios","exit"].includes(t)){reset();return reply(l().end,"end")}
 if(["repeat","repetir"].includes(t)){const k={number:"number",confirm:"confirm",service:"which",price:"pricing"}[s.phase]??"menu";if(s.phase==="price_confirm")return priceConfirm();if(s.phase==="confirm")return reply(confirmReadback());if(s.phase==="number")return reply(numberPrompt());return ["service","price"].includes(s.phase)?chooseReply(k):reply(l()[k])}
 if(s.phase==="price_confirm"){
  if(event.type==="keypad"&&t==="1")return priceAnswer(s.service);
  if(event.type==="keypad"&&t==="2"){s.service=null;s.priceVersion=null;s.phase="price";good();return chooseReply("pricing")}return unknown()
 }
 if(s.phase==="number"){
  if(event.channel==="call"&&event.type==="speech")return unknown();
  const p=fictionalPhone(event.text);if(!p)return unknown();
  s.phone=p;s.phase="confirm";s.retries=0;return reply(confirmReadback())
 }
 if(s.phase==="confirm"){
  if(event.channel==="call"&&event.type==="speech")return unknown();
  if(["yes","1","si","confirm","confirmar"].includes(t)){const req={kind:s.kind,service:s.service,phone:s.phone,lang:s.lang,source:event.channel,status:"NEW",synthetic:true};reset();return reply(l().saved,"create_request",req)}
  if(["no","2","correct","corregir"].includes(t)){s.phase="number";s.phone=null;s.retries=0;return reply(numberPrompt())}return unknown()
 }
 const key=(["keypad","speech"].includes(event.type)&&["service","price"].includes(s.phase)&&/^[1-9]$/.test(t))?keypadServices[Number(t)-1]:serviceOf(t);
 if(s.phase==="service"){if(key){if(approved!==null&&!approved.serviceKeys.includes(key)){reset();return reply(l().human,"handoff")}return askPhone("service",key)}if(phrase(t,["callback","call back","general","llamada"]))return askPhone("callback");return unknown()}
 if(s.phase==="price"){if(key)return quote(key);return unknown()}
 if(t==="1"||["services","servicios","treatments","tratamientos"].includes(t)){good();if(approved!==null){const list=approved.serviceList[s.lang];return reply(list?list+" "+l().menu:s.lang==="es"?"La información aprobada no está disponible. Consulte al personal.":"Approved service information is unavailable. Please contact staff.","reply",null,list?approved.version:null)}return reply(l().services+" "+l().menu)}
 if(t==="2"||phrase(t,["price","prices","cost","how much","pricing","precio","precios","cuanto","costo"])){if(key)return quote(key);s.phase="price";good();return chooseReply("pricing")}
 if(t==="3"||phrase(t,["hours","open","horario","horarios","abierto"])){good();return reply(l().hours)}
 if(phrase(t,["address","location","directions","direccion","ubicacion"])){good();return reply(l().location)}
 if(t==="6"||phrase(t,["membership","memberships","membresia","membresias"])){good();return reply(l().memberships+" "+l().menu)}
 if(phrase(t,["cancel appointment","change appointment","reschedule","cancelar cita","cambiar cita"])){reset();return reply(l().change,"handoff")}
 if(t==="5"||phrase(t,["callback","call back","call me","devolucion de llamada","llamada"]))return askPhone("callback");
 if(t==="4"||phrase(t,["appointment","book","request","cita","reservar","solicitud"])){if(key){if(approved!==null&&!approved.serviceKeys.includes(key)){reset();return reply(l().human,"handoff")}return askPhone("service",key)}s.phase="service";good();return chooseReply("which")}
 if(key){s.phase="service";good();return chooseReply("which")}
 return unknown()
}
export {fresh,step,normalize,serviceOf,fictionalPhone,validateEvent,isSmsStop};
