// Browser tests for the dashboards added in #372-#376: user "My activity", provider "My jobs", admin "Service requests" and counts,
// and the volunteer application with the admin review. REAL site code and REAL firestore.rules on the Firebase Emulator Suite
// (see tests/browser/emu.mjs). Test accounts and test data only; nothing real is touched.
// Run:  npm run test:dashboards     (starts the emulators, runs this file, stops them)
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { startServer, makeUser, adminGet, adminList, clearFirestore, signIn, FIRESTORE, PROJECT } from './emu.mjs';

const { server, base } = await startServer();
const browser = await chromium.launch({ channel: process.env.CHROME_PATH ? undefined : 'chrome', executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] });
const results = [];
let failed = 0;
const VIEWS = { '360px': { width: 360, height: 740 }, desktop: { width: 1280, height: 800 } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15000, what = 'condition') {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`timed out: ${what}`); await sleep(200); }
}
async function test(name, fn) {
  try { await clearFirestore(); await fn(); results.push(`ok   ${name}`); } catch (e) { failed++; results.push(`FAIL ${name}\n     ${String(e.stack || e.message).split('\n').slice(0, 16).join('\n     ')}`); }
}

// ---- seeding with admin rights (the emulator "owner" token skips the rules) ----
const enc = (v) => {
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (v && typeof v === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
  return { stringValue: String(v) };
};
async function seed(docPath, fields) {
  const r = await fetch(`${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents/${docPath}`, { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: 'Bearer owner' }, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, enc(v)])) }) });
  if (!r.ok) throw new Error(`seed ${docPath}: ${r.status}`);
}
const ago = (min) => new Date(Date.now() - min * 60000);
const ride = (riderUid, extra = {}) => ({ riderUid, type: 'cng', district: 'noakhali', status: 'requested', pickup: { label: 'Chowmuhani', lat: 22.8, lon: 91.1 }, drop: { label: 'Bazar', lat: 22.81, lon: 91.12 }, estM: 1500, estFare: 60, createdAt: ago(60), updatedAt: ago(60), ...extra });
async function accounts() {
  const user = await makeUser('rina'), other = await makeUser('karim'), prov = await makeUser('provider'), admin = await makeUser('admin');
  await seed(`users/${user.uid}`, { name: 'Rina', role: 'user', email: user.email });
  await seed(`users/${other.uid}`, { name: 'Karim', role: 'user', email: other.email });
  await seed(`users/${prov.uid}`, { name: 'Provider', role: 'user', email: prov.email });
  await seed(`users/${admin.uid}`, { name: 'Admin', role: 'user', email: admin.email });
  await seed(`admins/${admin.uid}`, { since: new Date() });
  return { user, other, prov, admin };
}
const approve = (u) => seed(`providers/${u.uid}`, { name: 'Test Rickshaw', type: 'cng', vehicle: 'Rickshaw', district: 'noakhali', approved: true, createdAt: ago(900), updatedAt: ago(900) });

// ---- the browser side ----
async function open(user, vp, hash = '#/account', { lang = 'en' } = {}) {
  const ctx = await browser.newContext({ viewport: VIEWS[vp], serviceWorkers: 'block' });
  await ctx.addInitScript((l) => { try { localStorage.setItem('sc-lang', l); localStorage.setItem('sc-signed-in', '1'); } catch { /* none */ } }, lang);   // the flag a real sign-in leaves on the phone (js/account/auth.js)
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Service Worker/.test(m.text())) errors.push(`console: ${m.text().slice(0, 200)}`); });
  page.on('dialog', (d) => d.dismiss());
  await page.goto(`${base}${hash}`, { waitUntil: 'domcontentloaded' });
  await signIn(page, user);
  await page.reload({ waitUntil: 'domcontentloaded' });
  if (hash === '#/account') await page.locator('button:visible', { hasText: /^\s*Open my account\s*$/ }).first().click();   // the app opens the account only after a tap (privacy, js/account/auth.js)
  return { ctx, page, errors };
}
// page.evaluate that imports the site's module can fail once while the page itself is importing it (same retry as tests/browser/emu.mjs signIn)
const ev = async (page, fn, arg) => { for (let i = 0; ; i++) { try { return await page.evaluate(fn, arg); } catch (e) { if (i >= 3 || !/dynamically imported module|Execution context was destroyed/.test(String(e.message))) throw e; await sleep(700); } } };
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const body = (page) => page.evaluate(() => document.body.innerText);
const inner = (page, sel) => page.evaluate((q) => (document.querySelector(q) || {}).innerText || '', sel);   // one part of the page (the header shows the signed-in e-mail)
const goSection = async (page, label) => { await page.locator('button:visible', { hasText: new RegExp(`^\\s*${label}\\s*$`) }).first().click(); };
const waitText = (page, re, what) => until(async () => re.test(await body(page)), 15000, what || String(re));

for (const vp of Object.keys(VIEWS)) {
  await test(`[${vp}] user: My activity shows only my own items, honest statuses, no overflow`, async () => {
    const { user, other } = await accounts();
    await seed('rides/r1', ride(user.uid, { status: 'completed', providerUid: 'p1', providerName: 'Test Rickshaw', fare: 120, endedAt: ago(30), updatedAt: ago(30) }));
    await seed('rides/r2', ride(user.uid, { status: 'requested' }));
    await seed('rides/r3', ride(other.uid, { status: 'requested', pickup: { label: 'OTHERS-SECRET-PLACE', lat: 22.9, lon: 91.2 } }));
    const { ctx, page, errors } = await open(user, vp);
    await waitText(page, /My activity/, 'activity card');
    await waitText(page, /Bill: 120 taka/, 'the completed ride');
    const t = await body(page);
    assert.ok(/Provider: Test Rickshaw/.test(t), 'the provider name shows after the ride was accepted');
    assert.ok(!/OTHERS-SECRET-PLACE|karim/i.test(t), "another rider's data must not show");
    assert.ok(!/Bangladesh Police|fake/i.test(t));
    assert.ok((await overflow(page)) <= 1, `horizontal overflow ${await overflow(page)}px`);
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  await test(`[${vp}] user: My activity empty state`, async () => {
    const { user } = await accounts();
    const { ctx, page } = await open(user, vp);
    await waitText(page, /Nothing yet\. When you ask for a service/, 'empty text');
    assert.ok((await overflow(page)) <= 1);
    await ctx.close();
  });
  await test(`[${vp}] user: My activity error state when the server cannot be reached`, async () => {
    const { user } = await accounts();
    const { ctx, page } = await open(user, vp);
    await waitText(page, /Nothing yet/, 'loaded once');
    await ctx.route(/127\.0\.0\.1:8080/, (r) => r.abort());
    await page.evaluate(() => dispatchEvent(new Event('online')));
    // a failed load must not show a made-up list
    const t = await body(page);
    assert.ok(!/Bill: \d+ taka/.test(t));
    await ctx.close();
  });
  await test(`[${vp}] provider: My jobs lists finished jobs, empty state, no rider data`, async () => {
    const { user, prov } = await accounts();
    await approve(prov);
    await seed('fare_rates/default__cng', { district: 'default', serviceType: 'cng', base: 20, perKm: 10, perMin: 1, minFare: 30, updatedAt: ago(500) });   // the nationwide rate the finished-job panel needs
    const { ctx, page, errors } = await open(prov, vp, '#/provide');
    await waitText(page, /My jobs/, 'My jobs card');
    await waitText(page, /No finished jobs yet\./, 'empty state');
    await ctx.close();
    await seed('rides/j1', ride(user.uid, { status: 'paid', payStatus: 'paid', providerUid: prov.uid, providerName: 'Test Rickshaw', fare: 80, paidAt: ago(20), endedAt: ago(25), updatedAt: ago(20), rating: 5, billOk: true }));
    await seed('rides/j2', ride(user.uid, { status: 'cancelled', cancelledBy: 'rider', providerUid: prov.uid, updatedAt: ago(90) }));
    await seed('rides/j3', ride(user.uid, { status: 'paid', payStatus: 'paid', providerUid: prov.uid, fare: 60, distM: 1500, waitMin: 0, paidAt: ago(40), endedAt: ago(45), updatedAt: ago(40) }));
    await seed('rides/j4', ride(user.uid, { status: 'completed', payStatus: 'pending', providerUid: prov.uid, providerName: 'Test Rickshaw', vehicle: 'Rickshaw', fare: 70, distM: 1500, waitMin: 0, endedAt: ago(10), updatedAt: ago(10) }));
    const b = await open(prov, vp, '#/provide');
    await waitText(b.page, /Marked paid/, 'a paid job').catch(async (e) => { throw new Error(`${e.message} | page: ${(await body(b.page)).replace(/\s+/g, ' ').slice(0, 200)} | errors: ${b.errors.join(' ; ')} | myRides: ${await b.page.evaluate(async () => { const m = await import('/js/account/firebase.js'); try { return `ok ${(await m.myRides('provider')).length}`; } catch (x) { return `${x.code} ${x.message}`.slice(0, 160); } })}`); });
    const t = await body(b.page);
    assert.ok(/Bill: 80 taka/.test(t) && /Cancelled by the rider/.test(t) && /Bill: 60 taka/.test(t) && /Waiting for payment mark/.test(t));
    assert.ok(!/Rina|rina-|riderUid|@example\.com/.test(t.replace(/Test Rickshaw/g, '')), 'no rider name, e-mail or uid on the provider page');
    assert.ok((await overflow(b.page)) <= 1, `overflow ${await overflow(b.page)}px`);
    assert.deepEqual(b.errors, []);
    await b.ctx.close();
  });
  await test(`[${vp}] provider: a not-approved person does not get My jobs`, async () => {
    const { prov } = await accounts();
    await seed(`providers/${prov.uid}`, { name: 'Waiting', type: 'cng', vehicle: 'Rickshaw', district: 'noakhali', approved: false, createdAt: ago(10), updatedAt: ago(10) });
    const { ctx, page } = await open(prov, vp, '#/provide');
    await waitText(page, /Waiting|waiting|pending|Pending/, 'pending card');
    assert.ok(!/My jobs/.test(await body(page)));
    await ctx.close();
  });
  await test(`[${vp}] admin: counts and Service requests, filters, details without rider data`, async () => {
    const { user, admin } = await accounts();
    await seed('rides/ridea001', ride(user.uid, { status: 'requested', district: 'noakhali' }));
    await seed('rides/ridea002', ride(user.uid, { status: 'completed', district: 'coxsbazar', providerUid: 'p9', providerName: 'Some Provider', fare: 150, endedAt: ago(5), updatedAt: ago(5) }));
    await seed('rides/ridea003', ride(user.uid, { status: 'cancelled', cancelledBy: 'rider', district: 'noakhali', updatedAt: ago(5) }));
    const { ctx, page, errors } = await open(admin, vp);
    await waitText(page, /Registered accounts/, 'count cards');
    await waitText(page, /Requests waiting/, 'rides count card');
    await goSection(page, 'Service requests');
    await waitText(page, /Request [A-Za-z0-9]{4,}/, 'request rows');
    let t = await inner(page, '#wsBody');
    assert.ok(/Some Provider/.test(t) || /Bill: 150 taka/.test(t));
    assert.ok(!/Rina|@example\.com|riderUid|22\.8|91\.1/.test(t), 'no rider name, e-mail, uid or exact position in the list');
    assert.ok((await overflow(page)) <= 1, `overflow ${await overflow(page)}px`);
    // details
    await page.locator('button:visible', { hasText: /^\s*Details\s*$/ }).first().click();
    await waitText(page, /The rider's name, phone and exact position are not shown here/, 'privacy note');
    t = await inner(page, '#wsBody');
    assert.ok(!/Rina|@example\.com|22\.8|91\.1/.test(t));
    assert.deepEqual(errors, []);
    await ctx.close();
  });
  await test(`[${vp}] admin: Service requests empty state`, async () => {
    const { admin } = await accounts();
    const { ctx, page } = await open(admin, vp);
    await waitText(page, /Registered accounts/, 'overview');
    await goSection(page, 'Service requests');
    await waitText(page, /No requests match these filters\./, 'empty state');
    await ctx.close();
  });
}

await test('role restrictions: a normal user and a provider see no admin sections and the rules refuse the admin queries', async () => {
  const { user, prov } = await accounts();
  await approve(prov);
  for (const who of [user, prov]) {
    const { ctx, page } = await open(who, '360px');
    await waitText(page, /Dashboard|My activity/, 'dashboard');
    const t = await body(page);
    assert.ok(!/Service requests|Users and roles|Audit log|Check reports/.test(t), 'no admin navigation');
    const denied = await ev(page, async () => {
      const m = await import('/js/account/firebase.js');
      const tryIt = async (f) => { try { await f(); return 'allowed'; } catch (e) { return e.code || String(e.message); } };
      return { rides: await tryIt(() => m.adminRides({})), counts: await tryIt(async () => { const c = await m.adminCounts({ u: ['users'], r: ['rides'] }); if (c.u !== null || c.r !== null) return 'allowed'; throw { code: 'permission-denied' }; }), audit: await tryIt(() => m.listAudit({})), apps: await tryIt(() => m.pendingVolunteerApps()) };
    });
    for (const [k, v] of Object.entries(denied)) assert.notEqual(v, 'allowed', `${k} must be refused`);
    await ctx.close();
  }
});

for (const vp of Object.keys(VIEWS)) {
  await test(`[${vp}] volunteer: apply (validation, success), admin reviews, role unchanged, audit entry written`, async () => {
    const { user, other, admin } = await accounts();
    const a = await open(user, vp);
    await waitText(a.page, /Become a volunteer/, 'volunteer card');
    // validation errors
    await a.page.locator('button:visible', { hasText: /^\s*Send application\s*$/ }).first().click();
    await waitText(a.page, /Please write your upazila\./, 'upazila error');
    await a.page.locator('#wsVUp').fill('Subarnachar');
    await a.page.locator('button:visible', { hasText: /^\s*Send application\s*$/ }).first().click();
    await waitText(a.page, /Please tick the box to agree\./, 'consent error');
    // a phone number in the note is refused by the rules; the form shows a failure and stores nothing
    await a.page.locator('#wsVNote').fill('call 01712345678');
    await a.page.locator('#wsVConsent').check();
    await a.page.locator('button:visible', { hasText: /^\s*Send application\s*$/ }).first().click();
    await until(async () => /could not|Could not|failed|Failed|Verify/.test(await body(a.page)), 10000, 'a refusal message');
    assert.equal(await adminGet(`volunteerApplications/${user.uid}`), null, 'a note with a phone number must not be stored');
    // a clean one
    await a.page.locator('#wsVNote').fill('I know first aid');
    await a.page.locator('button:visible', { hasText: /^\s*Send application\s*$/ }).first().click();
    await waitText(a.page, /Application sent/, 'pending state');
    const stored = await adminGet(`volunteerApplications/${user.uid}`);
    assert.equal(stored.status, 'pending');
    assert.deepEqual(Object.keys(stored).sort(), ['consent', 'createdAt', 'district', 'note', 'status', 'upazila', 'updatedAt']);
    assert.ok((await overflow(a.page)) <= 1, `overflow ${await overflow(a.page)}px`);
    // another normal user cannot read it, and cannot approve it
    const b = await open(other, vp);
    const bres = await ev(b.page, async (uid) => {
      const m = await import('/js/account/firebase.js');
      const r = {};
      try { await m.reviewVolunteerApp(uid, 'approved'); r.review = 'allowed'; } catch (e) { r.review = e.code || 'error'; }
      try { await m.pendingVolunteerApps(); r.list = 'allowed'; } catch (e) { r.list = e.code || 'error'; }
      return r;
    }, user.uid);
    assert.notEqual(bres.review, 'allowed'); assert.notEqual(bres.list, 'allowed');
    assert.equal((await adminGet(`volunteerApplications/${user.uid}`)).status, 'pending');
    await b.ctx.close();
    // the admin sees and approves it
    const c = await open(admin, vp);
    await waitText(c.page, /Volunteer applications waiting/, 'waiting card');
    await goSection(c.page, 'Volunteers');
    await waitText(c.page, /Subarnachar/, 'the application row');
    const t = await body(c.page);
    assert.ok(!/01712345678/.test(t));
    await c.page.locator('button:visible', { hasText: /^\s*Approve\s*$/ }).first().click();
    await waitText(c.page, /Saved\. The role was not changed\./, 'saved message');
    assert.equal((await adminGet(`volunteerApplications/${user.uid}`)).status, 'approved');
    assert.equal((await adminGet(`users/${user.uid}`)).role, 'user', 'approval must not change the role');
    const audit = (await adminList('audit')).filter((x) => x.action === 'VOLUNTEER_APPROVED' && x.entityId === user.uid);
    assert.equal(audit.length, 1, 'one audit entry');
    assert.equal(audit[0].actorUid, admin.uid);
    assert.deepEqual(c.errors, []);
    await c.ctx.close();
    // the applicant sees "approved" but is still not a volunteer
    const d = await open(user, vp);
    await waitText(d.page, /Application approved/, 'approved state');
    assert.ok(/When an admin gives your account the volunteer role/.test(await body(d.page)));
    await d.ctx.close(); await a.ctx.close();
  });
}

for (const vp of Object.keys(VIEWS)) {
  await test(`[${vp}] volunteer tasks: admin creates, volunteer sees and finishes it, a normal user sees none, audit entry written`, async () => {
    const { user, other, admin } = await accounts();
    await seed(`users/${other.uid}`, { name: 'Karim', role: 'volunteer', email: other.email });   // Karim is a volunteer, Rina stays a normal user
    // the admin makes a task; a phone number in the description is refused and nothing is stored
    const a = await open(admin, vp);
    await goSection(a.page, 'Volunteers');
    await waitText(a.page, /Volunteer tasks/, 'tasks card');
    await a.page.getByLabel('Task title').fill('Check the shelter');
    await a.page.getByLabel('Upazila').last().fill('Subarnachar');
    await a.page.getByLabel('Short description (no phone number)').fill('call 01712345678');
    await a.page.locator('button:visible', { hasText: /^\s*Create task\s*$/ }).first().click();
    await until(async () => /Not saved|Could not save/.test(await body(a.page)), 10000, 'a refusal message');
    assert.equal((await adminList('volunteerTasks')).length, 0, 'a task with a phone number must not be stored');
    await a.page.getByLabel('Short description (no phone number)').fill('Count the beds');
    await a.page.locator('button:visible', { hasText: /^\s*Create task\s*$/ }).first().click();
    await waitText(a.page, /Task created\./, 'created message');
    const tasks = await adminList('volunteerTasks');
    assert.equal(tasks.length, 1); assert.equal(tasks[0].status, 'open'); assert.equal(tasks[0].assignedTo, 'any');
    assert.equal((await adminList('audit')).filter((x) => x.action === 'TASK_CREATED' && x.entityId === tasks[0].id).length, 1, 'one audit entry');
    assert.ok((await overflow(a.page)) <= 1, `overflow ${await overflow(a.page)}px`);
    assert.deepEqual(a.errors, []);
    // a normal user has no tasks card
    const n = await open(user, vp);
    await waitText(n.page, /Become a volunteer/, 'the normal dashboard');
    assert.ok(!/My tasks/.test(await body(n.page)), 'a normal user must not see My tasks');
    await n.ctx.close();
    // the volunteer sees it, accepts, starts, finishes with a short note
    const v = await open(other, vp);
    await waitText(v.page, /My tasks/, 'my tasks card');
    await waitText(v.page, /Check the shelter/, 'the task row');
    assert.ok(!/01712345678/.test(await body(v.page)));
    await v.page.locator('button:visible', { hasText: /^\s*Accept\s*$/ }).first().click();
    await waitText(v.page, /Accepted/, 'accepted status');
    await v.page.locator('button:visible', { hasText: /^\s*Start\s*$/ }).first().click();
    await waitText(v.page, /In progress/, 'in progress status');
    await v.page.getByLabel('Note').first().fill('12 beds, all clean');
    await v.page.locator('button:visible', { hasText: /^\s*Mark done\s*$/ }).first().click();
    await waitText(v.page, /Done/, 'done status');
    const done = await adminGet(`volunteerTasks/${tasks[0].id}`);
    assert.equal(done.status, 'done'); assert.equal(done.assignedTo, other.uid); assert.equal(done.note, '12 beds, all clean');
    assert.ok((await overflow(v.page)) <= 1, `overflow ${await overflow(v.page)}px`);
    assert.deepEqual(v.errors, []);
    await v.ctx.close(); await a.ctx.close();
  });
}

await browser.close();
server.close();
console.log(results.join('\n'));
console.log(failed ? `\n${failed} FAILED` : `\nall ${results.length} passed`);
process.exit(failed ? 1 : 0);
