import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../db.js';

const setup = () => {
  const db = openDb();
  const a = db.join('Tom', '🦊');
  const b = db.join('Lynn');
  const stayId = db.state().stays[0].id;
  return { db, a, b, stayId };
};

test('join returns same member for same name, case-insensitive', () => {
  const { db, a } = setup();
  assert.equal(db.join('tom').id, a.id);
  assert.equal(db.state().members.length, 2);
});

test('vote replaces earlier vote instead of adding', () => {
  const { db, a } = setup();
  const id = db.addIdea(a.id, { title: 'Feldberg hike' });
  db.vote(id, a.id, 1);
  db.vote(id, a.id, 1);
  assert.equal(db.state().ideas[0].score, 1);
  db.vote(id, a.id, -1);
  assert.equal(db.state().ideas[0].score, -1);
});

test('star moves within a stay and toggles off', () => {
  const { db, a, stayId } = setup();
  const x = db.addIdea(a.id, { title: 'X', stay_id: stayId });
  const y = db.addIdea(a.id, { title: 'Y', stay_id: stayId });
  db.star(x, a.id);
  db.star(y, a.id);
  const s = db.state();
  assert.equal(s.ideas.find(i => i.id === x).score, 0);
  assert.equal(s.ideas.find(i => i.id === y).score, 2);
  db.star(y, a.id);
  assert.equal(db.state().ideas.find(i => i.id === y).score, 0);
});

test('stars in different stays are independent', () => {
  const { db, a } = setup();
  const [s1, s2] = db.state().stays;
  const x = db.addIdea(a.id, { title: 'X', stay_id: s1.id });
  const y = db.addIdea(a.id, { title: 'Y', stay_id: s2.id });
  db.star(x, a.id);
  db.star(y, a.id);
  assert.deepEqual(db.state().ideas.map(i => i.score), [2, 2]);
});

test('ideas sorted by score; schedule participants round-trip', () => {
  const { db, a, b } = setup();
  const low = db.addIdea(a.id, { title: 'low' });
  const high = db.addIdea(a.id, { title: 'high' });
  db.vote(high, a.id, 1); db.vote(high, b.id, 1); db.vote(low, b.id, -1);
  assert.deepEqual(db.state().ideas.map(i => i.title), ['high', 'low']);
  db.addSchedule(a.id, { date: '2026-12-27', slot: 'morning', title: 'hike', participants: [a.id, b.id] });
  assert.deepEqual(db.state().schedule[0].participants, [a.id, b.id]);
});

test('deleting an idea keeps the schedule item', () => {
  const { db, a } = setup();
  const id = db.addIdea(a.id, { title: 'Lake' });
  db.addSchedule(a.id, { date: '2026-12-27', slot: 'afternoon', title: 'Lake', idea_id: id });
  db.deleteIdea(id);
  assert.equal(db.state().schedule[0].idea_id, null);
});

test('idea needs become linked bring items; delete keeps claimed ones', () => {
  const { db, a } = setup();
  const id = db.addIdea(a.id, { title: 'Sledging', needs: [{ item: 'Sledges', qty: '2', category: 'gear' }, { item: 'Gloves' }, { qty: 'no item' }] });
  let s = db.state();
  assert.deepEqual(s.bring.map(b => [b.item, b.idea_id]).sort(), [['Gloves', id], ['Sledges', id]]);
  const sled = s.bring.find(b => b.item === 'Sledges');
  db.updateBring(sled.id, { assignee_id: a.id });
  db.deleteIdea(id);
  s = db.state();
  assert.deepEqual(s.bring.map(b => [b.item, b.idea_id]), [['Sledges', null]]);
});


test('old slots migrate to morning / afternoon / evening', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const fs = await import('node:fs');
  const path = '/tmp/trip-migrate-test.db';
  fs.rmSync(path, { force: true });
  const first = openDb(path);
  const m = first.join('Tom');
  for (const slot of ['breakfast', 'lunch', 'dinner', 'morning']) first.addSchedule(m.id, { date: '2026-12-28', slot, title: slot });
  first.db.close();
  const again = openDb(path);
  assert.deepEqual(again.state().schedule.map(x => x.slot).sort(), ['afternoon', 'evening', 'morning', 'morning']);
  again.db.close();
  void DatabaseSync;
});
