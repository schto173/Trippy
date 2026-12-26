import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanSlots, slotsOf } from '../public/kinds.js';
import { openDb } from '../db.js';
import { slotQueue } from '../workout.js';

test('slots: cleaned, in day order, guessed when unknown', () => {
  assert.deepEqual(cleanSlots('evening, Morning,nonsense'), ['morning', 'evening']);
  assert.equal(cleanSlots([]), null); assert.equal(cleanSlots(null), null);
  const g = (kind, title) => slotsOf({ kind, title }).join();
  assert.equal(g('activity', 'Hike to the falls'), 'morning,afternoon');
  assert.equal(g('home', 'Movie night'), 'afternoon,evening');
  assert.equal(g('food', 'Chili con carne'), 'lunch,dinner');
  assert.equal(g('food', 'Homemade Glühwein'), 'afternoon,evening');
  assert.equal(g('food', 'Pancake breakfast'), 'breakfast');
  assert.deepEqual(slotsOf({ kind: 'food', title: 'Chili', slots: ['evening'] }), ['evening'], 'said beats guessed');
});

test('slots: stored, sorted by the AI once, never over a choice', async () => {
  const db = openDb(':memory:'), me = db.join('Tom', '🦊').id;
  const a = db.addIdea(me, { title: 'Museum', slots: ['afternoon', 'morning'] }), b = db.addIdea(me, { title: 'Fireworks' }), c = db.addIdea(me, { title: 'Odd one' });
  const of = id => db.state().ideas.find(i => i.id === id).slots;
  assert.deepEqual([of(a), of(b)], [['morning', 'afternoon'], null]);
  let asked = [], pings = 0;
  const run = slotQueue(db, () => pings++, async list => { asked.push(list.map(i => i.id)); db.updateIdea(c, { slots: ['lunch'] }); return new Map([[b, ['evening']], [c, ['dinner']]]); });
  await run(); await run();
  assert.deepEqual([asked.length, asked[0].includes(a), of(b), of(c), pings], [1, false, ['evening'], ['lunch'], 1]);
  db.updateIdea(b, { duration: '1 h' }); assert.deepEqual(of(b), ['evening'], 'other edits keep it');
});
