import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isMapsLink, autoMapsUrl, mapsLinkOf, goUrl } from '../public/places.js';
import { openDb } from '../db.js';

const shared = 'https://maps.app.goo.gl/AbC123';

test('knows Google Maps links', () => {
  for (const u of [shared, 'https://www.google.com/maps/place/Adler/@47.9,8.1,17z', 'https://google.de/maps?q=x', 'https://maps.google.fr/?q=x', 'https://goo.gl/maps/xyz']) assert.ok(isMapsLink(u), u);
  for (const u of ['https://www.komoot.com/tour/1', 'https://google.com.evil.example/maps', 'https://example.com/?u=google.com/maps', '']) assert.ok(!isMapsLink(u), u);
});

test('every idea with somewhere to go has a link; a pasted one wins', () => {
  const i = { kind: 'restaurant', title: 'Adler', place: 'Restaurant Adler, Hinterzarten', lat: 47.9, lng: 8.1 };
  assert.equal(autoMapsUrl(i), 'https://www.google.com/maps/search/?api=1&query=Restaurant%20Adler%2C%20Hinterzarten');
  assert.match(goUrl(i), /dir_action=navigate/);
  assert.equal(mapsLinkOf({ ...i, maps_url: shared }), shared);
  assert.equal(goUrl({ ...i, maps_url: shared }), shared);
  assert.equal(mapsLinkOf({ kind: 'food', title: 'Chili' }), null);
  assert.equal(goUrl({ kind: 'food', title: 'Chili' }), null);
});

test('a maps link typed as Link moves over, and a full one moves the pin', () => {
  const db = openDb();
  const id = db.addIdea(db.join('Alex').id, { title: 'Adler', url: shared });
  const idea = () => db.state().ideas[0];
  assert.deepEqual([idea().url, idea().maps_url], [null, shared]);
  db.updateIdea(id, { maps_url: 'https://www.google.com/maps/place/X/data=!3d48.1!4d7.05' });
  assert.deepEqual([idea().lat, idea().lng], [48.1, 7.05]);
  db.updateIdea(id, { maps_url: '' });
  assert.equal(idea().maps_url, null);
});
