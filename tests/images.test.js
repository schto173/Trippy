import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../db.js';
import { photoQueue, findPhoto } from '../images.js';

const setup = () => {
  const db = openDb();
  const me = db.join('Alex');
  const id = db.addIdea(me.id, { title: 'Titisee walk' });
  db.requestPhoto(id);
  return { db, id, idea: () => db.state().ideas.find(i => i.id === id) };
};
const photo = { url: 'https://x/p.jpg', page: 'https://x', credit: 'someone' };

test('a requested photo is searched once', async () => {
  const { db, idea } = setup();
  let calls = 0, changes = 0;
  const run = photoQueue(db, () => changes++, async () => (calls++, photo));
  await run(); await run();
  assert.equal(idea().image_url, photo.url);
  assert.equal(idea().image_credit, 'someone');
  assert.deepEqual([calls, changes], [1, 1]);
});

test('no fitting photo is remembered, a failure is not looped on', async () => {
  const a = setup();
  await photoQueue(a.db, () => {}, async () => null)();
  assert.equal(a.idea().image_url, 'none');
  const b = setup();
  let calls = 0;
  await photoQueue(b.db, () => {}, async () => { calls++; throw new Error('down'); })();
  assert.equal(calls, 1);
  assert.equal(b.idea().image_url, 'wanted');
});

test('renaming searches again; removing or pasting a photo sticks', async () => {
  const { db, id, idea } = setup();
  db.setPhoto(id, photo);
  db.updateIdea(id, { title: 'Titisee walk', image_url: photo.url });
  assert.equal(idea().image_url, photo.url);
  db.updateIdea(id, { title: 'Feldberg', image_url: photo.url });
  assert.equal(idea().image_url, null);
  db.updateIdea(id, { title: 'Schluchsee', image_url: '' }); // form saved while still searching
  assert.equal(idea().image_url, null);
  db.updateIdea(id, { image_url: 'https://y/mine.jpg' });
  assert.equal(idea().image_url, 'https://y/mine.jpg');
  assert.equal(idea().image_credit, null);
  db.updateIdea(id, { image_url: '' });
  assert.equal(idea().image_url, 'none');
});

test('photos taken far from the idea are never shown to the model', async t => {
  const seen = [];
  t.mock.method(globalThis, 'fetch', async (url, o) => {
    const u = String(url);
    if (u.includes('chat/completions')) {
      const body = JSON.parse(o.body);
      const vision = Array.isArray(body.messages.at(-1).content);
      if (vision) seen.push(...body.messages.at(-1).content.filter(c => /^Photo/.test(c.text || '')).map(c => c.text));
      return Response.json({ choices: [{ message: { content: vision ? 'BEST=1' : '{"queries":["Lac Blanc"]}' } }] });
    }
    return new Response('x', { headers: { 'content-type': 'image/jpeg' } });
  });
  process.env.GLM_API_KEY = 'test';
  t.after(() => delete process.env.GLM_API_KEY);
  const search = async () => [
    { url: 'https://a/alps.jpg', title: 'Alps', lat: 45.98, lng: 6.89 },
    { url: 'https://a/vosges.jpg', title: 'Vosges', page: 'p', credit: 'c', lat: 48.13, lng: 7.09 },
  ];
  const best = await findPhoto({ kind: 'activity', title: 'Lac Blanc', lat: 48.13, lng: 7.09 }, { search });
  assert.equal(best.url, 'https://a/vosges.jpg');
  assert.deepEqual(seen, ['Photo 1 (file name: Vosges):']);
});

test('nothing is searched unless someone asked', async () => {
  const db = openDb();
  db.addIdea(db.join('Alex').id, { title: 'Walk' });
  let calls = 0;
  await photoQueue(db, () => {}, async () => { calls++; return null; })();
  assert.equal(calls, 0);
});
