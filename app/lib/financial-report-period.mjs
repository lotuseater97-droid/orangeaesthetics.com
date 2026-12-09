// Calendar periods are Pacific business dates; today's incomplete period is explicitly clipped.
import {businessLocalTime} from './business-local-time.mjs';
const day=86400000;
const date=v=>{
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))throw RangeError('Valid business date required');
 const t=Date.parse(v+'T00:00:00Z');
 if(!Number.isFinite(t)||new Date(t).toISOString().slice(0,10)!==v||v<'2000-01-01'||v>'2099-12-31')throw RangeError('Valid business date required');
 return t;
};
const iso=t=>new Date(t).toISOString().slice(0,10);
export function financialReportPeriod({period='month',anchor=null,start=null,end=null}={},now=Date.now()){
 const today=businessLocalTime(now).slice(0,10),todayTime=date(today);
 if(!['day','week','month','quarter','year','custom'].includes(period))throw RangeError('Unsupported reporting period');
 if(period==='custom'){
  if(anchor!==null||date(start)>date(end)||date(end)>todayTime||(date(end)-date(start))/day>3660)throw RangeError('Custom period must be historical and at most ten years');
  return {period,start,end,requested_end:end,today,partial_period:end===today};
 }
 if(start!==null||end!==null)throw RangeError('Use the custom period for explicit dates');
 const at=date(anchor??today);
 if(at>todayTime)throw RangeError('Future reporting anchor unavailable');
 const d=new Date(at),y=d.getUTCFullYear(),m=d.getUTCMonth();let first,last;
 if(period==='day')first=last=at;
 if(period==='week'){first=at-((d.getUTCDay()+6)%7)*day;last=first+6*day;}
 if(period==='month'){first=Date.UTC(y,m,1);last=Date.UTC(y,m+1,1)-day;}
 if(period==='quarter'){const q=Math.floor(m/3)*3;first=Date.UTC(y,q,1);last=Date.UTC(y,q+3,1)-day;}
 if(period==='year'){first=Date.UTC(y,0,1);last=Date.UTC(y+1,0,1)-day;}
 return {period,start:iso(first),end:iso(Math.min(last,todayTime)),requested_end:iso(last),today,partial_period:last>=todayTime};
}
