import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goUrl, parkingUrl } from '../public/places.js';
import { openDb } from '../db.js';

const idea = { kind: 'activity', title: 'Falls', place: 'Todtnau Waterfall', lat: 47.8, lng: 7.9, maps_url: 'https://maps.app.goo.gl/falls' };

test('parking, when set, is where "go" leads', () => {
  assert.equal(goUrl(idea), idea.maps_url);
  assert.match(goUrl({ ...idea, parking: 'Parkplatz Wasserfall, Todtnau' }), /destination=Parkplatz%20Wasserfall%2C%20Todtnau&dir_action=navigate/);
  assert.equal(goUrl({ ...idea, parking: 'https://maps.app.goo.gl/park' }), 'https://maps.app.goo.gl/park');
  assert.match(goUrl({ ...idea, parking: 'Car park, Todtnau', parking_lat: 47.81, parking_lng: 7.91 }), /destination=47.81,7.91/);
  assert.equal(parkingUrl(idea), null);
});

test('typing a parking replaces a found one; a route does not overwrite a typed one', () => {
  const db = openDb();
  const id = db.addIdea(db.join('Alex').id, { title: 'Walk', route_url: 'https://www.komoot.com/tour/1' });
  const get = () => db.state().ideas[0];
  const start = { lat: 47.8, lng: 7.9, place: 'Start of the route, Todtnau', parking: { lat: 47.81, lng: 7.91, name: 'Car park, Todtnau' } };
  db.setStart(id, get().route_url, start);
  assert.deepEqual([get().parking, get().parking_lat], ['Car park, Todtnau', 47.81]);
  db.updateIdea(id, { parking: 'Parkplatz Mitte' });
  assert.deepEqual([get().parking, get().parking_lat], ['Parkplatz Mitte', null]);
  db.setStart(id, get().route_url, start);
  assert.equal(get().parking, 'Parkplatz Mitte');
  db.updateIdea(id, { parking: '' });
  assert.equal(get().parking, null);
});
