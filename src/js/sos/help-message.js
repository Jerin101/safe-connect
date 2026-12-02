// বিপদ বার্তা (issue #134): the help link, the SMS text and its SMS part count.
// No page, no storage, no network: the coordinates live only in the SMS and after the # of the link
// (CLAUDE.md rule 5). Tested in tests/help-message-test.mjs.

export const SITE_URL = 'https://jerin101.github.io/safe-connect/';   // the site is index.html (#141); old preview.html links still work
export const SITUATIONS = ['danger', 'followed', 'accident', 'sick', 'lost', 'harassment'];   // SRS FR07

// A box around Bangladesh (incl. St Martin's Island): a link outside it shows the calm "check the link" page.
const BD = { south: 20.5, north: 26.7, west: 88.0, east: 92.7 };
export const inBangladesh = (lat, lon) => lat >= BD.south && lat <= BD.north && lon >= BD.west && lon <= BD.east;

// help/<lat>,<lng>,<unix seconds>[,<situation>][,a<accuracy metres>].
// Keep six decimal places; the separate accuracy value communicates real-world uncertainty.
// The accuracy suffix is optional so older family links keep working.
export function helpPath(pos, at, situation = '') {
  const sit = SITUATIONS.includes(situation) ? `,${situation}` : '';
  const metres = Number(pos?.accuracy);
  const acc = Number.isFinite(metres) && metres > 0 && metres < 10000000 ? `,a${Math.min(9999999, Math.round(metres))}` : '';
  return `help/${pos.lat.toFixed(6)},${pos.lon.toFixed(6)},${Math.floor(at / 1000)}${sit}${acc}`;
}
// The live tracking page (js/live/live.js #/track/<id>). Same id shape as js/live/track.js SHARE_ID; anything else gives '' (no link).
const SHARE_ID = /^[A-Za-z0-9]{24,40}$/;
export const trackLink = (id) => (SHARE_ID.test(String(id || '')) ? `${SITE_URL}#/track/${id}` : '');
export const helpLink = (pos, at, situation) => `${SITE_URL}#/${helpPath(pos, at, situation)}`;

// The part after "#/help/". Returns the GPS point and optional device accuracy, or an error.
// Older links without an accuracy suffix remain valid.
const LINK = /^(-?\d{1,2}\.\d{1,6}),(-?\d{1,3}\.\d{1,6}),(\d{9,11})(?:,([a-z]{1,12}))?(?:,a(\d{1,7}))?$/;
export function parseHelp(text, now = Date.now()) {
  const m = LINK.exec(String(text || '').trim());
  if (!m) return { ok: false, reason: 'broken' };
  const lat = Number(m[1]), lon = Number(m[2]), at = Number(m[3]) * 1000;
  const accuracy = m[5] ? Number(m[5]) : null;
  if (m[5] && (!Number.isSafeInteger(accuracy) || accuracy < 1 || accuracy > 9999999)) return { ok: false, reason: 'broken' };
  if (at > now + 10 * 60000) return { ok: false, reason: 'broken' };   // a phone clock a few minutes off is fine
  if (!inBangladesh(lat, lon)) return { ok: false, reason: 'outside' };
  return { ok: true, lat, lon, at, situation: SITUATIONS.includes(m[4]) ? m[4] : null, accuracy };
}

// The police number for the SMS (#143): the thana's officer-in-charge when the upazila has one (office with
// "থানা", post with "অফিসার ইনচার্জ"); else the first police record, which the SMS labels "পুলিশ:" instead of "থানা:".
// items: the police group from areaContacts (already only records with a number). Returns { record, thana } or null.
const has = (text, word) => String(text || '').normalize('NFC').includes(word);
export function pickPolice(items) {
  const list = (items || []).filter((r) => r.phones?.length && r.kind !== 'national');
  const oc = list.find((r) => has(r.office_bn, 'থানা') && has(r.designation_bn, 'অফিসার ইনচার্জ'));
  if (oc) return { record: oc, thana: true };
  return list.length ? { record: list[0], thana: false } : null;
}

export const minutesAgo = (at, now = Date.now()) => Math.max(0, Math.floor((now - at) / 60000));

const fill = (text, values) => text.replace(/\{(\w+)\}/g, (all, key) => (key in values ? values[key] : all));

// texts: { urgent, area, call999, police, link, noLoc } from js/lang/*.json ("bipod.sms" and "noLoc").
// area: "হাতিয়া, নোয়াখালী" or '' (outside our data); police: a number with normal digits or '';
// link: the help link, or '' when there is no location yet.
// trackLink: the live tracking link, added only when a live share really exists (see js/live/live.js sosState); it is ADDED to the
// snapshot link, never in its place, so the family still has the point, its time and its accuracy if the live page is down.
export function buildSms({ texts, situation, area = '', police = '', link = '', trackLink = '', ackLink = '' }) {
  const lines = [`${texts.urgent} ${situation}`];
  if (area) lines.push(fill(texts.area, { a: area }));
  lines.push(police ? `${texts.call999} ${fill(texts.police, { p: police })}` : texts.call999);
  lines.push(link ? fill(texts.link, { l: link }) : texts.noLoc);
  if (trackLink && texts.track) lines.push(fill(texts.track, { l: trackLink }));
  if (ackLink && texts.ack) lines.push(fill(texts.ack, { l: ackLink }));   // only while a confirm request really exists (js/sos/sosack.js)
  return lines.join('\n');
}

// SMS parts: plain GSM letters fit 160 per SMS (153 each when split); anything else (Bangla) fits 70 (67).
const GSM = '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM_EXT = '^{}\\[~]|€';
export function smsParts(text) {
  const chars = [...text];
  const gsm = chars.every((c) => GSM.includes(c) || GSM_EXT.includes(c));
  if (gsm) {
    const n = chars.reduce((s, c) => s + (GSM_EXT.includes(c) ? 2 : 1), 0);
    return { unicode: false, length: n, parts: n <= 160 ? 1 : Math.ceil(n / 153) };
  }
  const n = text.length;                    // UTF-16 units; Bangla letters are one each
  return { unicode: true, length: n, parts: n <= 70 ? 1 : Math.ceil(n / 67) };
}
