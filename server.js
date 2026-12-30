import { workOutQueue, slotQueue } from './workout.js';
import { isMapsLink } from './public/places.js';
import { groundRecipe } from './recipes.js';
import { geocode, locate, repairPins } from './locate.js';
import { describeLink } from './staylinks.js';
import crypto from 'node:crypto';
import { groupIds } from './public/group.js';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import * as ai from './ai.js';
import { tripWeather } from './weather.js';
import { photoQueue } from './images.js';
import { startQueue } from './routes.js';
import { startVoice } from './voice.js';
import { createMailer } from './mailer.js';
import { isBuy } from './public/costs.js';
import { aiApi, keyOf } from './aiapi.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export function createApp(db, { tripCode = process.env.TRIP_CODE || 'trip', photos = false, routes = false, adminPassword = process.env.ADMIN_PASSWORD || '', voiceDir = null, voice: shared = null } = {}) {
  const app = express();
  app.use(express.json({ limit: '200kb' }));

  // Static PWA + vendored Leaflet
  app.use('/vendor/leaflet', express.static(path.join(here, 'node_modules/leaflet/dist'), { maxAge: '30d' }));
  // sw.js carries a fingerprint of everything in public/ as its version
  const pub = path.join(here, 'public');
  const print = crypto.createHash('sha256');
  for (const f of fs.readdirSync(pub, { recursive: true }).map(String).sort()) {
    const p = path.join(pub, f);
    if (fs.statSync(p).isFile()) print.update(f).update(fs.readFileSync(p));
  }
  const sw = fs.readFileSync(path.join(pub, 'sw.js'), 'utf8').replace('__VERSION__', print.digest('hex').slice(0, 10));
  // The app asks for /service-worker: without .js Cloudflare never stores it, not even a 404 while we restart. /sw.js is for older installs.
  app.get(['/service-worker', '/sw.js'], (req, res) => res.set({ 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store', 'CDN-Cache-Control': 'no-store' }).send(sw));
  // no-store for the app's own files: anything weaker gets stretched to hours by Cloudflare. The service worker does the caching.
  app.use(express.static(path.join(here, 'public'), {
    setHeaders: (res, p) => {
      if (/\.(js|css|html|webmanifest)$/.test(p)) { res.setHeader('Cache-Control', 'no-store'); res.setHeader('CDN-Cache-Control', 'no-store'); }
    },
  }));

  const wrap = fn => async (req, res) => {
    try { res.json((await fn(req, res)) ?? { ok: true }); }
    catch (e) {
      const status = e instanceof ai.AiError ? 503 : e.status || 400;
      res.status(status).json({ error: e.message });
    }
  };
  const id = req => Number(req.params.id);

  app.post('/api/join', wrap(req => {
    const { code, name, emoji } = req.body || {};
    if (String(code || '').trim().toLowerCase() !== String(tripCode).trim().toLowerCase()) {
      throw Object.assign(new Error('Wrong trip code'), { status: 401 });
    }
    const m = db.join(name, emoji);
    return { token: m.token, member: { id: m.id, name: m.name, emoji: m.emoji } };
  }));

  // Live updates (Server-Sent Events). EventSource can't send headers, so the token comes as a query param.
  const clients = new Set();
  let version = 0;
  const ping = () => { version++; for (const c of clients) c.write(`data: ${version}\n\n`); };
  // A quiet AI check of the plan, some time after the last change (not per click). Tips are stored and pushed to everyone.
  let tipsTimer = null;
  const tipsDelay = Number(process.env.TIPS_DELAY_MS ?? 30000);
  const checkPlan = async () => {
    try {
      const st = db.state();
      const tips = await ai.planTips({ ...st, ctx: ai.tripContext(st), weather: process.env.WEATHER === 'off' ? {} : await tripWeather(st.stays) });
      db.setSetting('ai_tips', JSON.stringify(tips.map((t, n) => ({ ...t, id: `ai-${version}-${n}` }))));
      ping();
    } catch (e) { console.warn('plan check skipped:', e.message); }
  };
  const findPhotos = photos ? photoQueue(db, () => notify()) : () => {};
  const findStarts = routes ? startQueue(db, () => notify()) : () => {};
  const fillCards = routes ? workOutQueue(db, () => { ping(); }) : () => {};
  const sortTimes = routes ? slotQueue(db, () => { ping(); }) : () => {};
  const background = () => { findStarts(); findPhotos(); fillCards(); sortTimes(); };
  background(); // whatever is still missing
  const voice = shared || (voiceDir ? startVoice(voiceDir, { onReady: () => ping() }) : null);
  app.locals.stopVoice = () => { if (!shared) voice?.stop(); };
  app.locals.ping = () => ping();
  const repair = () => repairPins(db).then(n => { if (n) { console.log(`map: corrected ${n} pins`); notify(); } })
    .catch(() => setTimeout(repair, 10 * 60_000).unref()); // search down: later, nothing is lost
  if (routes) repair();
  const notify = () => {
    ping();
    if (ai.aiEnabled()) { clearTimeout(tipsTimer); tipsTimer = setTimeout(checkPlan, tipsDelay); }
  };
  app.get('/api/events', (req, res) => {
    if (!db.memberByToken(req.query.token)) return res.status(401).end();
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    res.write(`retry: 3000\ndata: ${version}\n\n`);
    clients.add(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => { clearInterval(ping); clients.delete(res); });
  });
  app.locals.closeLive = () => { clearTimeout(tipsTimer); for (const c of clients) c.end(); clients.clear(); };

  // People's own AI, by their personal link (aiapi.js)
  app.use('/ai', aiApi({ db, changed: () => { notify(); background(); }, weather: stays => (process.env.WEATHER === 'off' ? Promise.resolve({}) : tripWeather(stays)) }));

  // Everything below needs a token
  app.use('/api', (req, res, next) => {
    const me = db.memberByToken(req.get('x-token'));
    if (!me) return res.status(401).json({ error: 'Please join again' });
    req.me = me;
    if (req.method !== 'GET' && !req.path.startsWith('/ai/') && req.path !== '/geocode') res.on('finish', () => { if (res.statusCode < 400) { notify(); background(); } });
    next();
  });

  app.get('/api/state', wrap(async req => {
    const st = db.state();
    const weather = process.env.WEATHER === 'off' ? {} : await tripWeather(st.stays);
    return { ...st, weather, me: req.me.id, ai: ai.aiEnabled(), voice: voice?.can() || {} };
  }));

  app.put('/api/me', wrap(req => { db.setEmoji(req.me.id, req.body?.emoji); notify(); }));
  // an admin's link would hand out admin rights, so only they and other admins see it
  app.get('/api/links', wrap(req => db.links().filter(m => req.me.admin || !m.admin || m.id === req.me.id).map(({ admin, ...m }) => m)));

  // only ever your own
  app.get('/api/ai-link', wrap(req => ({ path: `/ai/${keyOf(req.me)}` })));
  app.post('/api/ai-link/new', wrap(req => { const key = crypto.randomBytes(16).toString('hex'); db.setAiKey(req.me.id, key); return { path: `/ai/${key}` }; }))

  // whoever knows the admin password adds people; they get in by their link
  const digest = v => crypto.createHash('sha256').update(String(v)).digest();
  const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
  const requireAdmin = async req => {
    if (req.me.admin) return; // the password is only needed once
    if (!adminPassword) fail(403, 'No admin password is set on the server');
    if (!crypto.timingSafeEqual(digest(req.body?.admin_password || ''), digest(adminPassword))) {
      await new Promise(r => setTimeout(r, 800)); // slow guessing down
      fail(403, 'Wrong admin password');
    }
  };
  app.post('/api/admin/check', wrap(async req => {
    await requireAdmin(req);
    db.makeAdmin(req.me.id);
    notify();
  }));
  app.post('/api/admin/group', wrap(async req => {
    await requireAdmin(req);
    const [first, ...rest] = (Array.isArray(req.body.member_ids) ? req.body.member_ids : []).map(Number);
    if (!db.links().some(m => m.id === first)) fail(400, 'Tick who belongs together');
    db.setGroup(first, rest); // one person alone = out of any group
    notify();
  }));
  app.post('/api/admin/remove', wrap(async req => {
    await requireAdmin(req);
    const id = Number(req.body.member_id);
    if (id === req.me.id) fail(400, 'You cannot remove yourself');
    db.removeMember(id);
    notify();
  }));
  app.post('/api/members', wrap(async req => {
    await requireAdmin(req);
    const name = String(req.body.name || '').trim().slice(0, 30);
    if (db.links().some(m => m.name.toLowerCase() === name.toLowerCase())) fail(409, `${name} is already in`);
    const m = db.join(name); // they pick their animal on first use
    notify();
    return { id: m.id };
  }));

  // Trip + stays
  app.patch('/api/trip', wrap(req => {
    const b = req.body || {};
    db.updateTrip({ ...b, name: b.name ?? b.trip_name });
  }));
  // Onboarding: AI reads what the organiser tells about the trip and returns a draft to review
  app.post('/api/ai/setup', wrap(async req => {
    const text = String(req.body?.text || '').trim();
    if (!text) throw new Error('Tell me a bit about the trip first');
    return ai.parseSetup({ text, today: req.body.today || new Date().toISOString().slice(0, 10) });
  }));
  // Onboarding: save the reviewed draft; optional starter ideas are made in the background
  app.post('/api/setup', wrap(req => {
    const { trip = {}, stays = [], starter = false } = req.body || {};
    if (db.state().schedule.some(x => !x.auto)) throw Object.assign(new Error('This trip already has a plan; change stays in settings instead'), { status: 409 });
    db.replaceStays(stays);
    db.updateTrip({ ...trip, setup_done: true });
    if (starter && ai.aiEnabled()) {
      const st = db.state();
      ai.starterIdeas({ stays: st.stays, ctx: ai.tripContext(st) })
        .then(ideas => { for (const i of ideas) db.addIdea(req.me.id, i); notify(); background(); })
        .catch(e => console.warn('starter ideas skipped:', e.message));
    }
  }));
  app.post('/api/stays', wrap(req => ({ id: db.addStay(req.body) })));
  app.patch('/api/stays/:id', wrap(req => { db.updateStay(id(req), req.body); }));
  app.delete('/api/stays/:id', wrap(req => { db.deleteStay(id(req)); }));
  app.post('/api/stays/:id/links', wrap(async req => {
    const url = String(req.body?.url || '').trim().match(/https?:\/\/\S+/)?.[0];
    if (!url || url.length > 2000) throw new Error('Paste a full link, starting with https://');
    return { id: db.addStayLink(id(req), { url, ...(await describeLink(url)) }) };
  }));
  app.delete('/api/stay-links/:id', wrap(req => { db.deleteStayLink(id(req)); }));
  // q alone: a stay. With place / maps_url: an idea, looked up around the stays.
  app.post('/api/geocode', wrap(async req => {
    const { q, place, maps_url } = req.body || {};
    return (q ? await geocode(q) : await locate({ place, maps_url }, db.state().stays)) || { error: 'not found' };
  }));

  // Ideas
  app.post('/api/ideas', wrap(req => {
    const newId = db.addIdea(req.me.id, req.body);
    if (req.body.vote !== false) db.vote(newId, req.me.id, 1); // proposer likes their own idea, not a pasted list
    return { id: newId };
  }));
  app.patch('/api/ideas/:id', wrap(req => { db.updateIdea(id(req), req.body); }));
  app.delete('/api/ideas/:id', wrap(req => { db.deleteIdea(id(req)); }));
  app.post('/api/ideas/:id/vote', wrap(req => { db.vote(id(req), req.me.id, req.body.value); }));
  app.post('/api/ideas/:id/star', wrap(req => { db.star(id(req), req.me.id); }));
  app.post('/api/ideas/:id/photo', wrap(req => { db.requestPhoto(id(req)); }));
  app.post('/api/ideas/:id/archive', wrap(req => { db.archiveIdea(id(req), req.body.archived !== false); }));

  // Schedule
  /** "Where" of a plan entry: a name or a Google Maps link, kept on the idea behind it. */
  const setPlace = async (itemId, where) => {
    if (where === undefined) return {};
    const card = db.cardOf(itemId), text = String(where || '').trim().slice(0, 2000);
    if (!card) return {};
    const link = isMapsLink(text) ? text : null;
    if (!text) { db.updateIdea(card.id, { place: '', maps_url: '' }); db.setPin(card.id, null); return {}; }
    if (text === card.place || text === card.maps_url) return {};
    const g = await locate({ place: link ? null : text, maps_url: link }, db.state().stays).catch(() => null);
    db.updateIdea(card.id, link ? { maps_url: link, place: g?.name || '' } : { place: text, maps_url: '' });
    db.setPin(card.id, g);
    return g ? { approx: !!g.approx } : { unplaced: true };
  };
  app.post('/api/schedule', wrap(async req => { const n = db.addSchedule(req.me.id, req.body); return { id: n, ...(await setPlace(n, req.body.where)) }; }));
  app.patch('/api/schedule/:id', wrap(async req => { db.updateSchedule(id(req), req.body); return setPlace(id(req), req.body.where); }));
  app.post('/api/ideas/:id/show', wrap(req => { db.showIdea(id(req)); }));
  app.post('/api/schedule/:id/move', wrap(req => { db.moveSchedule(id(req), req.body || {}); }));
  app.delete('/api/schedule/:id', wrap(req => { db.deleteSchedule(id(req)); }));
  app.post('/api/schedule/:id/restore', wrap(req => { db.restoreSchedule(id(req)); }));

  // Bring list
  app.post('/api/bring', wrap(req => {
    const items = Array.isArray(req.body.items) ? req.body.items : [req.body];
    return { ids: items.map(i => db.addBring(req.me.id, i)) };
  }));
  app.post('/api/bring/:id/claim', wrap(req => { db.claimBring(id(req), req.me.id); }));
  app.patch('/api/bring/:id', wrap(req => { db.updateBring(id(req), req.body, req.me.id); }));
  app.post('/api/bring/:id/have', wrap(req => { db.haveBring(id(req), req.me.id, req.body?.on !== false); }));
  app.delete('/api/bring/:id', wrap(req => { db.deleteBring(id(req)); }));

  // Shared costs, each with the photo of its receipt
  const picture = express.raw({ type: 'image/jpeg', limit: '6mb' });
  const jpeg = req => { if (!Buffer.isBuffer(req.body) || req.body.length < 100 || req.body.readUInt16BE(0) !== 0xffd8) throw new Error('That is not a photo'); return req.body; };
  app.post('/api/expenses', wrap(req => ({ id: db.addExpense(req.me.id, req.body || {}) })));
  app.patch('/api/expenses/:id', wrap(req => { db.updateExpense(id(req), req.body || {}); }));
  app.delete('/api/expenses/:id', wrap(req => { db.deleteExpense(id(req)); }));
  app.put('/api/expenses/:id/photo', picture, wrap(req => { db.setReceipt(id(req), jpeg(req)); }));
  app.get('/api/expenses/:id/photo', (req, res) => {
    const data = db.receipt(id(req));
    if (!data) return res.status(404).json({ error: 'No photo' });
    res.set('Cache-Control', 'private, no-store').type('image/jpeg').send(Buffer.from(data));
  });
  app.post('/api/ai/receipt', picture, wrap(async req => {
    const st = db.state();
    return ai.readReceipt({ jpeg: jpeg(req), items: st.bring.filter(b => isBuy(b) && !b.done) });
  }));

  // personal packing ticks (groups are the admin's job)
  app.post('/api/packed', wrap(req => {
    const who = Number(req.body.member_id) || req.me.id;
    if (!groupIds(db.state().members, req.me.id).includes(who)) throw Object.assign(new Error('Only for yourself or your group'), { status: 403 });
    db.setPacked(req.body.item, who, !!req.body.packed);
  }));

  app.post('/api/checkin', wrap(req => { db.checkin(req.me.id, req.body || {}); }));

  // AI helpers (return drafts; the client confirms before saving)
  app.post('/api/ai/idea', wrap(async req => {
    let { url, text } = req.body || {};
    text = String(text || '').trim();
    if (!url) {
      const m = text.match(/https?:\/\/\S+/);
      if (m) { url = m[0]; text = text.replace(m[0], '').trim(); }
    }
    if (!url && !text) throw new Error('Paste a link or say something');
    const st = db.state();
    return ai.extractIdea({ url, text, stays: st.stays, ctx: ai.tripContext(st) });
  }));
  app.post('/api/ai/brainstorm', wrap(async req => {
    const text = String(req.body?.text || '').trim();
    if (!text) throw new Error('Say or type something first');
    const st = db.state();
    return { ideas: await ai.brainstorm({ text, stays: st.stays, ideas: st.ideas.filter(i => !i.hidden), ctx: ai.tripContext(st) }) };
  }));
  app.post('/api/ai/bring-from-plan', wrap(async () => {
    const s = db.state();
    return { items: await ai.bringFromPlan({ ...s, ctx: ai.tripContext(s) }) };
  }));
  app.post('/api/ai/needs/:id', wrap(async req => {
    const s = db.state();
    const idea = s.ideas.find(i => i.id === id(req));
    if (!idea) throw Object.assign(new Error('Idea not found'), { status: 404 });
    const ctx = ai.tripContext(s);
    return ai.suggestNeeds({ idea, existing: s.bring.filter(b => b.idea_id === idea.id), ctx, people: idea.people || ai.groupSize(ctx) });
  }));
  app.post('/api/ai/recipe/:id', wrap(async req => {
    const s = db.state(), idea = s.ideas.find(i => i.id === id(req));
    if (!idea) throw Object.assign(new Error('Idea not found'), { status: 404 });
    const ctx = ai.tripContext(s);
    return groundRecipe({ title: idea.title, dish: String(req.body?.dish || idea.title).slice(0, 60), ctx, people: idea.people || ai.groupSize(ctx) });
  }));
  // Speaking and listening (voice.js)
  app.post('/api/ai/warm', wrap(async () => { await voice?.warm(); }));
  app.post('/api/ai/speak', async (req, res) => {
    const text = String(req.body?.text || '').trim().slice(0, 400);
    try {
      if (!text) throw new Error('Nothing to say');
      if (!voice) throw new Error('No voice on this server');
      res.type('audio/mpeg').send(await voice.speak(text, /^[a-z]{2}$/.test(req.body.lang) ? req.body.lang : 'en'));
    } catch (e) { res.status(503).json({ error: e.message }); }
  });
  app.post('/api/ai/hear', express.raw({ type: 'application/octet-stream', limit: '3mb' }), async (req, res) => {
    const rate = Number(req.query.rate);
    try {
      if (!voice) throw new Error('No speech recognition on this server');
      if (!Buffer.isBuffer(req.body) || !req.body.length || req.body.length % 2 || !(rate >= 8000 && rate <= 48000)) throw new Error('No sound');
      res.json({ text: await voice.hear(req.body, rate) });
    } catch (e) { res.status(503).json({ error: e.message }); }
  });
  app.post('/api/ai/command', wrap(async req => {
    const text = String(req.body?.text || '').trim();
    if (!text) throw new Error('Say something first');
    const { tab, part, day, today } = req.body;
    return ai.interpretCommand({ text, state: db.state(), me: req.me.id, tab, part, day, today: today || new Date().toISOString().slice(0, 10) });
  }));
  app.post('/api/ai/shopping', wrap(async req => ({ items: await ai.shoppingList({ dish: req.body?.dish, ctx: ai.tripContext(db.state()) }) })));
  app.post('/api/ai/bring', wrap(async req => ({ items: await ai.parseBring({ text: req.body.text, members: db.state().members }) })));
  app.post('/api/ai/plan', wrap(async req => { const st = db.state(); return { items: await ai.suggestPlan({ ...st, ctx: ai.tripContext(st), date: req.body.date }) }; }));

  app.get('*', (req, res) => res.sendFile(path.join(here, 'public/index.html')));
  return app;
}

/** Not awaited at the top: homeserver.js needs this file to be finished first. */
async function start() {
  const dataDir = process.env.DATA_DIR || path.join(here, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const db = openDb(path.join(dataDir, 'trip.db'));
  const port = Number(process.env.PORT || 3000);
  const { createHome, openStore } = await import('./homeserver.js');
  const options = { photos: process.env.PHOTOS !== 'off', routes: true };
  let first = null, home = null;
  const voice = process.env.VOICE === 'off' ? null : startVoice(path.join(dataDir, 'voice'), { onReady: () => { first?.locals.ping(); } });
  first = createApp(db, { ...options, voice }); // the first trip stays where it always was, at /
  home = createHome(openStore(path.join(dataDir, 'home.db')), { tripDir: path.join(dataDir, 'trips'), firstTrip: { db, app: first }, tripOptions: options, voice,
    owners: (process.env.OWNER_EMAIL || '').split(','), mailer: createMailer(), baseUrl: (process.env.PUBLIC_URL || '').replace(/\/$/, '') });
  express().use(home).use(first).listen(port, () => console.log(`Trip planner on :${port} (AI ${ai.aiEnabled() ? 'on' : 'off'})`));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) start().catch(e => { console.error(e); process.exit(1); });
