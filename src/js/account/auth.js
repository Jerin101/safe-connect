// Sign-in with three options, account button and sign-out (P45, issue #66). Rules: docs/ROLES.md §1-2.
// Sign-in is a modal over the current page (issue #73). Help never waits for an account.
// Privacy: Firebase (js/account/firebase.js) is loaded with import() ONLY after a tap (opening the sign-in modal, or
// "Open my account"), never on page load, a link, reload or Back. The phone keeps one flag, "sc-signed-in" = "1",
// and no personal data. Sign-out keeps "sc-family", "sc-places" and "sc-last" on the phone, unless the person
// ticks "also remove from this phone" (issue #78). The workspace itself is js/account/workspace.js.
import { initWorkspace, LOCAL_KEYS, SYNC, syncOn } from './workspace.js';
import { initReports } from '../admin/reports.js';
import { switchOwner, forgetOwner } from './owner.js';
import { roleAllowed } from './role-check.js';

const ROLES = ['user', 'driver', 'volunteer', 'admin'];
const FLAG = 'sc-signed-in';
export const ICON = {
  user: 'M12 12a5 5 0 1 1 0-10 5 5 0 0 1 0 10Zm-8 9c0-4.4 3.6-7 8-7s8 2.6 8 7H4Z',
  driver: 'M5 11l1.5-4.5A2 2 0 0 1 8.4 5h7.2a2 2 0 0 1 1.9 1.5L19 11v6h-2v2h-2v-2H9v2H7v-2H5v-6Zm2.2 0h9.6l-1-3H8.2l-1 3ZM7.5 15a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4Zm9 0a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4Z',
  volunteer: 'M12 21s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.6-7 10-7 10Z',
  admin: 'M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3Zm-1 14-4-4 1.4-1.4L11 13.2l4.6-4.6L17 10l-6 6Z',
};
// Firebase error code -> key in auth.err of js/lang/*.json (calm, short texts in Bangla and English).
const ERR = {
  'auth/invalid-credential': 'wrong', 'auth/invalid-login-credentials': 'wrong', 'auth/wrong-password': 'wrong', 'auth/user-not-found': 'wrong',
  'auth/invalid-email': 'badEmail', 'auth/missing-email': 'needEmail', 'auth/missing-password': 'needBoth', 'auth/weak-password': 'weak',
  'auth/email-already-in-use': 'inUse',
  'auth/popup-closed-by-user': 'popup', 'auth/cancelled-popup-request': 'popup', 'auth/user-cancelled': 'popup',
  'auth/popup-blocked': 'popupBlocked',
  'auth/account-exists-with-different-credential': 'otherWay', 'auth/credential-already-in-use': 'otherWay',
  'auth/user-disabled': 'disabled',
  'auth/operation-not-allowed': 'notAllowed', 'auth/admin-restricted-operation': 'notAllowed',
  'auth/unauthorized-domain': 'domain', 'auth/invalid-api-key': 'domain',
  'auth/network-request-failed': 'network', 'unavailable': 'network', 'auth/internal-error': 'other',
  'auth/too-many-requests': 'tooMany', 'sc/role-mismatch': 'roleMismatch',
};
// The text key for an error. With no internet it is always "network"; unknown codes get "other".
// "Referer blocked" and "API key not valid" come with the address inside the code, so they are matched by pattern.
export function errKey(code, online = true) {
  if (!online) return 'network';
  if (ERR[code]) return ERR[code];
  if (/^auth\/requests-from-referer-.*-are-blocked/.test(code || '') || /^auth\/api-key-not-valid/.test(code || '')) return 'domain';
  return 'other';
}

let ctx = null;          // helpers from preview.js: $, el, store, fill, lang(), texts(), showView, goHome, openSos, locate, go
let fbLoad = null;       // the import('./firebase.js') promise, started once (only after a tap)
let fb = null;           // the module, once loaded
let user = null;         // the signed-in Firebase user (only in memory)
let wsRole = null;       // the workspace that is open: 'user', 'volunteer' or 'admin'
let mode = 'login';     // 'login' or 'signup' (one simple page, like Facebook)
let pick = 'user';       // the option chosen in the sign-in modal
let mismatch = null;     // the option that did not match, for the short note
let busy = false;        // a sign-in is running in the modal
let gateBusy = false;    // "Open my account" is loading
let gateErr = null;      // error key shown on the account page
let opener = null;       // the button that opened the modal; focus goes back to it
let ws = null;           // the workspace (js/account/workspace.js)
let rep = null;          // the wrong-number form (js/admin/reports.js)
let pending = null;      // { onUser, onCancel }: what to do after a sign-in that the report form asked for

const A = () => ctx.texts().auth;
const $ = (id) => ctx.$(id);
const dlg = () => $('signin');
const hasFlag = () => ctx.store.get(FLAG) === '1';
const signedIn = () => Boolean(user) || hasFlag();
const onAccount = () => /^#\/account\/?$/.test(location.hash);
function clearFlag() { try { localStorage.removeItem(FLAG); } catch {} }

function icon(d) {
  const n = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  n.setAttribute('viewBox', '0 0 24 24'); n.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('fill', 'currentColor'); p.setAttribute('d', d);
  n.append(p);
  return n;
}

/* ---------- Firebase, loaded only after a tap ---------- */
function loadFirebase() {
  if (!fbLoad) {
    fbLoad = import('./firebase.js').then(async (mod) => {
      fb = mod;
      fb.setLang(ctx.lang());
      user = await fb.currentUser();
      adopt(user);
      fb.watchUser((u) => {
        user = u;
        adopt(u);
        if (u) ctx.store.set(FLAG, '1'); else clearFlag();
        renderButton();
        if (!$('acct').hidden) renderGate();
      });
      return mod;
    }).catch((err) => { fbLoad = null; throw err; });
  }
  return fbLoad;
}

/* ---------- header button ---------- */
// First letter of the name (or email), kept whole for Bangla letters with signs.
function initial(u) {
  const name = (u.displayName || u.email || '').trim();
  if (!name) return '';
  if (typeof Intl.Segmenter === 'function') return [...new Intl.Segmenter().segment(name)][0].segment.toUpperCase();
  return name[0].toUpperCase();
}
// Signed in: the Google photo, loaded straight from Google and never stored; no photo or offline -> the initial.
function avatar(u) {
  const letter = () => (initial(u) ? ctx.el('span', 'av', initial(u)) : icon(ICON.user));
  if (!u.photoURL) return letter();
  const img = document.createElement('img');
  img.className = 'av'; img.alt = ''; img.width = 20; img.height = 20;
  img.referrerPolicy = 'no-referrer';
  img.addEventListener('error', () => img.replaceWith(letter()), { once: true });
  img.src = u.photoURL;
  return img;
}
function renderButton() {
  const b = $('acctBtn');
  const on = signedIn();
  b.replaceChildren(user ? avatar(user) : icon(ICON.user), ctx.el('span', 'acct-text', on ? A().account : A().signIn));
  b.setAttribute('aria-label', on ? A().accountLabel : A().signIn);
  ctx.accountChanged?.(on);             // the সাইন ইন / আমার অ্যাকাউন্ট tab (R2)
}
// Any "Sign in" button: signed in before -> the account page (a tap, so it may load Firebase); else the modal.
function tapSignIn(button) {
  if (signedIn()) ctx.go('account', { tap: true }); else openModal(button);
}

/* ---------- sign-in modal ---------- */
function canTry() { return navigator.onLine && !busy; }
function renderOnline() {
  const off = !navigator.onLine || (!fb && !fbLoad);
  $('siOffline').textContent = navigator.onLine ? A().err.network : A().offline;
  $('siOffline').hidden = !off;
  for (const id of ['siGoogle', 'siSubmit', 'siCreate', 'siForgot']) $(id).disabled = off || busy;
}
// One message at a time: Google errors next to the Google button, email errors under the form.
function say(key, plain = false, where = 'email') {
  for (const id of ['siMsg', 'siGMsg']) { $(id).textContent = ''; $(id).hidden = true; }
  if (!key) return;
  const m = $(where === 'google' ? 'siGMsg' : 'siMsg');
  m.textContent = plain ? A()[key] : A().err[key];
  m.classList.toggle('plain', plain);
  m.hidden = false;
}
function renderSignin() {
  const a = A(), u = ctx.texts().ui;
  $('si999Text').textContent = u.h999;
  $('siClose').setAttribute('aria-label', a.close);
  $('noLoginTitle').textContent = a.noLoginTitle;
  $('noLoginText').textContent = a.noLoginText;
  // The red box uses the same offline-safe actions as the home page; the modal closes first.
  const send = ctx.el('button', 'btn', u.sosBtn); send.type = 'button';
  send.addEventListener('click', () => { closeModal(false); ctx.openSos(null); });
  const near = ctx.el('button', 'btn', u.locate); near.type = 'button';
  near.addEventListener('click', () => { closeModal(false); ctx.goHome(); ctx.locate(); });
  $('noLoginBtns').replaceChildren(send, near);
  $('addsTitle').textContent = a.addsTitle;
  $('addsList').replaceChildren(...a.adds.map((x) => ctx.el('li', null, x)));
  $('addsSoon').textContent = a.addsSoon;
  $('siEyebrow').textContent = a.eyebrow;
  const up = mode === 'signup';
  $('siT1').textContent = up ? a.signupTitle : a.title1;
  $('siT2').textContent = up ? a.signupSub : a.title2;
  // Four small role chips (one line). The chosen role's short text is shown under the chips.
  $('rolePick').setAttribute('aria-label', a.pickLabel);
  $('rolePick').hidden = up;   // a new account is always a general user; roles apply when signing in
  $('rolePick').replaceChildren(...ROLES.map((r) => {
    const b = ctx.el('button', 'role-chip'); b.type = 'button';
    b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(r === pick));
    const i = ctx.el('span', 'ico'); i.append(icon(ICON[r]));
    b.append(i, ctx.el('span', null, a.roles[r].name));
    b.addEventListener('click', () => { pick = r; say(null); renderSignin(); });
    return b;
  }));
  $('siFormTitle').textContent = up ? a.signupForm : a.roles[pick].form;
  $('siName').closest('label').hidden = !up;
  $('siPass').autocomplete = up ? 'new-password' : 'current-password';
  $('siForgot').hidden = up;
  $('siGoogleText').textContent = a.google;
  $('siOr').textContent = a.or;
  $('siNameL').textContent = a.nameForNew;
  $('siEmailL').textContent = a.email;
  $('siPassL').textContent = a.password;
  $('siSubmit').textContent = busy ? a.wait : (up ? a.signupSubmit : a.submit);
  $('siCreate').textContent = up ? a.haveAccount : a.create;
  $('siCreate').classList.toggle('si-new', !up);
  $('siForgot').textContent = a.forgot;
  $('siNote').textContent = up ? '' : a.roles[pick].desc; $('siExtra').replaceChildren();
  renderOnline();
}
// Opened only by a tap. This is the moment Firebase may start loading (with internet only).
function openModal(from, startMode = 'login') {
  opener = from || document.activeElement; mode = startMode;
  say(null);
  const loading = navigator.onLine ? loadFirebase().catch(() => {}) : null;
  renderSignin();
  if (!dlg().open) dlg().showModal();
  // The person chose to sign in, so Firebase starts loading now (while they type) instead of after the button: faster sign-in.
  if (navigator.onLine) loadFirebase().catch(() => {});
  document.body.classList.add('modal-open');
  $('siTitle').focus();
  if (loading) loading.finally(() => { if (dlg().open) renderOnline(); });
}
// returnFocus = false when the next page moves the focus itself.
function closeModal(returnFocus = true) {
  if (!returnFocus) opener = null;
  if (dlg().open) dlg().close();
}
function onModalClosed() {
  document.body.classList.remove('modal-open');
  if (pending) { const p = pending; pending = null; p.onCancel(); }
  const o = opener; opener = null;
  if (o && o.isConnected && !o.closest('[hidden]')) o.focus();
}

/* ---------- after sign-in ---------- */
// The numbers, areas and open ride kept on this phone belong to the account that saved them (js/account/owner.js): another account
// that signs in sees its own, and the first one's are put away until that account signs in again.
function adopt(u) {
  if (!u || !u.uid) return;
  let r = null;
  try { r = switchOwner(localStorage, u.uid); } catch { /* no storage: nothing to switch */ }
  if (r && r.changed) { ctx.people.changed(); toast(r.restored ? A().switchedBack : A().switched); }
}
async function enter(u) {
  // Do not wait for watchUser: it may come a moment later than the sign-in answer.
  const role = await fb.roleOf(u, ctx.lang());
  // The chosen option must be the account's real role. Only a driver who is not approved yet signs in on the driver option
  // as a normal user, to apply on the driver page. Any other mix is refused and the person is signed out again.
  const ok = roleAllowed(pick, role);
  if (!ok) {
    try { await fb.signOutNow(); } catch { /* the message below is still right */ }
    throw Object.assign(new Error('role mismatch'), { code: 'sc/role-mismatch', realRole: role, tried: pick });
  }
  adopt(u);
  user = u; ctx.store.set(FLAG, '1'); renderButton();
  mismatch = null;
  wsRole = role;
  // The report form asked for this sign-in: go back to it (it sends the report), not to the account page.
  if (pending) { const p = pending; pending = null; closeModal(); p.onUser({ fb, user: u }); return; }
  // Closed (Esc, ×) or moved to another page while signing in: stay where the person is now.
  if (!dlg().open) return;
  closeModal(false);
  ctx.go(pick === 'driver' ? 'provide' : 'account');
}
let created = false;   // the last action was "create account"
async function run(action, where = 'email') {
  if (!canTry()) { renderOnline(); return; }
  busy = true; say(null); renderSignin();
  try {
    await loadFirebase();
    const cred = await action();
    if (cred && cred.user) {
      $('siPass').value = '';
      // UC-01: "নিবন্ধন হয়েছে। ইমেইল যাচাই করুন।"; UC-02: an unverified email keeps the guest features
      if (created) ctx.toast?.(A().registered);
      else if (!cred.user.emailVerified && (cred.user.providerData || []).some((x) => x.providerId === 'password')) ctx.toast?.(A().verifyForLive);
      created = false;
      await enter(cred.user);
    }
  } catch (err) {
    created = false;
    if (dlg().open) {
      const key = errKey(err && err.code, navigator.onLine);
      say(key, false, where);
      if (key === 'roleMismatch') {   // say exactly which role this email already has and which one was tried
        const names = A().roles;
        $(where === 'google' ? 'siGMsg' : 'siMsg').textContent = ctx.fill(A().err.roleMismatch, { is: names[err.realRole].name, tried: names[err.tried].name });
      }
      // An unknown error shows its short Firebase code, so the team can find the cause (no personal data in a code).
      const code = err && typeof err.code === 'string' && /^[\w/-]{3,60}$/.test(err.code) ? err.code : '';
      if (key === 'other' && code) $(where === 'google' ? 'siGMsg' : 'siMsg').textContent += ` (${code})`;
    }
  } finally {
    busy = false;
    if (dlg().open) renderSignin();
  }
}
function fields(needPassword) {
  const email = $('siEmail').value.trim(), password = $('siPass').value;
  if (!email || (needPassword && !password)) { say(needPassword ? 'needBoth' : 'needEmail'); return null; }
  return { email, password };
}

/* ---------- wrong-number report (P18, issue #79): sign-in only when the person taps "Send" ---------- */
// Signed in on this phone before: Firebase loads now (after the tap) and the report goes at once.
// Otherwise the sign-in modal opens over the form; onCancel runs if it is closed without signing in.
async function withUser(button, onUser, onCancel) {
  try { if (!user && hasFlag() && navigator.onLine) await loadFirebase(); } catch {}
  if (user && fb) { onUser({ fb, user }); return; }
  pending = { onUser, onCancel };
  openModal(button);
}
function openMine() { ws.want('reports'); ctx.go('account', { tap: true }); }

/* ---------- account page (#/account): never loads Firebase by itself ---------- */
function renderGate() {
  const a = A(), hint = signedIn();
  $('acctEyebrow').textContent = a.eyebrow;
  $('acctTitle').textContent = a.accountLabel;
  $('acctText').textContent = hint ? a.acctHint : a.acctOut;
  $('acctGo').textContent = gateBusy ? a.wait : hint ? a.openAccount : a.signIn;
  $('acctGo').disabled = gateBusy;
  $('acctOffline').textContent = a.offline;
  $('acctOffline').hidden = navigator.onLine;
  $('acctMsg').textContent = gateErr ? a.err[gateErr] : '';
  $('acctMsg').hidden = !gateErr;
}
function showGate() {
  renderGate();
  ctx.showView('acct');
}
// "Open my account" (a tap): load Firebase, then the workspace. After every wait, check that the person
// is still on #/account, so nothing is shown over a page they moved to on a slow network.
async function openAccount() {
  if (gateBusy) return;
  gateErr = null;
  if (!navigator.onLine) { renderGate(); return; }
  gateBusy = true; renderGate();
  try {
    await loadFirebase();
    if (!onAccount()) return;
    if (!user) { gateBusy = false; renderGate(); openModal($('acctGo')); return; }
    if (!wsRole) { mismatch = null; wsRole = await fb.roleOf(user, ctx.lang()); }
    if (!onAccount()) return;
    openWorkspace(wsRole);
    $('wsTitle').focus({ preventScroll: true });
  } catch (err) {
    gateErr = errKey(err && err.code, navigator.onLine);
  } finally {
    gateBusy = false;
    if (!$('acct').hidden) renderGate();
  }
}

/* ---------- workspace (P35, issue #78): js/account/workspace.js ---------- */
// Admins and volunteers see the user workspace for now (their own tools come with later issues).
function openWorkspace(role) {
  wsRole = role;
  if (rep) rep.flush().catch(() => {});   // reports saved while offline go now (plan section 3C)
  ws.open({ user, fb, role, mismatch, who: user ? (user.displayName || user.email || '') : '', letter: user ? initial(user) : '' });
  ctx.showView('ws');
}

/* ---------- sign out ---------- */
function askSignOut() {
  const a = A();
  $('outTitle').textContent = a.outTitle;
  $('outText').textContent = a.outText;
  $('outRemoveText').textContent = a.outRemove;
  $('outRemove').checked = false;
  $('outSync').textContent = a.outSync;
  $('outSync').hidden = !syncOn(ctx.store);
  $('outYes').textContent = a.outYes;
  $('outNo').textContent = a.outNo;
  $('outDialog').returnValue = '';
  $('outDialog').showModal();
}
// removeLocal: the person ticked "also remove from this phone". Otherwise their numbers and areas stay.
// The copy in the account (if it was on) stays in the account; this phone stops updating it.
async function signOut(removeLocal) {
  const uid = user && user.uid;
  try { if (fb) await fb.signOutNow(); } catch {}
  user = null; wsRole = null; mismatch = null;
  clearFlag();
  for (const key of removeLocal ? LOCAL_KEYS : [SYNC]) { try { localStorage.removeItem(key); } catch {} }
  if (removeLocal) { try { forgetOwner(localStorage, uid); } catch { /* fine */ } }   // also the open ride and the put-away copy
  ws.close();
  ctx.people.changed();
  renderButton();
  ctx.goHome();
  toast(removeLocal ? A().outRemoved : A().outDone);
}
let toastTimer = 0;
function toast(text) {
  const t = $('toast');
  t.textContent = text; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 6000);
}

/* ---------- start ---------- */
export function initAuth(helpers) {
  ctx = helpers;
  $('acctBtn').addEventListener('click', (e) => tapSignIn(e.currentTarget));
  $('rolesSignin').addEventListener('click', (e) => tapSignIn(e.currentTarget));
  $('acctGo').addEventListener('click', (e) => { if (signedIn()) openAccount(); else openModal(e.currentTarget); });
  $('siClose').addEventListener('click', () => closeModal());
  dlg().addEventListener('close', onModalClosed);
  // A tap on the dark area around the modal (wide screens) closes it too.
  dlg().addEventListener('click', (e) => { if (e.target === dlg()) closeModal(); });
  // Moving to another page (Back, a link) closes the modal, so it never stays over the new page.
  window.addEventListener('hashchange', () => closeModal(false));
  ws = initWorkspace({ ...ctx, askSignOut });
  rep = initReports({ ...ctx, withUser, openMine, session: () => (fb && user ? { fb, user } : null), queueChanged: () => window.dispatchEvent(new Event('sc-queue')), knownUser: () => Boolean(user), reportSent: () => ws.reportsChanged() });
  $('siGoogle').addEventListener('click', () => run(() => fb.signInGoogle(), 'google'));
  // registration (SRS FR01): name, email and password; every field is needed (UC-01 "সব ঘর ঠিকমতো পূরণ করুন")
  $('siForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = fields(true); if (!f) return;
    if (mode === 'login') { run(() => fb.signInEmail(f.email, f.password)); return; }
    const name = $('siName').value.trim();
    if (name.length < 2) { say('needBoth'); $('siName').focus(); return; }
    created = true;
    run(() => fb.createAccount(f.email, f.password, name));
  });
  // "Create new account" and "I already have an account" only switch the page
  $('siCreate').addEventListener('click', () => { mode = mode === 'login' ? 'signup' : 'login'; say(null); renderSignin(); $('siEmail').focus(); });
  $('siForgot').addEventListener('click', () => {
    const f = fields(false);
    if (f) run(async () => { await fb.resetPassword(f.email); say('resetSent', true); });
  });
  $('outDialog').addEventListener('close', () => { if ($('outDialog').returnValue === 'yes') signOut($('outRemove').checked); });
  const onNet = () => {
    if (dlg().open) { if (navigator.onLine && !fb) loadFirebase().catch(() => {}).finally(renderOnline); renderOnline(); }
    if (!$('acct').hidden) renderGate();
  };
  window.addEventListener('online', onNet);
  window.addEventListener('offline', onNet);
  renderButton();
  return {
    // #/account: the workspace when this visit is already signed in; otherwise the account page.
    // It loads Firebase only when the address was opened by a tap (intent.tap) and this phone was signed in before.
    open(intent) {
      if (user && wsRole) { openWorkspace(wsRole); return; }
      gateErr = null;
      showGate();
      if (user || (intent && intent.tap && hasFlag())) openAccount();
    },
    // "Report a wrong number" on a contact row (js/main.js). Opens the form; nothing is loaded or sent yet.
    tap: (button) => tapSignIn(button),   // the account tab: the account page, or the sign-in modal
    report(record, info, from) { rep.open(record, info, from); },
    askPlace(draft, from, done) { rep.askPlace(draft, from, done); },   // missing place (#159)
    setText() {
      renderButton();
      rep.setText();
      if (fb) fb.setLang(ctx.lang());
      if (dlg().open) renderSignin();
      if (!$('ws').hidden) ws.render();
      if (!$('acct').hidden) renderGate();
    },
  };
}
