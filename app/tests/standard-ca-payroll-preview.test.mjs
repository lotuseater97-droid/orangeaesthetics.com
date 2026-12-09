import test from 'node:test';
import assert from 'node:assert/strict';
import {previewStandardWeek,validateStaffClock,weightedHourlyCandidate,reviewedBreakPremium} from '../lib/standard-ca-payroll-preview.mjs';
const id='fixture-staff',week_start='2026-12-07',rates=[{staff_id:id,effective_date:week_start,hourly_cents:2000}];
const punch=(day,action,hour,minute=0)=>({staff_id:id,action,instant:new Date(Date.UTC(2026,11,7+day,hour+8,minute)).toISOString()});
const shift=(d,hours)=>[punch(d,'in',6),punch(d,'out',6+hours)];
const calc=events=>previewStandardWeek({staff_id:id,week_start,rates,events});
test('daily overtime and double time without deducting paid rest',()=>{
 const events=[punch(0,'in',6),punch(0,'rest-start',8),punch(0,'rest-end',8,10),punch(0,'break-start',11),punch(0,'break-end',11,30),punch(0,'out',19,30)];
 const p=calc(events);assert.equal(p.worked_minutes,780);assert.equal(p.regular_minutes,480);assert.equal(p.overtime_minutes,240);assert.equal(p.doubletime_minutes,60);assert.equal(p.base_and_overtime_cents,32000);assert.ok(p.flags.includes('MEAL_REST_REVIEW'));assert.equal(p.daily[0].required_rest_count,3);
});
test('weekly overtime is added only to remaining regular hours, seventh day receives premium classification',()=>{
 const p=calc([shift(0,10),shift(1,8),shift(2,8),shift(3,8),shift(4,8),shift(5,2),shift(6,10)].flat());
 assert.equal(p.regular_minutes,2400);assert.equal(p.overtime_minutes,720);assert.equal(p.doubletime_minutes,120);
 assert.equal(p.base_and_overtime_cents,124000);
});
test('paid rest never overlaps unpaid meal or clock out',()=>{
 assert.throws(()=>validateStaffClock([punch(0,'in',6),punch(0,'rest-start',8),punch(0,'out',9)],id),/Close the paid rest/);
 assert.equal(validateStaffClock([punch(0,'in',6),punch(0,'rest-start',8)],id).status,'paid_rest');
});
test('missing rate and cross-midnight sessions block automated wage calculation',()=>{
 assert.equal(previewStandardWeek({staff_id:id,week_start,rates:[],events:shift(0,8)}).base_and_overtime_cents,null);
 const cross=calc([punch(0,'in',22),punch(1,'out',6)]);assert.ok(cross.flags.includes('CROSS_MIDNIGHT_REVIEW'));assert.equal(cross.base_and_overtime_cents,null);
});

test('ordinary overnight candidate preserves elapsed hours and separately flags meal/rest review',()=>{
 const events=[punch(0,'in',22),punch(1,'break-start',2),punch(1,'break-end',2,30),punch(1,'out',7)];
 const p=previewStandardWeek({staff_id:id,week_start,rates,events,splitOvernight:true});
 assert.equal(p.worked_minutes,510);assert.equal(p.daily[0].worked_ms,120*60000);assert.equal(p.daily[1].worked_ms,390*60000);assert.equal(p.base_and_overtime_cents,17000);
 assert.ok(p.daily[0].issues.includes('OVERNIGHT_MEAL_REST_REVIEW'));assert.ok(p.daily[1].issues.includes('OVERNIGHT_MEAL_REST_REVIEW'));assert.equal(p.overnight_sessions.length,1);
 assert.ok(calc(events).flags.includes('CROSS_MIDNIGHT_REVIEW'));
 const splitBreak=[punch(0,'in',22),punch(0,'break-start',23,45),punch(1,'break-end',0,15),punch(1,'out',6)];
 assert.ok(previewStandardWeek({staff_id:id,week_start,rates,events:splitBreak,splitOvernight:true}).flags.includes('CROSS_MIDNIGHT_REVIEW'));
});

test('weighted hourly preview pays straight time at each rate and premium at exact weighted rate',()=>{
 const events=[shift(0,10),shift(1,10)].flat();
 const changing=[{id:'PR-1',staff_id:id,effective_date:week_start,hourly_cents:2000},{id:'PR-2',staff_id:id,effective_date:'2026-12-08',hourly_cents:3000}];
 const w=previewStandardWeek({staff_id:id,week_start,rates:changing,events});
 assert.equal(w.base_and_overtime_cents,null);assert.ok(w.flags.includes('MULTIPLE_RATE_REVIEW'));
 const c=weightedHourlyCandidate(w,changing);
 assert.equal(c.straight_time_cents,50000);assert.equal(c.overtime_premium_cents,5000);assert.equal(c.base_and_overtime_cents,55000);assert.equal(reviewedBreakPremium({...w,rate_calculation:c},2),5000);
 const uneven=previewStandardWeek({staff_id:id,week_start,rates:changing,events:[shift(0,10),shift(1,8)].flat()});
 const exact=weightedHourlyCandidate(uneven,changing);assert.equal(exact.display_hourly_cents,2444);assert.equal(exact.base_and_overtime_cents,46444);assert.equal(reviewedBreakPremium({...uneven,rate_calculation:exact},2),4889);
 assert.equal(weightedHourlyCandidate({...uneven,flags:[...uneven.flags,'DST_WORKWEEK_REVIEW']},changing),null);
});
