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

test('the same food under a slightly other name is one line', async () => {
  const { foodKey, mergeNeeds } = await import('../public/recipes.js');
  for (const [a, b] of [['Onion', 'onions'], ['Tomatoes', 'Tomato'], ['Zwiebeln', 'Zwiebel'], ['Tomaten', 'Tomate'], ['Cream (30%)', 'cream']]) assert.equal(foodKey(a), foodKey(b));
  const rows = [{ item: 'Onion', qty: '2', auto: true, have: true }, { item: 'Wine', qty: '' }, { item: 'Mince', qty: '500 g', auto: true }];
  const more = mergeNeeds(rows, [{ item: 'Onions', qty: '4' }, { item: 'Mince', qty: '1 kg' }, { item: 'Cream', qty: '200 ml' }]);
  assert.deepEqual(more.map(n => [n.item, n.qty]), [['Onion', '4'], ['Wine', ''], ['Mince', '1 kg'], ['Cream', '200 ml']]);
  assert.equal(more[0].have, true);
  assert.deepEqual(mergeNeeds(rows, [{ item: 'Rice', qty: '300 g' }], true).map(n => n.item), ['Wine', 'Rice']); // another dish: typed by hand stays
});
