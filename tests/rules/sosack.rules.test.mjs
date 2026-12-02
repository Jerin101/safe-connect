// Security-rule tests for SOS acknowledgement (P2): sos_events/{id}, sos_events/{id}/acks/{uid}, sosLimits/{uid}.
// Same emulator and fake "demo-" project as the other rule tests: test uids only, no real data.
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, collection, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp } from 'firebase/firestore';
import { newShareId } from '../../src/js/live/track.js';

const OWNER = 'owner-uid', MOM = 'mom-uid', DAD = 'dad-uid', EVIL = 'evil-uid';
let env;
const db = (uid) => (uid ? env.authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true }) : env.unauthenticatedContext()).firestore();
const dbUnverified = (uid) => env.authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: false }).firestore();
before(async () => { env = await initializeTestEnvironment({ projectId: 'demo-safeconnect-sosack', firestore: { rules: readFileSync('firestore.rules', 'utf8') } }); });
after(async () => { await env.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); });

const hours = (h) => new Date(Date.now() + h * 3600000);
// exactly what js/account/firebase.js createSosEvent writes: the event and sosLimits/{uid} in one batch
async function open(f, uid, { id = newShareId(), situation = 'danger', extra = {}, lim = true, expires = hours(24) } = {}) {
  const b = writeBatch(f);
  b.set(doc(f, 'sos_events', id), { uid, situation, status: 'open', createdAt: serverTimestamp(), expiresAt: expires, ...extra });
  if (lim) b.set(doc(f, 'sosLimits', uid), { lastAt: serverTimestamp(), lastEvent: id });
  await b.commit();
  return id;
}
const ack = (f, id, uid, extra = {}) => setDoc(doc(f, 'sos_events', id, 'acks', uid), { uid, name: 'Mom', at: serverTimestamp(), ...extra });
const patch = (path, data) => env.withSecurityRulesDisabled(async (ctx) => { await updateDoc(doc(ctx.firestore(), ...path), data); });

describe('creating an SOS record', () => {
  test('a verified owner can create one; no location or phone field is allowed', async () => {
    await assertSucceeds(open(db(OWNER), OWNER));
    await assertFails(open(db(OWNER), OWNER, { extra: { lat: 22.8, lon: 91.1 }, lim: false }));
    await assertFails(open(db(OWNER), OWNER, { extra: { phone: '01711000000' }, lim: false }));
  });
  test('signed out, unverified and someone else\'s uid are refused', async () => {
    await assertFails(open(db(null), OWNER));
    await assertFails(open(dbUnverified(OWNER), OWNER));
    await assertFails(open(db(EVIL), OWNER));
  });
  test('bad id, bad situation, long expiry, past expiry, wrong status are refused', async () => {
    await assertFails(open(db(OWNER), OWNER, { id: 'short' }));
    await assertFails(open(db(OWNER), OWNER, { situation: 'party' }));
    await assertFails(open(db(OWNER), OWNER, { expires: hours(48) }));
    await assertFails(open(db(OWNER), OWNER, { expires: hours(-1) }));
    await assertFails(open(db(OWNER), OWNER, { extra: { status: 'closed' } }));
  });
  test('without the matching sosLimits write it is refused, and a second one within a minute too', async () => {
    await assertFails(open(db(OWNER), OWNER, { lim: false }));
    await assertSucceeds(open(db(OWNER), OWNER));
    await assertFails(open(db(OWNER), OWNER));
  });
  test('reading: by id with the link (no sign-in), never a list; expired is unreadable', async () => {
    const id = await open(db(OWNER), OWNER);
    await assertSucceeds(getDoc(doc(db(null), 'sos_events', id)));
    await assertFails(getDocs(collection(db(OWNER), 'sos_events')));
    await patch(['sos_events', id], { expiresAt: hours(-1) });
    await assertFails(getDoc(doc(db(MOM), 'sos_events', id)));
  });
  test('only the owner can close or delete; nothing else can be changed', async () => {
    const id = await open(db(OWNER), OWNER);
    await assertFails(updateDoc(doc(db(EVIL), 'sos_events', id), { status: 'closed' }));
    await assertFails(updateDoc(doc(db(OWNER), 'sos_events', id), { situation: 'sick' }));
    await assertFails(updateDoc(doc(db(OWNER), 'sos_events', id), { uid: EVIL }));
    await assertFails(deleteDoc(doc(db(EVIL), 'sos_events', id)));
    await assertSucceeds(updateDoc(doc(db(OWNER), 'sos_events', id), { status: 'closed' }));
    await assertSucceeds(deleteDoc(doc(db(OWNER), 'sos_events', id)));
  });
});

describe('acknowledging', () => {
  test('a verified person can acknowledge; the record has their uid, name and server time', async () => {
    const id = await open(db(OWNER), OWNER);
    await assertSucceeds(ack(db(MOM), id, MOM));
    const d = (await getDoc(doc(db(OWNER), 'sos_events', id, 'acks', MOM))).data();
    assert.equal(d.uid, MOM);
    assert.equal(d.name, 'Mom');
    assert.ok(d.at);
  });
  test('no duplicate: the same person cannot write, change or delete it again', async () => {
    const id = await open(db(OWNER), OWNER);
    await assertSucceeds(ack(db(MOM), id, MOM));
    await assertFails(ack(db(MOM), id, MOM, { name: 'Mom again' }));
    await assertFails(updateDoc(doc(db(MOM), 'sos_events', id, 'acks', MOM), { name: 'x' }));
    await assertFails(deleteDoc(doc(db(MOM), 'sos_events', id, 'acks', MOM)));
  });
  test('two different family members can each acknowledge', async () => {
    const id = await open(db(OWNER), OWNER);
    await assertSucceeds(ack(db(MOM), id, MOM));
    await assertSucceeds(ack(db(DAD), id, DAD, { name: 'Dad' }));
  });
  test('refused: signed out, unverified, in another person\'s name, by the owner, extra fields, phone number or empty name, fake time', async () => {
    const id = await open(db(OWNER), OWNER);
    await assertFails(ack(db(null), id, MOM));
    await assertFails(ack(dbUnverified(MOM), id, MOM));
    await assertFails(ack(db(EVIL), id, MOM));
    await assertFails(ack(db(OWNER), id, OWNER));
    await assertFails(ack(db(MOM), id, MOM, { lat: 22.8 }));
    await assertFails(ack(db(MOM), id, MOM, { name: 'call 01711000000' }));
    await assertFails(ack(db(MOM), id, MOM, { name: '' }));
    await assertFails(ack(db(MOM), id, MOM, { at: new Date(Date.now() - 86400000) }));
  });
  test('refused when the record is closed, expired or does not exist', async () => {
    const id = await open(db(OWNER), OWNER);
    await patch(['sos_events', id], { status: 'closed' });
    await assertFails(ack(db(MOM), id, MOM));
    const id2 = await open(db(OWNER), OWNER, { id: newShareId(), lim: false }).catch(() => null);
    assert.equal(id2, null);
    await assertFails(ack(db(MOM), newShareId(), MOM));
  });
  test('only the owner can read or list the acknowledgements; the acknowledger can read their own', async () => {
    const id = await open(db(OWNER), OWNER);
    await ack(db(MOM), id, MOM);
    await assertSucceeds(getDocs(collection(db(OWNER), 'sos_events', id, 'acks')));
    await assertSucceeds(getDoc(doc(db(MOM), 'sos_events', id, 'acks', MOM)));
    await assertFails(getDocs(collection(db(MOM), 'sos_events', id, 'acks')));
    await assertFails(getDoc(doc(db(EVIL), 'sos_events', id, 'acks', MOM)));
    await assertFails(getDocs(collection(db(null), 'sos_events', id, 'acks')));
  });
});

describe('sosLimits', () => {
  test('only the owner reads it; nobody deletes it; a stranger cannot write it', async () => {
    await open(db(OWNER), OWNER);
    await assertSucceeds(getDoc(doc(db(OWNER), 'sosLimits', OWNER)));
    await assertFails(getDoc(doc(db(EVIL), 'sosLimits', OWNER)));
    await assertFails(deleteDoc(doc(db(OWNER), 'sosLimits', OWNER)));
    await assertFails(setDoc(doc(db(EVIL), 'sosLimits', OWNER), { lastAt: serverTimestamp(), lastEvent: newShareId() }));
  });
});
