import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isCoords, placeOf, navUrl, mapUrl } from '../public/places.js';

test('recognises coordinates in the forms an AI writes them', () => {
  for (const s of ['47.9022, 8.1557', '47.9022,8.1557', '(47.9022° N, 8.1557° E)', 'lat 47.90, lng 8.15', '48.0° N 6.9° E']) assert.ok(isCoords(s), s);
  for (const s of ['Titisee, Germany', '12 Rue de la Gare, 88400 Gérardmer', 'Route 66', '', null]) assert.ok(!isCoords(s), String(s));
});

test('heads to the place name, not the pin', () => {
  assert.match(navUrl(47.9, 8.15, 'Restaurant Adler, Hinterzarten'), /destination=Restaurant%20Adler%2C%20Hinterzarten&dir_action=navigate/);
  assert.match(mapUrl(47.9, 8.15, 'Titisee'), /query=Titisee$/);
});

test('coordinates are only used when there is no name', () => {
  assert.match(navUrl(47.9, 8.15, ''), /destination=47.9,8.15/);
  assert.match(navUrl(47.9, 8.15, '47.9, 8.15'), /destination=47.9,8.15/);
});

test('an idea saved with coordinates as its place is shown and found by its title', () => {
  assert.equal(placeOf({ title: 'Gasthaus Adler', place: '47.9, 8.15' }), 'Gasthaus Adler');
  assert.equal(placeOf({ title: 'Walk', place: 'Titisee' }), 'Titisee');
  assert.equal(placeOf({ title: 'Chili', place: null }), null);
});
