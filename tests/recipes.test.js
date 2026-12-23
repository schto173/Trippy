import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { dishName, chefkochSearch, isChefkoch } from '../public/recipes.js';
import { fetchPage } from '../ai.js';

const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; });

test('the search uses the dish, not the words around it', () => {
  assert.equal(dishName('Cook: Raclette night'), 'Raclette');
  assert.equal(dishName('Cook: pasta (easy first night)'), 'pasta');
  assert.equal(dishName('Dinner'), 'Dinner');
  assert.equal(chefkochSearch('Käsespätzle'), 'https://www.chefkoch.de/rs/s0/K%C3%A4sesp%C3%A4tzle/Rezepte.html');
});
test('only Chefkoch itself counts as Chefkoch', () => {
  assert.ok(isChefkoch('https://www.chefkoch.de/rezepte/1/x.html'));
  assert.ok(!isChefkoch('https://chefkoch.de.evil.io/x'));
});
test('a recipe page gives its real ingredients to the AI', async () => {
  const ld = { '@graph': [{ '@type': 'WebPage' }, { '@type': ['Recipe'], name: 'Flammkuchen', recipeYield: '4', recipeIngredient: ['200 g Mehl', '100 g Speck'], recipeInstructions: [{ text: 'Teig kneten.' }, 'Backen.'] }] };
  globalThis.fetch = async () => new Response(`<title>x</title><script type="application/ld+json">${JSON.stringify(ld)}</script><p>${'blah '.repeat(3000)}</p>`, { headers: { 'content-type': 'text/html' } });
  const p = await fetchPage('https://x.example/r');
  assert.match(p.text, /^Recipe: Flammkuchen\. Serves: 4\. Ingredients: 200 g Mehl; 100 g Speck\. Steps: Teig kneten\. Backen\./);
});
