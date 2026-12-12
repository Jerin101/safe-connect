// Public volunteer list (issue #435), Firestore: volunteers (firestore.rules).
//   a volunteer: sees their entry, and switches "Show me" on or off. Only a name, the area and a short "how I can help" text are shown.
//   an admin: adds an approved volunteer to the list (audited), resumes a reported (paused) entry and renews an expired one.
// No phone number and no home address are held or shown. Helpers come from js/account/workspace.js; texts are in lang/*.json (auth.ws.vl*).
let h = null;
let mine, mineBusy = false, mineErr = false;               // undefined = not loaded; null = not on the list; object = the entry
let adminData = null, adminBusy = false, adminErr = false; // { candidates, entries }
let msg = '', rowBusy = new Set();

const W = () => h.ctx.texts().auth.ws;
const online = () => navigator.onLine;
const me = () => h.acct();
const redraw = () => { if (h.visible()) h.render(); };

export function initVolunteerList(helpers) { h = helpers; }
export function resetVolunteerList() { mine = undefined; mineErr = false; adminData = null; adminErr = false; msg = ''; rowBusy = new Set(); }

/* ---------- loading ---------- */
export async function loadMyListing() {
  const a = me();
  if (!a || a.role !== 'volunteer' || !online() || mineBusy) { redraw(); return; }
  mineBusy = true; redraw();
  try { const v = await a.fb.myVolunteerListing(); if (me() === a) { mine = v; mineErr = false; } } catch { if (me() === a) mineErr = true; }
  mineBusy = false; redraw();
}
export async function loadListAdmin() {
  const a = me();
  if (!a || a.role !== 'admin' || !online() || adminBusy) { redraw(); return; }
  adminBusy = true; redraw();
  try { const d = await a.fb.volunteerListAdmin(); if (me() === a) { adminData = d; adminErr = false; } } catch { if (me() === a) adminErr = true; }
  adminBusy = false; redraw();
}

const dateText = (ms) => new Date(ms).toLocaleDateString(h.ctx.lang() === 'bn' ? 'bn-BD' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const stateOf = (v) => (v.expiresAt <= Date.now() ? 'expired' : v.paused ? 'paused' : v.showMe ? 'shown' : 'hidden');

/* ---------- the volunteer's card ---------- */
async function toggle() {
  const a = me();
  if (!a || !mine || mineBusy) return;
  mineBusy = true; msg = ''; redraw();
  try { await a.fb.setShowMe(!mine.showMe); mine = await a.fb.myVolunteerListing(); } catch { msg = W().vlErr; }
  mineBusy = false; redraw();
}
export function volunteerShowCard() {
  const a = me(), w = W(), c = h.ctx, el = c.el;
  if (!a || a.role !== 'volunteer') return null;
  if (mine === undefined && !mineBusy && !mineErr && online()) queueMicrotask(loadMyListing);
  const out = h.stateNotes(mine === null ? [] : mine, mineBusy && mine === undefined, mineErr ? 'vlLoadErr' : null, 'vNeedNet');
  if (mine === null) out.push(el('p', 'wpad', w.vlNotListed));
  else if (mine) {
    const st = stateOf(mine);
    out.push(el('p', 'wpad', w.vlShowText), el('p', 'wpad', { shown: w.vlShown, hidden: w.vlHidden, paused: w.vlPaused, expired: w.vlExpired }[st]));
    if (st !== 'expired') out.push(el('p', 'small wpad muted', c.fill(w.vlUntil, { d: dateText(mine.expiresAt) })));
    if (st === 'shown' || st === 'hidden') { const b = h.button(mine.showMe ? w.vlSwitchOff : w.vlSwitchOn, 'btn sm violet', toggle); b.disabled = mineBusy; const box = el('div', 'wpad'); box.append(b); out.push(box); }   // inside the card's spacing, not stuck to its edge
  }
  if (msg) { const m = el('p', 'err wpad', msg); m.setAttribute('role', 'alert'); out.push(m); }
  return h.card(w.vlShowTitle, out);
}

/* ---------- the admin's cards ---------- */
async function run(id, fn) {
  const a = me();
  if (!a || rowBusy.has(id)) return;
  rowBusy.add(id); msg = ''; redraw();
  try { await fn(a.fb); msg = W().vlDone; adminData = null; } catch { msg = W().vlErr; }
  rowBusy.delete(id); redraw();
}
function row(title, sub, buttons, tag) {
  const el = h.ctx.el, r = el('div', 'act-row'), main = el('div');
  main.append(el('b', null, title), el('small', null, sub));
  if (tag) main.append(tag);
  const end = el('div', 'pills'); end.append(...buttons);
  r.append(main, end);
  return r;
}
export function volunteerListAdmin() {
  const a = me(), w = W(), c = h.ctx, el = c.el;
  if (!a || a.role !== 'admin') return [];
  if (!adminData && !adminBusy && !adminErr && online()) queueMicrotask(loadListAdmin);
  const out = h.stateNotes(adminData, adminBusy, adminErr ? 'vlLoadErr' : null, 'vNeedNet');
  if (msg) { const m = el('p', 'ok wpad', msg); m.setAttribute('role', 'status'); out.push(m); }
  if (adminData) {
    out.push(el('h3', 'wpad', w.vlCandidates));
    if (!adminData.candidates.length) out.push(el('p', 'wempty', w.vlNoCandidates));
    for (const p of adminData.candidates) {
      const add = h.button(w.vlAdd, 'btn sm violet', () => run(p.id, (fb) => fb.listVolunteer({ id: p.id, name: p.name || p.id.slice(0, 8), district: p.district, upazila: p.upazila, about: p.note })));
      add.disabled = rowBusy.has(p.id) || !p.name;
      out.push(row(p.name || p.id.slice(0, 8), c.fill(w.vPlace, { u: p.upazila, d: c.districtName(p.district) }), [add]));
    }
    out.push(el('h3', 'wpad', w.vlEntries));
    if (!adminData.entries.length) out.push(el('p', 'wempty', w.vlNoEntries));
    for (const v of adminData.entries) {
      const st = stateOf(v), tag = el('span', `tag${st === 'paused' || st === 'expired' ? ' warn' : ''}`, { shown: w.vlTagShown, hidden: w.vlTagHidden, paused: w.vlTagPaused, expired: w.vlTagExpired }[st]);
      const btns = [];
      if (v.paused) btns.push(h.button(w.vlResume, 'btn sm violet', () => run(v.id, (fb) => fb.resumeVolunteer(v.id))));
      if (st === 'expired') btns.push(h.button(w.vlRenew, 'btn sm violet', () => run(v.id, (fb) => fb.renewVolunteer(v.id))));
      btns.forEach((b) => { b.disabled = rowBusy.has(v.id); });
      out.push(row(v.name, c.fill(w.vPlace, { u: v.upazila, d: c.districtName(v.district) }), btns, tag));
    }
  }
  return [h.card(w.vlAdminTitle, out, h.reloadBtn('wsVlReload', loadListAdmin, adminBusy))];
}
