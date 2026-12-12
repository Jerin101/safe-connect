// লাইভ লোকেশন শেয়ার, Safe Commute and the family view (SRS FR09–FR11, UC-10/11/12; plan PR-2).
// #/live: a signed-in, verified person shares their position for 15 minutes, 1 hour or 8 hours (js/live/track.js DURATIONS).
// The phone sends a point every 8 s while sharing (live_shares/{id}; firestore.rules check owner, time and place);
// "আমি নিরাপদে পৌঁছেছি" or the end of the time deletes the document at once. Safe Commute adds the number plate,
// vehicle type and destination. #/track/<id>: anyone with the link (no sign-in) sees the moving point on a map with
// the vehicle, destination, battery, speed, last update and minutes left; ended or expired → a clear message.
// Only the share id is kept on this phone (to end it after a reload), never a position. createElement + textContent.
import { icon } from '../core/icons.js';
import { locate, locateBest } from '../core/geo.js';
import { loadUpazilaCentres, nearestUpazilaCentre } from '../location/location.js';

const SITE = 'https://jerin101.github.io/safe-connect/';
const ARRIVE = 'sc-arrive';                     // time (ms) when a share ended without "I arrived": the next visit asks once
const KEY = 'sc-live';                         // { id, uid, expiresAt } of this phone's active share (no position)
// Shares that were stopped (or ran out) on this phone but whose deletion on the server is not confirmed yet: [{ id, uid, until }].
// An id stays here until the server says the delete worked (or the share is over for good); it is retried on every page load and
// when the phone is back online. Only ids, never a position. Expiry (the rules) stays the safety boundary: until = expiresAt + 1 hour.
const PENDING = 'sc-live-del';
const PENDING_MAX = 10;
const ID_OK = /^[A-Za-z0-9]{24,40}$/;
// The Firestore SDK does not fail when the server cannot be reached: a write just waits. So every delete here has a time limit; on
// the limit it counts as NOT deleted (kept in the waiting list and retried), never as deleted.
const DELETE_MS = 10000;
const withLimit = (promise, ms = DELETE_MS) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(Object.assign(new Error('timeout'), { code: 'timeout' })), ms))]);           // the same shape as track.js SHARE_ID (that module is loaded later)
let centreDataPromise = null;
async function approximateUpazila(pos) {
  if (!centreDataPromise) centreDataPromise = loadUpazilaCentres().catch(() => []);
  return nearestUpazilaCentre(await centreDataPromise, pos);
}

export function initLive(ctx) {
  const { el, store } = ctx;
  const T = () => ctx.texts();
  const num = (s) => ctx.digits(s);
  const fill = (s, v) => String(s).replace(/\{(\w+)\}/g, (all, k) => (k in v ? v[k] : all));
  let TR = null, FB = null;
  // the active share on this phone
  let share = null, watchId = null, last = null, lastSent = 0, sendTimer = null, endTimer = null, battery = null, minutes = 60;
  let fixInfo = null, sending = false, denied = 0;   // the kept reading's accuracy/time; a send in progress; refused sends in a row
  // the family view
  let trackUnsub = null, map = null, marker = null, tickTimer = null;
  let aroundKey = '', aroundItems = [], pinLayer = null, routeLayer = null, meMarker = null, routeNote = '', lastS = null;   // the family map's extras
  let view = null;
  let pendingCommute = null;                   // from সেবা ডাকুন: the ride's vehicle and destination

  // ctx.modules lets a test hand in stand-ins for track.js and firebase.js (no network); the page never sets it.
  const load = async () => { if (!TR) TR = ctx.modules?.track || await import('./track.js'); if (!FB) FB = ctx.modules?.firebase || await import('../account/firebase.js'); return [FB, TR]; };
  // Real time minus this phone's clock (a wrong phone clock made links "expire" at once). Read from our own site's Date header.
  let clock = null, clockAt = 0;
  async function realTimeOffset() {
    if (clock !== null && Date.now() - clockAt < 600000) return clock;
    try {
      const t0 = Date.now(), r = await fetch('index.html', { method: 'HEAD', cache: 'no-store' });
      const off = TR.clockOffset(r.headers.get('date'), t0, Date.now());
      if (off !== null) { clock = off; clockAt = Date.now(); }
    } catch { /* offline: keep the last value, or trust the phone clock */ }
    return clock || 0;
  }
  const btn = (cls, text, ic, onClick) => { const b = el('button', cls, text); b.type = 'button'; if (ic) b.prepend(icon(ic, { size: 'sm' })); if (onClick) b.addEventListener('click', onClick); return b; };
  const dist = (km) => { const d = TR.distanceParts(km); return `${num(d.value)} ${d.unit === 'm' ? T().unitM : T().unitKm}`; };
  const card = (...kids) => { const c = el('section', 'card'); c.append(...kids.filter(Boolean)); return c; };
  const pills = (...kids) => { const p = el('div', 'pills'); p.append(...kids.filter(Boolean)); return p; };
  const note = (text, ic = 'info') => { const n = el('div', 'note dk-note'); n.append(icon(ic, { size: 'sm' }), el('p', null, text)); return n; };
  const msg = () => { const m = el('p', 'small dk-msg'); m.setAttribute('role', 'status'); return m; };
  const say = (t) => { const m = view?.querySelector('.dk-msg'); if (m) m.textContent = t; else ctx.toast(t); };
  const errText = (e) => (e && T().err[e.code]) || (navigator.onLine ? T().err.generic : T().err.offline);
  const linkOf = (id) => `${SITE}#/track/${id}`;
  const time = (ms) => new Intl.DateTimeFormat(ctx.lang() === 'bn' ? 'bn-BD' : 'en-GB', { hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(ms);
  const savedRaw = () => { try { const x = JSON.parse(store.get(KEY) || 'null'); return x && ID_OK.test(x.id || '') ? x : null; } catch { return null; } };
  const saved = () => { const x = savedRaw(); return x && x.expiresAt > Date.now() ? x : null; };
  const fromSaved = (x) => ({ id: x.id, uid: x.uid, expiresAt: x.expiresAt, resumed: true });

  /* ---------- deletions not confirmed yet (F1) ---------- */
  const readPending = () => {
    try {
      const a = JSON.parse(store.get(PENDING) || '[]'), now = Date.now();
      if (!Array.isArray(a)) return [];
      // One entry per share id. If an id is listed twice, keep the account id that is set and the later end time (never lose either).
      const byId = new Map();
      for (const p of a) {
        if (!p || !ID_OK.test(p.id || '') || !(Number(p.until) > now)) continue;
        const old = byId.get(p.id);
        byId.set(p.id, old ? { id: p.id, ...((old.uid || p.uid) ? { uid: old.uid || p.uid } : {}), until: Math.max(Number(old.until), Number(p.until)) } : p);
      }
      return [...byId.values()].slice(-PENDING_MAX);
    } catch { return []; }
  };
  const writePending = (a) => { try { store.set(PENDING, JSON.stringify(a)); } catch { /* fine: the share still expires by itself */ } };
  // Returns true only when the id is really on the list afterwards (the page store hides write errors, so it is read back).
  function addPending(id, uid, expiresAt) {
    if (!ID_OK.test(id || '')) return true;   // not a share id the server could hold: nothing to remember
    const until = (Number(expiresAt) || Date.now()) + 3600000;
    writePending([...readPending().filter((p) => p.id !== id), { id, ...(uid ? { uid } : {}), until }].slice(-PENDING_MAX));
    return readPending().some((p) => p.id === id);
  }
  const dropPending = (id) => writePending(readPending().filter((p) => p.id !== id));
  // Try to delete every waiting share. Resolves to how many are still waiting. Safe to call at any time and as often as you like:
  // one run at a time, nothing while offline or signed out, and only shares that this account started are tried.
  // The server answers permission-denied for a missing share, for another account's share and when signed out alike, so a refusal
  // proves "already gone" only for an entry whose stored account id equals the signed-in account (that account can always delete its
  // own share, active or expired). Any other entry stays on the list until its time runs out.
  let flushing = null;
  function flushPending() {
    if (flushing) return flushing;
    flushing = (async () => {
      const list = readPending();
      if (!list.length) return 0;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return list.length;
      try {
        const [fb] = await load(), user = await fb.currentUser();
        if (!user) return list.length;
        for (const p of list) {
          if (p.uid && p.uid !== user.uid) continue;   // another account's share on this phone: leave it alone
          try { await withLimit(fb.endShare(p.id)); dropPending(p.id); } catch (e) { if (e && e.code === 'permission-denied' && p.uid && p.uid === user.uid) dropPending(p.id); }
        }
      } catch { /* offline or not loaded yet: try again later */ }
      return readPending().length;
    })().finally(() => { flushing = null; });
    return flushing;
  }

  // Up front, before any tap: what sharing needs and that it is off now (never implies that sharing is on).
  function needs(signedIn, verified) {
    const row = (state, text) => { const li = el('li', `sc-status ${state}`, text); return li; };
    const ul = el('ul', 'sc-reqs');
    ul.append(row(navigator.onLine ? 'ok' : 'warn', T().reqNet), row(signedIn ? 'ok' : 'warn', T().reqSign),
      row(verified ? 'ok' : signedIn ? 'warn' : '', T().reqVerify), row('info', T().reqGps));
    const off = el('p', 'small'); off.append(el('span', 'sc-status', T().sharingOff));
    return card(el('h2', null, T().req), ul, off);
  }

  /* ---------- the sharer's page ---------- */
  async function show(v) {
    view = v;
    v.replaceChildren(el('div', 'skeleton'));
    let fb;
    // A slow or broken connection must not leave an empty grey box: after 12 s the person sees the "check your connection" note.
    try { [fb] = await Promise.race([load(), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 12000))]); } catch { v.replaceChildren(card(note(T().err.offline))); return; }
    const h = el('h1', 'page-title', T().title); h.id = 'liveTitle'; h.tabIndex = -1;
    const head = card(h);
    const user = await fb.currentUser();
    if (!view.isConnected) return;
    // UC-10 2.1: not signed in → sign in first; not verified → verify first
    if (!user) { v.replaceChildren(head, needs(false, false), card(note(T().needSignIn), btn('btn solid', T().signIn, 'user', (e) => ctx.signIn(e.currentTarget)))); return; }
    const verified = await fb.isVerified();
    if (!verified) { v.replaceChildren(head, needs(true, false), card(note(T().needVerify))); return; }
    if (!share) { const s = saved(); if (s) share = fromSaved(s); }
    if (share) { if (share.resumed && watchId == null) startWatch(); paintActive(head); return; }
    paintStart(head, needs(true, true));
  }
  function paintStart(head, req) {
    const opts = el('div', 'pills live-durations');
    for (const m of TR.DURATIONS) {
      const b = btn('pill', T().durations[m], null, () => { minutes = m; opts.querySelectorAll('.pill').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); });
      b.setAttribute('aria-pressed', String(m === minutes)); opts.append(b);
    }
    const start = btn('btn solid big', T().start, 'locate', startShare);
    const commute = btn('btn', T().safeCommute, 'car', () => say(T().startFirst));   // UC-11 5.2
    const ride = pendingCommute ? note(fill(T().fromRide, { v: [pendingCommute.vehicleNo, pendingCommute.destination].filter(Boolean).join(' → ') })) : null;
    view.replaceChildren(...[head, req, arrivalCard()].filter(Boolean), card(el('h2', null, T().howLong), ride, opts, start, msg(), pendingCommute ? null : pills(commute)));
  }
  // Safe Arrival check (guide section 6). A browser cannot wake itself when closed, so the question is asked when the time
  // ends (page open) and, if that was missed, the next time the person opens this page. Nothing is sent without a tap.
  const pendingArrive = () => { try { const t = Number(store.get(ARRIVE)); return t && Date.now() - t < 24 * 3600000 ? t : 0; } catch { return 0; } };
  function clearArrive() { try { localStorage.removeItem(ARRIVE); } catch { /* fine */ } }
  function arrivalCard() {
    if (!pendingArrive()) return null;
    const A = T().arrive, box = el('section', 'card'); box.setAttribute('role', 'status');
    const yes = btn('btn solid', A.yes, 'check', () => { clearArrive(); box.replaceChildren(el('h2', null, A.glad), pills(...sendButtons(T().reachedText))); });
    const no = el('a', 'btn', A.no); no.href = '#/sos'; no.prepend(icon('alert', { size: 'sm' })); no.addEventListener('click', clearArrive);
    const later = btn('linkbtn', A.dismiss, null, () => { clearArrive(); box.remove(); });
    box.append(el('h2', null, A.q), el('p', 'muted', A.note), pills(yes, no), later);
    return box;
  }
  // The one place a share is created (the Live page and the SOS page both use it). It never starts by itself: the caller
  // runs it only from a tap. Resolves { ok: true, id } or { ok: false, reason } with reason = nogps | denied | nofix | failed | busy.
  // A second call while one is starting, or while a share is already running, never makes a second share.
  let starting = false;
  async function beginShare({ commute = {}, mins = minutes } = {}) {
    if (share) return { ok: true, id: share.id, reused: true };
    if (starting) return { ok: false, reason: 'busy' };
    starting = true;
    try {
      const [fb, tr] = await load();
      if (!navigator.geolocation) return { ok: false, reason: 'nogps' };
      say(T().finding);
      try { const b = await navigator.getBattery?.(); battery = b ? b : null; } catch { battery = null; }
      const skew = await realTimeOffset();
      if (Math.abs(skew) > TR.CLOCK_WARN_MS) ctx.toast(fill(T().clockOff, { m: num(Math.round(Math.abs(skew) / 60000)) }));
      // GPS first and never an old reading; if GPS cannot fix in 20 s (indoors), the network position is the last resort.
      const getFix = (ok, bad) => locateBest(ok, (e) => { if (e && e.code === 1) bad(e); else locate(ok, bad, { precise: false, timeout: 10000, maximumAge: 0 }); }, { timeout: 20000, targetAccuracy: 30, maximumAge: 0 });
      const fix = await new Promise((done) => getFix((pos) => done({ pos }), (err) => done({ err })));   // UC-10 5.2
      if (!fix.pos) return { ok: false, reason: fix.err && fix.err.code === 1 ? 'denied' : 'nofix' };
      const pos = fix.pos, id = tr.newShareId();
      let uid = ''; try { uid = (await fb.currentUser())?.uid || ''; } catch { uid = ''; }
      try { await fb.startShare(id, mins, tr.pointFrom(pos.coords, battery?.level), commute, skew); }
      catch (e) { return { ok: false, reason: 'failed', error: e }; }
      share = { id, uid, expiresAt: Date.now() + mins * 60000 };
      try { store.set(KEY, JSON.stringify({ id, uid, expiresAt: share.expiresAt })); } catch { /* the share still runs */ }
      last = pos.coords; fixInfo = { accuracy: pos.coords.accuracy, at: Date.now() }; lastSent = Date.now(); denied = 0;
      startWatch();
      announce();
      return { ok: true, id };
    } finally { starting = false; }
  }
  async function startShare() {
    const pc = pendingCommute;
    const commute = pc && TR.plateOk(pc.vehicleNo) ? pc : pc ? { vehicleType: pc.vehicleType, ...(pc.destination ? { destination: pc.destination } : {}) } : {};
    if (commute.destination && !TR.destinationOk(commute.destination)) delete commute.destination;
    const r = await beginShare({ commute });
    if (r.ok) { pendingCommute = null; paintActive(); return; }
    if (r.reason === 'busy') return;
    say(r.reason === 'nogps' ? T().noGps : r.reason === 'denied' ? T().allowLocation : r.reason === 'nofix' ? T().noFix : errText(r.error));
  }
  const announce = () => { try { dispatchEvent(new Event('sc-live')); } catch { /* no window (tests) */ } };

  /* ---------- the SOS page (explicit tap only) ---------- */
  // "Share my live location" inside the SOS flow. Same share, same rules, same family view; this only adds a way to start it from
  // #/sos. Nothing starts until the person taps; nothing is queued for later; a failure is reported as it is.
  // Resolves { ok: true, id, link } or { ok: false, reason } with reason = offline | signin | verify | nogps | denied | nofix | failed | busy.
  async function startSos() {
    if (share) return { ok: true, id: share.id, link: linkOf(share.id), reused: true };
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return { ok: false, reason: 'offline' };
    let fb, slow;
    try { [fb] = await Promise.race([load(), new Promise((_, no) => { slow = setTimeout(() => no(new Error('slow')), 12000); })]); } catch { return { ok: false, reason: 'offline' }; } finally { clearTimeout(slow); }
    let user = null, verified = false;
    try { user = await fb.currentUser(); verified = !!user && await fb.isVerified(); } catch { return { ok: false, reason: 'offline' }; }
    if (!user) return { ok: false, reason: 'signin' };
    if (!verified) return { ok: false, reason: 'verify' };
    if (!share) { const s = saved(); if (s) { share = fromSaved(s); startWatch(); announce(); return { ok: true, id: s.id, link: linkOf(s.id), reused: true }; } }
    const r = await beginShare({ commute: {}, mins: 60 });
    if (r.ok) return { ok: true, id: r.id, link: linkOf(r.id) };
    const lim = r.reason === 'failed' && r.error && ['limit-wait', 'limit-day'].includes(r.error.code) ? r.error.code : r.reason;   // the rules allow one share a minute, 20 a day
    return { ok: false, reason: lim, error: r.error };
  }
  // What the SOS page may show: active only while a share really exists on this phone and has not expired.
  function sosState(now = Date.now()) {
    if (!share || share.expiresAt <= now) return { active: false };
    return { active: true, id: share.id, link: linkOf(share.id), expiresAt: share.expiresAt, lastSent, stale: !lastSent || now - lastSent > 30000 };
  }
  // Stop on purpose: deletes the share and tells the truth about whether the server could be reached.
  async function stopSos() { return finish(false, false, true); }
  function startWatch() {
    if (watchId != null || !navigator.geolocation) return;
    // A slow GPS fix (timeout) is not an error here: the last good point keeps being sent. Only "denied" is reported.
    watchId = navigator.geolocation.watchPosition((p) => {
      const f = { accuracy: p.coords.accuracy, at: Date.now() };
      if (TR.replaceFix(fixInfo, f)) { last = p.coords; fixInfo = f; showAccuracy(); }   // a much worse reading does not replace a fresh good one
    }, (e) => { if (e && e.code === 1) say(T().allowLocation); }, { enableHighAccuracy: true, maximumAge: 0 });
    clearInterval(sendTimer);
    keepAwake();
    sendTimer = setInterval(sendPoint, TR.SEND_EVERY_MS);
    clearTimeout(endTimer);
    endTimer = setTimeout(() => finish(false), Math.max(0, share.expiresAt - Date.now()));   // TRK-05: the time is over
    addEventListener('beforeunload', warnLeave);
  }
  // One send at a time: on a weak network the old code queued several points, and when the network came back they all
  // arrived together; the rules refuse points closer than 4 s, so the whole share was ended after a few seconds.
  // Now a refused point is tried again with the next one; only 3 refusals in a row end the share, and the person is told why.
  async function sendPoint() {
    if (!share || !last || sending) return;
    if (Date.now() >= share.expiresAt) return finish(false);
    sending = true;
    try { await FB.updateShare(share.id, TR.pointFrom(last, battery?.level)); denied = 0; lastSent = Date.now(); const s = view?.querySelector('.live-sent'); if (s) s.textContent = fill(T().lastSent, { t: time(lastSent) }); }
    catch (e) { if (e && e.code === 'permission-denied' && ++denied >= 3) finish(false, true); }
    finally { sending = false; }
  }
  function showAccuracy() {
    const p = view?.querySelector('.live-acc'); if (!p || !fixInfo || !Number.isFinite(fixInfo.accuracy)) return;
    const m = Math.round(fixInfo.accuracy);
    p.textContent = fill(m > 100 ? T().accuracyRough : T().accuracy, { m: num(m) });
    p.classList.toggle('warn', m > 100);
  }
  function warnLeave(e) { if (share) { e.preventDefault(); e.returnValue = T().leaveWarn; return T().leaveWarn; } return undefined; }
  // Keep the screen on while sharing: a phone that sleeps stops the GPS and the timer, and the family sees a frozen point.
  // Not every browser has it; the page works without it, and it is asked for again when the person comes back to the page.
  let wake = null;
  async function keepAwake() {
    try { if (share && !wake && document.visibilityState === 'visible') wake = await navigator.wakeLock?.request('screen'); } catch { wake = null; }
    wake?.addEventListener?.('release', () => { wake = null; });
  }
  function letSleep() { try { wake?.release(); } catch { /* fine */ } wake = null; }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') keepAwake(); });
  function stopWatch() {
    letSleep();
    if (watchId != null) navigator.geolocation.clearWatch(watchId); watchId = null;
    clearInterval(sendTimer); clearTimeout(endTimer); sendTimer = endTimer = null;
    removeEventListener('beforeunload', warnLeave);
  }
  // Ending a share. The id goes on the "waiting for deletion" list BEFORE anything else and leaves it only when the server
  // confirms the delete (F1). So a phone that is offline, or closed right now, still knows what to delete next time.
  // Resolves true only if the server really deleted it.
  async function finish(reached, problem = false, byPerson = false) {
    const cur = share, id = cur?.id; stopWatch(); share = null;
    let deleted = !id;
    const kept = id ? addPending(id, cur.uid, cur.expiresAt) : true;   // false = the phone could not save it (storage full)
    const forget = () => { try { localStorage.removeItem(KEY); store.set(KEY, ''); } catch { /* fine */ } };
    if (kept) forget();   // the saved share is cleared only once the waiting list holds the id; otherwise it stays as the record
    try { if (reached) clearArrive(); else if (!byPerson) store.set(ARRIVE, String(Date.now())); } catch { /* fine */ }
    if (id) { try { await withLimit((await load())[0].endShare(id)); dropPending(id); deleted = true; forget(); } catch { /* kept: tried again when online and on the next visit */ } }
    if (id && !deleted && !kept) share = { ...cur, resumed: true };   // nothing can be retried: keep it visible so it can be stopped again
    announce();
    if (byPerson) return deleted;   // the SOS page tells the person itself
    const said = !deleted ? (kept ? T().endedPending : T().endedNotSaved) : reached ? T().endedReached : problem ? T().endedProblem : T().endedTime;   // never "deleted" when it is not confirmed
    if (!view?.isConnected) { ctx.toast(said); return deleted; }
    const h = el('h1', 'page-title', T().title); h.id = 'liveTitle'; h.tabIndex = -1;
    const kids = [card(h, el('p', 'muted', said))];
    if (reached) kids.push(card(el('h2', null, T().tellReached), pills(...sendButtons(T().reachedText))));
    if (!reached) kids.push(arrivalCard());
    kids.push(pills(btn('btn solid', T().again, 'locate', () => show(view))));
    view.replaceChildren(...kids.filter(Boolean));
    return deleted;
  }
  // the link: SMS to the saved family numbers (or any number), WhatsApp, the share sheet, copy
  function sendButtons(text) {
    const people = ctx.people();
    const list = people.map((p) => p.phone).filter(Boolean).join(',');
    const sms = el('a', 'btn', T().sms); sms.href = `sms:${list}?body=${encodeURIComponent(text)}`; sms.prepend(icon('msg', { size: 'sm' }));
    const wa = el('a', 'btn', 'WhatsApp'); wa.href = `https://wa.me/?text=${encodeURIComponent(text)}`; wa.target = '_blank'; wa.rel = 'noopener noreferrer';
    const share2 = btn('btn', T().share, 'share', async () => { try { if (navigator.share) await navigator.share({ text }); else await copy(text); } catch { /* closed */ } });
    const cp = btn('btn', T().copy, 'copy', () => copy(text));
    return [sms, wa, share2, cp];
  }
  async function copy(text) { try { await navigator.clipboard.writeText(text); ctx.toast(T().copied); } catch { ctx.toast(T().copyFailed); } }
  function paintActive(head) {
    head = head || (() => { const h = el('h1', 'page-title', T().title); h.id = 'liveTitle'; h.tabIndex = -1; return card(h); })();
    const left = TR.minutesLeft(share.expiresAt, Date.now());
    const status = card(el('p', 'live-on', T().sharingNow), el('p', 'muted', fill(T().endsIn, { m: num(left) })),
      el('p', 'small live-sent', lastSent ? fill(T().lastSent, { t: time(lastSent) }) : T().waitingFix), el('p', 'small live-acc'),
      btn('btn solid big live-reached', T().reached, 'check', () => finish(true)),
      btn('btn live-stop', T().stopShare, 'alert', () => finish(false, false, true)));
    const text = fill(T().linkText, { link: linkOf(share.id) });
    const link = card(el('h2', null, T().sendLink), el('p', 'small live-link', linkOf(share.id)), pills(...sendButtons(text)),
      ctx.people().length ? null : el('p', 'small', T().noFamily));
    view.replaceChildren(head, status, link, commuteCard(), msg());
    showAccuracy();
  }
  // Safe Commute (UC-11): number plate, vehicle type, destination; missing fields are marked (5.1)
  function commuteCard() {
    const f = (id, label, ph, max) => { const l = el('label', null, label); l.htmlFor = id; const i = el('input'); i.id = id; i.type = 'text'; i.maxLength = max; i.placeholder = ph; return [l, i]; };
    const sel = el('select'); sel.id = 'lvType';
    for (const v of TR.VEHICLE_TYPES) { const o = el('option', null, T().vehicles[v]); o.value = v; sel.append(o); }
    const sl = el('label', null, T().vehicleType); sl.htmlFor = 'lvType';
    const save = btn('btn solid', T().saveCommute, 'car', async () => {
      const plate = view.querySelector('#lvPlate'), dest = view.querySelector('#lvDest');
      const bad = [[plate, TR.plateOk(plate.value)], [dest, TR.destinationOk(dest.value)]];
      bad.forEach(([i, ok]) => i.setAttribute('aria-invalid', String(!ok)));
      if (bad.some(([, ok]) => !ok)) return say(T().commuteMissing);
      try {
        await FB.setCommute(share.id, { vehicleNo: plate.value.trim(), vehicleType: sel.value, destination: dest.value.trim() });
        say(T().commuteSaved);
      } catch (e) { say(e && e.code === 'permission-denied' ? T().tooFast : errText(e)); }
    });
    return card(el('h2', null, T().safeCommute), ...f('lvPlate', T().plate, T().platePh, 30), sl, sel,
      ...f('lvDest', T().destination, T().destPh, 60), save);
  }

  /* ---------- the family view ---------- */
  async function track(v, id) {
    view = v; closeTrack();
    const h = el('h1', 'page-title', T().trackTitle); h.id = 'trackTitle'; h.tabIndex = -1;
    let fb, tr;
    try { [fb, tr] = await load(); } catch { v.replaceChildren(card(h, note(T().err.offline))); return; }
    if (!tr.SHARE_ID.test(id || '')) { v.replaceChildren(card(h, note(T().ended, 'alert')), helpCard()); return; }
    const info = el('div', 'live-info'); info.append(el('div', 'skeleton'));
    const mapBox = el('div', 'dk-map live-map'); mapBox.setAttribute('role', 'region'); mapBox.setAttribute('aria-label', T().mapLabel);
    const cap = el('div', 'live-cap'), foot = el('div', 'live-foot'), mapCard = card(cap, mapBox, foot);
    mapBox.parts = { cap, foot, card: mapCard };   // the place line and age above the map, the position and buttons below
    v.replaceChildren(card(h, info), mapCard, helpCard());
    trackUnsub = fb.watchShare(id, (s) => paintTrack(s, info, mapBox), () => { info.replaceChildren(note(errText({ code: 'offline' }))); });
  }
  function helpCard() {
    const a = el('a', 'btn red', T().call999); a.href = 'tel:999'; a.prepend(icon('phone', { size: 'sm' }));
    const calls = ctx.people().slice(0, 3).map((p) => { const c = el('a', 'btn', fill(T().callPerson, { name: p.rel || p.name })); c.href = `tel:${p.phone}`; c.prepend(icon('phone', { size: 'sm' })); return c; });
    return card(el('h2', null, T().needHelp), pills(a, ...calls));
  }
  async function paintTrack(s, info, mapBox) {
    if (!view?.isConnected) return closeTrack();
    const off = await realTimeOffset();   // the family phone's clock may be wrong too: compare with the real time
    if (!s || s.expiresAt <= Date.now() + off) {   // UC-12 3.1
      clearInterval(tickTimer); if (map) { map.remove(); map = null; marker = null; pinLayer = null; routeLayer = null; meMarker = null; }
      info.replaceChildren(note(T().ended, 'alert')); mapBox.replaceChildren(); mapBox.hidden = true; if (mapBox.parts) mapBox.parts.card.hidden = true; return;   // no empty grey card
    }
    mapBox.hidden = false; mapBox.parts.card.hidden = false;
    const row = (label, value, cls) => { const d = el('div', cls); d.append(el('span', null, label), el('b', null, value)); return d; };
    const bill = el('div', 'bill');
    const estimate = await approximateUpazila({ lat: Number(s.lat), lon: Number(s.lon) });
    if (!view?.isConnected) return closeTrack();
    // Above the map, so it is seen with it: where this is ("near ..."), and how old the point is. Over 60 s old = "not live".
    const parts = mapBox.parts;
    lastS = s;
    const refText = estimate ? fill(T().nearCentre, {
      u: ctx.lang() === 'bn' ? estimate.upazilaBn : estimate.upazila,
      d: estimate.district,
      km: num(estimate.distanceKm.toFixed(1)),
    }) : T().placeUnknown;
    // The first line is the nearest NAMED place from our own data when there is one within 1.5 km ("Near X, about 250 m");
    // the upazila-centre reference stays below it, small, because that centre can be many km away.
    const point = { lat: Number(s.lat), lon: Number(s.lon) };
    const first = aroundItems[0] && aroundItems[0].km <= 1.5 ? aroundItems[0] : null;
    const place = el('p', 'live-place', first ? fill(T().nearPlace, { name: first.name, d: dist(first.km) }) : refText);
    const refLine = first ? el('p', 'small muted', refText) : null;
    if (aroundKey === '' || aroundKey !== `${point.lat.toFixed(3)},${point.lon.toFixed(3)}`) {
      aroundKey = `${point.lat.toFixed(3)},${point.lon.toFixed(3)}`;   // about 100 m: a small move needs no new search
      const mine = aroundKey;
      (async () => {
        try { aroundItems = estimate && typeof ctx.near.around === 'function' ? await ctx.near.around(point, estimate.district) : []; } catch { aroundItems = []; }
        if (view?.isConnected && lastS === s && aroundKey === mine) paintTrack(s, info, mapBox);
      })();
    }
    const age = el('p', 'live-age'); age.setAttribute('role', 'status');
    const showAge = () => {
      const a = TR.liveAge(s.updatedAt, Date.now() + off);
      const when = fill(T()[a.unit === 's' ? 'agoS' : a.unit === 'm' ? 'agoM' : 'agoH'], { n: num(a.n) });
      age.textContent = fill(a.stale ? T().notLive : T().updatedAgo, { when });
      age.classList.toggle('bad', a.stale);
    };
    showAge();
    parts.cap.replaceChildren(place, ...(refLine ? [refLine] : []), age);
    // Below the map: the numbers to read out, and Google Maps for the place names and the way there.
    const here = `${Number(s.lat)},${Number(s.lon)}`;
    const around = el('div', 'live-around');
    around.append(el('h2', null, T().aroundTitle));
    if (aroundItems.length) {
      for (const it of aroundItems.slice(0, 8)) {
        const row = el('div', 'live-near'); const b = el('b', null, it.name);
        row.append(b, el('span', 'small muted', `${it.catLabel} · ${dist(it.km)} ${T().dirs[TR.compassIndex(point, it)]}`));
        around.append(row);
      }
      around.append(el('p', 'small muted', T().aroundNote));
    } else around.append(el('p', 'small muted', T().aroundNone));
    // The road route is drawn on OUR map (OpenStreetMap routing). Only when the person taps: their own position is asked
    // for and the two points go to the free routing server then. Google Maps stays as a small second choice.
    const routeInfo = el('p', 'small live-route'); routeInfo.textContent = routeNote;
    const routeBtn = btn('btn solid', T().routeBtn, 'nav', async () => {
      routeInfo.textContent = T().routeWait;
      const me = await new Promise((ok) => locate((p) => ok({ lat: p.coords.latitude, lon: p.coords.longitude }), () => ok(null), { precise: false, timeout: 10000, maximumAge: 60000 }));
      if (!me) { routeNote = routeInfo.textContent = T().routeNoGps; return; }
      let L = window.L; try { L = L || await ctx.near.loadLeaflet(); } catch { L = null; }
      const RM = await import('../location/routemap.js');
      const r = await RM.roadRoute(me, point);
      if (!r || !map || !L) { routeNote = routeInfo.textContent = T().routeFail; return; }
      if (routeLayer) routeLayer.remove();
      routeLayer = RM.drawRoad(L, map, r);
      if (meMarker) meMarker.remove();
      meMarker = L.circleMarker([me.lat, me.lon], { radius: 7, color: '#fff', weight: 2, fillColor: RM.themeColor('--brand', '#14305C'), fillOpacity: 1 }).addTo(map);
      routeNote = routeInfo.textContent = fill(T().routeInfo, { d: dist(r.metres / 1000), m: num(Math.max(1, Math.round(r.secs / 60))) });
    });
    const google = el('a', 'linkbtn small', T().otherApp); google.href = `https://www.google.com/maps/search/?api=1&query=${here}`; google.target = '_blank'; google.rel = 'noopener noreferrer';
    parts.foot.replaceChildren(
      el('p', 'live-coords', fill(T().coords, { lat: num(Number(s.lat).toFixed(5)), lon: num(Number(s.lon).toFixed(5)) })),
      around,
      pills(routeBtn), routeInfo, el('p', 'small muted', T().routeAsk),
      el('p', 'small muted', T().mapHint), google);
    if (s.vehicleNo || s.vehicleType) bill.append(row(T().vehicle, [s.vehicleType ? T().vehicles[s.vehicleType] : '', s.vehicleNo || ''].filter(Boolean).join(' · ')));
    if (s.destination) bill.append(row(T().destination, s.destination));
    const sp = TR.kmh(s.speed);
    bill.append(row(T().speed, sp == null ? T().unknown : `${num(sp)} ${T().kmh}`));
    bill.append(row(T().battery, s.battery == null ? T().batteryUnknown : `${num(s.battery)}%`, TR.lowBattery(s.battery) ? 'warn' : ''));
    bill.append(row(T().updated, time(s.updatedAt)));
    const leftRow = row(T().left, fill(T().minutes, { m: num(TR.minutesLeft(s.expiresAt, Date.now() + off)) }));
    bill.append(leftRow);
    clearInterval(tickTimer);
    tickTimer = setInterval(() => { leftRow.lastChild.textContent = fill(T().minutes, { m: num(TR.minutesLeft(s.expiresAt, Date.now() + off)) }); showAge(); if (s.expiresAt <= Date.now() + off) paintTrack(null, info, mapBox); }, 5000);
    const kids = [el('p', 'live-on', T().liveNow), bill];
    if (TR.lowBattery(s.battery)) kids.splice(1, 0, note(T().lowBattery, 'alert'));
    info.replaceChildren(...kids);
    if (!navigator.onLine) { mapBox.replaceChildren(el('p', 'note', T().mapOffline)); return; }
    let L; try { L = await ctx.near.loadLeaflet(); } catch { mapBox.replaceChildren(el('p', 'note', T().mapFailed), btn('btn', T().mapRetry, null, () => { mapBox.replaceChildren(); paintTrack(s, info, mapBox); })); return; }
    if (!map) {
      map = L.map(mapBox).setView([s.lat, s.lon], 15);   // roads and towns around are visible; the family can zoom in
      L.control.scale({ imperial: false }).addTo(map);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
      const w = el('span'); w.append(el('span', 'mme-pulse'), el('span', 'mme-dot'));
      marker = L.marker([s.lat, s.lon], { icon: L.divIcon({ className: 'mme', html: w, iconSize: [22, 22], iconAnchor: [11, 11] }), keyboard: false }).addTo(map)
        .bindTooltip(el('span', null, T().here), { permanent: true, direction: 'top', className: 'mtip', offset: [0, -12] });
    } else { marker.setLatLng([s.lat, s.lon]); if (!map.getBounds().pad(-0.2).contains([s.lat, s.lon])) map.panTo([s.lat, s.lon]); }
    // the named places around her, as pins with their names
    if (!pinLayer) pinLayer = L.layerGroup().addTo(map);
    pinLayer.clearLayers();
    for (const it of aroundItems.slice(0, 8)) {
      const pin = el('span', 'mk-pin'); pin.append(icon(it.ic, { size: 'sm' }));
      L.marker([it.lat, it.lon], { icon: L.divIcon({ className: 'mk-wrap', html: pin, iconSize: [34, 40], iconAnchor: [17, 38] }), keyboard: false })
        .bindTooltip(el('span', null, `${it.name} · ${dist(it.km)}`), { direction: 'top', offset: [0, -34] }).addTo(pinLayer);
    }
  }
  function closeTrack() { if (trackUnsub) trackUnsub(); trackUnsub = null; clearInterval(tickTimer); if (map) { map.remove(); map = null; marker = null; pinLayer = null; routeLayer = null; meMarker = null; } aroundKey = ''; aroundItems = []; routeNote = ''; lastS = null; }

  // On every page load (F1, F2). Nothing here reads the GPS or sends a position.
  // 1) A share still running when the page was closed or reloaded is picked up again, only so it can be seen and stopped
  //    (the SOS page shows it as "not updating" with a Stop button). It is NOT ended: the person never asked for that.
  // 2) A share whose time already ran out without a clean end goes on the waiting list, to be deleted from the server.
  // 3) Deletions that were never confirmed are tried again now, and again whenever the phone comes back online.
  function recover() {
    const x = savedRaw();
    if (x && x.expiresAt > Date.now()) share = fromSaved(x);
    else if (x && addPending(x.id, x.uid, x.expiresAt)) { try { localStorage.removeItem(KEY); store.set(KEY, ''); } catch { /* fine */ } }   // the saved record is dropped only once the waiting list holds the id
    flushPending();
    addEventListener('online', () => { flushPending(); });
  }
  recover();

  return {
    show, track, close: closeTrack,
    flushPending, pendingCount: () => readPending().length,
    startSos, stopSos, sosState,
    // from a ride (সেবা ডাকুন): open #/live with the vehicle and destination ready; the person taps Start
    shareRide(commute) { pendingCommute = commute; minutes = 60; ctx.go('live'); },
    active: () => !!share,
    title: (page) => (page === 'track' ? T().trackTitle : T().title),
  };
}
