// Admin "Service requests" center (issue #374): pure helpers, no DOM and no Firebase.
// The server filter is limited to what the indexes in firestore.indexes.json cover; the rest is done on the loaded page.
// Rows never carry the rider's uid, name, phone or exact position. Counts say exactly what they count.
export const RIDE_STATUSES = ['requested', 'accepted', 'arrived', 'on_trip', 'completed', 'paid', 'cancelled'];
const DAY = 86400000;
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// "2026-11-30" -> start of that day in the admin's own time zone (ms), or null if it is not a real date.
export function dayStart(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text || ''));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getFullYear() === Number(m[1]) && d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? d.getTime() : null;
}

// Filters from the form -> what the server query may use. { error } when the range makes no sense.
// Status wins over district on the server (one equality filter + the date range, as the indexes allow);
// the district is then applied by filterRides() on the loaded page.
export function serverFilter(f = {}) {
  const from = dayStart(f.from), toDay = dayStart(f.to);
  if (f.from && from === null) return { error: 'from' };
  if (f.to && toDay === null) return { error: 'to' };
  const to = toDay === null ? null : toDay + DAY;   // the end day is included
  if (from !== null && to !== null && from >= to) return { error: 'range' };
  const out = {};
  if (RIDE_STATUSES.includes(f.status)) out.status = f.status;
  else if (/^[a-z]{3,30}$/.test(String(f.district || ''))) out.district = f.district;
  if (from !== null) out.from = from;
  if (to !== null) out.to = to;
  return out;
}

// What the server could not filter: type, the district when a status was chosen, and a part of the reference id.
export function filterRides(rows = [], f = {}) {
  const ref = String(f.ref || '').trim().toLowerCase();
  return (rows || []).filter((r) => r
    && (!f.type || r.type === f.type)
    && (!f.district || r.district === f.district)
    && (!f.status || r.status === f.status)
    && (!ref || String(r.id || '').toLowerCase().includes(ref)));
}

// One row for the list. No rider data. A fare only when one was stored; "paid" is the provider's mark.
export function rideView(r) {
  return {
    id: r.id, status: RIDE_STATUSES.includes(r.status) ? r.status : 'requested',
    type: typeof r.type === 'string' ? r.type : '', district: typeof r.district === 'string' ? r.district : '',
    place: r.pickup && typeof r.pickup.label === 'string' ? r.pickup.label : '',
    provider: typeof r.providerName === 'string' ? r.providerName : '',
    fare: ['completed', 'paid'].includes(r.status) ? num(r.fare) : null,
    cancelledBy: r.status === 'cancelled' && typeof r.cancelledBy === 'string' ? r.cancelledBy : '',
    payStatus: typeof r.payStatus === 'string' ? r.payStatus : '', billOk: typeof r.billOk === 'boolean' ? r.billOk : null,
    rating: Number.isInteger(r.rating) && r.rating >= 1 && r.rating <= 5 ? r.rating : null,
    createdAt: num(r.createdAt), updatedAt: num(r.updatedAt),
  };
}

// Counts of the rows that are loaded (not of the whole database; the header cards use server counts for that).
export function loadedCounts(rows = []) {
  const out = Object.fromEntries(RIDE_STATUSES.map((s) => [s, 0]));
  for (const r of rows || []) if (r && RIDE_STATUSES.includes(r.status)) out[r.status] += 1;
  return out;
}

// The cursor for "Load more": the createdAt of the last row, or null when there is nothing more to ask for.
export function nextCursor(rows = [], pageSize = 50) {
  const last = rows && rows.length >= pageSize ? rows[rows.length - 1] : null;
  return last && num(last.createdAt) ? last.createdAt : null;
}

// Which counts the overview asks the server for (collection and filters), so a test can see them.
export const COUNT_SPECS = {
  users: ['users'],
  providersApproved: ['providers', ['approved', '==', true]],
  providersNotApproved: ['providers', ['approved', '==', false]],   // waiting + rejected (a new application has no "rejected" field, so it cannot be filtered on it)
  providersRejected: ['providers', ['rejected', '==', true]],
  ridesRequested: ['rides', ['status', '==', 'requested']],
  ridesActive: ['rides', ['status', 'in', ['accepted', 'arrived', 'on_trip']]],
  ridesCompleted: ['rides', ['status', 'in', ['completed', 'paid']]],
  ridesCancelled: ['rides', ['status', '==', 'cancelled']],
  reportsOpen: ['reports', ['status', 'in', ['open', 'review']]],
};

// Waiting for a decision = not approved minus rejected. null when either count is missing (never a guess).
export function pendingProviders(c = {}) {
  return num(c.providersNotApproved) === null || num(c.providersRejected) === null ? null : Math.max(0, c.providersNotApproved - c.providersRejected);
}
