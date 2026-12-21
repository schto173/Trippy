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
