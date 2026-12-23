/** Where each thing of a day happens, in order. Shared by the map and the plan. */
const ORDER = ['breakfast', 'morning', 'lunch', 'afternoon', 'dinner', 'evening'];
const has = p => p?.lat != null && p?.lng != null;
/** "No breakfast (sleep in)" is a gap in the day, not a stop. */
export const isSkip = x => /^no (breakfast|lunch)\b/i.test(x.title || '');
const HOME = /\b(cook|kochen|at home|the house|zuhause|airbnb|cabin|by the fire|board games?)\b/i;

const COUNTRY = /^(germany|deutschland|france|frankreich|luxem?bou?rg|switzerland|schweiz|suisse|austria|österreich|belgium|belgique|belgien|netherlands|nederland|italy|italia|italien|spain|españa|portugal|uk|united kingdom)$/i;
/** "Adlerweg 3, 79856 Hinterzarten, Germany" -> "Hinterzarten"; without an address the name of the stay. */
export function townOf(stay) {
  const parts = String(stay?.address || '').split(',').map(x => x.trim()).filter(x => x && !COUNTRY.test(x));
  const zip = parts.map(x => x.match(/^(?:[A-Z]{1,2}-)?\d{4,5}\s+(\p{L}.*)$/u)?.[1]).find(Boolean);
  // regions come after the town, streets before it: take the first part without a house number, unless a street is all there is
  return zip || parts.find(x => !/\d/.test(x)) || stay?.name || 'the stay';
}

/** Stay where the day starts (slept there) and where it ends. Null before the first check-in and after the last check-out. */
export function homes(date, stays = []) {
  const dated = stays.filter(s => s.start_date && s.end_date);
  return { morning: dated.find(s => date > s.start_date && date <= s.end_date) || null, evening: dated.find(s => date >= s.start_date && date < s.end_date) || null };
}

/** Without a place of its own: eating in, breakfast and chilling are at the stay; anything else is where we just were. */
const atHome = (x, idea) => x.kind === 'downtime' || x.slot === 'breakfast' || idea?.kind === 'food' || idea?.kind === 'home' || HOME.test(x.title || '');

const near = (a, b) => Math.abs(a.lat - b.lat) < 0.0008 && Math.abs(a.lng - b.lng) < 0.0012; // about 90 m

/** In one part of the day: the order the group dragged things into (pos); else first out of the old place, then the drive, then into the new one, then the rest. */
const step = x => ({ checkout: 0, checkin: 2 }[x.auto] ?? (x.kind === 'travel' ? 1 : 3));
export const inOrder = items => [...items].sort((a, b) => ORDER.indexOf(a.slot) - ORDER.indexOf(b.slot) || (a.pos ?? 999) - (b.pos ?? 999) || step(a) - step(b) || a.id - b.id);

/** [{item, idea, n, lat, lng, name, assumed, home}] ; lat/lng are missing if nothing is known at all. */
export function dayStops({ date, schedule = [], ideas = [], stays = [] }) {
  const items = inOrder(schedule.filter(x => x.date === date && !isSkip(x)));
  const { morning, evening } = homes(date, stays);
  const spot = s => (has(s) ? { lat: s.lat, lng: s.lng, name: s.name } : null);
  // home is the stay we have the key of: none before check-in, none after check-out
  let home = spot(morning), last = home;
  return items.map((item, k) => {
    const idea = ideas.find(i => i.id === item.idea_id);
    const stay = item.auto && stays.find(s => s.id === item.stay_id);
    let at;
    if (item.auto) {
      at = { ...(spot(stay) || { name: stay?.name }), assumed: false };
      home = item.auto === 'checkin' ? spot(stay) : null;
    } else if (has(idea)) at = { lat: idea.lat, lng: idea.lng, name: idea.place || idea.title, assumed: false };
    else {
      // a drive without a destination goes to the next stay, if we have not checked in there yet
      const next = item.kind === 'travel' && evening && evening !== morning && items.slice(k).some(x => x.auto === 'checkin') ? spot(evening) : null;
      at = { ...(next || (atHome(item, idea) ? home : last) || last || {}), assumed: true };
    }
    if ([morning, evening].some(s => has(s) && has(at) && near(s, at))) at.home = true; else delete at.home;
    if (has(at)) last = { lat: at.lat, lng: at.lng, name: at.name };
    return { item, idea: idea || null, n: k + 1, ...at };
  });
}

/** Same spot = one bullet with all its numbers (none = only the start); legs = the ways between them, in order. */
export function dayRoute(stops, start = null) {
  const placed = stops.filter(has), spots = [], legs = [];
  let prev = null;
  // the day starts where we slept, even if nothing is planned there
  if (has(start) && placed.length) spots.push(prev = { lat: start.lat, lng: start.lng, name: start.name, home: true, assumed: true, stops: [] });
  for (const s of placed) {
    let g = spots.find(x => near(x, s));
    if (!g) spots.push(g = { lat: s.lat, lng: s.lng, name: s.name, home: !!s.home, assumed: true, stops: [] });
    g.stops.push(s);
    g.assumed = g.assumed && s.assumed;
    if (prev && prev !== g) legs.push({ from: prev, to: g });
    prev = g;
  }
  return { spots, legs };
}
/** [1,2,3,5] -> "1–3, 5" */
export const numbers = ns => {
  const out = [];
  for (const n of ns) { const l = out.at(-1); if (l && l[1] === n - 1) l[1] = n; else out.push([n, n]); }
  return out.map(([a, b]) => (a === b ? `${a}` : b === a + 1 ? `${a}, ${b}` : `${a}–${b}`)).join(', ');
};
