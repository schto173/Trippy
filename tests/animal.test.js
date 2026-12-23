import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../db.js';

test('someone added by the admin still has to pick an animal; who joined with one has', () => {
  const db = openDb();
  const self = db.join('Ann', '🦊');
  const added = db.join('Ben');
  const picked = () => db.state().members.map(m => m.picked);
  assert.deepEqual(picked(), [1, 0]);
  db.setEmoji(added.id, '🦉');
  assert.deepEqual(picked(), [1, 1]);
  assert.equal(db.state().members[1].emoji, '🦉');
  assert.equal(self.emoji, '🦊');
});
