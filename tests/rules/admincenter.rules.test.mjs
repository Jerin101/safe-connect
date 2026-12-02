// Security-rule tests for the admin service-requests center (issue #374): the exact queries js/account/firebase.js sends
// (adminCounts, adminRides). Only an admin may count or list across people; everybody else is refused.
// Same emulator and fake "demo-" project as the other rules tests. Run: npm run test:rules
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, test } from 'node:test';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc, collection, query, where, orderBy, limit, startAfter, getDocs, getCountFromServer } from 'firebase/firestore';
import { COUNT_SPECS } from '../../src/js/admin/admincenter.js';

const ADMIN = 'admin-uid', RINA = 'rina-uid', KARIM = 'karim-uid';
let env;
const db = (uid) => (uid ? env.authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true }) : env.unauthenticatedContext()).firestore();

before(async () => { env = await initializeTestEnvironment({ projectId: 'demo-safeconnect-admincenter', firestore: { rules: readFileSync('firestore.rules', 'utf8') } }); });
after(async () => { await env.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const f = ctx.firestore(), t = (n) => new Date(Date.now() - n * 60000);
    await setDoc(doc(f, 'admins', ADMIN), { since: new Date() });
    await setDoc(doc(f, 'users', RINA), { name: 'Rina', role: 'user', email: 'rina@example.com', createdAt: t(9) });
    await setDoc(doc(f, 'users', KARIM), { name: 'Karim', role: 'user', email: 'karim@example.com', createdAt: t(8) });
    await setDoc(doc(f, 'providers', KARIM), { name: 'Karim', type: 'cng', district: 'noakhali', vehicle: 'x', approved: true, createdAt: t(7), updatedAt: t(7) });
    await setDoc(doc(f, 'providers', 'waiting'), { name: 'W', type: 'cng', district: 'noakhali', vehicle: 'x', approved: false, createdAt: t(6), updatedAt: t(6) });
    await setDoc(doc(f, 'providers', 'no'), { name: 'N', type: 'cng', district: 'noakhali', vehicle: 'x', approved: false, rejected: true, createdAt: t(5), updatedAt: t(5) });
    await setDoc(doc(f, 'rides', 'r1'), { riderUid: RINA, type: 'cng', district: 'noakhali', status: 'requested', createdAt: t(4), updatedAt: t(4) });
    await setDoc(doc(f, 'rides', 'r2'), { riderUid: RINA, type: 'cng', district: 'feni', status: 'paid', createdAt: t(3), updatedAt: t(3) });
    await setDoc(doc(f, 'rides', 'r3'), { riderUid: KARIM, type: 'bike', district: 'noakhali', status: 'cancelled', createdAt: t(2), updatedAt: t(2) });
    await setDoc(doc(f, 'reports', 'p1'), { uid: RINA, status: 'open', createdAt: t(1) });
  });
});
const count = (f, [name, ...filters]) => getCountFromServer(query(collection(f, name), ...filters.map(([a, op, v]) => where(a, op, v))));

describe('admin counts (adminCounts)', () => {
  test('an admin can run every count the overview asks for', async () => {
    for (const spec of Object.values(COUNT_SPECS)) await assertSucceeds(count(db(ADMIN), spec));
  });
  test('the counts are the real numbers', async () => {
    const n = async (k) => (await count(db(ADMIN), COUNT_SPECS[k])).data().count;
    const eq = { users: 2, providersApproved: 1, providersNotApproved: 2, providersRejected: 1, ridesRequested: 1, ridesActive: 0, ridesCompleted: 1, ridesCancelled: 1, reportsOpen: 1 };
    for (const [k, v] of Object.entries(eq)) if ((await n(k)) !== v) throw new Error(`${k}: ${await n(k)} instead of ${v}`);
  });
  test('a normal user cannot count other people', async () => {
    for (const k of ['users', 'ridesRequested', 'providersApproved', 'reportsOpen']) await assertFails(count(db(RINA), COUNT_SPECS[k]));
  });
  test('a guest cannot count', async () => { await assertFails(count(db(null), COUNT_SPECS.users)); });
});

describe('admin service-request list (adminRides)', () => {
  const list = (f, ...parts) => getDocs(query(collection(f, 'rides'), ...parts, orderBy('createdAt', 'desc'), limit(50)));
  test('an admin can list all, by status, by district, with a date range and a cursor', async () => {
    const a = db(ADMIN);
    await assertSucceeds(list(a));
    await assertSucceeds(list(a, where('status', '==', 'paid')));
    await assertSucceeds(list(a, where('district', '==', 'noakhali')));
    await assertSucceeds(list(a, where('createdAt', '>=', new Date(Date.now() - 3600000)), where('createdAt', '<', new Date())));
    await assertSucceeds(getDocs(query(collection(a, 'rides'), orderBy('createdAt', 'desc'), startAfter(new Date()), limit(50))));
  });
  test('the status filter returns only that status', async () => {
    const snap = await list(db(ADMIN), where('status', '==', 'paid'));
    if (snap.size !== 1 || snap.docs[0].id !== 'r2') throw new Error(`got ${snap.size}`);
  });
  test('a normal user cannot list everybody\'s rides', async () => {
    await assertFails(list(db(RINA)));
    await assertFails(list(db(RINA), where('status', '==', 'paid')));
  });
  test('a rider can still list only their own rides', async () => {
    await assertSucceeds(getDocs(query(collection(db(RINA), 'rides'), where('riderUid', '==', RINA), limit(50))));
    await assertFails(getDocs(query(collection(db(RINA), 'rides'), where('riderUid', '==', KARIM), limit(50))));
  });
  test('a guest cannot list rides', async () => { await assertFails(list(db(null))); });
});

describe('audit log paging (listAudit with a cursor)', () => {
  test('an admin can page the audit log; a normal user cannot read it', async () => {
    await assertSucceeds(getDocs(query(collection(db(ADMIN), 'audit'), orderBy('at', 'desc'), startAfter(new Date()), limit(100))));
    await assertFails(getDocs(query(collection(db(RINA), 'audit'), orderBy('at', 'desc'), limit(100))));
  });
});
