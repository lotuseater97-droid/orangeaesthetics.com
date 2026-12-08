
import {DemoStore} from "./store.mjs";
const store=new DemoStore(":memory:",{botox:{approved:true,en:"DEMO ONLY: example price 12 per unit, not a real quote.",es:"SOLO DEMO: precio de ejemplo 12 por unidad."}});
let count=0;
for(const [channel,text,type] of [["call","","start"],["call","How much does Botox cost?","speech"],["call","request Botox appointment","speech"],["call","2025550101","keypad"],["call","1","keypad"],["sms","Español","text"],["sms","solicitud de cita","text"],["sms","microagujas","text"],["sms","2025550102","text"],["sms","sí","text"]]){
 const r=store.handle({synthetic:true,channel,sessionId:"demo-"+channel,eventId:"demo-"+(++count),type,text,...(type==="speech"?{confidence:.95}:{})});console.log(channel+": "+text+"\n  "+r.message);
}
console.log(JSON.stringify(store.inbox(),null,2));store.close();
