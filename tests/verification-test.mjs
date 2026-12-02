// P3: how sure are we about a place (js/admin/verification.js), checked on the rule AND on the real data files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { verificationOf, OFFICIAL_URL } from '../src/js/admin/verification.js';
import { PROBLEMS } from '../src/js/admin/reports.js';

const dir = new URL('../src/data/places/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.json'));

test('an OpenStreetMap place is NEVER verified, even with a link, a date or a number', () => {
  const osm = { source: 'osm', lat: 1, lon: 2, source_url: 'https://www.openstreetmap.org/node/1', checked_on: '2026-11-13', phones: ['01711000000'] };
  const v = verificationOf(osm);
  assert.equal(v.state, 'unverified');
  assert.equal(v.checkedOn, '', 'a copy date is not a check date');
  assert.equal(v.copiedOn, '2026-11-13');
  assert.equal(v.sourceName, 'OpenStreetMap');
  for (const fake of [{ ...osm, source_url: 'https://x.gov.bd/a' }, { ...osm, verified: true }, { ...osm, source: 'OSM-official' }]) assert.notEqual(verificationOf(fake).state, 'verified');
});
test('official + an official page link = verified; the date shows only when recorded', () => {
  const p = { source: 'official', source_url: 'https://dpe.gov.bd/page' };
  assert.deepEqual([verificationOf(p).state, verificationOf(p).checkedOn], ['verified', '']);
  assert.equal(verificationOf({ ...p, source_last_updated: '2026-05-01' }).checkedOn, '2026-05-01');
  assert.equal(verificationOf({ ...p, source_last_updated: 'yesterday' }).checkedOn, '', 'a date that is not a date is not shown');
  assert.equal(verificationOf({ source: 'official', source_url: 'https://acc.org.bd/x' }).state, 'verified');
});
test('official without an official link is "source unavailable", never verified', () => {
  for (const url of ['', 'http://x.gov.bd/a', 'https://evilgov.bd/a', 'https://x.gov.bd.evil.com/a', 'https://example.com/gov.bd']) {
    assert.equal(verificationOf({ source: 'official', source_url: url }).state, 'source-unavailable', url);
  }
  assert.ok(!OFFICIAL_URL.test('https://notgov.bd/') && OFFICIAL_URL.test('https://www.dghs.gov.bd/'));
});
test('nothing to use = unavailable; a missing record is unavailable, not a crash', () => {
  assert.equal(verificationOf({ source: 'osm' }).state, 'unavailable');
  assert.equal(verificationOf(null).state, 'unavailable');
  assert.equal(verificationOf(undefined).state, 'unavailable');
});
test('real data: every place has a state; no OpenStreetMap place is verified; every verified one has an official link', () => {
  const count = { verified: 0, unverified: 0, 'source-unavailable': 0, unavailable: 0 };
  for (const f of files) {
    const d = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
    for (const p of d.places || []) {
      const v = verificationOf(p);
      count[v.state]++;
      if (p.source === 'osm') assert.notEqual(v.state, 'verified', `${f} ${p.id}`);
      if (v.state === 'verified') assert.ok(OFFICIAL_URL.test(v.sourceUrl), `${f} ${p.id}`);
    }
  }
  console.log('place states in src/data/places:', JSON.stringify(count));
  assert.ok(count.unverified > 0);
});
test('reports: wrong location and closed can be reported; reporting cannot verify anything', () => {
  assert.ok(PROBLEMS.includes('wrong_location') && PROBLEMS.includes('closed'));
  assert.ok(!PROBLEMS.some((x) => /verif/i.test(x)), 'no report kind can mean "verified"');
});
