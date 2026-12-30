import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCoordsFromUrl, extractJson, nearestStay, extractIdea } from '../ai.js';

test('parses Google Maps place pin over viewport', () => {
  const url = 'https://www.google.com/maps/place/Titisee/@47.89,8.15,14z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d47.8961!4d8.1452';
  assert.deepEqual(parseCoordsFromUrl(url), { lat: 47.8961, lng: 8.1452 });
});

test('parses viewport, q= and OSM urls', () => {
  assert.deepEqual(parseCoordsFromUrl('https://www.google.com/maps/@48.0773,7.0569,13z'), { lat: 48.0773, lng: 7.0569 });
  assert.deepEqual(parseCoordsFromUrl('https://maps.google.com/?q=47.9,8.0'), { lat: 47.9, lng: 8.0 });
  assert.deepEqual(parseCoordsFromUrl('https://www.openstreetmap.org/#map=15/48.05/7.01'), { lat: 48.05, lng: 7.01 });
  assert.equal(parseCoordsFromUrl('https://example.com/no/coords'), null);
});

test('extractJson handles fences and chatter', () => {
  assert.deepEqual(extractJson('Sure!\n```json\n{"a": "x}y", "b": [1, {"c": 2}]}\n```\nEnjoy'), { a: 'x}y', b: [1, { c: 2 }] });
  assert.throws(() => extractJson('no json here'));
});

test('nearestStay picks closest stay with coordinates', () => {
  const stays = [{ id: 1, name: 'BF', lat: 47.9, lng: 8.1 }, { id: 2, name: 'Vosges', lat: 48.05, lng: 6.9 }, { id: 3, name: 'x' }];
  assert.equal(nearestStay({ lat: 48.0, lng: 7.0 }, stays).id, 2);
  assert.equal(nearestStay(null, stays), null);
});

test('extractIdea fails clearly without API key', async () => {
  delete process.env.GLM_API_KEY;
  await assert.rejects(extractIdea({ text: 'sledging' }), /not configured/);
});

const mockGlm = reply => {
  process.env.GLM_API_KEY = 'test';
  const orig = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes('nominatim')) return new Response('[]');
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] }));
  };
  return () => { globalThis.fetch = orig; delete process.env.GLM_API_KEY; };
};

test('bringFromPlan skips items already on the list and links the source', async () => {
  const { bringFromPlan } = await import('../ai.js');
  const restore = mockGlm({ items: [
    { item: 'Sledges', qty: '2', category: 'gear', for: '#5' },
    { item: 'raclette cheese!', category: 'food', for: '#6' },
    { item: 'Thermos', category: 'gear', for: '#5' },
    { item: 'thermos!', category: 'gear', for: '#5' },
  ] });
  try {
    const items = await bringFromPlan({
      schedule: [{ id: 5, kind: 'activity', title: 'Sledging' }, { id: 6, kind: 'meal', title: 'Raclette' }, { id: 7, kind: 'downtime', title: 'Nap' }],
      bring: [{ item: 'Raclette cheese' }],
    });
    assert.deepEqual(items.map(i => [i.item, i.note]), [['Sledges', 'for Sledging'], ['Thermos', 'for Sledging']]);
  } finally { restore(); }
});

test('bringFromPlan with nothing planned does not call AI', async () => {
  const { bringFromPlan } = await import('../ai.js');
  assert.deepEqual(await bringFromPlan({ schedule: [{ id: 1, kind: 'downtime', title: 'Nap' }] }), []);
});

test('brainstorm splits into ideas and normalises fields', async () => {
  const { brainstorm } = await import('../ai.js');
  const restore = mockGlm({ ideas: [
    { kind: 'activity', title: 'Sledging', dogs: 'yes' },
    { kind: 'weird', title: 'Cheese farm', dogs: 'maybe', weather: 'rain' },
    { description: 'no title, dropped' },
  ] });
  try {
    const ideas = await brainstorm({ text: 'uh sledging, and maybe a cheese farm', stays: [] });
    assert.equal(ideas.length, 2);
    assert.deepEqual([ideas[1].kind, ideas[1].dogs, ideas[1].weather], ['activity', 'unknown', 'any']);
  } finally { restore(); }
});

test('extractIdea returns cleaned needs', async () => {
  const restore = mockGlm({ kind: 'activity', title: 'Sledging', needs: [{ item: 'Sledges', category: 'gear' }, { item: 'Tea', category: 'drinks' }, {}] });
  try {
    const idea = await extractIdea({ text: 'sledging', stays: [] });
    assert.deepEqual(idea.needs, [{ item: 'Sledges', qty: null, category: 'gear' }, { item: 'Tea', qty: null, category: 'other' }]);
  } finally { restore(); }
});

test('suggestNeeds skips items already listed for the idea', async () => {
  const { suggestNeeds } = await import('../ai.js');
  const restore = mockGlm({ needs: [{ item: 'Sledges' }, { item: 'Thermos' }] });
  try {
    const n = await suggestNeeds({ idea: { kind: 'activity', title: 'Sledging' }, existing: [{ item: 'sledges' }] });
    assert.deepEqual(n.needs.map(x => x.item), ['Thermos']);
  } finally { restore(); }
});

test('planTips: nothing planned means no AI call; caps at 2 tips', async () => {
  const { planTips } = await import('../ai.js');
  assert.deepEqual(await planTips({ schedule: [] }), []);
  const restore = mockGlm({ tips: [{ text: 'a' }, { text: 'b' }, { text: 'c' }, {}] });
  try {
    assert.deepEqual(await planTips({ schedule: [{ id: 1, date: '2026-12-28', slot: 'evening', kind: 'meal', title: 'Raclette' }] }), [{ text: 'a' }, { text: 'b' }]);
  } finally { restore(); }
});

test('validateActions drops unknown types, bad ids and bad slots; marks confirm', async () => {
  const { validateActions } = await import('../ai.js');
  const st = { ideas: [{ id: 1 }], schedule: [{ id: 7 }], bring: [{ id: 3 }], days: ['2026-12-28', '2026-12-29'] };
  const out = validateActions([
    { type: 'claim', bring_id: '3' },
    { type: 'vote', idea_id: 1, value: 5 },
    { type: 'claim', bring_id: 99 },
    { type: 'move', schedule_id: 7, date: '2026-12-29', slot: 'evening' },
    { type: 'move', schedule_id: 7, date: '2027-05-01' },
    { type: 'plan', date: '2026-12-28', slot: 'lunch', title: 'x' },
    { type: 'rm -rf', x: 1 },
  ], st);
  assert.deepEqual(out.map(a => [a.type, a.confirm]), [['claim', false], ['vote', false], ['move', true], ['plan', true]]);
  assert.equal(out[0].bring_id, 3);
  assert.equal(out[1].value, 1);
});

test('interpretCommand passes through validated actions', async () => {
  const { interpretCommand } = await import('../ai.js');
  const restore = mockGlm({ say: 'You bring the wine.', actions: [{ type: 'claim', bring_id: 3 }, { type: 'claim', bring_id: 4 }] });
  try {
    const r = await interpretCommand({ text: "I'll bring the wine", me: 1, tab: 'bring', today: '2026-12-23',
      state: { stays: [], members: [{ id: 1, name: 'Alex' }], ideas: [], schedule: [], bring: [{ id: 3, item: 'Wine' }] } });
    assert.equal(r.say, "You bring the wine. Part of it I couldn't do.");
    assert.deepEqual(r.actions.map(a => a.bring_id), [3]);
  } finally { restore(); }
});

test('validateActions accepts "#5"-style ids and nested params', async () => {
  const { validateActions } = await import('../ai.js');
  const st = { ideas: [], schedule: [{ id: 5 }], bring: [{ id: 9 }], days: ['2026-12-30'] };
  const out = validateActions([{ type: 'move', schedule_id: '#5', date: '2026-12-30', slot: 'morning' }, { action: 'claim', params: { bring_id: '#9' } }], st);
  assert.deepEqual(out.map(a => [a.type, a.schedule_id ?? a.bring_id]), [['move', 5], ['claim', 9]]);
});

test('interpretCommand is honest when nothing could be done', async () => {
  const { interpretCommand } = await import('../ai.js');
  const restore = mockGlm({ say: 'Moved it!', actions: [{ type: 'move', schedule_id: 77, date: '2026-12-30' }] });
  try {
    const r = await interpretCommand({ text: 'move it', me: 1, tab: 'plan', today: '2026-12-23', state: { stays: [], members: [{ id: 1, name: 'Alex' }], ideas: [], schedule: [], bring: [] } });
    assert.deepEqual(r.actions, []);
    assert.match(r.say, /couldn't do that/);
  } finally { restore(); }
});

test('tidyDetails puts steps and sentences on their own lines', async () => {
  const { tidyDetails } = await import('../ai.js');
  assert.equal(tidyDetails('Serves 4 · about 60 min. 1. Boil potatoes. 2. Fry lardons. 10. Eat.'), 'Serves 4 · about 60 min\n1. Boil potatoes.\n2. Fry lardons.\n10. Eat.');
  assert.equal(tidyDetails('Park at the lot. Dogs on leash are fine.'), 'Park at the lot.\nDogs on leash are fine.');
  assert.equal(tidyDetails('a\nb'), 'a\nb');
  assert.equal(tidyDetails(''), null);
});

test('tripContext describes the trip from its settings', async () => {
  const { tripContext } = await import('../ai.js');
  const c = tripContext({ trip: { name: 'Lisbon', group_size: 5, dogs: '', notes: 'one vegetarian' }, members: [{ name: 'Ana' }],
    stays: [{ name: 'Flat', address: 'Alfama', start_date: '2027-07-01', end_date: '2027-07-05' }] });
  assert.match(c, /Group: 5 people \(Ana\)/);
  assert.match(c, /No dogs\./);
  assert.match(c, /summer/);
  assert.match(c, /one vegetarian/);
  assert.match(tripContext({ trip: { dogs: '1 dog' } }), /Dogs coming along: 1 dog/);
});

test('parseSetup cleans dates, sorts stays and counts people', async () => {
  const { parseSetup } = await import('../ai.js');
  const restore = mockGlm({ trip_name: 'Ski week', group_size: null, people: ['Ana', 'Ben', 'Cy'], dogs: '', notes: 'vegetarian',
    stays: [{ name: 'B', address: 'Somewhere', start_date: '2027-01-05', end_date: '2027-01-08' }, { name: 'A', start_date: 'next friday', end_date: '2027-01-05' }, {}],
    missing: ['exact address of A'] });
  try {
    const d = await parseSetup({ text: 'x', today: '2026-12-23' });
    assert.equal(d.group_size, 3);
    assert.deepEqual(d.stays.map(s => [s.name, s.start_date]), [['B', '2027-01-05'], ['A', null]].sort((a, b) => String(a[1]).localeCompare(String(b[1]))));
    assert.deepEqual(d.missing, ['exact address of A']);
  } finally { restore(); }
});

test('obvious things never end up on the list', async () => {
  const items = ['Dog leash', 'Water bowl', 'Warm jackets', 'Phone charger', 'Sledges', 'Kidney beans', 'Salad bowl', 'Glühwein'];
  const { suggestNeeds } = await import('../ai.js');
  const restore = mockGlm({ needs: [...items.map(item => ({ item, category: 'gear' })), { item: 'Blanket', category: 'dogs' }] });
  try {
    const got = await suggestNeeds({ idea: { kind: 'activity', title: 'Walk' } });
    assert.deepEqual(got.needs.map(n => n.item), ['Sledges', 'Kidney beans', 'Salad bowl', 'Glühwein']);
  } finally { restore(); }
});

test('assistant actions: other shape, known idea, planned at once', async () => {
  const { validateActions, onePerThing } = await import('../ai.js');
  const st = { ideas: [{ id: 1, title: 'Unterlinden Museum' }], schedule: [{ id: 5 }], bring: [{ id: 3 }] };
  assert.deepEqual(validateActions([{ move: { schedule_id: 5, slot: 'evening' } }, { claim: { bring_id: 3 } }], st).map(a => [a.type, a.schedule_id ?? a.bring_id]), [['move', 5], ['claim', 3]]);
  assert.equal(validateActions([{ type: 'add_idea', title: 'unterlinden museum' }], st)[0].type, 'vote');
  const r = onePerThing(validateActions([{ type: 'add_idea', title: 'Movie night' }, { type: 'plan', date: '2026-12-28', slot: 'evening', title: 'Movie night', kind: 'home' }], st));
  assert.deepEqual(r.map(a => [a.type, a.kind]), [['plan', 'downtime']]);
});

test('a pasted list keeps its links and marks what is there', async () => {
  const { brainstorm } = await import('../ai.js');
  const restore = mockGlm({ ideas: [
    { kind: 'activity', title: 'Falls', link: 'https://a.example/x', exists: 'wasserfall' },
    { kind: 'culture', title: 'Market', link: 'https://made-up.example/', exists: 'Nothing like that' },
  ] });
  try {
    const r = await brainstorm({ text: '1. Falls\nLink: https://a.example/x\n2. Market https://b.example/y', ideas: [{ title: 'Wasserfall' }] });
    assert.deepEqual(r.map(i => [i.url, i.exists]), [['https://a.example/x', 'Wasserfall'], [null, null]]);
  } finally { restore(); }
});
