// Phase 1: live location sharing started from the SOS page (js/live/live.js startSos / stopSos / sosState),
// the live link in the SOS message (js/sos/help-message.js buildSms + trackLink), and the regression of the normal Live page and Safe Commute.
// Firebase and the GPS are replaced by stand-ins, so there is no network and no browser.
// Run: node --test tests/sos-live-test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as TRACK from '../src/js/live/track.js';
import { buildSms, trackLink, helpLink, smsParts, SITE_URL } from '../src/js/sos/help-message.js';

/* ---------- a tiny browser ---------- */
class FakeEl {
  constructor(tag, cls, text) { this.tag = tag; this.className = cls || ''; this.children = []; this.text = text || ''; this.handlers = {}; this.attrs = {}; this.isConnected = true; }
  append(...k) { this.children.push(...k); } prepend(...k) { this.children.unshift(...k); }
  replaceChildren(...k) { this.children = k; }
  addEventListener(n, f) { this.handlers[n] = f; }
  setAttribute(k, v) { this.attrs[k] = v; }
  querySelector() { return null; } querySelectorAll() { return []; }
  set textContent(v) { this.text = v; } get textContent() { return this.text; }
  flat() { return [this, ...this.children.flatMap((c) => (c && c.flat ? c.flat() : []))]; }
}
const events = new EventTarget();
const heard = [];
events.addEventListener('sc-live', () => heard.push(Date.now()));
const onlineHandlers = [];   // so a new page (makeLive) never hears the 'online' of an old one
globalThis.addEventListener = (n, f) => { if (n === 'online') onlineHandlers.push(f); events.addEventListener(n, f); };
globalThis.removeEventListener = (n, f) => events.removeEventListener(n, f);
globalThis.dispatchEvent = (e) => events.dispatchEvent(e);
globalThis.document = { addEventListener() {}, visibilityState: 'hidden', createElementNS: (ns, tag) => new FakeEl(tag), createElement: (tag) => new FakeEl(tag) };
const disk = new Map();
globalThis.localStorage = { getItem: (k) => (disk.has(k) ? disk.get(k) : null), setItem: (k, v) => disk.set(k, String(v)), removeItem: (k) => disk.delete(k) };
const setNavigator = (nav) => Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true, writable: true });

const EN = JSON.parse(readFileSync('src/js/lang/en.json', 'utf8')), BN = JSON.parse(readFileSync('src/js/lang/bn.json', 'utf8'));

/* GPS stand-in: 'fix' answers at once; 'denied' answers with code 1; 'none' has no geolocation at all */
let watches = 0;
function gps(mode) {
  if (mode === 'none') return undefined;
  return {
    getCurrentPosition: (ok, bad) => (mode === 'fix' ? ok(pos()) : bad({ code: mode === 'denied' ? 1 : 2 })),
    watchPosition: (ok, bad) => { watches++; (mode === 'fix' ? ok(pos()) : bad({ code: mode === 'denied' ? 1 : 2 })); return watches; },
    clearWatch: () => { watches--; },
  };
}
const pos = () => ({ coords: { latitude: 22.36123, longitude: 91.12987, accuracy: 12, speed: null, heading: null }, timestamp: Date.now() });

/* Firebase stand-in */
function fakeFirebase({ user = { uid: 'u1' }, verified = true, startError = null, endError = null, refuse = [] } = {}) {
  let endErr = endError;
  const log = { start: [], update: 0, end: [], loads: 0, setEndError: (e) => { endErr = e; } };
  return { log, mod: {
    currentUser: async () => user, isVerified: async () => verified,
    startShare: async (...a) => { if (startError) throw startError; log.start.push(a); },
    updateShare: async () => { log.update++; }, endShare: async (id) => { if (endErr) throw endErr; if (refuse.includes(id)) throw Object.assign(new Error('denied'), { code: 'permission-denied' }); log.end.push(id); },
    setCommute: async () => {}, signIn: () => {},
  } };
}

const { initLive } = await import('../src/js/live/live.js');
// keep: true = the same phone storage as before (a page reload); the default is a fresh phone.
function makeLive(fb, { people = [], online = true, geo = 'fix', keep = false } = {}) {
  setNavigator({ onLine: online, geolocation: gps(geo), getBattery: async () => ({ level: 0.8 }), userAgent: 'test' });
  for (const f of onlineHandlers.splice(0)) events.removeEventListener('online', f);
  if (!keep) disk.clear();
  watches = 0;
  const toasts = [];
  const ctx = {
    el: (tag, cls, text) => new FakeEl(tag, cls, text), store: { get: (k) => disk.get(k) ?? null, set: (k, v) => disk.set(k, String(v)) },
    digits: (x) => String(x), go() {}, lang: () => 'en', toast: (t) => toasts.push(t), texts: () => EN.page.live, people: () => people, signIn() {},
    modules: { track: TRACK, firebase: fb.mod },
  };
  return { live: initLive(ctx), toasts };
}
const cleanups = [];
const own = (live) => { cleanups.push(() => live.stopSos().catch(() => {})); return live; };
after(async () => { for (const c of cleanups) await c(); });

/* ---------- SOS + live tracking ---------- */
test('SOS live share: starts only on the call, creates ONE share, reports a real link and an active state', async () => {
  const fb = fakeFirebase(); const { live } = makeLive(fb); own(live);
  assert.equal(live.sosState().active, false, 'nothing is active before the person taps');
  assert.equal(fb.log.start.length, 0, 'nothing is created by loading the page');
  const before = heard.length;
  const r = await live.startSos();
  assert.equal(r.ok, true);
  assert.match(r.link, new RegExp(`^${SITE_URL.replace(/[.]/g, '\\.')}#/track/[A-Za-z0-9]{24,40}$`));
  assert.equal(fb.log.start.length, 1);
  const [id, mins, point, commute] = fb.log.start[0];
  assert.equal(id, r.id); assert.equal(mins, 60); assert.deepEqual(commute, {}, 'SOS never carries a Safe Commute plate or destination');
  assert.equal(point.lat, 22.36123);
  const st = live.sosState();
  assert.equal(st.active, true); assert.equal(st.link, r.link); assert.ok(st.expiresAt > Date.now());
  assert.ok(heard.length > before, 'the page is told (sc-live) so the SMS can add the link');
  assert.deepEqual(Object.keys(JSON.parse(disk.get('sc-live'))).sort(), ['expiresAt', 'id', 'uid'], 'the phone keeps only the id, the account and the end time, never a position');
  await live.stopSos();
});

test('SOS live share: a second tap or a double tap never makes a second share', async () => {
  const fb = fakeFirebase(); const { live } = makeLive(fb); own(live);
  const [a, b] = await Promise.all([live.startSos(), live.startSos()]);
  assert.equal(fb.log.start.length, 1, 'two taps at once make one share');
  assert.ok([a, b].filter((x) => x.ok).length >= 1);
  const again = await live.startSos();
  assert.equal(again.ok, true); assert.equal(again.reused, true); assert.equal(again.id, live.sosState().id);
  assert.equal(fb.log.start.length, 1, 'a tap while sharing reuses the share');
  await live.stopSos();
});

test('SOS live share: creation failure is reported, nothing is shown as active, no GPS watch is left running', async () => {
  const fb = fakeFirebase({ startError: Object.assign(new Error('x'), { code: 'unavailable' }) }); const { live } = makeLive(fb);
  const r = await live.startSos();
  assert.deepEqual([r.ok, r.reason], [false, 'failed']);
  assert.equal(live.sosState().active, false);
  assert.equal(watches, 0, 'no GPS watch left running');
  assert.equal(disk.size, 0);
});

test('SOS live share: the rules limit (one a minute, 20 a day) gets its own message', async () => {
  for (const code of ['limit-wait', 'limit-day']) {
    const { live } = makeLive(fakeFirebase({ startError: Object.assign(new Error(code), { code }) }));
    assert.equal((await live.startSos()).reason, code);
    assert.ok(EN.page.emergency.sosLive.err[code] && BN.page.emergency.sosLive.err[code]);
  }
});

test('SOS live share: GPS permission denied, no GPS in the browser, no fix', async () => {
  for (const [geo, reason] of [['denied', 'denied'], ['none', 'nogps'], ['unavailable', 'nofix']]) {
    const fb = fakeFirebase(); const { live } = makeLive(fb, { geo });
    const r = await live.startSos();
    assert.deepEqual([r.ok, r.reason], [false, reason], geo);
    assert.equal(fb.log.start.length, 0, 'no share is created without a position');
    assert.equal(live.sosState().active, false);
  }
});

test('SOS live share: no internet means no share, and Firebase is not even asked', async () => {
  const fb = fakeFirebase(); const { live } = makeLive(fb, { online: false });
  const r = await live.startSos();
  assert.deepEqual([r.ok, r.reason], [false, 'offline']);
  assert.equal(fb.log.start.length, 0); assert.equal(live.sosState().active, false);
});

test('SOS live share: not signed in, or email not verified, never starts a share', async () => {
  let fb = fakeFirebase({ user: null }); let { live } = makeLive(fb);
  assert.equal((await live.startSos()).reason, 'signin');
  fb = fakeFirebase({ verified: false }); ({ live } = makeLive(fb));
  assert.equal((await live.startSos()).reason, 'verify');
  assert.equal(fb.log.start.length, 0);
});

test('SOS live share: stopping deletes the share and says whether the server could be reached', async () => {
  let fb = fakeFirebase(); let { live } = makeLive(fb);
  const r = await live.startSos();
  assert.equal(await live.stopSos(), true);
  assert.deepEqual(fb.log.end, [r.id]); assert.equal(live.sosState().active, false);
  fb = fakeFirebase({ endError: Object.assign(new Error('x'), { code: 'unavailable' }) }); ({ live } = makeLive(fb));
  await live.startSos();
  assert.equal(await live.stopSos(), false, 'the server was not reached: the page must say so');
  assert.equal(live.sosState().active, false, 'it is stopped on this phone either way');
  assert.equal(watches, 0);
});

test('SOS state is never "active" after the time is over', async () => {
  const fb = fakeFirebase(); const { live } = makeLive(fb); own(live);
  await live.startSos();
  assert.equal(live.sosState(Date.now() + 61 * 60000).active, false);
  await live.stopSos();
});

/* ---------- the SMS ---------- */
const texts = (L) => ({ ...L.ui.bipod.sms, noLoc: L.ui.noLoc });
const SNAP = helpLink({ lat: 22.36123, lon: 91.12987, accuracy: 12 }, Date.UTC(2026, 10, 2, 13), 'danger');
const ID = 'AbCdEfGhIjKlMnOpQrStUvWx12';

test('SMS: with a real share it keeps the snapshot AND adds the live link; without one it is exactly the old message', () => {
  for (const L of [EN, BN]) {
    const sit = L.ui.sits.danger[1];
    const old = buildSms({ texts: texts(L), situation: sit, area: 'X', police: '01320101478', link: SNAP });
    const withLive = buildSms({ texts: texts(L), situation: sit, area: 'X', police: '01320101478', link: SNAP, trackLink: trackLink(ID) });
    assert.ok(withLive.startsWith(old), 'the old message is untouched');
    assert.ok(withLive.includes(SNAP) && /a\d+/.test(SNAP), 'snapshot link, time and accuracy stay');
    assert.ok(withLive.endsWith(`${SITE_URL}#/track/${ID}`));
    assert.equal(buildSms({ texts: texts(L), situation: sit, area: 'X', police: '01320101478', link: SNAP, trackLink: '' }), old);
    assert.ok(smsParts(withLive).parts <= 5, 'still a short message');
  }
});

test('trackLink only accepts a real share id', () => {
  for (const bad of ['', null, undefined, 'short', 'has space 123456789012345678', 'x'.repeat(41), '../../etc/passwd/aaaaaaaaaaaa']) assert.equal(trackLink(bad), '', String(bad));
  assert.equal(trackLink(ID), `${SITE_URL}#/track/${ID}`);
});

test('wiring: the SMS asks the live module (not a flag) and the panel never claims a send or delivery', () => {
  const pv = readFileSync('src/js/main.js', 'utf8');
  assert.ok(/trackLink:[^\n]*live\.sosState\(\)/.test(pv), 'trackLink comes from sosState().active');
  assert.ok(/addEventListener\('sc-live'/.test(pv), 'the message is refreshed when sharing starts or ends');
  for (const L of [EN, BN]) {
    const flat = JSON.stringify(L.page.emergency.sosLive);
    assert.ok(!/delivered|was sent|has been sent|sent to|পৌঁছে গেছে|পাঠানো হয়েছে।/.test(flat.replace(/শেষ লোকেশন পাঠানো হয়েছে/g, '')), 'no send/delivery claim');
    const keys = ['title', 'intro', 'start', 'starting', 'finding', 'on', 'endsIn', 'lastSent', 'stale', 'smsNote', 'copy', 'stop', 'stopped', 'stoppedLocal', 'signIn', 'keep'];
    for (const k of keys) assert.ok(L.page.emergency.sosLive[k], k);
    for (const k of ['offline', 'signin', 'verify', 'nogps', 'denied', 'nofix', 'failed', 'busy']) assert.ok(L.page.emergency.sosLive.err[k], k);
  }
});

/* ---------- regression: the normal Live page and Safe Commute still work ---------- */
function press(root, label) { const b = root.flat().find((n) => n.tag === 'button' && n.text === label); assert.ok(b, `button "${label}"`); return b.handlers.click({ currentTarget: b }); }

test('regression: the Live page Start button creates one share with the chosen time and shows it as active', async () => {
  const fb = fakeFirebase(); const { live } = makeLive(fb); own(live);
  const view = new FakeEl('div');
  await live.show(view);
  assert.ok(view.flat().some((n) => n.text === EN.page.live.start), 'start button is there');
  assert.equal(fb.log.start.length, 0, 'opening the page starts nothing');
  await press(view, EN.page.live.start);
  assert.equal(fb.log.start.length, 1); assert.equal(fb.log.start[0][1], 60);
  assert.ok(view.flat().some((n) => n.text === EN.page.live.sharingNow), 'shown as sharing');
  assert.equal(fb.log.start.length, 1, 'one share only');
  await live.stopSos();
});

test('regression: Safe Commute from a ride passes the plate and destination; a phone number as destination is dropped', async () => {
  let fb = fakeFirebase(); let { live } = makeLive(fb); own(live);
  live.shareRide({ vehicleNo: 'Dhaka Metro-Th 11-2345', vehicleType: 'cng', destination: 'Maijdee bus stand' });
  const view = new FakeEl('div'); await live.show(view);
  await press(view, EN.page.live.start);
  assert.deepEqual(fb.log.start[0][3], { vehicleNo: 'Dhaka Metro-Th 11-2345', vehicleType: 'cng', destination: 'Maijdee bus stand' });
  await live.stopSos();
  fb = fakeFirebase(); ({ live } = makeLive(fb)); own(live);
  live.shareRide({ vehicleNo: 'Dhaka Metro-Th 11-2345', vehicleType: 'cng', destination: '01712345678' });
  const v2 = new FakeEl('div'); await live.show(v2); await press(v2, EN.page.live.start);
  assert.equal(fb.log.start[0][3].destination, undefined, 'a phone number is never sent as the destination');
  await live.stopSos();
});

/* ---------- F1 / F2: a stop that could not reach the server is never forgotten ---------- */
const UNAVAILABLE = Object.assign(new Error('offline'), { code: 'unavailable' });
const pending = () => JSON.parse(disk.get('sc-live-del') || '[]');
const settle = () => new Promise((r) => setTimeout(r, 20));
const GONE = 'A'.repeat(30);   // a valid-looking share id

test('F1 stop online: deleted at once, nothing waits', async () => {
  const fb = fakeFirebase(); const { live } = makeLive(fb);
  const r = await live.startSos();
  assert.equal(await live.stopSos(), true);
  assert.deepEqual(fb.log.end, [r.id]);
  assert.equal(live.pendingCount(), 0);
  assert.equal(disk.get('sc-live') || '', '', 'the saved share is gone');
});

test('F1 stop offline: the id is kept for a retry, and the answer says it is not deleted', async () => {
  const fb = fakeFirebase({ endError: UNAVAILABLE }); const { live } = makeLive(fb, { online: false });
  setNavigator({ onLine: true, geolocation: gps('fix'), getBattery: async () => ({ level: 0.8 }), userAgent: 'test' });
  const r = await live.startSos();
  setNavigator({ onLine: false, geolocation: gps('fix'), userAgent: 'test' });
  assert.equal(await live.stopSos(), false, 'not confirmed → false, never a success');
  assert.deepEqual(pending().map((p) => [p.id, p.uid]), [[r.id, 'u1']]);
  assert.equal(live.sosState().active, false, 'stopped on this phone');
  assert.deepEqual(fb.log.end, []);
});

test('F1 the waiting deletion survives a reload, is NOT tried offline, and is tried when the phone is back online', async () => {
  let fb = fakeFirebase({ endError: UNAVAILABLE }); let { live } = makeLive(fb);
  const r = await live.startSos();
  assert.equal(await live.stopSos(), false);
  fb = fakeFirebase(); ({ live } = makeLive(fb, { online: false, keep: true }));   // reload, still offline
  await settle();
  assert.equal(live.pendingCount(), 1, 'survived the reload');
  assert.deepEqual(fb.log.end, [], 'no attempt while offline');
  setNavigator({ onLine: true, geolocation: gps('fix'), userAgent: 'test' });
  globalThis.dispatchEvent(new Event('online'));   // reconnection
  await live.flushPending();
  assert.deepEqual(fb.log.end, [r.id]);
  assert.equal(live.pendingCount(), 0, 'cleared only after the server confirmed');
});

test('F1 a reload while online retries on page load by itself', async () => {
  let fb = fakeFirebase({ endError: UNAVAILABLE }); let { live } = makeLive(fb);
  const r = await live.startSos(); await live.stopSos();
  fb = fakeFirebase(); ({ live } = makeLive(fb, { keep: true }));
  await live.flushPending(); await settle();
  assert.deepEqual(fb.log.end, [r.id]); assert.equal(live.pendingCount(), 0);
});

test('F1 several waiting deletions are all kept and all retried, each exactly once', async () => {
  let fb = fakeFirebase({ endError: UNAVAILABLE }); let { live } = makeLive(fb);
  const ids = [];
  for (let i = 0; i < 3; i++) { ids.push((await live.startSos()).id); await live.stopSos(); }
  assert.equal(new Set(ids).size, 3);
  assert.equal(live.pendingCount(), 3);
  fb.log.setEndError(null);
  assert.equal(await live.flushPending(), 0);
  assert.deepEqual(fb.log.end.slice().sort(), ids.slice().sort());
});

test('F1 retrying again is harmless: no second delete, and two calls at once run once', async () => {
  const fb = fakeFirebase({ endError: UNAVAILABLE }); const { live } = makeLive(fb);
  const r = await live.startSos(); await live.stopSos();
  fb.log.setEndError(null);
  const [a, b] = await Promise.all([live.flushPending(), live.flushPending()]);
  assert.deepEqual([a, b], [0, 0]);
  await live.flushPending(); await live.flushPending();
  assert.deepEqual(fb.log.end, [r.id], 'one delete only');
});

test('F1 a share that ran out while the page was closed is deleted on the next load; a long-dead one is just forgotten', async () => {
  const fb = fakeFirebase(); makeLive(fb);   // fresh phone
  disk.set('sc-live', JSON.stringify({ id: GONE, uid: 'u1', expiresAt: Date.now() - 60000 }));   // ended a minute ago, never cleaned
  disk.set('sc-live-del', JSON.stringify([{ id: 'B'.repeat(30), uid: 'u1', until: Date.now() - 1 }]));   // over for more than an hour
  const again = fakeFirebase(); const { live } = makeLive(again, { keep: true });
  await live.flushPending(); await settle();
  assert.deepEqual(again.log.end, [GONE], 'the expired one is deleted, the long-dead one is not even tried');
  assert.equal(live.pendingCount(), 0);
  assert.equal(live.sosState().active, false);
});

test('F1 another account\'s waiting share is left alone, and a refused delete (already gone) stops being retried', async () => {
  let fb = fakeFirebase(); makeLive(fb);
  const until = Date.now() + 3600000;
  disk.set('sc-live-del', JSON.stringify([{ id: GONE, uid: 'someone-else', until }, { id: 'C'.repeat(30), uid: 'u1', until }]));
  fb = fakeFirebase({ refuse: ['C'.repeat(30)] }); const { live } = makeLive(fb, { keep: true });
  await live.flushPending();
  assert.deepEqual(fb.log.end, [], 'nothing deleted: the other account\'s share is not touched');
  assert.deepEqual(pending().map((p) => p.id), [GONE], 'the refused one is dropped, the other account\'s one is kept');
});

test('F1 nothing is tried while signed out', async () => {
  let fb = fakeFirebase(); makeLive(fb);
  disk.set('sc-live-del', JSON.stringify([{ id: GONE, uid: 'u1', until: Date.now() + 3600000 }]));
  fb = fakeFirebase({ user: null }); const { live } = makeLive(fb, { keep: true });
  assert.equal(await live.flushPending(), 1);
  assert.deepEqual(fb.log.end, []);
});

test('F2 reload with a running share: it is NOT ended, it shows as not updating, and Stop still works (deleting the same share)', async () => {
  let fb = fakeFirebase(); let { live } = makeLive(fb); own(live);   // the old page's timers are stopped at the end of the run
  const r = await live.startSos();
  fb = fakeFirebase(); ({ live } = makeLive(fb, { keep: true }));   // the page was closed and opened again
  await settle();
  const st = live.sosState();
  assert.equal(st.active, true); assert.equal(st.id, r.id); assert.equal(st.stale, true, 'honest: nothing is being sent now');
  assert.deepEqual(fb.log.end, [], 'not silently terminated');
  assert.equal(watches, 0, 'no GPS is read just because the page loaded');
  assert.equal(await live.stopSos(), true);
  assert.deepEqual(fb.log.end, [r.id]);
  assert.equal(live.pendingCount(), 0);
});

test('F2 reload with a waiting deletion and no running share: the SOS page is not "active"', async () => {
  let fb = fakeFirebase({ endError: UNAVAILABLE }); let { live } = makeLive(fb);
  await live.startSos(); await live.stopSos();
  fb = fakeFirebase({ endError: UNAVAILABLE }); ({ live } = makeLive(fb, { keep: true }));
  await live.flushPending();
  assert.equal(live.sosState().active, false);
  assert.equal(live.pendingCount(), 1, 'still waiting: the server was still unreachable');
});

test('F1 the texts exist in both languages, and "not deleted yet" never claims a deletion', () => {
  for (const L of [EN, BN]) {
    assert.ok(L.page.live.endedPending && L.page.live.leaveWarn);
    assert.ok(L.page.emergency.sosLive.stoppedLocal);
  }
  assert.doesNotMatch(EN.page.live.endedPending, /was deleted|are deleted/);
});

/* ---------- review fixes: a refusal is "already gone" only for the signed-in account's own entry; storage write check; duplicates ---------- */
const WAIT = (...e) => disk.set('sc-live-del', JSON.stringify(e.map((x) => ({ until: Date.now() + 3600000, ...x }))));
const KEEP_ID = 'K'.repeat(30);
async function refusedEntry(entry, endError, user = { uid: 'u1' }) {
  makeLive(fakeFirebase());
  WAIT(entry);
  const fb = fakeFirebase({ user, refuse: endError ? [] : [KEEP_ID], endError }); const { live } = makeLive(fb, { keep: true });
  await live.flushPending();
  return { fb, left: pending() };
}

test('permission-denied + the entry\'s stored account matches the signed-in account: the entry is cleared (it can only be gone)', async () => {
  const { left } = await refusedEntry({ id: KEEP_ID, uid: 'u1' });
  assert.deepEqual(left, []);
});
test('permission-denied + the entry has NO stored account: the entry is kept (a refusal proves nothing)', async () => {
  const { fb, left } = await refusedEntry({ id: KEEP_ID });
  assert.deepEqual(left.map((p) => p.id), [KEEP_ID]); assert.deepEqual(fb.log.end, []);
});
test('permission-denied + the entry belongs to ANOTHER account: it is not even tried, and it is kept', async () => {
  const { fb, left } = await refusedEntry({ id: KEEP_ID, uid: 'someone-else' });
  assert.deepEqual(left.map((p) => p.id), [KEEP_ID]); assert.deepEqual(fb.log.end, []);
});
test('network error: the entry is kept, whatever its account', async () => {
  for (const e of [{ id: KEEP_ID, uid: 'u1' }, { id: KEEP_ID }]) {
    const { left } = await refusedEntry(e, UNAVAILABLE);
    assert.deepEqual(left.map((p) => p.id), [KEEP_ID]);
  }
});
test('account switch A → signed out → B → A: nothing is lost and nothing is deleted with B\'s sign-in', async () => {
  let fb = fakeFirebase({ endError: UNAVAILABLE, user: { uid: 'A' } }); let { live } = makeLive(fb);
  const r = await live.startSos(); await live.stopSos();
  for (const user of [null, { uid: 'B' }]) {
    fb = fakeFirebase({ user, refuse: [r.id] }); ({ live } = makeLive(fb, { keep: true }));
    await live.flushPending();
    assert.deepEqual(fb.log.end, []); assert.equal(live.pendingCount(), 1);
  }
  fb = fakeFirebase({ user: { uid: 'A' } }); ({ live } = makeLive(fb, { keep: true }));
  await live.flushPending();
  assert.deepEqual(fb.log.end, [r.id]); assert.equal(live.pendingCount(), 0);
});

test('storage full: the saved share stays as the record, the answer is "not deleted", and the share can be stopped again later', async () => {
  const fb = fakeFirebase({ endError: UNAVAILABLE }); const { live } = makeLive(fb);
  const r = await live.startSos();
  const real = disk.set.bind(disk);
  disk.set = (k, v) => (k === 'sc-live-del' ? disk : real(k, v));   // the page store swallows write errors: nothing is saved
  assert.equal(await live.stopSos(), false);
  disk.set = real;
  assert.equal(JSON.parse(disk.get('sc-live')).id, r.id, 'the active-share record is NOT cleared');
  assert.equal(live.pendingCount(), 0);
  assert.equal(live.sosState().active, true, 'still visible, so the person can tap Stop again');
  fb.log.setEndError(null);
  assert.equal(await live.stopSos(), true);
  assert.deepEqual(fb.log.end, [r.id]);
  assert.equal(disk.get('sc-live'), '', 'cleared once the server confirmed');
  assert.ok(EN.page.live.endedNotSaved && BN.page.live.endedNotSaved);
  assert.doesNotMatch(EN.page.live.endedNotSaved, /was deleted|are deleted/);
});
test('storage full but the server deletes it: success, nothing left behind', async () => {
  const fb = fakeFirebase(); const { live } = makeLive(fb);
  const r = await live.startSos();
  const real = disk.set.bind(disk);
  disk.set = (k, v) => (k === 'sc-live-del' ? disk : real(k, v));
  assert.equal(await live.stopSos(), true);
  disk.set = real;
  assert.deepEqual(fb.log.end, [r.id]); assert.equal(disk.get('sc-live'), ''); assert.equal(live.sosState().active, false);
});

test('duplicate waiting ids: one delete only, and the account id and the later end time are kept', async () => {
  makeLive(fakeFirebase());
  const soon = Date.now() + 3600000, later2 = soon + 7200000;
  WAIT({ id: KEEP_ID, until: soon }, { id: KEEP_ID, uid: 'u1', until: later2 }, { id: KEEP_ID, uid: 'u1', until: soon });
  let fb = fakeFirebase({ endError: UNAVAILABLE }); let { live } = makeLive(fb, { keep: true });
  assert.equal(live.pendingCount(), 1, 'three entries, one id');
  await live.flushPending();   // keeps the entry (network error), and writes nothing different
  fb = fakeFirebase(); ({ live } = makeLive(fb, { keep: true }));
  await live.flushPending();
  assert.deepEqual(fb.log.end, [KEEP_ID], 'one Firestore delete');
  assert.equal(live.pendingCount(), 0);
  // the merged entry has the account id and the later time
  WAIT({ id: KEEP_ID, until: soon }, { id: KEEP_ID, uid: 'u1', until: later2 });
  fb = fakeFirebase({ user: { uid: 'u2' } }); ({ live } = makeLive(fb, { keep: true }));
  await live.flushPending();
  assert.deepEqual(fb.log.end, [], 'the merged entry has u1\'s account id, so u2 does not touch it');
});

test('expired share found on load + storage full: the saved record is kept (retried on a later load), never dropped', async () => {
  makeLive(fakeFirebase());
  const rec = JSON.stringify({ id: KEEP_ID, uid: 'u1', expiresAt: Date.now() - 60000 });
  disk.set('sc-live', rec);
  const real = disk.set.bind(disk);
  disk.set = (k, v) => (k === 'sc-live-del' ? disk : real(k, v));   // the waiting list cannot be saved
  let fb = fakeFirebase({ endError: UNAVAILABLE }); let { live } = makeLive(fb, { keep: true });
  await live.flushPending();
  disk.set = real;
  assert.equal(disk.get('sc-live'), rec, 'the record is still there');
  assert.equal(live.pendingCount(), 0);
  fb = fakeFirebase(); ({ live } = makeLive(fb, { keep: true }));   // next load, storage works again
  await live.flushPending();
  assert.deepEqual(fb.log.end, [KEEP_ID]); assert.equal(disk.get('sc-live'), '', 'now handed over and cleared');
});
