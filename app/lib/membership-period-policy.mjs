// Shared monthly period boundary and reference plan quantities; not provider authorization.
import {readFileSync} from 'node:fs';
export const membershipPeriodPlans=Object.freeze(JSON.parse(readFileSync(new URL('../catalog.json',import.meta.url),'utf8')).memberships.map(p=>Object.freeze({code:p.code,price_cents:p.price_cents,credits:p.credits})));
export function nextMonth(ms){
 const a=new Date(ms),d=a.getUTCDate();a.setUTCDate(1);a.setUTCMonth(a.getUTCMonth()+1);
 const end=new Date(a);end.setUTCMonth(end.getUTCMonth()+1);end.setUTCDate(0);
 a.setUTCDate(Math.min(d,end.getUTCDate()));return a.toISOString();
}
