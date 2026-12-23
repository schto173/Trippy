// Where does a Komoot route begin, and where do we park? Read from the tour's own page (the one a browser
// gets) and OpenStreetMap, so nothing is guessed by the AI.
import { distanceKm } from './ai.js';
import { komootRoute } from './public/komoot.js';

const UA = 'Trippy/1.0 (private group trip planner; https://github.com/schto173/Trippy)';
const get = (url, init = {}) => fetch(url, { ...init, headers: { 'User-Agent': UA, ...init.headers }, signal: AbortSignal.timeout(20000) });

export function parseTourPage(html) {
  const json = String(html).replace(/\\+"/g, '"'); // the tour data sits in the page as an escaped string
  const start = json.match(/"start_point":\{"lat":(-?[\d.]+),"lng":(-?[\d.]+)/);
  if (!start) return null;
  const num = key => Number(json.match(new RegExp(`"${key}":([\\d.]+)`))?.[1]) || null;
  const [distance, duration, up] = ['distance', 'duration', 'elevation_up'].map(num);
  return { lat: Number(start[1]), lng: Number(start[2]), km: distance && Math.round(distance / 100) / 10, ascent: up && Math.round(up), minutes: duration && Math.round(duration / 60) };
}

const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

/** Nearest public car park within 700 m (OpenStreetMap), or null. Throws when the service is down. */
async function findParking(start, waits) {
  const query = `[out:json][timeout:15];nwr(around:700,${start.lat},${start.lng})[amenity=parking];out center tags 40;`;
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await get(OVERPASS[attempt % OVERPASS.length], { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `data=${encodeURIComponent(query)}` });
      if (!res.ok) throw new Error(`Overpass ${res.status}`);
      const { elements = [] } = await res.json();
      return elements
        .filter(e => !/^(private|customers|no|permit)$/.test(e.tags?.access || ''))
        .map(e => ({ lat: e.center?.lat ?? e.lat, lng: e.center?.lon ?? e.lon, name: e.tags?.name || null }))
        .filter(p => p.lat != null)
        .sort((a, b) => distanceKm(start, a) - distanceKm(start, b))[0] || null;
    } catch (e) {
      if (attempt >= waits.length) throw e;
      await new Promise(done => setTimeout(done, waits[attempt]));
    }
  }
}

async function village({ lat, lng }) {
  try {
    const { address = {} } = await (await get(`https://nominatim.openstreetmap.org/reverse?format=json&zoom=14&lat=${lat}&lon=${lng}`)).json();
    return address.village || address.town || address.city || address.municipality || null;
  } catch { return null; }
}

const time = m => (m >= 60 ? `${Math.floor(m / 60)} h${m % 60 >= 5 ? ` ${Math.round((m % 60) / 5) * 5} min` : ''}` : `${m} min`);

/** {lat, lng, place, parking, duration} for a route link, or null when the tour can't be read (private, not a tour). */
export async function findStart(routeUrl, { waits = [3000, 8000] } = {}) {
  const route = komootRoute(routeUrl);
  if (!route) return null;
  const res = await get(route.url);
  if (res.status >= 500 || res.status === 429) throw new Error(`Komoot ${res.status}`);
  const tour = res.ok ? parseTourPage(await res.text()) : null;
  if (!tour) return null;
  let parking = null, retry = false;
  try { parking = await findParking(tour, waits); } catch { retry = true; } // use the start for now, look again later
  const where = await village(tour);
  const named = label => (where && !label.includes(where) ? `${label}, ${where}` : label);
  return {
    retry,
    lat: tour.lat, lng: tour.lng,
    place: named('Start of the route'),
    parking: parking && { lat: parking.lat, lng: parking.lng, name: named(parking.name || 'Car park') },
    duration: [tour.minutes && time(tour.minutes), tour.km && `${tour.km} km`, tour.ascent && `${tour.ascent} m up`].filter(Boolean).join(' · ') || null,
  };
}

/** Fills in the start of every new or changed route, one at a time. */
export function startQueue(db, onChange, find = findStart) {
  const failed = new Map();
  let running = false;
  const next = () => db.state().ideas.find(i => i.route_url && !i.archived && i.route_checked !== i.route_url && !(failed.get(i.route_url) > Date.now()));
  return async function run() {
    if (running) return;
    running = true;
    try {
      for (let idea = next(); idea; idea = next()) {
        try {
          const start = await find(idea.route_url);
          db.setStart(idea.id, idea.route_url, start);
          if (start?.retry) failed.set(idea.route_url, Date.now() + 10 * 60_000);
          onChange();
        } catch (e) {
          failed.set(idea.route_url, Date.now() + 10 * 60_000);
          console.warn(`no start for "${idea.title}":`, e.message);
        }
      }
    } finally { running = false; }
  };
}
