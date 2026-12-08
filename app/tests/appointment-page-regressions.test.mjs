import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const html=readFileSync(fileURLToPath(new URL('../../appointment-request.html',import.meta.url)),'utf8');
test('appointment page has accessible form feedback',()=>{
  assert.match(html,/id="appointment-message"[^>]*role="status"[^>]*aria-live="polite"/);
  assert.match(html,/id="submit-request"[^>]*type="submit"/);
});
test('appointment form times out stalled requests and re-enables submit',()=>{
  assert.match(html,/AbortSignal\.timeout\(12000\)/);
  assert.match(html,/finally\{button\.disabled=false;button\.removeAttribute\("aria-busy"\)\}/);
});
test('failed requests preserve a click-to-call fallback',()=>{
  assert.match(html,/msg\.replaceChildren\(/);
  assert.match(html,/href:"tel:\+17149213870"/);
  assert.match(html,/if\(!response\.ok\|\|/);
});
test('appointment page avoids collecting clinical details',()=>{
  assert.doesNotMatch(html,/<textarea\b/i);
  assert.match(html,/Please do not include medical history/);
});

test('appointment success requires API JSON confirmation, not just HTTP 200',()=>{
  assert.match(html,/response\.headers\.get\("content-type"\)/);
  assert.match(html,/await response\.json\(\)/);
  assert.match(html,/result\.message!=="Received"/);
  assert.ok(html.indexOf('result.message!=="Received"')<html.indexOf('form.reset()'),'form must not reset before confirmation');
});

test('appointment form prevents overlapping submissions and exposes pending state',()=>{
  assert.match(html,/if\(button\.disabled\)return;button\.disabled=true/);
  assert.match(html,/button\.setAttribute\("aria-busy","true"\)/);
  assert.match(html,/button\.removeAttribute\("aria-busy"\)/);
});

test('public launch intake is explicitly callback only and does not offer time or date selection',()=>{
  const main=html.match(/<main\b[\s\S]*?<\/main>/i)[0];
  assert.match(main,/<h1>Request a service\.<\/h1>/);
  assert.match(main,/Our staff will call you to discuss availability/);
  assert.match(main,/No online booking or time selection is offered/);
  assert.doesNotMatch(main,/<input\b[^>]*type="(?:date|time|datetime-local)"/i);
  assert.match(html,/No appointment has been booked\./);
});
