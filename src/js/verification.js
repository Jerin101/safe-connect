// How sure are we about a place? (P3) One small pure function, so the rule is the same on every page and is tested.
//   verified          : the record comes from an OFFICIAL list and its source link is an official page (*.gov.bd or acc.org.bd).
//   unverified        : anything else that has a source: every OpenStreetMap place is here, always. Nobody on OpenStreetMap is an official.
//   source-unavailable: an official list record whose source link is missing or is not an official page: we cannot show where it came from.
//   unavailable       : no position, no source and no number: there is nothing a person could use.
// A date is shown only when the data really has one. For OpenStreetMap places the date is when WE copied the data, not a check by anyone,
// so it is named "copiedOn" and never "checkedOn". A report from a person never changes any of this (reports are only read by admins,
// and a fix goes through tools/ and a pull request).
export const OFFICIAL_URL = /^https:\/\/([a-z0-9-]+\.)*(gov\.bd|acc\.org\.bd)(\/|$)/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function verificationOf(p) {
  const url = String((p && p.source_url) || '');
  const hasPos = !!p && p.lat != null && p.lon != null;
  const hasNumber = !!p && Array.isArray(p.phones) && p.phones.length > 0;
  if (p && p.source === 'official') {
    if (!OFFICIAL_URL.test(url)) return { state: 'source-unavailable', sourceName: 'official', sourceUrl: '', checkedOn: '', copiedOn: '' };
    const d = p.source_last_updated || p.checked_on || '';
    return { state: 'verified', sourceName: 'official', sourceUrl: url, checkedOn: DATE.test(d) ? d : '', copiedOn: '' };
  }
  if (!p || (!hasPos && !url && !hasNumber)) return { state: 'unavailable', sourceName: '', sourceUrl: '', checkedOn: '', copiedOn: '' };
  const copied = p.checked_on || '';
  return { state: 'unverified', sourceName: p.source === 'osm' ? 'OpenStreetMap' : String(p.source || ''), sourceUrl: /^https:\/\//.test(url) ? url : '', checkedOn: '', copiedOn: DATE.test(copied) ? copied : '' };
}
