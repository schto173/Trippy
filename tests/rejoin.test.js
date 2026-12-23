import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../db.js';
import { createApp } from '../server.js';
import { rejoinLink, rejoinToken } from '../public/rejoin.js';

test('the link carries the key after the #, so it never reaches server logs', () => {
  const link = rejoinLink('https://trip.example', 'abc123');
  assert.equal(link, 'https://trip.example/#join=abc123');
  assert.equal(rejoinToken(new URL(link).hash), 'abc123');
  assert.equal(rejoinToken('#map'), null);
});

test('members see each other\'s links; strangers and the shared state do not', async () => {
  const app = createApp(openDb(), { tripCode: 'c' });
  const srv = app.listen(0);
  const url = `http://localhost:${srv.address().port}`;
  const get = async (path, token) => { const r = await fetch(url + path, { headers: { 'x-token': token || '' } }); return { status: r.status, text: await r.text() }; };
  const join = async name => (await (await fetch(`${url}/api/join`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: 'c', name }) })).json());
  const a = await join('Ann'), b = await join('Ben');
  const links = JSON.parse((await get('/api/links', a.token)).text);
  assert.deepEqual(links.map(m => [m.name, m.token]), [['Ann', a.token], ['Ben', b.token]]);
  assert.equal((await get('/api/links', 'nope')).status, 401);
  assert.ok(!(await get('/api/state', a.token)).text.includes(b.token));
  app.locals.closeLive(); srv.close();
});
