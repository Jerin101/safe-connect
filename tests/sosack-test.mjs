// P2: the pure parts of SOS acknowledgement (js/sos/sosack.js): ids, links, names and the honest status lines.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACK_ID, ackLink, parseAck, newAckId, nameOk, statusRows } from '../src/js/sos/sosack.js';
import { buildSms } from '../src/js/sos/help-message.js';

const ENALL = JSON.parse(readFileSync(new URL('../src/js/lang/en.json', import.meta.url), 'utf8'));
const BNALL = JSON.parse(readFileSync(new URL('../src/js/lang/bn.json', import.meta.url), 'utf8'));
const EN = ENALL.page, BN = BNALL.page;
const fmt = (t) => `T${t}`;

test('ids are long and random; links and addresses only for a valid id', () => {
  const a = newAckId(), b = newAckId();
  assert.ok(ACK_ID.test(a) && a.length === 24 && a !== b);
  assert.equal(parseAck(`#/ack/${a}`), a);
  assert.equal(parseAck('#/ack/short'), null);
  assert.equal(parseAck('#/ack/' + a + '/x'), null);
  assert.equal(ackLink('bad'), '');
  assert.equal(ackLink(a), `https://jerin101.github.io/safe-connect/#/ack/${a}`);
});
test('the SMS gets the confirm line only when a link is given; no link, no line', () => {
  const texts = { urgent: 'URGENT', call999: 'Call 999', noLoc: 'no loc', link: 'L {l}', ack: 'Confirm: {l}' };
  assert.ok(!buildSms({ texts, situation: 'x' }).includes('Confirm'));
  assert.ok(buildSms({ texts, situation: 'x', ackLink: 'https://a/#/ack/q' }).includes('Confirm: https://a/#/ack/q'));
});
test('names: 1 to 30 characters, no phone-number-like digits', () => {
  assert.ok(nameOk('Rina') && nameOk('মা') && nameOk('Mom 2'));
  assert.ok(!nameOk('') && !nameOk('   ') && !nameOk('x'.repeat(31)) && !nameOk('call 01711000000') && !nameOk('০১৭১১০০০০০০০'));
});
test('status lines never claim delivery or seen; "saved" only when saved; "opened" is not "sent"', () => {
  for (const [L, X] of [['en', EN.ack], ['bn', BN.ack]]) {
    const none = statusRows({ record: null, opened: 0, acks: [] }, X, fmt);
    assert.equal(none[0].level, 'wait', `${L}: not saved yet is not done`);
    assert.ok(none.every((r) => r.level !== 'done'), `${L}: nothing is done before the server says so`);
    assert.equal(none[2].level, 'unknown', `${L}: delivered/seen is unknown`);
    const opened = statusRows({ record: { state: 'submitted', savedAt: 5 }, opened: 6, acks: [] }, X, fmt);
    assert.equal(opened[0].level, 'done');
    assert.equal(opened[1].level, 'wait', `${L}: opening the messages app is not proof of sending`);
    assert.ok(!opened.some((r) => r.level === 'done' && /Confirmed|নিশ্চিত করেছেন/.test(r.text)), `${L}: no confirmation yet`);
    const got = statusRows({ record: { state: 'submitted', savedAt: 5 }, opened: 6, acks: [{ name: 'Mom', at: 7 }] }, X, fmt);
    assert.equal(got[3].level, 'done');
    for (const st of ['queued', 'waiting', 'retrying', 'failed', 'attention']) {
      const q = statusRows({ record: { state: st, queuedAt: 3, reason: 'signin' }, opened: 0, acks: [{ name: 'X', at: 1 }] }, X, fmt);
      assert.ok(q.every((r) => r.level !== 'done'), `${L}: ${st} is never shown as saved or confirmed`);
      assert.ok(!q.some((r) => /Confirmed by|নিশ্চিত করেছেন/.test(r.text)), `${L}: ${st} shows no confirmations`);
    }
    assert.ok(got[3].text.includes('Mom') && got[3].text.includes('T7'));
  }
  assert.ok(!/delivered\.|was delivered|has seen it/i.test(JSON.stringify(EN.ack.s)), 'English text makes no delivery claim');
});
test('both languages have the same ack keys', () => {
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, `${p}${k}.`) : [`${p}${k}`])).sort();
  assert.deepEqual(keys(EN.ack), keys(BN.ack));
  assert.ok(ENALL.ui.bipod.sms.ack.includes('{l}') && BNALL.ui.bipod.sms.ack.includes('{l}'));
});
