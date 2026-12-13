// Area search accessibility (#445): combobox / listbox / option roles, arrow-key navigation, Enter, Escape, the spoken status line
// and the no-match fallback, in English and Bangla. Real Chrome through playwright-core against src/ (own local server).
//   node tests/search-a11y-test.mjs        It must end with ALL OK.  Nothing is sent anywhere; no account is used.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  let f = path.join(root, decodeURIComponent(req.url.split('?')[0]));
  if (f.endsWith(path.sep) || !path.extname(f)) f = path.join(f, 'index.html');
  if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch({ channel: process.env.CHROME_PATH ? undefined : 'chrome', executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] });
let failed = 0;
async function test(name, fn) { try { await fn(); console.log(`ok   ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${String(e.message).split('\n')[0]}`); } }

async function open(lang) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, serviceWorkers: 'block' });
  await ctx.addInitScript((l) => { localStorage.setItem('sc-lang', l); }, lang);
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(`${base}#/near`); await page.waitForSelector('#areaInput'); await page.waitForTimeout(1500);
  return { ctx, page, errs };
}
const attr = (page, sel, a) => page.locator(sel).getAttribute(a);
const type = async (page, text) => { await page.locator('#areaInput').fill(''); await page.locator('#areaInput').pressSequentially(text, { delay: 25 }); await page.waitForTimeout(500); };

for (const [lang, word, nothing] of [['en', 'sonapur', 'xyzqq'], ['bn', 'সুবর্ণচর', 'xyzqq']]) {
  await test(`${lang}: the input is a combobox and closed until there is something to show`, async () => {
    const { ctx, page } = await open(lang);
    assert.equal(await attr(page, '#areaInput', 'role'), 'combobox');
    assert.equal(await attr(page, '#areaInput', 'aria-autocomplete'), 'list');
    assert.equal(await attr(page, '#areaInput', 'aria-controls'), 'suggest');
    assert.equal(await attr(page, '#areaInput', 'aria-expanded'), 'false');
    assert.equal(await page.locator('#suggest').isHidden(), true);
    await ctx.close();
  });
  await test(`${lang}: results are a listbox of options; expanded is true; a status line is spoken`, async () => {
    const { ctx, page } = await open(lang);
    await type(page, word);
    assert.equal(await attr(page, '#suggest', 'role'), 'listbox');
    assert.ok(await attr(page, '#suggest', 'aria-label'));
    assert.equal(await attr(page, '#areaInput', 'aria-expanded'), 'true');
    const n = await page.locator('#suggest [role="option"]').count();
    assert.ok(n >= 1, 'no options');
    assert.equal(await page.locator('#suggest button').count(), 0, 'a button is still inside the listbox');
    const ids = await page.locator('#suggest [role="option"]').evaluateAll((l) => l.map((e) => e.id));
    assert.equal(new Set(ids).size, n); assert.ok(ids.every(Boolean), 'every option needs an id');
    assert.equal(await attr(page, '#suggest', 'aria-live'), null, 'the list itself must not be a live region');
    const say = (await page.locator('#suggestStatus').textContent()).trim();
    assert.ok(say.length > 5 && (lang === 'en' ? /\d/.test(say) : /[০-৯]/.test(say)), `status line: ${say}`);
    await ctx.close();
  });
  await test(`${lang}: arrow keys move the active option (wraps), the focus stays in the input`, async () => {
    const { ctx, page } = await open(lang);
    await type(page, word);
    const n = await page.locator('#suggest [role="option"]').count();
    await page.keyboard.press('ArrowDown');
    assert.equal(await attr(page, '#areaInput', 'aria-activedescendant'), 'sg-0');
    assert.equal(await attr(page, '#sg-0', 'aria-selected'), 'true');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'areaInput');
    await page.keyboard.press('ArrowUp');                                  // from the first, up wraps to the last
    assert.equal(await attr(page, '#areaInput', 'aria-activedescendant'), `sg-${n - 1}`);
    assert.equal(await page.locator('#suggest [aria-selected="true"]').count(), 1);
    await ctx.close();
  });
  await test(`${lang}: Enter opens the active option; Enter with none active does nothing`, async () => {
    const { ctx, page } = await open(lang);
    await type(page, word);
    await page.keyboard.press('Enter');
    assert.match(await page.evaluate(() => location.hash), /^#\/near/, 'Enter without an active option must not navigate');
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => location.hash.startsWith('#/area/'), null, { timeout: 8000 });
    await ctx.close();
  });
  await test(`${lang}: Escape closes the list (keeps the text), a second Escape clears it`, async () => {
    const { ctx, page } = await open(lang);
    await type(page, word);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#suggest').isHidden(), true);
    assert.equal(await attr(page, '#areaInput', 'aria-expanded'), 'false');
    assert.equal(await attr(page, '#areaInput', 'aria-activedescendant'), null);
    assert.equal(await page.locator('#areaInput').inputValue(), word);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#areaInput').inputValue(), '');
    await ctx.close();
  });
  await test(`${lang}: no match - the helpers stay an ordinary list reached with Tab; 999 is in it; says so`, async () => {
    const { ctx, page, errs } = await open(lang);
    await type(page, nothing);
    assert.equal(await attr(page, '#suggest', 'role'), null);
    assert.equal(await attr(page, '#areaInput', 'aria-expanded'), 'false');
    assert.equal(await page.locator('#suggest [role="option"]').count(), 0);
    assert.ok(await page.locator('#suggest a[href="tel:999"]').count() >= 1, 'no 999 link in the fallback');
    assert.ok(await page.locator('#suggest button').count() >= 1, 'the helper buttons are gone');
    assert.ok((await page.locator('#suggestStatus').textContent()).trim().length > 5);
    await page.keyboard.press('ArrowDown');                                // nothing to move through: no error, no active option
    assert.equal(await attr(page, '#areaInput', 'aria-activedescendant'), null);
    assert.deepEqual(errs, []);
    await ctx.close();
  });
}
await test('typing again resets the active option; clearing the text closes the list', async () => {
  const { ctx, page } = await open('en');
  await type(page, 'sonapur'); await page.keyboard.press('ArrowDown');
  await page.keyboard.type('a'); await page.waitForTimeout(400);
  assert.equal(await attr(page, '#areaInput', 'aria-activedescendant'), null);
  await page.locator('#areaInput').fill(''); await page.waitForTimeout(300);
  assert.equal(await page.locator('#suggest').isHidden(), true);
  assert.equal(await attr(page, '#areaInput', 'aria-expanded'), 'false');
  await ctx.close();
});
await test('the active option is visible (outline) and 999 stays in the header', async () => {
  const { ctx, page } = await open('en');
  await type(page, 'sonapur'); await page.keyboard.press('ArrowDown');
  const sh = await page.locator('#sg-0').evaluate((e) => getComputedStyle(e).boxShadow);
  assert.notEqual(sh, 'none');
  assert.ok(await page.locator('header a[href="tel:999"]').isVisible());
  await ctx.close();
});
await browser.close(); server.close();
console.log(failed ? `\n${failed} FAILED` : '\nALL OK');
process.exit(failed ? 1 : 0);
