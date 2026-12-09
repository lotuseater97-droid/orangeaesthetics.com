/* Shared exact-phrase interpretation for guided offline speech; never fuzzy-match brands. */
import {readFileSync} from "node:fs";
import {normalize} from "./engine.mjs";
const definitions=JSON.parse(readFileSync(new URL("./guided-phrases.json",import.meta.url),"utf8"));
export const SPEECH_CONTEXTS=Object.freeze(["legacy","menu","price","service","restricted"]);
export function contextFor(phase){return ["menu","price","service"].includes(phase)?phase:"restricted"}
export function phraseMap(lang,context){
 if(!["en","es"].includes(lang)||!SPEECH_CONTEXTS.includes(context)||context==="legacy")throw Error("Invalid guided context");
 const groups=[context==="menu"?definitions.common[lang]:Object.fromEntries(Object.entries(definitions.common[lang]).filter(([key])=>!["english","spanish","ingles","espanol"].includes(key)))];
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
 // Transcribers may write a spoken number as a digit. Only an entire, exact localized
 // menu/selection option is allowed, never contact numbers or confirmations.
 if(["menu","price","service"].includes(context)){
  const cleaned=text.trim().normalize("NFC").toLowerCase();
  const numeric=cleaned.match(lang==="en"?/^(?:(?:option|number)\s+)?([0-9])[.!?]?$/:/^(?:(?:opción|opcion|número|numero)\s+)?([0-9])[.!?]?$/);
  if(numeric&&(context!=="menu"||Number(numeric[1])<=6))return numeric[1]
 }
 return maps.get(key).get(normalize(text))??""
}
export function guidedPrompt(lang,phase){
 if(phase==="menu")return lang==="es"?"Diga un número o use el teclado. Numeral repite el menú.":"Say one number or use the keypad. Pound repeats the menu.";
 if(phase==="price"||phase==="service")return lang==="es"?"Diga solo el número anunciado o márquelo. Marque numeral para repetir las opciones, o cero para hablar con el personal.":"Say just the announced option number or press it. Press pound to repeat the choices, or zero for staff.";
 return lang==="es"?"Use el teclado para continuar, o diga personal.":"Use the keypad to continue, or say staff."
}
