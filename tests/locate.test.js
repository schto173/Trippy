import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
process.env.NODE_ENV = 'test';
const { geocode, locate, repairPins } = await import('../locate.js');
const { openDb } = await import('../db.js');

const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; });
const stays = [{ name: 'Black Forest', lat: 47.903, lng: 8.106 }, { name: 'Vosges', lat: 48.073, lng: 6.878 }];
const P = { berlin: [52.52, 13.4], hinterzarten: [47.9, 8.107], nearby: [47.95, 8.0], colmar: [48.079, 7.358] };
/** Fake map: name -> places; honours the box like the real service. */
const world = (names, links = {}) => {
  globalThis.fetch = async u => {
    if (links[u]) return new Response(null, { status: 302, headers: { location: links[u] } });
    const p = new URL(u).searchParams, box = p.get('viewbox')?.split(',').map(Number);
    const hits = (names[p.get('q')] || []).map(k => P[k]).filter(([la, ln]) => !box || (ln >= box[0] && ln <= box[2] && la <= box[1] && la >= box[3]));
    return Response.json(hits.map(([lat, lon]) => ({ lat, lon, display_name: 'x' })));
  };
};
const at = (g, k) => assert.deepEqual(g && [g.lat, g.lng], P[k]);

test('the namesake near the stays wins, not the first or most famous one', async () => {
  world({ 'Restaurant Krone': ['berlin', 'nearby'] });
  at(await geocode('Restaurant Krone', stays), 'nearby');
});
test('an unknown name shows its town, never the same name elsewhere', async () => {
  world({ 'Gasthof Linde': ['berlin', 'colmar'], Hinterzarten: ['hinterzarten'] });
  const g = await geocode('Gasthof Linde, Hinterzarten', stays);
  at(g, 'hinterzarten'); assert.equal(g.approx, true);
});
test('only far away: no pin at all', async () => {
  world({ 'Tiergarten Cafe': ['berlin'], 'Tiergarten Cafe, Berlin': ['berlin'], Berlin: ['berlin'] });
  assert.equal(await geocode('Tiergarten Cafe', stays), null);
  assert.equal(await geocode('Tiergarten Cafe, Berlin', stays), null);
});
test('a pasted short Google Maps link gives the exact pin', async () => {
  world({ Wrong: ['nearby'] }, { 'https://maps.app.goo.gl/x1': 'https://www.google.com/maps/place/Colmar/@48.0,7.3,12z/data=!3m1!8m2!3d48.079!4d7.358' });
  at(await locate({ place: 'Wrong', maps_url: 'https://maps.app.goo.gl/x1' }, stays), 'colmar');
  world({ 'Cafe Colmar': ['colmar'] }, { 'https://maps.app.goo.gl/x2': 'https://consent.google.com/ml?continue=' + encodeURIComponent('https://www.google.com/maps/place/Cafe+Colmar/data=abc') });
  at(await locate({ place: null, maps_url: 'https://maps.app.goo.gl/x2' }, stays), 'colmar');
});
test('pins that are far off are repaired once', async () => {
  const db = openDb();
  for (const s of stays) db.addStay(s);
  const me = db.join('Ann').id;
  db.addIdea(me, { title: 'A', place: 'Blume, Hinterzarten', lat: 52.52, lng: 13.4 });
  db.addIdea(me, { title: 'B', place: 'Nowhere', lat: 52.52, lng: 13.4 });
  db.addIdea(me, { title: 'C', place: 'Fine', lat: 48.0, lng: 7.9 });
  world({ Hinterzarten: ['hinterzarten'] });
  assert.equal(await repairPins(db), 2);
  const by = Object.fromEntries(db.state().ideas.map(i => [i.title, i.lat]));
  assert.deepEqual(by, { A: 47.9, B: null, C: 48.0 });
  assert.equal(await repairPins(db), 0);
});

test('when the search is down, pins stay and the repair is tried again later', async () => {
  const db = openDb();
  for (const s of stays) db.addStay(s);
  db.addIdea(db.join('Ann').id, { title: 'A', place: 'Somewhere else', lat: 52.52, lng: 13.4 });
  globalThis.fetch = async () => { throw new Error('down'); };
  await assert.rejects(repairPins(db));
  assert.equal(db.state().ideas[0].lat, 52.52);
  assert.equal(db.getSetting('pins_checked'), null);
});
