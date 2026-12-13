// Area search accessibility (#445): combobox / listbox / option roles, arrow-key navigation, Enter, Escape, the spoken status line
// and the no-match fallback, in English and Bangla. Drives the Chrome (or Edge) already on this computer over the DevTools protocol; no packages.
// Run: python -m http.server 8000 -d src   (in the project folder, in another terminal)
//      node tests/search-a11y-test.mjs        It must end with ALL OK.   Options: BASE=http://127.0.0.1:8000/  CHROME="C:\path\to\chrome.exe"
// Nothing is sent anywhere; no account is used.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = process.env.BASE || 'http://127.0.0.1:8000/';
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(existsSync);
const PORT = 9400 + Math.floor(Math.random() * 100);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), 'sc-a11y-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
process.on('exit', () => { try { chrome.kill(); } catch {} try { rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); } catch {} });

let v = null;
for (let i = 0; i < 50 && !v; i++) { await wait(200); v = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json()).catch(() => null); }
const ws = new WebSocket(v.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const waiting = new Map(), errors = [];
ws.addEventListener('message', (m) => {
  const d = JSON.parse(m.data);
  if (waiting.has(d.id)) { waiting.get(d.id)(d.result || {}); waiting.delete(d.id); }
  if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description?.split('\n')[0] || d.params.exceptionDetails.text);
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.value;
async function waitFor(expr, ms = 15000) { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr)) return true; await wait(150); } return false; }
for (const m of ['Runtime.enable', 'Page.enable']) await send(m);
await send('Network.setBypassServiceWorker', { bypass: true });
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 1, mobile: true });

let failed = 0;
const check = (name, ok, info = '') => { if (!ok) failed += 1; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`); };
const KEYS = { ArrowDown: ['ArrowDown', 40], ArrowUp: ['ArrowUp', 38], Enter: ['Enter', 13], Escape: ['Escape', 27] };
async function key(k) {   // a real key press: the page's keydown handler runs as for a person typing
  const [code, vk] = KEYS[k];
  await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code, windowsVirtualKeyCode: vk });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk });
  await wait(200);
}
async function open(lang) {
  await send('Page.navigate', { url: `${BASE}index.html#/near` }); await wait(500);
  await ev(`localStorage.setItem('sc-lang', '${lang}'); true`);
  await send('Page.reload'); await waitFor(`!!document.querySelector('#areaInput')`); await wait(1200);
  await ev(`location.hash = '#/near'; true`); await wait(300);
  // the place data loads after the page: type a known word until it gives results (a slow network takes longer), then start clean
  const ready = await waitFor(`(() => { const i = document.getElementById('areaInput'); i.value = 'sonapur'; i.dispatchEvent(new Event('input', { bubbles: true })); return document.querySelectorAll('#suggest [role=option]').length > 0; })()`, 30000);
  if (!ready) check(`${lang}: the place data loaded`, false);
  await ev(`(() => { const i = document.getElementById('areaInput'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  errors.length = 0; await wait(200);
}
const typeText = async (text) => {   // the same events as typing: set the value, then an input event
  await ev(`(() => { const i = document.getElementById('areaInput'); i.focus(); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`); await wait(500);
};
const attr = (sel, a) => ev(`document.querySelector(${JSON.stringify(sel)}).getAttribute(${JSON.stringify(a)})`);
const count = (sel) => ev(`document.querySelectorAll(${JSON.stringify(sel)}).length`);

for (const [lang, word, nothing] of [['en', 'sonapur', 'xyzqq'], ['bn', 'সুবর্ণচর', 'xyzqq']]) {
  await open(lang);
  check(`${lang}: the input is a combobox, closed until there is something to show`,
    (await attr('#areaInput', 'role')) === 'combobox' && (await attr('#areaInput', 'aria-autocomplete')) === 'list' && (await attr('#areaInput', 'aria-controls')) === 'suggest'
    && (await attr('#areaInput', 'aria-expanded')) === 'false' && (await ev(`document.getElementById('suggest').hidden`)));
  await typeText(word);
  const n = await count('#suggest [role="option"]');
  check(`${lang}: results are a listbox of options and expanded is true`, (await attr('#suggest', 'role')) === 'listbox' && !!(await attr('#suggest', 'aria-label'))
    && (await attr('#areaInput', 'aria-expanded')) === 'true' && n >= 1, `${n} options`);
  check(`${lang}: no button inside the listbox; every option has a unique id; the list is not a live region`,
    (await count('#suggest button')) === 0 && (await ev(`new Set([...document.querySelectorAll('#suggest [role=option]')].map((e) => e.id)).size`)) === n
    && (await ev(`[...document.querySelectorAll('#suggest [role=option]')].every((e) => e.id)`)) && (await attr('#suggest', 'aria-live')) === null);
  const say = (await ev(`document.getElementById('suggestStatus').textContent`)) || '';
  check(`${lang}: the status line says how many were found`, say.trim().length > 5 && (lang === 'en' ? /\d/.test(say) : /[০-৯]/.test(say)), say.trim().slice(0, 60));
  await key('ArrowDown');
  check(`${lang}: Arrow Down makes the first option active; the focus stays in the input`, (await attr('#areaInput', 'aria-activedescendant')) === 'sg-0'
    && (await attr('#sg-0', 'aria-selected')) === 'true' && (await ev(`document.activeElement.id`)) === 'areaInput');
  await key('ArrowUp');
  check(`${lang}: Arrow Up from the first wraps to the last, and only one option is selected`, (await attr('#areaInput', 'aria-activedescendant')) === `sg-${n - 1}`
    && (await count('#suggest [aria-selected="true"]')) === 1);
  await key('Escape');
  check(`${lang}: Escape closes the list and keeps the text`, (await ev(`document.getElementById('suggest').hidden`)) && (await attr('#areaInput', 'aria-expanded')) === 'false'
    && (await attr('#areaInput', 'aria-activedescendant')) === null && (await ev(`document.getElementById('areaInput').value`)) === word);
  await key('Escape');
  check(`${lang}: a second Escape clears the text`, (await ev(`document.getElementById('areaInput').value`)) === '');
  await typeText(word);
  await key('Enter');
  check(`${lang}: Enter with no active option does nothing`, (await ev(`location.hash`)).startsWith('#/near'));
  await key('ArrowDown'); await key('Enter');
  check(`${lang}: Enter opens the active option`, await waitFor(`location.hash.startsWith('#/area/')`, 8000), await ev(`location.hash`));
  await open(lang);
  await typeText(nothing);
  check(`${lang}: no match - an ordinary list of helpers (not a listbox), 999 inside, and it says so`,
    (await attr('#suggest', 'role')) === null && (await attr('#areaInput', 'aria-expanded')) === 'false' && (await count('#suggest [role="option"]')) === 0
    && (await count('#suggest a[href="tel:999"]')) >= 1 && (await count('#suggest button')) >= 1 && ((await ev(`document.getElementById('suggestStatus').textContent`)) || '').trim().length > 5);
  await key('ArrowDown');
  check(`${lang}: Arrow Down with nothing to move through changes nothing and throws no error`, (await attr('#areaInput', 'aria-activedescendant')) === null && errors.length === 0, errors[0] || '');
}
// #448: typing before the place data has loaded must not throw, and the text already typed is searched when the data arrives.
{
  const paused = []; let holding = true;
  const hold = (m) => {   // hold the data files back, let every other request through at once
    const d = JSON.parse(m.data); if (d.method !== 'Fetch.requestPaused') return;
    if (holding && /\/data\/[^?]*\.json/.test(d.params.request.url)) paused.push(d.params.requestId); else send('Fetch.continueRequest', { requestId: d.params.requestId });
  };
  ws.addEventListener('message', hold);
  await send('Page.navigate', { url: `${BASE}index.html#/near` });
  // let the first load finish (a slow network takes seconds), or the hold below races with it (#453)
  await waitFor(`document.readyState === 'complete' && !!document.querySelector('#areaInput')`, 30000); await wait(3000);
  await ev(`localStorage.setItem('sc-lang', 'en'); true`);
  await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true });   // every request really goes out, so it can be held
  await send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
  await send('Page.reload'); await waitFor(`!!document.querySelector('#areaInput')`); await wait(1500);
  // on a slow network the page asks for its data some seconds after it starts: wait for the first held file, then type (#458)
  for (let i = 0; i < 300 && paused.length === 0; i++) await wait(100);
  errors.length = 0;
  await typeText('sonapur');
  check('#448: the data files were held back (test set-up)', paused.length > 0, `${paused.length} files held`);
  check('#448: typing while the data is still loading throws no error', errors.length === 0, errors[0] || 'no error');
  holding = false;   // files asked for after the first ones go straight through
  for (const requestId of paused.splice(0)) send('Fetch.continueRequest', { requestId });
  const late = await waitFor(`document.querySelectorAll('#suggest [role=option]').length > 0`, 30000);
  check('#448: when the data arrives the text already typed is searched (no extra keystroke)', late);
  await send('Fetch.disable'); await send('Network.setCacheDisabled', { cacheDisabled: false }); ws.removeEventListener('message', hold);
}
await open('en');
await typeText('sonapur'); await key('ArrowDown');
await ev(`(() => { const i = document.getElementById('areaInput'); i.value += 'a'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`); await wait(400);
check('typing again resets the active option', (await attr('#areaInput', 'aria-activedescendant')) === null);
await typeText('');
check('clearing the text closes the list', (await ev(`document.getElementById('suggest').hidden`)) && (await attr('#areaInput', 'aria-expanded')) === 'false');
await typeText('sonapur'); await key('ArrowDown');
check('the active option has a visible outline', (await ev(`getComputedStyle(document.getElementById('sg-0')).boxShadow`)) !== 'none');
check('999 stays in the header', await ev(`!!document.querySelector('header a[href="tel:999"]')`));
check('no script error during the whole run', errors.length === 0, errors[0] || '');

console.log(failed ? `\n${failed} FAILED` : '\nALL OK');
process.exit(failed ? 1 : 0);
