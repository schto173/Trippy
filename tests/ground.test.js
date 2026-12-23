import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { groundRecipe } from '../recipes.js';
const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; delete process.env.GLM_API_KEY; });
const CHEF = 'https://www.chefkoch.de/rezepte/15/Chili.html', EMMI = 'https://emmi.example/chili';
const ld = n => `<script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', name: n, recipeIngredient: ['500 g Hack', 'Bohnen'] })}</script>`;
const web = ({ chefReadable = false, others = true, fits = true } = {}) => {
  process.env.GLM_API_KEY = 'x';
  globalThis.fetch = async (u, o) => {
    u = String(u);
    if (u.endsWith('/web_search')) return Response.json({ search_result: [{ title: 'Pizza', link: 'https://pizza.example/' }, ...(others ? [{ title: 'Chili con Carne', link: `${EMMI}?srsltid=abc` }] : []), { title: 'Chili con Carne', link: CHEF }] });
    if (u.includes('/chat/completions')) return Response.json({ choices: [{ message: { content: JSON.stringify({ fits, details: '1. Cook', needs: [{ item: 'mince', qty: '500 g' }, { item: 'beans' }] }) } }] });
    if (u === CHEF) return chefReadable ? new Response(ld('Chili'), { headers: { 'content-type': 'text/html' } }) : new Response('', { status: 403 });
    if (u === EMMI) return new Response(ld('Chili'), { headers: { 'content-type': 'text/html' } });
    return assert.fail(u);
  };
};
test('Chefkoch wins if it can be read', async () => { web({ chefReadable: true }); const r = await groundRecipe({ title: 'Chili con carne' }); assert.deepEqual([r.url || CHEF, r.recipe, r.needs.length], [CHEF, 'read', 2]); });
test('otherwise a readable site is used and named', async () => { web(); const r = await groundRecipe({ title: 'Chili con carne' }); assert.equal(r.recipe, 'read'); assert.match(r.details, /Recipe from emmi\.example$/); });
test('nothing readable: a similar link, and never claimed as the source', async () => { web({ others: false }); assert.deepEqual(await groundRecipe({ title: 'Chili con carne' }), { url: CHEF, recipe: 'similar' }); });
test('a page about something else is not used', async () => { web({ fits: false }); assert.equal((await groundRecipe({ title: 'Chili con carne' })).recipe, 'similar'); });
