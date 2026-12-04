// জরুরি সাহায্য (R5 of plan v4, #267): what the #/sos page adds around বিপদ বার্তা: a big 999 call, "এখন যা করবেন"
// for the chosen situation (short steps, then the nearest police station / hospital on the map), this area's
// emergency numbers (official where we have them; elsewhere 999 and the nearest police station, fire station and
// hospital, never an unofficial number), and the 19 national helplines grouped by need, each with its source.
// Nothing here reads the location or sends anything. Built with createElement + textContent.
import { icon } from '../core/icons.js';
import { buildPack, savePack, loadPack, clearPack } from '../core/offlinepack.js';
import { canSpeak, speak, stopSpeaking } from '../core/speak.js';
import { canSiren, startSiren, stopSiren, isOn } from '../core/siren.js';
import { CATS, catById, linesFor } from './soscats.js';

// a situation's own helpline (SRS FR07: harassment → নারী ও শিশু সহায়তা ১০৯, from data/national_hotlines.json)
const SIT_LINE = { harassment: 'women-children-violence-109', sick: 'health-call-centre-16263' };

export function initEmergency(ctx) {
  const { el } = ctx;
  const T = () => ctx.texts();
  const num = (s) => ctx.digits(s);
  let areaRun = 0;
  let packCache = null;   // the saved offline copy (js/core/offlinepack.js), read only when the data files are not there
  const nat = () => ctx.national() || (packCache && packCache.national) || null;

  function call999(box) {
    const a = el('a', 'sos-call'); a.href = 'tel:999';
    const ring = el('span', 'sos-ring'); ring.append(icon('phone'));
    const txt = el('span'); txt.append(el('b', null, T().call999), el('small', null, T().call999Sub));
    a.append(ring, txt);
    const ask = el('div', 'esc'); ask.hidden = true;
    // The page cannot know whether the call connected, so the person tells us; the next steps are guided, never automatic.
    a.addEventListener('click', () => { ask.hidden = false; escalate(ask, 'ask'); });
    // the official source of the 999 record (it is no longer repeated as a row in the helpline list below)
    const rec = (nat() || []).find((r) => r.phones && r.phones.includes('999'));
    const src = rec && /^https:\/\//.test(rec.source_url || '') ? el('a', 'linkbtn sos-call-src', T().source) : null;
    if (src) { src.href = rec.source_url; src.target = '_blank'; src.rel = 'noopener noreferrer'; }
    box.replaceChildren(a, ask, ...(src ? [src] : []));
  }
  // Emergency escalation (plan section 2): 999 first, then one step at a time. Nothing is dialled or sent for the person.
  function escalate(box, stage) {
    const E = T().esc, line = el('div', 'esc-box');
    line.append(el('b', null, E.asked), el('small', null, E.note));
    const row = el('div', 'pills');
    const yes = el('button', 'btn', E.yes); yes.type = 'button'; yes.addEventListener('click', () => { box.replaceChildren(el('p', 'esc-ok', E.thanks)); });
    const no = el('button', 'btn red', E.no); no.type = 'button'; no.addEventListener('click', () => escalate(box, 'next'));
    row.append(yes, no); line.append(row);
    if (stage === 'next') {
      const ol = el('ol', 'sos-steps');
      const li = (txt, node) => { const x = el('li'); x.append(node || txt); ol.append(x); return x; };
      const again = el('a', 'btn red', E.s1); again.href = 'tel:999'; li('', again);
      const sit = ctx.situation && ctx.situation();
      const hl = sit && SIT_LINE[sit] && (nat() || []).find((r) => r.id === SIT_LINE[sit]);
      if (hl && hl.phones && hl.phones.length) { const c = el('a', 'btn', `${E.s2}: ${num(hl.phones[0])}`); c.href = `tel:${hl.phones[0]}`; li('', c); }
      const pol = el('button', 'btn', E.s3); pol.type = 'button'; pol.addEventListener('click', () => ctx.go('c/police')); li('', pol);
      const sms = el('button', 'btn', E.s4); sms.type = 'button'; sms.addEventListener('click', () => ctx.go('send')); li('', sms);
      const fam = el('button', 'btn', E.s5); fam.type = 'button'; fam.addEventListener('click', () => ctx.go('live')); li('', fam);
      line.append(el('p', null, E.next), ol);
    }
    box.replaceChildren(line);
  }

  // "এখন যা করবেন" for the chosen situation; hidden while none is chosen
  function steps(box, sit) {
    const s = T().steps[sit];
    if (!s) { box.hidden = true; box.replaceChildren(); return; }
    const h = el('h2', null, `${s.title}: ${T().whatNow}`); h.id = 'sitStepsTitle';
    const ol = el('ol', 'sos-steps');
    for (const x of s.do) ol.append(el('li', null, x));
    const near = el('div', 'pills');
    const line = SIT_LINE[sit] && (nat() || []).find((r) => r.id === SIT_LINE[sit]);
    if (line && line.phones && line.phones.length) {
      const c = el('a', 'btn red', `${ctx.lang() === 'en' ? line.name_en || line.name_bn : line.name_bn} ${num(line.phones[0])}`); c.href = `tel:${line.phones[0]}`; c.prepend(icon('phone', { size: 'sm' }));
      near.append(c);
    }
    const tools = el('div', 'pills');
    if (canSpeak()) {   // voice help: read the steps aloud (the phone's own voice; nothing is sent)
      const rd = el('button', 'btn loud', T().speak.read); rd.type = 'button'; rd.setAttribute('aria-pressed', 'false');
      const idle = () => { rd.textContent = T().speak.read; rd.setAttribute('aria-pressed', 'false'); };
      rd.addEventListener('click', () => { if (speak([`${s.title}.`, ...s.do], ctx.lang(), idle)) { rd.textContent = T().speak.reading; rd.setAttribute('aria-pressed', 'true'); } });
      const sp = el('button', 'btn ghost loud', T().speak.stop); sp.type = 'button'; sp.addEventListener('click', () => { stopSpeaking(); idle(); });
      tools.append(rd, sp);
    }
    box.replaceChildren(h, ol, ...(tools.children.length ? [tools] : []), ...(near.children.length ? [near] : []));
    box.hidden = false;
  }

  // one number: name, call button, source link
  function callRow(r) {
    const row = el('div', 'r near-row');
    const sq = el('span', 'cat-ic sm'); sq.append(icon(['emergency', 'fire'].includes(r.category) ? 'alert' : r.category === 'health' ? 'health' : 'phone', { size: 'sm' }));
    const b = el('div'); b.append(el('div', 't', ctx.lang() === 'en' ? r.name_en || r.name_bn : r.name_bn || r.name_en));
    const use = T().cats.use && T().cats.use[r.id]; if (use) b.append(el('div', 'small muted', use));
    const acts = el('div', 'acts');
    for (const ph of r.phones) {   // every official number of the record, not only the first
      const c = el('a', r.category === 'emergency' ? 'btn red' : 'btn', num(ph)); c.href = `tel:${ph}`; c.prepend(icon('phone', { size: 'sm' }));
      acts.append(c);
    }
    if (/^https:\/\//.test(r.source_url || '')) { const s = el('a', 'btn ghost', T().source); s.href = r.source_url; s.target = '_blank'; s.rel = 'noopener noreferrer'; acts.append(s); }
    row.append(sq, b, acts);
    return row;
  }

  // The six kinds of help (soscats.js). #/sos shows the list; #/sos/<kind> shows only that kind: its steps, its official
  // numbers (each with its source), the area's contacts that belong to it and the nearby places of that kind.
  let lastView = null, catRun = 0;
  function cats(box) {
    const C = T().cats;
    const h = el('h2', null, C.title); h.id = 'sosCatsTitle';
    const grid = el('div', 'cat-grid'); grid.setAttribute('role', 'list');
    for (const c of CATS) {
      const a = el('a', 'cat-tile sos-cat'); a.href = `#/sos/${c.id}`; a.dataset.cat = c.id; a.setAttribute('role', 'listitem');
      const sq = el('span', 'cat-ic'); sq.append(icon(c.icon));
      a.append(sq, el('b', null, C.list[c.id].name), el('small', null, C.list[c.id].desc));
      grid.append(a);
    }
    box.replaceChildren(h, el('p', 'muted', C.intro), grid);
  }
  function listSteps(c, kids) {
    const items = [];
    for (const k of c.steps) { const s = T().steps[k]; if (s) items.push(...s.do); }
    if (c.tips) items.push(...(T().cats.do[c.id] || []));
    if (!items.length) return;
    const ol = el('ol', 'sos-steps'); for (const x of new Set(items)) ol.append(el('li', null, x));
    kids.push(el('h3', null, T().cats.tips), ol);
  }
  // Official advice, word for word, with its source link, date and the "may be outdated" badge (data/guidance.json)
  function guidanceBlock(c, kids) {
    const items = (ctx.guidance ? ctx.guidance() : []).filter((g) => g.category === c.groups[0] || c.groups.includes(g.category));
    if (!items.length) return;
    const C = T().cats;
    kids.push(el('h3', null, C.guideTitle));
    for (const g of items) {
      if (g.context_bn || g.context_en) kids.push(el('p', 'small', ctx.lang() === 'en' ? g.context_en || g.context_bn : g.context_bn || g.context_en));
      const q = el('blockquote', 'guide-quote', g.source_quote_bn); q.lang = 'bn';
      const a = el('a', null, g.source_title_bn || T().source); a.href = g.source_url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      const meta = el('p', 'small muted'); meta.append(`${T().source}: `, a, ` · ${ctx.fill(C.guideDated, { date: ctx.fmtDate(g.content_dated) })}`);
      kids.push(q);
      if (ctx.lang() === 'en' && g.translation_en) kids.push(el('p', 'small muted', `${C.guideTr} ${g.translation_en}`));
      kids.push(meta);
      if ((g.flags || []).includes('source_older_than_2_years')) kids.push(el('span', 'tag warn', C.guideOld));
    }
  }
  async function category(box, id) {
    const run = ++catRun, c = catById(id), C = T().cats;
    if (!c) { box.replaceChildren(); return; }
    const h = el('h2', null, C.list[id].name); h.id = 'sosCatTitle'; h.tabIndex = -1;
    const back = el('button', 'btn ghost sos-cat-back', C.all); back.type = 'button'; back.addEventListener('click', () => ctx.go('sos'));
    const kids = [back, h, el('p', 'muted', C.list[id].desc)];
    listSteps(c, kids);
    // official numbers for this kind (national list, or the copy saved on this phone when the data files are not here)
    const lines = linesFor(c, nat());
    kids.push(el('h3', null, C.numbers));
    if (lines.length) {
      if (!ctx.national() && packCache) kids.push(el('p', 'small muted', ctx.fill(C.copy, { date: ctx.fmtDate(packCache.savedAt) })));
      const rows = el('div', 'rows'); for (const r of lines) rows.append(callRow(r)); kids.push(rows);
    } else if (!nat() && ctx.dataState && ctx.dataState() === 'loading') kids.push(el('div', 'skeleton'));
    else kids.push(el('p', 'muted', nat() ? C.none : C.noData));
    if (id === 'gov') kids.push(el('p', 'small muted', C.govNote));
    guidanceBlock(c, kids);
    box.replaceChildren(...kids);
    box.dataset.cat = id;
    // this area's contacts of the same kind (official pilot data only; never guessed)
    if (c.area.length && ctx.areaContactsFor) {
      const a = await ctx.near.area().catch(() => null);
      if (run !== catRun) return;
      const recs = a && ctx.areaContactsFor ? ctx.areaContactsFor(a, c.area).filter((r) => r.phones && r.phones.length) : [];
      if (recs.length) {
        const rows = el('div', 'rows'); for (const r of recs) rows.append(callRow(r));
        box.append(el('h3', null, `${C.area}: ${ctx.near.label(a)}`), rows);
      }
    }
    // nearby places of this kind (opens the existing map search)
    if (c.near.length) box.append(el('h3', null, C.nearby), el('p', 'small muted', C.nearbyNote), ctx.near.tiles(c.near));
  }
  // draw the list or one kind; called again when the address changes, the language changes or the saved copy arrives
  function view(catsBox, viewBox, id) {
    lastView = { catsBox, viewBox, id };
    if (catById(id)) { viewBox.hidden = false; category(viewBox, id).catch(() => {}); }
    else { catRun++; viewBox.hidden = true; viewBox.replaceChildren(); }
    cats(catsBox);
  }

  // Siren and silent SOS (guide section B). Both start only after a tap. "Quiet mode" hides every button that makes a sound
  // (siren, read aloud) and opens the messages app with the help message ready; the person still taps send.
  function quiet(on) { document.documentElement.dataset.quiet = on ? '1' : '0'; if (on) { stopSiren(); stopSpeaking(); } }
  function extras(box) {
    const X = T().extras, kids = [];
    if (canSiren()) {
      const b = el('button', 'btn loud siren-btn', X.siren); b.type = 'button'; b.prepend(icon('alert', { size: 'sm' }));
      const paint = () => { b.textContent = isOn() ? X.sirenStop : X.siren; b.prepend(icon('alert', { size: 'sm' })); b.setAttribute('aria-pressed', String(isOn())); };
      b.addEventListener('click', () => { if (isOn()) stopSiren(); else startSiren(paint); paint(); });
      kids.push(b);
    }
    const q = el('button', 'btn ghost', X.silent); q.type = 'button'; q.prepend(icon('msg', { size: 'sm' }));
    const state = () => document.documentElement.dataset.quiet === '1';
    q.addEventListener('click', () => {
      if (state()) { quiet(false); q.textContent = X.silent; q.prepend(icon('msg', { size: 'sm' })); note.textContent = X.silentNote; return; }
      if (!ctx.people().length) { ctx.sendHelp(); note.textContent = X.silentNoFamily; return; }   // no number to send to: the form opens, quiet mode stays off
      quiet(true); q.textContent = X.silentEnd; ctx.sendHelp(); note.textContent = X.silentOn;
    });
    const note = el('p', 'small muted', X.silentNote); note.setAttribute('role', 'status');
    const row = el('div', 'pills'); row.append(...kids, q);
    box.replaceChildren(el('h2', null, X.title), row, note, el('p', 'small muted', X.sirenNote));
  }

  // "Share my live location" on the SOS page (Phase 1). It starts ONLY when the person taps the button; the tap is the consent
  // (the text above the button says what is shared, with whom and for how long). It reuses the Live location page's share, so the
  // family sees the same map. "On" is shown only while a share really exists on this phone (ctx.liveShare.state), and a failure
  // is shown as a failure. The SMS is never sent from here: the link only goes into the message the person sends themselves.
  let liveTimer = null, repaintLive = null, revealedFor = '';
  const revealTools = (box) => { const d = box.closest('details'); if (d) d.open = true; };
  const toolsBadge = (on, text) => { const s = document.getElementById('toolsState'); if (s) { s.textContent = on ? text : ''; s.hidden = !on; } };   // only "on": never the link
  addEventListener('sc-live', () => { if (repaintLive) repaintLive(); });   // one listener for the page's whole life
  function liveShare(box) {
    const api = ctx.liveShare, L = () => T().sosLive;
    if (!api) { box.hidden = true; return; }
    box.hidden = false;
    let note = '', busy = false, failed = '';
    const clock = (ms) => new Intl.DateTimeFormat(ctx.lang() === 'bn' ? 'bn-BD' : 'en-GB', { hour: 'numeric', minute: '2-digit' }).format(ms);
    const say = (text) => { note = text; };
    function paint() {
      clearInterval(liveTimer); liveTimer = null;
      const X = L(), st = api.state();
      toolsBadge(st.active, X.on);
      if (st.active && st.id !== revealedFor) { revealedFor = st.id; revealTools(box); }   // once per share, so a person who folds it again is left alone
      const h = el('h2', null, X.title); h.id = 'sosLiveTitle';
      const status = el('p', 'small', note); status.setAttribute('role', 'status');
      if (st.active) {
        const kids = [h, el('p', 'live-on', X.on), el('p', 'small', ctx.fill(X.endsIn, { t: clock(st.expiresAt) }))];
        kids.push(el('p', st.stale ? 'small warn' : 'small', st.stale ? X.stale : ctx.fill(X.lastSent, { t: clock(st.lastSent) })));
        kids.push(el('p', 'small live-link', st.link), el('p', 'small muted', X.smsNote));
        const row = el('div', 'pills');
        const cp = el('button', 'btn', X.copy); cp.type = 'button'; cp.prepend(icon('copy', { size: 'sm' }));
        cp.addEventListener('click', async () => { try { await navigator.clipboard.writeText(st.link); say(X.copied); } catch { say(X.copyFailed); } paint(); });
        const stop = el('button', 'btn red', X.stop); stop.type = 'button'; stop.disabled = busy;
        stop.addEventListener('click', async () => {
          busy = true; paint();
          let deleted = false; try { deleted = await api.stop(); } catch { deleted = false; }
          busy = false; say(deleted ? X.stopped : X.stoppedLocal); if (!deleted) revealTools(box); paint();
        });
        row.append(cp, stop); kids.push(row, status);
        box.replaceChildren(...kids);
        liveTimer = setInterval(() => { if (!box.isConnected) { clearInterval(liveTimer); liveTimer = null; return; } paint(); }, 10000);
        return;
      }
      const start = el('button', 'btn violet', busy ? X.starting : X.start); start.type = 'button'; start.disabled = busy; start.prepend(icon('locate', { size: 'sm' }));
      start.addEventListener('click', async () => {
        if (busy) return;
        busy = true; failed = ''; say(X.finding); paint();
        let r; try { r = await api.start(); } catch { r = { ok: false, reason: 'failed' }; }
        busy = false;
        if (r.ok) { say(''); } else { failed = r.reason; say(X.err[r.reason] || X.err.failed); revealTools(box); }
        paint();
      });
      const kids = [h, el('p', 'muted', X.intro), start];
      if (failed === 'signin' && ctx.signIn) { const si = el('button', 'btn', X.signIn); si.type = 'button'; si.prepend(icon('user', { size: 'sm' })); si.addEventListener('click', () => ctx.signIn(si)); kids.push(si); }
      kids.push(status, el('p', 'small muted', X.keep));
      box.replaceChildren(...kids);
    }
    repaintLive = () => { if (box.isConnected) paint(); };
    paint();
  }

  // Emergency readiness check (guide section 6): are my family numbers and the offline pack ready BEFORE I need them?
  // It reads only what is already on this phone. Nothing is sent and the location is not read.
  let readyBox = null;   // the box on the page, so it can be drawn again
  addEventListener('sc-people', () => { if (readyBox && readyBox.isConnected) readiness(readyBox).catch(() => {}); });
  async function readiness(box) {
    readyBox = box;
    const R = T().ready, n = ctx.people().length;
    let pack = null; try { pack = await loadPack(); } catch { pack = null; }
    const row = (ok, text, action) => {
      const r = el('li', ok ? 'ready-ok' : 'ready-no'); r.append(icon(ok ? 'check' : 'alert', { size: 'sm' }), el('span', null, text));
      if (!ok && action) { const b = el('button', 'linkbtn', action.label); b.type = 'button'; b.addEventListener('click', action.run); r.append(b); }
      return r;
    };
    const list = el('ul', 'ready-list');
    list.append(
      row(n > 0, n > 0 ? ctx.fill(R.family, { n: num(n) }) : R.noFamily, { label: R.addFamily, run: ctx.openPeople }),
      row(!!pack, pack ? R.pack : R.noPack, null),
    );
    const done = n > 0 && !!pack;
    box.replaceChildren(el('h2', null, R.title), el('p', 'small muted', done ? R.allGood : R.todo), list);
  }

  // Offline emergency pack (plan section 3A): keep the numbers on the phone; show them when the data cannot load.
  // The saved SOS message texts (shown with the saved copy when the data files cannot load): one tap opens the messages app.
  function smsTexts(box, pack) {
    if (!pack.sms || !pack.sms.length) return;
    const P = T().pack, to = ctx.people().map((p) => p.phone).join(',');
    const d = el('details', 'sms-pack'); d.append(el('summary', null, P.smsTitle), el('p', 'small muted', P.smsNote));
    for (const x of pack.sms) {
      const text = ctx.lang() === 'en' ? x.en : x.bn;
      const a = el('a', 'btn ghost', `${x.label}: ${P.smsOpen}`); a.href = `sms:${to}?&body=${encodeURIComponent(text)}`;
      d.append(a);
    }
    box.append(d);
  }
  async function keepPack(noteBox) {
    const P = T().pack, nat = ctx.national();
    let pack = null;
    if (nat) {
      const a = await ctx.near.area().catch(() => null);
      const recs = a && ctx.remembers() && ctx.areaRecords ? ctx.areaRecords(a) : null;   // the area only if the phone may remember it
      pack = buildPack({ national: nat, area: recs, areaLabel: a && recs ? ctx.near.label(a) : '', sms: ctx.smsTemplates ? ctx.smsTemplates() : [] });
      await savePack(pack);
      if (readyBox && readyBox.isConnected) readiness(readyBox).catch(() => {});   // the card now sees the saved pack
    } else {
      pack = await loadPack();
      if (pack && pack.national.length) packCache = pack;
    }
    if (!pack) { noteBox.replaceChildren(); return; }
    const n = pack.national.length + (pack.area ? pack.area.records.length : 0);
    const kids = [el('p', 'small', ctx.fill(P.saved, { n: num(n), date: ctx.fmtDate(pack.savedAt) }))];
    if (pack.area && pack.area.records.length) kids.push(el('p', 'small', ctx.fill(P.area, { area: pack.area.label })));
    const rm = el('button', 'linkbtn', P.clear); rm.type = 'button';
    rm.addEventListener('click', async () => { await clearPack(); noteBox.replaceChildren(el('p', 'small', P.cleared)); });
    kids.push(rm);
    noteBox.replaceChildren(...kids);
    if (!nat && pack.national.length) smsTexts(noteBox, pack);
  }

  return {
    show({ call, sit, steps: stepsBox, extras: extrasBox, ready: readyBox, live: liveBox, ack: ackBox, pack: packBox, cats: catsBox, view: viewBox, cat: catId }) {
      if (extrasBox) extras(extrasBox);
      if (liveBox) liveShare(liveBox);
      if (ackBox && ctx.ackOwner) ctx.ackOwner(ackBox);
      if (readyBox) readiness(readyBox).catch(() => {});
      if (!ctx.national() && !packCache) loadPack().then((p) => { if (p && !ctx.national() && call.isConnected) { packCache = p; call999(call); if (lastView) view(lastView.catsBox, lastView.viewBox, lastView.id); } }).catch(() => {});
      call999(call); steps(stepsBox, sit);
      view(catsBox, viewBox, catId);
      if (packBox) keepPack(packBox).catch(() => {});
    },
    view,
    steps,
  };
}
