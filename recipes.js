import { fetchPage, glmJson, cleanNeeds, tidyDetails, aiEnabled } from './ai.js';
import { dishName } from './public/recipes.js';

/** Finds a real recipe for a dish, so the ingredients have a source people can open. */
const BASE = process.env.GLM_BASE_URL || 'https://api.z.ai/api/coding/paas/v4';
const words = s => new Set(String(s || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 3));
const about = (title, dish) => { const t = [...words(title)]; return [...words(dish)].some(w => t.some(x => x.includes(w) || w.includes(x))); };

async function webSearch(query) {
  const res = await fetch(`${BASE}/web_search`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.GLM_API_KEY}` },
    body: JSON.stringify({ search_engine: 'search-prime', search_query: query.slice(0, 70), count: 10, location: 'us' }),
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`search ${res.status}`);
  return ((await res.json()).search_result || []).map(x => ({ url: String(x.link || ''), title: String(x.title || '') }))
    .filter(x => /^https:\/\//.test(x.url) && !/^https:\/\/www\.google\./.test(x.url));
}

// English, in grams, and they let us read the page. Tried in this order; any other readable site comes after.
const FAVOURITES = ['recipetineats.com', 'jamieoliver.com'];
const rank = u => { const n = FAVOURITES.findIndex(h => host(u) === h); return n < 0 ? FAVOURITES.length : n; };

/** The best English recipe page for a dish that can really be read, or null. */
export async function findRecipe(dish) {
  const queries = [`recipetineats ${dish} recipe`, `${dish} recipe`];
  const search = q => webSearch(q).catch(() => []).then(r => (r.length ? r : webSearch(q).catch(() => []))); // now and then it returns nothing the first time
  const hits = (await Promise.all(queries.map(search))).flat().filter(x => about(x.title, dish));
  const urls = [...new Set(hits.map(x => x.url.replace(/[?&]srsltid=[^&#]*/, '')))].sort((a, b) => rank(a) - rank(b)).slice(0, 8);
  const pages = await Promise.all(urls.map(u => fetchPage(u, { timeoutMs: 6000 })));
  return pages.find(p => p.text.startsWith('Recipe:') && about(p.text.slice(0, 120), dish)) || null;
}

const host = u => new URL(u).hostname.replace(/^www\./, '');

/** Bases a dish on a real recipe. Returns the changed fields; the draft stays as it is if nothing was found. */
export async function groundRecipe({ title, dish, ctx = '', people = 4 }) {
  if (!aiEnabled()) return {};
  const page = await findRecipe(dishName(dish || title)).catch(() => null);
  if (page) {
    try {
      const r = await glmJson(`${ctx}

Rewrite the recipe on this page for ${people} people, in English. Stay with THIS recipe: same ingredients and method, only convert the amounts: g and ml instead of cups and ounces, keep tsp and tbsp, round to amounts people use (650 g, not 640 g). Reply with JSON only:
{"fits": true if the page really is a recipe for "${title}", else false,
"details":"first line exactly like: Serves ${people} · about 40 min. After it 4-7 short numbered steps, one per line, separated by \\n",
"duration":"cooking time",
"needs":[{"item":"name","qty":"amount for ${people} people","category":"food"}]}
needs = every ingredient (max 15) except salt, pepper, oil and water; item = plain shopping name, max 4 words, no brackets; how to cut it belongs in the steps.`, page.text.slice(0, 5000), { timeoutMs: 60000 });
      const needs = cleanNeeds(r.needs);
      if (r.fits !== false && needs.length > 1) {
        return { source_url: page.finalUrl, details: `${tidyDetails(r.details) || ''}\nRecipe from ${host(page.finalUrl)}`.trim(), needs, ...(r.duration && { duration: String(r.duration) }) };
      }
    } catch { /* keep the model's own version */ }
  }
  return {};
}
export const OWN = 'The AI’s own version, no recipe found to link.';
