import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../db.js';
import { parseTourPage, findStart, startQueue } from '../routes.js';
import { navName } from '../public/places.js';

const page = String.raw`<meta property="og:title" content="Lake loop | Hike"/><script>x = "{\"distance\":8123.4,\"duration\":10991,\"start_point\":{\"lat\":47.866,\"lng\":8.035,\"alt\":900},\"elevation_up\":286.6}"</script>`;
const link = 'https://www.komoot.com/tour/1?share_token=abc';

const fake = parking => async url => {
  const u = String(url);
  if (u.includes('komoot.com')) return new Response(page);
  if (u.includes('overpass')) return Response.json({ elements: parking });
  return Response.json({ address: { village: 'Feldberg' } });
};

test('reads start, length, climb and time from a tour page', () => {
  assert.deepEqual(parseTourPage(page), { lat: 47.866, lng: 8.035, km: 8.1, ascent: 287, minutes: 183 });
  assert.equal(parseTourPage('<html>private</html>'), null);
});

test('heads to the nearest public car park, not a customers-only one', async t => {
  t.mock.method(globalThis, 'fetch', fake([
    { center: { lat: 47.8661, lon: 8.0351 }, tags: { access: 'customers' } },
    { center: { lat: 47.869, lon: 8.035 }, tags: {} },
    { lat: 47.867, lon: 8.035, tags: { name: 'Wanderparkplatz Rinken' } },
  ]));
  const s = await findStart(link);
  assert.deepEqual([s.parking.lat, s.parking.name, s.lat], [47.867, 'Wanderparkplatz Rinken, Feldberg', 47.866]);
});

test('without a car park the start of the walk is the target', async t => {
  t.mock.method(globalThis, 'fetch', fake([]));
  const s = await findStart(link);
  assert.deepEqual([s.lat, s.lng, s.place], [47.866, 8.035, 'Start of the route, Feldberg']);
});

test('a komoot link typed as Link becomes the route, and its start is filled in once', async t => {
  t.mock.method(globalThis, 'fetch', fake([]));
  const db = openDb();
  const me = db.join('Alex');
  const id = db.addIdea(me.id, { title: 'Walk' });
  const idea = () => db.state().ideas[0];
  db.updateIdea(id, { url: link, route_url: '' });
  assert.deepEqual([idea().url, idea().route_url], [null, link]);
  let changes = 0;
  const run = startQueue(db, () => changes++);
  await run(); await run();
  assert.equal(changes, 1);
  assert.equal(idea().place, 'Start of the route, Feldberg');
  assert.equal(idea().duration, '3 h · 8.1 km · 287 m up');
  assert.equal(navName(idea()), null); // navigation uses the exact pin
  db.updateIdea(id, { place: 'Titisee' });
  assert.equal(navName(idea()), 'Titisee'); // a place typed by hand wins
});

test('links saved before this change move to the route field', () => {
  const file = `/tmp/trippy-move-${process.pid}.db`;
  let db = openDb(file);
  db.db.prepare('INSERT INTO ideas (title, url) VALUES (?, ?)').run('Old', link);
  db.db.close();
  db = openDb(file);
  assert.equal(db.state().ideas[0].route_url, link);
  assert.equal(db.state().ideas[0].url, null);
});

test('a parking search that is down is tried again later', async t => {
  t.mock.method(globalThis, 'fetch', async url => (String(url).includes('komoot') ? new Response(page)
    : String(url).includes('overpass') ? new Response('busy', { status: 503 }) : Response.json({ address: {} })));
  const s = await findStart(link, { waits: [1] });
  assert.equal(s.retry, true);
  assert.equal(s.lat, 47.866);
  const db = openDb();
  const id = db.addIdea(db.join('Alex').id, { title: 'Walk', route_url: link });
  db.setStart(id, link, s);
  assert.equal(db.state().ideas[0].route_checked, null);
});
