import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../db.js';
import { createApp } from '../server.js';

const run = async (opts, fn) => {
  const app = createApp(openDb(), { tripCode: 'c', ...opts });
  const srv = app.listen(0);
  const url = `http://localhost:${srv.address().port}`;
  const post = async (path, body, token) => {
    const r = await fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-token': token || '' }, body: JSON.stringify(body) });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  await fn(post, url);
  app.locals.closeLive(); srv.close();
};

test('the admin password lets someone add people, who get a working link', () => run({ adminPassword: 'boss' }, async (post, url) => {
  const me = (await post('/api/join', { code: 'c', name: 'Ann' })).data;
  assert.equal((await post('/api/members', { admin_password: 'nope', name: 'Ben' }, me.token)).status, 403);
  assert.equal((await post('/api/members', { admin_password: 'boss', name: 'Ben' }, me.token)).status, 200);
  assert.equal((await post('/api/members', { admin_password: 'boss', name: 'ben' }, me.token)).status, 409);
  const links = await (await fetch(`${url}/api/links`, { headers: { 'x-token': me.token } })).json();
  const ben = links.find(l => l.name === 'Ben');
  const state = await (await fetch(`${url}/api/state`, { headers: { 'x-token': ben.token } })).json();
  assert.equal(state.me, ben.id);
}));

test('without an admin password nobody can add people', () => run({ adminPassword: '' }, async post => {
  const me = (await post('/api/join', { code: 'c', name: 'Ann' })).data;
  assert.equal((await post('/api/members', { admin_password: '', name: 'Ben' }, me.token)).status, 403);
}));
