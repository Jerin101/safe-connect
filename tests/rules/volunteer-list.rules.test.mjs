// Security-rule tests for the public volunteer list (issue #435): volunteers/{uid} and its audit entries.
// Same emulator and fake "demo-" project as the other rules tests. Fake accounts only. Run: npm run test:rules
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, test } from 'node:test';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, collection, query, where, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp, Timestamp } from 'firebase/firestore';

const ADMIN = 'admin-uid', RINA = 'rina-uid', KARIM = 'karim-uid', SOMEONE = 'someone-uid';
let env;
const db = (uid, verified = true) => (uid ? env.authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: verified }) : env.unauthenticatedContext()).firestore();
const days = (n) => Timestamp.fromMillis(Date.now() + n * 86400000);
before(async () => { env = await initializeTestEnvironment({ projectId: 'demo-safeconnect-volunteer-list', firestore: { rules: readFileSync('firestore.rules', 'utf8') } }); });
after(async () => { await env.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const f = c.firestore();
    await setDoc(doc(f, 'admins', ADMIN), { since: new Date() });
    // Rina: an approved volunteer with the volunteer role. Karim: a normal user.
    await setDoc(doc(f, 'users', RINA), { name: 'Rina', role: 'volunteer' });
    await setDoc(doc(f, 'users', KARIM), { name: 'Karim', role: 'user' });
    await setDoc(doc(f, 'volunteerApplications', RINA), { district: 'noakhali', upazila: 'সুবর্ণচর', note: 'আমি প্রাথমিক চিকিৎসা জানি', consent: true, status: 'approved', createdAt: new Date(), updatedAt: new Date() });
    await setDoc(doc(f, 'volunteerApplications', KARIM), { district: 'noakhali', upazila: 'সুবর্ণচর', consent: true, status: 'pending', createdAt: new Date(), updatedAt: new Date() });
  });
});
// What the site writes when an admin lists a volunteer: the audit entry and the entry in one batch.
async function list(f, uid, extra = {}, { action = 'VOLUNTEER_LISTED', actor = ADMIN } = {}) {
  const b = writeBatch(f), a = doc(collection(f, 'audit'));
  b.set(a, { actorUid: actor, action, entity: 'volunteers', entityId: uid, at: serverTimestamp() });
  b.set(doc(f, 'volunteers', uid), { name: 'Rina', district: 'noakhali', upazila: 'সুবর্ণচর', about: 'আমি প্রাথমিক চিকিৎসা জানি', showMe: false, paused: false,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(), expiresAt: days(365), lastAuditId: a.id, ...extra });
  await b.commit();
}
// The expiry the site sends is "now + 365 days"; the rules accept about one year (give or take a day).
const seedEntry = (uid = RINA, extra = {}) => env.withSecurityRulesDisabled(async (c) => {
  await setDoc(doc(c.firestore(), 'volunteers', uid), { name: 'Rina', district: 'noakhali', upazila: 'সুবর্ণচর', about: 'আমি প্রাথমিক চিকিৎসা জানি',
    showMe: true, paused: false, createdAt: new Date(), updatedAt: new Date(), expiresAt: days(300), ...extra });
});
// the admin's audited change (resume or renew), exactly like js/account/firebase.js
async function adminChange(f, uid, fields, action, actor = ADMIN) {
  const b = writeBatch(f), a = doc(collection(f, 'audit'));
  b.set(a, { actorUid: actor, action, entity: 'volunteers', entityId: uid, at: serverTimestamp() });
  b.update(doc(f, 'volunteers', uid), { ...fields, updatedAt: serverTimestamp(), lastAuditId: a.id });
  await b.commit();
}

describe('listing (admin only, for an approved volunteer)', () => {
  test('an admin lists an approved volunteer who has the volunteer role', async () => { await assertSucceeds(list(db(ADMIN), RINA)); });
  test('the expiry must be about one year ahead, not a day or ten years', async () => {
    await assertFails(list(db(ADMIN), RINA, { expiresAt: days(1) }));
    await assertFails(list(db(ADMIN), RINA, { expiresAt: days(3650) }));
  });
  test('the area must be the one in the approved application', async () => { await assertFails(list(db(ADMIN), RINA, { upazila: 'হাতিয়া' })); });
  test('an admin cannot list themselves', async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      await setDoc(doc(c.firestore(), 'users', ADMIN), { name: 'Admin', role: 'volunteer' });
      await setDoc(doc(c.firestore(), 'volunteerApplications', ADMIN), { district: 'noakhali', upazila: 'সুবর্ণচর', consent: true, status: 'approved', createdAt: new Date(), updatedAt: new Date() });
    });
    await assertFails(list(db(ADMIN), ADMIN));
  });
  test('a normal user and a guest cannot list anyone', async () => {
    await assertFails(list(db(KARIM), RINA, {}, { actor: KARIM }));
    await assertFails(list(db(null), RINA, {}, { actor: 'x' }));
  });
  test('a person who is not an approved volunteer cannot be listed', async () => { await assertFails(list(db(ADMIN), KARIM)); });
  test('no phone number in the text', async () => { await assertFails(list(db(ADMIN), RINA, { about: 'ফোন 01712345678' })); });
  test('it must start hidden and not paused', async () => {
    await assertFails(list(db(ADMIN), RINA, { showMe: true }));
    await assertFails(list(db(ADMIN), RINA, { paused: true }));
  });
  test('only the allowed fields', async () => { await assertFails(list(db(ADMIN), RINA, { phone: '01712345678' })); });
  test('the audit action must be the right one', async () => { await assertFails(list(db(ADMIN), RINA, {}, { action: 'VOLUNTEER_APPROVED' })); });
});

describe('who can read', () => {
  test('a signed-in person reads a shown, active entry', async () => {
    await seedEntry();
    await assertSucceeds(getDoc(doc(db(SOMEONE), 'volunteers', RINA)));
  });
  test('a guest cannot read the list', async () => {
    await seedEntry();
    await assertFails(getDoc(doc(db(null), 'volunteers', RINA)));
  });
  test('a hidden or paused entry is not readable by others, but is by the volunteer and an admin', async () => {
    for (const extra of [{ showMe: false }, { paused: true }]) {
      await seedEntry(RINA, extra);
      await assertFails(getDoc(doc(db(SOMEONE), 'volunteers', RINA)));
      await assertSucceeds(getDoc(doc(db(RINA), 'volunteers', RINA)));
      await assertSucceeds(getDoc(doc(db(ADMIN), 'volunteers', RINA)));
    }
  });
  test('the list query for one district returns only shown, active entries', async () => {
    await seedEntry(RINA);
    const q = query(collection(db(SOMEONE), 'volunteers'), where('showMe', '==', true), where('paused', '==', false), where('district', '==', 'noakhali'));
    await assertSucceeds(getDocs(q));
  });
  test('#442: an unverified account and a guest cannot read or list the volunteers', async () => {
    await seedEntry();
    const q = (f) => getDocs(query(collection(f, 'volunteers'), where('showMe', '==', true), where('paused', '==', false), where('district', '==', 'noakhali')));
    await assertFails(q(db(SOMEONE, false)));
    await assertFails(getDoc(doc(db(SOMEONE, false), 'volunteers', RINA)));
    await assertFails(q(db(null)));
    await assertFails(getDoc(doc(db(null), 'volunteers', RINA)));
    await assertSucceeds(q(db(SOMEONE, true)));
  });
  test('#442: the volunteer and an admin still read their entry without a verified e-mail check blocking them', async () => {
    await seedEntry(RINA, { showMe: false });
    await assertSucceeds(getDoc(doc(db(RINA), 'volunteers', RINA)));
    await assertSucceeds(getDoc(doc(db(ADMIN), 'volunteers', RINA)));
  });
  test('an unfiltered list query is refused', async () => {
    await seedEntry(RINA);
    await assertFails(getDocs(collection(db(SOMEONE), 'volunteers')));
  });
});

describe('"Show me" (the volunteer only)', () => {
  test('the volunteer switches it off and on', async () => {
    await seedEntry();
    await assertSucceeds(updateDoc(doc(db(RINA), 'volunteers', RINA), { showMe: false, updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(db(RINA), 'volunteers', RINA), { showMe: true, updatedAt: serverTimestamp() }));
  });
  test('they cannot switch it on while paused or after it expired', async () => {
    await seedEntry(RINA, { showMe: false, paused: true });
    await assertFails(updateDoc(doc(db(RINA), 'volunteers', RINA), { showMe: true, updatedAt: serverTimestamp() }));
    await seedEntry(RINA, { showMe: false, paused: false, expiresAt: days(-2) });
    await assertFails(updateDoc(doc(db(RINA), 'volunteers', RINA), { showMe: true, updatedAt: serverTimestamp() }));
  });
  test('they cannot change anything else (name, area, expiry, paused)', async () => {
    await seedEntry();
    for (const f of [{ name: 'Other' }, { upazila: 'হাতিয়া' }, { expiresAt: days(900) }]) {
      await assertFails(updateDoc(doc(db(RINA), 'volunteers', RINA), { ...f, updatedAt: serverTimestamp() }));
    }
  });
  test('they cannot un-pause themselves', async () => {
    await seedEntry(RINA, { paused: true });
    await assertFails(updateDoc(doc(db(RINA), 'volunteers', RINA), { paused: false, updatedAt: serverTimestamp() }));
  });
  test('somebody else cannot switch it', async () => {
    await seedEntry();
    await assertFails(updateDoc(doc(db(KARIM), 'volunteers', RINA), { showMe: false, updatedAt: serverTimestamp() }));
  });
  test('a person who is no longer a volunteer cannot switch it on', async () => {
    await seedEntry(RINA, { showMe: false });
    await env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), 'users', RINA), { name: 'Rina', role: 'user' }); });
    await assertFails(updateDoc(doc(db(RINA), 'volunteers', RINA), { showMe: true, updatedAt: serverTimestamp() }));
  });
});

describe('"Report this volunteer" pauses, and only an admin resumes', () => {
  // exactly what js/account/firebase.js reportVolunteer writes (#442): the pause, who reported, and the daily counter, in one batch
  const today = () => Math.floor(Date.now() / 86400000);
  const pause = (uid, verified = true, target = RINA, o = {}) => {
    const f = db(uid, verified), b = writeBatch(f);
    b.update(doc(f, 'volunteers', target), { paused: true, pausedAt: serverTimestamp(), ...(o.vol || {}) });
    if (!o.noWho) b.set(doc(f, 'volunteerPauses', target), { pausedBy: o.by || uid || 'guest', pausedAt: serverTimestamp(), ...(o.who || {}) });
    if (!o.noLimit) b.set(doc(f, 'pauseLimits', o.limitUid || uid || 'guest'), { day: today(), count: 1, lastAt: serverTimestamp(), lastPaused: target, ...(o.lim || {}) });
    return b.commit();
  };
  const report = (uid, verified = true) => pause(uid, verified);
  const seedLimit = (uid, extra) => env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), 'pauseLimits', uid), { day: today(), count: 1, lastAt: new Date(Date.now() - 120000), lastPaused: 'x', ...extra }));
  const seedShown = (...ids) => Promise.all(ids.map((id) => seedEntry(id)));
  test('a verified signed-in person can pause a shown volunteer', async () => {
    await seedEntry();
    await assertSucceeds(report(KARIM));
  });
  test('a guest or an unverified person cannot', async () => {
    await seedEntry();
    await assertFails(report(null));
    await assertFails(report(KARIM, false));
  });
  test('the volunteer cannot pause themselves through the report path', async () => {
    await seedEntry();
    await assertFails(report(RINA));
  });
  test('a report changes nothing but paused and pausedAt', async () => {
    await seedEntry();
    await assertFails(updateDoc(doc(db(KARIM), 'volunteers', RINA), { paused: true, pausedAt: serverTimestamp(), name: 'x' }));
    await assertFails(updateDoc(doc(db(KARIM), 'volunteers', RINA), { paused: true, pausedAt: serverTimestamp(), expiresAt: days(900) }));
    await assertFails(updateDoc(doc(db(KARIM), 'volunteers', RINA), { showMe: false }));
  });
  test('a report can never set paused back to false', async () => {
    await seedEntry(RINA, { paused: true });
    await assertFails(updateDoc(doc(db(KARIM), 'volunteers', RINA), { paused: false, pausedAt: serverTimestamp() }));
  });
  test('a hidden volunteer cannot be reported (nothing to report)', async () => {
    await seedEntry(RINA, { showMe: false });
    await assertFails(report(KARIM));
  });
  test('#442: the pause records who reported, and only an admin can read that', async () => {
    await seedEntry();
    await assertSucceeds(pause(KARIM));
    await assertSucceeds(getDoc(doc(db(ADMIN), 'volunteerPauses', RINA)));
    await assertFails(getDoc(doc(db(KARIM), 'volunteerPauses', RINA)));
    await assertFails(getDoc(doc(db(RINA), 'volunteerPauses', RINA)));
    await assertSucceeds(getDoc(doc(db(KARIM), 'pauseLimits', KARIM)));
    await assertFails(getDoc(doc(db(SOMEONE), 'pauseLimits', KARIM)));
  });
  test('#442: pausedBy must be the caller (no reporting in another person\'s name)', async () => {
    await seedEntry();
    await assertFails(pause(KARIM, true, RINA, { by: SOMEONE }));
    await assertFails(pause(KARIM, true, RINA, { who: { pausedAt: Timestamp.fromMillis(1) } }));
  });
  test('#442: a pause without the reporter record or without the counter is refused', async () => {
    await seedEntry();
    await assertFails(pause(KARIM, true, RINA, { noWho: true }));
    await assertFails(pause(KARIM, true, RINA, { noLimit: true }));
    await assertFails(updateDoc(doc(db(KARIM), 'volunteers', RINA), { paused: true, pausedAt: serverTimestamp() }));
  });
  test('#442: the counter cannot be skipped, lowered, moved to another day or written on its own', async () => {
    await seedEntry(); await seedLimit(KARIM, { count: 3 });
    await assertFails(pause(KARIM, true, RINA, { lim: { count: 1 } }));                    // lowered
    await assertFails(pause(KARIM, true, RINA, { lim: { count: 3 } }));                    // not raised
    await assertFails(pause(KARIM, true, RINA, { lim: { day: today() - 1, count: 4 } }));  // another day
    await assertFails(pause(KARIM, true, RINA, { limitUid: SOMEONE }));                    // another person's counter
    await assertFails(setDoc(doc(db(KARIM), 'pauseLimits', KARIM), { day: today(), count: 4, lastAt: serverTimestamp(), lastPaused: RINA }));   // no pause
    await assertSucceeds(pause(KARIM, true, RINA, { lim: { count: 4 } }));
  });
  test('#442: at most 5 pauses per person per day, however the request is built', async () => {
    await seedEntry(); await seedLimit(KARIM, { count: 5 });
    await assertFails(pause(KARIM, true, RINA, { lim: { count: 6 } }));
    await assertFails(pause(KARIM, true, RINA, { lim: { count: 5 } }));
    await assertFails(pause(KARIM, true, RINA, { lim: { count: 1 } }));
    await assertFails(pause(KARIM, true, RINA, { lim: { count: 0 } }));
  });
  test('#442: a new day starts again at 1; 30 s must pass between two pauses', async () => {
    await seedEntry(); await seedLimit(KARIM, { day: today() - 1, count: 5 });
    await assertSucceeds(pause(KARIM));
    await seedEntry(SOMEONE); await seedLimit(KARIM, { count: 1, lastAt: new Date(Date.now() - 5000) });
    await assertFails(pause(KARIM, true, SOMEONE, { lim: { count: 2 } }));
    await seedLimit(KARIM, { count: 1 });
    await assertSucceeds(pause(KARIM, true, SOMEONE, { lim: { count: 2 } }));
  });
  test('#442: one counter write cannot cover two pauses in the same batch', async () => {
    await seedEntry(RINA); await seedEntry(KARIM);
    const f = db(SOMEONE), b = writeBatch(f);
    for (const t of [RINA, KARIM]) { b.update(doc(f, 'volunteers', t), { paused: true, pausedAt: serverTimestamp() }); b.set(doc(f, 'volunteerPauses', t), { pausedBy: SOMEONE, pausedAt: serverTimestamp() }); }
    b.set(doc(f, 'pauseLimits', SOMEONE), { day: today(), count: 1, lastAt: serverTimestamp(), lastPaused: RINA });
    await assertFails(b.commit());
  });
  test('#442: six verified accounts cannot be combined into one: each person has their own limit', async () => {
    await seedShown('v1', 'v2', 'v3', 'v4', 'v5', 'v6');
    let ok = 0; for (let i = 1; i <= 6; i++) { try { await assertSucceeds(pause(KARIM, true, 'v' + i, { lim: { count: i } })); ok++; } catch { break; } if (i < 6) await seedLimit(KARIM, { count: i }); }
    assert.equal(ok, 5, 'the sixth pause by one person in a day is refused');
  });
  // ----- #442 review: realistic abuse attempts -----
  test('#442 abuse: two parallel batches from one person cannot both count (the 30 s gap and the serialised commit)', async () => {
    await seedShown('a1', 'a2'); await seedLimit(KARIM, { count: 1 });
    const r = await Promise.allSettled([pause(KARIM, true, 'a1', { lim: { count: 2 } }), pause(KARIM, true, 'a2', { lim: { count: 2 } })]);
    assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1, 'exactly one of two parallel pauses is accepted');
  });
  test('#442 abuse: many parallel pauses by one person (fresh counter) let only one through', async () => {
    await seedShown('b1', 'b2', 'b3', 'b4', 'b5', 'b6');
    const r = await Promise.allSettled(['b1', 'b2', 'b3', 'b4', 'b5', 'b6'].map((id) => pause(KARIM, true, id)));
    assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
  });
  test('#442 abuse: the counter or reporter record cannot be written without a real pause', async () => {
    await seedEntry();
    const f = db(KARIM);
    await assertFails(setDoc(doc(f, 'volunteerPauses', RINA), { pausedBy: KARIM, pausedAt: serverTimestamp() }));            // forged record, nothing paused
    await assertFails(setDoc(doc(f, 'pauseLimits', KARIM), { day: today(), count: 1, lastAt: serverTimestamp(), lastPaused: RINA }));   // forged counter
    await assertFails(setDoc(doc(db(SOMEONE), 'volunteerPauses', RINA), { pausedBy: SOMEONE, pausedAt: serverTimestamp() }));
  });
  test('#442 abuse: a forged time, day, extra field or odd number type is refused', async () => {
    await seedEntry();
    await assertFails(pause(KARIM, true, RINA, { lim: { lastAt: Timestamp.fromMillis(Date.now() + 86400000) } }));
    await assertFails(pause(KARIM, true, RINA, { lim: { lastAt: Timestamp.fromMillis(Date.now() - 86400000 * 2) } }));
    await assertFails(pause(KARIM, true, RINA, { lim: { day: today() + 1 } }));
    await assertFails(pause(KARIM, true, RINA, { lim: { extra: 1 } }));
    await assertFails(pause(KARIM, true, RINA, { who: { extra: 1 } }));
    await assertFails(pause(KARIM, true, RINA, { lim: { count: '1' } }));
    await assertFails(pause(KARIM, true, RINA, { lim: { count: 1.5 } }));
    await assertFails(pause(KARIM, true, RINA, { lim: { count: -3 } }));
    await assertFails(pause(KARIM, true, RINA, { who: { pausedAt: Timestamp.fromMillis(Date.now() + 1000) } }));
    await assertFails(pause(KARIM, true, RINA, { lim: { lastPaused: SOMEONE } }));      // counter names another entry
    await assertSucceeds(pause(KARIM));                                                 // the plain request still works
  });
  test('#442 abuse: nobody deletes or edits the new records, and others cannot read them', async () => {
    await seedEntry(); await pause(KARIM);
    for (const f of [db(KARIM), db(SOMEONE), db(RINA), db(ADMIN)]) {
      await assertFails(deleteDoc(doc(f, 'volunteerPauses', RINA)));
      await assertFails(deleteDoc(doc(f, 'pauseLimits', KARIM)));
    }
    await assertFails(updateDoc(doc(db(KARIM), 'pauseLimits', KARIM), { count: 0 }));
    await assertFails(updateDoc(doc(db(KARIM), 'volunteerPauses', RINA), { pausedBy: SOMEONE }));
    await assertFails(updateDoc(doc(db(ADMIN), 'volunteerPauses', RINA), { pausedBy: SOMEONE }));
    await assertFails(getDoc(doc(db(SOMEONE), 'volunteerPauses', RINA)));
    await assertFails(getDoc(doc(db(SOMEONE), 'pauseLimits', KARIM)));
    await assertFails(getDoc(doc(db(null), 'volunteerPauses', RINA)));
    await assertFails(getDocs(collection(db(SOMEONE), 'volunteerPauses')));
    await assertFails(getDocs(collection(db(SOMEONE), 'pauseLimits')));
    await assertSucceeds(getDocs(collection(db(ADMIN), 'volunteerPauses')));
  });
  test('#442 abuse: an unverified account cannot write either record, even beside a valid-looking pause', async () => {
    await seedEntry();
    await assertFails(pause(KARIM, false));
    await assertFails(pause(null));
  });
  test('#442 abuse: the entry itself cannot be changed through the batch (name, expiry, showMe)', async () => {
    await seedEntry();
    await assertFails(pause(KARIM, true, RINA, { vol: { name: 'x' } }));
    await assertFails(pause(KARIM, true, RINA, { vol: { expiresAt: days(900) } }));
    await assertFails(pause(KARIM, true, RINA, { vol: { showMe: false } }));
    await assertFails(pause(KARIM, true, RINA, { vol: { paused: false } }));
  });
  test('#442 compat: pause, admin resume, then a new report by someone else works, and the record follows the newest reporter', async () => {
    await seedEntry();
    await assertSucceeds(pause(KARIM));
    await assertSucceeds(adminChange(db(ADMIN), RINA, { paused: false }, 'VOLUNTEER_RESUMED'));
    await assertSucceeds(pause(SOMEONE));
    let by = null;
    await env.withSecurityRulesDisabled(async (c) => { by = (await getDoc(doc(c.firestore(), 'volunteerPauses', RINA))).data().pausedBy; });
    assert.equal(by, SOMEONE);
  });
  test('#442 compat: an entry paused before this change (no reporter record) can be resumed and reported again', async () => {
    await seedEntry(RINA, { paused: true, pausedAt: new Date() });
    await assertSucceeds(adminChange(db(ADMIN), RINA, { paused: false }, 'VOLUNTEER_RESUMED'));
    await assertSucceeds(pause(KARIM));
  });
  test('#442 compat: the volunteer still switches Show me on and off, and an admin still renews', async () => {
    await seedEntry(RINA, { showMe: false });
    await assertSucceeds(updateDoc(doc(db(RINA), 'volunteers', RINA), { showMe: true, updatedAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(db(RINA), 'volunteers', RINA), { showMe: false, updatedAt: serverTimestamp() }));
    await assertSucceeds(adminChange(db(ADMIN), RINA, { expiresAt: days(365) }, 'VOLUNTEER_RENEWED'));
  });
  test('an admin resumes a paused entry with an audit entry', async () => {
    await seedEntry(RINA, { paused: true });
    await assertSucceeds(adminChange(db(ADMIN), RINA, { paused: false }, 'VOLUNTEER_RESUMED'));
  });
  test('resuming without the audit entry, or with the wrong one, fails; nobody else can resume', async () => {
    await seedEntry(RINA, { paused: true });
    await assertFails(updateDoc(doc(db(ADMIN), 'volunteers', RINA), { paused: false, updatedAt: serverTimestamp(), lastAuditId: 'nothing' }));
    await assertFails(adminChange(db(ADMIN), RINA, { paused: false }, 'VOLUNTEER_RENEWED'));
    await assertFails(updateDoc(doc(db(RINA), 'volunteers', RINA), { paused: false, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(db(KARIM), 'volunteers', RINA), { paused: false, updatedAt: serverTimestamp() }));
  });
  test('an admin cannot change the name or area of an entry', async () => {
    await seedEntry(RINA, { paused: true });
    await assertFails(adminChange(db(ADMIN), RINA, { paused: false, name: 'Other' }, 'VOLUNTEER_RESUMED'));
  });
});

describe('expiry and leaving', () => {
  test('an admin renews an expired entry for about a year', async () => {
    await seedEntry(RINA, { expiresAt: days(-3) });
    await assertSucceeds(adminChange(db(ADMIN), RINA, { expiresAt: days(365) }, 'VOLUNTEER_RENEWED'));
  });
  test('a renewal must be about one year, be audited, and come from an admin', async () => {
    await seedEntry(RINA, { expiresAt: days(-3) });
    await assertFails(adminChange(db(ADMIN), RINA, { expiresAt: days(900) }, 'VOLUNTEER_RENEWED'));
    await assertFails(adminChange(db(ADMIN), RINA, { expiresAt: days(365) }, 'VOLUNTEER_RESUMED'));
    await assertFails(updateDoc(doc(db(RINA), 'volunteers', RINA), { expiresAt: days(365), updatedAt: serverTimestamp() }));
  });
  test('the volunteer can leave the list; nobody else can delete', async () => {
    await seedEntry();
    await assertFails(deleteDoc(doc(db(KARIM), 'volunteers', RINA)));
    await assertFails(deleteDoc(doc(db(ADMIN), 'volunteers', RINA)));
    await assertSucceeds(deleteDoc(doc(db(RINA), 'volunteers', RINA)));
  });
});
