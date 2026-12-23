import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAirbnb, describeLink } from '../staylinks.js';
import { openDb } from '../db.js';

test('only real Airbnb addresses are read', () => {
  for (const u of ['https://www.airbnb.com/rooms/123', 'https://airbnb.de/rooms/1', 'https://fr.airbnb.ch/rooms/1', 'https://abnb.me/xyz']) assert.ok(isAirbnb(u), u);
  for (const u of ['https://airbnb.evil.io/x', 'https://notairbnb.com/x', 'https://booking.com/x', 'junk']) assert.ok(!isAirbnb(u), u);
});

test('an Airbnb link gets its listing text; anything else just its site name', async () => {
  const page = async () => ({ title: 'Cabin in Hinterzarten · ★4.9', description: 'Cosy chalet at the forest edge' });
  assert.deepEqual(await describeLink('https://www.airbnb.com/rooms/1', page), { title: 'Cabin in Hinterzarten · ★4.9', note: 'Cosy chalet at the forest edge' });
  assert.deepEqual(await describeLink('https://www.airbnb.com/rooms/1', async () => ({ title: '', description: '' })), { title: 'Airbnb', note: null });
  assert.deepEqual(await describeLink('https://www.booking.com/hotel/x', () => assert.fail('must not fetch')), { title: 'booking.com', note: null });
});

test('links belong to a stay and go with it', () => {
  const db = openDb();
  const stay = db.addStay({ name: 'Cabin' });
  db.addStayLink(stay, { url: 'https://x.example', title: 'x.example' });
  assert.equal(db.state().stays[0].links[0].url, 'https://x.example');
  assert.throws(() => db.addStayLink(999, { url: 'https://x.example' }));
  db.deleteStay(stay);
  assert.equal(db.db.prepare('SELECT COUNT(*) AS n FROM stay_links').get().n, 0);
});
