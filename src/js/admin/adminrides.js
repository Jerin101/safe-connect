// Admin "Service requests" section and the count cards (issue #374). Read only: an admin looks, nobody changes a ride here.
// Counts are server-side aggregates; the list is 50 at a time with "Load more". The rules check admins/{uid} on every read.
// No rider name, phone or exact position is shown (js/admin/admincenter.js builds the rows). Helpers come from js/account/workspace.js.
import { REPORT_DISTRICTS } from './reports.js';
import { COUNT_SPECS, RIDE_STATUSES, serverFilter, filterRides, rideView, loadedCounts, nextCursor, pendingProviders } from './admincenter.js';

let h = null;
let counts = null, countsBusy = false;
let rides = null, ridesBusy = false, ridesErr = null, more = null, filterMsg = null, open = null;
let filter = { status: '', district: '', type: '', from: '', to: '', ref: '' };

const W = () => h.ctx.texts().auth.ws;
const online = () => navigator.onLine;
const isAdmin = () => { const a = h.acct(); return !!a && a.role === 'admin'; };
const redraw = () => { if (h.visible()) h.render(); };

export function initAdminRides(helpers) { h = helpers; }
export function resetAdminRides() {
  counts = null; rides = null; ridesErr = null; more = null; open = null; filterMsg = null;
  filter = { status: '', district: '', type: '', from: '', to: '', ref: '' };
}

export async function loadCounts() {
  const a = h.acct();
  if (!isAdmin() || !online() || countsBusy) { redraw(); return; }
  countsBusy = true; redraw();
  try { const c = await a.fb.adminCounts(COUNT_SPECS); if (h.acct() === a) counts = c; } catch { /* the cards keep their dash */ }
  countsBusy = false; redraw();
}
const fmt = (n) => (typeof n === 'number' ? h.ctx.digits(n) : '—');
// Stat cards for the overview. A count that could not be read shows a dash, never a guess.
export function countStats(adminStat, icons) {
  const w = W(), c = counts || {}, wait = counts ? '' : online() ? h.ctx.texts().auth.wait : w.statNet;
  const pend = pendingProviders(c);
  return [
    adminStat(w.cUsers, icons.users, fmt(c.users), wait || w.cUsersSub),
    adminStat(w.cProviders, icons.apps, fmt(c.providersApproved), wait || h.ctx.fill(w.cProvidersSub, { n: pend === null ? '—' : h.ctx.digits(pend) })),
    adminStat(w.cRides, icons.check, fmt(c.ridesRequested), wait || h.ctx.fill(w.cRidesSub, { a: fmt(c.ridesActive), d: fmt(c.ridesCompleted), x: fmt(c.ridesCancelled) }), 'rides'),
  ];
}

/* ---------- the list ---------- */
async function loadRides(append = false) {
  const a = h.acct();
  if (!isAdmin() || !online() || ridesBusy) { redraw(); return; }
  const q = serverFilter(filter);
  if (q.error) { filterMsg = q.error === 'range' ? 'badDates' : 'badDate'; redraw(); return; }
  filterMsg = null; ridesBusy = true; redraw();
  try {
    const list = (await a.fb.adminRides({ ...q, after: append ? more : null })).map(rideView);
    if (h.acct() === a) { rides = append && rides ? [...rides, ...list] : list; more = nextCursor(list); ridesErr = null; }
  } catch { if (h.acct() === a) ridesErr = 'ridesErr'; }
  ridesBusy = false; redraw();
}
function dateField(id, label, key) {
  const l = h.ctx.el('label', 'field'), i = document.createElement('input');
  i.id = id; i.type = 'date'; i.value = filter[key];
  i.addEventListener('change', () => { filter[key] = i.value; rides = null; more = null; loadRides(); });
  l.append(h.ctx.el('span', null, label), i);
  return l;
}
function filters() {
  const w = W(), D = h.ctx.texts().page.dakun, box = h.ctx.el('div', 'wfilters');
  const reload = (k) => (v) => { filter[k] = v; rides = null; more = null; loadRides(); };
  const refLabel = h.ctx.el('label', 'field'), ref = document.createElement('input');
  ref.id = 'wsRRef'; ref.type = 'text'; ref.maxLength = 40; ref.value = filter.ref; ref.autocomplete = 'off';
  ref.addEventListener('input', () => { filter.ref = ref.value; });   // the reference is searched in the loaded rows only
  ref.addEventListener('change', redraw);
  refLabel.append(h.ctx.el('span', null, w.fRef), ref);
  box.append(
    h.select('wsRStatus', w.fStatus, [['', w.fAll], ...RIDE_STATUSES.map((x) => [x, D.status[x] || x])], filter.status, reload('status')),
    h.select('wsRDist', w.fDistrict, [['', w.fAll], ...REPORT_DISTRICTS.map((d) => [d, h.ctx.districtName(d)])], filter.district, reload('district')),
    h.select('wsRType', w.fService, [['', w.fAll], ...Object.keys(D.short).map((t) => [t, D.short[t]])], filter.type, (v) => { filter.type = v; redraw(); }),
    dateField('wsRFrom', w.fFrom, 'from'), dateField('wsRTo', w.fTo, 'to'), refLabel);
  const out = [box];
  if (filterMsg) { const m = h.ctx.el('p', 'err', w[filterMsg]); m.setAttribute('role', 'alert'); out.push(m); }
  return out;
}
const when = (ms) => (ms ? new Intl.DateTimeFormat(h.ctx.lang() === 'bn' ? 'bn-BD' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(ms) : '—');
function row(r) {
  const w = W(), D = h.ctx.texts().page.dakun, el = h.ctx.el, wrap = el('div', 'act-row'), main = el('div');
  const lines = [[D.short[r.type] || r.type, r.district ? h.ctx.districtName(r.district) : '', r.place].filter(Boolean).join(' · ')];
  if (r.provider) lines.push(h.ctx.fill(w.rProvider, { name: r.provider }));
  if (r.fare !== null) lines.push(h.ctx.fill(w.rBill, { n: h.ctx.digits(r.fare) }));
  lines.push(h.ctx.fill(w.rTime, { t: when(r.updatedAt || r.createdAt) }));
  main.append(el('b', null, h.ctx.fill(w.rRef, { id: String(r.id).slice(0, 8) })), ...lines.map((t) => el('small', null, t)));
  const tag = el('span', 'tag', r.status === 'paid' ? w.rPaid : D.status[r.status] || r.status);
  const btn = h.button(open === r.id ? w.hide : w.details, 'btn sm', () => { open = open === r.id ? null : r.id; redraw(); });
  btn.setAttribute('aria-expanded', String(open === r.id));
  wrap.append(main, tag, btn);
  if (open === r.id) {
    const d = el('div', 'act-detail'), add = (k, v) => { if (v !== '' && v !== null) d.append(el('small', null, `${k}: ${v}`)); };
    add(w.dId, r.id); add(w.dCreated, when(r.createdAt)); add(w.dUpdated, when(r.updatedAt));
    add(w.dPay, r.payStatus ? (r.payStatus === 'paid' ? w.rPaid : r.payStatus) : '');
    add(w.dBillOk, r.billOk === null ? '' : r.billOk ? w.yes : w.no);
    add(w.dRating, r.rating === null ? '' : `${h.ctx.digits(r.rating)}/${h.ctx.digits(5)}`);
    add(w.dCancel, r.cancelledBy && w.rCancel[r.cancelledBy] ? w.rCancel[r.cancelledBy] : '');
    d.append(el('small', 'muted', w.dPrivacy));
    wrap.append(d);
  }
  return wrap;
}
function summary(list) {
  const w = W(), c = loadedCounts(list);
  return h.ctx.el('p', 'small wpad', h.ctx.fill(w.rLoaded, { n: h.ctx.digits(list.length), a: h.ctx.digits(c.requested + c.accepted + c.arrived + c.on_trip), d: h.ctx.digits(c.completed + c.paid), x: h.ctx.digits(c.cancelled) }));
}
function listBody() {
  const w = W(), out = h.stateNotes(rides, ridesBusy, ridesErr, 'ridesNet');
  if (!rides) return out;
  const shown = filterRides(rides, filter);
  if (!shown.length) out.push(h.ctx.el('p', 'wempty', w.ridesNone));
  else out.push(summary(shown), ...shown.map(row));
  if (more) out.push(h.button(ridesBusy ? h.ctx.texts().auth.wait : w.loadMore, 'btn sm', () => loadRides(true)));
  return out;
}
export function ridesSection() {
  if (!rides && !ridesBusy && !ridesErr && !filterMsg && online()) queueMicrotask(() => loadRides());
  return [...filters(), h.card(W().nav.rides, listBody(), h.reloadBtn('wsRReload', () => { rides = null; more = null; loadRides(); }, ridesBusy))];
}
