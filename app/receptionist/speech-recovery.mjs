/* Experimental second local decoder after exact primary rejection. Synthetic only. */
import {guidedText} from "./guided-speech.mjs";
import {serviceOf} from "./engine.mjs";
const eligible=new Set(["menu","price","service"]);
const empty=()=>({synthetic:true,text:"",confidence:0});
const serviceKeys=["botox","dysport","xeomin","fillers","microneedling","prp","laser","iv","nad"];
// Exact accepted command -> service identity. Never infer a brand from raw free-form text.
export function selectionKey(command,context){
 if(["price","service"].includes(context)){
  if(/^[1-9]$/.test(command))return serviceKeys[Number(command)-1];
  return serviceOf(command)
 }
 if(context==="menu"&&/^(price|precio) /.test(command))return serviceOf(command);
 return null
}
export function recoverSpeech(primary,secondary,lang,context,strategy="recover"){
 if(!["recover","guarded"].includes(strategy)||!["en","es"].includes(lang)||!["menu","price","service","restricted"].includes(context))throw Error("Invalid guided context");
 const a=guidedText(primary??empty(),lang,context);
 const aKey=selectionKey(a,context);
 const b=eligible.has(context)?guidedText(secondary??empty(),lang,context):"";
 if(a){
  if(strategy==="guarded"&&aKey&&selectionKey(b,context)!==aKey)return {result:empty(),source:"disagreement",command:""};
  return {result:primary,source:"primary",command:a}
 }
 if(!eligible.has(context))return {result:empty(),source:"rejected",command:""};
 if(b){if(strategy==="guarded"&&selectionKey(b,context))return {result:empty(),source:"disagreement",command:""};return {result:secondary,source:"secondary",command:b}}
 return {result:empty(),source:"rejected",command:""}
}
export function createGuidedRecovery({synthetic,primary,secondary,strategy="recover"}={}){
 if(synthetic!==true||!["recover","guarded"].includes(strategy)||typeof primary!=="function"||typeof secondary!=="function")throw Error("Explicit synthetic recognition functions required");
 return async req=>{
  if(req?.synthetic!==true||!["en","es"].includes(req.lang)||!["menu","price","service","restricted"].includes(req.context))throw Error("Invalid synthetic recognition context");
  const first=await primary(req);
  const command=guidedText(first,req.lang,req.context);
  if(!eligible.has(req.context)||command&&(strategy==="recover"||!selectionKey(command,req.context)))return recoverSpeech(first,null,req.lang,req.context,strategy);
  let second;try{second=await secondary(req)}catch{return recoverSpeech(first,null,req.lang,req.context,strategy)}
  return recoverSpeech(first,second,req.lang,req.context,strategy)
 }
}
