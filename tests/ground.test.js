import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { groundRecipe } from '../recipes.js';
import { openDb } from '../db.js';
const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; delete process.env.GLM_API_KEY; });
const RTE = 'https://www.recipetineats.com/chili/', OTHER = 'https://other.example/chili';
const ld = n => new Response(`<script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', name: n, recipeIngredient: ['500 g mince', 'beans'] })}</script>`, { headers: { 'content-type': 'text/html' } });
const web = ({ rte = true, other = true, fits = true, emptyFirst = false } = {}) => {
  process.env.GLM_API_KEY = 'x';
  let calls = 0;
  globalThis.fetch = async u => {
    u = String(u);
    if (u.endsWith('/web_search')) return Response.json({ search_result: emptyFirst && calls++ < 2 ? [] : [{ title: 'Pizza', link: 'https://pizza.example/' }, { title: 'Chili con Carne', link: `${OTHER}?srsltid=abc` }, { title: 'Chili con Carne', link: RTE }] });
    if (u.includes('/chat/completions')) return Response.json({ choices: [{ message: { content: JSON.stringify({ fits, details: '1. Cook', needs: [{ item: 'mince', qty: '500 g' }, { item: 'beans' }] }) } }] });
    if (u === RTE) return rte ? ld('Chili con carne') : new Response('', { status: 403 });
    if (u === OTHER) return other ? ld('Chili con carne') : new Response('', { status: 403 });
    return assert.fail(u);
  };
};
const go = () => groundRecipe({ title: 'Chili con carne' });
test('RecipeTin Eats first, also when another site ranks higher', async () => { web(); const r = await go(); assert.equal(r.source_url, RTE); assert.match(r.details, /Recipe from recipetineats\.com$/); });
test('otherwise another readable site', async () => { web({ rte: false }); assert.equal((await go()).source_url, OTHER); });
test('an empty search is tried again', async () => { web({ emptyFirst: true }); assert.equal((await go()).source_url, RTE); });
test('nothing readable or not that dish: no made-up source', async () => { web({ rte: false, other: false }); assert.deepEqual(await go(), {}); web({ fits: false }); assert.deepEqual(await go(), {}); });
test('own link and recipe source live side by side', () => {
  const db = openDb();
  const id = db.addIdea(db.join('Ann').id, { kind: 'food', title: 'Chili', source_url: RTE });
  db.updateIdea(id, { url: 'https://www.chefkoch.de/rezepte/1/x.html' });
  const i = db.state().ideas[0];
  assert.deepEqual([i.source_url, i.url], [RTE, 'https://www.chefkoch.de/rezepte/1/x.html']);
});
