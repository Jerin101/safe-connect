// Entry script of the site: index.html loads only this file. It sets up the pages (#/ routes), the home page, area search and directory,
// and connects the feature modules imported below (see docs/CODE_MAP.md). Portal design: issues #38, #42; rules in docs/DESIGN.md.
// Location is read only after a tap, or when the person turned on auto location (CLAUDE.md rule 5, issue #105). The area search lives in data.js (issue #36).
import { DISTRICTS, loadAll, upazilas, localAreas, areaContacts, norm, areaIndex as buildAreaIndex, findAreas } from './core/data.js';
import { loadLocations, loadUpazilaCentres, nearestUpazilaCentre, getPosition, getSosPosition, SOS_TARGET_ACCURACY_M, nearestPlace } from './location/location.js';
import { createAutoLoc } from './location/autoloc.js';
import { createAreaPolygons } from './location/areapoly.js';
import { whereAmI, renderWhere } from './location/whereami.js';
import { initAuth, ICON as ROLE_ICON } from './account/auth.js';
import { REPORT_DISTRICTS, hasPhone } from './admin/reports.js';
import { review, isEmergency } from './admin/verify.js';
import { initNetStatus } from './core/netstatus.js';
import { helpLink, trackLink, parseHelp, buildSms, smsParts, minutesAgo, pickPolice, SITUATIONS } from './sos/help-message.js';
import { BRANDS, LIVE, CHECKED } from './sos/phone-sos-setup.js';
import { icon as lineIcon } from './core/icons.js';
import { initNear } from './location/near.js';
import { initDakun } from './ride/ride-request.js';
import { initProvide } from './ride/provide.js';
import { initDriverWatch } from './ride/driverwatch.js';
import { initEmergency } from './sos/emergency.js';
import { CAT_IDS } from './sos/soscats.js';
import { initSosAck } from './sos/sosack.js';
import { initLive } from './live/live.js';

// Texts shown to people live in js/lang/bn.json and js/lang/en.json (CLAUDE.md); "ui" = buttons, labels and
// messages, "page" = the home page sections. {name} marks a blank that fill() puts a value into.
const loadLang = async (code) => {
  const res = await fetch(`js/lang/${code}.json`);
  if (!res.ok) throw new Error(`Could not load js/lang/${code}.json (${res.status})`);
  return res.json();
};
const LANG = {};
[LANG.bn, LANG.en] = await Promise.all([loadLang('bn'), loadLang('en')]);
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (all, key) => (key in values ? values[key] : all));
const NATIONAL_EVERYWHERE = ['national-emergency-999', 'women-children-violence-109', 'child-helpline-1098', 'health-call-centre-16263', 'fire-service-102', 'info-service-333'];
const VISIBLE = 6;

const $ = (id) => document.getElementById(id);
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };
let lang = store.get('sc-lang') || 'bn';
let data = null, locations = null, upazilaCentres = [], current = null, areaIndex = [];
let dataFailed = false;   // the data files could not be loaded (the SOS page then uses the saved copy)
let near = null;          // categories near the person (js/location/near.js), created by makeNear() at start-up
let helpMapInstance = null, helpMapPosition = null, areaMapPosition = null;
let dakun = null;         // সেবা ডাকুন (js/ride/ride-request.js, R3), created by makeNear() too
let provide = null;       // সেবা দিন (js/ride/provide.js, R4): providers, and approvals and rates for an admin
let emergency = null;     // জরুরি সাহায্য additions (js/sos/emergency.js, R5)
let live = null;          // লাইভ লোকেশন শেয়ার and the family view (js/live/live.js, SRS PR-2)
let homeState = null;     // home (R2): { a: the area, place: its pilot place for the official numbers, or null }
let acctOn = false;       // signed in (for the account tab's name)
let activeTab = 'home'; // header tab that gets aria-current="page"
const t = () => LANG[lang].ui;
const digits = (s) => (lang === 'bn' ? String(s).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]) : String(s));
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const withPhone = (r) => r.phones && r.phones.length > 0;
const fmtDate = (iso) => { try { return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso)); } catch { return iso; } };

/* ---------- names ---------- */
const districtOf = (key) => DISTRICTS.find((d) => d.key === key);
function upazilaName(dkey, en) {
  const u = upazilas(data.docs[dkey]).find((x) => x.en === en);
  return lang === 'bn' && u ? u.bn : en;
}
function areaName(a) {
  if (!a) return '';
  if (lang === 'en' && a.en) return a.en;
  return a.type === 'municipality' ? a.bn.split(/[,،]/)[0].trim() : a.bn;
}
function placeTitle(p) {
  if (p.label) return p.label;
  return p.area ? areaName(p.area) : `${upazilaName(p.district, p.upazila)} (${t().wholeUpazila})`;
}
function placeSub(p) {
  const d = districtOf(p.district);
  const parts = p.area ? [upazilaName(p.district, p.upazila)] : [];
  parts.push(lang === 'bn' ? d.bn : d.en);
  return parts.join(', ');
}

/* ---------- area search: any spelling, Bangla or English, never a dead end (search code in data.js) ---------- */
function itemLabel(h) {
  const p = { ...h.place };
  const named = h.named && (lang === 'bn' ? h.named.name_bn : h.named.name_en || h.named.name_bn);
  if (named) p.label = named;
  // A name the team added from local knowledge says so: "কাশেম বাজার (স্থানীয়ভাবে জানা নাম)" (#149); others show their type.
  const teamName = h.kind === 'local' && /^local name, added by the team/.test(h.named?.source || '');
  const kindWord = (teamName && t().kinds.known) || (h.kind === 'thana' && fill(t().kinds.thanaOf, { u: upazilaName(p.district, p.upazila) }))   // "সুধারাম মডেল থানা (নোয়াখালী সদর উপজেলা)" (#153)
    || (h.kind === 'landmark' && t().kinds[`lm_${h.named?.type}`])                       // "… উচ্চ বিদ্যালয় (বিদ্যালয়)" (#157)
    || (h.kind === 'local' && t().kinds[h.named?.type]) || t().kinds[h.kind] || '';   // "হাসান হাট (হাট ও ডাকঘর)"
  let title;
  if (h.kind === 'village') title = (lang === 'en' && h.village_en) || h.village;   // BBS gives the English name too
  else if (named) title = named;
  else if (h.place.area) title = areaName(h.place.area);
  else title = upazilaName(p.district, p.upazila);
  if (h.kind === 'village') p.label = `${title} (${kindWord})`;
  // The village is known only in Bangla; English leaves it out rather than mixing scripts (#149).
  // The full address (#155): village · union or town · upazila (thana) · district; each part only once.
  const parts = [];
  if (h.kind === 'local' && h.named?.village_bn && lang === 'bn') parts.push(h.named.village_bn);   // the village is known only in Bangla
  if ((h.kind === 'village' || h.kind === 'local' || h.kind === 'place' || h.kind === 'landmark') && h.place.area) {
    // named places keep only the Bangla union name: the full entry has the English one too
    const full = localAreas(data.docs[p.district], p.upazila).find((x) => x.type === h.place.area.type && x.bn === norm(h.place.area.bn));
    parts.push(areaName(full || h.place.area));
  }
  if (h.place.area || h.kind === 'village' || h.kind === 'local' || h.kind === 'landmark') {
    const th = thanaOf(p.district, p.upazila);
    parts.push(th ? `${upazilaName(p.district, p.upazila)} (${th})` : upazilaName(p.district, p.upazila));
  } else if (h.kind === 'upazila') {
    const th = thanaOf(p.district, p.upazila);
    if (th) parts.push(th);
  }
  const d = districtOf(p.district);
  parts.push(lang === 'bn' ? d.bn : d.en);
  const ward = h.ward ? ` · ${t().ward} ${digits(h.ward)}` : '';
  // a name that already says what it is ("নিঝুম দ্বীপ", "টেকনাফ সমুদ্র সৈকত") gets no "(দ্বীপ)" after it
  const says = kindWord && norm(title).toLowerCase().endsWith(norm(kindWord).toLowerCase());
  return { p, title: says ? title : `${title} (${kindWord})`, sub: parts.join(', ') + ward };
}
// The upazila's thana, only when the official list (data/thanas.json) gives it exactly one thana with another name
// (সুধারাম মডেল থানা for Noakhali Sadar). Bangla only: there are no official English thana names (#155).
function thanaOf(dkey, upazilaEn) {
  if (lang !== 'bn' || !data?.thanas) return '';
  const dn = districtOf(dkey)?.en;
  const list = data.thanas.filter((x) => x.district === dn && x.upazila_en === upazilaEn);
  if (list.length !== 1) return '';
  const core = (n) => norm(n).replace(/\s*(মডেল\s*)?থানা$/, '').replace(/\s*সদর$/, '');
  return core(list[0].name_bn) === core(upazilaName(dkey, upazilaEn)) ? '' : norm(list[0].name_bn);
}
function suggestButton(h) {
  // an option of the combobox (the input keeps the focus; the arrow keys move aria-activedescendant)
  const li = el('li'); li.setAttribute('role', 'option'); li.setAttribute('aria-selected', 'false');
  const { p, title, sub } = itemLabel(h);
  li.append(el('b', null, title), el('span', null, sub));
  li.addEventListener('click', () => openArea(p, null));
  return li;
}
// Combobox state of the area search (WAI-ARIA 1.2): the list is a listbox only while it holds results.
const suggestOptions = () => [...$('suggest').querySelectorAll('[role="option"]')];
function setActiveOption(i) {
  const opts = suggestOptions();
  opts.forEach((o, k) => o.setAttribute('aria-selected', String(k === i)));
  if (i >= 0 && opts[i]) { $('areaInput').setAttribute('aria-activedescendant', opts[i].id); opts[i].scrollIntoView({ block: 'nearest' }); }
  else $('areaInput').removeAttribute('aria-activedescendant');
}
function closeSuggest() {
  $('suggest').hidden = true; $('suggest').removeAttribute('role'); $('suggest').removeAttribute('aria-label');
  $('areaInput').setAttribute('aria-expanded', 'false'); setActiveOption(-1); $('suggestStatus').textContent = '';
}
function announceSuggest(text) { $('suggestStatus').textContent = text; }
function onAreaKey(e) {
  const box = $('suggest'), opts = suggestOptions(), open = !box.hidden && opts.length > 0;
  const now = opts.findIndex((o) => o.getAttribute('aria-selected') === 'true');
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (box.hidden && norm($('areaInput').value).length >= 2) renderSuggest();
    const list = suggestOptions(); if (!list.length) return;
    e.preventDefault();
    setActiveOption(e.key === 'ArrowDown' ? (now + 1) % list.length : (now <= 0 ? list.length - 1 : now - 1));
  } else if (e.key === 'Enter' && open && now >= 0) {
    e.preventDefault(); opts[now].click();
  } else if (e.key === 'Escape') {
    if (!box.hidden) { e.preventDefault(); closeSuggest(); } else if ($('areaInput').value) { e.preventDefault(); $('areaInput').value = ''; }
  }
}
function renderSuggest() {
  const q = $('areaInput').value;
  const box = $('suggest');
  if (norm(q).length < 2) { closeSuggest(); return; }
  if (!data) return;   // the place data is still loading (#448): the search runs again as soon as it is ready
  const only = $('distSel').value;
  const { hits, close, context, missing, elsewhere } = findAreas(areaIndex, q, { district: only });
  // The village or landmark list did not load (#170): say so calmly; unions, upazilas, thanas and towns still work.
  const lists = (data.partial || []).filter((x) => x === 'villages' || x === 'landmarks');
  const partNote = lists.length ? [el('li', 'none part-note', t().partialNote)] : [];
  partNote.forEach((n) => n.setAttribute('role', 'presentation'));
  const areaLabel = (c) => (c.kind === 'district' ? (lang === 'bn' ? districtOf(c.place.district).bn : districtOf(c.place.district).en)
    : c.place.area ? `${areaName(c.place.area)}, ${upazilaName(c.place.district, c.place.upazila)}` : upazilaName(c.place.district, c.place.upazila));
  if (hits.length) {
    // not in the area the person named: say so, then the places of that name elsewhere (#151 review)
    const note = elsewhere ? [el('li', 'none', fill(t().elsewhere, { c: areaLabel(elsewhere) }))] : [];
    note.forEach((n) => n.setAttribute('role', 'presentation'));
    box.replaceChildren(...partNote, ...note, ...hits.map(suggestButton));
    box.setAttribute('role', 'listbox'); box.setAttribute('aria-label', t().areaLabel); box.hidden = false;
    suggestOptions().forEach((o, i) => { o.id = `sg-${i}`; });
    $('areaInput').setAttribute('aria-expanded', 'true'); setActiveOption(-1);
    announceSuggest(fill(t().srFound, { n: digits(hits.length) }) + (elsewhere ? ` ${note[0].textContent}` : ''));
    return;
  }
  // Never a dead end: the area the person named (#151), similar names, then the upazila list, then GPS and 999.
  const s = t();
  const parts = [...partNote];
  if (context) {
    const name = areaLabel(context);
    parts.push(el('li', 'none', fill(s.notFoundBut, { n: missing, c: name })));
    if (context.kind !== 'district') {
      const li = el('li');
      const go = el('button', 'btn violet ctx-open', fill(s.openContext, { c: name })); go.type = 'button';
      go.addEventListener('click', () => openArea({ ...context.place }, null));
      li.append(go); parts.push(li);
    }
  } else parts.push(el('li', 'none', close.length ? s.noExact : s.noMatch));
  // When nothing matches (#159): 1) location works for every village, 2) step by step, 3) ask us to add the place.
  const big = el('li', 'fallback-box');
  const gps = el('button', 'btn violet big-locate'); gps.type = 'button'; gps.id = 'bigLocate';
  gps.append(el('b', null, s.locateBig), el('small', null, s.locateBigSub));
  gps.addEventListener('click', locate);
  big.append(gps); parts.push(big);
  if (close.length) { parts.push(el('li', 'group', s.didYouMean)); close.forEach((h) => parts.push(suggestButton(h))); }
  const pick = only || (context ? context.place.district : '');   // a named district shows only its upazilas
  parts.push(stepPicker(pick, context));
  parts.push(askBox(q, pick, context));
  const end = el('li', 'fallback-box');
  const call = el('a', 'btn', s.call999); call.href = 'tel:999';
  const row = el('div', 'tools'); row.append(call);
  end.append(row, el('p', 'privacy', s.tellUs));
  parts.push(end);
  const keep = box.contains(document.activeElement) ? document.activeElement.id : '';
  box.replaceChildren(...parts);
  box.removeAttribute('role'); box.removeAttribute('aria-label');   // helpers, not suggestions: an ordinary list, reached with Tab
  box.hidden = false;
  $('areaInput').setAttribute('aria-expanded', 'false'); setActiveOption(-1);
  announceSuggest(t().srNone);
  if (keep && $(keep)) $(keep).focus({ preventScroll: true });
}
// Step by step (#159): upazila or thana, then the union, each with a few of its village and bazar names.
let pickUp = null;        // { district, upazila } chosen in the step picker
function stepPicker(only, context) {
  const s = t(), li = el('li', 'fallback-box step-pick');
  if (pickUp && only && pickUp.district !== only) pickUp = null;
  if (!pickUp) {
    li.append(el('p', null, s.stepTitle));
    const chips = el('div', 'chips');
    for (const d of DISTRICTS) {
      if (only && d.key !== only) continue;
      const doc = data.docs[d.key]; if (!doc) continue;
      for (const u of upazilas(doc)) {
        const th = thanaOf(d.key, u.en);
        const c = el('button', 'chip', th ? `${upazilaName(d.key, u.en)} (${th})` : upazilaName(d.key, u.en)); c.type = 'button';
        c.id = `pick-${d.key}-${slug(u.en)}`;
        c.addEventListener('click', () => { pickUp = { district: d.key, upazila: u.en }; renderSuggest(); $('pickBack')?.focus({ preventScroll: true }); });
        chips.append(c);
      }
    }
    li.append(chips);
    return li;
  }
  const { district, upazila } = pickUp;
  const back = el('button', 'linkbtn', `← ${s.stepBack}`); back.type = 'button'; back.id = 'pickBack';
  back.addEventListener('click', () => { pickUp = null; renderSuggest(); });
  li.append(back, el('p', null, fill(s.stepUnion, { u: upazilaName(district, upazila) })));
  const list = el('div', 'union-pick');
  const whole = el('button', 'btn'); whole.type = 'button';
  whole.append(el('b', null, `${upazilaName(district, upazila)} (${t().wholeUpazila})`));
  whole.addEventListener('click', () => openArea({ district, upazila, area: null }, null));
  list.append(whole);
  for (const a of localAreas(data.docs[district], upazila)) {
    const names = areaIndex.filter((i) => i.place.upazila === upazila && i.place.area?.bn === a.bn
      && (i.kind === 'village' || (i.kind === 'landmark' && i.named?.type === 'bazar') || i.kind === 'local'))
      .map((i) => i.village || i.named?.name_bn).filter(Boolean);
    const b = el('button', 'btn'); b.type = 'button';
    b.append(el('b', null, areaName(a)));
    if (names.length) b.append(el('small', null, [...new Set(names)].slice(0, 4).join(', ')));
    b.addEventListener('click', () => openArea({ district, upazila, area: a }, null));
    list.append(b);
  }
  li.append(list);
  return li;
}
// "জায়গাটা যোগ করতে বলুন" (#159): place + upazila (+ union); sent like a report, with the same limits.
let ask = { open: false, msg: '', busy: false };
function askBox(q, only, context) {
  const s = t(), li = el('li', 'fallback-box ask-place');
  if (!ask.open) {
    const b = el('button', 'btn', s.askTitle); b.type = 'button'; b.id = 'askOpen';
    b.addEventListener('click', () => { ask = { open: true, msg: '', busy: false }; renderSuggest(); $('askPlace')?.focus(); });
    li.append(b);
    return li;
  }
  const f = el('form', 'form ask-form'); f.noValidate = true;
  f.append(el('h3', null, s.askTitle), el('p', 'privacy', s.askText));
  const lab = (text, input) => { const l = el('label'); l.append(el('span', null, text), input); return l; };
  const place = el('input'); place.id = 'askPlace'; place.maxLength = 80; place.autocomplete = 'off';
  place.value = ask.place ?? norm(q);
  const up = el('select'); up.id = 'askUpazila';
  up.append(...[['', s.askPick], ...DISTRICTS.filter((d) => !only || d.key === only).flatMap((d) => upazilas(data.docs[d.key] || { unions: [], records: [] })
    .map((u) => [`${d.key}|${u.en}`, `${upazilaName(d.key, u.en)}, ${lang === 'bn' ? d.bn : d.en}`]))].map(([v, l]) => { const o = el('option', null, l); o.value = v; return o; }));
  up.value = ask.upazila ?? (context && context.place.upazila ? `${context.place.district}|${context.place.upazila}` : (pickUp ? `${pickUp.district}|${pickUp.upazila}` : ''));
  const un = el('select'); un.id = 'askUnion';
  const fillUnions = () => {
    const [dk, ue] = up.value.split('|');
    un.replaceChildren(...[['', s.askUnionNone], ...(dk && data.docs[dk] ? localAreas(data.docs[dk], ue).map((a) => [a.bn, areaName(a)]) : [])]
      .map(([v, l]) => { const o = el('option', null, l); o.value = v; return o; }));
    un.value = ask.union ?? (context?.place.area?.bn || '');
  };
  fillUnions();
  up.addEventListener('change', () => { ask.upazila = up.value; ask.union = ''; fillUnions(); });
  place.addEventListener('input', () => { ask.place = place.value; });
  un.addEventListener('change', () => { ask.union = un.value; });
  const send = el('button', 'send', ask.busy ? s.askSending : s.askSend); send.type = 'submit'; send.disabled = ask.busy; send.id = 'askSend';
  const msg = el('p', ask.msg === 'sent' ? 'msg plain' : 'msg', ask.msg ? s.askMsg[ask.msg] || s.askMsg.err : '');
  msg.id = 'askMsg'; msg.setAttribute('role', 'status'); msg.hidden = !ask.msg;
  f.append(lab(s.askPlaceLabel, place), lab(s.askUpazila, up), lab(s.askUnion, un), msg, send, el('p', 'privacy', s.askSignin));
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    const [dk, ue] = up.value.split('|');
    if ([...norm(place.value)].length < 2 || !dk) { ask.msg = 'need'; renderSuggest(); $('askMsg')?.focus(); return; }
    if (hasPhone(place.value)) { ask.msg = 'phone'; renderSuggest(); return; }
    ask.busy = true; ask.msg = ''; renderSuggest();
    auth.askPlace({ district: dk, upazila: ue, union: un.value, place: norm(place.value) }, $('askSend'), (code) => {
      ask.busy = false; ask.msg = code === 'cancel' ? '' : code;
      if (code === 'sent') { ask.place = ''; }
      renderSuggest(); $('askMsg')?.focus?.();
    });
  });
  li.append(f);
  return li;
}

/* ---------- contacts ---------- */
function callLink(num, label, red = false) {
  const a = el('a', `call${red ? ' red' : ''}`);
  a.href = `tel:${num}`;
  a.append(el('small', null, label), document.createTextNode(digits(num)));
  return a;
}
// Warning badges from the record's flags (CLAUDE.md data rules); the same on every row that shows a number.
function flagTags(r, tags = el('div', 'tags')) {
  for (const f of r.flags || []) if (t().flags[f]) tags.append(el('span', 'tag warn', t().flags[f]));
  return tags;
}
// Trust line (plan section 1): who checked, how, and when the next check is due. After the review time the number is not
// shown as verified: the row says so and, for emergency numbers, points to 999. Dates come from the data, never invented.
function verifyBits(r) {
  const v = review(r), V = t().verify, box = el('div', 'vfy');
  if (v.state === 'expired' || v.state === 'unknown') {
    box.classList.add('bad');
    box.append(el('span', 'tag warn', v.state === 'unknown' ? V.unknown : fill(V.expired, { date: fmtDate(v.checkedOn) })));
    if (isEmergency(r)) box.append(el('small', null, V.alt));
  } else {
    if (v.state === 'soon') box.append(el('span', 'tag warn', fill(V.soon, { date: fmtDate(v.nextOn) })), document.createTextNode(' '));
    box.append(el('small', null, fill(V.line, { by: V.by[v.by], method: V.method[v.method], next: fmtDate(v.nextOn) })));
  }
  return box;
}
// "Report a wrong number" (P18, issue #79): only on area numbers from data/ with a record id, in the districts the
// rules accept. National hotlines have no district, so they get no link. The tap opens the form; nothing is sent yet.
function reportLink(r) {
  const p = current && current.place;
  if (!p || p.outside || r.kind === 'national' || !r.id || !withPhone(r) || !REPORT_DISTRICTS.includes(p.district)) return null;
  const nm = [r.name_bn, r.designation_bn].filter(Boolean).join(', ') || r.office_bn || '';
  const b = el('button', 'linkbtn rep', LANG[lang].report.link); b.type = 'button';
  b.setAttribute('aria-label', fill(LANG[lang].report.linkLabel, { name: nm }));
  const area = p.area ? p.area.bn : (upazilas(data.docs[p.district]).find((x) => x.en === p.upazila)?.bn || p.upazila);
  b.addEventListener('click', () => auth.report(r, { district: p.district, area, areaLabel: [placeTitle(p), placeSub(p)].filter(Boolean).join(', ') }, b));
  return b;
}
// English mode: the post's English name from the fixed list in js/lang/en.json "posts". Each comma-separated part
// on the list is translated ("পুলিশ পরিদর্শক(নিঃ), অফিসার ইনচার্জ, হাতিয়া থানা" -> "Inspector (Unarmed), Officer-in-Charge (OC),
// হাতিয়া থানা"); stations, districts and names stay as the source wrote them; nothing is guessed (#108, #113).
function post(r) {
  const d = r.designation_bn;
  if (lang !== 'en' || !d) return d;
  const posts = LANG.en.posts || {}, full = d.normalize('NFC').trim();
  const en = (k) => (Object.hasOwn(posts, k) ? posts[k] : null);   // only the list's own entries, never "constructor" etc.
  if (en(full)) return en(full);
  const parts = full.split(',');
  if (!parts.some((part) => en(part.trim()))) return d;              // nothing on the list: exactly as the source wrote it
  return parts.map((part) => (en(part.trim()) ? part.replace(part.trim(), en(part.trim())) : part)).join(',');
}
function personRow(r) {
  const row = el('div', 'person');
  const info = el('div');
  const nm = r.kind === 'national' && lang === 'en' ? r.name_en : r.name_bn;
  info.append(el('span', 'name', nm || post(r) || r.office_bn || '—'));   // some pages give no name or post
  const role = [nm && r.designation_bn !== nm ? post(r) : '', r.office_bn].filter(Boolean).join(' · ');
  if (role && r.kind !== 'national') info.append(el('span', 'role', role));
  const tags = el('div', 'tags');
  if (r.ward_no) tags.append(el('span', 'tag', `${t().ward} ${digits(r.ward_no)}`));
  flagTags(r, tags);
  if (tags.children.length) info.append(tags);
  row.append(info);
  const calls = el('div', 'calls');
  (r.phones || []).slice(0, 2).forEach((p) => calls.append(callLink(p, t().call)));
  row.append(calls);
  if (r.source_url) {
    const src = el('p', 'src');
    const a = el('a', null, `${t().source} ↗`); a.href = r.source_url; a.target = '_blank'; a.rel = 'noopener';
    src.append(a, ` · ${t().checked} ${fmtDate(r.script_check?.on || r.checked_on || r.retrieved_on)}`);
    row.append(src, verifyBits(r));
  }
  const rep = reportLink(r);
  if (rep) { const line = el('p', 'rep-line'); line.append(rep); row.append(line); }
  return row;
}
function firstRow(what, r, red = false) {
  const row = el('div', 'first-row glass');
  const info = el('div');
  info.append(el('span', 'what', what));
  const who = r.kind === 'national' ? (lang === 'en' ? r.name_en : r.name_bn) : [r.name_bn, post(r)].filter(Boolean).join(', ');
  info.append(el('span', 'who', who));
  const tags = flagTags(r);
  if (tags.children.length) info.append(tags);
  if (r.source_url) {                     // every number shows its source and check date (CLAUDE.md data rules)
    const src = el('span', 'src');
    const a = el('a', null, `${t().source} ↗`); a.href = r.source_url; a.target = '_blank'; a.rel = 'noopener';
    src.append(a, ` · ${t().checked} ${fmtDate(r.script_check?.on || r.checked_on || r.retrieved_on)}`);
    info.append(src, verifyBits(r));
  }
  const rep = reportLink(r);
  if (rep) info.append(rep);
  row.append(info, callLink(r.phones[0], t().call, red));
  return row;
}

// The first local number of a contact group (not a national hotline), or undefined.
const pickContact = (groups, id) => (groups.find((x) => x.id === id)?.items || []).find((r) => withPhone(r) && r.kind !== 'national');
// "Call these first": 999, then the police, then the local leader (area page and home, #105).
function firstRows(p, groups) {
  const rows = [];
  const nat = (id) => data.national.find((n) => n.id === id);
  rows.push(firstRow(t().what.emergency, nat('national-emergency-999'), true));
  if (groups) {
    const pick = (id) => pickContact(groups, id);
    const police = pick('police');
    if (police) rows.push(firstRow(t().what.police, police));
    if (p.area && pick('tourist_police') && p.district === 'coxsbazar') rows.push(firstRow(t().what.tourist_police, nat('tourist-police-helpline')));
    const local = p.area?.type === 'municipality' ? pick('town') : pick('local');
    if (local) rows.push(firstRow(p.area?.type === 'municipality' ? t().what.town : t().what.local, local));
    else { const uno = pick('administration'); if (uno) rows.push(firstRow(t().what.administration, uno)); }
  }
  return rows;
}

function renderArea() {
  closeInlineMaps();
  helpMapPosition = null; areaMapPosition = null;
  const p = current.place;
  const groups = p.outside ? null : areaContacts(data, p);
  const nat = (id) => data.national.find((n) => n.id === id);   // the national hotlines of the "more help" list (an outside position used to stop here: nat was only defined in firstRows)
  $('youAreIn').textContent = p.outside ? t().outsideTitle : t().youAreIn;
  $('placeName').textContent = p.outside ? `${digits(current.pos.lat.toFixed(4))}, ${digits(current.pos.lon.toFixed(4))}` : placeTitle(p);
  $('placeSub').textContent = p.outside ? '' : placeSub(p);
  $('outside').hidden = !p.outside;
  $('outside').textContent = t().outside;

  const note = p.placeId && data.docs[p.district].places.find((x) => x.id === p.placeId);
  $('placeNote').hidden = !note;
  if (note) $('placeNote').textContent = note.how_to_report_bn;
  renderAutoNote();
  showWhere();

  // share
  $('share').hidden = !current.pos;
  if (current.pos) {
    const link = helpLink(current.pos, current.pos.at || Date.now());
    const msg = fill(t().shareMsg, { link });
    const wa = el('a', 'btn', t().wa); wa.href = `https://wa.me/?text=${encodeURIComponent(msg)}`; wa.target = '_blank'; wa.rel = 'noopener';
    const sms = el('a', 'btn', t().smsShort); sms.href = `sms:?&body=${encodeURIComponent(msg)}`;
    const map = el('button', 'btn', t().bipod.map); map.type = 'button'; map.id = 'shareMap';
    map.dataset.label = t().bipod.map; map.dataset.hideLabel = t().bipod.hideMap;
    map.setAttribute('aria-expanded', 'false'); map.setAttribute('aria-controls', 'shareMapView');
    areaMapPosition = current.pos;
    map.addEventListener('click', () => toggleInlineMap(map, $('shareMapView'), areaMapPosition));
    $('shareMapView').setAttribute('aria-label', t().bipod.mapLabel);
    const copy = el('button', 'btn', t().copy); copy.type = 'button';
    copy.addEventListener('click', () => navigator.clipboard?.writeText(msg).then(() => { copy.textContent = t().copied; }, () => {}));
    const fam = el('button', 'btn violet', t().sendFamily); fam.type = 'button';
    fam.addEventListener('click', () => openSos(current.pos));
    $('shareBtns').replaceChildren(fam, wa, sms, copy, map);
  }

  $('firstList').replaceChildren(...firstRows(p, groups));

  // more help
  const more = $('moreList');
  more.replaceChildren();
  const list = groups
    ? groups.filter((gr) => gr.id !== 'emergency')
    : [{ id: 'helplines', items: NATIONAL_EVERYWHERE.slice(1).map(nat).filter(Boolean) }];
  for (const gr of list) {
    const items = gr.items;
    const callable = items.filter(withPhone).length;
    const d = el('details', 'cat');
    const s = el('summary');
    s.append(el('span', null, t().groups[gr.id] || gr.id), el('span', 'count', digits(callable)));
    d.append(s);
    const body = el('div', 'cat-body');
    if (gr.fallback) body.append(el('p', 'fallback', t().fallback));
    if (gr.noNumbers) body.append(el('p', 'fallback', t().noNumbers));
    const sorted = [...items].sort((a, b) => withPhone(b) - withPhone(a));
    sorted.forEach((r, i) => { const row = personRow(r); if (i >= VISIBLE) row.hidden = true; body.append(row); });
    if (sorted.length > VISIBLE) {
      const b = el('button', 'btn showall', fill(t().showAll, { n: digits(sorted.length) })); b.type = 'button';
      b.addEventListener('click', () => { body.querySelectorAll('.person[hidden]').forEach((x) => { x.hidden = false; }); b.remove(); });
      body.append(b);
    }
    d.append(body);
    more.append(d);
  }
  if (!groups) more.firstChild.open = true;
  showVolunteers(p);
}

/* ---------- the public volunteer list of the district (#435) ---------- */
// After the official contacts, and only when this visit is already signed in (nothing is loaded or asked for a guest). Offline,
// signed out or on an error the section stays hidden: no "none" that could look like "nobody can help".
let volSeq = 0;
async function showVolunteers(p) {
  const sec = $('volSec'), seq = ++volSeq;
  sec.hidden = true; $('volList').replaceChildren();
  if (p.outside || !auth.signedIn?.()) return;
  const list = await auth.volunteers(p.district);
  if (seq !== volSeq || !list || !list.length) return;
  const w = LANG[lang].auth.ws;
  $('volTitle').textContent = w.vlAreaTitle; $('volNote').textContent = w.vlAreaNote;
  $('volList').replaceChildren(...list.map((v) => {
    const row = el('div', 'vol-row');
    row.append(el('b', null, v.name), el('small', null, `${upazilaName(v.district, v.upazila) || v.upazila}`));
    if (v.about) row.append(el('p', 'small', `${w.vlHelps} ${v.about}`));
    const rep = el('button', 'linkbtn', w.vlReport); rep.type = 'button';
    rep.addEventListener('click', async () => {
      if (!window.confirm(fill(w.vlReportAsk, { n: v.name }))) return;
      try { await auth.reportVolunteer(v.id); row.remove(); showToast(w.vlReported); if (!$('volList').children.length) $('volSec').hidden = true; }
      catch (e) { showToast(e && e.code === 'limit-day' ? w.vlReportLimitDay : e && e.code === 'limit-wait' ? w.vlReportLimitWait : w.vlReportErr); }
    });
    row.append(rep);
    return row;
  }));
  sec.hidden = false;
}

/* ---------- views ---------- */
// Both location-result and family SOS maps use the same in-page GPS point.
function closeInlineMaps() {
  if (helpMapInstance) { helpMapInstance.remove(); helpMapInstance = null; }
  for (const [buttonId, boxId] of [['helpMap', 'helpMapView'], ['shareMap', 'shareMapView']]) {
    const box = $(boxId);
    if (box) { box.hidden = true; box.replaceChildren(); }
    const button = $(buttonId);
    if (button) {
      button.disabled = false;
      button.setAttribute('aria-expanded', 'false');
      button.textContent = button.dataset.label || t().bipod.map;
    }
  }
}
async function toggleInlineMap(button, box, pos) {
  if (!box.hidden) { closeInlineMaps(); return; }
  closeInlineMaps();
  if (!pos) return;
  box.hidden = false;
  box.replaceChildren(el('p', 'note', t().bipod.mapLoading));
  button.disabled = true;
  button.textContent = button.dataset.hideLabel || t().bipod.hideMap;
  button.setAttribute('aria-expanded', 'true');
  try {
    if (!navigator.onLine) { box.replaceChildren(el('p', 'note', t().live.mapOffline)); return; }
    const L = await near.loadLeaflet();
    if (box.hidden || box.closest('.page')?.hidden) return;
    box.replaceChildren();
    const map = L.map(box, { zoomControl: true, tap: true }).setView([pos.lat, pos.lon], 16);
    helpMapInstance = map;
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
    const accuracy = Number(pos.accuracy);
    if (Number.isFinite(accuracy) && accuracy > 0) {
      const ring = L.circle([pos.lat, pos.lon], { radius: accuracy, weight: 2, fillOpacity: 0.12 }).addTo(map);
      map.fitBounds(ring.getBounds(), { padding: [24, 24], maxZoom: 17 });
    }
    const pin = el('span', 'mk-me');
    L.marker([pos.lat, pos.lon], { icon: L.divIcon({ className: 'mk-wrap', html: pin, iconSize: [22, 22], iconAnchor: [11, 11] }), title: t().bipod.mapPin })
      .addTo(map).bindTooltip(el('span', null, t().bipod.mapPin), { permanent: true, direction: 'top', className: 'mk-tip', offset: [0, -12] });
    requestAnimationFrame(() => { if (helpMapInstance === map) map.invalidateSize(); });
  } catch {
    if (!box.hidden && !box.closest('.page')?.hidden) box.replaceChildren(el('p', 'note', t().live.mapFailed));
  } finally { button.disabled = false; }
}
// Every view opens at the top with a short fade (no fade under prefers-reduced-motion, see index.html).
function showView(name) {
  closeInlineMaps();
  helpMapPosition = null; areaMapPosition = null;
  for (const view of ['home', 'area', 'sos', 'help', 'prepare', 'acct', 'ws', 'cat', 'dakun', 'provide', 'live']) $(view).hidden = name !== view;
  if (name !== 'cat') near?.close();   // the category map is closed when another page opens
  if (name !== 'dakun') dakun?.close();
  if (name !== 'live') live?.close();   // the family map stops listening; an active share keeps sending
  // One sidebar for home and the area page (#108): it moves with the view; CSS shows it only on wide screens.
  const rail = $('rail');
  // After the content (999 first for keyboards and screen readers); CSS puts it on the left.
  if (name === 'area' && rail.parentElement !== $('area')) { $('area').append(rail); rail.hidden = false; }
  if (name === 'home') {
    if (rail.parentElement === $('area')) $('home').querySelector('.shell').append(rail);
    rail.hidden = !rail.dataset.pages.split(' ').includes($('main').dataset.page);   // only on home, never on numbers, guide, about…
  }
  const v = $(name);
  v.classList.remove('page-in'); void v.offsetWidth; v.classList.add('page-in');   // restart the fade
  window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
}
/* ---------- saved area (#147): the last area on this phone, name only, never coordinates ---------- */
// sc-last = { district, upazila, area, [placeId, label], src: 'loc' | 'auto' | 'saved', on: <time it was opened> }.
// With "এলাকা মনে রাখবেন না" on, the area lives only in memory and is gone after a reload.
const NO_AREA = 'sc-no-area';
let memLast = null;
const remembers = () => store.get(NO_AREA) !== '1';
function getLast() {
  if (!remembers()) return memLast;
  try { return JSON.parse(store.get('sc-last') || 'null'); } catch { return null; }
}
function saveLast(place, src) {
  near?.forget();                                // the newest area counts on home and in the categories too
  const { pos, ...name } = place;                 // never a position, only the area's names and ids
  memLast = { ...name, src, on: Date.now() };
  if (remembers()) store.set('sc-last', JSON.stringify(memLast));
}
function clearLast() { memLast = null; try { localStorage.removeItem('sc-last'); } catch {} }
// The pin only for an area just found by location (or while auto location is on); otherwise it is a saved area.
const justFound = (p) => Boolean(p && ((p.src === 'auto' && autoLoc.isOn()) || (p.src === 'loc' && Date.now() - p.on < 3600000)));
function daysAgo(on) {
  if (!on) return '';
  const day = (t) => Math.floor((t - new Date(t).getTimezoneOffset() * 60000) / 86400000);   // local calendar days
  const n = Math.max(0, day(Date.now()) - day(on));
  return n === 0 ? t().today : fill(n === 1 ? t().dayAgo : t().daysAgo, { x: digits(n) });
}

// Opening an area = going to its address (#/area/...); the router then calls showArea.
function openArea(place, pos) { go(areaPath(place), { place, pos }); }
function showArea(place, pos) {
  current = { place, pos };
  // While auto location is on, the saved area is where the person is: looking at another area does not replace it (#105).
  // Opening the same area again (reload, "আগের এলাকা", My area) keeps how and when it was found, so a pin stays a pin (#147).
  const old = getLast();
  const again = !pos && old?.src && samePlace(old, place);   // an old entry without src is upgraded
  if (!place.outside && !again && (!autoLoc.isOn() || !old)) saveLast(place, pos ? 'loc' : 'saved');
  renderChip();
  renderArea();
  showView('area');
}
function goHome() {
  $('areaInput').value = '';
  closeSuggest();
  go('');
}

/* ---------- pages (issue #71): hash addresses inside index.html, so they also work offline ---------- */
// #/ home · #/numbers · #/area (search) · #/area/<district>/<upazila>[/<union or town>[/<place id>]] · #/send
// #/guide · #/about · #/faq · #/account · #/help/<lat>,<lng>,<time>[,<situation>] (বিপদ বার্তা, #134). Anything else opens home. The home sections carry data-pages="..."
// in index.html: each page shows the sections that list its name, so no content or id is copied.
const PAGES = ['home', 'numbers', 'area', 'send', 'guide', 'about', 'faq', 'account', 'help', 'prepare', 'c', 'dakun', 'provide', 'live', 'track', 'ack'];
const HEADING = { home: 'homeTitle', numbers: 'numbersTitle', area: 'areaPageTitle', guide: 'guidePageTitle', about: 'aboutTitle', faq: 'faqTitle' };
let pending = null;          // what the tap wants (e.g. the place with its name, or "ask for location"), used once
let firstRoute = true;       // the first page after loading does not move focus
let routeMsg = false;        // the "area not found" line is showing
let pageTitle = () => '';
const slug = (s) => norm(s).toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// The new addresses (A2, #257): #/today, #/near, #/sos and #/search are what people see; inside, the pages keep their
// old names (home, area, send). Old addresses (#/, #/home, #/area, #/send) still open the same page.
const PUBLIC = { '': 'today', home: 'today', area: 'near', send: 'sos' };
const INTERNAL = { today: 'home', near: 'area', sos: 'send', search: 'area' };
function go(path, intent = null) {
  pending = intent;
  const hash = `#/${Object.hasOwn(PUBLIC, path) ? PUBLIC[path] : path}`;
  if (location.hash === hash) route(); else location.hash = hash;
}
// Address of a place, built from the ids already in the data: district key, upazila and union names, place id.
function areaPath(p) {
  if (p.outside) return 'area/outside';
  const parts = ['area', p.district, slug(p.upazila)];
  const doc = data?.docs[p.district];
  if (p.area && doc) {
    const all = localAreas(doc, p.upazila);
    const full = all.find((a) => a.type === p.area.type && a.bn === norm(p.area.bn));
    if (full?.type === 'union' && full.en) parts.push(slug(full.en));
    else if (full?.type === 'municipality') {
      const i = all.filter((a) => a.type === 'municipality').indexOf(full);
      parts.push(i ? `town-${i + 1}` : 'town');
    }
  }
  if (p.placeId && parts.length === 4) parts.push(p.placeId);
  return parts.join('/');
}
// The place for an address, or null when it is not in the data.
function placeFromPath([dkey, upz, areaSlug, placeId]) {
  const doc = data?.docs[dkey];
  if (!doc || !upz) return null;
  const u = upazilas(doc).find((x) => slug(x.en) === upz);
  if (!u) return null;
  const place = { district: dkey, upazila: u.en, area: null };
  if (!areaSlug) return place;
  const all = localAreas(doc, u.en);
  const towns = all.filter((a) => a.type === 'municipality');
  const m = /^town(?:-(\d+))?$/.exec(areaSlug);
  place.area = m ? towns[(m[1] ? Number(m[1]) : 1) - 1] : all.find((a) => a.type === 'union' && a.en && slug(a.en) === areaSlug);
  if (!place.area) return null;
  const named = placeId && (doc.places || []).find((x) => x.id === placeId && norm(x.union_bn) === place.area.bn);
  if (named) { place.placeId = named.id; place.label = lang === 'bn' ? named.name_bn : named.name_en || named.name_bn; }
  return place;
}
function readHash() {
  return location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map((s) => { try { return decodeURIComponent(s); } catch { return s; } });
}
// Home and the pages made of home sections.
function showPage(page) {
  $('main').dataset.page = page;
  document.querySelectorAll('#home [data-pages]').forEach((e) => { e.hidden = !e.dataset.pages.split(' ').includes(page); });
  if (!$('iconSrc').hidden) $('iconSrc').open = false;   // sources folded on every page; one tap opens them
  if (page === 'home') { renderRecent(); renderHome(); }
  if (page === 'numbers') renderDirectory();
  showView('home');
}
function setTitle() { const x = pageTitle(); document.title = x ? `${x} · SafeConnect` : 'SafeConnect'; }
function finish(tab, title, headingId, intent) {
  activeTab = tab; markTab();
  pageTitle = title; setTitle();
  if (!firstRoute) $(headingId)?.focus({ preventScroll: true });
  firstRoute = false;
  intent?.after?.();
}
async function route() {
  let intent = pending; pending = null;
  if (routeMsg) { msg(''); routeMsg = false; }
  let [name = 'today', ...rest] = readHash();
  // an old address or a bare one shows its page under the new address, so a shared or bookmarked link never breaks
  if (!rest.length && (['', '#', '#/'].includes(location.hash) || Object.hasOwn(PUBLIC, name))) {
    name = PUBLIC[name] || name; history.replaceState(null, '', `#/${name}`);
  }
  let search = false;
  if (name === 'search') { search = true; history.replaceState(null, '', '#/near'); }
  name = Object.hasOwn(INTERNAL, name) ? INTERNAL[name] : name;
  if (!PAGES.includes(name)) { history.replaceState(null, '', '#/today'); name = 'home'; rest = []; }
  if (search && !intent?.after) intent = { ...intent, after: () => $('areaInput').focus({ preventScroll: true }) };
  const titleOf = (key) => () => P().titles[key];
  if (name === 'area' && rest.length) {
    const path = ['area', ...rest].join('/');
    const same = current && areaPath(current.place) === path;
    const place = intent?.place || (same ? current.place : placeFromPath(rest));
    if (place) {
      $('main').dataset.page = 'place';
      showArea(place, intent ? intent.pos : same ? current.pos : null);
      finish('home', () => (current.place.outside ? t().outsideTitle : placeTitle(current.place)), 'placeName', intent);
      return;
    }
    // Not in the data (old link, typo): home with a calm line, never an empty page.
    history.replaceState(null, '', '#/today');
    showPage('home');
    msg(P().notFound); routeMsg = true;
    finish('home', titleOf('home'), 'homeTitle', null);
    return;
  }
  if (name === 'c') {
    // categories near the person, all 64 districts (R1, #267): #/c, #/c/<category>, #/c/<category>/<place id>
    $('main').dataset.page = 'cat';
    showView('cat');
    await near.show($('cat'), rest);
    finish('home', () => near.title(rest), 'catTitle', intent);
    syncArea();
    return;
  }
  if (name === 'dakun') {
    // সেবা ডাকুন (R3, #267): the eight services, the live map, the bill; Firebase loads only when it is needed
    $('main').dataset.page = 'dakun';
    showView('dakun');
    activeTab = 'dakun'; markTab();
    const at = location.hash;
    await dakun.show($('dakun'));
    if (location.hash !== at) return;
    finish('dakun', () => dakun.title(), 'dakunTitle', intent);
    syncArea();
    return;
  }
  if (name === 'ack') {
    // #/ack/<id>: a family member confirms they saw an SOS (needs sign-in; js/sos/sosack.js)
    $('main').dataset.page = 'ack';
    showView('live');
    activeTab = null; markTab();
    const at = location.hash;
    await sosAck.page($('live'), rest[0]);
    if (location.hash !== at) return;
    finish(null, () => sosAck.title(), 'ackTitle', intent);
    return;
  }
  if (name === 'live' || name === 'track') {
    // SRS FR09-FR11: #/live shares this phone's location; #/track/<id> is the family view (no sign-in)
    $('main').dataset.page = name;
    showView('live');
    activeTab = name === 'live' ? 'send' : null; markTab();
    const at = location.hash;
    if (name === 'live') await live.show($('live')); else await live.track($('live'), rest[0]);
    if (location.hash !== at) return;
    finish(name === 'live' ? 'send' : null, () => live.title(name), name === 'live' ? 'liveTitle' : 'trackTitle', intent);
    return;
  }
  if (name === 'provide') {
    // সেবা দিন (R4, #267): apply, go online, take calls, the bill; approvals and rates for an admin
    $('main').dataset.page = 'provide';
    showView('provide');
    activeTab = 'account'; markTab();          // the tab now; the page may wait for Firebase
    const at = location.hash;
    await provide.show($('provide'));
    if (location.hash !== at) return;          // the person went on meanwhile: that page finishes itself
    finish('account', () => provide.title(), 'provideTitle', intent);
    syncArea();
    return;
  }
  if (name === 'send') {
    // #/sos shows the six kinds of help; #/sos/<kind> shows only that kind. Moving between them only redraws the part
    // below the call and SOS buttons: the SOS message, the location and a running live share are left alone.
    $('main').dataset.page = 'send';
    const kind = CAT_IDS.includes(rest[0]) ? rest[0] : '';
    if (rest.length && (rest.length > 1 || !kind)) history.replaceState(null, '', kind ? `#/sos/${kind}` : '#/sos');
    const redraw = !$('sos').hidden && !intent;
    sosKind = kind;
    if (redraw) paintSosView(); else showSos(intent?.pos || null, Boolean(intent?.ask));
    finish('send', titleOf('send'), kind ? 'sosCatTitle' : 'sosTitle', intent);
    return;
  }
  if (name === 'prepare') {
    $('main').dataset.page = 'prepare';
    showPrepare();
    finish(null, titleOf('prepare'), 'prepTitle', intent);
    return;
  }
  if (name === 'help') {
    $('main').dataset.page = 'help';
    showHelp(rest[0]);
    finish(null, titleOf('help'), 'helpPageTitle', intent);
    return;
  }
  if (name === 'account') {
    $('main').dataset.page = 'account';
    // Never loads Firebase by itself (issue #73): only a tap that brought the person here may.
    auth.open(intent);
    finish('account', titleOf('account'), $('ws').hidden ? 'acctTitle' : 'wsTitle', intent);
    return;
  }
  showPage(name);
  finish(['numbers', 'area'].includes(name) ? 'home' : name, titleOf(name), HEADING[name], intent);
}
// Header area chip: the last opened area (saved on this phone only), or "choose your area".
const CHIP_ICON = { pin: 'pin', saved: 'saved' };
function renderChip() {
  const last = getLast();
  const h = P().head;
  // R2: an area in any of the 64 districts (js/location/near.js) unless it is the saved pilot area itself
  const nearName = homeState?.a && !(last && data?.docs[last.district] && near.sameUpazila(last, homeState.a)) ? near.label(homeState.a) : '';
  const known = !nearName && !!(last && data && data.docs[last.district]);
  const found = known && justFound(last);
  const name = nearName || (known ? placeTitle(last) : h.chipEmpty);
  // Phones show a short name: "Ukhia", not "Ukhia (whole upazila)"; "জালিয়াপালং", not "জালিয়াপালং ইউনিয়ন" (#108).
  const short = known ? name.replace(/\s*\([^)]*\)\s*$/, '').replace(/\s+(ইউনিয়ন|পৌরসভা|union|municipality|pourashava)$/i, '') : name;
  // Pin = just found here; bookmark + "সেভ করা:" = an area saved earlier or searched (#147).
  // With "এলাকা মনে রাখবেন না" on, nothing is kept, so the chip does not say "সেভ করা".
  const saved = (n) => (known && !found && remembers() ? fill(t().savedChip, { n }) : n);
  $('areaChipT').textContent = saved(name);
  $('areaChipShort').textContent = saved(short);
  $('areaChip').querySelector('svg:not(.chev)').replaceWith(lineIcon(CHIP_ICON[known && !found ? 'saved' : 'pin']));
  $('areaChip').dataset.kind = known ? (found ? 'found' : 'saved') : 'none';
  $('areaChip').title = saved(name);
  $('areaChipS').textContent = nearName ? P().near.home.yourArea : h.chipSub;
  // Sidebar "My area" card (#108): the area's name, and what a tap does
  $('hcAreaT').textContent = name;
  $('hcAreaS').textContent = known ? t().auto.allNumbers : '';
}
// Sidebar "My area": opens the last area, or the area finder when none is saved yet.
function openMyArea() {
  const last = getLast();
  if (last && data && data.docs[last.district]) openArea(last, null); else findArea('');
}
function renderRecent() {
  renderChip();
  const last = getLast();
  const b = $('recentBtn'), x = $('recentClear');
  $('noAreaLabel').textContent = t().noArea;
  $('noArea').checked = !remembers();
  if (!last || !data || !data.docs[last.district]) { b.hidden = true; x.hidden = true; return; }   // home can open before the data is loaded
  const ago = daysAgo(last.on);
  b.textContent = ago ? fill(t().recentAgo, { n: placeTitle(last), d: ago }) : fill(t().recent, { n: placeTitle(last) });
  b.onclick = () => openArea(last, null);
  b.hidden = false;
  x.textContent = t().clearArea; x.setAttribute('aria-label', t().clearAreaLabel);
  x.hidden = false;
}
$('recentClear').addEventListener('click', () => {
  clearLast();
  renderRecent(); refreshHome(); renderAutoNote();
  showToast(t().areaCleared);
  $('areaInput').focus({ preventScroll: true });
});
$('noArea').addEventListener('change', () => {
  if ($('noArea').checked) {
    const keep = getLast();                       // this visit still knows it; nothing stays on the phone
    store.set(NO_AREA, '1'); try { localStorage.removeItem('sc-last'); } catch {}
    memLast = keep;
  } else {
    try { localStorage.removeItem(NO_AREA); } catch {}
    if (memLast) store.set('sc-last', JSON.stringify(memLast));
  }
  renderRecent();
});

/* ---------- where the map puts you (M1.2) ---------- */
// Upazila boundary + nearest union centre for a real phone position. Loads the district file on demand (it is in the offline
// list); a failure or a missing file only shows a plain message and never touches the contacts or the emergency flow.
const areaPoly = createAreaPolygons();
let whereToken = 0;
function showWhere() {
  const box = $('where'), pos = current && current.pos, mine = ++whereToken;
  if (!pos || pos.demo) { box.hidden = true; box.replaceChildren(); return; }
  const contact = current.place && !current.place.outside ? { district: current.place.district, upazila: current.place.upazila } : null;
  whereAmI(pos, areaPoly, contact).then((m) => {
    if (mine === whereToken && current && current.pos === pos) renderWhere(box, m, t().where, { lang, num: digits, fill });
  }).catch(() => { if (mine === whereToken) { box.hidden = true; box.replaceChildren(); } });
}

/* ---------- location ---------- */
function msg(text) { $('locMsg').textContent = text; $('locMsg').hidden = !text; }
function resolvePlace(pos) {
  const found = locations && nearestPlace(locations, pos);
  if (!found) return { outside: true, estimate: nearestUpazilaCentre(upazilaCentres, pos) };
  const place = { district: found.district, upazila: found.upazila, area: found.area };
  const doc = data.docs[found.district];
  const named = found.area && (doc.places || []).find((x) => norm(x.union_bn) === found.area.bn);
  if (named) place.placeId = named.id;
  if (found.area) {
    const full = localAreas(doc, found.upazila).find((a) => a.type === found.area.type && a.bn === found.area.bn);
    if (full) place.area = full;
  }
  return place;
}
// lastFix.at is the time the phone took the fix, so a help link made from it shows the real age (#143).
function applyPosition(pos) { lastFix = { pos, at: pos.at || Date.now() }; openArea(resolvePlace(pos), pos); }
function demoPicks() {
  if (!locations) return [];
  const picks = [
    [locations.municipalities.find((m) => m.municipality_bn.includes('চৌমুহনী')), 'chowmuhani'],
    [locations.unions.find((u) => u.union_en === 'Jaliapalong'), 'inani'],
    [locations.unions.find((u) => u.district === 'Noakhali' && u.upazila_en === 'Hatiya'), 'hatiya'],
    [{ lat: 23.8103, lon: 90.4125 }, 'dhaka'],
  ].filter(([p]) => p);
  return picks;
}
function fillDemo(box, textEl, chipsEl, onPick) {
  if (!locations) return;
  textEl.textContent = t().demo;
  chipsEl.replaceChildren(...demoPicks().map(([p, name]) => {
    const b = el('button', 'chip', t().demoPlaces[name]); b.type = 'button';
    b.addEventListener('click', () => onPick({ lat: p.lat + 0.004, lon: p.lon - 0.003, accuracy: 20, demo: true }));
    return b;
  }));
  box.hidden = false;
}
function showDemo() { fillDemo($('demo'), $('demoText'), $('demoChips'), applyPosition); }
async function locate() {
  if (store.get('sc-near-tapped') !== '1') {          // first tap: the welcome has done its job; auto location may be offered now (#108)
    store.set('sc-near-tapped', '1'); store.set('sc-welcomed', '1'); $('welcome').hidden = true; renderMyArea();
  }
  if ($('main').dataset.page !== 'home') go('');   // the location messages and the demo are on home
  const btn = $('locateBtn');
  btn.setAttribute('aria-busy', 'true');
  msg(t().locating);
  try {
    const pos = await getPosition();
    msg('');
    applyPosition(pos);
  } catch (err) {
    msg(t()[err.code] || t().unavailable);
    showDemo();
  } finally {
    btn.removeAttribute('aria-busy');
  }
}

/* ---------- auto location, opt-in (issue #105) ---------- */
// Only the area is saved ("sc-last", as before); the position stays in memory (lastFix) for "Send location".
let autoMsg = '';                 // last problem to show under the switch: 'denied' | 'unavailable' | 'timeout' | 'unsupported'
let autoAsking = false;           // the explanation is open, before the browser asks
let autoFocus = '';               // id to focus after the next redraw
const autoRedraw = {};            // prefix -> redraw function of each place that shows the switch (home, workspace)
const autoLoc = createAutoLoc({
  store,
  onPosition: (pos) => { lastFix = { pos, at: pos.at }; },   // memory only, for "Send location"
  onFix: autoFix,
  onError: (code) => { autoMsg = code; autoChanged(); },
});
function lastPlace() {
  const p = getLast();
  return p && data && data.docs[p.district] ? p : null;
}
const samePlace = (a, b) => a.district === b.district && a.upazila === b.upazila && (a.area?.bn || '') === (b.area?.bn || '');
function autoFix(pos) {
  if (autoMsg) { autoMsg = ''; autoChanged(); }
  if (!data) return;
  const place = resolvePlace(pos);
  const old = lastPlace();
  if (place.outside) return;
  if (old && samePlace(old, place)) {                    // already the saved area: now it is where the person is (#147)
    if (old.src !== 'auto') { saveLast(place, 'auto'); renderRecent(); }
    return;
  }
  saveLast(place, 'auto');
  renderRecent(); refreshHome(); renderAutoNote();   // header chip, sidebar card, home list, area note; never leaves the page
  showToast(fill(old ? t().auto.changed : t().auto.found, { n: placeTitle(place) }));   // "changed" only for a real change
}
// Area page: auto location is on and the person is looking at another area by hand (#99).
function renderAutoNote() {
  const p = current?.place, mine = lastPlace(), a = t().auto;
  const show = !!(p && !p.outside && mine && autoLoc.isOn() && !samePlace(mine, p));
  $('autoNote').hidden = !show;
  if (!show) return;
  $('autoNoteText').textContent = a.otherArea;
  $('autoNoteBtn').textContent = a.toSwitch;
}
// Opens home and puts focus on the switch.
function goToSwitch() {
  go('', { after: () => { const sw = $('homeAutoSw'); if (sw) { sw.scrollIntoView({ block: 'center' }); sw.focus({ preventScroll: true }); } } });
}
// Redraw every place that shows the switch (and the area-page note), then move focus where the person expects it.
function autoChanged() {
  const f = autoFocus; autoFocus = '';
  renderAutoNote();                     // e.g. the browser blocked location: the setting is off, so the note goes
  Object.entries(autoRedraw).forEach(([prefix, redraw]) => { if (prefix === 'home' || $(`${prefix}AutoSw`)) redraw(); });   // Settings only while shown
  if (f && $(f)) $(f).focus();
}
function enableAuto() {
  store.set('sc-autoloc-asked', '1');
  autoAsking = false; autoMsg = '';
  autoLoc.turnOn();
  autoChanged();
}
// The switch, the explanation before the browser asks, and any problem; the same on home and in Settings.
function autoSwitch(prefix, redraw) {
  autoRedraw[prefix] = redraw;
  const a = t().auto, on = autoLoc.isOn();
  const row = el('div', 'switch');
  const txt = el('div');
  const label = el('label', null, a.title); label.htmlFor = `${prefix}AutoSw`;
  const help = el('small', null, on ? a.helpOn : a.helpOff); help.id = `${prefix}AutoHelp`;
  txt.append(label, help);
  const sw = el('input', 'toggle');
  sw.type = 'checkbox'; sw.id = `${prefix}AutoSw`; sw.setAttribute('role', 'switch'); sw.setAttribute('aria-describedby', help.id);
  sw.checked = on;
  sw.addEventListener('change', () => {
    if (sw.checked) { sw.checked = false; autoAsking = true; autoFocus = `${prefix}AutoYes`; }   // explain first
    else { autoLoc.turnOff(); autoMsg = ''; autoFocus = sw.id; }
    autoChanged();
  });
  row.append(txt, sw);
  const out = [row];
  if (autoAsking && !on) {
    const ask = el('div', 'auto-ask');
    const yes = el('button', 'btn violet', a.allow); yes.type = 'button'; yes.id = `${prefix}AutoYes`;
    yes.addEventListener('click', () => { autoFocus = sw.id; enableAuto(); });
    const no = el('button', 'btn', a.notNow); no.type = 'button';
    no.addEventListener('click', () => { autoAsking = false; autoFocus = sw.id; autoChanged(); });
    const btns = el('div', 'row'); btns.append(yes, no);
    const why = el('p', null, a.explain); why.id = `${prefix}AutoWhy`;
    yes.setAttribute('aria-describedby', why.id);       // screen readers read the explanation with "Yes"
    ask.append(why, btns);
    out.push(ask);
  }
  if (autoMsg) {
    const m = el('p', autoMsg === 'denied' || autoMsg === 'unsupported' ? 'offline-note' : 'si-note', a[autoMsg] || a.unavailable);
    m.setAttribute('role', 'status');
    out.push(m);
    if (autoMsg === 'denied' || autoMsg === 'unsupported') {
      const pick = el('button', 'btn', P().head.chipEmpty); pick.type = 'button';
      pick.addEventListener('click', () => findArea(''));
      out.push(pick);
    }
  }
  return out;
}
// Home: one-time question, then "Call these first" for the last area (or how to choose one), and the switch.
function renderMyArea() {
  const box = $('myArea');
  if (!data) { box.replaceChildren(); return; }        // empty = not shown (CSS), until the data is here
  const keep = box.contains(document.activeElement) ? document.activeElement.id : '';
  const a = t().auto, p = homeState ? homeState.place : lastPlace();
  if (homeState?.a && !p) { box.replaceChildren(); return; }   // another district: its numbers are in #homeNums
  const kids = [];
  // The question comes only after the first "Find help near me" tap, never together with the welcome (#108).
  if (store.get('sc-near-tapped') === '1' && store.get('sc-autoloc-asked') !== '1' && !autoLoc.isOn() && !autoAsking) {
    const card = el('div', 'welcome');
    const yes = el('button', 'btn violet', a.allow); yes.type = 'button'; yes.id = 'askAutoYes';
    yes.addEventListener('click', () => { autoFocus = 'homeAutoSw'; enableAuto(); });
    const no = el('button', 'btn', a.notNow); no.type = 'button'; no.id = 'askAutoNo';
    no.addEventListener('click', () => { store.set('sc-autoloc-asked', '1'); autoFocus = 'homeAutoSw'; autoChanged(); });
    const btns = el('div', 'row'); btns.append(yes, no);
    const why = el('p', null, a.explain); why.id = 'askAutoWhy';
    yes.setAttribute('aria-describedby', why.id);
    card.append(el('h3', null, a.askTitle), why, btns);
    kids.push(card);
  }
  const head = el('div', 'row-head');
  const h = el('h2', null, p ? fill(a.firstFor, { n: placeTitle(p) }) : a.noArea); h.id = 'myAreaTitle';
  head.append(h);
  kids.push(head);
  if (p) {
    const list = el('div', 'first');
    list.append(...firstRows(p, areaContacts(data, p)));
    const all = el('button', 'linkbtn', a.allNumbers); all.type = 'button'; all.id = 'myAreaAll';
    all.addEventListener('click', () => openArea(p, null));
    kids.push(list, all);
  }
  const sw = el('div', 'auto-box'); sw.append(...autoSwitch('home', renderMyArea));
  kids.push(sw);
  box.replaceChildren(...kids);
  if (keep && $(keep)) $(keep).focus();
}
let toastTimer = 0;
// জরুরি সাহায্য (R5): the big 999, "এখন যা করবেন", this area's numbers and the helplines by need
let sosAreaName = '';     // the chosen area's name for the SMS when there is no location
let sosAck = null;   // SOS acknowledgement (js/sos/sosack.js)
let sosKind = '';   // the kind of help chosen on #/sos/<kind> ('' = the list)
// the list of kinds or one kind: everything that is not the call, the SOS message or the safety tools is hidden in a kind's view
function paintSosView() {
  $('sos').dataset.view = sosKind ? 'cat' : 'list';
  emergency?.view($('sosCats'), $('sosCat'), sosKind);
}
function showEmergency() { near?.area().then((a) => { const n = a ? near.label(a) : ''; if (n !== sosAreaName) { sosAreaName = n; if (!$('sos').hidden) refreshMessage(); } }).catch(() => {}); $('sos').dataset.view = sosKind ? 'cat' : 'list'; emergency?.show({ call: $('sosCall'), sit: sos.situation, steps: $('sitSteps'), extras: $('sosExtras'), ready: $('sosReady'), live: $('sosLiveShare'), ack: $('sosAck'), pack: $('sosPack'), cats: $('sosCats'), view: $('sosCat'), cat: sosKind }); }
// The pilot place (district key, upazila) of an area from js/location/near.js, when we have official numbers for it; else null.
function pilotPlace(a) {
  const key = String(a.district).toLowerCase().replace(/[^a-z]/g, '');
  if (!data?.docs[key]) return null;
  // the centres call a Sadar upazila by the district's name ("Noakhali"); the pilot data says "Noakhali Sadar"
  const ups = upazilas(data.docs[key]).map((u) => u.en);
  const upazila = ups.find((u) => u === a.upazila) || ups.find((u) => u.replace(/\s*sadar$/i, '') === a.upazila) || (a.upazila === a.district && ups.find((u) => /sadar/i.test(u)));
  return upazila ? { district: key, upazila, area: null } : null;
}
// Home (R2, #267): area card and the 12 categories (js/location/near.js), then the area's numbers: the official list in the
// pilot districts (#myArea, with the saved union when it is in the same upazila), else 999 and the nearest
// police station, fire station and hospital (#homeNums).
let homeRun = 0, homePick = false;
// The area for the header chip on any page (home sets it too, with its sections).
async function syncArea() {
  if (!near || $('main').dataset.page === 'home') return;
  const a = await near.area();
  const last = lastPlace();
  homeState = { a, place: a ? (last && near.sameUpazila(last, a) ? last : pilotPlace(a)) : null };
  renderChip();
}
// A newer saved area (auto location, search, clear): home redraws itself; other pages only update the my-area box.
function refreshHome() { if ($('main').dataset.page === 'home') renderHome(); else { homeState = null; renderMyArea(); } }
// The header area chip: the area picker on home (all 64 districts).
function pickArea() { homePick = true; if ($('main').dataset.page === 'home') renderHome(); else go(''); }
async function renderHome() {
  if (!near) return;
  const run = ++homeRun;
  const a = await near.home({ area: $('homeArea'), cats: $('homeCats') });
  if (run !== homeRun) return;
  const last = lastPlace();
  const place = a ? (last && near.sameUpazila(last, a) ? last : pilotPlace(a)) : null;
  homeState = { a, place };
  renderMyArea(); renderChip();
  if (homePick) { homePick = false; near.openPicker($('homeArea')); }
  if (a && !place) await near.homeNums($('homeNums'), a); else $('homeNums').replaceChildren();
}
// The category pages (js/location/near.js) get only what they need from this page.
function makeNear() {
  near = initNear({
    el, $, store, lang: () => lang, digits, go, toast: showToast, lastArea: () => getLast(),
    texts: () => LANG[lang].page.near,
    rerender: () => route(),
    remembers,
    callTo: (p, mode) => dakun.callTo(p, mode),   // সেবা ডাকুন from a place page (R3)
    signIn: (button) => auth.tap(button),
    report: (record, info, from) => auth.report(record, info, from),   // ভুল জানান on a place page (SRS FR15)
    askPlace: (draft, from, done) => auth.askPlace(draft, from, done),
    // "আমার লোকেশন" in the area card: in the pilot districts the exact union is looked up on the phone, as with
    // "Find help near me"; the point stays in memory (lastFix) for "Send location"
    onGps: (p) => {
      store.set('sc-near-tapped', '1'); store.set('sc-welcomed', '1');
      lastFix = { pos: p, at: p.at || Date.now() };
      const place = resolvePlace(p);
      if (!place.outside) saveLast(place, 'loc');
    },
    // official numbers of the area, where we have them (the pilot districts); else null
    areaRows: (a) => {
      const place = pilotPlace(a);
      if (!place) return null;
      try { return firstRows(place, areaContacts(data, place)); } catch { return null; }
    },
  });
  dakun = initDakun({
    el, store, digits, go, toast: showToast, near,
    texts: () => LANG[lang].page.dakun,
    provideTexts: () => LANG[lang].page.provide,
    signIn: (button) => auth.tap(button),
    pickArea,
    officialRows: (a) => { const p = pilotPlace(a); if (!p) return null; try { return firstRows(p, areaContacts(data, p)); } catch { return null; } },
    shareRide: (commute) => live.shareRide(commute),   // "পরিবারকে লাইভ দেখান" (SRS FR12)
  });
  live = initLive({
    el, store, digits, near, go, lang: () => lang, toast: showToast,
    texts: () => LANG[lang].page.live,
    people: () => getPeople(),
    signIn: (button) => auth.tap(button),
  });
  sosAck = initSosAck({
    el, store, lang: () => lang, go, texts: () => LANG[lang].page.ack,
    situation: () => sos.situation, opened: () => sos.openedAt,
    sitLabel: (k) => LANG[lang].ui.sits[k]?.[1] || k, backText: () => LANG[lang].ui.back || '←',
    signIn: (button) => auth.tap(button),
  });
  emergency = initEmergency({
    el, digits, go, near, pickArea, lang: () => lang,
    texts: () => LANG[lang].page.emergency,
    national: () => data?.national || null,
    guidance: () => data?.guidance || [],
    dataState: () => (data ? 'ok' : dataFailed ? 'failed' : 'loading'),
    situation: () => sos.situation,
    remembers, fill, fmtDate,
    sendHelp: () => $('bipodBtn').click(),
    signIn: (button) => auth.tap(button),
    ackOwner: (box) => sosAck.owner(box),
    liveShare: { start: () => live.startSos(), stop: () => live.stopSos(), state: () => live.sosState() },   // Phase 1: the same share as the Live page
    people: () => getPeople(),
    // the SOS message for each situation, in Bangla and English, without place or location (kept in the offline pack)
    smsTemplates: () => SITUATIONS.map((sit) => {
      const text = (l) => { const s = LANG[l].ui; return buildSms({ texts: { ...s.bipod.sms, noLoc: s.noLoc }, situation: s.sits[sit][1] }); };
      return { situation: sit, label: LANG[lang].ui.sits[sit][1], bn: text('bn'), en: text('en') };
    }),
    openPeople: () => { $('peopleBox').open = true; $('peopleBox').scrollIntoView({ block: 'start' }); $('pName').focus({ preventScroll: true }); },
    areaContactsFor: (a, ids) => { const p = pilotPlace(a); if (!p) return []; try { const g = areaContacts(data, p); return ids.map((id) => pickContact(g, id)).filter(Boolean); } catch { return []; } },   // the area's contacts of some groups (#/sos/<kind>)
    areaRecords: (a) => { const p = pilotPlace(a); if (!p) return null; try { const g = areaContacts(data, p); return ['police', 'tourist_police', 'local', 'town', 'administration'].map((id) => pickContact(g, id)).filter(Boolean); } catch { return null; } },
    officialRows: (a) => { const p = pilotPlace(a); if (!p) return null; try { return firstRows(p, areaContacts(data, p)); } catch { return null; } },
  });
  provide = initProvide({
    el, store, digits, toast: showToast, near, lang: () => lang,
    texts: () => LANG[lang].page.provide,
    dakunTexts: () => LANG[lang].page.dakun,
    signIn: (button) => auth.tap(button),
  });
  near.title = (rest) => { const n = LANG[lang].page.near; return rest[0] && n.cats[rest[0]] ? n.cats[rest[0]] : n.hubTitle; };
}
function showToast(text) {
  const x = $('toast');
  x.textContent = text; x.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { x.hidden = true; }, 6000);
}

/* ---------- send location to family (no login) ---------- */
let lastFix = null;          // { pos, at }
let sos = { situation: 'danger', pos: null, at: 0, place: null, state: 'idle', edited: false, safe: false, short: false, openedAt: 0 };
const toAscii = (s) => String(s).replace(/[০-৯]/g, (d) => '০১২৩৪৫৬৭৮৯'.indexOf(d));
function normPhone(raw) {
  let d = toAscii(raw).replace(/\D/g, '');
  if (d.startsWith('880')) d = d.slice(2);
  else if (d.startsWith('88') && d.length === 13) d = d.slice(2);
  return /^01[3-9]\d{8}$/.test(d) ? d : null;
}
// Saved numbers come back cleaned (01XXXXXXXXX), so every sms:, tel: and WhatsApp link gets plain digits.
function getPeople() { try { return JSON.parse(store.get('sc-family') || '[]').filter((p) => p && normPhone(p.phone)).map((p) => ({ ...p, phone: normPhone(p.phone) })); } catch { return []; } }
function setPeople(list) { store.set('sc-family', JSON.stringify(list)); window.dispatchEvent(new Event('sc-people')); }

function renderHomeSos() {
  const people = getPeople();
  const sub = $('sosBtnSub');
  sub.replaceChildren();
  if (!people.length) { sub.textContent = t().sosBtnSubNone; return; }
  sub.textContent = t().sosBtnSub;
  const chips = el('span', 'who-list');
  people.forEach((p) => chips.append(el('span', null, p.rel || p.name)));
  sub.append(chips);
}

// বিপদ বার্তা (#134): situation, area, the area's police number, "call 999 first" and the help link.
// The short English version (Bangla mode only) fits in fewer SMS.
const smsLang = () => (sos.short && lang === 'bn' ? 'en' : lang);
function centreEstimateText(estimate, l = lang) {
  return fill(LANG[l].ui.bipod.nearCentre, {
    u: l === 'bn' ? estimate.upazilaBn : estimate.upazila,
    d: estimate.district,
    km: estimate.distanceKm.toFixed(1),
  });
}
function areaText(place, l) {
  if (!place) return '';
  if (place.outside) {
    const estimate = place.estimate;
    if (!estimate) return '';
    return fill(LANG[l].ui.bipod.areaApprox, {
      u: l === 'bn' ? estimate.upazilaBn : estimate.upazila,
      d: estimate.district,
      km: estimate.distanceKm.toFixed(1),
    });
  }
  const d = districtOf(place.district);
  // A Sadar upazila already names its district: "এলাকা: নোয়াখালী সদর", not "নোয়াখালী সদর, নোয়াখালী" (keeps the SMS in 3 parts).
  const up = l === 'bn' ? upazilaName(place.district, place.upazila) : place.upazila, dn = l === 'bn' ? d.bn : d.en;
  return up.startsWith(dn) ? up : `${up}, ${dn}`;
}
function policeOf(place) {
  if (!place || place.outside || !data) return null;
  const g = areaContacts(data, place).find((x) => x.id === 'police');
  const p = g && pickPolice(g.items);
  return p ? { phone: p.record.phones[0], thana: p.thana && !g.fallback } : null;
}
function sosMessage() {
  const s = LANG[smsLang()].ui;
  if (sos.safe) return s.bipod.safeMsg;
  const place = sos.pos?.demo ? null : (sos.place && !sos.place.outside ? sos.place : null);
  const police = policeOf(place);
  const texts = { ...s.bipod.sms, noLoc: s.noLoc };
  if (police && !police.thana) texts.police = texts.policeDistrict;   // "পুলিশ:" unless it is the thana's OC
  // UC-08 3.1: no location → the SMS still says the chosen area
  return buildSms({ texts, situation: s.sits[sos.situation][1], area: areaText(place, smsLang()) || (sos.pos ? '' : sosAreaName), police: police?.phone || '',
    link: sos.pos && !sos.pos.demo ? helpLink(sos.pos, sos.at, sos.situation) : '',
    // only while a live share really exists on this phone; otherwise the snapshot-only message, as before
    ackLink: !sos.safe && sosAck ? sosAck.link() : '', trackLink: !sos.safe && live ? (() => { const st = live.sosState(); return st.active ? trackLink(st.id) : ''; })() : '' });
}
function refreshMessage() { if (!sos.edited) $('sosMsg').value = sosMessage(); renderSend(); }
// Live sharing started or ended (js/live/live.js): the SMS gets the live link, or loses it. A message the person edited is never rewritten,
// except that a live link is taken out once its share has ended, so a dead link is not sent by mistake.
addEventListener('sc-live', () => {
  if ($('sos').hidden) return;
  if (!sos.edited) { refreshMessage(); return; }
  if (!live?.sosState().active) { $('sosMsg').value = $('sosMsg').value.split('\n').filter((l) => !l.includes('#/track/')).join('\n'); renderSend(); }
});

addEventListener('sc-ack', () => { if (!$('sos').hidden && !sos.edited) refreshMessage(); });

function renderSituations() {
  $('situations').replaceChildren(...Object.entries(t().sits).map(([k, [label]]) => {
    const b = el('button', 'chip', label); b.type = 'button';
    b.setAttribute('aria-pressed', String(k === sos.situation));
    b.addEventListener('click', () => { sos.situation = k; sos.edited = false; renderSituations(); refreshMessage(); emergency?.steps($('sitSteps'), k); });
    return b;
  }));
}
function locationAccuracy(pos) {
  const accuracy = Number(pos?.accuracy);
  return Number.isFinite(accuracy) && accuracy > 0 ? accuracy : Infinity;
}
function isSosAccurate(pos) { return locationAccuracy(pos) <= SOS_TARGET_ACCURACY_M; }
function betterSosPosition(a, b) { return locationAccuracy(b) < locationAccuracy(a) ? b : a; }
function renderLoc() {
  const line = $('sosLoc');
  line.className = 'locline';
  const btn = $('sosLocBtn');
  const useApprox = $('sosUseApproxBtn');
  btn.textContent = sos.state === 'rough' ? t().locTryAgain : t().locBtn;
  btn.hidden = !(sos.state === 'idle' || sos.state === 'failed' || sos.state === 'rough');
  useApprox.textContent = t().locUseApprox;
  useApprox.hidden = sos.state !== 'rough';
  if (sos.pos?.demo) { line.classList.add('bad'); line.textContent = t().bipod.demoLocOnly; }
  else if (sos.state === 'idle') line.textContent = t().locIdle;
  else if (sos.state === 'getting') line.textContent = t().gettingLoc;
  else if (sos.state === 'rough') {
    line.classList.add('bad');
    const metres = locationAccuracy(sos.candidate);
    line.textContent = Number.isFinite(metres)
      ? fill(t().locRough, { m: digits(Math.round(metres)) })
      : t().locRoughUnknown;
  } else if (sos.pos && sos.place && !sos.place.outside) {
    line.classList.add('ok');
    const acc = sos.pos.accuracy ? digits(Math.round(sos.pos.accuracy)) : '';
    const place = `${placeTitle(sos.place)}, ${placeSub(sos.place)}`;
    line.textContent = acc ? fill(t().gotLocAcc, { place, m: acc }) : fill(t().gotLoc, { place });
  } else if (sos.pos && sos.place?.estimate) {
    line.classList.add('ok');
    line.textContent = centreEstimateText(sos.place.estimate, lang);
  } else if (sos.pos) { line.classList.add('ok'); line.textContent = t().outsideLoc; }
  else { line.classList.add('bad'); line.textContent = `${sos.error === 'denied' ? t().sosDenied : t().sosNoLoc} ${t().noLocYet}`; }
}
function setSosPos(pos, at = Date.now()) {
  sos.candidate = null;
  sos.pos = pos; sos.at = at; sos.place = resolvePlace(pos); sos.state = 'done';
  if (!pos.demo) lastFix = { pos, at };
  $('sosDemo').hidden = true;
  renderLoc(); refreshMessage();
}
// Share buttons per saved person (issue #75): SMS is the main one (works offline), then Call, WhatsApp and
// Messenger. Nothing is sent by the site: each button only opens an app on the phone with the message ready.
const isPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
// The app link did not open anything if the page is still in front after about 1.5 s.
function ifAppDidNotOpen(onFail) {
  let left = false;
  const away = () => { left = true; };
  const hidden = () => { if (document.visibilityState === 'hidden') left = true; };
  window.addEventListener('blur', away); window.addEventListener('pagehide', away);
  document.addEventListener('visibilitychange', hidden);
  setTimeout(() => {
    window.removeEventListener('blur', away); window.removeEventListener('pagehide', away);
    document.removeEventListener('visibilitychange', hidden);
    if (!left && document.visibilityState === 'visible') onFail();
  }, 1500);
}
// Copy the message: the Clipboard API, or the older select-and-copy when it is missing.
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  try { const box = $('sosMsg'); box.select(); return document.execCommand('copy'); } catch { return false; }
}
function sendNote(text, withCopy = false) {
  const note = $('sendNote');
  note.replaceChildren(el('p', 'msg', text));
  if (withCopy) {
    const copy = el('button', 'btn', t().copyMsg); copy.type = 'button';
    copy.addEventListener('click', copyMessage);
    note.append(copy);
  }
}
async function copyMessage() { sendNote((await copyText($('sosMsg').value)) ? t().copiedPaste : t().copyFailed); }
// The phone's share menu ("Other app"); without it, copy the message.
function shareMessage() {
  if (!navigator.share) { copyMessage(); return; }
  navigator.share({ text: $('sosMsg').value }).catch((err) => { if (err?.name !== 'AbortError') copyMessage(); });
}
// WhatsApp and Messenger need the internet: offline they show as disabled, SMS and Call stay on.
function appButton(label, href, onTap) {
  if (!navigator.onLine) {
    const off = el('button', 'send alt', label); off.type = 'button'; off.disabled = true;
    off.append(el('small', null, t().needNet));
    return off;
  }
  const b = el(href ? 'a' : 'button', 'send alt', label);
  if (href) { b.href = href; b.rel = 'noopener noreferrer'; } else b.type = 'button';
  b.addEventListener('click', onTap);
  return b;
}
function renderSend() {
  const people = getPeople();
  const body = () => $('sosMsg').value;
  const list = $('sendList');
  list.replaceChildren();
  $('sendNote').replaceChildren();
  if (!people.length) {
    list.append(el('p', 'msg plain', t().noPeople));
    $('peopleBox').open = true;
  }
  const map = sos.pos && !sos.pos.demo ? helpLink(sos.pos, sos.at, sos.situation) : null;
  const msgr = isPhone();
  for (const p of people) {
    const row = el('div', 'contact');
    const who = p.rel ? `${p.name} (${p.rel})` : p.name;
    row.setAttribute('role', 'group'); row.setAttribute('aria-label', who);
    const av = el('span', 'avatar', (p.name || '?').trim().charAt(0).toUpperCase());
    const info = el('div');
    info.append(el('b', null, who), el('span', 'num', digits(p.phone)));
    const sendRow = el('div', 'send-row');
    const sms = el('a', 'send'); sms.href = `sms:${p.phone}?&body=${encodeURIComponent(body())}`;
    sms.addEventListener('click', markOpened);
    sms.append(document.createTextNode(t().sms), el('small', null, t().smsNoNet));
    const call = el('a', 'send alt', t().call); call.href = `tel:${p.phone}`;
    const wa = appButton(t().wa, `whatsapp://send?phone=88${p.phone}&text=${encodeURIComponent(body())}`,
      () => ifAppDidNotOpen(() => sendNote(t().waFailed, true)));
    const pair = el('div', 'pair'); pair.append(call, wa);
    // Messenger (phones only) takes only a link, so it gets the map link; with no location it opens the share menu.
    if (msgr) {
      pair.append(appButton(t().messenger, map ? `fb-messenger://share/?link=${encodeURIComponent(map)}` : null,
        () => (map ? ifAppDidNotOpen(() => (navigator.share ? shareMessage() : sendNote(t().msgrFailed, true))) : shareMessage())));
    }
    sendRow.append(sms, pair);
    row.append(av, info, sendRow);
    list.append(row);
  }
  const hint = $('msgrHint');
  hint.textContent = t().msgrHint;
  hint.hidden = !(msgr && map && people.length && navigator.onLine);
  const tools = $('sendTools');
  tools.replaceChildren();
  if (people.length > 1) {
    const all = el('a', 'btn', fill(t().smsAll, { n: digits(people.length) }));
    all.href = `sms:${people.map((p) => p.phone).join(',')}?&body=${encodeURIComponent(body())}`;
    all.addEventListener('click', markOpened);
    tools.append(all);
  }
  const copy = el('button', 'btn', t().copyMsg); copy.type = 'button';
  copy.addEventListener('click', copyMessage);
  const other = el('button', 'btn', t().other); other.type = 'button';
  other.addEventListener('click', shareMessage);
  tools.append(copy, other);
  renderBipod();
}
// The big red button (#134): Android opens one SMS to everyone; iPhone takes one person at a time,
// so it opens the first and the list below has the others. It only opens the messages app.
const isIOS = () => /iPhone|iPad|iPod/i.test(navigator.userAgent);
function renderBipod() {
  const b = t().bipod, people = getPeople(), btn = $('bipodBtn');
  const ios = isIOS() && people.length > 1;
  btn.classList.toggle('safe', sos.safe);
  $('bipodLabel').textContent = sos.safe ? b.safeBtn : b.btn;
  if (people.length) {
    const to = isIOS() ? people.slice(0, 1) : people;
    btn.href = `sms:${to.map((p) => p.phone).join(',')}?&body=${encodeURIComponent($('sosMsg').value)}`;
    $('bipodSub').textContent = `${ios ? fill(b.btnSubIos, { n: people[0].rel || people[0].name }) : fill(b.btnSub, { n: digits(people.length) })} · ${b.notCall}`;
  } else {
    btn.href = '#/send';
    $('bipodSub').textContent = `${b.btnNone} · ${b.notCall}`;
  }
  $('bipodHint').textContent = ios ? b.iosHint : ''; $('bipodHint').hidden = !ios;   // only the iPhone note; the button says the rest
  $('smsParts').textContent = fill(b.parts, { n: digits(smsParts($('sosMsg').value).parts) });
  $('smsEnBox').hidden = lang !== 'bn' || sos.safe;
  $('smsEnLabel').textContent = b.shortEn;
  $('smsEn').checked = sos.short;
  $('say999Title').textContent = b.say999Title;
  $('say999Text').textContent = sayText(sos.place, sos.pos, 'say');
  renderOpened();
}
// "What to tell 999" (sender, 'say') or the address the family reads out ('addr').
function sayText(place, pos, kind) {
  const b = t().bipod;
  if (!pos) return b.sayNoLoc;
  if (pos.demo) return b.demoLocOnly;
  const lat = digits(pos.lat.toFixed(6)), lon = digits(pos.lon.toFixed(6));
  let address;
  if (!place || place.outside) {
    if (place?.estimate) {
      const e = place.estimate;
      address = fill(kind === 'say' ? b.sayApprox : b.addrApprox, {
        u: lang === 'bn' ? e.upazilaBn : e.upazila, d: e.district,
        km: e.distanceKm.toFixed(1), lat, lon,
      });
    } else address = fill(kind === 'say' ? b.sayOutside : b.addrOutside, { lat, lon });
  } else {
    const d = districtOf(place.district);
    address = fill(b[kind], { d: lang === 'bn' ? d.bn : d.en, u: upazilaName(place.district, place.upazila), lat, lon });
  }
  const metres = Number(pos.accuracy);
  const accuracy = Number.isFinite(metres) && metres > 0
    ? fill(b.accuracyText, { m: digits(Math.round(metres)) })
    : b.accuracyUnknown;
  return `${address} ${accuracy}`;
}
// After a tap: when the messages app was last opened (we never know whether the SMS was sent).
function markOpened() { sos.openedAt = Date.now(); renderOpened(); }
function renderOpened(timer = false) {
  const b = t().bipod, n = minutesAgo(sos.openedAt);
  $('bipodAfter').hidden = !sos.openedAt;
  $('prepLink').textContent = t().prepare.link;
  if (!sos.openedAt) return;
  if (!timer || !$('liveBody').contains(document.activeElement)) renderLive();   // the 30 s refresh must not take keyboard focus away
  $('bipodAgo').textContent = n ? fill(b.ago, { n: digits(n) }) : b.agoNow;
  $('bipodAgain').textContent = b.again;
  $('bipodSafe').textContent = sos.safe ? b.backToDanger : b.safe;
}
setInterval(() => { if (!$('sos').hidden && sos.openedAt) renderOpened(true); }, 30000);
function renderPeople() {
  const people = getPeople();
  $('peopleCount').textContent = digits(people.length);
  $('savedList').replaceChildren(...people.map((p, i) => {
    const row = el('div', 'saved');
    row.append(el('span', null, `${p.name}${p.rel ? ` (${p.rel})` : ''} · ${digits(p.phone)}`));
    const rm = el('button', 'linkbtn', t().remove); rm.type = 'button';
    rm.addEventListener('click', () => { const l = getPeople(); l.splice(i, 1); setPeople(l); renderPeople(); renderSend(); renderHomeSos(); });
    row.append(rm);
    return row;
  }));
  $('addForm').hidden = people.length >= 3;
}
// askLocation = false: open the page without asking for location (e.g. only to save family numbers).
// Location is then read only when the person taps "Get my location" (CLAUDE.md rule 5).
// Opening #/send by Back, reload or a link never asks for location: only a tap does.
function openSos(pos, askLocation = true, after = null) { go('send', { pos, ask: askLocation, after }); }
function showSos(pos, askLocation) {
  sos = { situation: sos.situation || 'danger', pos: null, at: 0, place: null, candidate: null, state: 'idle', edited: false, error: null,
    safe: false, short: sos.short, openedAt: sos.openedAt };
  renderSituations(); renderPeople();
  showView('sos');
  showEmergency();
  const fresh = pos || (lastFix && Date.now() - lastFix.at < 120000 ? lastFix.pos : null);
  if (fresh?.demo) { setSosPos(fresh, lastFix && lastFix.pos === fresh ? lastFix.at : Date.now()); return; }
  if (fresh && isSosAccurate(fresh)) { setSosPos(fresh, lastFix && lastFix.pos === fresh ? lastFix.at : Date.now()); return; }
  if (fresh) sos.candidate = fresh;
  if (askLocation) { requestSosLocation(); return; }
  if (sos.candidate) sos.state = 'rough';
  renderLoc(); refreshMessage();
}
// fresh = true ("Send new location", #134): discard old positions and request a new high-accuracy fix.
async function requestSosLocation(fresh = false) {
  if (fresh) { sos.pos = null; sos.at = 0; sos.place = null; sos.candidate = null; }
  const previous = fresh ? null : sos.candidate;
  sos.state = 'getting'; sos.error = null;
  $('sosDemo').hidden = true;
  renderLoc(); refreshMessage();
  try {
    const pos = await getSosPosition();
    const best = betterSosPosition(previous, pos);
    if (isSosAccurate(best)) setSosPos(best, best.at || Date.now());
    else {
      sos.candidate = best; sos.pos = null; sos.at = 0; sos.place = null; sos.state = 'rough';
      renderLoc(); refreshMessage();
    }
  } catch (err) {
    if (previous) {
      sos.candidate = previous; sos.state = 'rough'; sos.error = err.code;
    } else {
      sos.state = 'failed'; sos.error = err.code;
      fillDemo($('sosDemo'), $('sosDemoText'), $('sosDemoChips'), setSosPos);
    }
    renderLoc(); refreshMessage();
  }
}
$('sosLocBtn').addEventListener('click', () => requestSosLocation());
$('sosUseApproxBtn').addEventListener('click', () => {
  const candidate = sos.candidate;
  if (candidate) setSosPos(candidate, candidate.at || Date.now());
});
$('sosBtn').addEventListener('click', () => openSos(null));
$('sosBack').addEventListener('click', () => { if (sosKind) go('sos'); else goHome(); });   // inside a kind of help, Back returns to the list
$('sosMsg').addEventListener('input', () => { sos.edited = true; renderSend(); });
$('bipodBtn').addEventListener('click', (e) => {
  if (getPeople().length) { markOpened(); return; }
  e.preventDefault();
  $('peopleBox').open = true; $('peopleBox').scrollIntoView({ block: 'start' }); $('pName').focus({ preventScroll: true });
});
$('bipodAgain').addEventListener('click', () => { sos.safe = false; sos.edited = false; requestSosLocation(true); $('bipodBtn').focus(); });
$('bipodSafe').addEventListener('click', () => { sos.safe = !sos.safe; sos.edited = false; refreshMessage(); $('bipodBtn').focus(); });
$('smsEn').addEventListener('change', () => { sos.short = $('smsEn').checked; sos.edited = false; refreshMessage(); });

/* ---------- help page for the family (#/help/..., #134): read from the address only; nothing is stored or sent ---------- */
function showHelp(arg) {
  const b = t().bipod, h = parseHelp(arg);
  closeInlineMaps();
  helpMapPosition = null;
  showView('help');
  $('helpBack').textContent = t().back; $('helpPageTitle').textContent = b.helpTitle;
  $('helpPrivacy').textContent = b.helpPrivacy;
  $('helpLimitationsTitle').textContent = b.limitationsTitle;
  $('helpLimitSnapshot').textContent = b.limitSnapshot;
  $('helpLimitAccuracy').textContent = b.limitAccuracy;
  $('helpLimitPrivacy').textContent = b.limitPrivacy;
  $('helpOk').hidden = !h.ok; $('helpBad').hidden = h.ok;
  const nat999 = data?.national.find((n) => n.id === 'national-emergency-999');
  const call999 = () => (nat999 ? firstRow(b.call999, nat999, true) : callLink('999', b.call999, true));
  if (!h.ok) {
    $('helpBadText').textContent = h.reason === 'outside' ? b.badOutside : b.badBroken;
    const more = el('a', 'btn', b.national); more.href = '#/numbers';
    $('helpBadLinks').replaceChildren(call999(), more);
    return;
  }
  const pos = { lat: h.lat, lon: h.lon, accuracy: h.accuracy };
  const place = data ? resolvePlace(pos) : { outside: true, estimate: nearestUpazilaCentre(upazilaCentres, pos) };   // no contact data: estimate only, coordinates and 999 still show
  const n = minutesAgo(h.at);
  $('helpAge').textContent = n < 1 ? b.ageNow : n < 60 ? fill(b.age, { n: digits(n) }) : fill(b.ageHours, { h: digits(Math.floor(n / 60)) });
  $('helpAge').classList.toggle('old', n >= 60);
  $('helpWhereTitle').textContent = b.where;
  $('helpFollowed').hidden = h.situation !== 'followed';            // a ringing phone can make it worse (#143)
  $('helpFollowed').textContent = b.followedWarn;
  $('helpSit').hidden = !h.situation;
  $('helpSit').textContent = h.situation ? fill(b.sitLine, { s: t().sits[h.situation][0] }) : '';
  $('helpPlace').textContent = place.outside
    ? (place.estimate ? centreEstimateText(place.estimate, lang) : b.outsideData)
    : `${placeTitle(place)}, ${placeSub(place)}`;
  $('helpCoords').replaceChildren(svg(ICONS.pin), el('span', null, fill(b.coords, { lat: digits(h.lat.toFixed(6)), lon: digits(h.lon.toFixed(6)) })));
  $('helpAccuracy').textContent = Number.isFinite(h.accuracy) && h.accuracy > 0
    ? fill(b.accuracyText, { m: digits(h.accuracy) }) : b.accuracyUnknown;
  helpMapPosition = pos;
  const map = $('helpMap'); map.textContent = b.map; map.disabled = false;
  map.dataset.label = b.map; map.dataset.hideLabel = b.hideMap;
  map.setAttribute('aria-expanded', 'false');
  const mapBox = $('helpMapView'); mapBox.hidden = true; mapBox.replaceChildren(); mapBox.setAttribute('aria-label', b.mapLabel);
  $('helpReadTitle').textContent = b.readTitle; $('helpRead').textContent = sayText(place, pos, 'addr');
  $('helpStepsTitle').textContent = b.steps;
  const groups = place.outside ? [] : areaContacts(data, place);
  const steps = [[b.s999, null]];
  for (const [label, id] of [[b.sPolice, 'police'], [b.sHealth, 'health'], [b.sUno, 'administration']]) {
    const r = pickContact(groups, id);
    if (r) steps.push([label, r]);
  }
  $('helpSteps').replaceChildren(...steps.map(([label, r], i) => {
    const what = `${digits(i + 1)}. ${label}`;
    if (r) return firstRow(what, r);
    const row = call999(); const w = row.querySelector('.what'); if (w) w.textContent = what;
    return row;
  }));
  if (place.outside) { const more = el('a', 'btn', b.national); more.href = '#/numbers'; $('helpSteps').append(more); }
}
$('helpMap').addEventListener('click', () => toggleInlineMap($('helpMap'), $('helpMapView'), helpMapPosition));
$('helpBack').addEventListener('click', goHome);

/* ---------- আগে থেকে প্রস্তুতি (#/prepare, #161): official help pages only, never a guessed menu ---------- */
function showPrepare() { showView('prepare'); renderPrepare(); }
// Also on a language change: same scroll position, the open brand cards stay open.
function renderPrepare() {
  const p = t().prepare;
  const open = new Set([...$('prepBrands').querySelectorAll('details[open]')].map((d) => d.dataset.brand));
  $('prepBack').textContent = t().back; $('prepTitle').textContent = p.title; $('prepIntro').textContent = p.intro;
  $('prepCheckTitle').textContent = p.checkTitle;
  $('prepCheck').replaceChildren(...p.check.map((x) => el('li', null, x)));
  $('prepWarn').textContent = p.warn;
  $('prepBrandsTitle').textContent = p.brandsTitle;
  const when = fmtDate(CHECKED);
  $('prepBrands').replaceChildren(...BRANDS.map((b) => {
    const text = p.brands[b.key];
    const card = el('details', 'cat prep-brand');
    card.dataset.brand = b.key; card.open = open.has(b.key);
    card.append(el('summary', null, text.name));
    const body = el('div', 'cat-body');
    if (b.url && !b.unread) {
      const ol = el('ol'); ol.append(...text.steps.map((x) => el('li', null, x)));
      body.append(ol);
      if (text.note) body.append(el('p', 'privacy', text.note));
    } else body.append(el('p', 'msg plain', b.url ? p.unread : p.none));
    if (b.url) {
      const src = el('p', 'src');
      const a = el('a', null, `${p.official} ↗`); a.href = b.url; a.target = '_blank'; a.rel = 'noopener';
      src.append(a, ` · ${t().checked} ${when}`);
      body.append(src);
    }
    card.append(body);
    return card;
  }));
  $('prepNote').textContent = p.note;
}
$('prepBack').addEventListener('click', () => history.length > 1 ? history.back() : goHome());

// After sending (#161): live location in WhatsApp (first) or Google Maps (second), with their official steps.
function renderLive() {
  const p = t().prepare, people = getPeople();
  $('liveTitle').textContent = p.liveTitle;
  const body = $('liveBody');
  // "WhatsApp did not open" shows here in the box, where the person tapped (not in #sendNote far below)
  const note = el('p', 'msg', sos.liveFailed ? p.liveFailed : '');
  note.hidden = !sos.liveFailed;
  const wa = appButton(p.liveOpen, people.length ? `whatsapp://send?phone=88${people[0].phone}` : 'whatsapp://send',
    () => {   // a new tap clears the old note; the note element may have been redrawn meanwhile, so look it up again
      sos.liveFailed = false; note.hidden = true;
      ifAppDidNotOpen(() => { sos.liveFailed = true; const n = $('liveBody').querySelector('p.msg'); if (n) { n.textContent = t().prepare.liveFailed; n.hidden = false; } });
    });
  const steps = (list) => { const ol = el('ol'); ol.append(...list.map((x) => el('li', null, x))); return ol; };
  const src = (label, url) => { const s = el('p', 'src'); const a = el('a', null, `${label} ↗`); a.href = url; a.target = '_blank'; a.rel = 'noopener'; s.append(a, ` · ${t().checked} ${fmtDate(CHECKED)}`); return s; };
  body.replaceChildren(el('p', null, p.liveWhy), wa, note, el('h3', null, p.waTitle), steps(p.waSteps), src(p.official, LIVE.whatsapp),
    el('h3', null, p.mapsTitle), steps(p.mapsSteps), src(p.official, LIVE.maps));
}
$('addForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const err = $('formErr');
  const name = $('pName').value.trim();
  const phone = normPhone($('pPhone').value);
  const people = getPeople();
  const fail = (m) => { err.textContent = m; err.hidden = false; };
  if (people.length >= 3) return fail(t().maxPeople);
  if (!name) return fail(t().needName);
  if (!phone) return fail(t().badPhone);
  err.hidden = true;
  people.push({ name, rel: $('pRel').value.trim(), phone });
  setPeople(people);
  $('pName').value = ''; $('pRel').value = ''; $('pPhone').value = '';
  renderPeople(); renderSend(); renderHomeSos();
});

/* ---------- home extras ---------- */
const ICONS = { phone: 'phone', map: 'map', pin: 'pin', check: 'check', open: 'ext' };   // names in js/core/icons.js (DS-3)
const svg = (name) => lineIcon(name);
function renderStats() {
  const docs = Object.values(data.docs);
  const numbers = docs.reduce((n, d) => n + d.records.filter(withPhone).length, 0) + data.national.length;
  const areas = docs.reduce((n, d) => n + d.unions.length + d.municipalities.length, 0);
  const upz = docs.reduce((n, d) => n + upazilas(d).length, 0);
  const checked = docs.map((d) => d.records.find((r) => r.script_check?.on)?.script_check.on).find(Boolean) || docs[0]?.retrieved_on;
  const fmt = (n) => digits(new Intl.NumberFormat('en-US').format(n));
  const vals = [[fmt(numbers), ICONS.phone], [fmt(areas), ICONS.map], [fmt(upz), ICONS.pin], [checked ? fmtDate(checked) : '', ICONS.check]];
  $('stats').replaceChildren(...vals.map(([v, ic], i) => {
    const d = el('div', 'stat');
    const icon = el('span', 'ic'); icon.append(svg(ic));
    d.append(icon, el('b', null, v), el('span', null, t().stats[i]));
    return d;
  }));
}
function quickPlaces() {
  const find = (fn) => areaIndex.find(fn);
  return [
    ['chowmuhani', 'town', find((x) => x.place.area?.type === 'municipality' && x.place.area.bn.includes('চৌমুহনী'))],
    ['inani', 'beach', find((x) => x.named && x.named.id === 'place-inani-beach')],
    ['hatiya', 'island', find((x) => !x.place.area && x.place.upazila === 'Hatiya')],
    ['coxtown', 'city', find((x) => x.place.district === 'coxsbazar' && x.place.area?.type === 'municipality')],
  ].filter(([, , item]) => item);
}
// Known places (v3 card style): a line icon and the name; data-district lets the district filter hide them.
const PLACE_ICON = { town: ICONS.map, beach: ICONS.pin, island: ICONS.map, city: ICONS.pin };
function renderPlaces() {
  $('places').replaceChildren(...quickPlaces().map(([key, art, item]) => {
    const [name, sub] = t().places[key];
    const b = el('button', 'place'); b.type = 'button'; b.dataset.district = item.place.district;
    const label = el('span', 'label'); label.append(el('b', null, name), el('small', null, sub));
    const thumb = el('span', 'thumb'); thumb.append(svg(PLACE_ICON[art] || ICONS.pin));
    b.append(thumb, label);
    b.addEventListener('click', () => { const p = { ...item.place }; if (item.named) p.label = lang === 'bn' ? item.named.name_bn : item.named.name_en; openArea(p, null); });
    return b;
  }));
  applyDistrict();
}
// District filter (sidebar) and the district select in the search box are the same choice.
function setDistrict(key) {
  $('distSel').value = key; $('railDist').value = key;
  applyDistrict();
  renderSuggest();
}
function applyDistrict() {
  const key = $('distSel').value;
  $('places').querySelectorAll('.place').forEach((b) => { b.hidden = Boolean(key) && b.dataset.district !== key; });
}
function districtOptions(sel, allLabel) {
  const v = sel.value;
  sel.replaceChildren(...[['', allLabel], ...DISTRICTS.map((d) => [d.key, lang === 'bn' ? d.bn : d.en])].map(([k, l]) => { const o = el('option', null, l); o.value = k; return o; }));
  sel.value = v;
}
function saveNumbers() { openSos(null, false, () => { $('peopleBox').open = true; setTimeout(() => $('peopleBox').scrollIntoView({ block: 'start' }), 50); }); }


const SITE = {
  repo: 'https://github.com/Jerin101/safe-connect',
};
const P = () => LANG[lang].page;
const MORE_ICONS = { signal: 'signal', lock: 'lock' };
// The area search page; focusInput = true when the person tapped a search box or "change area".
function findArea(district = '', focusInput = true) {
  go('area', { after: () => { setDistrict(district); if (focusInput) $('areaInput').focus({ preventScroll: true }); } });
}
// The questions page with one answer open.
function openFaq(key) {
  go('faq', { after: () => {
    const d = document.querySelector(`#faqList details[data-key="${key}"]`);
    if (!d) return;
    d.open = true; d.scrollIntoView({ block: 'center' }); d.querySelector('summary').focus({ preventScroll: true });
  } });
}
const textBtn = (label, fn) => { const b = el('button', null, label); b.type = 'button'; b.addEventListener('click', fn); return b; };
const extLink = (label, href) => { const a = el('a', null, `${label} ↗`); a.href = href; a.target = '_blank'; a.rel = 'noopener'; return a; };

// The main tabs (R2, #267): a bottom bar on phones, a side menu from 960 px. A tab appears only when its real page
// exists. The categories and the numbers are on home; About and FAQ are in the footer.
const NAV = [
  ['home', 'home', goHome],
  ['dakun', 'car', () => go('dakun')],
  ['send', 'alert', () => openSos(null)],
  ['account', 'user', (e) => auth.tap(e.currentTarget)],
];
function renderNav() {
  const d = P().dock;
  const tabs = NAV.map(([key, ic, fn]) => {
    const b = el('button', key === 'send' ? 'dock-btn sos' : 'dock-btn');
    b.type = 'button'; b.dataset.key = key;
    b.append(lineIcon(ic), el('span', null, key === 'account' ? (acctOn ? d.account : d.signIn) : d[key]));
    b.addEventListener('click', fn);
    return b;
  });
  // Guide, About and Questions (#408): small links under the tabs of the wide-screen side menu (CSS shows them from 960 px; phones use the footer).
  const more = el('div', 'dock-more');
  for (const key of ['guide', 'about', 'faq']) { const a = el('a', 'dock-link', P().nav[key]); a.href = `#/${key}`; a.dataset.key = key; more.append(a); }
  const account = tabs.pop();
  $('dock').replaceChildren(...tabs, more, account);
  markTab();
}
function markTab() {
  $('dock').querySelectorAll('.dock-link').forEach((a) => { if (a.dataset.key === activeTab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  $('dock').querySelectorAll('button').forEach((b) => {
    if (b.dataset.key === activeTab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
}
// Header texts and labels (row 1 and the search pill in row 2).
function renderHead() {
  const h = P().head;
  $('homeBtn').setAttribute('aria-label', h.home);
  $('dock').setAttribute('aria-label', h.navLabel);
  $('hSearch').setAttribute('aria-label', h.search);
  $('langBtn').setAttribute('aria-label', h.langLabel);
  $('themeBtn').setAttribute('aria-label', h.themeLabel);
  $('easyBtn').setAttribute('aria-label', h.easyLabel);
  $('dispMenu').setAttribute('aria-label', h.displayMenu); $('dispTheme').textContent = h.night; $('dispEasy').textContent = h.easy; syncDisplay();
  $('h999').setAttribute('aria-label', t().call999);
  $('ctaSend').textContent = h.cta;
  $('hFinderText').textContent = h.search;
  renderChip();
}
function renderAbout() {
  const a = P().about;
  $('aboutEyebrow').textContent = a.eyebrow; $('aboutTitle').textContent = a.title; $('aboutText').textContent = a.text; $('aboutMore').textContent = P().seeMore;
  $('points').replaceChildren(...a.points.map(([ic, title, text]) => {
    const d = el('div', 'point'); const i = el('span', 'ic'); i.append(svg(MORE_ICONS[ic] || ICONS[ic]));
    d.append(i, el('b', null, title), el('span', null, text)); return d;
  }));
}
function renderFaq() {
  const f = P().faq;
  $('faqEyebrow').textContent = f.eyebrow; $('faqTitle').textContent = f.title; $('faqMore').textContent = P().seeMore;
  $('faqList').replaceChildren(...f.items.map(([key, q, a]) => {
    const d = el('details'); d.dataset.key = key; d.append(el('summary', null, q), el('p', null, a)); return d;
  }));
}
function renderFooter() {
  const f = P().foot;
  const brand = el('div', 'foot-brand');
  const logo = $('homeBtn').cloneNode(true); logo.removeAttribute('id'); logo.addEventListener('click', goHome);
  brand.append(logo, el('p', null, f.tagline), el('small', null, f.small));
  const col = (title, items) => { const c = el('div', 'foot-col'); c.append(el('h3', null, title), ...items); return c; };
  const [sT, s] = f.services, [aT, a] = f.areas, [iT, i] = f.info;
  const call = el('a', null, s[0]); call.href = 'tel:999';
  const help = el('div', 'foot-col foot-help');
  help.append(el('h3', null, f.helpTitle), el('p', null, f.helpText), extLink('github.com/Jerin101/safe-connect', SITE.repo));
  $('footGrid').replaceChildren(brand,
    col(sT, [call, textBtn(s[1], () => openSos(null)), textBtn(s[2], locate), textBtn(s[3], () => findArea(''))]),
    col(aT, ['hospital', 'pharmacy', 'police', 'fuel'].map((c, k) => textBtn(a[k], () => go(`c/${c}`)))),   // all 64 districts (R2)
    col(iT, [textBtn(i[0], () => go('about')), textBtn(i[1], () => go('faq')), textBtn(i[2], () => findArea('')), textBtn(i[3], () => openFaq('source'))]),
    help);
  const nav = el('nav'); nav.setAttribute('aria-label', f.navLabel);
  // The three information pages (#408): real links, always reachable from the footer of every page.
  const pageLink = (label, page) => { const a = el('a', null, label); a.href = `#/${page}`; return a; };
  nav.append(pageLink(P().nav.about, 'about'), pageLink(P().nav.guide, 'guide'), pageLink(P().nav.faq, 'faq'),
    textBtn(f.bottom[0], () => openFaq('privacy')), textBtn(f.bottom[1], () => openFaq('source')), extLink(f.bottom[2], SITE.repo));   // the search test is linked from README only (#108)
  // Phones: night / day lives here, so the header has room for the area name (#108); wide screens keep it in the header.
  const theme = el('button', 'btn foot-theme', P().head.themeLabel); theme.type = 'button'; theme.addEventListener('click', toggleTheme);
  $('footBottom').replaceChildren(el('span', null, f.copy), nav, theme, el('p', 'credit', f.credit));
}
const GP_ICONS = { phone: 'phone', fire: 'fire', health: 'health', woman: 'person', child: 'baby', bag: 'bag', info: 'info', send: 'send', pin: 'pin', flag: 'flag', question: 'help', db: 'db', lock: 'lock', arrow: 'arrow' };
// Quiet single-colour tiles; only 999's tile is soft red (DESIGN.md §3).
const ICON_ROW = [['national-emergency-999', 'phone', 'soft-red'], ['fire-service-102', 'fire', ''], ['health-call-centre-16263', 'health', ''],
  ['women-children-violence-109', 'woman', ''], ['child-helpline-1098', 'child', ''], ['tourist-police-helpline', 'bag', ''], ['info-service-333', 'info', '']];
function iconCircle(path, cls) { const c = el('span', cls ? `circle ${cls}` : 'circle'); c.append(svg(path)); return c; }
// All national numbers from data/national_hotlines.json as an open grid (tap = call); the most used first, with
// a short name; the others with their official name. No actions in it: those are the big buttons (#108).
// Under it, the official source and check date of each number (DESIGN.md §5).
// Only icons that mean the same thing; any other number gets the plain "i".
const CATEGORY_ICON = { fire: 'fire', health: 'health', women_children: 'woman', tourist_police: 'bag' };
function renderIconRow() {
  const items = [], shown = [];
  if (data) {
    const first = ICON_ROW.map(([id]) => id);
    const rest = data.national.filter((n) => !first.includes(n.id)).map((n) => [n.id, CATEGORY_ICON[n.category] || 'info', '']);
    for (const [id, ic, cls] of [...ICON_ROW, ...rest]) {
      const n = data.national.find((x) => x.id === id);
      if (!n || !withPhone(n)) continue;
      const name = P().icons[id] || (lang === 'en' ? n.name_en : n.name_bn);
      const a = el('a', 'icon-item'); a.href = `tel:${n.phones[0]}`;
      a.append(iconCircle(GP_ICONS[ic], cls), el('b', null, name), el('small', null, digits(n.phones[0])));
      items.push(a); shown.push(n);
    }
  }
  $('iconRow').replaceChildren(...items);
  $('iconSrc').hidden = !shown.length;
  $('iconSrcTitle').textContent = P().iconSrc;
  $('numAll').textContent = P().seeMore;   // home shows the first 8; the numbers page shows all
  $('iconSrcList').replaceChildren(...shown.map((n) => {
    const line = el('p', 'src');
    const a = el('a', null, `${t().source} ↗`); a.href = n.source_url; a.target = '_blank'; a.rel = 'noopener';
    line.append(`${P().icons[n.id] || (lang === 'en' ? n.name_en : n.name_bn)} (${digits(n.phones[0])}): `, a, ` · ${t().checked} ${fmtDate(n.checked_on)}`);
    return line;
  }));
}

function primaryBtn(label, fn, href) {
  const b = el(href ? 'a' : 'button', 'btn-primary');
  if (href) { b.href = href; b.target = '_blank'; b.rel = 'noopener'; } else { b.type = 'button'; b.addEventListener('click', fn); }
  b.append(document.createTextNode(label), svg(GP_ICONS.arrow));
  return b;
}
// "What happened?" cards. Numbers in the text come from data/national_hotlines.json, never typed in (CLAUDE.md rule 1).
function renderGuides() {
  $('guideTitle').textContent = P().guideTitle; $('guideText').textContent = P().guideText; $('guideMore').textContent = P().seeMore;
  const num = (id) => data?.national.find((x) => x.id === id)?.phones?.[0];
  const n = num('fire-service-102') && num('disaster-warning-1090') ? { fire: digits(num('fire-service-102')), warn: digits(num('disaster-warning-1090')) } : null;
  const actions = { sos: () => openSos(null), find: () => findArea(''), locate };
  const artIcon = { night: GP_ICONS.send, lost: GP_ICONS.flag, storm: GP_ICONS.fire };
  $('guideCards').replaceChildren(...P().guides.map(([art, title, text, btn, act]) => {
    const c = el('article', 'card');
    const body = el('div', 'body');
    body.append(el('h3', null, title), el('p', null, text.includes('{fire}') ? (n ? fill(text, n) : P().guideStormNoNumbers) : text), primaryBtn(btn, actions[act]));
    const head = el('div', 'head');
    const ic = el('span', 'ico'); ic.setAttribute('aria-hidden', 'true'); ic.append(svg(artIcon[art] || GP_ICONS.info));
    head.append(ic, body.firstChild);                    // the icon sits beside the title, no empty picture box (#108)
    body.prepend(head);
    c.append(body);
    return c;
  }));
}

// Two side cards: save family numbers · report a wrong number.
function renderDuo() {
  const [[ic1, t1, p1, b1], [ic2, t2, p2, b2]] = P().duo;
  const card = (ic, cls, title, text, btn) => {
    const c = el('div', 'duo-card'); const d = el('div');
    d.append(el('h3', null, title), el('p', null, text), btn);
    const badge = el('span', `badge-ic ${cls}`); badge.append(svg(GP_ICONS[ic]));
    c.append(d, badge); return c;
  };
  $('duoCards').replaceChildren(card(ic1, 'c-violet', t1, p1, primaryBtn(b1, saveNumbers)), card(ic2, 'c-amber', t2, p2, primaryBtn(b2, () => findArea(''))));
}
function renderHelp() {
  $('helpTitle').textContent = P().helpTitle;
  const [q, src, priv, rep] = P().help;
  const item = (label, ic, fn, href) => {
    const b = el(href ? 'a' : 'button', 'help-item');
    if (href) { b.href = href; b.target = '_blank'; b.rel = 'noopener'; } else { b.type = 'button'; b.addEventListener('click', fn); }
    const c = el('span', 'circle'); c.append(svg(GP_ICONS[ic])); b.append(c, el('span', null, label)); return b;
  };
  $('helpRow').replaceChildren(item(q, 'question', () => go('faq')), item(src, 'db', () => openFaq('source')), item(priv, 'lock', () => openFaq('privacy')), item(rep, 'flag', () => findArea('')));
}
// Weak-network band: only what works today gets a tick; the rest says "coming soon" (DESIGN.md §2).
function renderNet() {
  $('netTitle').textContent = P().netTitle;
  $('netList').replaceChildren(...P().net.map(([k, text]) => el('li', k === 'soon' ? 'soon' : null, text)));
}

// Sidebar (v3): emergency help card (#103), the district filter, and the "keep it on your phone" card with the short address.
function renderRail() {
  const r = P().rail;
  $('rail').setAttribute('aria-label', r.label);
  $('hcTitle').textContent = r.myArea;
  $('appTitle').textContent = r.appTitle; $('appText').textContent = r.appText;
  $('fTitle').textContent = r.fTitle; $('fDist').textContent = r.fDist; $('fNote').textContent = r.fNote; $('fReset').textContent = r.fReset;
  districtOptions($('railDist'), t().distAll);
}
// "Four roles, one goal" (from #66): one line each, honest about what is not built yet; signing in is never needed for help.
const ROLES = ['user', 'driver', 'volunteer', 'admin'];
function renderRoles() {
  const r = P().roles, names = LANG[lang].auth.roles;
  $('rolesEyebrow').textContent = r.eyebrow; $('rolesT1').textContent = r.t1; $('rolesT2').textContent = r.t2; $('rolesText').textContent = r.text;
  $('rolesSignin').textContent = r.signIn; $('rolesSignin').hidden = true;   // #/account has its own sign-in button right above (#108)
  $('rolesGrid').replaceChildren(...ROLES.map((key) => {
    const d = el('div', 'role');
    const h = el('h3'); const i = el('span', 'ico'); i.append(svg(ROLE_ICON[key])); h.append(i, names[key].name);
    const tag = key === 'volunteer' ? r.volunteerTag : names[key].tag;
    d.append(h, el('p', null, r[key]), el('span', 'tag', tag));
    return d;
  }));
  $('rolesNote').replaceChildren(el('b', null, r.noteB), document.createTextNode(` ${r.note}`));
}
// Warm opening (DESIGN.md §2): greeting by time of day, trust ticks, a one-time welcome that never covers 999.
function renderWarm() {
  const h = new Date().getHours();
  const part = h >= 21 || h < 5 ? 'night' : h < 12 ? 'morning' : h < 17 ? 'noon' : 'evening';
  const dot = el('span', 'dot', part === 'night' ? '☾' : '☀');
  dot.setAttribute('aria-hidden', 'true');
  $('greet').replaceChildren(dot, document.createTextNode(part === 'night' ? P().greet.night : `${P().greet[part]}! ${P().greetTail}`));
  $('trust').replaceChildren(...P().trust.map((x) => el('li', null, x)));
  const w = $('welcome');
  w.hidden = store.get('sc-welcomed') === '1';
  if (w.hidden) return;
  const close = () => { store.set('sc-welcomed', '1'); w.hidden = true; };
  const ok = el('button', 'btn', P().welcomeOk); ok.type = 'button';
  ok.addEventListener('click', close);
  const ol = el('ol'); P().welcomeSteps.forEach((x) => ol.append(el('li', null, x)));
  const row = el('div', 'row'); row.append(ok);   // "save numbers" lives on the Send location page (#108)
  const title = el('h2', null, P().welcomeTitle); title.id = 'welcomeTitle';
  w.replaceChildren(title, ol, row);
}
// Government Directory (SRS FR08, UC-09) on #/numbers: the chosen area's official numbers by role (থানা, UNO,
// স্বাস্থ্য কমপ্লেক্স, ফায়ার সার্ভিস, ইউনিয়ন পরিষদ, গ্রাম পুলিশ), each with its source; an area without checked numbers
// says so and shows 999 and the nearest mapped police station, fire station and hospital. Never an unverified number.
let dirRun = 0;
async function renderDirectory() {
  const box = $('dirArea'), D = P().dir, run = ++dirRun;
  const a = near ? await near.area() : null;
  if (run !== dirRun) return;
  const h = el('h2', null, a ? fill(D.forArea, { a: near.label(a) }) : D.title); h.id = 'dirTitle';
  const change = el('button', 'btn', a ? D.change : D.pick); change.type = 'button'; change.addEventListener('click', pickArea);
  if (!a) { box.replaceChildren(h, el('p', 'muted', D.noArea), change); return; }
  const place = data ? (() => { const last = lastPlace(); return last && near.sameUpazila(last, a) ? last : pilotPlace(a); })() : null;
  if (place) {
    const groups = areaContacts(data, place).filter((g) => g.id !== 'emergency');
    box.replaceChildren(h, el('p', 'muted', D.official), ...groupNodes(groups), change);
    return;
  }
  const alt = el('div', 'sos-area-near');
  box.replaceChildren(h, el('p', 'note', D.none), alt, change);
  near.homeNums(alt, a, { titleId: 'dirNumsTitle', title: false });
}
// a list of contact groups as open/close boxes with every person row (and its source link)
function groupNodes(list) {
  return list.map((gr) => {
    const items = gr.items, callable = items.filter(withPhone).length;
    const d = el('details', 'cat'); const s = el('summary');
    s.append(el('span', null, t().groups[gr.id] || gr.id), el('span', 'count', digits(callable)));
    const body = el('div', 'cat-body');
    if (gr.fallback) body.append(el('p', 'fallback', t().fallback));
    if (gr.noNumbers) body.append(el('p', 'fallback', t().noNumbers));
    [...items].sort((x, y) => withPhone(y) - withPhone(x)).forEach((r) => body.append(personRow(r)));
    d.append(s, body);
    return d;
  });
}
function renderPage() {
  renderWarm(); renderIconRow(); renderGuides(); renderDuo(); renderHelp(); renderNet(); renderHead(); renderNav(); renderAbout(); renderFaq(); renderFooter();
  renderRail(); renderRoles(); renderMyArea();
  $('findTitle').textContent = P().findTitle; $('areaPageTitle').textContent = P().titles.area; $('guidePageTitle').textContent = P().titles.guide; $('numbersTitle').textContent = P().titles.numbers; $('findText').textContent = P().findText;
  $('numRowTitle').textContent = P().numRow.title;
  // End of home: About and Questions are their own pages (#108).
  const link = (label, page) => { const a = el('a', 'btn', label); a.href = `#/${page}`; return a; };
  $('moreLinks').setAttribute('aria-label', P().foot.info[0]);
  $('moreLinks').replaceChildren(link(P().nav.about, 'about'), link(P().nav.faq, 'faq'));
}

/* ---------- text ---------- */
function setText() {
  const s = t();
  document.documentElement.lang = lang;
  $('langBtn').textContent = s.lang;
  $('hello1').textContent = s.hello1; $('hello2').textContent = s.hello2;
  $('lead').textContent = s.lead; $('coverage').textContent = s.coverage; $('h999Text').textContent = s.h999;
  $('quickEyebrow').textContent = s.quickEyebrow; $('quickTitle').textContent = s.quickTitle; $('quickText').textContent = s.quickText;
  districtOptions($('distSel'), s.distAll);
  $('call999Title').textContent = s.call999; $('call999Sub').textContent = s.call999Sub;
  $('locateTitle').textContent = s.locate; $('locateSub').textContent = s.locateSub;
  $('orText').textContent = s.or;
  $('areaLabel').textContent = s.areaLabel; $('areaHint').textContent = s.areaHint; $('areaInput').placeholder = s.areaLabel; $('areaInput').setAttribute('aria-label', s.areaLabel);
  $('backBtn').textContent = s.back; $('changeBtn').textContent = s.change;
  $('shareTitle').textContent = s.shareTitle; $('shareText').textContent = s.shareText;
  $('firstTitle').textContent = s.first; $('firstCalm').textContent = s.firstCalm; $('moreTitle').textContent = s.more;
  $('sosBtnTitle').textContent = s.sosBtn;
  { const L = P().live; $('liveBtnTitle').textContent = L.homeBtn; $('liveBtnSub').textContent = L.homeSub; $('sosLiveLink').textContent = L.homeBtn; }
  $('sosBack').textContent = s.back; $('sosTitle').textContent = s.sosTitle;
  $('sitTitle').textContent = s.sit; $('locTitle').textContent = s.loc; $('sendTitle').textContent = s.send; $('msgTitle').textContent = s.msgT; $('toolsTitle').textContent = P().emergency.tools;
  $('smsHint').textContent = s.smsHint; $('peopleTitle').textContent = s.people;
  $('lblName').textContent = s.name; $('lblRel').textContent = s.rel; $('lblPhone').textContent = s.phone; $('saveBtn').textContent = s.save;
  $('privacy').textContent = s.privacy;
  $('offlineText').textContent = s.offline;
  renderHomeSos();
  renderPage();
}

$('locateBtn').addEventListener('click', locate);
$('areaInput').addEventListener('input', renderSuggest);
$('areaInput').addEventListener('keydown', onAreaKey);
$('distSel').addEventListener('change', () => setDistrict($('distSel').value));
$('railDist').addEventListener('change', () => setDistrict($('railDist').value));
$('fReset').addEventListener('click', () => setDistrict(''));
$('backBtn').addEventListener('click', goHome);
$('homeBtn').addEventListener('click', goHome);
$('areaChip').addEventListener('click', pickArea);
// the header search: the everyday-word search of the categories (SRS FR03)
const openSearch = () => go('c', { after: () => $('nearSearch')?.focus() });
$('hFinder').addEventListener('click', openSearch);
$('hSearch').addEventListener('click', openSearch);
window.addEventListener('resize', markTab);      // keeps the active tab in view and the edge hints right
$('ctaSend').addEventListener('click', () => openSos(null));
$('hcArea').addEventListener('click', openMyArea);
$('autoNoteBtn').addEventListener('click', goToSwitch);
// The header's height changes with the language, text size and window width; the sticky sidebar sits just below it (#103).
new ResizeObserver(([e]) => document.documentElement.style.setProperty('--header-h', `${Math.ceil(e.target.getBoundingClientRect().height)}px`))
  .observe(document.querySelector('header.site'));
$('changeBtn').addEventListener('click', () => findArea(''));
$('langBtn').addEventListener('click', () => {
  lang = lang === 'bn' ? 'en' : 'bn';
  store.set('sc-lang', lang);
  setText();
  if (!$('demo').hidden) showDemo();
  if (data) { renderRecent(); renderSuggest(); renderStats(); renderPlaces(); if (current) renderArea(); }
  if (!$('help').hidden) showHelp(readHash()[1]);
  if (!$('prepare').hidden) renderPrepare();
  if (!$('cat').hidden) near.show($('cat'), readHash().slice(1));
  if (!$('dakun').hidden) dakun.show($('dakun'));
  if (!$('provide').hidden) provide.show($('provide'));
  if (!$('live').hidden) route();
  if (!$('sos').hidden) showEmergency();
  if ($('main').dataset.page === 'home') renderHome();
  if (!$('sos').hidden) { renderOpened(); renderSituations(); renderLoc(); renderPeople(); refreshMessage(); if (!$('sosDemo').hidden) fillDemo($('sosDemo'), $('sosDemoText'), $('sosDemoChips'), setSosPos); }
  auth.setText();
  setTitle();
});
function toggleTheme() {
  const root = document.documentElement;
  const dark = root.dataset.theme === 'dark';   // light unless night was picked (UI refresh)
  root.dataset.theme = dark ? 'light' : 'dark';
  store.set('sc-theme', root.dataset.theme);   // remembered on this phone (SRS FR02, NFR06)
  syncDisplay();
}
$('themeBtn').addEventListener('click', toggleTheme);
// Easy mode (plan section 6, accessibility): bigger text and buttons and stronger contrast; kept on this phone only.
function setEasy(on) {
  document.documentElement.dataset.easy = on ? '1' : '0';
  $('easyBtn').setAttribute('aria-pressed', String(on));
  store.set('sc-easy', on ? '1' : '0');
  syncDisplay();
}
// Phones (max 430 px): the night / day button has no room in the header, so "Aa" opens a small Display menu with both switches.
const phoneHeader = matchMedia('(max-width: 430px)');
// The phone's address bar takes the page colour (the --bg token), so night colours reach it too.
function syncThemeColor() {
  const meta = document.querySelector('meta[name="theme-color"]');
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  if (meta && bg) meta.setAttribute('content', bg);
}
function syncDisplay() {
  syncThemeColor();
  $('dispTheme').setAttribute('aria-pressed', String(document.documentElement.dataset.theme === 'dark'));
  $('dispEasy').setAttribute('aria-pressed', String(document.documentElement.dataset.easy === '1'));
}
function showDisplayMenu(on) { $('dispMenu').hidden = !on; $('easyBtn').setAttribute('aria-expanded', String(on)); }
$('easyBtn').addEventListener('click', () => { if (phoneHeader.matches) showDisplayMenu($('dispMenu').hidden); else setEasy(document.documentElement.dataset.easy !== '1'); });
$('dispTheme').addEventListener('click', toggleTheme);
$('dispEasy').addEventListener('click', () => setEasy(document.documentElement.dataset.easy !== '1'));
document.addEventListener('click', (e) => { if (!$('dispMenu').hidden && !e.target.closest('#dispMenu, #easyBtn')) showDisplayMenu(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('dispMenu').hidden) { showDisplayMenu(false); $('easyBtn').focus(); } });
phoneHeader.addEventListener('change', () => showDisplayMenu(false));
setEasy(store.get('sc-easy') === '1');
{ const th = store.get('sc-theme'); if (th === 'dark' || th === 'light') document.documentElement.dataset.theme = th; }
syncThemeColor();

setText();
// Sign-in (P45, #73): the account button, the sign-in modal and #/account; help never waits for it.
// The workspace (P35, #78) uses the same family list as "Send location" ("sc-family") and the area names.
const auth = initAuth({
  $, el, store, fill, digits, lang: () => lang, texts: () => LANG[lang], showView, goHome, openSos, locate, go,
  accountChanged: (on) => { acctOn = on; renderNav(); },
  toast: showToast,
  liveState: () => live.sosState(),     // "My activity" (#372): a live share only while one really exists on this phone
  people: { get: getPeople, set: setPeople, norm: normPhone, changed: () => { renderHomeSos(); if (!$('sos').hidden) { renderPeople(); renderSend(); } } },
  placeName: (p) => (data && data.docs[p.district] ? { title: placeTitle(p), sub: placeSub(p) } : null),
  autoSwitch,                           // Settings shows the same auto-location switch as home (#105)
  openArea: (p) => openArea(p, null),
  // Reports (P18, issue #79): the record a report is about, looked up in data/ on this phone.
  findRecord: (dkey, id) => (data && data.docs[dkey] ? data.docs[dkey].records.find((r) => r.id === id) || null : null),
  districtName: (dkey) => { const d = districtOf(dkey); return d ? (lang === 'bn' ? d.bn : d.en) : dkey; },
  fmtDate,
});
// Pages: show the page in the address now; an area address waits for the data it needs.
history.scrollRestoration = 'manual';
makeNear();
initDriverWatch({ el, store, go, toast: showToast, texts: () => LANG[lang].page.provide, onProvidePage: () => !$('provide').hidden });   // new-call alert on every page for an online driver (#369)
window.addEventListener('hashchange', () => route());
const isPlace = () => ['area', 'help'].includes(readHash()[0]) && readHash().length > 1;   // these wait for the data
if (!isPlace()) route();
try {
  [data, locations, upazilaCentres] = await Promise.all([
    loadAll('data/'),
    loadLocations('data/').catch(() => null),
    loadUpazilaCentres('data/').catch(() => []),
  ]);
  areaIndex = buildAreaIndex(data);
  if ($('areaInput').value) renderSuggest();   // something was typed while the data was loading (#448)
  renderRecent(); renderStats(); renderPlaces(); renderIconRow(); renderGuides(); renderMyArea();
  if ($('main').dataset.page === 'home') renderHome(); else syncArea();   // the pilot numbers need the data
  if ($('main').dataset.page === 'numbers') renderDirectory();   // the directory needs the official data too
  if (!$('sos').hidden) showEmergency();   // the helplines need the data
  autoLoc.resume();                     // only when the person turned it on and the browser allows it
} catch (err) {
  dataFailed = true;
  msg(`${err.message}. Please reload the page.`);
  if (!$('sos').hidden) showEmergency();
}
if (isPlace()) route();

// Calm notice while the phone has no internet; it goes away by itself when the internet is back.
function showOnline() { $('offlineNote').hidden = navigator.onLine; }
initNetStatus(() => t().net);
window.addEventListener('online', showOnline);
window.addEventListener('offline', showOnline);
// WhatsApp and Messenger turn off and on with the internet.
const sendOnline = () => { if (!$('sos').hidden) renderSend(); };
window.addEventListener('online', sendOnline);
window.addEventListener('offline', sendOnline);
showOnline();

// Offline app (P34): save the site on this phone after the first visit, so it opens with no internet.
// Registered after the data is loaded, so it does not slow down the first view.
if ('serviceWorker' in navigator) navigator.serviceWorker.register('service-worker.js').catch(() => {});
