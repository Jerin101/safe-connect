// Sign-in role rule: the option the person picks must be the account's real role (docs/ROLES.md).
// Run: node --test tests/auth-role-test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { roleAllowed, ROLES } from '../src/js/account/role-check.js';

const lang = (l) => JSON.parse(readFileSync(new URL(`../src/js/lang/${l}.json`, import.meta.url), 'utf8'));

test('the right option for each real role is allowed', () => {
  for (const r of ROLES) assert.equal(roleAllowed(r, r), true, r);
});

test('the only other allowed mix: an unapproved driver (a normal user) on the Driver option', () => {
  assert.equal(roleAllowed('driver', 'user'), true);
});

test('every other mix is refused (12 of 16 combinations minus the exception)', () => {
  const refused = [];
  for (const pick of ROLES) for (const role of ROLES) if (!roleAllowed(pick, role)) refused.push(`${pick}<-${role}`);
  assert.deepEqual(refused.sort(), [
    'admin<-driver', 'admin<-user', 'admin<-volunteer',
    'driver<-admin', 'driver<-volunteer',
    'user<-admin', 'user<-driver', 'user<-volunteer',
    'volunteer<-admin', 'volunteer<-driver', 'volunteer<-user',
  ].sort());
});

test('an admin, a driver or a volunteer can never sign in on the General user option', () => {
  for (const role of ['admin', 'driver', 'volunteer']) assert.equal(roleAllowed('user', role), false, role);
});

test('nobody can sign in on the Admin or Volunteer option without that role (even a normal user)', () => {
  for (const pick of ['admin', 'volunteer']) for (const role of ROLES) assert.equal(roleAllowed(pick, role), role === pick, `${pick}<-${role}`);
});

test('the error text exists in both languages and names the real role and the tried role', () => {
  for (const l of ['en', 'bn']) {
    const a = lang(l).auth;
    assert.match(a.err.roleMismatch, /\{is\}/, `${l}: {is}`);
    assert.match(a.err.roleMismatch, /\{tried\}/, `${l}: {tried}`);
    for (const r of ROLES) assert.ok(a.roles[r] && a.roles[r].name, `${l}: a name for ${r}`);
  }
});

test('the module is saved for offline use', () => {
  assert.match(readFileSync(new URL('../src/service-worker.js', import.meta.url), 'utf8'), /'js\/account\/role-check\.js'/);
});
