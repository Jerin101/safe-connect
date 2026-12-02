// P4: the offline queue for the SOS confirm request (js/sos/sosqueue.js). Fake storage and a fake server: no browser, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadRecord, saveRecord, dropRecord, newRecord, isPending, isLive, isOld, afterFailure, attempt, KEY, OLD_MS } from '../src/js/sos/sosqueue.js';
import { newAckId } from '../src/js/sos/sosack.js';

const mem = (opts = {}) => {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { if (opts.full) throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' }); m.set(k, v); },
    removeItem: (k) => { m.delete(k); }, raw: m,
  };
};
// a fake server: records every create; "have" = what readSosEvent returns
const server = ({ user = { uid: 'u1' }, verified = true, have = null, fail = null } = {}) => {
  const calls = { create: [], read: 0 };
  return {
    calls,
    currentUser: async () => user, isVerified: async () => verified,
    readSosEvent: async () => { calls.read++; return have; },
    createSosEvent: async (id, sit) => { if (fail) throw Object.assign(new Error(fail), { code: fail }); calls.create.push([id, sit]); return { expiresAt: Date.now() + 23 * 3600000 }; },
  };
};
const T0 = 1_700_000_000_000;

test('offline: the request is kept with its id, situation and ORIGINAL time; nothing says it was sent', () => {
  const st = mem(), id = newAckId();
  const r = newRecord(id, 'danger', T0, false);
  assert.equal(r.state, 'queued');
  assert.equal(r.queuedAt, T0);
  assert.ok(saveRecord(r, st));
  const back = loadRecord(st);
  assert.deepEqual({ id: back.id, situation: back.situation, state: back.state, queuedAt: back.queuedAt }, { id, situation: 'danger', state: 'queued', queuedAt: T0 });
  assert.ok(isPending(back));
  assert.ok(!/lat|lon|phone|name/i.test(st.getItem(KEY)), 'no location, phone or name is stored');
});
test('still offline: an attempt keeps it queued and does not touch the server', async () => {
  const fb = server(), r = newRecord(newAckId(), 'sick', T0, false);
  const out = await attempt(r, fb, { online: false, now: T0 + 1000 });
  assert.equal(out.state, 'queued');
  assert.equal(fb.calls.create.length, 0);
  assert.equal(fb.calls.read, 0);
});
test('back online: it is sent ONCE with the same id, and only then is it "submitted"', async () => {
  const fb = server(), r = newRecord(newAckId(), 'danger', T0, false);
  const out = await attempt(r, fb, { online: true, now: T0 + 5000 });
  assert.equal(out.state, 'submitted');
  assert.deepEqual(fb.calls.create, [[r.id, 'danger']]);
  assert.equal(out.queuedAt, T0, 'the original time is kept');
  assert.ok(out.expiresAt > T0);
  // submitting again does nothing (it is no longer pending)
  const again = await attempt(out, fb, { online: true, now: T0 + 6000 });
  assert.equal(again.state, 'submitted');
  assert.equal(fb.calls.create.length, 1);
});
test('duplicate prevention: if the server already has this id and it is ours, no second write', async () => {
  const r = newRecord(newAckId(), 'danger', T0, true);
  const fb = server({ have: { uid: 'u1', status: 'open', expiresAt: T0 + 3600000 } });
  const out = await attempt(r, fb, { online: true, now: T0 + 1000 });
  assert.equal(out.state, 'submitted');
  assert.equal(fb.calls.create.length, 0, 'the lost-answer case does not write again');
  const other = server({ have: { uid: 'someone-else', status: 'open', expiresAt: T0 + 3600000 } });
  const bad = await attempt(r, other, { online: true, now: T0 + 1000 });
  assert.equal(bad.state, 'attention', 'an id that is not ours is never claimed');
  assert.equal(other.calls.create.length, 0);
});
test('failures: signed out and unverified need the person; the one-minute limit waits; other errors retry; all are kept', async () => {
  const r = newRecord(newAckId(), 'lost', T0, true);
  const out = await attempt(r, server({ user: null }), { online: true, now: T0 + 1 });
  assert.equal(out.state, 'attention'); assert.equal(out.reason, 'signin');
  const unv = await attempt(r, server({ verified: false }), { online: true, now: T0 + 1 });
  assert.equal(unv.state, 'attention'); assert.equal(unv.reason, 'verify');
  assert.equal((await attempt(r, server({ fail: 'limit-wait' }), { online: true, now: T0 + 1 })).state, 'waiting');
  const f = await attempt(r, server({ fail: 'unavailable' }), { online: true, now: T0 + 1 });
  assert.equal(f.state, 'failed');
  assert.equal(f.id, r.id, 'the same id is kept for the next try');
  assert.equal(f.tries, 1);
  assert.equal(afterFailure(new Error('x'), false), 'queued', 'a failure while offline is just still queued');
});
test('an old request (6 h+) is not sent by itself: it asks the person', async () => {
  const r = newRecord(newAckId(), 'danger', T0, false);
  assert.ok(isOld(r, T0 + OLD_MS + 1) && !isOld(r, T0 + OLD_MS - 1));
  const fb = server();
  const out = await attempt(r, fb, { online: true, now: T0 + OLD_MS + 1 });
  assert.equal(out.state, 'attention'); assert.equal(out.reason, 'old');
  assert.equal(fb.calls.create.length, 0);
});
test('a damaged record is reported as damaged, never silently deleted; only the person discards it', () => {
  const st = mem();
  for (const bad of ['{not json', '{"id":"x"}', '{"id":"' + newAckId() + '","situation":"party","state":"queued","queuedAt":1}', '[]']) {
    st.setItem(KEY, bad);
    assert.deepEqual(loadRecord(st), { corrupt: true }, bad);
    assert.equal(st.getItem(KEY), bad, 'still there until the person discards it');
  }
  dropRecord(st);
  assert.equal(loadRecord(st), null);
});
test('storage full or blocked: saving says false, so the page can say nothing was kept', () => {
  assert.equal(saveRecord(newRecord(newAckId(), 'danger', T0, false), mem({ full: true })), false);
  const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => {} };
  assert.equal(saveRecord(newRecord(newAckId(), 'danger', T0, false), blocked), false);
  assert.equal(loadRecord(blocked), null);
});
test('a submitted request that expired is over; a pending one is never treated as expired', () => {
  const sub = { ...newRecord(newAckId(), 'danger', T0, true), state: 'submitted', expiresAt: T0 + 100 };
  assert.ok(isLive(sub, T0 + 50) && !isLive(sub, T0 + 101));
  assert.ok(isLive(newRecord(newAckId(), 'danger', T0, false), T0 + 10 * OLD_MS));
});
