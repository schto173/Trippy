import { fetchPage, glmJson, cleanNeeds, tidyDetails, aiEnabled } from './ai.js';
import { isChefkoch } from './public/recipes.js';

/** Finds a real recipe for a dish, so the ingredients have a source people can open. */
const BASE = process.env.GLM_BASE_URL || 'https://api.z.ai/api/coding/paas/v4';
const words = s => new Set(String(s || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 3));
const about = (title, dish) => { const t = [...words(title)]; return [...words(dish)].some(w => t.some(x => x.includes(w) || w.includes(x))); };

async function webSearch(query) {
  const res = await fetch(`${BASE}/web_search`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.GLM_API_KEY}` },
    body: JSON.stringify({ search_engine: 'search-prime', search_query: query.slice(0, 70), count: 10 }),
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`search ${res.status}`);
  return ((await res.json()).search_result || []).map(x => ({ url: String(x.link || ''), title: String(x.title || '') }))
    .filter(x => /^https:\/\//.test(x.url) && !/^https:\/\/www\.google\./.test(x.url));
}

/** page: a recipe that could be read. similar: a Chefkoch link, for when none could. */
export async function findRecipe(dish) {
  const [chef, all] = await Promise.all([`chefkoch.de ${dish} Rezept`, `${dish} Rezept Zutaten`].map(q => webSearch(q).catch(() => [])));
  const fits = [...chef, ...all].filter(x => about(x.title, dish));
  const chefs = fits.filter(x => isChefkoch(x.url) && /\/rezepte\/\d+/.test(x.url));
  const urls = [...new Set([...chefs.slice(0, 2), ...fits.filter(x => !isChefkoch(x.url)).slice(0, 6)].map(x => x.url.replace(/[?&]srsltid=[^&#]*/, '')))];
  const pages = await Promise.all(urls.map(u => fetchPage(u, { timeoutMs: 6000 })));
  const page = pages.find(p => p.text.startsWith('Recipe:')); // in the order above: Chefkoch first
  return { page, similar: chefs[0]?.url };
}

const host = u => new URL(u).hostname.replace(/^www\./, '');

/** Bases a dish on a real recipe. Returns the changed fields; the draft stays as it is if nothing was found. */
export async function groundRecipe({ title, dish, ctx = '', people = 4 }) {
  if (!aiEnabled()) return {};
  const { page, similar } = await findRecipe(dish || title).catch(() => ({}));
  if (page) {
    try {
      const r = await glmJson(`${ctx}

Rewrite the recipe on this page for ${people} people, in English. Stay with THIS recipe: same ingredients and method, only convert the amounts. Reply with JSON only:
{"fits": true if the page really is a recipe for "${title}", else false,
"details":"Serves ${people} · about N min, then 4-7 numbered short steps, lines separated by \\n",
"duration":"cooking time",
"needs":[{"item":"name","qty":"amount for ${people} people","category":"food"}]}
needs = every ingredient (max 15) except salt, pepper, oil and water; item = plain shopping name, max 4 words, no brackets.`, page.text.slice(0, 5000), { timeoutMs: 60000 });
      const needs = cleanNeeds(r.needs);
      if (r.fits !== false && needs.length > 1) {
        return { url: page.finalUrl, details: `${tidyDetails(r.details) || ''}\nRecipe from ${host(page.finalUrl)}`.trim(), needs, ...(r.duration && { duration: String(r.duration) }), recipe: 'read' };
      }
    } catch { /* keep the model's own version */ }
  }
  return similar ? { url: similar, recipe: 'similar' } : {};
}
export const OWN = 'The AI’s own version. The linked recipe is similar, not the same.';
