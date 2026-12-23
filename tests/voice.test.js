import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { openDb } from '../db.js';
import { createApp } from '../server.js';

test('without models: says so, the app falls back to the phone', async () => {
  const app = createApp(openDb(':memory:'), { tripCode: 'x' });
  const srv = app.listen(0); await new Promise(r => srv.once('listening', r));
  const u = `http://127.0.0.1:${srv.address().port}`, j = { 'content-type': 'application/json' };
  const { token } = await (await fetch(`${u}/api/join`, { method: 'POST', headers: j, body: '{"code":"x","name":"T"}' })).json();
  const h = { ...j, 'x-token': token };
  assert.deepEqual((await (await fetch(`${u}/api/state`, { headers: h })).json()).voice, {});
  assert.equal((await fetch(`${u}/api/ai/speak`, { method: 'POST', headers: h, body: '{"text":"hi"}' })).status, 503);
  assert.equal((await fetch(`${u}/api/ai/hear?rate=16000`, { method: 'POST', headers: { ...h, 'content-type': 'application/octet-stream' }, body: new Uint8Array(4) })).status, 503);
  assert.equal((await fetch(`${u}/api/ai/speak`, { method: 'POST', headers: j, body: '{"text":"hi"}' })).status, 401);
  app.locals.closeLive(); srv.close();
});
test('the image has every server file', () => {
  const docker = fs.readFileSync('Dockerfile', 'utf8');
  for (const f of fs.readdirSync('.').filter(f => f.endsWith('.js'))) assert.ok(docker.includes(` ${f}`), f);
});
