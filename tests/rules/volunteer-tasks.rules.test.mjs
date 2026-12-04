// Security-rule tests for volunteer tasks (use cases 17 View Task and 18 Update Task): volunteerTasks/{taskId} and its audit entries.
// Same emulator and fake "demo-" project as the other rules tests. Run: npm run test:rules
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, test } from 'node:test';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, collection, query, where, limit, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp } from 'firebase/firestore';

const ADMIN = 'admin-uid', RINA = 'rina-uid', KARIM = 'karim-uid', SAM = 'sam-uid';   // RINA and KARIM are volunteers, SAM is a normal user
let env;
const db = (uid, verified = true) => (uid ? env.authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: verified }) : env.unauthenticatedContext()).firestore();
before(async () => { env = await initializeTestEnvironment({ projectId: 'demo-safeconnect-tasks', firestore: { rules: readFileSync('firestore.rules', 'utf8') } }); });
after(async () => { await env.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const f = c.firestore();
    await setDoc(doc(f, 'admins', ADMIN), { since: new Date() });
    for (const [uid, role] of [[RINA, 'volunteer'], [KARIM, 'volunteer'], [SAM, 'user']]) await setDoc(doc(f, 'users', uid), { name: uid, role });
  });
});
const TASK = (extra = {}) => ({ title: 'Check the shelter', details: 'Count the beds and tell the admin', district: 'noakhali', upazila: 'সুবর্ণচর', assignedTo: 'any', status: 'open', createdBy: ADMIN, ...extra });
// Exactly what js/account/firebase.js createVolunteerTask writes: the audit entry and the task in one batch.
async function create(f, id, extra = {}, { actor = ADMIN, action = 'TASK_CREATED' } = {}) {
  const b = writeBatch(f), a = doc(collection(f, 'audit'));
  b.set(a, { actorUid: actor, action, entity: 'volunteerTasks', entityId: id, at: serverTimestamp() });
  b.set(doc(f, 'volunteerTasks', id), { ...TASK(extra), createdAt: serverTimestamp(), updatedAt: serverTimestamp(), lastAuditId: a.id });
  await b.commit();
}
const seed = (id, extra = {}) => env.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), 'volunteerTasks', id), { ...TASK(extra), createdAt: new Date(), updatedAt: new Date() }); });
const move = (f, id, status, extra = {}) => updateDoc(doc(f, 'volunteerTasks', id), { status, updatedAt: serverTimestamp(), ...extra });
async function cancel(f, id, from, { actor = ADMIN } = {}) {
  const b = writeBatch(f), a = doc(collection(f, 'audit'));
  b.set(a, { actorUid: actor, action: 'TASK_CANCELLED', entity: 'volunteerTasks', entityId: id, meta: { from, to: 'cancelled' }, at: serverTimestamp() });
  b.update(doc(f, 'volunteerTasks', id), { status: 'cancelled', updatedAt: serverTimestamp(), lastAuditId: a.id });
  await b.commit();
}

describe('creating a task', () => {
  test('an admin can, for any volunteer or for one volunteer', async () => {
    await assertSucceeds(create(db(ADMIN), 't1'));
    await assertSucceeds(create(db(ADMIN), 't2', { assignedTo: RINA }));
  });
  test('nobody else can: a volunteer, a normal user, a guest', async () => {
    await assertFails(create(db(RINA), 't1', {}, { actor: RINA }));
    await assertFails(create(db(SAM), 't1', {}, { actor: SAM }));
    await assertFails(create(db(null), 't1'));
  });
  test('it needs its audit entry in the same batch', async () => {
    await assertFails(setDoc(doc(db(ADMIN), 'volunteerTasks', 't1'), { ...TASK(), createdAt: serverTimestamp(), updatedAt: serverTimestamp(), lastAuditId: 'nope' }));
    await assertFails(create(db(ADMIN), 't1', {}, { action: 'TASK_CANCELLED' }));
  });
  test('it cannot be assigned to somebody who is not a volunteer, or to nobody', async () => {
    await assertFails(create(db(ADMIN), 't1', { assignedTo: SAM }));
    await assertFails(create(db(ADMIN), 't1', { assignedTo: 'ghost-uid' }));
    await assertFails(create(db(ADMIN), 't1', { assignedTo: '' }));
  });
  test('it must start open, with a real title, and with no phone number or extra field', async () => {
    await assertFails(create(db(ADMIN), 't1', { status: 'done' }));
    await assertFails(create(db(ADMIN), 't1', { title: 'ab' }));
    await assertFails(create(db(ADMIN), 't1', { details: 'call 01712345678' }));
    await assertFails(create(db(ADMIN), 't1', { upazila: '01712345678' }));
    await assertFails(create(db(ADMIN), 't1', { homeAddress: 'House 4' }));
  });
});

describe('viewing tasks (use case 17)', () => {
  beforeEach(async () => { await seed('any1'); await seed('rina1', { assignedTo: RINA }); });
  test('a volunteer sees the tasks for them and for any volunteer', async () => {
    await assertSucceeds(getDoc(doc(db(RINA), 'volunteerTasks', 'any1')));
    await assertSucceeds(getDoc(doc(db(RINA), 'volunteerTasks', 'rina1')));
    const q = await assertSucceeds(getDocs(query(collection(db(RINA), 'volunteerTasks'), where('assignedTo', 'in', [RINA, 'any']), limit(50))));
    if (q.size !== 2) throw new Error(`expected 2 tasks, got ${q.size}`);
  });
  test('a volunteer does not see a task meant for another volunteer', async () => { await assertFails(getDoc(doc(db(KARIM), 'volunteerTasks', 'rina1'))); });
  test('a normal user, an unverified volunteer and a guest see nothing', async () => {
    await assertFails(getDoc(doc(db(SAM), 'volunteerTasks', 'any1')));
    await assertFails(getDoc(doc(db(RINA, false), 'volunteerTasks', 'any1')));
    await assertFails(getDoc(doc(db(null), 'volunteerTasks', 'any1')));
  });
  test('an admin sees every task', async () => { await assertSucceeds(getDoc(doc(db(ADMIN), 'volunteerTasks', 'rina1'))); });
});

describe('updating a task (use case 18)', () => {
  test('taking an "any" task makes it theirs; another volunteer then loses it', async () => {
    await seed('t1');
    await assertSucceeds(move(db(RINA), 't1', 'accepted', { assignedTo: RINA }));
    await assertFails(move(db(KARIM), 't1', 'accepted', { assignedTo: KARIM }));
  });
  test('accept, start, then finish, with a short note', async () => {
    await seed('t1', { assignedTo: RINA });
    await assertSucceeds(move(db(RINA), 't1', 'accepted', { assignedTo: RINA }));
    await assertSucceeds(move(db(RINA), 't1', 'in_progress', { assignedTo: RINA, note: 'On my way' }));
    await assertSucceeds(move(db(RINA), 't1', 'done', { assignedTo: RINA, note: 'Done, 12 beds' }));
  });
  test('the status cannot skip a step or go back', async () => {
    await seed('t1', { assignedTo: RINA });
    await assertFails(move(db(RINA), 't1', 'done', { assignedTo: RINA }));
    await seed('t2', { assignedTo: RINA, status: 'done' });
    await assertFails(move(db(RINA), 't2', 'open', { assignedTo: RINA }));
    await assertFails(move(db(RINA), 't2', 'accepted', { assignedTo: RINA }));
  });
  test('a volunteer changes only the status and the note, never the title or the person', async () => {
    await seed('t1', { assignedTo: RINA });
    await assertFails(updateDoc(doc(db(RINA), 'volunteerTasks', 't1'), { status: 'accepted', title: 'Other', updatedAt: serverTimestamp() }));
    await assertFails(move(db(RINA), 't1', 'accepted', { assignedTo: KARIM }));
  });
  test('no phone number in the note, and not longer than 200 letters', async () => {
    await seed('t1', { assignedTo: RINA });
    await assertFails(move(db(RINA), 't1', 'accepted', { assignedTo: RINA, note: 'ring 01712345678' }));
    await assertFails(move(db(RINA), 't1', 'accepted', { assignedTo: RINA, note: 'x'.repeat(201) }));
  });
  test('a normal user, an unverified volunteer and a guest cannot update', async () => {
    await seed('t1');
    await assertFails(move(db(SAM), 't1', 'accepted', { assignedTo: SAM }));
    await assertFails(move(db(RINA, false), 't1', 'accepted', { assignedTo: RINA }));
    await assertFails(move(db(null), 't1', 'accepted'));
  });
});

describe('cancelling and deleting', () => {
  test('an admin cancels an unfinished task, with an audit entry', async () => {
    await seed('t1');
    await assertSucceeds(cancel(db(ADMIN), 't1', 'open'));
  });
  test('a finished or already cancelled task cannot be cancelled', async () => {
    await seed('t1', { status: 'done' });
    await assertFails(cancel(db(ADMIN), 't1', 'done'));
  });
  test('a volunteer cannot cancel', async () => {
    await seed('t1', { assignedTo: RINA });
    await assertFails(cancel(db(RINA), 't1', 'open', { actor: RINA }));
  });
  test('nobody deletes a task', async () => {
    await seed('t1');
    await assertFails(deleteDoc(doc(db(ADMIN), 'volunteerTasks', 't1')));
    await assertFails(deleteDoc(doc(db(RINA), 'volunteerTasks', 't1')));
  });
});
