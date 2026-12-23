import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../db.js';
import { createApp } from '../server.js';

let server, base;
before(async () => {
  delete process.env.GLM_API_KEY;
  process.env.WEATHER = 'off';
  server = createApp(openDb(), { tripCode: 'Feldberg' }).listen(0);
  await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections?.(); server.close(); });

const call = (method, p, body, token) => fetch(base + p, {
  method, headers: { 'Content-Type': 'application/json', ...(token ? { 'x-token': token } : {}) },
  body: body ? JSON.stringify(body) : undefined,
});

test('wrong trip code is rejected, right one (any case) joins', async () => {
  assert.equal((await call('POST', '/api/join', { code: 'nope', name: 'Tom' })).status, 401);
  const r = await call('POST', '/api/join', { code: ' feldberg ', name: 'Tom' });
  assert.equal(r.status, 200);
  assert.ok((await r.json()).token);
});

test('state requires token', async () => {
  assert.equal((await call('GET', '/api/state')).status, 401);
  assert.equal((await call('GET', '/api/state', null, 'bogus')).status, 401);
});

test('create idea auto-upvotes, voting and state work', async () => {
  const { token, member } = await (await call('POST', '/api/join', { code: 'feldberg', name: 'Sam' })).json();
  const { id } = await (await call('POST', '/api/ideas', { title: 'Sledging Feldberg', dogs: 'yes' }, token)).json();
  let s = await (await call('GET', '/api/state', null, token)).json();
  assert.equal(s.me, member.id);
  assert.equal(s.ai, false);
  assert.equal(s.ideas.find(i => i.id === id).score, 1);
  await call('POST', `/api/ideas/${id}/star`, {}, token);
  s = await (await call('GET', '/api/state', null, token)).json();
  assert.equal(s.ideas.find(i => i.id === id).score, 3);
});

test('AI endpoint answers 503 when not configured; manual bring works', async () => {
  const { token } = await (await call('POST', '/api/join', { code: 'feldberg', name: 'Max' })).json();
  const r = await call('POST', '/api/ai/idea', { text: 'sledging' }, token);
  assert.equal(r.status, 503);
  assert.match((await r.json()).error, /not configured/);
  const b = await call('POST', '/api/bring', { items: [{ item: 'Raclette cheese', category: 'food' }, { item: 'Dog towels', category: 'dogs' }] }, token);
  assert.equal((await b.json()).ids.length, 2);
});

test('missing title is a 400, not a crash', async () => {
  const { token } = await (await call('POST', '/api/join', { code: 'feldberg', name: 'Max' })).json();
  assert.equal((await call('POST', '/api/ideas', {}, token)).status, 400);
});

test('claiming an item someone else took fails with their name', async () => {
  const a = await (await call('POST', '/api/join', { code: 'feldberg', name: 'Ann' })).json();
  const b = await (await call('POST', '/api/join', { code: 'feldberg', name: 'Ben' })).json();
  const { ids: [itemId] } = await (await call('POST', '/api/bring', { item: 'Wine' }, a.token)).json();
  assert.equal((await call('POST', `/api/bring/${itemId}/claim`, {}, a.token)).status, 200);
  const r = await call('POST', `/api/bring/${itemId}/claim`, {}, b.token);
  assert.equal(r.status, 409);
  assert.match((await r.json()).error, /Ann already brings Wine/);
});

test('live events: other clients get a ping after a change', async () => {
  const a = await (await call('POST', '/api/join', { code: 'feldberg', name: 'Ann' })).json();
  assert.equal((await fetch(`${base}/api/events?token=bad`)).status, 401);
  const ctrl = new AbortController();
  const res = await fetch(`${base}/api/events?token=${a.token}`, { signal: ctrl.signal });
  const reader = res.body.getReader();
  const read = async () => new TextDecoder().decode((await reader.read()).value);
  const first = await read();
  assert.match(first, /data: (\d+)/);
  const v0 = Number(first.match(/data: (\d+)/)[1]);
  await call('POST', '/api/bring', { item: 'Chocolate' }, a.token);
  const next = await read();
  assert.equal(Number(next.match(/data: (\d+)/)[1]), v0 + 1);
  ctrl.abort();
});

test('setup saves trip and stays once; refused after something is planned', async () => {
  const { token } = await (await call('POST', '/api/join', { code: 'feldberg', name: 'Org' })).json();
  let s = await (await call('GET', '/api/state', null, token)).json();
  assert.equal(s.trip.setup_done, false);
  const r = await call('POST', '/api/setup', { trip: { name: 'Lisbon', group_size: 3 }, stays: [{ name: 'Flat', start_date: '2027-03-01', end_date: '2027-03-04' }] }, token);
  assert.equal(r.status, 200);
  s = await (await call('GET', '/api/state', null, token)).json();
  assert.deepEqual([s.trip.name, s.trip.setup_done, s.stays.length], ['Lisbon', true, 1]);
  await call('POST', '/api/schedule', { date: '2027-03-02', slot: 'morning', title: 'Tram 28' }, token);
  assert.equal((await call('POST', '/api/setup', { trip: {}, stays: [] }, token)).status, 409);
});
