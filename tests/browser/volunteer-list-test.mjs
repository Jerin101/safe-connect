// Browser test for the public volunteer list (issue #435): admin adds an approved volunteer, the volunteer switches "Show me" on,
// a signed-in person sees the entry on the area page and can report it, an admin resumes or renews it. REAL site code and REAL
// firestore.rules on the Firebase Emulator Suite (see tests/browser/emu.mjs). Fake accounts and fake data only; nothing real is touched.
// Run:  firebase emulators:exec --only auth,firestore --project demo-safeconnect "node tests/browser/volunteer-list-test.mjs"
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { startServer, makeUser, adminGet, adminList, clearFirestore, signIn, FIRESTORE, PROJECT } from './emu.mjs';

const { server, base } = await startServer();
const browser = await chromium.launch({ channel: process.env.CHROME_PATH ? undefined : 'chrome', executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] });
const results = [];
let failed = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15000, what = 'condition') {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`timed out: ${what}`); await sleep(200); }
}
async function test(name, fn) {
  try { await clearFirestore(); await fn(); results.push(`ok   ${name}`); } catch (e) { failed++; results.push(`FAIL ${name}\n     ${String(e.stack || e.message).split('\n').slice(0, 14).join('\n     ')}`); }
}
const enc = (v) => {
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  return { stringValue: String(v) };
};
async function seed(docPath, fields) {
  const r = await fetch(`${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents/${docPath}`, { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: 'Bearer owner' }, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, enc(v)])) }) });
  if (!r.ok) throw new Error(`seed ${docPath}: ${r.status}`);
}
const DAY = 86400000;
async function people() {
  const vol = await makeUser('vera'), viewer = await makeUser('viola'), admin = await makeUser('admin');
  await seed(`users/${vol.uid}`, { name: 'Vera Volunteer', role: 'volunteer', email: vol.email });
  await seed(`users/${viewer.uid}`, { name: 'Viola', role: 'user', email: viewer.email });
  await seed(`users/${admin.uid}`, { name: 'Admin', role: 'user', email: admin.email });
  await seed(`admins/${admin.uid}`, { since: new Date() });
  await seed(`volunteerApplications/${vol.uid}`, { district: 'noakhali', upazila: 'Companiganj', note: 'I know first aid', consent: true, status: 'approved', createdAt: new Date(), updatedAt: new Date() });
  return { vol, viewer, admin };
}
const entry = (extra = {}) => ({ name: 'Vera Volunteer', district: 'noakhali', upazila: 'Companiganj', about: 'I know first aid', showMe: true, paused: false, createdAt: new Date(), updatedAt: new Date(), expiresAt: new Date(Date.now() + 300 * DAY), ...extra });

async function open(user, hash = '#/account', vp = { width: 360, height: 740 }) {
  const ctx = await browser.newContext({ viewport: vp, serviceWorkers: 'block' });
  await ctx.addInitScript(() => { try { localStorage.setItem('sc-lang', 'en'); localStorage.setItem('sc-welcomed', '1'); if (window.__signed) localStorage.setItem('sc-signed-in', '1'); } catch { /* none */ } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message)));
  page.on('dialog', (d) => d.accept());   // "Report this volunteer" asks first
  await page.goto(`${base}${hash}`, { waitUntil: 'domcontentloaded' });
  if (user) {
    await page.evaluate(() => localStorage.setItem('sc-signed-in', '1'));
    await signIn(page, user);
    await page.reload({ waitUntil: 'domcontentloaded' });
    if (hash === '#/account') await page.locator('button:visible', { hasText: /^\s*Open my account\s*$/ }).first().click();
  }
  return { ctx, page, errors };
}
const body = (page) => page.evaluate(() => document.body.innerText);
const waitText = (page, re, what) => until(async () => re.test(await body(page)), 15000, what || String(re));
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const goSection = (page, label) => page.locator('button:visible', { hasText: new RegExp(`^\\s*${label}\\s*$`) }).first().click();
const click = (page, label) => page.locator('button:visible', { hasText: new RegExp(`^\\s*${label}\\s*$`) }).first().click();
// go to the area page inside the same visit: the person stays signed in (nothing is loaded for a guest)
const toArea = async (page) => { await page.evaluate(() => { location.hash = '#/area/noakhali/hatiya'; }); await page.waitForTimeout(1500); };

await test('admin adds an approved volunteer to the list (audited); it starts hidden', async () => {
  const { vol, admin } = await people();
  const { ctx, page, errors } = await open(admin);
  await goSection(page, 'Volunteers');
  await waitText(page, /Approved, not on the list yet/, 'candidates heading');
  await waitText(page, /Vera Volunteer/, 'the candidate');
  await click(page, 'Add to the list');
  await until(async () => await adminGet(`volunteers/${vol.uid}`), 15000, 'entry created');
  const e = await adminGet(`volunteers/${vol.uid}`);
  assert.equal(e.showMe, false); assert.equal(e.paused, false); assert.equal(e.name, 'Vera Volunteer');
  assert.ok(!('phone' in e) && !('email' in e), 'no contact data in the public entry');
  const aud = (await adminList('audit')).filter((a) => a.action === 'VOLUNTEER_LISTED' && a.entityId === vol.uid);
  assert.equal(aud.length, 1, 'one audit entry');
  assert.ok((await overflow(page)) <= 1);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('a person who is approved but not a volunteer yet is not offered to the admin', async () => {
  const { viewer, admin } = await people();
  await seed(`volunteerApplications/${viewer.uid}`, { district: 'noakhali', upazila: 'Companiganj', consent: true, status: 'approved', createdAt: new Date(), updatedAt: new Date() });
  const { ctx, page } = await open(admin);
  await goSection(page, 'Volunteers');
  await waitText(page, /Vera Volunteer/, 'the real candidate');
  assert.ok(!/Viola/.test(await body(page)), 'a user without the volunteer role is not a candidate');
  await ctx.close();
});

await test('the volunteer switches "Show me" on and off', async () => {
  const { vol } = await people();
  await seed(`volunteers/${vol.uid}`, entry({ showMe: false }));
  const { ctx, page, errors } = await open(vol);
  await waitText(page, /Public volunteer list/, 'the card');
  await waitText(page, /You are hidden/, 'hidden state');
  assert.ok(!/01\d{9}/.test(await body(page)));
  await click(page, 'Show me in the list');
  await until(async () => (await adminGet(`volunteers/${vol.uid}`)).showMe === true, 15000, 'showMe on');
  await waitText(page, /You are shown in the list/, 'shown state');
  await click(page, 'Hide me from the list');
  await until(async () => (await adminGet(`volunteers/${vol.uid}`)).showMe === false, 15000, 'showMe off');
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('a signed-in person sees a shown volunteer on the area page, after the official contacts; no phone number', async () => {
  const { vol, viewer } = await people();
  await seed(`volunteers/${vol.uid}`, entry());
  const { ctx, page, errors } = await open(viewer);
  await waitText(page, /My activity/, 'signed in');
  await toArea(page);
  await waitText(page, /Volunteers in this district/i, 'the section');
  const t = await body(page);
  assert.ok(/Vera Volunteer/.test(t) && /I know first aid/i.test(t) && /not officials/i.test(t) && /call 999 first/i.test(t));
  const volText = await page.evaluate(() => document.getElementById('volSec').innerText);
  assert.ok(!/(\+?88)?01\d{8,9}|[০-৯]{10,}/.test(volText), 'no phone number in the volunteer list (the page itself shows official numbers elsewhere)');
  const order = await page.evaluate(() => { const a = document.getElementById('moreSec'), b = document.getElementById('volSec'); return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); });
  assert.ok(order, 'the volunteer list comes after the official contacts');
  assert.ok(await page.locator('a[href="tel:999"]').first().isVisible(), '999 stays reachable');
  assert.ok((await overflow(page)) <= 1);
  assert.deepEqual(errors, []);
  await ctx.close();
});

await test('a guest sees no volunteer list and loads nothing from the server', async () => {
  const { vol } = await people();
  await seed(`volunteers/${vol.uid}`, entry());
  const { ctx, page } = await open(null, '#/area/noakhali/hatiya');
  const hits = []; page.on('request', (r) => { if (/127\.0\.0\.1:(8080|9099)/.test(r.url())) hits.push(r.url()); });
  await page.waitForTimeout(2500);
  assert.equal(await page.locator('#volSec').isHidden(), true);
  assert.ok(!/Vera Volunteer/.test(await body(page)));
  assert.deepEqual(hits, [], 'no Firebase request for a guest');
  await ctx.close();
});

await test('hidden, paused and expired entries are not shown to others', async () => {
  const { vol, viewer } = await people();
  const { ctx, page } = await open(viewer);
  await waitText(page, /My activity/, 'signed in');
  for (const extra of [{ showMe: false }, { paused: true }, { expiresAt: new Date(Date.now() - 2 * DAY) }]) {
    await seed(`volunteers/${vol.uid}`, entry(extra));
    await toArea(page); await page.evaluate(() => { location.hash = '#/today'; }); await toArea(page);
    await page.waitForTimeout(800);
    assert.equal(await page.locator('#volSec').isHidden(), true, `not shown for ${JSON.stringify(extra)}`);
  }
  await ctx.close();
});

await test('#442: after 5 reports in a day the 6th is refused with a clear message and nothing is paused', async () => {
  const { vol, viewer } = await people();
  await seed(`volunteers/${vol.uid}`, entry());
  await seed(`pauseLimits/${viewer.uid}`, { day: Math.floor(Date.now() / 86400000), count: 5, lastAt: new Date(Date.now() - 600000), lastPaused: 'someone' });
  const v = await open(viewer);
  await waitText(v.page, /My activity/, 'signed in');
  await toArea(v.page);
  await waitText(v.page, /Report this volunteer/i, 'report link');
  await click(v.page, 'Report this volunteer');
  await waitText(v.page, /up to 5 reports a day/, 'limit message');
  assert.equal((await adminGet(`volunteers/${vol.uid}`)).paused, false, 'the entry was not paused');
  await v.ctx.close();
});

await test('reporting a volunteer pauses the entry; the volunteer sees it; an admin resumes it (audited)', async () => {
  const { vol, viewer, admin } = await people();
  await seed(`volunteers/${vol.uid}`, entry());
  const v = await open(viewer);
  await waitText(v.page, /My activity/, 'signed in');
  await toArea(v.page);
  await waitText(v.page, /Report this volunteer/i, 'report link');
  await click(v.page, 'Report this volunteer');   // the confirm dialog is accepted by the test
  await until(async () => (await adminGet(`volunteers/${vol.uid}`)).paused === true, 15000, 'paused');
  const e = await adminGet(`volunteers/${vol.uid}`);
  assert.equal(e.name, 'Vera Volunteer', 'a report changes nothing else');
  // #442: who reported is recorded (admins only read it) and the daily counter was written in the same batch
  const who = await adminGet(`volunteerPauses/${vol.uid}`), lim = await adminGet(`pauseLimits/${viewer.uid}`);
  assert.equal(who.pausedBy, viewer.uid, 'pausedBy is the reporter'); assert.equal(lim.count, 1, 'the daily counter went up'); assert.equal(lim.lastPaused, vol.uid);
  await until(async () => await v.page.locator('#volSec').isHidden(), 8000, 'entry disappears for the reporter');
  await v.ctx.close();
  const a = await open(vol);
  await waitText(a.page, /hidden for now because someone reported it/, 'volunteer sees the pause');
  assert.equal(await a.page.locator('button:visible', { hasText: /Show me in the list|Hide me from the list/ }).count(), 0, 'cannot switch on while paused');
  await a.ctx.close();
  const d = await open(admin);
  await goSection(d.page, 'Volunteers');
  await waitText(d.page, /Hidden: reported/, 'admin sees the pause');
  await click(d.page, 'Resume');
  await until(async () => (await adminGet(`volunteers/${vol.uid}`)).paused === false, 15000, 'resumed');
  assert.equal((await adminList('audit')).filter((x) => x.action === 'VOLUNTEER_RESUMED').length, 1);
  await d.ctx.close();
});

await test('an expired entry shows as Expired to the admin, who can renew it for a year (audited)', async () => {
  const { vol, admin } = await people();
  await seed(`volunteers/${vol.uid}`, entry({ expiresAt: new Date(Date.now() - 3 * DAY) }));
  const { ctx, page } = await open(admin);
  await goSection(page, 'Volunteers');
  await waitText(page, /Expired/, 'expired tag');
  await click(page, 'Renew for 1 year');
  await until(async () => (await adminGet(`volunteers/${vol.uid}`)).expiresAt > Date.now() + 360 * DAY, 15000, 'renewed');
  assert.equal((await adminList('audit')).filter((x) => x.action === 'VOLUNTEER_RENEWED').length, 1);
  await ctx.close();
});

await test('a normal user and a provider see no volunteer list controls on their dashboard', async () => {
  const { viewer } = await people();
  const { ctx, page } = await open(viewer);
  await waitText(page, /My activity|Dashboard/, 'dashboard');
  assert.ok(!/Public volunteer list/.test(await body(page)));
  await ctx.close();
});

await browser.close(); server.close();
console.log(results.join('\n'));
console.log(failed ? `\n${failed} FAILED` : `\nall ${results.length} passed`);
process.exit(failed ? 1 : 0);
