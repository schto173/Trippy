// Server of the family app: /home. Each trip is its own trip planner with its own database under /trip/<id>.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import * as ai from './ai.js';
import { fetchIcs, readIcs, wall, writeIcs } from './calendars.js';
import { openDb } from './db.js';
import { email, Family, Store } from './family.js';
import { Gate, understand } from './homeai.js';
import { Door } from './login.js';
import { addDays } from './public/cal.js';
import { createApp } from './server.js';

const here = import.meta.dirname, HOUR = 3600000;

/** Store on disk: one row per thing. */
export function openStore(file = ':memory:') {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; CREATE TABLE IF NOT EXISTS docs (kind TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY (kind, id)) WITHOUT ROWID');
  const put = db.prepare('INSERT INTO docs (kind, id, json) VALUES (?, ?, ?) ON CONFLICT (kind, id) DO UPDATE SET json = excluded.json'), del = db.prepare('DELETE FROM docs WHERE kind = ? AND id = ?');
  const store = new Store({ save: (kind, doc) => put.run(kind, doc.id, JSON.stringify(doc)), drop: (kind, id) => del.run(kind, id) });
  for (const r of db.prepare('SELECT kind, json FROM docs').all()) store.load(r.kind, JSON.parse(r.json));
  store.together = fn => { // all or nothing, on disk and in memory
    db.exec('BEGIN');
    const before = new Map(Object.entries(store.kinds).map(([k, m]) => [k, new Map(m)]));
    try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); store.kinds = Object.fromEntries(before); throw e; }
  };
  store.close = () => db.close();
  return store;
}

export function createHome(store, { tripDir = null, firstTrip = null, tripOptions = {}, voice = null, owners = [], mailer = null, baseUrl = '', getIcs = fetchIcs, gate = new Gate(), interpret = understand } = {}) {
  const app = express(), clients = new Map(); // response -> person id
  const ping = families => { for (const [res, id] of clients) { const p = store.get('person', id); if (!p) { res.end(); clients.delete(res); } else if (!families || families.has(p.family)) res.write('data: 1\n\n'); } };

  // ---------- trips ----------
  const trips = new Map();
  const tripOf = id => {
    if (id === '1' && firstTrip) return firstTrip;
    if (trips.has(id)) return trips.get(id);
    if (!/^[0-9a-f]{12}$/.test(id)) return null;
    const file = tripDir && path.join(tripDir, `${id}.db`), db = openDb(file || ':memory:');
    const t = { db, app: createApp(db, { ...tripOptions, tripCode: crypto.randomBytes(16).toString('hex'), adminPassword: '', voice }) };
    trips.set(id, t);
    return t;
  };
  /** Same name twice in one trip: "Tom" and "Tom 2", never the same person. */
  const seat = (db, trip, p) => {
    let m = trip.members[p.id] && db.links().find(x => x.id === trip.members[p.id]);
    if (!m) {
      const names = new Set(db.links().map(x => x.name.toLowerCase()));
      let name = p.name; for (let n = 2; names.has(name.toLowerCase()); n++) name = `${p.name} ${n}`;
      m = db.join(name, p.emoji); trip.members[p.id] = m.id;
    }
    return m;
  };
  const together = (db, trip, people) => { const ids = people.map(p => trip.members[p.id]).filter(Boolean); if (ids.length > 1) db.setGroup(ids[0], ids.slice(1)); };
  const hooks = {
    changed: ping,
    tripCreate(t, me, people) {
      const { db } = tripOf(t.id);
      db.updateTrip({ name: t.name, group_size: people.length, notes: `${t.name}${t.from ? `, ${t.from} to ${t.to}` : ''}. ${people.length === 1 ? 'One person' : `${people.length} people`}: ${people.map(p => p.name).join(', ')}. ` });
      for (const p of people) seat(db, t, p);
      db.makeAdmin(t.members[me.id]); together(db, t, people);
    },
    tripJoin(t, people) { const { db } = tripOf(t.id); for (const p of people) seat(db, t, p); together(db, t, people); },
    tripOpen(t, me, people) { const { db } = tripOf(t.id), m = seat(db, t, me); together(db, t, people); return { url: `/trip/${t.id}/#join=${m.token}` }; },
    tripAdopt(me, token, known) {
      const m = firstTrip?.db.memberByToken(token); if (!m) return null;
      const t = known ? { ...known, families: [...new Set([...known.families, me.family])], members: { ...known.members } } : { id: '1', name: firstTrip.db.state().trip_name, families: [me.family], by: me.id, code: crypto.randomBytes(12).toString('hex'), members: {} };
      t.members[me.id] = m.id;
      return t;
    },
    tripInfo(t) { // name and dates as they are in the trip planner now
      try {
        const st = tripOf(t.id).db.state(), dated = st.stays.filter(s => s.start_date && s.end_date);
        return { name: st.trip_name || t.name, ...(dated.length && { from: dated.map(s => s.start_date).sort()[0], to: dated.map(s => s.end_date).sort().at(-1) }) };
      } catch { return {}; }
    },
    async calRefresh(c) {
      const tz = store.get('family', c.family)?.tz || 'Europe/Berlin', today = wall(Date.now(), tz).date;
      let r;
      try { r = { events: readIcs(await getIcs(c.url), { from: addDays(today, -31), to: addDays(today, 400), tz }), error: null }; }
      catch (e) { r = { error: String(e.message).slice(0, 160) }; } // keep what we had
      const now = store.get('calendar', c.id); if (!now) return;
      const same = !r.error && !now.error && JSON.stringify(now.events) === JSON.stringify(r.events);
      store.put('calendar', { ...now, ...r, checked: Date.now() });
      if (!same) ping(new Set([c.family]));
    },
  };
  const family = new Family(store, hooks, undefined, owners.map(email).filter(Boolean)), door = new Door(family);
  const home = `${baseUrl}/home`;
  /** Mail for something a person did, not more than 30 a day for one family. */
  const mails = new Map();
  const send = async (me, [kind, to, data]) => {
    if (!mailer) throw new Error('Mail is not set up on this server');
    const day = family.today(), k = `${me.family} ${day}`; if (!mails.has(k)) { for (const x of mails.keys()) if (!x.endsWith(day)) mails.delete(x); mails.set(k, 0); }
    if (mails.get(k) >= 30) throw Object.assign(new Error('That is enough mail for today'), { status: 429 });
    mails.set(k, mails.get(k) + 1); await mailer(kind, to, { ...data, url: `${home}#signin=${encodeURIComponent(to)}` });
  };
  for (const t of store.all('trash', x => Date.now() - x.at > 24 * HOUR)) store.del('trash', t.id);

  let looking = false;
  const refreshAll = async () => { if (looking) return; looking = true; try { for (const c of store.all('calendar', x => Date.now() - (x.checked || 0) > 14 * 60_000)) await hooks.calRefresh(c); } finally { looking = false; } };
  const timer = setInterval(refreshAll, 5 * 60_000); timer.unref();

  // ---------- requests ----------
  const wrap = fn => async (req, res) => {
    try { res.set('Cache-Control', 'no-store').json((await fn(req)) ?? { ok: true }); }
    catch (e) { const known = e instanceof ai.AiError ? 503 : e.status || (e.constructor === Error ? 400 : 500); if (known === 500) console.error(e); res.status(known).json({ error: known === 500 ? 'Something went wrong on the server' : e.message }); }
  };
  // guessing codes and mass sign-ups are slowed down per address
  const tries = new Map();
  const slow = (what, max) => (req, res, next) => {
    const ip = `${what} ${req.get('cf-connecting-ip') || req.get('x-forwarded-for')?.split(',')[0].trim() || req.socket.remoteAddress}`, now = Date.now();
    if (tries.size > 5000) for (const [k, v] of tries) if (now - v.at > HOUR) tries.delete(k);
    const x = tries.get(ip); if (!x || now - x.at > HOUR) tries.set(ip, { at: now, n: 1 }); else if (++x.n > max) return res.status(429).json({ error: 'Too many tries. Please wait an hour' });
    next();
  };
  const api = express.Router();
  api.use(express.json({ limit: '200kb' }));
  api.get('/open', wrap(() => ({ ready: !!mailer })));
  // the admin of the first trip becomes the owner of the app, from their own phone and only while there is none
  const tripAdmin = token => { const m = typeof token === 'string' && firstTrip?.db.memberByToken(token); return m && firstTrip.db.state().members.find(x => x.id === m.id)?.admin && family.unowned() ? m : null; };
  api.post('/claim', slow('claim', 40), wrap(req => { const m = tripAdmin(req.body?.token); return m ? { name: m.name, emoji: m.emoji } : { no: true }; }));
  api.post('/claim/start', slow('claim', 40), wrap(req => store.together(() => {
    const m = tripAdmin(req.body?.token); if (!m) throw Object.assign(new Error('Somebody already runs this app. Ask them for a link'), { status: 403 });
    const { key } = family.signup({ name: req.body.name || m.name, family: req.body.family, emoji: req.body.emoji || m.emoji, tz: req.body.tz, owner: true });
    family.handle(family.me(key), 'POST', '/trips/adopt', { token: req.body.token }); return { key };
  })));
  const needMail = () => { if (!mailer) throw Object.assign(new Error('Sign-in by email is not set up on this server yet'), { status: 503 }); };
  api.post('/login/code', slow('code', 30), wrap(async req => { needMail(); const { to, code } = door.ask(req.body); if (code) await mailer('code', to, { code }); }));
  api.post('/login', slow('login', 60), wrap(req => store.together(() => door.enter(req.body))));
  api.post('/signup', slow('signup', 20), wrap(req => store.together(() => door.finish(req.body))));
  api.get('/peek/:kind/:code', slow('peek', 60), wrap(req => family.peek(req.params.kind, req.params.code)));
  api.post('/join/:code', slow('join', 30), wrap(req => store.together(() => (req.body?.ticket ? door.finish(req.body, req.params.code) : family.join(req.params.code, { name: req.body?.name, emoji: req.body?.emoji }))))); // with an email that was checked, or just the link
  api.get('/events-live', (req, res) => {
    const me = family.me(req.query.key); if (!me) return res.status(401).end();
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' }); res.flushHeaders();
    res.write('retry: 3000\ndata: 0\n\n'); clients.set(res, me.id);
    const beat = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => { clearInterval(beat); clients.delete(res); });
  });
  api.use((req, res, next) => { req.me = family.me(req.get('x-key')); if (!req.me) return res.status(401).json({ error: 'Please sign in again with your link' }); if (!req.me.joined) { family.arrived(req.me); req.me = family.me(req.me.key); } next(); });
  const today = req => (/^\d{4}-\d\d-\d\d$/.test(req.body?.today || '') ? req.body.today : family.today());
  api.post('/ai/command', wrap(async req => {
    const text = String(req.body?.text || '').trim(); if (!text) throw new Error('Say something first');
    gate.pass(req.me.id);
    const r = await interpret({ text, state: { ...family.state(req.me) }, today: today(req), at: { tab: req.body.tab, day: req.body.day, week: req.body.week, list: req.body.list } }); gate.result(req.me.id, r.actions.length > 0); return r;
  }));
  api.post('/ai/ingredients', wrap(async req => {
    const dish = String(req.body?.dish || '').trim().slice(0, 80); if (!dish) throw new Error('What do you want to cook?');
    gate.pass(req.me.id);
    return { needs: (await ai.dishIngredients({ dish, people: Math.max(1, Math.min(50, Number(req.body.people) || 2)), language: /^[a-z]{2}$/.test(req.body?.lang || '') ? req.body.lang : 'en', listed: (Array.isArray(req.body?.listed) ? req.body.listed : []).map(x => String(x).slice(0, 80)).filter(Boolean).slice(0, 40) })) };
  }));
  api.post('/ai/warm', wrap(async () => { await voice?.warm(); }));
  api.post('/ai/speak', async (req, res) => {
    try { const text = String(req.body?.text || '').trim().slice(0, 400); if (!voice || !text) throw new Error('No voice on this server'); res.type('audio/mpeg').send(await voice.speak(text, 'en')); } catch (e) { res.status(503).json({ error: e.message }); }
  });
  api.post('/ai/hear', express.raw({ type: 'application/octet-stream', limit: '3mb' }), async (req, res) => {
    const rate = Number(req.query.rate);
    try { if (!voice || !Buffer.isBuffer(req.body) || !req.body.length || req.body.length % 2 || !(rate >= 8000 && rate <= 48000)) throw new Error('No sound'); res.json({ text: await voice.hear(req.body, rate) }); } catch (e) { res.status(503).json({ error: e.message }); }
  });
  // another email for yourself: a code goes to the new address first
  api.post('/me/email', wrap(async req => { needMail(); const to = family.freeEmail(req.body?.email); const code = door.code(to, `for ${req.me.id}`); if (code) await mailer('code', to, { code }); }));
  api.post('/me/email/confirm', wrap(req => { const to = family.freeEmail(req.body?.email); door.check(to, req.body?.code, `for ${req.me.id}`); store.put('person', { ...store.get('person', req.me.id), email: to }); ping(new Set([req.me.family])); }));
  api.use(wrap(async req => {
    let r;
    const calendar = req.method === 'POST' && /^\/calendars(\/|$)/.test(req.path); // waits for another server, so not inside one transaction
    if (req.method === 'GET' || calendar) r = await family.handle(req.me, req.method, req.path, req.body); else r = store.together(() => family.handle(req.me, req.method, req.path, req.body));
    if (r?.mail) { const { mail, ...rest } = r; r = await send(req.me, mail).then(() => ({ ...rest, ok: true, sent: true }), e => ({ ...rest, ok: true, sent: false, why: e.message })); }
    if (req.path === '/state') r = { ...r, ai: ai.aiEnabled(), mail: !!mailer, voice: voice?.can() || {} };
    return r;
  }));
  app.use('/home/api', api);
  app.get('/home/cal/:key.ics', slow('cal', 600), (req, res) => {
    const key = req.params.key, p = key.length > 20 && store.all('person', x => x.feed === key)[0];
    if (!p) return res.status(404).type('text').send('This calendar link is no longer valid');
    const st = family.state(p);
    res.set({ 'Cache-Control': 'no-store', 'Content-Type': 'text/calendar; charset=utf-8' }).send(writeIcs({ family: st.family, events: st.events, trips: st.trips, people: st.people }, family.today()));
  });
  app.get(/^\/home(\/.*)?$/, (req, res) => res.set({ 'Cache-Control': 'no-store', 'CDN-Cache-Control': 'no-store' }).sendFile(path.join(here, 'public/home.html')));
  app.use('/trip/:id', (req, res, next) => {
    const t = store.get('trip', req.params.id) || (req.params.id === '1' && firstTrip) ? tripOf(req.params.id) : null;
    if (!t) return res.status(404).type('text').send('This trip does not exist');
    t.app(req, res, next);
  });
  app.locals.close = () => { clearInterval(timer); for (const c of clients.keys()) c.end(); for (const t of trips.values()) t.app.locals.closeLive(); };
  app.locals.family = family; app.locals.refreshAll = refreshAll;
  if (tripDir) fs.mkdirSync(tripDir, { recursive: true });
  return app;
}
