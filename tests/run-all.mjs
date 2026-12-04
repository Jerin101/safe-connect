// One command for every automatic test.
//   npm test                 fast tests: data checks and tests that need no browser (about 1-2 minutes)
//   npm run test:browser     tests that drive Chrome or Edge on the real pages (the runner starts the local server itself)
//   npm run test:all         both
// Needs: Node 18+ and Python 3 on the path. The browser tests also need Chrome or Edge (set CHROME=<path> if it is not found).
// The Firebase emulator tests stay separate: npm run test:rules, npm run test:dashboards, npm run test:signed-in.
// Add a test: put its file name in one of the lists below.
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mode = process.argv[2] || 'fast';
if (!['fast', 'browser', 'all'].includes(mode)) { console.error('Use: fast | browser | all'); process.exit(2); }

// Find a working Python 3: 'python' on Windows, 'python3' elsewhere, and the 'py' launcher as a last try
// (on some Windows setups only 'py' is on the path; the Microsoft Store 'python' stub does not run).
const PY = (process.platform === 'win32' ? ['python', 'py', 'python3'] : ['python3', 'python'])
  .find((c) => { const t = spawnSync(c, ['--version'], { encoding: 'utf8' }); return !t.error && t.status === 0 && /Python 3/.test(`${t.stdout}${t.stderr}`); }) || 'python';
const DATA = [
  ['data files are valid', PY, ['tools/validate_data.py', 'src/data']],
  ['places data rules', PY, ['-m', 'unittest', 'discover', '-s', 'tests/places_data']],
  ['master area list', PY, ['-m', 'unittest', 'discover', '-s', 'tests/master_areas']],
  ['polygons (python)', PY, ['-m', 'unittest', 'discover', '-s', 'tests/polygons']],
];
const PLAIN = ['activity', 'admincenter', 'areapoly', 'auth-role', 'category-words', 'community-confidence', 'driveralert', 'geo', 'help-message', 'jobhistory',
  'locate', 'location-estimate', 'offlinepack', 'owner', 'partial-load', 'polygons', 'pwa', 'reportqueue', 'siren', 'sos-live', 'sosack', 'sosqueue',
  'track', 'verification', 'verify', 'whereami'];
const PLAIN_EXTRA = ['design/contrast-test.mjs', 'locations/upazila-shapes-test.mjs'];
// These open Chrome or Edge on the site. width-sweep (a screenshot sweep) is left out on purpose.
const BROWSER = ['near', 'sos-layout', 'where', 'autoloc', 'family-map', 'provide', 'ride-request', 'ride-resume', 'routes'];

const jobs = [];
if (mode !== 'browser') {
  jobs.push(...DATA.map(([name, cmd, args]) => ({ name, cmd, args })));
  jobs.push({ name: 'main.js syntax', cmd: process.execPath, args: ['--check', 'src/js/main.js'] });
  jobs.push(...PLAIN.map((n) => ({ name: n, cmd: process.execPath, args: [`tests/${n}-test.mjs`] })));
  jobs.push(...PLAIN_EXTRA.map((f) => ({ name: f.replace(/-test\.mjs$/, ''), cmd: process.execPath, args: [`tests/${f}`] })));
}
if (mode !== 'fast') jobs.push(...BROWSER.map((n) => ({ name: `browser: ${n}`, cmd: process.execPath, args: [`tests/${n}-test.mjs`], browser: true })));

let server = null;
if (jobs.some((j) => j.browser)) {
  server = spawn(PY, ['-m', 'http.server', '8000', '-d', 'src'], { cwd: root, stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 1500));
}
const stop = () => { try { server && server.kill(); } catch { /* already gone */ } };
process.on('exit', stop);

let failed = 0;
for (const j of jobs) {
  const t = Date.now();
  const r = spawnSync(j.cmd, j.args, { cwd: root, encoding: 'utf8', timeout: 300000, maxBuffer: 64 * 1024 * 1024 });
  const out = `${r.stdout || ''}${r.stderr || ''}${r.error ? `Could not start "${j.cmd}": ${r.error.code || r.error.message}` : ''}`;
  // a test that prints FAIL lines or ends with a non-zero exit code is a failure
  const ok = r.status === 0 && !/^FAIL\b/m.test(out);
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${j.name}  (${Math.round((Date.now() - t) / 1000)}s)`);
  if (!ok) console.log(out.trim().split('\n').slice(-12).map((l) => `      ${l}`).join('\n'));
}
stop();
console.log(`\n${jobs.length - failed} of ${jobs.length} passed${failed ? `, ${failed} FAILED` : ' - ALL OK'}`);
process.exit(failed ? 1 : 0);
