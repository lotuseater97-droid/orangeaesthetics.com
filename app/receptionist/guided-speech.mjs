/* Shared exact-phrase interpretation for guided offline speech; never fuzzy-match brands. */
import {readFileSync} from "node:fs";
import {normalize} from "./engine.mjs";
const definitions=JSON.parse(readFileSync(new URL("./guided-phrases.json",import.meta.url),"utf8"));
export const SPEECH_CONTEXTS=Object.freeze(["legacy","menu","price","service","restricted"]);
export function contextFor(phase){return ["menu","price","service"].includes(phase)?phase:"restricted"}
export function phraseMap(lang,context){
 if(!["en","es"].includes(lang)||!SPEECH_CONTEXTS.includes(context)||context==="legacy")throw Error("Invalid guided context");
 const groups=[definitions.common[lang]];
 if(context==="menu")groups.push(definitions.menu[lang]);
 if(context==="price"||context==="service")groups.push(definitions.selection[lang]);
 if(["menu","price","service"].includes(context))groups.push(Object.fromEntries(Object.entries(definitions.numbers[lang]).filter(([digit])=>context!=="menu"||Number(digit)<=6)));
 if(context==="service")groups.push(lang==="en"?{callback:["callback","general callback","call me back"]}:{llamada:["llamada","devolución de llamada"]});
 const map=new Map();
 for(const group of groups)for(const [canonical,phrases] of Object.entries(group))for(const phrase of phrases){
  const key=normalize(phrase);
  if(map.has(key)&&map.get(key)!==canonical)throw Error("Ambiguous guided phrase");
  map.set(key,canonical)
 }
 return map
}
const maps=new Map();
export function guidedText({text,confidence,synthetic},lang,context){
 if(synthetic!==true||typeof text!=="string"||text.length>256||!Number.isFinite(confidence)||confidence<.65||confidence>1||text.toLowerCase().includes("[unk]"))return "";
 const key=lang+":"+context;
 if(!maps.has(key))maps.set(key,phraseMap(lang,context));
 return maps.get(key).get(normalize(text))??""
}
export function guidedPrompt(lang,phase){
 if(phase==="menu")return lang==="es"?"Diga una opción corta o su número: 1 servicios, 2 precios, 3 horario, 4 solicitud de cita, 5 llamada, 6 membresías, o 0 personal. También puede usar el teclado.":"Say one short choice or its option number: 1 services, 2 pricing, 3 hours, 4 appointment request, 5 callback, 6 memberships, or 0 staff. You can also use your keypad.";
 if(phase==="price"||phase==="service")return lang==="es"?"Diga solo el nombre del tratamiento o su número anunciado, o marque ese número. Si no lo reconoce, marque 0 para hablar con el personal.":"Say only the treatment name or its announced option number, or press that number. If it is not recognized, press 0 for staff.";
 return lang==="es"?"Use el teclado para continuar, o diga personal.":"Use the keypad to continue, or say staff."
}
