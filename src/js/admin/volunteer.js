// Volunteer application (issue #376): the application only, no tasks, no volunteer dashboard.
//   a person: send one application (district, upazila, a short note), see its status, withdraw it
//   an admin: see the waiting ones and approve or reject them (audited). Approving does NOT change the role:
//   that stays a separate, audited step in "Users and roles". No phone number and no home address are asked for.
// Rules: firestore.rules (volunteerApplications). Helpers come from js/account/workspace.js.
import { REPORT_DISTRICTS } from './reports.js';

let h = null;
let mine, mineBusy = false, mineErr = false;                                     // undefined = not loaded; null = none; object = the application
let waiting = null, waitBusy = false, waitErr = false, doneMsg = '', rowBusy = new Set();
let form = { district: 'noakhali', upazila: '', note: '', consent: false, err: '', busy: false };

const W = () => h.ctx.texts().auth.ws;
const online = () => navigator.onLine;
const me = () => h.acct();
const redraw = () => { if (h.visible()) h.render(); };

export function initVolunteer(helpers) { h = helpers; }
export function resetVolunteer() {
  mine = undefined; mineErr = false; waiting = null; waitErr = false; doneMsg = ''; rowBusy = new Set();
  form = { district: 'noakhali', upazila: '', note: '', consent: false, err: '', busy: false };
}

/* ---------- loading ---------- */
export async function loadMyApp() {
  const a = me();
  if (!a || a.role !== 'user' || !online() || mineBusy) { redraw(); return; }
  mineBusy = true; redraw();
  try { const v = await a.fb.myVolunteerApp(); if (me() === a) { mine = v; mineErr = false; } } catch { if (me() === a) mineErr = true; }
  mineBusy = false; redraw();
}
export async function loadVolunteerApps() {
  const a = me();
  if (!a || a.role !== 'admin' || !online() || waitBusy) { redraw(); return; }
  waitBusy = true; redraw();
  try { const list = await a.fb.pendingVolunteerApps(); if (me() === a) { waiting = list; waitErr = false; } } catch { if (me() === a) waitErr = true; }
  waitBusy = false; redraw();
}

/* ---------- the person's card ---------- */
function field(id, label, el) {
  const l = h.ctx.el('label', 'field'); el.id = id; l.append(h.ctx.el('span', null, label), el); return l;
}
function formBody() {
  const w = W(), c = h.ctx, el = c.el;
  const f = el('form', 'wform'); f.noValidate = true;
  const sel = document.createElement('select');
  for (const d of REPORT_DISTRICTS) { const o = el('option', null, c.districtName(d)); o.value = d; o.selected = d === form.district; sel.append(o); }
  sel.addEventListener('change', () => { form.district = sel.value; });
  const up = document.createElement('input'); up.type = 'text'; up.maxLength = 60; up.value = form.upazila; up.autocomplete = 'off';
  up.addEventListener('input', () => { form.upazila = up.value; });
  const note = document.createElement('textarea'); note.maxLength = 300; note.rows = 3; note.value = form.note;
  note.addEventListener('input', () => { form.note = note.value; });
  const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = form.consent; cb.id = 'wsVConsent';
  cb.addEventListener('change', () => { form.consent = cb.checked; });
  const cl = el('label', 'check'); cl.htmlFor = 'wsVConsent'; cl.append(cb, ' ', w.vConsent);
  const err = el('p', 'err', form.err); err.setAttribute('role', 'alert'); err.hidden = !form.err;
  const send = el('button', 'btn violet', form.busy ? w.vSending : w.vSend); send.type = 'submit'; send.disabled = form.busy || !online();
  f.append(el('p', 'muted', w.vIntro), field('wsVDist', w.vDistrict, sel), field('wsVUp', w.vUpazila, up), field('wsVNote', w.vNote, note), cl, err, send);
  if (!online()) f.append(el('p', 'offline-note', w.vNeedNet));
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (form.busy) return;
    const u = form.upazila.trim();
    if (u.length < 2) { form.err = w.vNeedUpazila; redraw(); return; }
    if (!form.consent) { form.err = w.vNeedConsent; redraw(); return; }
    form.err = ''; form.busy = true; redraw();
    const a = me();
    try { await a.fb.applyVolunteer({ district: form.district, upazila: u, note: form.note.trim() }); form = { ...form, upazila: '', note: '', consent: false }; mine = undefined; }
    catch (x) { form.err = x && x.code === 'permission-denied' ? w.vErr.verify : w.vErr.failed; }
    form.busy = false; redraw();
    if (mine === undefined) loadMyApp();
  });
  return [f];
}
async function remove() {
  const a = me();
  try { await a.fb.withdrawVolunteerApp(); mine = null; } catch { form.err = W().vErr.failed; }
  redraw();
}
// The card on the user's dashboard. Not shown to admins or to people who are already volunteers.
export function volunteerCard() {
  const a = me(), w = W(), c = h.ctx, el = c.el;
  if (!a || a.role !== 'user') return null;
  if (mine === undefined && !mineBusy && !mineErr && online()) queueMicrotask(loadMyApp);
  if (!online() && mine === undefined) return h.card(w.vTitle, [el('p', 'offline-note wpad', w.vNeedNet)]);
  if (mineErr) { const m = el('p', 'err wpad', w.vErr.load); m.setAttribute('role', 'alert'); return h.card(w.vTitle, [m]); }
  if (mine === undefined) return h.card(w.vTitle, [el('p', 'wempty', c.texts().auth.wait)]);
  if (mine === null) return h.card(w.vTitle, formBody());
  const s = mine.status, title = s === 'approved' ? w.vApproved : s === 'rejected' ? w.vRejected : w.vPending;
  const text = s === 'approved' ? w.vApprovedText : s === 'rejected' ? w.vRejectedText : w.vPendingText;
  const kids = [el('p', 'wpad', text), el('p', 'small wpad muted', c.fill(w.vPlace, { u: mine.upazila, d: c.districtName(mine.district) }))];
  if (s !== 'approved') kids.push(h.button(s === 'rejected' ? w.vApplyAgain : w.vWithdraw, 'btn sm', remove));
  return h.card(title, kids);
}

/* ---------- the admin's list ---------- */
async function review(app, status) {
  const a = me();
  if (!a || rowBusy.has(app.id)) return;
  rowBusy.add(app.id); doneMsg = ''; redraw();
  try { await a.fb.reviewVolunteerApp(app.id, status); doneMsg = W().vDone; waiting = (waiting || []).filter((x) => x.id !== app.id); }
  catch { doneMsg = W().vReviewErr; }
  rowBusy.delete(app.id); redraw();
}
function appRow(app) {
  const w = W(), c = h.ctx, el = c.el, row = el('div', 'act-row'), main = el('div');
  main.append(el('b', null, [app.name, app.email].filter(Boolean).join(' · ') || app.id.slice(0, 8)),
    el('small', null, c.fill(w.vPlace, { u: app.upazila, d: c.districtName(app.district) })));
  if (app.note) main.append(el('small', null, app.note));
  const busy = rowBusy.has(app.id), end = el('div', 'pills');
  const ok = h.button(w.vApprove, 'btn sm violet', () => review(app, 'approved')), no = h.button(w.vReject, 'btn sm', () => review(app, 'rejected'));
  ok.disabled = no.disabled = busy;
  end.append(ok, no);
  row.append(main, end);
  return row;
}
export function volunteersSection() {
  const w = W(), el = h.ctx.el;
  if (!waiting && !waitBusy && !waitErr && online()) queueMicrotask(loadVolunteerApps);
  const out = h.stateNotes(waiting, waitBusy, waitErr ? 'vListErr' : null, 'vNeedNet');
  if (doneMsg) { const m = el('p', 'ok wpad', doneMsg); m.setAttribute('role', 'status'); out.push(m); }
  if (waiting) out.push(...(waiting.length ? waiting.map(appRow) : [el('p', 'wempty', w.vNone)]));
  return [h.card(w.nav.volunteers, out, h.reloadBtn('wsVReload', loadVolunteerApps, waitBusy))];
}
// The overview card for admins: the number of waiting applications, or a dash until it is loaded (never a guess).
export function volunteerStat(adminStat, icon) {
  const w = W(), c = h.ctx, n = waiting ? waiting.length : null;
  return adminStat(w.vWaitCount, icon, n === null ? '—' : c.digits(n), n === null ? (online() ? c.texts().auth.wait : w.statNet) : w.vWaitSub, 'volunteers');
}
