/* Experimental second local decoder after exact primary rejection. Synthetic only. */
import {guidedText} from "./guided-speech.mjs";
const eligible=new Set(["menu","price","service"]);
const empty=()=>({synthetic:true,text:"",confidence:0});
export function recoverSpeech(primary,secondary,lang,context){
 if(!["en","es"].includes(lang)||!["menu","price","service","restricted"].includes(context))throw Error("Invalid guided context");
 const a=guidedText(primary??empty(),lang,context);
 if(a)return {result:primary,source:"primary",command:a};
 if(!eligible.has(context))return {result:empty(),source:"rejected",command:""};
 const b=guidedText(secondary??empty(),lang,context);
 if(b)return {result:secondary,source:"secondary",command:b};
 return {result:empty(),source:"rejected",command:""}
}
export function createGuidedRecovery({synthetic,primary,secondary}={}){
 if(synthetic!==true||typeof primary!=="function"||typeof secondary!=="function")throw Error("Explicit synthetic recognition functions required");
 return async req=>{
  if(req?.synthetic!==true||!["en","es"].includes(req.lang)||!["menu","price","service","restricted"].includes(req.context))throw Error("Invalid synthetic recognition context");
  const first=await primary(req);
  if(guidedText(first,req.lang,req.context)||!eligible.has(req.context))return recoverSpeech(first,null,req.lang,req.context);
  let second;try{second=await secondary(req)}catch{return recoverSpeech(first,null,req.lang,req.context)}
  return recoverSpeech(first,second,req.lang,req.context)
 }
}
