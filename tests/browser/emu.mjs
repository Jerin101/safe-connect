// Helpers for the signed-in browser tests (tests/browser/signed-in-test.mjs). They run the REAL site code and the REAL firestore.rules
// against the Firebase Emulator Suite (Auth + Firestore, a fake "demo-" project): no real account, no real data, nothing leaves this computer.
// The only change is made on the way to the browser by this test server: js/account/firebase-config.js gets the demo project id, js/account/firebase.js
// gets two connect...Emulator() lines, and the page's Content-Security-Policy tag is dropped (it would block the localhost emulators).
// The files in src/ are never changed.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROJECT = 'demo-safeconnect';
export const AUTH = 'http://127.0.0.1:9099';
export const FIRESTORE = 'http://127.0.0.1:8080';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };

export function transform(rel, text) {
  if (rel === 'js/account/firebase-config.js') return text.replace("projectId: 'safeconnect-67d83'", `projectId: '${PROJECT}'`);
  if (rel === 'js/account/firebase.js') {
    const t = text
      .replace('getAuth, ', 'getAuth, connectAuthEmulator, ')
      .replace('getFirestore, ', 'getFirestore, connectFirestoreEmulator, ')
      .replace('const db = getFirestore(app);', `const db = getFirestore(app);\nconnectAuthEmulator(auth, '${AUTH}', { disableWarnings: true });\nconnectFirestoreEmulator(db, '127.0.0.1', 8080);`);
    if (t === text || !t.includes('connectFirestoreEmulator(db')) throw new Error('js/account/firebase.js changed: update tests/browser/emu.mjs');
    return t;
  }
  if (rel === 'index.html') return text.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, '');
  return null;
}

export async function startServer() {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\//, '') || 'index.html';
    let f = path.join(root, rel);
    if (!path.extname(f)) f = path.join(f, 'index.html');
    if (!f.startsWith(root) || !fs.existsSync(f)) { res.writeHead(404); res.end(); return; }
    const relFile = path.relative(root, f).split(path.sep).join('/');
    const type = TYPES[path.extname(f)] || 'application/octet-stream';
    const text = ['.js', '.html'].includes(path.extname(f)) ? transform(relFile, fs.readFileSync(f, 'utf8')) : null;
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
    if (text != null) res.end(text); else fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, base: `http://localhost:${server.address().port}/` };
}

const post = async (url, body, headers = {}) => {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${url}: ${JSON.stringify(j).slice(0, 200)}`);
  return j;
};
// a test account: email + password, optionally with the email marked verified (done by the emulator's admin endpoint)
export async function makeUser(name, { verified = true } = {}) {
  const email = `${name}-${Math.random().toString(36).slice(2, 8)}@example.com`, password = 'test-pass-123';
  const u = await post(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x`, { email, password, displayName: name });
  if (verified) await post(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, { localId: u.localId, emailVerified: true }, { Authorization: 'Bearer owner' });
  return { email, password, uid: u.localId, name };
}
// read a document with admin rights (the emulator's "owner" token skips the rules): for checking what was really stored
const decode = (v) => {
  if (v == null) return v;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return new Date(v.timestampValue).getTime();
  if ('nullValue' in v) return null;
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, decode(x)]));
  return JSON.stringify(v);
};
export async function adminGet(docPath) {
  const r = await fetch(`${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents/${docPath}`, { headers: { Authorization: 'Bearer owner' } });
  if (r.status === 404) return null;
  const j = await r.json();
  return Object.fromEntries(Object.entries(j.fields || {}).map(([k, v]) => [k, decode(v)]));
}
export async function adminList(collPath) {
  const r = await fetch(`${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents/${collPath}`, { headers: { Authorization: 'Bearer owner' } });
  const j = await r.json();
  return (j.documents || []).map((d) => ({ id: d.name.split('/').pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, decode(v)])) }));
}
export async function clearFirestore() {
  await fetch(`${FIRESTORE}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });
}
// sign in inside the page with the site's own module (same instance the app uses)
// (waits for the page to finish loading and retries once: importing the module while the page itself is still importing it can fail once)
export async function signIn(page, user) {
  await page.waitForLoadState('load');
  for (let i = 0; ; i++) {
    try { return await page.evaluate(async ([e, p]) => { const m = await import('/js/account/firebase.js'); await m.signInEmail(e, p); return (await m.currentUser())?.uid; }, [user.email, user.password]); }
    catch (e) { if (i >= 3 || !/dynamically imported module|Execution context was destroyed/.test(String(e.message))) throw e; await page.waitForTimeout(700); }
  }
}
export const signOut = (page) => page.evaluate(async () => { const m = await import('/js/account/firebase.js'); await m.signOutNow(); });
export const whoAmI = (page) => page.evaluate(async () => { const m = await import('/js/account/firebase.js'); const u = await m.currentUser(); return u ? { uid: u.uid, verified: await m.isVerified() } : null; });
// write a document with admin rights (skips the rules): used to make "the server already has it" without going through the page
export async function adminSet(docPath, fields) {
  const enc = (v) => (v instanceof Date ? { timestampValue: v.toISOString() } : typeof v === 'number' ? { integerValue: String(v) } : { stringValue: String(v) });
  const body = { fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, enc(v)])) };
  const r = await fetch(`${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents/${docPath}`, { method: 'PATCH', headers: { 'content-type': 'application/json', Authorization: 'Bearer owner' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`adminSet ${docPath}: ${r.status}`);
}
