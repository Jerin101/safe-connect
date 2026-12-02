// Security-rule tests for the volunteer application (issue #376): volunteerApplications/{uid} and its audit entries.
// Same emulator and fake "demo-" project as the other rules tests. Run: npm run test:rules
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, test } from 'node:test';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, collection, query, where, limit, setDoc, deleteDoc, writeBatch, serverTimestamp } from 'firebase/firestore';

const ADMIN = 'admin-uid', RINA = 'rina-uid', KARIM = 'karim-uid';
let env;
const db = (uid, verified = true) => (uid ? env.authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: verified }) : env.unauthenticatedContext()).firestore();
before(async () => { env = await initializeTestEnvironment({ projectId: 'demo-safeconnect-volunteer', firestore: { rules: readFileSync('firestore.rules', 'utf8') } }); });
after(async () => { await env.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), 'admins', ADMIN), { since: new Date() }); });
});
const APP = (extra = {}) => ({ district: 'noakhali', upazila: 'সুবর্ণচর', note: 'আমি প্রাথমিক চিকিৎসা জানি', consent: true, status: 'pending', createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...extra });
const apply = (f, uid, extra) => setDoc(doc(f, 'volunteerApplications', uid), APP(extra));
const seed = (uid = RINA, extra = {}) => env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), 'volunteerApplications', uid), { ...APP(), createdAt: new Date(), updatedAt: new Date(), ...extra }); });
// Exactly what js/account/firebase.js reviewVolunteerApp writes: the audit entry and the status change in one batch.
async function review(f, uid, status, { action, from = 'pending', actor = ADMIN } = {}) {
  const b = writeBatch(f), a = doc(collection(f, 'audit'));
  b.set(a, { actorUid: actor, action: action || (status === 'approved' ? 'VOLUNTEER_APPROVED' : 'VOLUNTEER_REJECTED'), entity: 'volunteerApplications', entityId: uid, meta: { from, to: status }, at: serverTimestamp() });
  b.update(doc(f, 'volunteerApplications', uid), { status, updatedAt: serverTimestamp(), lastAuditId: a.id });
  await b.commit();
}

describe('applying', () => {
  test('a verified person can apply for themselves', async () => { await assertSucceeds(apply(db(RINA), RINA)); });
  test('not for somebody else', async () => { await assertFails(apply(db(RINA), KARIM)); });
  test('a guest or an unverified person cannot', async () => { await assertFails(apply(db(null), RINA)); await assertFails(apply(db(RINA, false), RINA)); });
  test('consent is required', async () => { await assertFails(apply(db(RINA), RINA, { consent: false })); });
  test('it must start pending', async () => { await assertFails(apply(db(RINA), RINA, { status: 'approved' })); });
  test('no phone number in the note or the place', async () => {
    await assertFails(apply(db(RINA), RINA, { note: 'ফোন 01712345678' }));
    await assertFails(apply(db(RINA), RINA, { upazila: '01712345678' }));
  });
  test('phone numbers in +880 form, with spaces or dashes, and in Bangla digits are refused', async () => {
    await assertFails(apply(db(RINA), RINA, { note: 'call +8801712345678' }));
    await assertFails(apply(db(RINA), RINA, { note: 'call +880 1712-345678' }));
    await assertFails(apply(db(RINA), RINA, { note: 'ফোন ০১৭১২৩৪৫৬৭৮' }));
    await assertFails(apply(db(RINA), RINA, { note: 'ফোন +৮৮০১৭১২৩৪৫৬৭৮' }));
    await assertSucceeds(apply(db(RINA), RINA, { note: 'আমি ২০২৪ সাল থেকে কাজ করি' }));   // a year is not a phone number
  });
  test('no extra fields (for example a home address)', async () => { await assertFails(apply(db(RINA), RINA, { address: 'বাড়ি ১২' })); });
  test('a bad district or a too long note is refused', async () => {
    await assertFails(apply(db(RINA), RINA, { district: 'No akhali' }));
    await assertFails(apply(db(RINA), RINA, { note: 'ক'.repeat(301) }));
  });
});

describe('reading', () => {
  test('the owner and an admin can read it; another person and a guest cannot', async () => {
    await seed();
    await assertSucceeds(getDoc(doc(db(RINA), 'volunteerApplications', RINA)));
    await assertSucceeds(getDoc(doc(db(ADMIN), 'volunteerApplications', RINA)));
    await assertFails(getDoc(doc(db(KARIM), 'volunteerApplications', RINA)));
    await assertFails(getDoc(doc(db(null), 'volunteerApplications', RINA)));
  });
  test('only an admin can list the waiting ones', async () => {
    await seed();
    const q = (f) => getDocs(query(collection(f, 'volunteerApplications'), where('status', '==', 'pending'), limit(50)));
    await assertSucceeds(q(db(ADMIN)));
    await assertFails(q(db(RINA)));
    await assertFails(q(db(null)));
  });
});

describe('review and withdraw', () => {
  test('an admin can approve or reject a waiting one, with the audit entry', async () => {
    await seed(); await assertSucceeds(review(db(ADMIN), RINA, 'approved'));
    await seed(KARIM); await assertSucceeds(review(db(ADMIN), KARIM, 'rejected'));
  });
  test('a change without an audit entry is refused', async () => {
    await seed();
    await assertFails(setDoc(doc(db(ADMIN), 'volunteerApplications', RINA), { ...APP(), status: 'approved' }));
  });
  test('the audit entry must name the right action', async () => {
    await seed(); await assertFails(review(db(ADMIN), RINA, 'approved', { action: 'VOLUNTEER_REJECTED' }));
  });
  test('a decided application cannot be changed again', async () => {
    await seed(RINA, { status: 'approved' }); await assertFails(review(db(ADMIN), RINA, 'rejected', { from: 'approved' }));
  });
  test('a normal user cannot approve themselves or anyone', async () => {
    await seed();
    await assertFails(review(db(RINA), RINA, 'approved', { actor: RINA }));
    await assertFails(review(db(KARIM), RINA, 'approved', { actor: KARIM }));
  });
  test('approving does not change the role', async () => {
    await env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), 'users', RINA), { name: 'R', role: 'user', email: 'rina-uid@example.com', createdAt: new Date() }); });
    await seed(); await review(db(ADMIN), RINA, 'approved');
    await env.withSecurityRulesDisabled(async (c) => { const u = await getDoc(doc(c.firestore(), 'users', RINA)); if (u.data().role !== 'user') throw new Error('role changed'); });
  });
  test('the owner can withdraw while waiting or after a rejection, not after an approval, and others cannot delete', async () => {
    await seed();
    await assertFails(deleteDoc(doc(db(KARIM), 'volunteerApplications', RINA)));
    await assertSucceeds(deleteDoc(doc(db(RINA), 'volunteerApplications', RINA)));
    await seed(RINA, { status: 'rejected' });
    await assertSucceeds(deleteDoc(doc(db(RINA), 'volunteerApplications', RINA)));
    await seed(RINA, { status: 'approved' });
    await assertFails(deleteDoc(doc(db(RINA), 'volunteerApplications', RINA)));
  });
  test('the owner cannot edit it after sending', async () => {
    await seed(); await assertFails(setDoc(doc(db(RINA), 'volunteerApplications', RINA), APP({ note: 'changed' })));
  });
});
