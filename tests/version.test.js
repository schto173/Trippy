import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { openDb } from '../db.js';
import { createApp } from '../server.js';

test('app files are never stored by a CDN, sw.js has a real version and lists every module', async () => {
  const app = createApp(openDb(), { tripCode: 'c' });
  const srv = app.listen(0), url = `http://localhost:${srv.address().port}`;
  for (const f of ['/', '/app.js', '/style.css', '/sw.js', '/service-worker']) assert.equal((await fetch(url + f)).headers.get('cache-control'), 'no-store', f);
  const sw = await (await fetch(`${url}/service-worker`)).text();
  assert.match(sw, /'trip-[0-9a-f]{10}'/);
  for (const f of fs.readdirSync('public').filter(x => x.endsWith('.js') && x !== 'sw.js')) assert.ok(sw.includes(`'/${f}'`), `${f} missing in sw.js`);
  app.locals.closeLive(); srv.close();
});
