// Phase 1: live location sharing started from the SOS page (js/live.js startSos / stopSos / sosState),
// the live link in the SOS message (js/bipod.js buildSms + trackLink), and the regression of the normal Live page and Safe Commute.
// Firebase and the GPS are replaced by stand-ins, so there is no network and no browser.
// Run: node --test tests/sos-live-test.mjs
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as TRACK from '../src/js/track.js';
import { buildSms, trackLink, helpLink, smsParts, SITE_URL } from '../src/js/bipod.js';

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
globalThis.addEventListener = (n, f) => events.addEventListener(n, f);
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
function fakeFirebase({ user = { uid: 'u1' }, verified = true, startError = null, endError = null } = {}) {
  const log = { start: [], update: 0, end: [], loads: 0 };
  return { log, mod: {
    currentUser: async () => user, isVerified: async () => verified,
    startShare: async (...a) => { if (startError) throw startError; log.start.push(a); },
    updateShare: async () => { log.update++; }, endShare: async (id) => { if (endError) throw endError; log.end.push(id); },
    setCommute: async () => {}, signIn: () => {},
  } };
}

const { initLive } = await import('../src/js/live.js');
function makeLive(fb, { people = [], online = true, geo = 'fix' } = {}) {
  setNavigator({ onLine: online, geolocation: gps(geo), getBattery: async () => ({ level: 0.8 }), userAgent: 'test' });
  disk.clear(); watches = 0;
  const toasts = [], mem = new Map();
  const ctx = {
    el: (tag, cls, text) => new FakeEl(tag, cls, text), store: { get: (k) => mem.get(k) ?? null, set: (k, v) => mem.set(k, v) },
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
  assert.equal(JSON.parse(disk.get('sc-live') ?? 'null'), null, 'the page store, not localStorage, keeps only the id');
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
  const pv = readFileSync('src/js/preview.js', 'utf8');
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
