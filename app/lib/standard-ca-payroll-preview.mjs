// Standard nonexempt hourly simulation only. Not an employer classification, legal determination,
// payroll disbursement or approval of a workweek. Sources: DIR DLSE overtime, meal and rest FAQs.
// Fixed Monday-Sunday Pacific calendar fixture; cross-midnight and DST weeks require separate review.
import {clockEvent,clockSummary} from './staff-clock.mjs';
import {businessLocalTime,parseBusinessLocalTime} from './business-local-time.mjs';
import {payRateOn} from './staff-pay-rates.mjs';
const minute=60000,day=86400000;
export const standardClockActions=Object.freeze(['in','break-start','break-end','out','rest-start','rest-end']);
const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
const dateOf=t=>businessLocalTime(t).slice(0,10);
const iso=t=>new Date(t).toISOString();
export function validateStaffClock(events,staff_id){
 if(!Array.isArray(events)||events.length>20000)throw Error('Invalid fixture clock history');
 let core=[],rest=false,last=-Infinity,shift=null,meal=null,restAt=null;
 const sessions=[];
 for(const e of events){
  const t=Date.parse(e.instant);
  if(e.staff_id!==staff_id||!standardClockActions.includes(e.action)||!Number.isFinite(t)||t<=last)throw Error('Invalid clock sequence');
  last=t;const state=core.at(-1)?.action??'out';
  if(e.action==='rest-start'){
   if(rest||!['in','break-end'].includes(state))throw Error('Paid rest must begin during paid work');
   rest=true;restAt=t;continue;
  }
  if(e.action==='rest-end'){
   if(!rest||!shift)throw Error('No paid rest underway');
   rest=false;shift.rests.push({start:restAt,end:t});restAt=null;continue;
  }
  if(rest)throw Error('Close the paid rest before another clock action');
  core=clockEvent(core,staff_id,e.action,e.instant);
  if(e.action==='in')shift={start:t,meals:[],rests:[]};
  if(e.action==='break-start')meal=t;
  if(e.action==='break-end'){shift.meals.push({start:meal,end:t});meal=null;}
  if(e.action==='out'){sessions.push({...shift,end:t});shift=null;}
 }
 return {status:rest?'paid_rest':clockSummary(core,staff_id).status,completed:clockSummary(core,staff_id).completed,sessions,open_since:shift?iso(shift.start):null};
}
export function previewStandardWeek({staff_id,events,rates,week_start,splitOvernight=false}){
 if(!validDate(week_start)||new Date(week_start+'T00:00:00Z').getUTCDay()!==1)throw Error('A Monday workweek start is required');
 const base=Date.parse(week_start+'T00:00:00Z'),dates=Array.from({length:7},(_,n)=>iso(base+n*day).slice(0,10)),next=iso(base+7*day).slice(0,10);
 const start=Date.parse(parseBusinessLocalTime(week_start+'T00:00')),end=Date.parse(parseBusinessLocalTime(next+'T00:00'));
 const clock=validateStaffClock(events,staff_id),flags=[];
 if(end-start!==7*day)flags.push('DST_WORKWEEK_REVIEW');
 if(clock.open_since&&Date.parse(clock.open_since)<end)flags.push('OPEN_CLOCK_SESSION');
 const groups=dates.map(date=>({date,sessions:[],overnight:false})),overnight=[];
 const following=d=>iso(Date.parse(d+'T00:00:00Z')+day).slice(0,10);
 const midnight=d=>Date.parse(parseBusinessLocalTime(d+'T00:00'));
 for(const s of clock.sessions){
  if(s.end<=start||s.start>=end)continue;
  if(dateOf(s.start)!==dateOf(s.end)||s.start<start||s.end>end){
   if(!splitOvernight){flags.push('CROSS_MIDNIGHT_REVIEW');continue;}
   const first=dateOf(s.start),second=following(first),boundary=midnight(second);
   // Only ordinary one-midnight sessions on two fixed 24-hour Pacific days. No split break,
   // DST, multi-day shift, or alternate workday policy is inferred.
   if(end-start!==7*day||boundary-midnight(first)!==day||midnight(following(second))-boundary!==day||s.end>midnight(following(second))||s.end-s.start>day||[...s.meals,...s.rests].some(b=>b.start<boundary&&b.end>boundary)){flags.push('CROSS_MIDNIGHT_REVIEW');continue;}
   const pieces=[{date:first,start:s.start,end:Math.min(boundary,s.end)},{date:second,start:boundary,end:s.end}].filter(x=>x.end>x.start);
   overnight.push({start:iso(s.start),end:iso(s.end),meals:s.meals.map(b=>({start:iso(b.start),end:iso(b.end)})),rests:s.rests.map(b=>({start:iso(b.start),end:iso(b.end)})),segments:pieces.map(x=>({date:x.date,start:iso(x.start),end:iso(x.end)}))});
   for(const piece of pieces){const group=groups.find(g=>g.date===piece.date);if(!group)continue;
    group.overnight=true;group.sessions.push({start:piece.start,end:piece.end,meals:s.meals.filter(b=>b.start>=piece.start&&b.end<=piece.end),rests:s.rests.filter(b=>b.start>=piece.start&&b.end<=piece.end)});
   }
   continue;
  }
  groups[dates.indexOf(dateOf(s.start))].sessions.push(s);
 }
 let weeklyRegular=0;
 const daily=groups.map((g,index)=>{
  let worked=0;const meals=[],rests=[];
  for(const s of g.sessions){
   for(const m of s.meals){
    const prior=s.meals.filter(x=>x.start<m.start).reduce((n,x)=>n+x.end-x.start,0);
    meals.push({start:iso(m.start),minutes:(m.end-m.start)/minute,worked_before_minutes:(worked+m.start-s.start-prior)/minute});
   }
   for(const r of s.rests)rests.push({start:iso(r.start),minutes:(r.end-r.start)/minute});
   worked+=s.end-s.start-s.meals.reduce((n,m)=>n+m.end-m.start,0);
  }
  const seventh=index===6&&groups.slice(0,6).every(x=>x.sessions.some(s=>s.end-s.start-s.meals.reduce((n,m)=>n+m.end-m.start,0)>0));
  let regular=seventh?0:Math.min(worked,480*minute),double=Math.max(0,worked-(seventh?480:720)*minute),overtime=worked-regular-double;
  const weeklyExtra=Math.max(0,weeklyRegular+regular-2400*minute);regular-=weeklyExtra;overtime+=weeklyExtra;weeklyRegular+=regular;
  const issues=[];
  const qualifying=meals.filter(m=>m.minutes>=30);
  if(worked>300*minute&&!qualifying.some(m=>m.worked_before_minutes<=300))issues.push('FIRST_MEAL_REVIEW');
  if(worked>600*minute&&(qualifying.length<2||qualifying[1].worked_before_minutes>600))issues.push('SECOND_MEAL_REVIEW');
  if(meals.some(m=>m.minutes<30))issues.push('SHORT_MEAL_REVIEW');
  const requiredRest=worked<210*minute?0:Math.ceil(Math.max(0,worked/minute-120)/240);
  if(rests.filter(r=>r.minutes>=10).length<requiredRest)issues.push('REST_PERIOD_REVIEW');
  if(g.overnight)issues.push('OVERNIGHT_MEAL_REST_REVIEW');
  return {date:g.date,worked_ms:worked,regular_ms:regular,overtime_ms:overtime,doubletime_ms:double,meal_records:meals,paid_rest_records:rests,required_rest_count:requiredRest,issues};
 });
 const sum=k=>daily.reduce((n,d)=>n+d[k],0),worked=sum('worked_ms'),regular=sum('regular_ms'),overtime=sum('overtime_ms'),doubletime=sum('doubletime_ms');
 const effective=daily.filter(d=>d.worked_ms>0).map(d=>payRateOn(rates,staff_id,d.date)?.hourly_cents??null);
 let rate=null;if(worked>0){if(effective.some(v=>v===null))flags.push('MISSING_RATE');else if(new Set(effective).size!==1)flags.push('MULTIPLE_RATE_REVIEW');else rate=effective[0];}
 if(daily.some(d=>d.issues.length))flags.push('MEAL_REST_REVIEW');
 const structural=flags.some(f=>f!=='MEAL_REST_REVIEW');
 const wages=structural?null:worked===0?0:Math.round((regular+1.5*overtime+2*doubletime)*rate/3600000);
 if(wages!==null&&!Number.isSafeInteger(wages))throw Error('Wage estimate exceeds safe range');
 return {staff_id,week_start,week_end:dates[6],workday_policy:'synthetic Pacific calendar day; Monday-Sunday',worked_minutes:worked/minute,regular_minutes:regular/minute,overtime_minutes:overtime/minute,doubletime_minutes:doubletime/minute,hourly_cents:rate,base_and_overtime_cents:wages,daily,flags:[...new Set(flags)],...(splitOvernight&&overnight.length?{overnight_sessions:overnight}:{}),meal_rest_premiums:'owner_review_required',payroll_disbursement:false};
}

 // Supported exception only: established hourly rates effective by workday, no other remuneration.
 // CA DIR DLSE overtime FAQ, weighted average example:
 // https://www.dir.ca.gov/dlse/FAQ_Overtime.htm
 // Exact rational math avoids rounding the regular rate before computing the premium.
 const rounded=(n,d)=>{const value=Number((2n*n+d)/(2n*d));if(!Number.isSafeInteger(value)||value<0)throw Error('Wage estimate exceeds safe range');return value;};
 export function weightedHourlyCandidate(w,rates){
  if(!w.flags.includes('MULTIPLE_RATE_REVIEW')||w.flags.some(f=>!['MULTIPLE_RATE_REVIEW','MEAL_REST_REVIEW'].includes(f)))return null;
  const daily=w.daily.filter(d=>d.worked_ms>0).map(d=>{
   const r=payRateOn(rates,w.staff_id,d.date);
   if(!r||!Number.isSafeInteger(r.hourly_cents)||r.hourly_cents<1||r.hourly_cents>100000||!Number.isSafeInteger(d.worked_ms))throw Error('Invalid reviewed hourly evidence');
   return {date:d.date,rate_id:r.id??null,effective_date:r.effective_date,hourly_cents:r.hourly_cents,worked_ms:d.worked_ms};
  });
  const numerator=daily.reduce((n,d)=>n+BigInt(d.worked_ms)*BigInt(d.hourly_cents),0n),denominator=daily.reduce((n,d)=>n+BigInt(d.worked_ms),0n);
  if(denominator<=0n||new Set(daily.map(d=>d.hourly_cents)).size<2)throw Error('Distinct effective hourly rates required');
  const halfPremiumMs=w.daily.reduce((n,d)=>n+BigInt(d.overtime_ms)+2n*BigInt(d.doubletime_ms),0n),hour=3600000n;
  const straight=rounded(numerator,hour),overtimePremium=rounded(numerator*halfPremiumMs,2n*denominator*hour);
  const base=rounded(numerator*(2n*denominator+halfPremiumMs),2n*denominator*hour);
  return {basis:'weighted_hourly_only',daily,regular_rate_numerator:String(numerator),regular_rate_denominator:String(denominator),display_hourly_cents:rounded(numerator,denominator),straight_time_cents:straight,overtime_premium_cents:overtimePremium,base_and_overtime_cents:base};
 }
 export function reviewedBreakPremium(w,days){
  if(!Number.isSafeInteger(days)||days<0||days>14)throw Error('Invalid premium days');
  return w.rate_calculation?rounded(BigInt(w.rate_calculation.regular_rate_numerator)*BigInt(days),BigInt(w.rate_calculation.regular_rate_denominator)):days*w.hourly_cents;
 }
