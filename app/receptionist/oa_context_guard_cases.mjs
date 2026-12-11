/* Additional independent guard challenge cases, no training. */
import {readFileSync} from "node:fs";
import {serviceAliases} from "./oa-dialogue.mjs";
const aliases=serviceAliases(JSON.parse(readFileSync(new URL("./guided-phrases.json",import.meta.url),"utf8")));
const samples={
 en:{price:["What is the usual fee","Could I get an approximate cost"],service:["Could someone arrange a consultation","I'd like to request a visit"],mixed:["Can I ask the fee and arrange a consultation","Could I get a quote plus request an appointment","I want to request a visit as well as get the price","Please give me a price and tell me your opening times","Can we arrange a visit and also discuss membership"],withdraw:["Please rescind my earlier consultation request","I'd like to undo the appointment request","Please drop my request for a visit","I want to call off my consultation","I wish to retract the price inquiry"]},
 es:{price:["Me puede informar sobre el coste","Quería saber cuál es la tarifa"],service:["Quisiera reservar un turno","¿Me pueden ayudar a pedir una cita?"],mixed:["Deseo saber el costo y también solicitar una consulta","Quiero pedir una cita y luego conocer el precio","Me interesa un presupuesto junto con una petición de visita","Puede decirme la tarifa y además el horario","Quisiera organizar una consulta y saber la dirección"],withdraw:["Quiero dar marcha atrás con mi solicitud","Deseo deshacer la petición de cita","Quisiera retractar la solicitud de visita","Voy a revocar mi petición de consulta","Prefiero dejar sin efecto la pregunta por el precio"]}
};
export const guardRows=[];
for(const lang of ["en","es"])for(const [context,label] of [["price","price"],["service","service_request"]]){
 const d=samples[lang],keys=Object.entries(aliases[lang]);
 for(const [j,[service,vals]] of keys.entries()){
  const text=vals[0];
  for(const prior of d[context])guardRows.push({lang,prior,text,context,age:0,labels:[label],service});
  for(const prior of [...d.mixed,...d.withdraw])guardRows.push({lang,prior,text,context,age:0,labels:["unknown"],service:null});
 }
}
