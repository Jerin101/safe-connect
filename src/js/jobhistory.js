// "My jobs" for a provider (issue #373): finished jobs from rides the provider already loaded (myRides('provider')).
// Pure: no DOM, no Firebase. Shows only what the ride document really holds. No rider name, phone or exact position.
// "paid" is the provider's own mark; nothing checks a payment, so the caller labels it "marked paid".
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
export const DONE = ['completed', 'paid', 'cancelled'];

// Newest first. Only completed, paid and cancelled jobs belong in the history; live jobs have their own panel.
export function buildJobHistory(rides = [], { max = 20 } = {}) {
  const rows = (rides || []).filter((r) => r && DONE.includes(r.status)).map((r) => ({
    id: r.id, status: r.status, type: typeof r.type === 'string' ? r.type : '',
    place: r.pickup && typeof r.pickup.label === 'string' ? r.pickup.label : '',
    time: num(r.paidAt) ?? num(r.endedAt) ?? num(r.updatedAt) ?? num(r.createdAt),
    fare: r.status === 'cancelled' ? null : num(r.fare),
    billOk: typeof r.billOk === 'boolean' ? r.billOk : null,
    rating: Number.isInteger(r.rating) && r.rating >= 1 && r.rating <= 5 ? r.rating : null,
    cancelledBy: r.status === 'cancelled' && typeof r.cancelledBy === 'string' ? r.cancelledBy : '',
  })).sort((a, b) => (b.time || 0) - (a.time || 0));
  return { rows: rows.slice(0, Math.max(0, max)), total: rows.length };
}

// What "marked paid" adds up to: only jobs the provider marked paid, only a real number fare.
export function paidTotals(rides = [], since = 0) {
  const paid = (rides || []).filter((r) => r && r.status === 'paid' && (num(r.paidAt) || 0) >= since);
  return { n: paid.length, sum: paid.reduce((s, r) => s + (num(r.fare) || 0), 0) };
}
