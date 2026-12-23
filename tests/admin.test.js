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

test('the admin makes groups and removes people; their link stops and their things open up', () => run({ adminPassword: 'boss' }, async (post, url) => {
  const join = async name => (await post('/api/join', { code: 'c', name })).data;
  const [ann, ben, cleo] = [await join('Ann'), await join('Ben'), await join('Cleo')];
  const get = async token => { const r = await fetch(`${url}/api/state`, { headers: { 'x-token': token } }); return { status: r.status, ...(await r.json()) }; };
  const ids = [ben.member.id, cleo.member.id];
  assert.equal((await post('/api/admin/group', { admin_password: 'x', member_ids: ids }, ann.token)).status, 403);
  assert.equal((await post('/api/admin/group', { admin_password: 'boss', member_ids: ids }, ann.token)).status, 200);
  const teams = (await get(ann.token)).members.map(m => m.team);
  assert.ok(teams[0] == null && teams[1] === teams[2] && teams[1] != null);

  await post('/api/ideas', { title: 'Spa', needs: [{ item: 'Wine' }] }, ben.token);
  const item = (await get(ann.token)).bring[0];
  await post(`/api/bring/${item.id}/claim`, {}, ben.token);
  assert.equal((await post('/api/admin/remove', { admin_password: 'boss', member_id: ann.member.id }, ann.token)).status, 400);
  assert.equal((await post('/api/admin/remove', { admin_password: 'boss', member_id: ben.member.id }, ann.token)).status, 200);
  assert.equal((await get(ben.token)).status, 401);
  const s = await get(ann.token);
  assert.deepEqual(s.members.map(m => [m.name, m.team]), [['Ann', null], ['Cleo', null]]);
  assert.deepEqual([s.bring[0].assignee_id, s.ideas[0].created_by, s.ideas[0].votes], [null, null, []]);
}));

test('the password is entered once: that person stays admin; their link is hidden from others', () => run({ adminPassword: 'boss' }, async (post, url) => {
  const join = async name => (await post('/api/join', { code: 'c', name })).data;
  const [ann, ben] = [await join('Ann'), await join('Ben')];
  const get = async (path, token) => (await fetch(url + path, { headers: { 'x-token': token } })).json();
  assert.equal((await post('/api/members', { name: 'Cleo' }, ann.token)).status, 403);
  assert.equal((await post('/api/admin/check', { admin_password: 'boss' }, ann.token)).status, 200);
  assert.equal((await post('/api/members', { name: 'Cleo' }, ann.token)).status, 200);
  assert.equal((await post('/api/members', { name: 'Dan' }, ben.token)).status, 403);
  assert.deepEqual((await get('/api/state', ben.token)).members.map(m => m.admin), [1, 0, 0]);
  assert.deepEqual((await get('/api/links', ben.token)).map(m => m.name), ['Ben', 'Cleo']);
  assert.deepEqual((await get('/api/links', ann.token)).map(m => m.name), ['Ann', 'Ben', 'Cleo']);
}));
