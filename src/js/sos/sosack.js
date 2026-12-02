// SOS acknowledgement (P2): the owner asks family to confirm that they saw the SOS, and a family member confirms.
// What is stored on the server (firestore.rules, sos_events): who started it, the kind of situation and the times. NO location and NO phone
// number. A confirmation is a signed-in, verified person's uid, a name they typed and the server time, written once.
// Honest status: "saved on the server" is shown only after the server accepted the write; "messages app opened" is only that;
// "delivered" and "seen" can never be known, so the page says so. Only a confirmation is proof that someone saw it.
// The id lives on this phone only to find the record again after a reload. Built with createElement + textContent.
import { icon } from '../core/icons.js';
import { ACK_ID, loadRecord, saveRecord, dropRecord, newRecord, isPending, isLive, attempt } from './sosqueue.js';

export { ACK_ID };
const SITE = 'https://jerin101.github.io/safe-connect/';
export const ackLink = (id) => (ACK_ID.test(String(id || '')) ? `${SITE}#/ack/${id}` : '');
export const parseAck = (hash) => { const m = /^#\/ack\/([A-Za-z0-9]{24,40})$/.exec(hash || ''); return m ? m[1] : null; };
export const newAckId = () => { const b = new Uint8Array(24); crypto.getRandomValues(b); return [...b].map((x) => 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'[x % 62]).join(''); };
// a name for the acknowledger: 1 to 30 characters and no phone-number-like run of digits (the rules also refuse a phone number)
export const nameOk = (name) => { const n = String(name || '').trim(); return n.length >= 1 && n.length <= 30 && (n.match(/[0-9০-৯]/g) || []).length < 6; };
// The honest status lines for the owner. level: done (proven) | wait (not yet) | unknown (cannot be known). Pure, so it is tested without a browser.
// record = the saved record (js/sos/sosqueue.js) or null. Only state "submitted" says it reached the server; everything else says it did not.
export function statusRows({ record, opened, acks }, X, fmt) {
  const rows = [], r = record || {};
  if (r.corrupt) rows.push({ level: 'wait', text: X.q.corrupt });
  else if (r.state === 'submitted') rows.push({ level: 'done', text: X.s.saved.replace('{t}', fmt(r.savedAt)) });
  else if (r.state === 'queued') rows.push({ level: 'wait', text: X.q.queued.replace('{t}', fmt(r.queuedAt)) });
  else if (r.state === 'retrying') rows.push({ level: 'wait', text: X.q.retrying });
  else if (r.state === 'attention') rows.push({ level: 'wait', text: X.q.attention[r.reason] || X.q.attention.failed });
  else if (r.state === 'failed') rows.push({ level: 'wait', text: X.q.failed });
  else if (r.state === 'waiting') rows.push({ level: 'wait', text: X.q.waiting.replace('{t}', fmt(r.queuedAt)) });
  else rows.push({ level: 'wait', text: X.s.notSaved });
  rows.push(opened ? { level: 'wait', text: X.s.opened.replace('{t}', fmt(opened)) } : { level: 'wait', text: X.s.notOpened });
  rows.push({ level: 'unknown', text: X.s.unknown });
  if (r.state === 'submitted') rows.push(acks && acks.length ? { level: 'done', text: X.s.by.replace('{n}', acks.map((a) => `${a.name} · ${fmt(a.at)}`).join(', ')) } : { level: 'wait', text: X.s.none });
  return rows;
}

export function initSosAck(ctx) {
  const { el, store } = ctx;
  const T = () => ctx.texts();
  const clock = (ms) => new Intl.DateTimeFormat(ctx.lang() === 'bn' ? 'bn-BD' : 'en-GB', { hour: 'numeric', minute: '2-digit' }).format(ms);
  let FB = null;
  const load = async () => { if (!FB) FB = await import('../account/firebase.js'); return FB; };
  const announce = () => { try { dispatchEvent(new Event('sc-ack')); } catch { /* no window (tests) */ } };
  const isOnline = () => typeof navigator === 'undefined' || navigator.onLine !== false;
  let acks = [], checkedAt = 0, note = '', busy = false, timer = null, flushing = false, repaint = null, retryTimer = null;

  const current = () => { const r = loadRecord(); if (r && !r.corrupt && !isLive(r)) { dropRecord(); return null; } return r; };
  // the link for the SMS: while a request exists on this phone, queued or saved (it works for the family once it is saved on the server)
  const link = () => { const r = current(); return r && !r.corrupt ? ackLink(r.id) : ''; };

  // Retry every pending record: on page load, when the phone is back online, when the page comes to the front, and on "Retry now".
  // One attempt at a time. Firebase is loaded only when there is something to send, so a phone with nothing queued never loads it.
  async function flush() {
    if (flushing) return;
    const r = current();
    if (!isPending(r)) return;
    flushing = true;
    try {
      if (!isOnline()) { if (r.state !== 'queued') saveRecord({ ...r, state: 'queued' }); return; }
      saveRecord({ ...r, state: 'retrying' }); announce(); if (repaint) repaint();
      let fb; try { fb = await Promise.race([load(), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 12000))]); } catch { fb = null; }
      // the SDK waits instead of failing when the server cannot be reached: after 25 s it counts as "failed" (kept, retried); if the server
      // did get it, the next try finds the same id there and says "submitted" without writing again
      const late = new Promise((ok) => setTimeout(() => ok({ ...r, state: 'failed', tries: (r.tries || 0) + 1, reason: 'failed' }), 25000));
      const done = fb ? await Promise.race([attempt(r, fb, { online: isOnline() }), late]) : { ...r, state: isOnline() ? 'failed' : 'queued' };
      saveRecord(done);
      clearTimeout(retryTimer);
      if (done.state === 'waiting' || done.state === 'failed') retryTimer = setTimeout(flush, done.state === 'waiting' ? 65000 : 30000 * Math.min(done.tries || 1, 6));
      if (done.state === 'submitted') await refresh();
      announce();
    } finally { flushing = false; if (repaint) repaint(); }
  }
  addEventListener('online', () => { flush(); });
  addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') flush(); });
  setTimeout(flush, 1500);   // page load: anything left from last time is retried

  // Make a request. Online and signed in: saved on the server at once. Offline, or a network failure: kept on this phone and retried.
  // Resolves '' or an error key for the page. Signed out / unverified while online is refused (nothing is queued for a person who cannot send it).
  async function ask() {
    const id = newAckId(), online = isOnline();
    if (online) {
      let fb; try { fb = await Promise.race([load(), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 12000))]); } catch { fb = null; }
      if (fb) {
        let user = null, verified = false;
        try { user = await fb.currentUser(); verified = !!user && await fb.isVerified(); } catch { user = undefined; }
        if (user === null) return 'signin';
        if (user && !verified) return 'verify';
      }
    }
    const rec = newRecord(id, ctx.situation(), Date.now(), online);
    if (!saveRecord(rec)) return 'storage';   // never pretend it is kept
    announce();
    await flush();
    const r = current();
    return r && r.state === 'attention' ? (r.reason === 'verify' ? 'verify' : 'signin') : '';
  }
  async function refresh() {
    const r = current(); if (!r || r.corrupt || r.state !== 'submitted') return;
    try { const fb = await load(); acks = await fb.listAcks(r.id); checkedAt = Date.now(); if (note === T().err.check) note = ''; } catch { note = T().err.check; }
  }

  function owner(box) {
    function paint() {
      clearInterval(timer); timer = null;
      const x = T(), s = current();
      const h = el('h2', null, x.title); h.id = 'sosAckTitle';
      const status = el('p', 'small', note); status.setAttribute('role', 'status');
      if (!s) {
        const b = el('button', 'btn violet', busy ? x.asking : x.ask); b.type = 'button'; b.disabled = busy; b.prepend(icon('user', { size: 'sm' }));
        b.addEventListener('click', async () => {
          if (busy) return;
          busy = true; note = ''; paint();
          const r = await ask(); busy = false; note = r ? x.err[r] || x.err.failed : '';
          paint();
        });
        const kids = [h, el('p', 'muted', x.intro), b, status];
        if (note === x.err.signin && ctx.signIn) { const si = el('button', 'btn', x.signIn); si.type = 'button'; si.addEventListener('click', () => ctx.signIn(si)); kids.push(si); }
        box.replaceChildren(...kids); return;
      }
      const rows = statusRows({ record: s, opened: ctx.opened(), acks }, x, clock);
      const list = el('ul', 'ready-list');
      for (const r of rows) { const li = el('li', r.level === 'done' ? 'ready-ok' : 'ready-no'); li.append(icon(r.level === 'done' ? 'check' : r.level === 'unknown' ? 'info' : 'alert', { size: 'sm' }), el('span', null, r.text)); list.append(li); }
      const row = el('div', 'pills');
      if (!s.corrupt && s.state === 'submitted') {
        const again = el('button', 'btn', x.again); again.type = 'button';
        again.addEventListener('click', async () => { await refresh(); paint(); });
        row.append(again);
      } else if (!s.corrupt) {
        const retry = el('button', 'btn', x.q.retry); retry.type = 'button'; retry.disabled = flushing;
        retry.addEventListener('click', async () => { const r = current(); if (r && r.state === 'attention') saveRecord({ ...r, state: 'waiting', reason: '', queuedAt: r.reason === 'old' ? Date.now() : r.queuedAt }); await flush(); paint(); });
        row.append(retry);
      }
      const stop = el('button', 'btn ghost', s.corrupt || s.state !== 'submitted' ? x.q.discard : x.close); stop.type = 'button';
      stop.addEventListener('click', async () => {
        if (!s.corrupt && s.state === 'submitted') { try { const fb = await load(); await fb.closeSosEvent(s.id); } catch { /* it expires by itself in 24 hours */ } }
        dropRecord(); clearTimeout(retryTimer); acks = []; note = s.state === 'submitted' ? x.closed : x.q.discarded; announce(); paint();
      });
      row.append(stop);
      box.replaceChildren(h, list, ...(checkedAt && s.state === 'submitted' ? [el('p', 'small muted', x.checked.replace('{t}', clock(checkedAt)))] : []), row, el('p', 'small muted', s.state === 'submitted' ? x.trust : x.q.note), status);
      timer = setInterval(async () => { if (!box.isConnected) { clearInterval(timer); timer = null; return; } if (document.visibilityState === 'visible') { await refresh(); paint(); } }, 20000);
    }
    repaint = () => { if (box.isConnected) paint(); };
    paint();
    const c = current();
    if (c && !c.corrupt && c.state === 'submitted') refresh().then(() => { if (box.isConnected) paint(); });
  }

  // #/ack/<id>: a family member's page
  async function page(box, id) {
    const P = () => T().page;
    const h = el('h1', 'page-title', P().title); h.id = 'ackTitle'; h.tabIndex = -1;
    const back = el('button', 'back', ctx.backText()); back.type = 'button'; back.addEventListener('click', () => ctx.go('today'));
    const top = el('div', 'page-top'); top.append(back, h);
    const body = el('section', 'panel glass'); body.setAttribute('aria-live', 'polite');
    box.replaceChildren(top, body);
    const msg = (t) => body.replaceChildren(el('p', null, t));
    if (!ACK_ID.test(id || '')) { msg(P().gone); return; }
    let fb, user, ev;
    try { if (navigator.onLine === false) { msg(P().offline); return; } fb = await load(); user = await fb.currentUser(); ev = await fb.readSosEvent(id); } catch { msg(P().offline); return; }
    if (!ev || ev.status !== 'open' || ev.expiresAt <= Date.now()) { msg(P().gone); return; }
    const sit = ctx.sitLabel(ev.situation);
    const intro = [el('p', null, P().who.replace('{s}', sit)), el('p', 'privacy', P().warn)];
    if (!user) {
      const si = el('button', 'btn violet', T().signIn); si.type = 'button'; si.prepend(icon('user', { size: 'sm' })); si.addEventListener('click', () => ctx.signIn(si));
      const chk = el('button', 'btn', P().check); chk.type = 'button'; chk.addEventListener('click', () => page(box, id));
      const row = el('div', 'pills'); row.append(si, chk);
      body.replaceChildren(...intro, el('p', 'muted', P().need), row); return;
    }
    if (ev.uid === user.uid) { body.replaceChildren(...intro, el('p', 'muted', P().own)); return; }
    const mine = await fb.myAck(id).catch(() => null);
    if (mine) { body.replaceChildren(...intro, el('p', 'live-on', P().done.replace('{t}', clock(mine.at || Date.now())))); return; }
    const label = el('label'); const span = el('span', null, P().name);
    const input = el('input'); input.type = 'text'; input.maxLength = 30; input.autocomplete = 'off'; input.value = String(user.displayName || '').slice(0, 30);
    label.append(span, input);
    const err = el('p', 'err', ''); err.hidden = true; err.setAttribute('role', 'alert');
    const ok = el('button', 'btn violet', P().confirm); ok.type = 'button'; ok.prepend(icon('check', { size: 'sm' }));
    ok.addEventListener('click', async () => {
      if (!nameOk(input.value)) { err.textContent = P().badName; err.hidden = false; input.focus(); return; }
      err.hidden = true; ok.disabled = true; ok.textContent = P().busy;
      try { const r = await fb.ackSosEvent(id, input.value.trim()); body.replaceChildren(...intro, el('p', 'live-on', P().done.replace('{t}', clock(r.at || Date.now())))); }
      catch { ok.disabled = false; ok.textContent = P().confirm; err.textContent = T().err.failed; err.hidden = false; }
    });
    body.replaceChildren(...intro, label, err, ok);
  }

  return { owner, page, link, title: () => T().page.title };
}
