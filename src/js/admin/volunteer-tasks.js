// Volunteer tasks (use cases 17 View Task and 18 Update Task), Firestore: volunteerTasks (firestore.rules).
//   a volunteer: sees the tasks for them (or for "any volunteer"), moves a task forward (accept, start, done) and adds a short note
//   an admin: makes a task (title, short description, place, one volunteer or any) and may cancel one that is not finished (audited)
// A task holds no phone number and no home address: a title, a short description and an upazila name. Helpers come from
// js/account/workspace.js. All text is in lang/*.json (auth.ws.tk*).
import { REPORT_DISTRICTS } from './reports.js';

let h = null;
let mine, mineBusy = false, mineErr = false;                  // undefined = not loaded; array = the tasks
let all = null, allBusy = false, allErr = false, people = [];  // the admin's list and the volunteers to choose from
let msg = '', rowBusy = new Set(), notes = {};
let form = { title: '', details: '', district: 'noakhali', upazila: '', assignedTo: 'any', err: '', busy: false };

const W = () => h.ctx.texts().auth.ws;
const online = () => navigator.onLine;
const me = () => h.acct();
const redraw = () => { if (h.visible()) h.render(); };

export function initTasks(helpers) { h = helpers; }
export function resetTasks() {
  mine = undefined; mineErr = false; all = null; allErr = false; people = []; msg = ''; rowBusy = new Set(); notes = {};
  form = { title: '', details: '', district: 'noakhali', upazila: '', assignedTo: 'any', err: '', busy: false };
}

/* ---------- loading ---------- */
export async function loadMyTasks() {
  const a = me();
  if (!a || a.role !== 'volunteer' || !online() || mineBusy) { redraw(); return; }
  mineBusy = true; redraw();
  try { const v = await a.fb.myVolunteerTasks(); if (me() === a) { mine = v; mineErr = false; } } catch { if (me() === a) mineErr = true; }
  mineBusy = false; redraw();
}
export async function loadAdminTasks() {
  const a = me();
  if (!a || a.role !== 'admin' || !online() || allBusy) { redraw(); return; }
  allBusy = true; redraw();
  try {
    const [list, users] = await Promise.all([a.fb.adminVolunteerTasks(), a.fb.listUsers()]);
    if (me() === a) { all = list; people = users.filter((u) => u.role === 'volunteer'); allErr = false; }
  } catch { if (me() === a) allErr = true; }
  allBusy = false; redraw();
}

/* ---------- shared bits ---------- */
const statusTag = (s) => { const t = h.ctx.el('span', `tag${s === 'cancelled' ? ' warn' : ''}`, W().tkStatus[s] || s); return t; };
function taskBody(t, extra) {
  const c = h.ctx, el = c.el, box = el('div');
  const head = el('div', 'pills'); head.append(el('b', null, t.title), statusTag(t.status));
  box.append(head, el('small', null, c.fill(W().vPlace, { u: t.upazila, d: c.districtName(t.district) })));
  if (t.details) box.append(el('small', null, t.details));
  if (t.note) box.append(el('small', 'muted', `${W().tkNoteLabel}: ${t.note}`));
  if (extra) box.append(extra);
  return box;
}

/* ---------- a volunteer: View Task and Update Task ---------- */
async function move(t, status) {
  const a = me();
  if (!a || rowBusy.has(t.id)) return;
  rowBusy.add(t.id); msg = ''; redraw();
  try {
    await a.fb.updateVolunteerTask(t.id, status, (notes[t.id] || '').trim());
    msg = W().tkSaved; delete notes[t.id]; mine = undefined;
  } catch (e) { msg = e && e.code === 'permission-denied' ? W().tkTaken : W().tkErr; }
  rowBusy.delete(t.id); redraw();
  if (mine === undefined) loadMyTasks();
}
function myRow(t) {
  const w = W(), el = h.ctx.el, row = el('div', 'act-row'), busy = rowBusy.has(t.id);
  const next = t.status === 'open' ? [['accepted', w.tkAccept]] : t.status === 'accepted' ? [['in_progress', w.tkStart], ['done', w.tkDone]]
    : t.status === 'in_progress' ? [['done', w.tkDone]] : [];
  let extra = null;
  if (next.length) {
    extra = el('div', 'wform');
    const note = document.createElement('input'); note.type = 'text'; note.maxLength = 200; note.value = notes[t.id] || ''; note.placeholder = w.tkNotePh;
    note.setAttribute('aria-label', w.tkNoteLabel); note.addEventListener('input', () => { notes[t.id] = note.value; });
    const pills = el('div', 'pills');
    for (const [st, label] of next) { const b = h.button(label, 'btn sm violet', () => move(t, st)); b.disabled = busy || !online(); pills.append(b); }
    extra.append(note, pills);
  }
  row.append(taskBody(t, extra));
  return row;
}
// The card on a volunteer's dashboard. Not shown to anyone else.
export function volunteerTasksCard() {
  const a = me(), w = W(), el = h.ctx.el;
  if (!a || a.role !== 'volunteer') return null;
  if (mine === undefined && !mineBusy && !mineErr && online()) queueMicrotask(loadMyTasks);
  const out = h.stateNotes(mine, mineBusy, mineErr ? 'tkLoadErr' : null, 'tkNeedNet');
  if (msg) { const m = el('p', 'ok wpad', msg); m.setAttribute('role', 'status'); out.push(m); }
  if (mine) out.push(...(mine.length ? mine.map(myRow) : [el('p', 'wempty', w.tkNone)]));
  return h.card(w.tkTitle, out, h.reloadBtn('wsTkReload', loadMyTasks, mineBusy));
}

/* ---------- an admin: make and cancel tasks ---------- */
async function cancel(t) {
  const a = me();
  if (!a || rowBusy.has(t.id)) return;
  rowBusy.add(t.id); msg = ''; redraw();
  try { await a.fb.cancelVolunteerTask(t.id, t.status); msg = W().tkCancelled; all = null; } catch { msg = W().tkErr; }
  rowBusy.delete(t.id); redraw();
  if (all === null) loadAdminTasks();
}
function adminRow(t) {
  const w = W(), el = h.ctx.el, row = el('div', 'act-row');
  const who = t.assignedTo === 'any' ? w.tkAny : (people.find((p) => p.id === t.assignedTo)?.name || people.find((p) => p.id === t.assignedTo)?.email || t.assignedTo.slice(0, 8));
  const extra = el('small', 'muted', `${w.tkFAssign}: ${who}`);
  row.append(taskBody(t, extra));
  if (['open', 'accepted', 'in_progress'].includes(t.status)) {
    const b = h.button(w.tkCancel, 'btn sm', () => cancel(t)); b.disabled = rowBusy.has(t.id) || !online(); row.append(b);
  }
  return row;
}
function field(label, input) { const l = h.ctx.el('label', 'field'); l.append(h.ctx.el('span', null, label), input); return l; }
function newForm() {
  const w = W(), c = h.ctx, el = c.el, f = el('form', 'wform'); f.noValidate = true;
  const title = document.createElement('input'); title.type = 'text'; title.maxLength = 80; title.value = form.title; title.addEventListener('input', () => { form.title = title.value; });
  const det = document.createElement('textarea'); det.maxLength = 300; det.rows = 3; det.value = form.details; det.addEventListener('input', () => { form.details = det.value; });
  const dist = document.createElement('select');
  for (const d of REPORT_DISTRICTS) { const o = el('option', null, c.districtName(d)); o.value = d; o.selected = d === form.district; dist.append(o); }
  dist.addEventListener('change', () => { form.district = dist.value; });
  const up = document.createElement('input'); up.type = 'text'; up.maxLength = 60; up.value = form.upazila; up.addEventListener('input', () => { form.upazila = up.value; });
  const who = document.createElement('select');
  const any = el('option', null, w.tkAny); any.value = 'any'; who.append(any);
  for (const p of people) { const o = el('option', null, p.name || p.email || p.id.slice(0, 8)); o.value = p.id; who.append(o); }
  who.value = form.assignedTo === 'any' || people.some((p) => p.id === form.assignedTo) ? form.assignedTo : 'any';
  who.addEventListener('change', () => { form.assignedTo = who.value; });
  const err = el('p', 'err', form.err); err.setAttribute('role', 'alert'); err.hidden = !form.err;
  const send = el('button', 'btn violet', form.busy ? w.tkCreating : w.tkCreate); send.type = 'submit'; send.disabled = form.busy || !online();
  f.append(field(w.tkFTitle, title), field(w.tkFDetails, det), field(w.vDistrict, dist), field(w.vUpazila, up), field(w.tkFAssign, who), err, send);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (form.busy) return;
    const t = form.title.trim(), u = form.upazila.trim();
    if (t.length < 3) { form.err = w.tkNeedTitle; redraw(); return; }
    if (u.length < 2) { form.err = w.vNeedUpazila; redraw(); return; }
    form.err = ''; form.busy = true; msg = ''; redraw();
    try {
      await me().fb.createVolunteerTask({ title: t, details: form.details.trim(), district: form.district, upazila: u, assignedTo: form.assignedTo });
      form = { ...form, title: '', details: '', upazila: '', assignedTo: 'any' }; msg = w.tkCreated; all = null;
    } catch (x) { form.err = x && x.code === 'permission-denied' ? w.tkNoPhone : w.tkErr; }
    form.busy = false; redraw();
    if (all === null) loadAdminTasks();
  });
  return f;
}
// The admin's cards (shown under the volunteer applications).
export function volunteerTasksAdmin() {
  const w = W(), el = h.ctx.el;
  if (!all && !allBusy && !allErr && online()) queueMicrotask(loadAdminTasks);
  const out = [newForm()];
  out.push(...h.stateNotes(all, allBusy, allErr ? 'tkLoadErr' : null, 'tkNeedNet'));
  if (msg) { const m = el('p', 'ok wpad', msg); m.setAttribute('role', 'status'); out.push(m); }
  if (all) out.push(...(all.length ? all.map(adminRow) : [el('p', 'wempty', w.tkNone)]));
  return [h.card(w.tkAdminTitle, out, h.reloadBtn('wsTkAdmReload', loadAdminTasks, allBusy))];
}
