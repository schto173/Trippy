// A photo for an idea, when someone asks for one: GLM writes the search words, we collect candidates (the linked page's preview
// picture + Wikimedia Commons), GLM's vision model looks at them and picks the best, or none.
import { aiEnabled, distanceKm, fetchPage, glmJson } from './ai.js';
import { placeOf } from './public/places.js';

const BASE = () => (process.env.GLM_BASE_URL || 'https://api.z.ai/api/coding/paas/v4').replace(/\/$/, '');
const VISION = () => process.env.GLM_VISION_MODEL || 'glm-4.6v';
const UA = 'Trippy/1.0 (private group trip planner; https://github.com/schto173/Trippy)';

const describe = i => [`${i.kind === 'food' ? 'Dish we cook' : i.kind === 'restaurant' ? 'Place to eat' : i.kind === 'home' ? 'Cosy evening at home' : 'Activity'}: ${i.title}`,
  i.description, placeOf(i) && `Place: ${placeOf(i)}`].filter(Boolean).join('\n');

const plain = html => String(html || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);

/** Wikimedia Commons photo search (free, no key). */
export async function searchCommons(query, { waits = [3000, 10000] } = {}) {
  const url = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=8'
    + `&gsrsearch=${encodeURIComponent(query)}&prop=imageinfo|coordinates&colimit=max&iiprop=url|mime|extmetadata&iiurlwidth=500`;
  let body;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) });
    body = res.ok ? await res.json() : { error: { code: res.status } };
    if (!body.error) break; // "search is too busy" also comes back as 200
    if (attempt >= waits.length) throw new Error(`Commons: ${body.error.code}`);
    await new Promise(done => setTimeout(done, waits[attempt]));
  }
  return Object.values(body.query?.pages || {})
    .sort((a, b) => a.index - b.index)
    .map(p => ({ ...p.imageinfo?.[0], at: p.coordinates?.[0] }))
    .filter(i => i.mime === 'image/jpeg' && i.thumburl)
    .map(i => ({
      lat: i.at?.lat ?? null, lng: i.at?.lon ?? null,
      url: i.thumburl, page: i.descriptionurl,
      title: plain(decodeURIComponent((i.descriptionurl || '').split('File:')[1] || '').replace(/_/g, ' ').replace(/\.\w+$/, '')),
      credit: [plain(i.extmetadata?.Artist?.value), plain(i.extmetadata?.LicenseShortName?.value), 'Wikimedia Commons'].filter(Boolean).join(' · '),
    }));
}

async function download(candidate) {
  try {
    const res = await fetch(candidate.url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) });
    const type = (res.headers.get('content-type') || '').split(';')[0];
    if (!res.ok || !/^image\/(jpeg|png|webp)$/.test(type)) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    return bytes.length > 600_000 ? null : { ...candidate, data: `data:${type};base64,${bytes.toString('base64')}` };
  } catch { return null; }
}

/** The vision model looks at the candidates; returns the winner or null. */
async function pickBest(idea, shots) {
  const content = shots.flatMap((s, n) => [{ type: 'text', text: `Photo ${n + 1}${s.title ? ` (file name: ${s.title})` : ''}:` }, { type: 'image_url', image_url: { url: s.data } }]);
  content.push({ type: 'text', text: `${describe(idea)}\n\nWhich photo shows this best to the group? Look at the picture and read its file name (it often says where it was taken). Prefer a clear, bright, modern photo of the actual place, activity or dish; winter is a plus. Never: a map, logo, sign, drawing, museum object, archive or black-and-white picture, or a business or place in another town or country. For a place to eat, take that very business, otherwise a nice view of its town. Do not explain. Reply with exactly BEST=<photo number>, or BEST=0 if none fits.` });
  const res = await fetch(`${BASE()}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.GLM_API_KEY}` },
    body: JSON.stringify({ model: VISION(), temperature: 0.1, messages: [{ role: 'user', content }] }),
    signal: AbortSignal.timeout(90000),
  });
  // one picture the model can't read spoils the whole request: retry with half
  if (res.status === 400 && shots.length > 1) {
    const half = Math.ceil(shots.length / 2);
    return (await pickBest(idea, shots.slice(0, half))) || pickBest(idea, shots.slice(half));
  }
  if (res.status === 400) return null;
  if (!res.ok) throw new Error(`vision model ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const answer = String((await res.json()).choices?.[0]?.message?.content || '');
  const n = Number(answer.match(/BEST\s*=\s*(\d+)/i)?.[1] ?? answer.match(/\d+/g)?.at(-1) ?? 0);
  return shots[n - 1] || null;
}

/** A namesake elsewhere ("Lac Blanc" is in the Alps and in the Vosges) is worse than no photo. */
const farAway = (idea, c) => idea.kind !== 'food' && idea.lat != null && c.lat != null && distanceKm(idea, c) > 30;

/** Returns {url, page, credit} or null when nothing fits. Throws when a service is unreachable. */
export async function findPhoto(idea, { search = searchCommons } = {}) {
  const found = [];
  const link = idea.url || idea.route_url;
  if (link) {
    const page = await fetchPage(link);
    if (/^https:\/\//.test(page.image || '')) found.push({ url: page.image, page: link, credit: `from ${new URL(link).hostname.replace(/^www\./, '')}` });
  }
  const { queries = [] } = await glmJson(
    'You search Wikimedia Commons for a photo. Its search needs few words and every word must match. Give 3 queries of 1-3 words, from specific to general: the place by name, then its town, or for a dish or activity its common English name.\nReply with JSON only: {"queries":["...","...","..."]}',
    describe(idea),
  );
  let searchError;
  const words = queries.slice(0, 3).map(String);
  // first ask for the name among photos taken around there
  if (idea.kind !== 'food' && idea.lat != null && words.length) words.unshift(`${words[0]} nearcoord:30km,${idea.lat},${idea.lng}`);
  for (const q of words) {
    try {
      for (const c of await search(q)) if (!farAway(idea, c) && !found.some(f => f.url === c.url)) found.push(c);
    } catch (e) { searchError = e; }
    if (found.length >= 6) break;
  }
  if (!found.length && searchError) throw searchError; // try again later rather than "no photo"

  const shots = [];
  for (const c of found.slice(0, 6)) { // one at a time: Wikimedia throttles bursts
    const shot = await download(c);
    if (shot) shots.push(shot);
  }
  if (!shots.length) {
    if (found.length) throw new Error('photos could not be downloaded'); // try again later
    return null;
  }
  const best = await pickBest(idea, shots);
  return best && { url: best.url, page: best.page, credit: best.credit };
}

/** Works through ideas without a photo, one at a time. A failure is retried 10 minutes later at the earliest. */
export function photoQueue(db, onChange, find = findPhoto) {
  const failed = new Map(); // idea -> when to try again
  let running = false;
  const next = () => db.state().ideas.find(i => !i.archived && i.image_url === 'wanted' && !(failed.get(`${i.id} ${i.title}`) > Date.now()));
  return async function run() {
    if (running || (find === findPhoto && !aiEnabled())) return;
    running = true;
    try {
      for (let idea = next(); idea; idea = next()) {
        try {
          const photo = await find(idea);
          const now = db.state().ideas.find(i => i.id === idea.id);
          // skip if the idea was deleted, renamed or given a photo while we were searching
          if (!now || now.image_url !== 'wanted' || now.title !== idea.title) continue;
          db.setPhoto(idea.id, photo);
          onChange();
        } catch (e) {
          failed.set(`${idea.id} ${idea.title}`, Date.now() + 10 * 60_000);
          console.warn(`no photo for "${idea.title}":`, e.message);
        }
      }
    } finally { running = false; }
  };
}
