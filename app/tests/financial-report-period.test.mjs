import test from 'node:test';
import assert from 'node:assert/strict';
import {financialReportPeriod} from '../lib/financial-report-period.mjs';
const now=Date.parse('2026-12-08T07:59:00Z');
test('financial period presets use Pacific local date and clip current period',()=>{
 const expected={day:'2026-12-07',week:'2026-12-07',month:'2026-12-01',quarter:'2026-10-01',year:'2026-01-01'};
 for(const [period,start] of Object.entries(expected)){const r=financialReportPeriod({period},now);assert.equal(r.start,start);assert.equal(r.end,'2026-12-07');assert.equal(r.partial_period,true);}
 const feb=financialReportPeriod({period:'month',anchor:'2024-02-29'},now);assert.equal(feb.end,'2024-02-29');assert.equal(feb.partial_period,false);
 assert.equal(financialReportPeriod({period:'week',anchor:'2026-12-06'},now).start,'2026-11-30');
});
test('financial period rejects invalid, reversed and future dates',()=>{
 for(const opts of [{period:'custom',start:'2026-12-08',end:'2026-12-08'},{period:'custom',start:'2026-12-06',end:'2026-12-05'},{period:'month',anchor:'2026-02-30'},{period:'month',start:'2026-01-01'},{period:'all'},{period:'custom',anchor:'2026-12-07',start:'2026-12-01',end:'2026-12-07'}])assert.throws(()=>financialReportPeriod(opts,now),RangeError);
});
