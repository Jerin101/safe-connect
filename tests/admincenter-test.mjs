// Unit tests for src/js/admin/admincenter.js (issue #374). Run: node tests/admincenter-test.mjs   It must end with ALL OK.
import { dayStart, serverFilter, filterRides, rideView, loadedCounts, nextCursor, pendingProviders, COUNT_SPECS } from '../src/js/admin/admincenter.js';

let failed = 0;
const check = (name, ok, info = '') => { if (!ok) failed += 1; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`); };

check('a real date', dayStart('2026-11-30') === new Date(2026, 10, 30).getTime());
check('not a date', dayStart('2026-02-31') === null && dayStart('30/11/2026') === null && dayStart('') === null && dayStart(null) === null);

check('no filters -> nothing on the server', JSON.stringify(serverFilter({})) === '{}' && JSON.stringify(serverFilter()) === '{}');
check('status goes to the server', serverFilter({ status: 'paid' }).status === 'paid');
check('status wins over district (index limit)', serverFilter({ status: 'paid', district: 'noakhali' }).district === undefined);
check('district alone goes to the server', serverFilter({ district: 'noakhali' }).district === 'noakhali');
check('a bad status or district is dropped', serverFilter({ status: 'hacked' }).status === undefined && serverFilter({ district: 'No akhali!' }).district === undefined);
const r = serverFilter({ from: '2026-11-01', to: '2026-11-30' });
check('the end day is included', r.from === new Date(2026, 10, 1).getTime() && r.to === new Date(2026, 10, 30).getTime() + 86400000);
check('a bad date gives an error', serverFilter({ from: 'x' }).error === 'from' && serverFilter({ to: 'x' }).error === 'to');
check('a backwards range gives an error', serverFilter({ from: '2026-12-02', to: '2026-12-01' }).error === 'range');
check('the same day is a valid range', !serverFilter({ from: '2026-12-01', to: '2026-12-01' }).error);

const rows = [
  { id: 'AbC1', status: 'paid', type: 'cng', district: 'noakhali' },
  { id: 'xyz2', status: 'paid', type: 'bike', district: 'feni' },
  { id: 'abc3', status: 'cancelled', type: 'cng', district: 'feni' },
  null,
];
check('type filter', filterRides(rows, { type: 'cng' }).length === 2);
check('district filter on the page', filterRides(rows, { district: 'feni' }).length === 2);
check('reference filter ignores case', filterRides(rows, { ref: 'ABC' }).map((x) => x.id).join() === 'AbC1,abc3');
check('filters combine', filterRides(rows, { type: 'cng', district: 'feni' }).length === 1);
check('empty and null input', filterRides().length === 0 && filterRides(null).length === 0);

const v = rideView({ id: 'a', status: 'on_trip', type: 'cng', district: 'noakhali', fare: 99, riderUid: 'SECRET', riderName: 'SECRET', pickup: { label: 'Bazar', lat: 1, lon: 2 }, providerName: 'Karim', createdAt: 5 });
check('no rider data in a row', !JSON.stringify(v).includes('SECRET') && !('pickup' in v) && !('lat' in v));
check('no fare before completion', v.fare === null && rideView({ status: 'completed', fare: 50 }).fare === 50 && rideView({ status: 'completed', fare: 'x' }).fare === null);
check('an unknown status is not shown as paid', rideView({ status: 'hacked' }).status === 'requested');
check('cancelled keeps who cancelled', rideView({ status: 'cancelled', cancelledBy: 'rider' }).cancelledBy === 'rider');

const lc = loadedCounts([{ status: 'paid' }, { status: 'paid' }, { status: 'cancelled' }, { status: 'bogus' }, null]);
check('counts of the loaded rows', lc.paid === 2 && lc.cancelled === 1 && lc.requested === 0 && Object.values(lc).reduce((a, b) => a + b, 0) === 3);

const full = Array.from({ length: 50 }, (_, i) => ({ createdAt: 1000 - i }));
check('a full page has a next cursor', nextCursor(full) === 951);
check('a short page has none', nextCursor(full.slice(0, 10)) === null && nextCursor([]) === null && nextCursor() === null);
check('a last row without time has none', nextCursor(Array.from({ length: 50 }, () => ({}))) === null);

check('pending = not approved - rejected', pendingProviders({ providersNotApproved: 7, providersRejected: 3 }) === 4);
check('pending is null when a count is missing', pendingProviders({ providersNotApproved: 7, providersRejected: null }) === null && pendingProviders() === null);
check('pending is never negative', pendingProviders({ providersNotApproved: 1, providersRejected: 5 }) === 0);
check('every count spec names a collection', Object.values(COUNT_SPECS).every((x) => typeof x[0] === 'string'));

console.log(failed ? `\n${failed} failed` : '\nALL OK');
process.exit(failed ? 1 : 0);
