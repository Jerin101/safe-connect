// The offline queue for the SOS confirm request (P4). ONE record, kept on this phone until the server really has it
// (state "submitted") or the person discards it. It is the same single key the confirm request already used (sc-sosack), so
// there is no second queue. It holds only: a stable id, the kind of situation, the time it was made on this phone, a state.
// NO location, NO phone number, NO name. The id is the idempotency key: the server record has this exact id, so a retry can
// never make a second one (the retry first asks the server whether the id already exists).
// Honest states: queued (made offline) | waiting (online, retry pending) | retrying | submitted (server accepted it) |
// failed (could not save, will retry) | attention (needs the person: sign in, verify, or it is too old).
// Nothing here sends an SMS, calls anyone or claims anyone was told. Pure functions: tested without a browser.
export const ACK_ID = /^[A-Za-z0-9]{24,40}$/;

export const KEY = 'sc-sosack';
export const STATES = ['queued', 'waiting', 'retrying', 'submitted', 'failed', 'attention'];
const SITUATIONS = ['danger', 'followed', 'accident', 'sick', 'lost', 'harassment'];
export const OLD_MS = 6 * 3600000;   // older than this: the person decides (the situation has probably changed)

const ok = (r) => r && typeof r === 'object' && ACK_ID.test(String(r.id || '')) && SITUATIONS.includes(r.situation)
  && STATES.includes(r.state) && Number.isFinite(r.queuedAt) && r.queuedAt > 0;

// { corrupt: true } for a damaged record: it is shown and only the person may discard it (never silently deleted).
export function loadRecord(storage = globalThis.localStorage) {
  let raw;
  try { raw = storage.getItem(KEY); } catch { return null; }
  if (!raw) return null;
  try { const r = JSON.parse(raw); if (ok(r)) return r; } catch { /* damaged */ }
  return { corrupt: true };
}
// false when the phone refuses the write (storage full or blocked): the caller must say so and must not pretend it is saved
export function saveRecord(record, storage = globalThis.localStorage) {
  try { storage.setItem(KEY, JSON.stringify(record)); return storage.getItem(KEY) === JSON.stringify(record); } catch { return false; }
}
export function dropRecord(storage = globalThis.localStorage) { try { storage.removeItem(KEY); } catch { /* nothing to remove */ } }
export const newRecord = (id, situation, now = Date.now(), online = true) => ({ id, situation, state: online ? 'waiting' : 'queued', queuedAt: now, tries: 0 });
export const isPending = (r) => !!r && !r.corrupt && r.state !== 'submitted';
// a submitted request that has run out is over; a pending one is kept until it is resolved or discarded
export const isLive = (r, now = Date.now()) => !!r && !r.corrupt && (r.state !== 'submitted' || (r.expiresAt || 0) > now);
export const isOld = (r, now = Date.now()) => !!r && now - r.queuedAt > OLD_MS;

// What to do with a failed attempt: the next state. e is the error from js/account/firebase.js (code) or null.
export function afterFailure(e, online) {
  const code = e && e.code;
  if (!online) return 'queued';
  if (code === 'limit-wait') return 'waiting';
  if (code === 'signed-out' || code === 'unverified') return 'attention';
  return 'failed';
}

// One attempt, with everything outside passed in so it can be tested: fb = { currentUser, isVerified, readSosEvent, createSosEvent }.
// Returns the new record (never throws). Idempotent: if the server already has this id and it is ours, it is "submitted" without writing.
export async function attempt(record, fb, { online = true, now = Date.now() } = {}) {
  if (!isPending(record)) return record;
  if (!online) return { ...record, state: 'queued' };
  if (isOld(record, now)) return { ...record, state: 'attention', reason: 'old' };
  const next = { ...record, tries: (record.tries || 0) + 1, reason: '' };
  try {
    const user = await fb.currentUser();
    if (!user) return { ...next, state: 'attention', reason: 'signin' };
    if (!(await fb.isVerified())) return { ...next, state: 'attention', reason: 'verify' };
    const have = await fb.readSosEvent(record.id);   // already there (an earlier attempt got through but its answer was lost)?
    if (have) {
      if (have.uid !== user.uid) return { ...next, state: 'attention', reason: 'failed' };   // not ours: never claim it
      return { ...next, state: 'submitted', savedAt: now, expiresAt: have.expiresAt };
    }
    const r = await fb.createSosEvent(record.id, record.situation);
    return { ...next, state: 'submitted', savedAt: now, expiresAt: r.expiresAt };
  } catch (e) {
    return { ...next, state: afterFailure(e, online), reason: e && e.code === 'limit-wait' ? 'limit' : 'failed' };
  }
}
