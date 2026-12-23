// Weather per stay from Open-Meteo (free, no key), reduced to four kinds: sun, cloud, rain, snow.
// Cached for an hour; forecasts reach about 16 days ahead, later days simply have no weather.
const RANK = { sun: 0, cloud: 1, rain: 2, snow: 3 };

/** WMO weather code -> sun | cloud | rain | snow */
export function kindOf(code) {
  if (code == null) return null;
  if (code <= 1) return 'sun';
  if (code <= 48) return 'cloud'; // 2-3 cloudy, 45/48 fog
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  return 'rain'; // drizzle, rain, showers, thunder
}

/** Most common kind in a list; a tie goes to the worse one. */
function majority(kinds) {
  const n = {};
  for (const k of kinds) if (k) n[k] = (n[k] || 0) + 1;
  return Object.keys(n).sort((a, b) => n[b] - n[a] || RANK[b] - RANK[a])[0] || null;
}

const SLOT_HOURS = { breakfast: [7, 10], morning: [9, 12], lunch: [12, 14], afternoon: [13, 17], dinner: [18, 20], evening: [19, 23] };

/** Open-Meteo response -> { 'YYYY-MM-DD': { day, morning, afternoon, evening } } */
export function parseForecast(json) {
  const out = {};
  const daily = json?.daily;
  daily?.time?.forEach((d, i) => { out[d] = { day: kindOf(daily.weather_code[i]) }; });
  const hourly = json?.hourly;
  if (hourly?.time) {
    const bySlot = {};
    hourly.time.forEach((t, i) => {
      const d = t.slice(0, 10), h = Number(t.slice(11, 13));
      for (const [slot, [a, b]] of Object.entries(SLOT_HOURS)) {
        if (h >= a && h < b) ((bySlot[d] ||= {})[slot] ||= []).push(kindOf(hourly.weather_code[i]));
      }
    });
    for (const [d, slots] of Object.entries(bySlot)) {
      out[d] ||= {};
      for (const [slot, kinds] of Object.entries(slots)) out[d][slot] = majority(kinds);
      out[d].day ||= majority(Object.values(out[d]));
    }
  }
  return out;
}

const cache = new Map(); // "lat,lng" -> { at, data }

async function forecastAt(lat, lng) {
  const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 3600_000) return hit.data;
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&hourly=weather_code&daily=weather_code&timezone=Europe%2FBerlin&forecast_days=16`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const json = await res.json();
    if (!res.ok || json.error) throw new Error(json.reason || res.status);
    const data = parseForecast(json);
    cache.set(key, { at: Date.now(), data });
    return data;
  } catch (e) {
    console.warn('weather unavailable:', e.message);
    if (hit) return hit.data; // stale beats nothing
    cache.set(key, { at: Date.now() - 3000_000, data: {} }); // retry in ~10 min
    return {};
  }
}

/** Weather for each trip day, taken at the stay you sleep at that day (check-out day: the one you leave). */
export async function tripWeather(stays) {
  const out = {};
  for (const s of stays) {
    if (s.lat == null || !s.start_date || !s.end_date) continue;
    const data = await forecastAt(s.lat, s.lng);
    for (const [d, w] of Object.entries(data)) if (d >= s.start_date && d <= s.end_date && !out[d]) out[d] = w;
  }
  return out;
}
