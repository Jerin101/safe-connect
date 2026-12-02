// Signed-in browser tests (Phase 2 verification): session recovery, Live Share (start / second browser / stop / failed stop / retry),
// SOS confirm request (owner, family member, duplicate, unauthorized) and the offline SOS queue (P4), with the REAL site code and the
// REAL firestore.rules on the Firebase Emulator Suite (see tests/browser/emu.mjs). No real account, project or data is used.
// Run:  npm run test:signed-in     (starts the emulators, runs this file, stops them)
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { startServer, makeUser, adminGet, adminList, adminSet, clearFirestore, signIn, signOut, whoAmI } from './emu.mjs';

const { server, base } = await startServer();
const browser = await chromium.launch({ channel: process.env.CHROME_PATH ? undefined : 'chrome', executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] });
const results = [];
let failed = 0;
async function test(name, fn) {
  try { await clearFirestore(); await fn(); results.push(`ok   ${name}`); } catch (e) { failed++; results.push(`FAIL ${name}\n     ${String(e.stack || e.message).split('\n').slice(0, 3).join('\n     ')}`); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 20000, what = 'condition') {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`timed out: ${what}`); await sleep(250); }
}
const EMU = /127\.0\.0\.1:(8080|9099)/;
async function newCtx() {
  const ctx = await browser.newContext({ viewport: { width: 420, height: 900 }, serviceWorkers: 'block', permissions: ['geolocation'], geolocation: { latitude: 22.8, longitude: 91.1, accuracy: 10 } });
  await ctx.addInitScript(() => {
    try { if (!localStorage.getItem('sc-lang')) localStorage.setItem('sc-lang', 'en'); } catch { /* none */ }
    // a switch for "no internet" that survives a reload: the page reads navigator.onLine
    Object.defineProperty(navigator, 'onLine', { get: () => { try { return localStorage.getItem('T_OFF') !== '1'; } catch { return true; } }, configurable: true });
  });
  return ctx;
}
const block = (ctx) => ctx.route(EMU, (r) => r.abort());
const unblock = (ctx) => ctx.unroute(EMU);
const setOff = (page, off) => page.evaluate((o) => { localStorage.setItem('T_OFF', o ? '1' : '0'); dispatchEvent(new Event(o ? 'offline' : 'online')); }, off);
async function openSos(ctx, user = null, hash = '#/sos') {
  const page = await ctx.newPage();
  page.on('dialog', (d) => d.dismiss());
  await page.goto(`${base}${hash}`, { waitUntil: 'domcontentloaded' });
  if (user) { await signIn(page, user); await page.reload({ waitUntil: 'domcontentloaded' }); }
  await page.waitForSelector('#sosCats .sos-cat, #live, #sos', { state: 'attached' });
  return page;
}
const openTools = (page) => page.evaluate(() => { document.getElementById('toolsBox').open = true; });
const store = (page, k) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || 'null'), k);
const text = (page, sel) => page.locator(sel).innerText();

await test('session recovery: sign in, reload, still signed in and verified; sign out really signs out', async () => {
  const u = await makeUser('rina');
  const ctx = await newCtx();
  const page = await openSos(ctx);
  assert.equal(await whoAmI(page), null);
  await signIn(page, u);
  await page.reload({ waitUntil: 'domcontentloaded' });
  const me = await whoAmI(page);
  assert.deepEqual(me, { uid: u.uid, verified: true });
  const page2 = await openSos(ctx);   // a new tab of the same browser
  assert.equal((await whoAmI(page2)).uid, u.uid);
  await signOut(page2);
  await page2.reload({ waitUntil: 'domcontentloaded' });
  assert.equal(await whoAmI(page2), null);
  await ctx.close();
});

await test('unauthorized: signed out and unverified accounts cannot start a live share; nothing is stored', async () => {
  const unv = await makeUser('unv', { verified: false });
  const ctx = await newCtx();
  const page = await openSos(ctx);
  await openTools(page);
  await page.getByRole('button', { name: /Start live location sharing/ }).click();
  await page.locator('#sosLiveShare').getByText(/Sign in first/).waitFor({ timeout: 20000 });
  await signIn(page, unv);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await openTools(page);
  await page.getByRole('button', { name: /Start live location sharing/ }).click();
  await page.locator('#sosLiveShare').getByText(/Verify your email/).waitFor({ timeout: 20000 });
  assert.equal((await adminList('live_shares')).length, 0);
  assert.equal(await page.locator('#sosLiveShare .live-on').count(), 0);
  await ctx.close();
});

async function startShare(ctx, user) {
  const page = await openSos(ctx, user);
  await openTools(page);
  await page.getByRole('button', { name: /Start live location sharing/ }).click();
  await page.locator('#sosLiveShare .live-on').waitFor({ timeout: 30000 });
  const rec = await store(page, 'sc-live');
  assert.ok(rec && rec.id, 'the share id is kept on this phone');
  return { page, id: rec.id };
}

await test('Live Share: start; a SECOND browser (no sign-in) sees it; it holds no name/email; Stop deletes it and the second browser sees it ended', async () => {
  const u = await makeUser('owner');
  const ctx = await newCtx();
  const { page, id } = await startShare(ctx, u);
  const doc = await adminGet(`live_shares/${id}`);
  assert.equal(doc.uid, u.uid);
  assert.deepEqual(Object.keys(doc).sort().filter((k) => !['battery', 'speed', 'heading'].includes(k)), ['expiresAt', 'lat', 'lon', 'startedAt', 'status', 'uid', 'updatedAt']);
  assert.ok(!JSON.stringify(doc).includes(u.email));
  const fam = await newCtx();
  const view = await fam.newPage();
  await view.goto(`${base}#/track/${id}`, { waitUntil: 'domcontentloaded' });
  await view.getByText(/Last update/).waitFor({ timeout: 30000 });
  const seen = await view.locator('#live').innerText();
  assert.ok(!seen.includes(u.email) && !seen.includes(u.uid), 'the family view shows no account details');
  await page.getByRole('button', { name: 'Stop sharing' }).click();
  await page.locator('#sosLiveShare').getByText(/Sharing stopped and the live location was deleted/).waitFor({ timeout: 20000 });
  assert.equal(await adminGet(`live_shares/${id}`), null, 'deleted on the server');
  await view.getByText(/Session ended or link expired/).waitFor({ timeout: 20000 });
  assert.deepEqual(await store(page, 'sc-live-del') || [], []);
  await ctx.close(); await fam.close();
});

await test('Live Share: FAILED stop keeps the deletion pending, survives a reload, and is retried after reconnecting (page reload)', async () => {
  const u = await makeUser('owner2');
  const ctx = await newCtx();
  const { page, id } = await startShare(ctx, u);
  await block(ctx);
  await page.getByRole('button', { name: 'Stop sharing' }).click();
  await page.locator('#sosLiveShare').getByText(/server could not be reached/).waitFor({ timeout: 30000 });
  assert.ok(await adminGet(`live_shares/${id}`), 'still on the server: it was NOT deleted, and the page does not say it was');
  assert.ok(((await store(page, 'sc-live-del')) || []).some((x) => x.id === id), 'pending deletion kept on the phone');
  await page.reload({ waitUntil: 'domcontentloaded' });   // still blocked
  await sleep(3000);
  assert.ok(((await store(page, 'sc-live-del')) || []).some((x) => x.id === id), 'pending deletion survives a reload');
  assert.ok(await adminGet(`live_shares/${id}`));
  await unblock(ctx);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await until(async () => (await adminGet(`live_shares/${id}`)) === null, 30000, 'the share is deleted after reconnecting');
  await until(async () => !((await store(page, 'sc-live-del')) || []).some((x) => x.id === id), 20000, 'the pending entry is cleared');
  await ctx.close();
});

await test('Live Share: FAILED stop is retried when the phone comes back online, with no reload', async () => {
  const u = await makeUser('owner3');
  const ctx = await newCtx();
  const { page, id } = await startShare(ctx, u);
  await block(ctx);
  await page.getByRole('button', { name: 'Stop sharing' }).click();
  await page.locator('#sosLiveShare').getByText(/server could not be reached/).waitFor({ timeout: 30000 });
  await unblock(ctx);
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await until(async () => (await adminGet(`live_shares/${id}`)) === null, 30000, 'deleted after the online event');
  await ctx.close();
});

// ---------- P2: SOS confirm request ----------
async function askFamily(ctx, user) {
  const page = await openSos(ctx, user);
  await openTools(page);
  await page.getByRole('button', { name: /Ask family to confirm/ }).click();
  await page.locator('#sosAck').getByText(/Saved on the server at/).waitFor({ timeout: 30000 });
  const rec = await store(page, 'sc-sosack');
  return { page, id: rec.id, rec };
}
await test('P2: owner asks; the record has no location or phone; the SMS gets the link; family confirms ONCE; owner sees identity and server time', async () => {
  const owner = await makeUser('owner'), mom = await makeUser('mom');
  const o = await newCtx();
  const { page, id, rec } = await askFamily(o, owner);
  assert.equal(rec.state, 'submitted');
  const ev = await adminGet(`sos_events/${id}`);
  assert.deepEqual(Object.keys(ev).sort(), ['createdAt', 'expiresAt', 'situation', 'status', 'uid']);
  assert.equal(ev.uid, owner.uid);
  assert.ok(!/lat|lon|phone|01[3-9]\d{8}/i.test(JSON.stringify(ev)), 'no location or phone number on the server');
  assert.ok((await page.inputValue('#sosMsg')).includes(`#/ack/${id}`), 'the message has the confirm link');
  assert.ok(!/notified|was told|(?<!Nothing )has been sent|was sent|delivered to/i.test(await text(page, '#sosAck')), 'no false claim');
  assert.match(await text(page, '#sosAck'), /cannot be known/);
  const f = await newCtx();
  const fam = await openSos(f, mom, `#/ack/${id}`);
  await fam.getByRole('button', { name: /I saw it and will help/ }).waitFor({ timeout: 30000 });
  const t0 = Date.now();
  await fam.getByRole('button', { name: /I saw it and will help/ }).click();
  await fam.getByText(/You confirmed at/).waitFor({ timeout: 20000 });
  const acks = await adminList(`sos_events/${id}/acks`);
  assert.equal(acks.length, 1);
  assert.deepEqual(Object.keys(acks[0]).sort(), ['at', 'id', 'name', 'uid']);
  assert.equal(acks[0].uid, mom.uid); assert.equal(acks[0].id, mom.uid); assert.equal(acks[0].name, 'mom');
  assert.ok(Math.abs(acks[0].at - t0) < 120000, 'the time is the server time, near now');
  await page.getByRole('button', { name: 'Check again' }).click();
  await page.locator('#sosAck').getByText(/Confirmed by mom/).waitFor({ timeout: 20000 });
  // duplicate: reloading shows it as already confirmed (no button); the stored record is not rewritten
  await fam.reload({ waitUntil: 'domcontentloaded' });
  await fam.getByText(/You confirmed at/).waitFor({ timeout: 30000 });
  assert.equal(await fam.getByRole('button', { name: /I saw it and will help/ }).count(), 0);
  const again = await fam.evaluate(async (i) => { const m = await import('/js/account/firebase.js'); return m.ackSosEvent(i, 'Someone else'); }, id);
  assert.equal(again.already, true);
  const after = await adminList(`sos_events/${id}/acks`);
  assert.equal(after.length, 1); assert.equal(after[0].at, acks[0].at); assert.equal(after[0].name, 'mom');
  await o.close(); await f.close();
});
await test('P2: unauthorized people cannot confirm or read confirmations; the owner cannot confirm their own request', async () => {
  const owner = await makeUser('owner'), unv = await makeUser('unv', { verified: false }), stranger = await makeUser('stranger'), mom = await makeUser('mom');
  const o = await newCtx();
  const { page, id } = await askFamily(o, owner);
  // signed out: asked to sign in, no confirm button
  const c1 = await newCtx(); const p1 = await openSos(c1, null, `#/ack/${id}`);
  await p1.getByText(/Sign in with a verified account/).waitFor({ timeout: 30000 });
  assert.equal(await p1.getByRole('button', { name: /I saw it and will help/ }).count(), 0);
  // unverified: can see the button but the server refuses; nothing is stored
  const c2 = await newCtx(); const p2 = await openSos(c2, unv, `#/ack/${id}`);
  await p2.getByRole('button', { name: /I saw it and will help/ }).click();
  await p2.getByText(/Could not save/).waitFor({ timeout: 20000 });
  assert.equal((await adminList(`sos_events/${id}/acks`)).length, 0);
  // the owner opening the link: "your own request", no button
  const p3 = await openSos(o, owner, `#/ack/${id}`);
  await p3.getByText(/your own request/).waitFor({ timeout: 30000 });
  assert.equal(await p3.getByRole('button', { name: /I saw it and will help/ }).count(), 0);
  // a verified stranger who is not the owner can confirm only because they hold the link (documented); but cannot LIST confirmations
  const c4 = await newCtx(); const p4 = await openSos(c4, stranger, `#/ack/${id}`);
  await p4.getByRole('button', { name: /I saw it/ }).waitFor({ timeout: 30000 });
  const code = await p4.evaluate(async (i) => { const m = await import('/js/account/firebase.js'); try { await m.listAcks(i); return 'allowed'; } catch (e) { return e.code; } }, id);
  assert.equal(code, 'permission-denied');
  // a wrong id is "ended or does not exist", never someone else's request
  const p5 = await openSos(c4, mom, '#/ack/AAAAAAAAAAAAAAAAAAAAAAAA');
  await p5.getByText(/ended, expired or does not exist/).waitFor({ timeout: 30000 });
  await o.close(); await c1.close(); await c2.close(); await c4.close();
});

// ---------- P4: offline queue ----------
const PANEL_BAD = /notified|was told|(?<!Nothing )has been sent|was sent|delivered to|family knows/i;
await test('P4: made offline it is queued (not saved); survives a reload; on reconnect with the page open it is saved ONCE', async () => {
  const owner = await makeUser('owner');
  const ctx = await newCtx();
  const page = await openSos(ctx, owner);
  await openTools(page);
  await block(ctx); await setOff(page, true);
  await page.getByRole('button', { name: /Ask family to confirm/ }).click();
  await page.locator('#sosAck').getByText(/Kept on this phone since/).waitFor({ timeout: 20000 });
  const r1 = await store(page, 'sc-sosack');
  assert.equal(r1.state, 'queued');
  assert.equal((await adminList('sos_events')).length, 0, 'nothing is on the server');
  assert.ok(!/Saved on the server/.test(await text(page, '#sosAck')));
  assert.ok(!PANEL_BAD.test(await text(page, '#sosAck')));
  assert.ok((await page.inputValue('#sosMsg')).includes(`#/ack/${r1.id}`));
  await page.reload({ waitUntil: 'domcontentloaded' });   // still offline
  await openTools(page);
  await page.locator('#sosAck').getByText(/Kept on this phone since/).waitFor({ timeout: 20000 });
  const r2 = await store(page, 'sc-sosack');
  assert.equal(r2.id, r1.id); assert.equal(r2.queuedAt, r1.queuedAt);
  // reconnect while the page stays open
  await unblock(ctx); await setOff(page, false);
  await page.locator('#sosAck').getByText(/Saved on the server at/).waitFor({ timeout: 40000 });
  const events = await adminList('sos_events');
  assert.equal(events.length, 1); assert.equal(events[0].id, r1.id);
  assert.equal((await store(page, 'sc-sosack')).state, 'submitted');
  assert.ok(!PANEL_BAD.test(await text(page, '#sosAck')));
  await ctx.close();
});
await test('P4: online but the server fails: the request stays recoverable (same id) and "Retry now" saves it', async () => {
  const owner = await makeUser('owner');
  const ctx = await newCtx();
  const page = await openSos(ctx, owner);
  await openTools(page);
  await block(ctx);   // the phone thinks it is online but the server cannot be reached
  await page.getByRole('button', { name: /Ask family to confirm/ }).click();
  await page.locator('#sosAck').getByText(/Could not save it on the server|Trying to save|Waiting to be sent/).waitFor({ timeout: 60000 });
  const r = await until(async () => { const x = await store(page, 'sc-sosack'); return x && x.state !== 'retrying' ? x : null; }, 60000, 'a settled failed state');
  assert.notEqual(r.state, 'submitted');
  assert.equal((await adminList('sos_events')).length, 0);
  await unblock(ctx);
  await page.getByRole('button', { name: 'Retry now' }).click();
  await page.locator('#sosAck').getByText(/Saved on the server at/).waitFor({ timeout: 40000 });
  const ev = await adminList('sos_events');
  assert.equal(ev.length, 1); assert.equal(ev[0].id, r.id, 'the same id was reused');
  await ctx.close();
});
await test('P4: if the server ALREADY has this id (an earlier try got through but the phone never heard), the retry does not write a second record', async () => {
  const owner = await makeUser('owner');
  const ctx = await newCtx();
  const page = await openSos(ctx, owner);
  await openTools(page);
  await block(ctx); await setOff(page, true);
  await page.getByRole('button', { name: /Ask family to confirm/ }).click();
  await page.locator('#sosAck').getByText(/Kept on this phone since/).waitFor({ timeout: 20000 });
  const rec = await store(page, 'sc-sosack');
  // the "lost reply" outcome: the server has the record under the same id and the phone still thinks it is queued
  await adminSet(`sos_events/${rec.id}`, { uid: owner.uid, situation: rec.situation, status: 'open', createdAt: new Date(), expiresAt: new Date(Date.now() + 3600000) });
  assert.equal((await adminList('sosLimits')).length, 0);
  await unblock(ctx); await setOff(page, false);
  await page.locator('#sosAck').getByText(/Saved on the server at/).waitFor({ timeout: 40000 });
  const ev = await adminList('sos_events');
  assert.equal(ev.length, 1); assert.equal(ev[0].id, rec.id);
  assert.equal((await adminList('sosLimits')).length, 0, 'the retry wrote nothing: it found the record and stopped');
  assert.equal((await store(page, 'sc-sosack')).state, 'submitted');
  await ctx.close();
});

await browser.close();
server.close();
console.log(results.join('\n'));
console.log(failed ? `\n${failed} FAILED` : `\nall ${results.length} passed`);
process.exit(failed ? 1 : 0);
