#!/usr/bin/env node
// Read-only production smoke test. Does not submit appointment data.
const base = process.env.SITE_URL || 'https://orangeaesthetics.com';
let target;
try { target = new URL(base); }
catch {
  console.error('SITE_URL must be a valid HTTPS origin');
  process.exit(2);
}
if (target.protocol !== 'https:' || target.username || target.password || target.search || target.hash || target.pathname !== '/') {
  console.error('SITE_URL must be an HTTPS origin with no path, query, credentials or fragment');
  process.exit(2);
}
const cases = [
  ['/', 200],
  ['/aesthetics.html', 200],
  ['/iv-therapy.html', 200],
  ['/memberships.html', 200],
  ['/appointment-request.html', 200],
  ['/about.html', 200],
  ['/aesthetic-pricing.html', 200],
  ['/botox.html', 200],
  ['/contact.html', 200],
  ['/fillers.html', 200],
  ['/iv-combinations.html', 200],
  ['/laser-hair-removal.html', 200],
  ['/microneedling.html', 200],
  ['/pricing.html', 200],
  ['/prp.html', 200],
  ['/shop.html', 200],
  ['/skin-tightening.html', 200],
  ['/weight-loss.html', 200],
  ['/wellness.html', 200],
  // Ensure source, configuration, and internal project documentation stay private.
  ['/app/schema.sql', 404],
  ['/app/package.json', 404],
  ['/app/server/package.json', 404],
  ['/app/tests/appointment-request.test.mjs', 404],
  ['/.env', 404],
  ['/.git/config', 404],
  ['/MASTER-PLAN.md', 404],
  ['/PRODUCTION-DEPLOYMENT-CHECKLIST.md', 404],
  ['/functions/api/appointment-request.js', 404],
  ['/scripts/test-worker.mjs', 404],
  ['/.github/workflows/static-audit.yml', 404],
  ['/worker.mjs', 404],
  ['/wrangler.toml', 404],
  ['/api/unknown', 404],
  ['/api/appointment-request', 405],
  ['/%2561pp/schema.sql', 404],
  ['/app%252Fschema.sql', 404],
];
const pageMarkers = new Map([
  ['/', '<title>Medical Aesthetics & Wellness in Orange, CA'],
  ['/aesthetics.html', '<title>Medical Aesthetics in Orange CA'],
  ['/iv-therapy.html', '<title>IV Therapy & Hydration in Orange CA'],
  ['/memberships.html', '<title>IV Memberships'],
  ['/appointment-request.html', '<title>Request an Appointment'],
  ['/about.html', "<title>About | Orange Aesthetics & Wellness"],
  ['/aesthetic-pricing.html', "<title>Aesthetic Treatment Price List | Orange Aesthetics & Wellness"],
  ['/botox.html', "<title>Botox, Dysport & Xeomin | Orange Aesthetics & Wellness"],
  ['/contact.html', "<title>Contact & Visit Us | Orange Aesthetics & Wellness"],
  ['/fillers.html', "<title>Dermal Fillers | Orange Aesthetics & Wellness"],
  ['/iv-combinations.html', "<title>IV Combination Review Chart | Orange Aesthetics"],
  ['/laser-hair-removal.html', "<title>Laser Hair Removal | Orange Aesthetics & Wellness"],
  ['/microneedling.html', "<title>Microneedling & RF Skin Rejuvenation | Orange Aesthetics & Wellness"],
  ['/pricing.html', "<title>IV Therapy Price List | Orange Aesthetics & Wellness"],
  ['/prp.html', "<title>PRP & Hair Restoration | Orange Aesthetics & Wellness"],
  ['/shop.html', "<title>Neocutis Skincare | Orange Aesthetics"],
  ['/skin-tightening.html', "<title>Skin Tightening | Orange Aesthetics & Wellness"],
  ['/weight-loss.html', "<title>Medical Weight Management | Orange Aesthetics"],
  ['/wellness.html', "<title>Wellness & Complementary Care | Orange Aesthetics & Wellness"],
]);
let failures = 0;
for (const [path, expected] of cases) {
  try {
    const response = await fetch(new URL(path, target), { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(10000) });
    const finalUrl = new URL(response.url);
    const allowedFinalPaths = path.endsWith('.html') ? [path, path.slice(0,-5)] : [path];
    const destinationOk = finalUrl.origin === target.origin && allowedFinalPaths.includes(finalUrl.pathname) && !finalUrl.search && !finalUrl.hash;
    const statusOk = response.status === expected;
    const nosniff = response.headers.get('x-content-type-options') === 'nosniff';
    const framing = response.headers.get('x-frame-options') === 'DENY';
    const referrer = response.headers.get('referrer-policy') === 'strict-origin-when-cross-origin';
    const methodAllowed = path === '/api/appointment-request' ? response.headers.get('allow') === 'POST' : true;
    // A generic fallback page may return 200 for a missing route. Check page identity too.
    const marker = pageMarkers.get(path);
    const pageContentOk = marker ? (response.headers.get('content-type') || '').toLowerCase().includes('text/html') && (await response.text()).includes(marker) : true;
    const ok = statusOk && destinationOk && nosniff && framing && referrer && methodAllowed && pageContentOk;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${path}: HTTP ${response.status} (expected ${expected}), destination-ok=${destinationOk}, nosniff=${nosniff}, frame-deny=${framing}, referrer-policy=${referrer}${path === '/api/appointment-request' ? `, allow-post=${methodAllowed}` : ''}${marker ? `, page-content=${pageContentOk}` : ''}`);
    if (!ok) failures++;
  } catch (error) {
    console.error(`FAIL ${path}: ${error.message}`);
    failures++;
  }
}
// Retired provider URL must redirect to the fixed same-origin contact route, not return a biography or generic fallback.
for (const path of ['/provider.html', '/provider', '/provider/']) {
  try {
    const response = await fetch(new URL(path, target), { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(10000) });
    const location = response.headers.get('location');
    const destination = location ? new URL(location, target) : null;
    const ok = response.status === 308 && destination?.origin === target.origin && destination.pathname === '/contact.html' && !destination.search && !destination.hash && response.headers.get('x-content-type-options') === 'nosniff' && response.headers.get('x-frame-options') === 'DENY' && response.headers.get('referrer-policy') === 'strict-origin-when-cross-origin';
    console.log(`${ok ? 'PASS' : 'FAIL'} ${path}: retired provider redirect, HTTP ${response.status}`);
    if (!ok) failures++;
    await response.body?.cancel();
  } catch (error) {
    console.error(`FAIL ${path}: ${error.message}`);
    failures++;
  }
}
// HEAD should expose the same security protections without returning page content.
for (const path of ['/', '/appointment-request.html', '/app/schema.sql', '/api/appointment-request']) {
  try {
    const expected = path === '/app/schema.sql' ? 404 : path === '/api/appointment-request' ? 405 : 200;
    const response = await fetch(new URL(path, target), { method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(10000) });
    const finalUrl = new URL(response.url);
    const destinationOk = finalUrl.origin === target.origin &&
      [path, ...(path.endsWith('.html') ? [path.slice(0, -5)] : [])].includes(finalUrl.pathname) &&
      !finalUrl.search && !finalUrl.hash;
    const headersOk = response.headers.get('x-content-type-options') === 'nosniff' &&
      response.headers.get('x-frame-options') === 'DENY' &&
      response.headers.get('referrer-policy') === 'strict-origin-when-cross-origin';
    const allowOk = path !== '/api/appointment-request' || response.headers.get('allow') === 'POST';
    const ok = response.status === expected && destinationOk && headersOk && allowOk;
    console.log(`${ok ? 'PASS' : 'FAIL'} HEAD ${path}: HTTP ${response.status} (expected ${expected}), destination-ok=${destinationOk}, security-headers=${headersOk}, allow-post=${allowOk}`);
    if (!ok) failures++;
    // Consume/cancel the response so the request is fully closed.
    await response.body?.cancel();
  } catch (error) {
    console.error(`FAIL HEAD ${path}: ${error.message}`);
    failures++;
  }
}
// Safe negative POST probes: invalid requests must not be forwarded to the
// notification provider. Never send a valid contact or patient record here.
for (const [label, headers, body, expected] of [
  ['invalid JSON', {'content-type':'application/json'}, '{invalid-json', 400],
  ['unsupported content type', {'content-type':'text/plain'}, 'not-json', 415],
  ['cross-origin request', {'content-type':'application/json',origin:'https://invalid-origin.example'}, '{}', 403],
]) {
  try {
    const response = await fetch(new URL('/api/appointment-request', target), {
      method: 'POST', redirect: 'manual', headers, body, signal: AbortSignal.timeout(10000)
    });
    const headersOk = response.headers.get('cache-control') === 'no-store' &&
      response.headers.get('x-content-type-options') === 'nosniff' &&
      response.headers.get('x-frame-options') === 'DENY' &&
      response.headers.get('referrer-policy') === 'strict-origin-when-cross-origin';
    const contentTypeOk = (response.headers.get('content-type') || '').toLowerCase().includes('application/json');
    const ok = response.status === expected && headersOk && contentTypeOk;
    console.log(`${ok ? 'PASS' : 'FAIL'} POST ${label}: HTTP ${response.status} (expected ${expected}), security-headers=${headersOk}, json=${contentTypeOk}`);
    if (!ok) failures++;
    await response.body?.cancel();
  } catch (error) {
    console.error(`FAIL POST ${label}: ${error.message}`);
    failures++;
  }
}
process.exitCode = failures ? 1 : 0;
