// P1 regression tests (real Chrome through playwright-core): GPS cases, SMS composer, Silent SOS, offline/PWA, sign-in gate.
//   node tests/browser/regression-test.mjs                                      (serves src/ locally)
//   BASE_URL=https://jerin101.github.io/safe-connect/ node tests/browser/regression-test.mjs   (the live site)
// Nothing real is sent: no SMS is sent (the test only reads the sms: link), no number is called, no account is used.
// What this CANNOT prove (needs a real phone): real GPS hardware, the real SMS app, tel: dialling, push, installing the PWA.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
let server = null;
let base = process.env.BASE_URL;
if (!base) {
  server = http.createServer((req, res) => {
    let f = path.join(root, decodeURIComponent(req.url.split('?')[0]));
    if (f.endsWith(path.sep) || !path.extname(f)) f = path.join(f, 'index.html');
    if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://localhost:${server.address().port}/`;
}
if (!base.endsWith('/')) base += '/';
const browser = await chromium.launch({ channel: process.env.CHROME_PATH ? undefined : 'chrome', executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] });
let failed = 0;
const results = [];
async function test(name, fn) {
  try { await fn(); results.push(`ok   ${name}`); } catch (e) { failed++; results.push(`FAIL ${name}\n     ${String(e.message).split('\n')[0]}`); }
}

// A fake navigator.geolocation we control: window.__geo = { mode, calls }. Modes: ok | denied | unavailable | timeout | lowacc
const GEO = () => {
  const state = { mode: 'ok', calls: 0 };
  window.__geo = state;
  const fix = (acc) => ({ coords: { latitude: 22.8, longitude: 91.1, accuracy: acc, altitude: null, altitudeAccuracy: null, heading: null, speed: null }, timestamp: Date.now() });
  const answer = (ok, bad) => {
    state.calls++;
    setTimeout(() => {
      if (state.mode === 'ok') ok(fix(15));
      else if (state.mode === 'lowacc') ok(fix(6000));
      else bad({ code: state.mode === 'denied' ? 1 : state.mode === 'unavailable' ? 2 : 3, message: state.mode });
    }, 20);
  };
  const g = {
    getCurrentPosition: (ok, bad) => answer(ok, bad || (() => {})),
    watchPosition: (ok, bad) => { answer(ok, bad || (() => {})); return 1; },
    clearWatch: () => {},
  };
  Object.defineProperty(navigator, 'geolocation', { value: g, configurable: true });
};

async function open(hash = '#/sos', mode = 'ok') {
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 }, serviceWorkers: 'allow' });
  await ctx.addInitScript(GEO);
  await ctx.addInitScript(() => { try { if (!localStorage.getItem('sc-lang')) localStorage.setItem('sc-lang', 'en'); } catch { /* none */ } });
  const page = await ctx.newPage();
  const external = [];
  page.on('request', (r) => { const u = r.url(); if (!u.startsWith(base) && !u.startsWith('data:') && !u.startsWith('blob:')) external.push(u); });
  await page.goto(`${base}${hash}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#sosCats .sos-cat');
  await page.evaluate((m) => { window.__geo.mode = m; }, mode);
  return { ctx, page, external };
}
async function until(page, fn, arg, ms = 15000) {   // poll with evaluate: the page's CSP can block waitForFunction
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await page.evaluate(fn, arg)) return; await page.waitForTimeout(150); }
  throw new Error(`timed out waiting for ${fn}`);
}
const locText = (page) => page.locator('#sosLoc').innerText();
const calls = (page) => page.evaluate(() => window.__geo.calls);

await test('GPS: opening the page never reads the location (privacy rule 5)', async () => {
  const { ctx, page } = await open();
  await page.waitForTimeout(1500);
  assert.equal(await calls(page), 0);
  await ctx.close();
});
await test('GPS: permission granted, good fix: location is used in the message', async () => {
  const { ctx, page } = await open('#/sos', 'ok');
  await page.click('#sosLocBtn');
  await until(page, () => /22\.8|91\.1/.test(document.getElementById('sosMsg').value));
  assert.ok((await calls(page)) >= 1);
  await ctx.close();
});
for (const mode of ['denied', 'unavailable', 'timeout']) {
  await test(`GPS: ${mode}: a clear message, no coordinates invented, 999 and the message still there`, async () => {
    const { ctx, page } = await open('#/sos', mode);
    await page.click('#sosLocBtn');
    await page.waitForTimeout(2500);
    const msg = await page.inputValue('#sosMsg');
    assert.ok(!/22\.8|91\.1/.test(msg), 'no coordinates in the message');
    assert.ok((await locText(page)).trim().length > 0, 'a status line is shown');
    assert.ok(await page.locator('a.sos-call[href="tel:999"]').isVisible());
    assert.ok(await page.locator('#bipodBtn').isVisible());
    await ctx.close();
  });
}
await test('GPS: low accuracy (6 km) is not treated as an exact location', async () => {
  const { ctx, page } = await open('#/sos', 'lowacc');
  await page.click('#sosLocBtn');
  await page.waitForTimeout(3000);
  const msg = await page.inputValue('#sosMsg');
  assert.ok(!/maps\.google|22\.8\d*,\s*91\.1/.test(msg), `an imprecise fix is not sent as exact: ${msg.slice(0, 80)}`);
  await ctx.close();
});
await test('GPS: no internet, the page still asks the phone and shows a status', async () => {
  const { ctx, page } = await open('#/sos', 'ok');
  await ctx.setOffline(true);
  await page.click('#sosLocBtn');
  await page.waitForTimeout(2500);
  assert.ok((await locText(page)).trim().length > 0);
  assert.ok(await page.locator('a.sos-call[href="tel:999"]').isVisible());
  await ctx.close();
});

async function saveFamily(page) {
  await page.evaluate(() => { document.getElementById('peopleBox').open = true; });   // it is already open when no number is saved
  await page.fill('#pName', 'Test Person');
  await page.fill('#pRel', 'friend');
  await page.fill('#pPhone', '01711000000');
  await page.click('#saveBtn');
  await until(page, () => document.getElementById('bipodBtn').getAttribute('href')?.startsWith('sms:'));
}
await test('SMS: the button only opens the messages app (sms: link with the text); nothing is sent by the page', async () => {
  const { ctx, page, external } = await open();
  await saveFamily(page);
  const href = await page.getAttribute('#bipodBtn', 'href');
  assert.match(href, /^sms:01711000000\?&body=/);
  const body = decodeURIComponent(href.split('body=')[1]);
  assert.equal(body, await page.inputValue('#sosMsg'), 'prefilled text equals the message box');
  assert.ok(body.length > 10);
  // the page says the person must send it themselves
  assert.match(await page.locator('#smsHint').innerText(), /./);
  assert.ok(!external.some((u) => /sms|twilio|api\./i.test(u)), `no outside service called: ${external.filter((u) => /sms|twilio|api\./i.test(u))}`);
  await ctx.close();
});
await test('Silent SOS: hides siren and read-aloud, dims the page, keeps 999 and the message visible; says what it is', async () => {
  const { ctx, page } = await open();
  await saveFamily(page);
  await page.evaluate(() => { document.getElementById('toolsBox').open = true; });
  // the silent button opens the messages app (an sms: navigation); stop that navigation so the test page stays
  await page.route('**/*', (r) => r.continue());
  await page.evaluate(() => { document.getElementById('bipodBtn').addEventListener('click', (e) => e.preventDefault(), true); });
  await page.getByRole('button', { name: /Silent SOS/ }).click();
  await until(page, () => document.documentElement.dataset.quiet === '1');
  assert.equal(await page.locator('.siren-btn').isVisible(), false, 'siren hidden');
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('sos')).filter), 'brightness(0.82)');
  assert.ok(await page.locator('a.sos-call[href="tel:999"]').isVisible(), '999 still visible');
  assert.ok(await page.locator('#bipodBtn').isVisible());
  const note = await page.locator('#sosExtras p[role="status"]').innerText();
  assert.match(note, /no siren/i);
  assert.ok(!/invisible|undetectable|hidden from/i.test(note), 'never claims to be invisible');
  await ctx.close();
});
await test('Sign-in gate: live sharing without an account does not start and says to sign in; SOS still works', async () => {
  const { ctx, page } = await open();
  await page.evaluate(() => { document.getElementById('toolsBox').open = true; });
  await page.getByRole('button', { name: /Start live location sharing/ }).click();
  await page.locator('#sosLiveShare').getByText(/sign in|internet|Verify/i).first().waitFor({ timeout: 20000 });
  assert.equal(await page.locator('#sosLiveShare .live-on').count(), 0, 'sharing is NOT on');
  assert.ok(await page.locator('a.sos-call[href="tel:999"]').isVisible());
  await ctx.close();
});
await test('SOS acknowledgement: signed out, "ask family" does not save anything or add a link; the page says to sign in', async () => {
  const { ctx, page } = await open();
  await page.evaluate(() => { document.getElementById('toolsBox').open = true; });
  await page.getByRole('button', { name: /Ask family to confirm/ }).click();
  await page.locator('#sosAck').getByText(/Sign in first|No internet|Verify/i).first().waitFor({ timeout: 20000 });
  assert.ok(!(await page.inputValue('#sosMsg')).includes('#/ack/'), 'no confirm link without a saved request');
  assert.equal(await page.evaluate(() => localStorage.getItem('sc-sosack')), null);
  assert.ok(await page.locator('a.sos-call[href="tel:999"]').isVisible());
  await ctx.close();
});
await test('SOS acknowledgement: an unknown or expired confirm link says so and never shows an event', async () => {
  const { ctx, page } = await open();
  await page.goto(`${base}#/ack/AAAAAAAAAAAAAAAAAAAAAAAA`, { waitUntil: 'domcontentloaded' });
  await page.locator('#live').getByText(/ended, expired or does not exist/i).waitFor({ timeout: 25000 });
  assert.equal(await page.locator('#live button:has-text("I saw it")').count(), 0);
  await ctx.close();
});

const rec = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('sc-sosack') || 'null'));
await test('P4 offline queue: made offline it is kept (not "saved"), survives a reload, keeps its id and time, and the SMS gets the link', async () => {
  const { ctx, page } = await open();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(async () => (await caches.keys()).length > 0, null, { timeout: 30000 }).catch(() => {});
  await page.evaluate(() => { document.getElementById('toolsBox').open = true; });
  await ctx.setOffline(true);
  const before = Date.now();
  await page.getByRole('button', { name: /Ask family to confirm/ }).click();
  await page.locator('#sosAck').getByText(/Kept on this phone since/).waitFor({ timeout: 10000 });
  const r1 = await rec(page);
  assert.equal(r1.state, 'queued');
  assert.ok(r1.queuedAt >= before - 1000 && r1.queuedAt <= Date.now());
  assert.ok(!/Saved on the server/.test(await page.locator('#sosAck').innerText()), 'never claims it is on the server');
  assert.ok((await page.inputValue('#sosMsg')).includes(`#/ack/${r1.id}`), 'the message has the link');
  assert.ok(!JSON.stringify(r1).match(/lat|lon|phone|name/i), 'no location, phone or name stored');
  await page.reload();
  await page.evaluate(() => { document.getElementById('toolsBox').open = true; });
  await page.locator('#sosAck').getByText(/Kept on this phone since/).waitFor({ timeout: 10000 });
  const r2 = await rec(page);
  assert.equal(r2.id, r1.id); assert.equal(r2.queuedAt, r1.queuedAt);
  assert.ok(await page.locator('a.sos-call[href="tel:999"]').isVisible());
  await ctx.close();
});
await test('P4 offline queue: back online but signed out, it is NOT lost: it asks you to sign in and keeps the same id; Discard is explicit', async () => {
  const { ctx, page } = await open();
  await page.evaluate(() => { document.getElementById('toolsBox').open = true; });
  await ctx.setOffline(true);
  await page.getByRole('button', { name: /Ask family to confirm/ }).click();
  await page.locator('#sosAck').getByText(/Kept on this phone since/).waitFor({ timeout: 10000 });
  const id = (await rec(page)).id;
  await ctx.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.locator('#sosAck').getByText(/Needs you: sign in/).waitFor({ timeout: 30000 });
  const r = await rec(page);
  assert.equal(r.id, id); assert.equal(r.state, 'attention');
  await page.getByRole('button', { name: 'Discard' }).click();
  await page.locator('#sosAck').getByText(/Discarded. Nothing was sent/).waitFor({ timeout: 5000 });
  assert.equal(await rec(page), null);
  await ctx.close();
});
await test('P4 offline queue: a damaged saved record is shown as damaged and kept until the person discards it', async () => {
  const { ctx, page } = await open();
  await page.evaluate(() => { localStorage.setItem('sc-sosack', '{broken'); document.getElementById('toolsBox').open = true; });
  await page.reload();
  await page.evaluate(() => { document.getElementById('toolsBox').open = true; });
  await page.locator('#sosAck').getByText(/damaged/).waitFor({ timeout: 10000 });
  assert.equal(await page.evaluate(() => localStorage.getItem('sc-sosack')), '{broken');
  await page.getByRole('button', { name: 'Discard' }).click();
  await page.waitForFunction(() => localStorage.getItem('sc-sosack') === null, null, { timeout: 5000 }).catch(() => {});
  assert.equal(await page.evaluate(() => localStorage.getItem('sc-sosack')), null);
  await ctx.close();
});
await test('PWA: service worker active; every file in its list is in the cache; cache name has the version', async () => {
  const { ctx, page } = await open();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await until(page, async () => (await caches.keys()).length > 0, null, 30000);
  await page.waitForTimeout(5000);
  const swText = await (await page.request.get(`${base}service-worker.js`)).text();
  const version = /const VERSION = '([^']+)'/.exec(swText)[1];
  const files = [...swText.slice(swText.indexOf('const FILES'), swText.indexOf('];', swText.indexOf('const FILES'))).matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const cached = await page.evaluate(async (v) => {
    const c = await caches.open(`safeconnect-${v}`);
    return (await c.keys()).map((r) => new URL(r.url).pathname);
  }, version);
  const basePath = new URL(base).pathname;
  const missing = files.filter((f) => f !== './' && !cached.includes(basePath + f.replace(/^\.\//, '')));
  assert.deepEqual(missing, [], `missing from cache: ${missing.slice(0, 5)}`);
  assert.deepEqual((await page.evaluate(() => caches.keys())).filter((k) => k !== `safeconnect-${version}`), [], 'no old cache left');
  await ctx.close();
});
await test('PWA: offline reload of the Emergency page works; after reconnecting it works again', async () => {
  const { ctx, page } = await open();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await until(page, async () => (await caches.keys()).length > 0, null, 30000);
  await page.waitForTimeout(5000);
  await page.reload();   // the worker controls the page from the next load on
  await page.waitForSelector('#sosCats .sos-cat');
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForSelector('#sosCats .sos-cat', { timeout: 15000 });
  assert.ok(await page.locator('a.sos-call[href="tel:999"]').isVisible());
  await page.click('#sosCats .sos-cat[data-cat="medical"]');
  await page.waitForSelector('#sosCat a[href^="tel:"]', { timeout: 15000 });
  await ctx.setOffline(false);
  await page.reload();   // we are on #/sos/medical: it comes back with its numbers
  await page.waitForSelector('#sosCat a[href^="tel:"]', { timeout: 15000 });
  await ctx.close();
});
await test('No script error on the Emergency page and one category (both languages)', async () => {
  for (const lang of ['en', 'bn']) {
    const ctx = await browser.newContext();
    await ctx.addInitScript((l) => { try { localStorage.setItem('sc-lang', l); } catch { /* none */ } }, lang);
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(`${base}#/sos/police`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#sosCat a[href^="tel:"]', { timeout: 20000 });
    assert.deepEqual(errs, [], `${lang}: ${errs}`);
    await ctx.close();
  }
});

await browser.close();
server?.close();
console.log(results.join('\n'));
console.log(failed ? `\n${failed} FAILED` : `\nall ${results.length} passed`);
process.exit(failed ? 1 : 0);
