// The Emergency Help page (#/sos) with the six kinds of help (P0, #374; js/sos/soscats.js): the list of kinds, one kind at a time with
// only its own official numbers (each with its source), the nearby-place tiles of that kind, one 999 action with its source, folded
// sections (mouse and keyboard), no sideways scroll at 360 px, the saved-copy (offline pack) fallback when the data files do not load,
// the real offline mode, and "More safety tools" opening by itself when a live share needs to be seen.
// Drives the Chrome (or Edge) already on this computer over the DevTools protocol; no packages. Nothing is sent anywhere:
// the live share is a made-up record in localStorage and is never stopped or started against a server.
// Run: python -m http.server 8000 -d src   (in another terminal)
//      node tests/sos-layout-test.mjs      It must end with ALL OK.
// Options: BASE=http://127.0.0.1:8000/  CHROME="C:\path\to\chrome.exe"
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = process.env.BASE || 'http://127.0.0.1:8000/';
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(existsSync);
const PORT = 9500 + Math.floor(Math.random() * 100);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), 'sc-layout-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => { try { chrome.kill(); } catch {} try { rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); } catch {} });

const EN = JSON.parse(readFileSync(new URL('../src/js/lang/en.json', import.meta.url), 'utf8')).page.emergency;
const BN = JSON.parse(readFileSync(new URL('../src/js/lang/bn.json', import.meta.url), 'utf8')).page.emergency;
const NATIONAL = (await fetch(`${BASE}data/national_hotlines.json`).then((r) => r.json())).records;
const REC999 = NATIONAL.find((r) => r.id === 'national-emergency-999');
const REC109 = NATIONAL.find((r) => r.id === 'women-children-violence-109');

let v = null;
for (let i = 0; i < 50 && !v; i++) { await wait(200); v = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json()).catch(() => null); }
const ws = new WebSocket(v.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const waiting = new Map(); let errors = [];
ws.addEventListener('message', (m) => {
  const d = JSON.parse(m.data);
  if (waiting.has(d.id)) { waiting.get(d.id)(d.result || {}); waiting.delete(d.id); }
  if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description?.split('\n')[0] || d.params.exceptionDetails.text);
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.value;
async function waitFor(expr, ms = 8000) { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr)) return true; await wait(100); } return false; }
await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
await send('Network.setBypassServiceWorker', { bypass: true });
await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });

let failed = 0;
const check = (name, ok, info = '') => { if (!ok) failed += 1; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`); };
async function open(hash) { await send('Page.navigate', { url: `${BASE}index.html${hash}` }); await wait(600); }
async function reload() { await send('Page.reload'); await wait(600); }
async function key(k, code, vk, text) {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, text });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk });
  await wait(250);
}
const noSideways = `document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('#sos *')].every((e) => e.getBoundingClientRect().right <= innerWidth + 1 || getComputedStyle(e).position === 'fixed')`;
const gov = (url) => { try { const u = new URL(url); return u.protocol === 'https:' && (u.hostname === 'gov.bd' || u.hostname.endsWith('.gov.bd')); } catch { return false; } };

// ---------- 1. online, both languages: Hatiya (official numbers), one 999, six kinds, one kind at a time, folds, steps ----------
const KINDS = ['police', 'medical', 'fire', 'women', 'disaster', 'gov'];
const NEAR = { police: ['police'], medical: ['hospital', 'pharmacy'], fire: ['police'], women: [], disaster: ['shelter'], gov: [] };
const openKind = async (k) => { await open(`#/sos/${k}`); await waitFor(`!!document.querySelector('#sosCat h2')`, 15000); await waitFor(`document.querySelectorAll('#sosCat .near-row').length > 0 || !!document.querySelector('#sosCat .muted')`, 20000); };
await open('#/sos');
await ev(`localStorage.setItem('sc-near-area', JSON.stringify({ district: 'Noakhali', upazila: 'Hatiya' })); true`);
check('data: the 999 record has an official gov.bd source', gov(REC999?.source_url), REC999?.source_url);
check('data: the women and children record is 109', JSON.stringify(REC109?.numbers) === '["109"]', JSON.stringify(REC109?.numbers));
for (const [lang, L] of [['bn', BN], ['en', EN]]) {
  await ev(`localStorage.setItem('sc-lang', '${lang}'); true`); await reload();
  await waitFor(`document.querySelectorAll('#sosCats .sos-cat').length === 6`, 20000);
  // the 999 block and its source link are drawn when the data files arrive: wait for them, or the check below races the page
  await waitFor(`!!document.querySelector('#sosCall a[href="tel:999"]') && !!document.querySelector('#sosCall .sos-call-src')`, 20000);
  check(`${lang}: the list shows the six kinds of help, named from the language file`, await ev(`[...document.querySelectorAll('#sosCats .sos-cat')].map((a) => a.dataset.cat).join() === ${JSON.stringify(KINDS.join())} && ${JSON.stringify(KINDS.map((k) => L.cats.list[k].name))}.every((n, i) => document.querySelectorAll('#sosCats .sos-cat')[i].textContent.includes(n))`));
  check(`${lang}: on the list, the one-kind view is hidden and the numbers of every kind are NOT all shown`, await ev(`document.getElementById('sosCat').hidden && document.querySelectorAll('#sos a[href^="tel:"]:not([href="tel:999"])').length === 0`));
  check(`${lang}: exactly one main tel:999 on the page`, (await ev(`document.querySelectorAll('#sos a[href="tel:999"]').length`)) === 1 && (await ev(`document.querySelector('#sosCall a')?.getAttribute('href')`)) === 'tel:999');
  check(`${lang}: the 999 source link is the official page from the data`, await ev(`document.querySelector('#sosCall .sos-call-src')?.href === ${JSON.stringify(REC999.source_url)}`));
  const steps = await ev(`[...document.querySelectorAll('#sitSteps li')].map((x) => x.textContent)`);
  check(`${lang}: "in danger" shows exactly its two steps, and neither tells you to call 999 again`, JSON.stringify(steps) === JSON.stringify(L.steps.danger.do) && steps.length === 2 && steps.every((x) => !/999|৯৯৯/.test(x)), JSON.stringify(steps));
  check(`${lang}: the tools heading and the kinds heading are the agreed wording`, await ev(`document.getElementById('toolsTitle').textContent === ${JSON.stringify(L.tools)} && document.getElementById('sosCatsTitle').textContent === ${JSON.stringify(L.cats.title)}`));
  check(`${lang}: no sideways scroll at 360 px (list)`, await ev(noSideways));
  check(`${lang}: message and safety tools are folded by default`, await ev(`!document.getElementById('msgBox').open && !document.getElementById('toolsBox').open`));
  let total = 0, allSourced = true;
  for (const k of KINDS) {
    await openKind(k);
    const rows = await ev(`document.querySelector('#sosCat .rows') ? document.querySelectorAll('#sosCat .rows')[0].querySelectorAll('.near-row').length : 0`); total += rows;   // the first list = the national helplines; the area's own contacts come after it
    check(`${lang}: kind ${k}: only its own view is shown (list hidden), titled from the language file`, await ev(`!document.getElementById('sosCat').hidden && document.getElementById('sosCats').offsetParent === null && document.getElementById('sosCatTitle').textContent === ${JSON.stringify(L.cats.list[k].name)}`));
    check(`${lang}: kind ${k}: no tel:999 inside it (999 is the one big button), 999 and the danger message stay on the page`, await ev(`!document.querySelector('#sosCat a[href="tel:999"]') && !!document.querySelector('#sosCall a[href="tel:999"]') && !!document.getElementById('bipodBtn') && !!document.getElementById('toolsBox')`));
    allSourced = allSourced && await ev(`[...document.querySelectorAll('#sosCat .near-row')].every((r) => r.querySelector('a[href^="https://"]'))`);
    for (const c of NEAR[k]) {
      check(`${lang}: kind ${k}: the ${c} tile is there and opens the nearby search for ${c}`, await ev(`!!document.querySelector('#sosCat [data-cat="${c}"]')`) && await ev(`(document.querySelector('#sosCat [data-cat="${c}"]').click(), true)`) && await waitFor(`location.hash.includes('c/${c}') && !document.getElementById('main').hidden`, 8000), await ev('location.hash'));
      await openKind(k);
    }
    check(`${lang}: kind ${k}: no sideways scroll at 360 px`, await ev(noSideways));
  }
  check(`${lang}: the six kinds hold the 18 helplines between them (999 is the one big button), each with an official https source`, total === 18 && allSourced, `rows ${total}`);
  await openKind('women');
  check(`${lang}: women and children kind calls tel:109 and the child helpline`, await ev(`!!document.querySelector('#sosCat a[href="tel:109"]') && !!document.querySelector('#sosCat a[href="tel:1098"]')`));
  await openKind('police');
  check(`${lang}: police kind shows the area's own official police numbers for Hatiya, with a source each`, await waitFor(`document.querySelectorAll('#sosCat h3').length > 2 && [...document.querySelectorAll('#sosCat h3')].some((h) => h.textContent.startsWith(${JSON.stringify(L.cats.area)}))`, 15000) && await ev(`[...document.querySelectorAll('#sosCat .near-row')].every((r) => r.querySelector('a[href^="https://"]'))`));
  await open('#/sos'); await waitFor(`document.querySelectorAll('#sosCats .sos-cat').length === 6`, 15000);
}
// keyboard on the folds: focus the summary, Enter opens, Space closes
for (const [box, name] of [['toolsBox', 'safety tools'], ['msgBox', 'message']]) {
  const focus = await ev(`(() => { const s = document.querySelector('#${box} > summary'); s.focus(); return document.activeElement === s; })()`);
  await key('Enter', 'Enter', 13, '\r');
  const afterEnter = await ev(`document.getElementById('${box}').open`);
  await key(' ', 'Space', 32, ' ');
  const afterSpace = await ev(`document.getElementById('${box}').open`);
  check(`keyboard: the ${name} summary takes focus, Enter opens it and Space closes it`, focus && afterEnter === true && afterSpace === false, `focus ${focus}, Enter ${afterEnter}, Space ${afterSpace}`);
}
await ev(`document.getElementById('toolsBox').open = true; true`);
check('safety tools open: live share, siren, silent SOS and the readiness check are all there', await ev(`!!document.querySelector('#sosLiveShare button') && !!document.querySelector('#sosExtras .siren-btn') && document.querySelectorAll('#sosExtras button').length >= 2 && document.querySelectorAll('#sosReady li').length === 2`));
check('the message box still holds the SOS text, and the textarea has a name', await ev(`document.getElementById('sosMsg').value.length > 10 && document.getElementById('sosMsg').getAttribute('aria-labelledby') === 'msgTitle' && document.getElementById('msgTitle').textContent.length > 2`));
check('JavaScript: no errors while online', errors.length === 0, errors.slice(0, 3).join(' | '));

// ---------- 2. live share: shown without a click when it is running, recovered after a reload, or fails to start ----------
errors = [];
await ev(`localStorage.setItem('sc-lang', 'en'); localStorage.removeItem('sc-live'); true`); await reload();
await waitFor(`!!document.querySelector('#sosLiveShare button')`, 15000);
check('no live share: safety tools stay folded and no "on" badge', await ev(`!document.getElementById('toolsBox').open && document.getElementById('toolsState').hidden`));
await ev(`document.getElementById('toolsBox').open = false; true`);
const fakeId = 'AbCdEfGhIjKlMnOpQrStUvWxYz012345';
await ev(`localStorage.setItem('sc-live', JSON.stringify({ id: '${fakeId}', uid: 'test-user', expiresAt: Date.now() + 3600000 })); true`);
await reload(); await waitFor(`!!document.querySelector('#sosLiveShare')`, 15000);
check('a share found after a reload: safety tools open by themselves with a Stop button', await waitFor(`document.getElementById('toolsBox').open && !!document.querySelector('#sosLiveShare .btn.red') && !document.getElementById('sosLiveShare').hidden`, 15000));
check('the folded heading shows only "on", never the link or the id', await ev(`(() => { const b = document.getElementById('toolsState'); return !b.hidden && b.textContent === ${JSON.stringify(EN.sosLive.on)} && !b.textContent.includes('${fakeId}'); })()`));
await ev(`document.getElementById('toolsBox').open = false; true`); await wait(11000);   // the share repaints every 10 s: a person who folded it is left alone
check('a person who folds it again is not forced open on the next repaint, and the badge stays', await ev(`!document.getElementById('toolsBox').open && !document.getElementById('toolsState').hidden`));
await ev(`localStorage.removeItem('sc-live'); true`);
await reload(); await waitFor(`!!document.querySelector('#sosLiveShare button')`, 15000);
await ev(`document.getElementById('toolsBox').open = false; true`);
await waitFor(`!!document.querySelector('#sosLiveShare button.violet')`, 15000);
await ev(`document.querySelector('#sosLiveShare button.violet').click(); true`);   // no sign-in on this test profile: the start fails with a message
check('a start that fails opens the tools and shows the reason', await waitFor(`document.getElementById('toolsBox').open && document.querySelector('#sosLiveShare [role="status"]')?.textContent.length > 5`, 25000));
await ev(`localStorage.removeItem('sc-live'); true`);
check('JavaScript: no errors with a live share', errors.length === 0, errors.slice(0, 3).join(' | '));

// ---------- 3. saved copy only: the data files do not load, the offline pack is on the phone ----------
errors = [];
await ev(`localStorage.setItem('sc-lang', 'bn'); true`); await reload();
check('the saved copy (offline pack) is written while online', await waitFor(`(async () => { const p = await (await import('./js/core/offlinepack.js')).loadPack(); return !!p && p.national.length > 10; })()`, 25000));
await send('Network.setBlockedURLs', { urls: ['*/data/*.json'] });
await reload();
check('saved copy only: the page still draws, with the one big 999', await waitFor(`document.querySelector('#sosCall a')?.getAttribute('href') === 'tel:999' && document.querySelectorAll('#sos a[href="tel:999"]').length === 1`, 20000));
check('saved copy only: the official 999 source link is there (from the saved copy)', await waitFor(`document.querySelector('#sosCall .sos-call-src')?.href === ${JSON.stringify(REC999.source_url)}`, 15000));
check('saved copy only: the six kinds are still on the list', await waitFor(`document.querySelectorAll('#sosCats .sos-cat').length === 6`, 15000));
await open('#/sos/women');
check('saved copy only: the women and children kind still calls tel:109 (from the saved copy), with a "saved copy" note and a source', await waitFor(`!!document.querySelector('#sosCat a[href="tel:109"]') && document.querySelectorAll('#sosCat .near-row a[href^="https://"]').length >= 2 && !!document.querySelector('#sosCat .small.muted') && /[0-9০-৯]/.test(document.querySelector('#sosCat .small.muted').textContent)`, 20000));
let savedTotal = 0;
for (const k of KINDS) {
  await open(`#/sos/${k}`); await waitFor(`!!document.querySelector('#sosCat h2')`, 15000); await wait(1200);
  savedTotal += await ev(`document.querySelectorAll('#sosCat .near-row').length`);
}
check('saved copy only: the six kinds hold the 18 helplines from the saved copy', savedTotal === 18, `rows ${savedTotal}`);
await open('#/sos/police'); await wait(1200);
check('saved copy only: a kind never says "choose an area" for missing data, and never shows 999 inside it', await ev(`!document.querySelector('#sosCat button.btn:not(.sos-cat-back)') && !document.querySelector('#sosCat a[href="tel:999"]')`));
check('saved copy only: the pack note and its remove button are on the list page', await (async () => { await open('#/sos'); return waitFor(`document.querySelector('#sosPack button.linkbtn') !== null`, 15000); })());
check('saved copy only: no sideways scroll at 360 px', await ev(noSideways));
await send('Network.setBlockedURLs', { urls: [] });

// ---------- 4. real offline mode: the service worker has cached the page and its files ----------
await send('Network.setBypassServiceWorker', { bypass: false });
await open('#/sos');
check('the service worker takes control and fills its cache', await waitFor(`navigator.serviceWorker.controller !== null`, 20000) || (await reload(), await waitFor(`navigator.serviceWorker.controller !== null`, 20000)));
await wait(8000);
await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
await reload();
check('OFFLINE: the page draws with the one big 999, its source and the six kinds', await waitFor(`document.querySelectorAll('#sos a[href="tel:999"]').length === 1 && !!document.querySelector('#sosCall .sos-call-src') && document.querySelectorAll('#sosCats .sos-cat').length === 6`, 20000));
check('OFFLINE: no sideways scroll at 360 px', await ev(noSideways));
await open('#/sos/medical');
check('OFFLINE: a kind shows its official numbers with a source and its nearby tiles', await waitFor(`!!document.querySelector('#sosCat a[href="tel:16263"]') && !!document.querySelector('#sosCat .near-row a[href^="https://"]') && document.querySelectorAll('#sosCat .cat-tile').length >= 2`, 15000));
check('OFFLINE: a tile opens its category page', await ev(`(document.querySelector('#sosCat [data-cat="hospital"]').click(), true)`) && await waitFor(`location.hash.includes('c/hospital') && document.getElementById('main').innerText.length > 20`, 10000));
await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
check('JavaScript: no errors with the saved copy and offline', errors.length === 0, errors.slice(0, 3).join(' | '));

console.log(failed ? `\n${failed} failed` : '\nALL OK');
process.exit(failed ? 1 : 0);
