/** Where each thing of a day happens, in order. Shared by the map and the plan. */
const ORDER = ['breakfast', 'morning', 'lunch', 'afternoon', 'dinner', 'evening'];
const has = p => p?.lat != null && p?.lng != null;
/** "No breakfast (sleep in)" is a gap in the day, not a stop. */
export const isSkip = x => /^no (breakfast|lunch)\b/i.test(x.title || '');
const HOME = /\b(cook|kochen|at home|the house|zuhause|airbnb|cabin|by the fire|board games?)\b/i;

/** Stay where the day starts and where it ends (different on the day you move). */
export function homes(date, stays = []) {
  const evening = stays.find(s => s.start_date && s.end_date && date >= s.start_date && date < s.end_date);
  const morning = stays.find(s => s.end_date === date) || evening;
  return { morning: morning || null, evening: evening || morning || null };
}

/** Without a place of its own: eating in, breakfast and chilling are at the stay; anything else is where we just were. */
const atHome = (x, idea) => x.kind === 'downtime' || x.slot === 'breakfast' || idea?.kind === 'food' || HOME.test(x.title || '');

const near = (a, b) => Math.abs(a.lat - b.lat) < 0.0008 && Math.abs(a.lng - b.lng) < 0.0012; // about 90 m

/** [{item, idea, n, lat, lng, name, assumed, home}] ; lat/lng are missing if nothing is known at all. */
export function dayStops({ date, schedule = [], ideas = [], stays = [] }) {
  const items = schedule.filter(x => x.date === date && !isSkip(x)).sort((a, b) => ORDER.indexOf(a.slot) - ORDER.indexOf(b.slot) || a.id - b.id);
  const { morning, evening } = homes(date, stays);
  const moveAt = items.findIndex(x => x.kind === 'travel');
  const spot = s => (has(s) ? { lat: s.lat, lng: s.lng, name: s.name, home: true } : null);
  let last = spot(morning) || spot(evening);
  return items.map((item, k) => {
    const idea = ideas.find(i => i.id === item.idea_id);
    let at;
    if (has(idea)) at = { lat: idea.lat, lng: idea.lng, name: idea.place || idea.title, assumed: false };
    else {
      // on moving day the new stay counts from the drive on, or from the afternoon if no drive is planned
      const moved = moveAt >= 0 ? k >= moveAt : ORDER.indexOf(item.slot) >= 3;
      const home = spot(moved ? evening : morning) || spot(evening) || spot(morning);
      at = { ...((item.kind === 'travel' || atHome(item, idea) ? home : last) || home || last || {}), assumed: true };
    }
    const h = [morning, evening].find(s => has(s) && has(at) && near(s, at));
    if (h) at.home = true; else delete at.home;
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
