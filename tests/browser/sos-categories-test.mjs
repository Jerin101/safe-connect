// Browser test for the Emergency Help page (#/sos): choose a kind of help, see ONLY that help, go back.
// It drives a real Chrome (playwright-core; no browser is downloaded: it uses the installed Chrome, or CHROME_PATH).
//   node tests/browser/sos-categories-test.mjs                                   -> serves src/ locally
//   BASE_URL=https://jerin101.github.io/safe-connect/ node tests/browser/sos-categories-test.mjs   -> the live site
//   SHOTS=<folder> saves screenshots. The offline test needs the service worker (localhost or https).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src');
const national = JSON.parse(fs.readFileSync(path.join(root, 'data', 'national_hotlines.json'), 'utf8')).records;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
// which saved helpline categories belong to which kind (must match js/sos/soscats.js)
const KIND = {
  police: ['police', 'tourist_police'], medical: ['health'], fire: ['fire'], women: ['women_children'],
  disaster: ['disaster', 'coast_river'], gov: ['information', 'legal', 'anti_corruption'],
};
const phonesOf = (cats) => national.filter((r) => cats.includes(r.category)).flatMap((r) => r.numbers).filter((n) => n !== '999');

let server = null;
let base = process.env.BASE_URL;
if (!base) {
  server = http.createServer((req, res) => {
    let f = path.join(root, decodeURIComponent(req.url.split('?')[0]));
    if (f.endsWith(path.sep) || !path.extname(f)) f = path.join(f, 'index.html');
    if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://localhost:${server.address().port}/`;
}
if (!base.endsWith('/')) base += '/';
const shots = process.env.SHOTS;
if (shots) fs.mkdirSync(shots, { recursive: true });
const browser = await chromium.launch({
  channel: process.env.CHROME_PATH ? undefined : 'chrome', executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'],
});
let failed = 0;
const results = [];
async function test(name, fn) {
  try { await fn(); results.push(`ok   ${name}`); } catch (e) { failed++; results.push(`FAIL ${name}\n     ${String(e.message).split('\n')[0]}`); }
}
async function open(lang = 'en', viewport = { width: 1100, height: 900 }) {
  const ctx = await browser.newContext({ viewport, serviceWorkers: 'allow', permissions: [] });
  await ctx.addInitScript((l) => { try { if (!localStorage.getItem('sc-lang')) localStorage.setItem('sc-lang', l); } catch { /* no storage */ } }, lang);
  const page = await ctx.newPage();
  await page.goto(`${base}#/sos`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#sosCats .sos-cat');
  return { ctx, page };
}
const tels = async (page) => { await page.waitForSelector('#sosCat a[href^="tel:"]', { timeout: 20000 }); return page.$$eval('#sosCat a[href^="tel:"]', (as) => as.map((a) => a.getAttribute('href').slice(4))); };
const shot = (page, name, full = false) => (shots ? page.screenshot({ path: path.join(shots, name), fullPage: full }) : null);

await test('list: six kinds, 999 call, kind view hidden', async () => {
  const { ctx, page } = await open();
  assert.equal(await page.locator('#sosCats .sos-cat').count(), 6);
  assert.ok(await page.locator('#sosCats').isVisible());
  assert.ok(await page.locator('a.sos-call[href="tel:999"]').isVisible());
  assert.ok(await page.locator('#sosCat').isHidden());
  await shot(page, 'list-desktop.png');
  await ctx.close();
});

for (const [kind, cats] of Object.entries(KIND)) {
  await test(`kind ${kind}: only its own numbers; 999 and SOS tools stay; back works`, async () => {
    const { ctx, page } = await open();
    await page.click(`#sosCats .sos-cat[data-cat="${kind}"]`);
    await page.waitForSelector('#sosCat h2');
    assert.match(page.url(), new RegExp(`#/sos/${kind}$`));
    assert.ok(await page.locator('#sosCat').isVisible());
    assert.ok(await page.locator('#sosCats').isHidden(), 'the list of kinds is hidden');
    assert.ok((await page.locator('#sitSteps').isHidden()) && (await page.locator('#peopleBox').isHidden()), 'other page parts hidden');
    const own = phonesOf(cats);
    const got = await tels(page);
    assert.ok(own.length > 0 && own.every((n) => got.includes(n)), `all ${kind} numbers shown: ${own}`);
    const other = Object.entries(KIND).filter(([k]) => k !== kind).flatMap(([, c]) => phonesOf(c)).filter((n) => !own.includes(n));
    assert.deepEqual(got.filter((n) => other.includes(n)), [], 'no number of another kind');
    assert.ok(await page.locator('#sosCat a[target="_blank"]').count() > 0, 'source links shown');
    // always reachable: 999, the danger message, the safety tools (siren, silent SOS, live share)
    assert.ok(await page.locator('a.sos-call[href="tel:999"]').isVisible());
    assert.ok(await page.locator('#bipodBtn').isVisible());
    assert.ok(await page.locator('#toolsBox').isVisible());
    if (kind === 'police') await shot(page, 'kind-police-desktop.png');
    await page.click('#sosCat .sos-cat-back');
    await page.waitForSelector('#sosCats .sos-cat');
    assert.match(page.url(), /#\/sos$/);
    assert.ok(await page.locator('#sosCat').isHidden());
    await ctx.close();
  });
}

await test('browser back/forward move between list and a kind; reload keeps the kind; page Back goes to the list', async () => {
  const { ctx, page } = await open();
  await page.click('#sosCats .sos-cat[data-cat="medical"]');
  await page.waitForSelector('#sosCat h2');
  await page.goBack();
  await page.waitForSelector('#sosCats .sos-cat');
  assert.ok(await page.locator('#sosCat').isHidden());
  await page.goForward();
  await page.waitForSelector('#sosCat h2');
  assert.ok(await page.locator('#sosCats').isHidden());
  await page.reload();
  await page.waitForSelector('#sosCat h2');
  assert.match(page.url(), /#\/sos\/medical$/);
  await page.click('#sosBack');
  await page.waitForSelector('#sosCats .sos-cat');
  assert.match(page.url(), /#\/sos$/);
  await ctx.close();
});

await test('an unknown kind in the address falls back to the list', async () => {
  const { ctx, page } = await open();
  await page.goto(`${base}#/sos/nonsense`);
  await page.waitForSelector('#sosCats .sos-cat');
  assert.match(page.url(), /#\/sos$/);
  assert.ok(await page.locator('#sosCat').isHidden());
  await ctx.close();
});

await test('choosing a kind does not reset the SOS message', async () => {
  const { ctx, page } = await open();
  await page.click('#msgBox summary');
  await page.fill('#sosMsg', 'TEST message kept');
  await page.click('#sosCats .sos-cat[data-cat="fire"]');
  await page.waitForSelector('#sosCat h2');
  await page.click('#sosCat .sos-cat-back');
  await page.waitForSelector('#sosCats .sos-cat');
  assert.equal(await page.inputValue('#sosMsg'), 'TEST message kept');
  await ctx.close();
});

await test('Bangla and English', async () => {
  const bn = await open('bn');
  assert.match(await bn.page.locator('#sosCats .sos-cat[data-cat="police"]').innerText(), /পুলিশ/);
  await bn.page.click('#sosCats .sos-cat[data-cat="women"]');
  await bn.page.waitForSelector('#sosCat h2');
  assert.match(await bn.page.locator('#sosCat h2').innerText(), /নারী/);
  await bn.ctx.close();
  const en = await open('en');
  assert.match(await en.page.locator('#sosCats .sos-cat[data-cat="women"]').innerText(), /Women and children/);
  await en.ctx.close();
});

await test('mobile 360px: list and a kind fit the width', async () => {
  const { ctx, page } = await open('en', { width: 360, height: 740 });
  await shot(page, 'list-mobile.png', true);
  await page.click('#sosCats .sos-cat[data-cat="disaster"]');
  await page.waitForSelector('#sosCat h2');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, 'no sideways scroll');
  await shot(page, 'kind-disaster-mobile.png', true);
  await ctx.close();
});

await test('offline: after one visit a kind still shows its numbers with no internet', async () => {
  const { ctx, page } = await open();
  await page.evaluate(() => navigator.serviceWorker && navigator.serviceWorker.ready);
  await page.waitForFunction(async () => (await caches.keys()).length > 0, null, { timeout: 30000 });
  await page.waitForTimeout(4000);   // let the cache finish filling
  await ctx.setOffline(true);
  await page.goto(`${base}#/sos/medical`);
  await page.reload();
  await page.waitForSelector('#sosCat h2', { timeout: 15000 });
  const got = await tels(page);
  assert.ok(phonesOf(['health']).every((n) => got.includes(n)), 'health numbers shown offline');
  assert.ok(await page.locator('a.sos-call[href="tel:999"]').isVisible());
  await ctx.close();
});

await browser.close();
server?.close();
console.log(results.join('\n'));
console.log(failed ? `\n${failed} FAILED` : `\nall ${results.length} passed`);
process.exit(failed ? 1 : 0);
