import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../db.js';

const setup = () => {
  const db = openDb();
  const a = db.join('Alex', '🦊');
  const b = db.join('Sam');
  db.replaceStays([{ name: 'Cabin', start_date: '2026-12-28', end_date: '2026-12-31' }, { name: 'Lake house', start_date: '2026-12-31', end_date: '2027-01-03' }]);
  const stayId = db.state().stays[0].id;
  return { db, a, b, stayId };
};

test('join returns same member for same name, case-insensitive', () => {
  const { db, a } = setup();
  assert.equal(db.join('alex').id, a.id);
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
  const s = db.state();
  assert.equal(s.schedule[0].idea_id, id); // the plan keeps its details and place
  assert.equal(s.ideas[0].hidden, 1);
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

test('fresh install is empty and not set up; updateTrip and replaceStays fill it', () => {
  const db = openDb();
  let s = db.state();
  assert.equal(s.stays.length, 0);
  assert.equal(s.trip.setup_done, false);
  db.updateTrip({ name: 'Lisbon', group_size: '5', dogs: '', notes: 'one vegetarian', setup_done: true });
  db.replaceStays([{ name: 'Flat', address: 'Alfama, Lisbon', start_date: '2027-03-01', end_date: '2027-03-05' }]);
  s = db.state();
  assert.deepEqual([s.trip.name, s.trip.group_size, s.trip.notes, s.trip.setup_done, s.stays[0].name], ['Lisbon', 5, 'one vegetarian', true, 'Flat']);
  db.updateTrip({ name: '   ' });
  assert.equal(db.state().trip.name, 'Lisbon');
});
