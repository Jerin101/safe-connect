// Unit tests for src/js/account/activity.js (issue #372). Run: node tests/activity-test.mjs   It must end with ALL OK.
import { buildActivity, countOpen } from '../src/js/account/activity.js';

let failed = 0;
const check = (name, ok, info = '') => { if (!ok) failed += 1; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`); };
const NOW = 1_000_000;

check('empty input gives an empty list', buildActivity().length === 0 && buildActivity({}).length === 0);

const rides = [
  { id: 'a', status: 'requested', createdAt: 100, updatedAt: 100, providerName: 'Secret', type: 'cng' },
  { id: 'b', status: 'completed', createdAt: 50, updatedAt: 300, providerName: 'Karim', fare: 120, type: 'cng' },
  { id: 'c', status: 'paid', createdAt: 40, updatedAt: 200, providerName: 'Rahim', fare: 80, payStatus: 'paid' },
  { id: 'd', status: 'cancelled', createdAt: 30, updatedAt: 60, cancelledBy: 'rider' },
];
const rows = buildActivity({ rides, now: NOW, max: 10 });
check('newest server change first', rows.map((r) => r.id).join() === 'b,c,a,d', rows.map((r) => r.id).join());
check('no provider is shown before the request is accepted', rows.find((r) => r.id === 'a').provider === '');
check('provider and fare shown only after completion', rows.find((r) => r.id === 'b').provider === 'Karim' && rows.find((r) => r.id === 'b').fare === 120);
check('no fare on a request that is not completed', buildActivity({ rides: [{ id: 'x', status: 'on_trip', fare: 99 }] })[0].fare === null);
check('a bad fare value is ignored', buildActivity({ rides: [{ id: 'x', status: 'completed', fare: 'free' }] })[0].fare === null);
check('cancelled keeps who cancelled', rows.find((r) => r.id === 'd').cancelledBy === 'rider');
check('unknown ride status falls back to requested, never to paid', buildActivity({ rides: [{ id: 'x', status: 'hacked' }] })[0].status === 'requested');
check('server rows are not marked local', rows.every((r) => r.local === false && r.phoneTime === false));

const q = [{ id: 'q1', kind: 'report', queuedAt: 500 }, { id: 'q2', kind: 'bogus', queuedAt: 600 }];
const mixed = buildActivity({ rides, reports: [{ id: 'r1', status: 'review', createdAt: 900 }], queue: q, now: NOW, max: 10 });
check('queued items are local, saved on the phone, status "queued"', mixed[0].id === 'q1' && mixed[0].local && mixed[0].phoneTime && mixed[0].status === 'queued');
check('unknown queue kinds are dropped', !mixed.some((r) => r.id === 'q2'));
check('a report keeps its own status', mixed.find((r) => r.id === 'r1').status === 'review');

check('an active live share is shown first', buildActivity({ share: { active: true, id: 's', expiresAt: NOW + 5000, lastSent: NOW - 1000 }, rides, now: NOW })[0].kind === 'share');
check('an ended live share is not shown', !buildActivity({ share: { active: true, expiresAt: NOW - 1 }, now: NOW }).some((r) => r.kind === 'share'));
check('a share that is not active is not shown', !buildActivity({ share: { active: false }, now: NOW }).some((r) => r.kind === 'share'));
check('a stale share says stale', buildActivity({ share: { active: true, stale: true, expiresAt: NOW + 5000 }, now: NOW })[0].status === 'stale');

check('max limits the list', buildActivity({ rides, now: NOW, max: 2 }).length === 2);
check('max 0 gives nothing', buildActivity({ rides, max: 0 }).length === 0);

const c = countOpen({ rides, reports: [{ status: 'open' }, { status: 'review' }, { status: 'fixed' }] });
check('open counts', c.rides === 1 && c.reports === 2, JSON.stringify(c));

console.log(failed ? `\n${failed} failed` : '\nALL OK');
process.exit(failed ? 1 : 0);
