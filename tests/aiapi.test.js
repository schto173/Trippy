import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../db.js';
import { createApp } from '../server.js';
import { aiKey, TOOLS } from '../aiapi.js';

const start = async () => {
  process.env.WEATHER = 'off';
  const db = openDb(':memory:'), app = createApp(db, { tripCode: 'x' });
  const [tom, ann, bob] = ['Tom', 'Ann', 'Bob'].map(n => db.join(n, '🦊'));
  db.replaceStays([{ name: 'Cabin', address: 'Hinterzarten', start_date: '2026-12-28', end_date: '2026-12-31' }]); db.updateTrip({ setup_done: true });
  const srv = app.listen(0); await new Promise(r => srv.once('listening', r));
  const root = `http://127.0.0.1:${srv.address().port}`, base = `${root}/ai/${aiKey(tom.token)}`;
  const post = async (tool, body, b = base) => { const r = await fetch(`${b}${tool ? `/${tool}` : ''}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); const t = await r.text(); return { status: r.status, ...(t && { body: JSON.parse(t) }) }; };
  return { db, tom, ann, bob, root, base, post, end: () => { app.locals.closeLive(); srv.close(); } };
};

test('the link explains itself and only works with the right key', async () => {
  const s = await start();
  try {
    const guide = await (await fetch(s.base)).text();
    assert.match(guide, /You help Tom/); for (const t of TOOLS) assert.ok(guide.includes(`### ${t.name}`));
    assert.ok(!guide.includes(s.tom.token));
    for (const bad of [s.tom.token, 'a'.repeat(32), 'x']) assert.equal((await fetch(`${s.root}/ai/${bad}`)).status, 404);
    assert.equal((await fetch(`${s.root}/api/state`, { headers: { 'x-token': aiKey(s.tom.token) } })).status, 401, 'cannot sign in with it');
    const trip = await (await fetch(`${s.base}/trip`)).text();
    for (const m of [s.tom, s.ann]) assert.ok(!trip.includes(m.token) && !trip.includes(aiKey(m.token)));
  } finally { s.end(); }
});

test('ideas: added without votes, no doubles, all or nothing', async () => {
  const s = await start();
  try {
    const r = await s.post('add_ideas', { ideas: [{ title: 'Museum', kind: 'culture', needs: [{ item: 'Tickets' }] }, { title: 'museum!', kind: 'culture' }] });
    assert.deepEqual([r.body.added.length, r.body.already_there], [1, ['museum!']]);
    const i = s.db.state().ideas[0];
    assert.deepEqual([i.title, i.created_by, i.votes.length], ['Museum', s.tom.id, 0]);
    assert.equal((await s.post('add_ideas', { ideas: [{ title: 'Good', kind: 'home' }, { title: 'Bad', kind: 'nonsense' }] })).status, 400);
    assert.equal((await s.post('add_ideas', { ideas: [{ title: 'Link', kind: 'home', url: 'javascript:alert(1)' }] })).status, 400);
    assert.equal(s.db.state().ideas.length, 1);
    const theirs = s.db.addIdea(s.ann.id, { title: 'Hike' });
    assert.equal((await s.post('edit_idea', { idea_id: theirs, title: 'Pub' })).status, 403);
    assert.equal((await s.post('edit_idea', { idea_id: i.id, title: 'Clock museum' })).status, 200);
    s.db.vote(i.id, s.ann.id, 1);
    assert.equal((await s.post('edit_idea', { idea_id: i.id, title: 'Casino' })).status, 409, 'title is fixed after a vote');
  } finally { s.end(); }
});

test('only ideas the group likes can be planned', async () => {
  const s = await start();
  try {
    const id = s.db.addIdea(s.ann.id, { title: 'Sauna' }), at = { idea_id: id, date: '2026-12-29', slot: 'evening' };
    const no = await s.post('plan_idea', at); assert.equal(no.status, 409); assert.match(no.body.error, /vote/);
    s.db.vote(id, s.tom.id, 1); assert.equal((await s.post('plan_idea', at)).status, 409, 'one like is not enough');
    s.db.vote(id, s.ann.id, 1); s.db.vote(id, s.bob.id, -1);
    assert.equal((await s.post('plan_idea', { ...at, slot: 'breakfast' })).status, 409, 'a sauna is no breakfast');
    const yes = await s.post('plan_idea', at); assert.equal(yes.status, 200);
    assert.equal((await s.post('plan_idea', at)).body.already_planned, true);
    assert.equal((await s.post('plan_idea', { ...at, date: '2027-02-01' })).status, 400);
    assert.equal((await s.post('move_plan', { plan_id: yes.body.plan_id, date: '2026-12-30', slot: 'morning' })).status, 200);
    const fixed = s.db.state().schedule.find(x => x.auto);
    assert.equal((await s.post('remove_from_plan', { plan_id: fixed.id })).status, 400);
    assert.equal((await s.post('remove_from_plan', { plan_id: yes.body.plan_id })).status, 200);
    assert.ok(s.db.state().ideas.some(i => i.id === id), 'the idea stays');
  } finally { s.end(); }
});

test('votes need the words of the person; bring items only for oneself', async () => {
  const s = await start();
  try {
    const id = s.db.addIdea(s.ann.id, { title: 'Sauna' });
    assert.equal((await s.post('vote', { idea_id: id, vote: 'like' })).status, 400);
    assert.equal((await s.post('vote', { idea_id: id, vote: 'like', their_words: 'love it' })).status, 200);
    const b = (await s.post('add_bring', { items: [{ item: 'Wine', mine: true }, { item: 'wine' }, { item: 'Cards' }] })).body;
    assert.deepEqual([b.added.length, b.already_there], [2, ['wine']]);
    s.db.claimBring(b.added[1].id, s.ann.id);
    assert.equal((await s.post('update_bring', { bring_id: b.added[1].id, action: 'take' })).status, 409);
    assert.equal((await s.post('update_bring', { bring_id: b.added[1].id, action: 'got_it' })).status, 409);
    assert.equal((await s.post('update_bring', { bring_id: b.added[0].id, action: 'got_it' })).status, 200);
  } finally { s.end(); }
});

test('MCP: handshake, tools, errors', async () => {
  const s = await start();
  try {
    const rpc = (method, params, id = 1) => s.post('', { jsonrpc: '2.0', id, method, params });
    const init = (await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } })).body.result;
    assert.equal(init.protocolVersion, '2025-06-18'); assert.match(init.instructions, /Voting is for people/);
    assert.equal((await s.post('', { jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
    assert.equal((await rpc('tools/list')).body.result.tools.length, TOOLS.length);
    const trip = JSON.parse((await rpc('tools/call', { name: 'get_trip', arguments: {} })).body.result.content[0].text);
    assert.equal(trip.you_act_for, 'Tom');
    assert.equal((await rpc('tools/call', { name: 'plan_idea', arguments: { idea_id: 99, date: '2026-12-29', slot: 'morning' } })).body.result.isError, true);
    assert.equal((await rpc('nope')).body.error.code, -32601);
    assert.equal((await fetch(s.base, { headers: { accept: 'text/event-stream' } })).status, 405);
  } finally { s.end(); }
});

test('overview is short, details on request, empty fields left out', async () => {
  const s = await start();
  try {
    const long = 'Step by step. '.repeat(100), id = s.db.addIdea(s.tom.id, { title: 'Raclette', kind: 'food', details: long, needs: [{ item: 'Cheese', qty: '1 kg' }] });
    const trip = (await s.post('get_trip', {})).body;
    assert.ok(!JSON.stringify(trip).includes('Step by step') && !JSON.stringify(trip).includes('null'));
    assert.equal(trip.ideas[0].can_be_planned, false, 'false is not empty');
    const d = (await s.post('get_details', { idea_ids: [id] })).body.ideas[0];
    assert.deepEqual([d.details, d.needs], [long, ['Cheese, 1 kg']]);
    s.db.addSchedule(s.tom.id, { date: '2026-12-29', slot: 'morning', title: 'Swim', kind: 'activity' });
    assert.equal((await s.post('get_details', { plan_ids: [s.db.state().schedule.find(x => x.title === 'Swim').id] })).body.plan[0].title, 'Swim');
    assert.equal((await s.post('get_details', {})).status, 400);
  } finally { s.end(); }
});

test('undo: only own ideas that nobody else voted on and that are not planned', async () => {
  const s = await start();
  try {
    const [a, b, c, d] = [s.tom, s.tom, s.ann, s.tom].map((m, n) => s.db.addIdea(m.id, { title: `Idea ${n}` }));
    s.db.vote(a, s.tom.id, 1); s.db.vote(b, s.ann.id, 1); s.db.addSchedule(s.tom.id, { date: '2026-12-29', slot: 'morning', title: 'Idea 3', idea_id: d });
    assert.deepEqual([(await s.post('delete_idea', { idea_id: a })).status, (await s.post('delete_idea', { idea_id: b })).status, (await s.post('delete_idea', { idea_id: c })).status, (await s.post('delete_idea', { idea_id: d })).status], [200, 409, 403, 409]);
  } finally { s.end(); }
});

test('a new link turns the old one off; the key also works as a header', async () => {
  const s = await start();
  try {
    const h = { 'x-token': s.tom.token, 'content-type': 'application/json' }, link = async () => (await (await fetch(`${s.root}/api/ai-link`, { headers: h })).json()).path;
    assert.equal(s.root + await link(), s.base, 'links given out before stay valid');
    const { path } = await (await fetch(`${s.root}/api/ai-link/new`, { method: 'POST', headers: h })).json();
    assert.equal(await link(), path); assert.notEqual(s.root + path, s.base);
    assert.equal((await fetch(s.base)).status, 404); assert.equal((await fetch(s.root + path)).status, 200);
    const key = path.split('/').pop(), auth = { authorization: `Bearer ${key}`, 'content-type': 'application/json' };
    assert.equal((await (await fetch(`${s.root}/ai/trip`, { headers: auth })).json()).you_act_for, 'Tom');
    assert.equal((await (await fetch(`${s.root}/ai`, { method: 'POST', headers: auth, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' })).json()).result.tools.length, TOOLS.length);
    assert.equal((await fetch(`${s.root}/ai`)).status, 401);
    const others = await (await fetch(`${s.root}/api/links`, { headers: { 'x-token': s.ann.token } })).text();
    assert.ok(!others.includes(key) && !others.includes('ai_key'));
    assert.match((await (await fetch(s.root + path)).text()).slice(0, 400), new RegExp(`GET .*${key}/trip`), 'addresses come first');
  } finally { s.end(); }
});
