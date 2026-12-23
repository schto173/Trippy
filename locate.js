import { parseCoordsFromUrl, distanceKm } from './ai.js';
import { isMapsLink } from './public/places.js';

/** Finds the map pin of a place. Names are ambiguous, so what is near the group's stays wins. */
const NEAR = 120; // km from a stay: normal for a day out
const FAR = 300; // km: at most this for something named in full, e.g. a stop on the way
const AT_TOWN = 15; // km: "Restaurant Adler, Hinterzarten" must be around Hinterzarten
const UA = 'trip-planner/1.0 (private group app)';

const cache = new Map();
let queue = Promise.resolve(); // Nominatim allows one request a second
async function search(q, { box, countries } = {}) {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=10&q=${encodeURIComponent(q)}`
    + (box ? `&bounded=1&viewbox=${box.join(',')}` : '') + (countries ? `&countrycodes=${countries}` : '');
  if (cache.has(url)) return cache.get(url);
  const turn = queue;
  let release;
  queue = new Promise(r => { release = r; });
  await turn;
  try {
    const get = () => fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(6000) }).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
    const answer = await get().catch(() => new Promise(r => setTimeout(r, process.env.NODE_ENV === 'test' ? 0 : 1500)).then(get));
    const hits = answer.map(h => ({ lat: Number(h.lat), lng: Number(h.lon), known: Number(h.importance) || 0, label: String(h.display_name || '').split(',').slice(0, 3).join(',') }));
    if (cache.size > 500) cache.clear();
    cache.set(url, hits);
    return hits;
  } catch {
    // down is not the same as "no such place"
    throw Object.assign(new Error('The map search is not answering right now, try again in a moment'), { status: 503 });
  } finally { setTimeout(release, process.env.NODE_ENV === 'test' ? 0 : 1000); }
}

const away = (p, spots) => Math.min(...spots.map(s => distanceKm(p, s)));
// closest wins, but a real town beats a hamlet of the same name ("known" is about 0 for a restaurant, 0.4 for a town)
const closest = (hits, spots, max) => hits.map(h => ({ h, km: away(h, spots) })).filter(x => x.km <= max).sort((a, b) => (a.km - a.h.known * 300) - (b.km - b.h.known * 300))[0]?.h || null;

/** {lat, lng, label} or null. near: the stays. No pin is better than one in the wrong part of the country. */
export async function geocode(q, near = []) {
  q = String(q || '').trim();
  if (!q) return null;
  const spots = near.filter(s => s.lat != null && s.lng != null);
  const parts = q.split(',').map(x => x.trim()).filter(Boolean);
  if (!spots.length) {
    // nothing to compare with (a stay itself): the full text, first around home, then anywhere
    return (await search(q, { countries: 'de,fr,ch,lu,be,at' }))[0] || (await search(q))[0] || null;
  }
  const lats = spots.map(s => s.lat), lngs = spots.map(s => s.lng);
  const box = [Math.min(...lngs) - 1.7, Math.max(...lats) + 1.2, Math.max(...lngs) + 1.7, Math.min(...lats) - 1.2].map(x => x.toFixed(3));
  const full = closest(await search(q, { box }), spots, NEAR);
  if (full) return full;
  if (parts.length > 1) {
    // full name unknown to the map: find the town, then the name around it, else show the town itself
    let town = null;
    for (const t of parts.slice(1).reverse().filter(p => /\p{L}{3}/u.test(p))) {
      town = closest(await search(t.replace(/^\d{4,5}\s+/, ''), { box }), spots, NEAR);
      if (town) break;
    }
    if (town) return closest(await search(parts[0], { box }), [town], AT_TOWN) || { ...town, approx: true };
  }
  return parts.length > 1 ? closest(await search(q), spots, FAR) : null;
}

/** Follows a (short) Google Maps link: exact pin if it has one, otherwise the name in it. */
export async function readMapsLink(link) {
  let url = link;
  for (let hop = 0; hop < 6 && url; hop++) {
    const pin = parseCoordsFromUrl(url);
    const u = new URL(url);
    if (pin) return { pin, name: decodeURIComponent(u.pathname.match(/\/maps\/place\/([^/@]+)/)?.[1]?.replace(/\+/g, ' ') || '') || undefined };
    if (u.hostname.startsWith('consent.')) { url = u.searchParams.get('continue'); continue; }
    const name = u.pathname.match(/\/maps\/place\/([^/]+)/)?.[1]?.replace(/\+/g, ' ') || u.searchParams.get('q') || u.searchParams.get('query') || u.searchParams.get('destination');
    if (name) return { name: decodeURIComponent(name) };
    if (!isMapsLink(url)) return {};
    try {
      const res = await fetch(url, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(6000) });
      const next = res.headers.get('location');
      url = next && new URL(next, url).href;
    } catch { return {}; }
  }
  return {};
}

/** The pin of an idea: a pasted Google Maps link says it best, then the place name. */
export async function locate({ place, maps_url }, stays = []) {
  if (maps_url && isMapsLink(maps_url)) {
    const { pin, name } = await readMapsLink(maps_url);
    if (pin) return { ...pin, name, label: 'Google Maps link' };
    const g = name && await geocode(name, stays);
    if (g) return { ...g, name };
  }
  return geocode(place, stays);
}

/** Like geocode/locate for AI drafts: no pin when the search is down, the draft still works. */
export const tryLocate = (idea, stays) => locate(idea, stays).catch(() => null);

/** Once: look up again what sits suspiciously far from every stay, or only has a short link. */
export async function repairPins(db) {
  if (db.getSetting('pins_checked')) return 0;
  const { ideas, stays } = db.state();
  const spots = stays.filter(s => s.lat != null);
  if (!spots.length) return 0;
  let fixed = 0;
  for (const i of ideas) {
    if (i.kind === 'food' || i.pin_exact || (!i.place && !i.maps_url)) continue;
    const far = i.lat == null || away(i, spots) > NEAR;
    if (!far && !i.maps_url) continue;
    const g = await locate(i, stays);
    if (g ? distanceKm(g, i.lat == null ? { lat: 0, lng: 0 } : i) > 1 : i.lat != null && away(i, spots) > FAR) { db.setPin(i.id, g); fixed++; }
  }
  db.setSetting('pins_checked', '1');
  return fixed;
}
