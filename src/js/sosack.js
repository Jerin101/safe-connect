// SOS acknowledgement (P2): the owner asks family to confirm that they saw the SOS, and a family member confirms.
// What is stored on the server (firestore.rules, sos_events): who started it, the kind of situation and the times. NO location and NO phone
// number. A confirmation is a signed-in, verified person's uid, a name they typed and the server time, written once.
// Honest status: "saved on the server" is shown only after the server accepted the write; "messages app opened" is only that;
// "delivered" and "seen" can never be known, so the page says so. Only a confirmation is proof that someone saw it.
// The id lives on this phone only to find the record again after a reload. Built with createElement + textContent.
import { icon } from './icons.js';

export const ACK_ID = /^[A-Za-z0-9]{24,40}$/;
const SITE = 'https://jerin101.github.io/safe-connect/';
const KEY = 'sc-sosack';   // { id, expiresAt } of this phone's open request (no location, no number)
export const ackLink = (id) => (ACK_ID.test(String(id || '')) ? `${SITE}#/ack/${id}` : '');
export const parseAck = (hash) => { const m = /^#\/ack\/([A-Za-z0-9]{24,40})$/.exec(hash || ''); return m ? m[1] : null; };
export const newAckId = () => { const b = new Uint8Array(24); crypto.getRandomValues(b); return [...b].map((x) => 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'[x % 62]).join(''); };
// a name for the acknowledger: 1 to 30 characters and no phone-number-like run of digits (the rules also refuse a phone number)
export const nameOk = (name) => { const n = String(name || '').trim(); return n.length >= 1 && n.length <= 30 && (n.match(/[0-9০-৯]/g) || []).length < 6; };
// The honest status lines for the owner. level: done (proven) | wait (not yet) | unknown (cannot be known). Pure, so it is tested without a browser.
export function statusRows({ saved, opened, acks }, X, fmt) {
  const rows = [];
  rows.push(saved ? { level: 'done', text: X.s.saved.replace('{t}', fmt(saved)) } : { level: 'wait', text: X.s.notSaved });
  rows.push(opened ? { level: 'wait', text: X.s.opened.replace('{t}', fmt(opened)) } : { level: 'wait', text: X.s.notOpened });
  rows.push({ level: 'unknown', text: X.s.unknown });
  if (acks && acks.length) rows.push({ level: 'done', text: X.s.by.replace('{n}', acks.map((a) => `${a.name} · ${fmt(a.at)}`).join(', ')) });
  else rows.push({ level: 'wait', text: X.s.none });
  return rows;
}

export function initSosAck(ctx) {
  const { el, store } = ctx;
  const T = () => ctx.texts();
  const clock = (ms) => new Intl.DateTimeFormat(ctx.lang() === 'bn' ? 'bn-BD' : 'en-GB', { hour: 'numeric', minute: '2-digit' }).format(ms);
  let FB = null;
  const load = async () => { if (!FB) FB = await import('./firebase.js'); return FB; };
  const announce = () => { try { dispatchEvent(new Event('sc-ack')); } catch { /* no window (tests) */ } };
  const read = () => { try { const s = JSON.parse(store.get(KEY) || 'null'); return s && ACK_ID.test(s.id) && s.expiresAt > Date.now() ? s : null; } catch { return null; } };
  const write = (s) => { try { if (s) store.set(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY); } catch { /* the request still exists on the server */ } };
  let acks = [], checkedAt = 0, note = '', busy = false, timer = null;

  // the link for the SMS: only while a request really exists on this phone
  const link = () => { const s = read(); return s ? ackLink(s.id) : ''; };

  async function ask() {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'offline';
    let fb; try { fb = await Promise.race([load(), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 12000))]); } catch { return 'offline'; }
    let user = null, verified = false;
    try { user = await fb.currentUser(); verified = !!user && await fb.isVerified(); } catch { return 'offline'; }
    if (!user) return 'signin';
    if (!verified) return 'verify';
    const id = newAckId();
    try { const r = await fb.createSosEvent(id, ctx.situation()); write({ id, expiresAt: r.expiresAt, savedAt: Date.now() }); } catch (e) { return e && e.code === 'limit-wait' ? 'limit-wait' : 'failed'; }
    announce();
    return '';
  }
  async function refresh() {
    const s = read(); if (!s) return;
    try { const fb = await load(); acks = await fb.listAcks(s.id); checkedAt = Date.now(); if (note === T().err.check) note = ''; } catch { note = T().err.check; }
  }

  function owner(box) {
    const X = () => T();
    function paint() {
      clearInterval(timer); timer = null;
      const x = X(), s = read();
      const h = el('h2', null, x.title); h.id = 'sosAckTitle';
      const status = el('p', 'small', note); status.setAttribute('role', 'status');
      if (!s) {
        const b = el('button', 'btn violet', busy ? x.asking : x.ask); b.type = 'button'; b.disabled = busy; b.prepend(icon('user', { size: 'sm' }));
        b.addEventListener('click', async () => {
          if (busy) return;
          busy = true; note = ''; paint();
          const r = await ask(); busy = false; note = r ? x.err[r] || x.err.failed : '';
          if (!r) await refresh();
          paint();
        });
        const kids = [h, el('p', 'muted', x.intro), b, status];
        if (note === x.err.signin && ctx.signIn) { const si = el('button', 'btn', x.signIn); si.type = 'button'; si.addEventListener('click', () => ctx.signIn(si)); kids.push(si); }
        box.replaceChildren(...kids); return;
      }
      const rows = statusRows({ saved: s.savedAt, opened: ctx.opened(), acks }, x, clock);
      const list = el('ul', 'ready-list');
      for (const r of rows) { const li = el('li', r.level === 'done' ? 'ready-ok' : 'ready-no'); li.append(icon(r.level === 'done' ? 'check' : r.level === 'unknown' ? 'info' : 'alert', { size: 'sm' }), el('span', null, r.text)); list.append(li); }
      const again = el('button', 'btn', x.again); again.type = 'button';
      again.addEventListener('click', async () => { await refresh(); paint(); });
      const stop = el('button', 'btn ghost', x.close); stop.type = 'button';
      stop.addEventListener('click', async () => {
        try { const fb = await load(); await fb.closeSosEvent(s.id); } catch { /* it expires by itself in 24 hours */ }
        write(null); acks = []; note = x.closed; announce(); paint();
      });
      const row = el('div', 'pills'); row.append(again, stop);
      box.replaceChildren(h, list, ...(checkedAt ? [el('p', 'small muted', x.checked.replace('{t}', clock(checkedAt)))] : []), row, el('p', 'small muted', x.trust), status);
      timer = setInterval(async () => { if (!box.isConnected) { clearInterval(timer); timer = null; return; } if (document.visibilityState === 'visible') { await refresh(); paint(); } }, 20000);
    }
    paint();
    if (read()) refresh().then(() => { if (box.isConnected) paint(); });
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
