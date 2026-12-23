import { test } from 'node:test';
import assert from 'node:assert/strict';
import { komootRoute, isHike } from '../public/komoot.js';
import { openDb } from '../db.js';

test('reads a shared tour link with its share token', () => {
  const r = komootRoute('Look at this: https://www.komoot.com/de-de/tour/123456?share_token=abC-9_x&ref=wtd!');
  assert.equal(r.embed, 'https://www.komoot.com/tour/123456/embed?profile=1&share_token=abC-9_x');
  assert.match(r.url, /share_token=abC-9_x/);
});

test('smarttours embed, invite links only open', () => {
  assert.match(komootRoute('https://www.komoot.com/smarttour/e98765/loop').embed, /smarttour\/e98765\/embed/);
  assert.equal(komootRoute('https://www.komoot.com/invite-tour/55?code=1').embed, null);
});

test('ignores other sites and look-alikes', () => {
  assert.equal(komootRoute('https://komoot.example.com/tour/1'), null);
  assert.equal(komootRoute('https://example.com/?u=komoot.com/tour/1'), null);
  assert.equal(komootRoute('https://www.komoot.com/user/1'), null);
});

test('spots hikes', () => {
  assert.ok(isHike({ kind: 'activity', title: 'Gérardmer lake loop' }));
  assert.ok(isHike({ kind: 'activity', title: 'Feldbergwanderung' }));
  assert.ok(!isHike({ kind: 'food', title: 'Walking tacos' }));
});

test('a komoot link becomes the route of an idea, and can be changed', () => {
  const db = openDb();
  const a = db.join('Alex');
  const id = db.addIdea(a.id, { title: 'Hike', url: 'https://www.komoot.com/tour/1' });
  assert.equal(db.state().ideas[0].route_url, 'https://www.komoot.com/tour/1');
  db.updateIdea(id, { route_url: '' });
  assert.equal(db.state().ideas[0].route_url, null);
});
