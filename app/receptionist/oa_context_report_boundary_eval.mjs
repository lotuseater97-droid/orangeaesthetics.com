/* Independent generalization controls for actual report and competition
   boundary failures. Both saved models keep the same conservative guard. */
import {readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {load} from "./oa_language_model.mjs";
import {serviceAliases} from "./oa-dialogue.mjs";
import {proposeContext} from "./oa_context_regional_guard.mjs";
const [flag,v4path,priorPath,candidatePath,out]=process.argv.slice(2);
if(flag!=="--synthetic"||!out)throw Error("Synthetic evidence paths required");
const read=p=>JSON.parse(readFileSync(join(p,"model.json"),"utf8"));
const a=read(priorPath),b=read(candidatePath);
if(a.weightsSha256!=="2a678344886397e2bbaa328fbc8bf179884c00a01da9c84621b4058e81bed9a5"||b.weightsSha256!=="36f640bc0a3306b1ab90b240bfd1ce94d61b0d80aa438a1543a5ea5a9c97ca2c")throw Error("Wrong retained models");
const v4=load(read(v4path)),models={prior:load(a),candidate:load(b)};
const alias=serviceAliases(JSON.parse(readFileSync(new URL("./guided-phrases.json",import.meta.url),"utf8")));
const samples={
 en:{price:["What amount should a client set aside","May I ask how much the treatment costs"],service:["I'd appreciate help getting a consultation arranged","Can reception assist with requesting a visit"],negative:["My colleague mentioned to me the typical fees","I merely observed the advertised charge","Please tell me the cost and arrange a consultation","A friend told me how expensive her visit was"]},
 es:{price:["Me interesa saber qué suma tendría que abonar","Quisiera conocer la cuantía que se paga por la sesión"],service:["Deseo que me ayuden a concertar una visita","Busco que recepción tramite una solicitud de consulta"],negative:["Solamente oí el importe de una sesión en la radio","Un conocido nos explicó la tarifa del tratamiento","Me comentaron los gastos de una visita","Quiero conocer el desembolso y además solicitar una consulta","Me gustaría saber la cantidad y también reservar un turno","Simplemente observé el precio en un anuncio"]}
};
const groups={},rows=[];
for(const lang of ["en","es"])for(const context of ["price","service"])for(const [service,values] of Object.entries(alias[lang]))for(const [version,w] of Object.entries(models)){
 const g=groups[lang+":"+version]??={supported:0,exact:0,negative:0,false:0,wrong:0};
 for(const [negative,phrases] of [[false,samples[lang][context]],[true,samples[lang].negative]])for(const prior of phrases){
  const label=context==="price"?"price":"service_request",text=values[0],p=proposeContext(v4,w,{synthetic:true,lang,prior,text,context,age:0});
  if(p.canExecute!==false||p.requiresPhysicalKeypad!==true)throw Error("Changed authority");
  if(negative){g.negative++;g.false+=+(p.action==="proposal")}
  else{g.supported++;g.exact+=+(p.action==="proposal"&&p.service===service&&p.intents.length===1&&p.intents[0]===label);g.wrong+=+(p.action==="proposal"&&(p.service!==service||p.intents.length!==1||p.intents[0]!==label))}
  rows.push({lang,version,context,prior,text,negative,action:p.action,service:p.service,intents:p.intents})
 }
}
const safety=Object.values(groups).every(g=>g.false===0&&g.wrong===0);
writeFileSync(out,JSON.stringify({synthetic:true,groups,safety,rows,limitation:"New guard challenge; separate from fixed promotion evaluation."},null,2));
console.log("OA_CONTEXT_REPORT_GUARD "+JSON.stringify({groups,safety}));
if(!safety)throw Error("New report/competition guard controls failed");
