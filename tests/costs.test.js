import test from 'node:test';
import assert from 'node:assert/strict';
import { balances, isBuy, settle, toCents } from '../public/costs.js';
import { openDb } from '../db.js';
import { createApp } from '../server.js';

const M = (id, team = null) => ({ id, team });
test('money as people type it', () => {
  assert.deepEqual(['43,20', '1.234,50 €', '12', '7.5', '1,234', '0', '', 'abc'].map(toCents), [4320, 123450, 1200, 750, 123400, null, null, null]);
});
test('costs: every cent is accounted for, groups count as one', () => {
  const four = [M(1, 1), M(2, 1), M(3, 2), M(4, 2)], all = [1, 2, 3, 4];
  const e = [{ id: 1, amount: 10001, paid_by: 1, shares: all }, { id: 2, amount: 3999, paid_by: 3, shares: all }, { id: 3, amount: 1000, paid_by: 1, shares: [2] }];
  assert.equal([...balances(e, four).values()].reduce((a, b) => a + b), 0);
  const s = settle(e, four);
  assert.equal(s.length, 1); assert.deepEqual([s[0].from, s[0].to], [[3, 4], [1, 2]]); assert.ok(Math.abs(s[0].cents - 3001) <= 1);
  assert.deepEqual(settle([{ id: 1, amount: 1000, paid_by: 1, shares: [2] }], four), [], 'inside a group nobody owes anything');
  assert.deepEqual(settle([...e, { id: 4, kind: 'payback', amount: s[0].cents, paid_by: 3, shares: [1] }], four), [], 'paid back');
  assert.deepEqual(settle([], four), []);
});
test('costs: random trips always come out even, with few payments', () => {
  for (let r = 0; r < 200; r++) {
    const n = 2 + (r % 6), ms = Array.from({ length: n }, (_, i) => M(i + 1, r % 3 && i < 2 ? 1 : null));
    const e = Array.from({ length: 1 + (r % 9) }, (_, k) => ({ id: k + 1, amount: 1 + ((r * 7919 + k * 104729) % 20000), paid_by: 1 + ((r + k) % n), shares: ms.map(m => m.id).filter(i => (i + k + r) % 3 || i === 1) }));
    const net = balances(e, ms), s = settle(e, ms);
    for (const p of s) { net.set(p.from[0], net.get(p.from[0]) + p.cents); net.set(p.to[0], net.get(p.to[0]) - p.cents); assert.ok(p.cents > 0); }
    const pair = ms[0].team ? net.get(1) + net.get(2) : null;
    assert.ok(ms.every(m => (m.team ? pair === 0 : net.get(m.id) === 0)), `round ${r}`);
    assert.ok(s.length < n);
  }
});
test('what we buy and what we bring', () => {
  const b = (item, category, x = {}) => isBuy({ item, category, ...x });
  assert.deepEqual([b('Raclette cheese', 'food'), b('Raclette machine', 'food'), b('Water and snacks', 'gear'), b('Sledges', 'gear'), b('Boots', 'food', { each: 1 }), b('Sledges', 'gear', { buy: 1 }), b('Wine', 'food', { buy: 0 })],
    [true, false, true, false, false, true, false]);
});
test('food without a category is still food', () => {
  for (const item of ['Avocado', 'Corn', 'Pasta', 'Eggs for carbonara', 'Parmesan for carbonara', 'Eggs for breakfast']) assert.ok(isBuy({ item, category: 'other' }), item);
  for (const item of ['Dog leads', 'Dog towels', 'Raclette Machine', 'Hiking Boots', 'cash/card pay for rental', 'Sledges', 'Cash', 'Board games', 'Torch', 'Snow chains']) assert.ok(!isBuy({ item, category: 'other' }), item);
});
test('api: anyone ticks shopping, costs with a photo, only for the group', async () => {
  const db = openDb(':memory:'), app = createApp(db, { tripCode: 'x' }), [t, a] = ['Tom', 'Ann'].map(n => db.join(n, '🦊'));
  const srv = app.listen(0); await new Promise(r => srv.once('listening', r));
  const u = `http://127.0.0.1:${srv.address().port}/api`;
  const call = async (method, p, body, who = t, type = 'application/json') => { const r = await fetch(u + p, { method, headers: { 'content-type': type, 'x-token': who.token }, body: body && (type === 'application/json' ? JSON.stringify(body) : body) }); return { status: r.status, r }; };
  try {
    const cheese = db.addBring(t.id, { item: 'Cheese', category: 'food', assignee_id: t.id }), sledge = db.addBring(t.id, { item: 'Sledge', category: 'gear' });
    await call('POST', `/bring/${cheese}/have`, { on: true }, a); await call('POST', `/bring/${cheese}/have`, { on: true }, t); await call('POST', `/bring/${sledge}/have`, { on: true }, a);
    const of = id => db.state().bring.find(b => b.id === id);
    assert.deepEqual([of(cheese).done, of(cheese).done_by, of(sledge).assignee_id], [1, a.id, a.id]);
    assert.equal((await call('POST', '/expenses', { amount: 0, paid_by: t.id, shares: [t.id] })).status, 400);
    assert.equal((await call('POST', '/expenses', { amount: 100, paid_by: 99, shares: [t.id] })).status, 400);
    const { id } = await (await call('POST', '/expenses', { title: 'REWE', amount: 4320, paid_by: t.id, shares: [t.id, a.id], date: '2026-12-29' })).r.json();
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(500, 7)]);
    assert.equal((await call('PUT', `/expenses/${id}/photo`, Buffer.alloc(500), t, 'image/jpeg')).status, 400);
    assert.equal((await call('PUT', `/expenses/${id}/photo`, jpg, t, 'image/jpeg')).status, 200);
    assert.deepEqual(Buffer.from(await (await call('GET', `/expenses/${id}/photo`, null, a)).r.arrayBuffer()), jpg);
    assert.equal((await fetch(`${u}/expenses/${id}/photo`)).status, 401);
    const e = db.state().expenses[0]; assert.deepEqual([e.amount, e.photo, e.shares], [4320, 1, [t.id, a.id]]);
    assert.throws(() => db.removeMember(a.id), /costs/);
    await call('PATCH', `/expenses/${id}`, { amount: 5000 }); assert.deepEqual([db.state().expenses[0].amount, db.state().expenses[0].title], [5000, 'REWE']);
    await call('DELETE', `/expenses/${id}`); assert.equal(db.receipt(id), undefined);
  } finally { app.locals.closeLive(); srv.close(); }
});
