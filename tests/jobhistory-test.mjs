// Unit tests for src/js/ride/jobhistory.js (issue #373). Run: node tests/jobhistory-test.mjs   It must end with ALL OK.
import { buildJobHistory, paidTotals } from '../src/js/ride/jobhistory.js';

let failed = 0;
const check = (name, ok, info = '') => { if (!ok) failed += 1; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`); };

check('empty and bad input give nothing', buildJobHistory().rows.length === 0 && buildJobHistory(null).rows.length === 0 && buildJobHistory([null, {}]).rows.length === 0);

const rides = [
  { id: 'live', status: 'on_trip', createdAt: 900, updatedAt: 900 },
  { id: 'a', status: 'paid', paidAt: 500, endedAt: 400, fare: 120, billOk: true, rating: 5, type: 'cng', pickup: { label: 'Bazar', lat: 1, lon: 2 }, riderUid: 'secret', riderName: 'Secret' },
  { id: 'b', status: 'completed', endedAt: 700, fare: 80, billOk: false, type: 'cng' },
  { id: 'c', status: 'cancelled', updatedAt: 300, cancelledBy: 'rider', fare: 999 },
  { id: 'd', status: 'paid', paidAt: 100, fare: 'free', rating: 9 },
];
const h = buildJobHistory(rides);
check('live jobs are not in the history', !h.rows.some((r) => r.id === 'live'));
check('newest first', h.rows.map((r) => r.id).join() === 'b,a,c,d', h.rows.map((r) => r.id).join());
check('no rider identity or position leaks', h.rows.every((r) => !('riderUid' in r) && !('riderName' in r) && !('pickup' in r) && !('lat' in r)));
check('place is only the label', h.rows.find((r) => r.id === 'a').place === 'Bazar');
check('a cancelled job has no fare, and shows who cancelled', h.rows.find((r) => r.id === 'c').fare === null && h.rows.find((r) => r.id === 'c').cancelledBy === 'rider');
check('a bad fare is ignored', h.rows.find((r) => r.id === 'd').fare === null);
check('a bad rating is ignored', h.rows.find((r) => r.id === 'd').rating === null && h.rows.find((r) => r.id === 'a').rating === 5);
check('bill answer is kept as true / false / null', h.rows.find((r) => r.id === 'a').billOk === true && h.rows.find((r) => r.id === 'b').billOk === false && h.rows.find((r) => r.id === 'c').billOk === null);
check('max limits the rows but total is the whole count', buildJobHistory(rides, { max: 2 }).rows.length === 2 && buildJobHistory(rides, { max: 2 }).total === 4);

const t = paidTotals(rides);
check('totals count only paid jobs with real fares', t.n === 2 && t.sum === 120, JSON.stringify(t));
check('totals since a time', paidTotals(rides, 400).n === 1 && paidTotals(rides, 400).sum === 120);
check('totals of nothing', paidTotals().n === 0 && paidTotals().sum === 0);

console.log(failed ? `\n${failed} failed` : '\nALL OK');
process.exit(failed ? 1 : 0);
