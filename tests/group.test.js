import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../db.js';
import { createApp } from '../server.js';
import { groupIds, personalList, splitGroups } from '../public/group.js';

const setup = () => {
  const db = openDb();
  const [a, b, c, d] = ['Ann', 'Ben', 'Cleo', 'Dan'].map(n => db.join(n));
  return { db, a, b, c, d, group: id => groupIds(db.state().members, id).sort() };
};

test('a group is made from the people ticked; votes stay single', () => {
  const { db, a, b, c, d, group } = setup();
  db.setGroup(a.id, [b.id]);
  db.setGroup(c.id, [d.id]);
  assert.deepEqual(group(b.id), [a.id, b.id]);
  assert.deepEqual(group(c.id), [c.id, d.id]);
  const idea = db.addIdea(a.id, { title: 'Spa' });
  db.vote(idea, a.id, 1);
  assert.equal(db.state().ideas[0].score, 1);
});

test('changing a group moves people and dissolves groups of one', () => {
  const { db, a, b, c, d, group } = setup();
  db.setGroup(a.id, [b.id]);
  db.setGroup(c.id, [d.id]);
  db.setGroup(a.id, [c.id]);
  assert.deepEqual(group(a.id), [a.id, c.id]);
  assert.deepEqual([group(b.id), group(d.id)], [[b.id], [d.id]]);
  db.setGroup(c.id, []);
  assert.deepEqual(group(a.id), [a.id]);
  assert.ok(db.state().members.every(m => m.team == null));
});

test('"each person" items: listed once per name, ticked per person', () => {
  const { db, a, b } = setup();
  const h1 = db.addIdea(a.id, { title: 'Falls', needs: [{ item: 'Hiking boots', each: true }, { item: 'Thermos' }] });
  db.addIdea(a.id, { title: 'Peak', needs: [{ item: 'hiking boots ', each: true }] });
  let s = db.state();
  let list = personalList(s.bring, s.packed);
  assert.equal(list.length, 1);
  assert.equal(list[0].ideaIds.length, 2);
  db.setPacked(list[0].key, b.id, true);
  s = db.state();
  assert.deepEqual(personalList(s.bring, s.packed)[0].packedBy, [b.id]);
  db.deleteIdea(h1);
  s = db.state();
  assert.deepEqual(personalList(s.bring, s.packed)[0].packedBy, [b.id]); // tick survives
  db.setPacked(list[0].key, b.id, false);
  assert.deepEqual(db.state().packed, []);
});

test('switching an item to "each" drops who claimed it', () => {
  const { db, a } = setup();
  const id = db.addBring(a.id, { item: 'Headlamp', assignee_id: a.id, done: true });
  db.updateBring(id, { each: true });
  const x = db.state().bring[0];
  assert.deepEqual([x.each, x.assignee_id, x.done], [1, null, 0]);
});

test('api: ticking is only for yourself and your group', async () => {
  const app = createApp(openDb(), { tripCode: 'c', adminPassword: 'boss' });
  const srv = app.listen(0);
  const url = `http://localhost:${srv.address().port}`;
  const call = async (method, path, token, body) => {
    const r = await fetch(url + path, { method, headers: { 'content-type': 'application/json', 'x-token': token || '' }, body: body && JSON.stringify(body) });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  };
  const join = async name => (await call('POST', '/api/join', '', { code: 'c', name })).data;
  const [a, b, c] = [await join('Ann'), await join('Ben'), await join('Cleo')];
  assert.equal((await call('PUT', '/api/group', a.token, { member_ids: [b.member.id] })).status, 404);
  assert.equal((await call('POST', '/api/admin/group', a.token, { admin_password: 'boss', member_ids: [a.member.id, b.member.id] })).status, 200);
  const tick = id => call('POST', '/api/packed', a.token, { item: 'Hiking boots', member_id: id, packed: true });
  assert.equal((await tick(b.member.id)).status, 200);
  assert.equal((await tick(c.member.id)).status, 403);
  const state = (await call('GET', '/api/state', a.token)).data;
  assert.deepEqual(state.packed, [{ member_id: b.member.id, item: 'hiking boots' }]);
  app.locals.closeLive(); srv.close();
});

test('admin view: groups are listed as groups, singles apart', () => {
  const m = [{ id: 1, team: 2 }, { id: 2 }, { id: 3, team: 5 }, { id: 4, team: 2 }, { id: 5, team: 5 }];
  const { groups, singles } = splitGroups(m);
  assert.deepEqual(groups.map(g => g.map(x => x.id)), [[1, 4], [3, 5]]);
  assert.deepEqual(singles.map(x => x.id), [2]);
});
