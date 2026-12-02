// The six kinds of emergency help on the Emergency Help page (#/sos). Each kind lists which saved helpline groups,
// which area contacts and which nearby-place tiles belong to it, so choosing one shows only that help.
// No phone number is written here: every number still comes from the official data files (or the saved offline copy).
export const CATS = [
  { id: 'police',   icon: 'shield', groups: ['police', 'tourist_police'], area: ['police', 'tourist_police'], near: ['police'],             steps: ['danger', 'followed'] },
  { id: 'medical',  icon: 'health', groups: ['health'],                   area: [],                           near: ['hospital', 'pharmacy'], steps: ['accident', 'sick'] },
  { id: 'fire',     icon: 'alert',  groups: ['fire'],                     area: [],                           near: ['police'],             steps: [], tips: true },
  { id: 'women',    icon: 'user',   groups: ['women_children'],           area: [],                           near: [],                     steps: ['harassment'] },
  { id: 'disaster', icon: 'wave',   groups: ['disaster', 'coast_river'],  area: [],                           near: ['shelter'],            steps: [], tips: true },
  { id: 'gov',      icon: 'gov',    groups: ['information', 'legal', 'anti_corruption'], area: ['local', 'town', 'administration'], near: [], steps: [], tips: false },
];
export const CAT_IDS = CATS.map((c) => c.id);
export const catById = (id) => CATS.find((c) => c.id === id) || null;
// the helplines (national list) that belong to one kind; 999 is the big button on the page, so it is left out
export const linesFor = (cat, national) => (national || []).filter((r) => cat.groups.includes(r.category) && r.phones && r.phones.length && r.phones[0] !== '999');
