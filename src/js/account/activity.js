// "My activity" (issue #372): one honest list built only from data that already exists.
//   - my Dakun requests (rides where I am the rider)   -> the real server status
//   - my reports                                        -> the real server status
//   - reports/votes waiting in the phone queue          -> "saved on this phone, not sent" (never a server record)
//   - a live share that really exists on this phone     -> "on until ..." (never shown for an ended share)
// Pure: no DOM, no Firebase, no clock except the `now` argument. Texts are chosen by the caller from `status`.
// Nothing is merged into one status; each row keeps its own kind. SOS acknowledgement is NOT here: it does not exist.

export const RIDE_STATUSES = ['requested', 'accepted', 'arrived', 'on_trip', 'completed', 'paid', 'cancelled'];
const QUEUE_KINDS = ['report', 'missing', 'vote'];
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

// The rider sees the provider only after the request was accepted (the rules write providerName at that step).
function rideRow(r) {
  const status = RIDE_STATUSES.includes(r.status) ? r.status : 'requested';
  const time = num(r.updatedAt) ?? num(r.createdAt);
  const accepted = ['accepted', 'arrived', 'on_trip', 'completed', 'paid'].includes(status) || (status === 'cancelled' && !!r.providerName);
  return {
    kind: 'ride', id: r.id, status, time, phoneTime: false, local: false,
    type: typeof r.type === 'string' ? r.type : '',
    provider: accepted && typeof r.providerName === 'string' ? r.providerName : '',
    // a bill only when one was really stored; "paid" is the provider's own mark, there is no payment check
    fare: ['completed', 'paid'].includes(status) ? num(r.fare) : null,
    cancelledBy: status === 'cancelled' && typeof r.cancelledBy === 'string' ? r.cancelledBy : '',
  };
}
function reportRow(r) {
  return { kind: 'report', id: r.id, status: typeof r.status === 'string' ? r.status : 'open', time: num(r.updatedAt) ?? num(r.createdAt), phoneTime: false, local: false, problem: typeof r.problem === 'string' ? r.problem : '' };
}
function queuedRow(q) {
  return { kind: 'queued', id: q.id, status: 'queued', time: num(q.queuedAt), phoneTime: true, local: true, what: q.kind };
}
function shareRow(s, now) {
  if (!s || !s.active || !(num(s.expiresAt) > now)) return null;
  return { kind: 'share', id: s.id || 'share', status: s.stale ? 'stale' : 'on', time: num(s.lastSent), phoneTime: true, local: true, expiresAt: s.expiresAt };
}

// Newest first. Things happening on this phone right now (live share, unsent queue) come before the server history.
export function buildActivity({ rides = [], reports = [], queue = [], share = null, now = Date.now(), max = 8 } = {}) {
  const live = [shareRow(share, now), ...queue.filter((q) => q && QUEUE_KINDS.includes(q.kind)).map(queuedRow)].filter(Boolean);
  const server = [...rides.map(rideRow), ...reports.map(reportRow)].sort((a, b) => (b.time || 0) - (a.time || 0));
  return [...live, ...server].slice(0, Math.max(0, max));
}

// Counts for the summary line; only what the loaded lists really contain.
export function countOpen({ rides = [], reports = [] } = {}) {
  const busy = rides.filter((r) => ['requested', 'accepted', 'arrived', 'on_trip'].includes(r.status)).length;
  const open = reports.filter((r) => r.status === 'open' || r.status === 'review').length;
  return { rides: busy, reports: open };
}
