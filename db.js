import { cleanSlots } from './public/kinds.js';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import { komootRoute } from './public/komoot.js';
import { itemKey } from './public/group.js';
import { isBuy } from './public/costs.js';
import { townOf } from './public/day.js';
import { isMapsLink } from './public/places.js';
import { parseCoordsFromUrl } from './ai.js';
import { filledMark } from './public/recipes.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS stays (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, address TEXT, lat REAL, lng REAL,
  start_date TEXT, end_date TEXT
);
CREATE TABLE IF NOT EXISTS members (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, emoji TEXT, token TEXT NOT NULL,
  checkin_text TEXT, checkin_lat REAL, checkin_lng REAL, checkin_at TEXT
);
CREATE TABLE IF NOT EXISTS ideas (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'activity', title TEXT NOT NULL, description TEXT,
  url TEXT, place TEXT, lat REAL, lng REAL, stay_id INTEGER, duration TEXT, cost TEXT,
  dogs TEXT DEFAULT 'unknown', weather TEXT DEFAULT 'any', created_by INTEGER,
  created_at TEXT DEFAULT (datetime('now')), archived INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS votes (
  idea_id INTEGER NOT NULL, member_id INTEGER NOT NULL, value INTEGER DEFAULT 0, star INTEGER DEFAULT 0,
  PRIMARY KEY (idea_id, member_id)
);
CREATE TABLE IF NOT EXISTS schedule (
  id INTEGER PRIMARY KEY, date TEXT NOT NULL, slot TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'activity',
  title TEXT NOT NULL, idea_id INTEGER, note TEXT, cook_id INTEGER, participants TEXT DEFAULT '[]',
  created_by INTEGER
);
CREATE TABLE IF NOT EXISTS bring (
  id INTEGER PRIMARY KEY, item TEXT NOT NULL, qty TEXT, category TEXT DEFAULT 'other',
  assignee_id INTEGER, done INTEGER DEFAULT 0, note TEXT, created_by INTEGER
);`;

const headcount = v => (Number(v) >= 1 ? Math.min(50, Math.trunc(Number(v))) : null);
const IDEA_FIELDS = ['kind', 'title', 'description', 'details', 'parking', 'url', 'source_url', 'maps_url', 'route_url', 'place', 'lat', 'lng', 'stay_id', 'duration', 'cost', 'dogs', 'weather', 'slots', 'people'];
const SCHED_FIELDS = ['date', 'slot', 'kind', 'title', 'idea_id', 'note', 'cook_id', 'participants'];
const BRING_FIELDS = ['item', 'qty', 'category', 'assignee_id', 'done', 'note', 'idea_id', 'each', 'buy', 'done_by'];
const STAY_FIELDS = ['name', 'address', 'lat', 'lng', 'start_date', 'end_date'];

/** Komoot and Google Maps links go to their own fields, wherever they were typed. */
const sortLinks = d => {
  if (d.slots !== undefined) d.slots = cleanSlots(d.slots)?.join() ?? null;
  if (isMapsLink(d.url)) { d.maps_url ||= d.url; d.url = null; }
  const pin = d.maps_url && parseCoordsFromUrl(d.maps_url);
  if (pin) Object.assign(d, { lat: pin.lat, lng: pin.lng });
  const found = komootRoute(d.url);
  if (!found) return d;
  if (!d.route_url) d.route_url = found.url;
  if (komootRoute(d.route_url)?.url === found.url) d.url = null;
  return d;
};

/** "Cook: Raclette" is food, "Eat out" a restaurant; everything typed into the plan gets a card like that behind it. */
const cardFor = x => ({
  title: String(x.title).replace(/^(cook|kochen|cuisiner)\s*:\s*/i, '') || x.title,
  kind: x.kind === 'downtime' ? 'home' : x.kind !== 'meal' ? 'activity' : /^(cook|kochen|cuisiner)\b/i.test(x.title) ? 'food' : 'restaurant',
});
const isGap = x => /^no (breakfast|lunch)\b/i.test(x.title || '');

const pick = (obj, fields) => {
  const out = {};
  for (const f of fields) if (obj[f] !== undefined) out[f] = obj[f] === '' ? null : obj[f];
  if (out.participants !== undefined && typeof out.participants !== 'string') out.participants = JSON.stringify(out.participants || []);
  if (out.done !== undefined) out.done = out.done ? 1 : 0;
  if (out.each !== undefined) out.each = out.each ? 1 : 0;
  if (out.buy !== undefined) out.buy = out.buy == null ? null : out.buy ? 1 : 0;
  if (out.each) Object.assign(out, { assignee_id: null, done: 0 }); // everyone brings their own
  return out;
};

export function openDb(path = ':memory:') {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  // migrations
  if (!db.prepare('PRAGMA table_info(ideas)').all().some(c => c.name === 'details')) db.exec('ALTER TABLE ideas ADD COLUMN details TEXT');
  if (!db.prepare('PRAGMA table_info(ideas)').all().some(c => c.name === 'route_url')) db.exec('ALTER TABLE ideas ADD COLUMN route_url TEXT');
  for (const col of ['image_url', 'image_page', 'image_credit', 'route_checked', 'pin_exact', 'maps_url']) {
    if (!db.prepare('PRAGMA table_info(ideas)').all().some(c => c.name === col)) db.exec(`ALTER TABLE ideas ADD COLUMN ${col} TEXT`);
  }
  // people: for how many a dish is cooked (empty = the whole group); filled: what the ingredients were made for
  for (const [col, type] of [['people', 'INTEGER'], ['filled', 'TEXT']]) if (!db.prepare('PRAGMA table_info(ideas)').all().some(c => c.name === col)) db.exec(`ALTER TABLE ideas ADD COLUMN ${col} ${type}`);
  // a Komoot link belongs in the route field, wherever it was typed
  for (const i of db.prepare('SELECT id, url FROM ideas WHERE url IS NOT NULL AND route_url IS NULL').all()) {
    if (komootRoute(i.url)) db.prepare('UPDATE ideas SET route_url = ?, url = NULL WHERE id = ?').run(komootRoute(i.url).url, i.id);
  }
  // photos are opt-in now: drop the ones that were added by themselves (own pasted links stay)
  if (!db.prepare('SELECT 1 FROM settings WHERE key = ?').get('photos_optin')) {
    db.exec("UPDATE ideas SET image_url = NULL, image_page = NULL, image_credit = NULL WHERE image_credit IS NOT NULL OR image_url = 'none'");
    db.prepare("INSERT INTO settings (key, value) VALUES ('photos_optin', '1')").run();
  }
  if (!db.prepare('PRAGMA table_info(ideas)').all().some(c => c.name === 'parking')) {
    db.exec('ALTER TABLE ideas ADD COLUMN parking TEXT; ALTER TABLE ideas ADD COLUMN parking_lat REAL; ALTER TABLE ideas ADD COLUMN parking_lng REAL; ALTER TABLE ideas ADD COLUMN parking_auto INTEGER;');
    db.exec('UPDATE ideas SET route_checked = NULL WHERE pin_exact = 1'); // routes read again, so their car park lands in the new field
  }
  if (!db.prepare('PRAGMA table_info(bring)').all().some(c => c.name === 'idea_id')) db.exec('ALTER TABLE bring ADD COLUMN idea_id INTEGER');
  if (!db.prepare('PRAGMA table_info(ideas)').all().some(c => c.name === 'source_url')) {
    db.exec("ALTER TABLE ideas ADD COLUMN source_url TEXT; UPDATE ideas SET source_url = url, url = NULL WHERE kind = 'food' AND url IS NOT NULL AND details LIKE '%Recipe from %'");
  }
  if (!db.prepare('PRAGMA table_info(bring)').all().some(c => c.name === 'each')) db.exec('ALTER TABLE bring ADD COLUMN each INTEGER DEFAULT 0');
  if (!db.prepare('PRAGMA table_info(members)').all().some(c => c.name === 'team')) db.exec('ALTER TABLE members ADD COLUMN team INTEGER');
  // existing people chose their animal when they joined
  if (!db.prepare('PRAGMA table_info(members)').all().some(c => c.name === 'picked')) db.exec('ALTER TABLE members ADD COLUMN picked INTEGER DEFAULT 1');
  if (!db.prepare('PRAGMA table_info(members)').all().some(c => c.name === 'admin')) db.exec('ALTER TABLE members ADD COLUMN admin INTEGER DEFAULT 0');
  // the AI link: empty = made from the join token (aiapi.js), filled once the person asked for a new one
  if (!db.prepare('PRAGMA table_info(members)').all().some(c => c.name === 'ai_key')) db.exec('ALTER TABLE members ADD COLUMN ai_key TEXT');
  // parts of the day an idea is good for, as "morning,afternoon"; empty = not sorted yet
  if (!db.prepare('PRAGMA table_info(ideas)').all().some(c => c.name === 'slots')) db.exec('ALTER TABLE ideas ADD COLUMN slots TEXT');
  // buy: 1 = shopping list, 0 = bring from home, empty = guessed (public/costs.js); done_by = who has it
  for (const col of ['buy', 'done_by']) if (!db.prepare('PRAGMA table_info(bring)').all().some(c => c.name === col)) db.exec(`ALTER TABLE bring ADD COLUMN ${col} INTEGER`);
  db.exec("CREATE TABLE IF NOT EXISTS expenses (id INTEGER PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'cost', title TEXT NOT NULL, amount INTEGER NOT NULL, paid_by INTEGER NOT NULL, shares TEXT NOT NULL, date TEXT, created_by INTEGER, created_at TEXT DEFAULT (datetime('now')))");
  db.exec('CREATE TABLE IF NOT EXISTS receipts (expense_id INTEGER PRIMARY KEY, data BLOB NOT NULL)');
  db.exec('CREATE TABLE IF NOT EXISTS stay_links (id INTEGER PRIMARY KEY, stay_id INTEGER NOT NULL, url TEXT NOT NULL, title TEXT, note TEXT)');
  db.exec('CREATE TABLE IF NOT EXISTS packed (member_id INTEGER NOT NULL, item TEXT NOT NULL, PRIMARY KEY (member_id, item))');
  for (const [col, type] of [['stay_id', 'INTEGER'], ['auto', 'TEXT'], ['pos', 'INTEGER']]) if (!db.prepare('PRAGMA table_info(schedule)').all().some(c => c.name === col)) db.exec(`ALTER TABLE schedule ADD COLUMN ${col} ${type}`);
  for (const col of ['hidden', 'worked']) if (!db.prepare('PRAGMA table_info(ideas)').all().some(c => c.name === col)) db.exec(`ALTER TABLE ideas ADD COLUMN ${col} INTEGER DEFAULT 0`);
  if (!db.prepare('SELECT 1 FROM settings WHERE key = ?').get('trip_name')) {
    // fresh install: empty trip, the first person who joins gets the setup (AI onboarding or by hand)
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('trip_name', 'Our trip');
  } else if (!db.prepare('SELECT 1 FROM settings WHERE key = ?').get('setup_done')) {
    // trips created before onboarding existed count as set up
    db.prepare("INSERT INTO settings (key, value) VALUES ('setup_done', '1')").run();
  }

  const insert = (table, data) => {
    const keys = Object.keys(data);
    const sql = `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`;
    return Number(db.prepare(sql).run(...keys.map(k => data[k])).lastInsertRowid);
  };
  const update = (table, id, data) => {
    const keys = Object.keys(data);
    if (!keys.length) return;
    db.prepare(`UPDATE ${table} SET ${keys.map(k => `${k} = ?`).join(',')} WHERE id = ?`).run(...keys.map(k => data[k]), id);
  };

  const removed = new Map(); // plan entries taken off lately, for Undo
  const api = {
    db,
    // members
    join(name, emoji) {
      name = String(name || '').trim().slice(0, 30);
      if (!name) throw new Error('name required');
      const existing = db.prepare('SELECT * FROM members WHERE name = ?').get(name);
      if (existing) {
        if (emoji) db.prepare('UPDATE members SET emoji = ?, picked = 1 WHERE id = ?').run(emoji, existing.id);
        return { ...existing, emoji: emoji || existing.emoji };
      }
      const token = crypto.randomBytes(24).toString('hex');
      const id = insert('members', { name, emoji: emoji || '🙂', token, picked: emoji ? 1 : 0 });
      return db.prepare('SELECT * FROM members WHERE id = ?').get(id);
    },
    links: () => db.prepare('SELECT id, name, emoji, admin, token FROM members ORDER BY id').all(),
    aiKeys: () => db.prepare('SELECT id, name, token, ai_key FROM members').all(),
    setAiKey: (id, key) => db.prepare('UPDATE members SET ai_key = ? WHERE id = ?').run(key, id),
    makeAdmin: id => db.prepare('UPDATE members SET admin = 1 WHERE id = ?').run(id),
    setEmoji: (id, emoji) => db.prepare('UPDATE members SET emoji = ?, picked = 1 WHERE id = ?').run(String(emoji || '🙂').slice(0, 8), id),
    memberByToken: token => (token ? db.prepare('SELECT * FROM members WHERE token = ?').get(token) : undefined),
    checkin(memberId, { text, lat, lng }) {
      db.prepare("UPDATE members SET checkin_text = ?, checkin_lat = ?, checkin_lng = ?, checkin_at = datetime('now') WHERE id = ?")
        .run(text || null, lat ?? null, lng ?? null, memberId);
    },
    /** My group is exactly me plus the ticked people; a group of one is no group. */
    setGroup(memberId, ids = []) {
      const known = new Set(db.prepare('SELECT id FROM members').all().map(m => m.id));
      const mates = [...new Set(ids.map(Number))].filter(x => known.has(x) && x !== memberId);
      db.prepare('UPDATE members SET team = NULL WHERE team = (SELECT team FROM members WHERE id = ?)').run(memberId);
      const team = (db.prepare('SELECT MAX(team) AS t FROM members').get().t || 0) + 1;
      if (mates.length) for (const id of [memberId, ...mates]) db.prepare('UPDATE members SET team = ? WHERE id = ?').run(team, id);
      db.exec('UPDATE members SET team = NULL WHERE team IN (SELECT team FROM members GROUP BY team HAVING COUNT(*) < 2)');
    },
    /** Their votes and ticks go; what they took is open again. Ids get reused, so no trace may point at them. */
    removeMember(id) {
      if (db.prepare('SELECT paid_by, shares FROM expenses').all().some(e => e.paid_by === id || JSON.parse(e.shares).includes(id))) throw Object.assign(new Error('They are part of the shared costs. Take them out of those first'), { status: 409 });
      for (const sql of [
        'DELETE FROM votes WHERE member_id = ?', 'DELETE FROM packed WHERE member_id = ?',
        'UPDATE bring SET assignee_id = NULL, done = 0 WHERE assignee_id = ?', 'UPDATE bring SET created_by = NULL WHERE created_by = ?', 'UPDATE bring SET done_by = NULL WHERE done_by = ?', 'UPDATE expenses SET created_by = NULL WHERE created_by = ?',
        'UPDATE ideas SET created_by = NULL WHERE created_by = ?', 'UPDATE schedule SET created_by = NULL WHERE created_by = ?',
        'UPDATE schedule SET cook_id = NULL WHERE cook_id = ?', 'DELETE FROM members WHERE id = ?',
      ]) db.prepare(sql).run(id);
      db.exec('UPDATE members SET team = NULL WHERE team IN (SELECT team FROM members GROUP BY team HAVING COUNT(*) < 2)');
    },
    setPacked(item, memberId, on) {
      const key = itemKey(item);
      if (!key) throw new Error('item required');
      db.prepare(on ? 'INSERT OR IGNORE INTO packed (member_id, item) VALUES (?, ?)' : 'DELETE FROM packed WHERE member_id = ? AND item = ?').run(memberId, key);
    },
    // settings + stays
    setTripName: name => db.prepare('UPDATE settings SET value = ? WHERE key = ?').run(String(name).slice(0, 80), 'trip_name'),
    /** Trip-wide settings that shape the AI: name, group size, dogs (free text, empty = none), notes (diet, interests, car...). */
    updateTrip(t = {}) {
      const set = (k, v) => db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(k, v);
      if (t.name != null && String(t.name).trim()) set('trip_name', String(t.name).trim().slice(0, 80));
      if (t.group_size != null) set('group_size', String(Math.max(1, Math.min(50, Math.trunc(Number(t.group_size)) || 1))));
      if (t.dogs != null) set('dogs', String(t.dogs).trim().slice(0, 120));
      if (t.notes != null) set('notes', String(t.notes).trim().slice(0, 1000));
      if (t.setup_done != null) set('setup_done', t.setup_done ? '1' : '0');
    },
    /** Setup: replace all stays at once (only safe while nothing is planned yet). */
    replaceStays(list = []) {
      db.prepare('DELETE FROM stay_links').run();
      db.prepare('DELETE FROM stays').run();
      for (const s of list.slice(0, 10)) if (s?.name) insert('stays', pick(s, STAY_FIELDS));
      api.ensureTransit();
    },
    addStay(data) { const id = insert('stays', pick(data, STAY_FIELDS)); api.ensureTransit(); return id; },
    updateStay(id, data) { update('stays', id, pick(data, STAY_FIELDS)); api.ensureTransit(); },
    /** Every stay has its check-in and check-out in the plan. They follow the dates; the group only picks the time of day. */
    ensureTransit() {
      const stays = db.prepare('SELECT * FROM stays').all();
      const rows = db.prepare('SELECT * FROM schedule WHERE auto IS NOT NULL').all();
      const kept = new Set();
      for (const s of stays) for (const [auto, date, slot, word] of [['checkin', s.start_date, 'afternoon', 'Check-in'], ['checkout', s.end_date, 'morning', 'Check-out']]) {
        if (!date) continue;
        const title = `${word}: ${townOf(s)}`, row = rows.find(r => r.stay_id === s.id && r.auto === auto);
        if (!row) kept.add(insert('schedule', { date, slot, kind: 'travel', title, stay_id: s.id, auto }));
        else { kept.add(row.id); if (row.date !== date || row.title !== title) update('schedule', row.id, { date, title }); }
      }
      for (const r of rows) if (!kept.has(r.id)) db.prepare('DELETE FROM schedule WHERE id = ?').run(r.id);
    },
    deleteStay(id) {
      db.prepare('DELETE FROM stay_links WHERE stay_id = ?').run(id);
      db.prepare('DELETE FROM stays WHERE id = ?').run(id);
      api.ensureTransit();
    },
    addStayLink(stayId, { url, title = null, note = null }) {
      if (!db.prepare('SELECT 1 FROM stays WHERE id = ?').get(stayId)) throw Object.assign(new Error('Stay not found'), { status: 404 });
      return insert('stay_links', { stay_id: stayId, url, title, note });
    },
    deleteStayLink: id => db.prepare('DELETE FROM stay_links WHERE id = ?').run(id),
    // ideas
    /** data.needs (optional): [{item, qty, category}] saved as bring items linked to the idea. */
    addIdea(memberId, data) {
      const d = sortLinks(pick(data, IDEA_FIELDS));
      if (!d.title) throw new Error('title required');
      if ('people' in d) d.people = headcount(d.people);
      // the list that comes with a new idea was worked out for the whole group
      const id = insert('ideas', { ...d, created_by: memberId, ...(data.needs?.length && { filled: filledMark(d.title) }) });
      for (const n of Array.isArray(data.needs) ? data.needs.slice(0, 30) : []) {
        if (n?.item) insert('bring', { ...pick(n, ['item', 'qty', 'category', 'each']), idea_id: id, created_by: memberId });
      }
      return id;
    },
    updateIdea(id, data) {
      const old = db.prepare('SELECT * FROM ideas WHERE id = ?').get(id);
      if (!old) return;
      const changes = sortLinks(pick({ ...data, archived: undefined }, IDEA_FIELDS));
      if (changes.place !== undefined && (changes.place || '') !== (old.place || '')) changes.pin_exact = null;
      const typed = data.image_url === undefined ? undefined : String(data.image_url || '').trim();
      const shown = /^https?:/.test(old.image_url || '') ? old.image_url : '';
      if (typed !== undefined && typed !== shown) {
        // the group pasted their own photo, or removed it
        Object.assign(changes, { image_url: typed || 'none', image_page: null, image_credit: null });
      } else if (['title', 'place'].some(k => changes[k] !== undefined && (changes[k] || '') !== (old[k] || ''))) {
        Object.assign(changes, { image_url: null, image_page: null, image_credit: null }); // search again
      }
      if (changes.parking !== undefined && (changes.parking || '') !== (old.parking || '')) {
        const pin = changes.parking && parseCoordsFromUrl(changes.parking);
        Object.assign(changes, { parking_lat: pin?.lat ?? null, parking_lng: pin?.lng ?? null, parking_auto: null });
      }
      // a car park found for another route goes with that route
      else if (old.parking_auto && changes.route_url !== undefined && changes.route_url !== old.route_url) {
        Object.assign(changes, { parking: null, parking_lat: null, parking_lng: null, parking_auto: null });
      }
      if ('people' in changes) changes.people = headcount(changes.people);
      const renamed = changes.title !== undefined && changes.title !== old.title, resized = 'people' in changes && changes.people !== old.people;
      if (data.filled === true) changes.filled = filledMark(changes.title ?? old.title, 'people' in changes ? changes.people : old.people);
      // a list from before this was noted belongs to the old name and number
      else if (!old.filled && (renamed || resized) && db.prepare('SELECT 1 FROM bring WHERE idea_id = ?').get(id)) changes.filled = filledMark(old.title, old.people);
      update('ideas', id, changes);
      if (old.hidden && changes.title && changes.title !== old.title) {
        db.prepare("UPDATE schedule SET title = CASE WHEN title LIKE 'Cook: %' THEN 'Cook: ' || ? ELSE ? END WHERE idea_id = ?").run(changes.title, changes.title, id);
      }
    },
    /** What the AI found out about a plan entry. Never over something the group typed. */
    setWorked(id, title, found = {}) {
      const i = db.prepare('SELECT * FROM ideas WHERE id = ?').get(id);
      if (!i || i.title !== title) return; // gone or renamed meanwhile
      const set = { worked: 1 };
      for (const k of ['description', 'details', 'duration', 'cost', 'source_url']) if (found[k] && !i[k]) set[k] = found[k];
      if (found.kind && i.hidden) set.kind = found.kind;
      if (found.lat != null && i.lat == null && !i.place) Object.assign(set, { place: found.place, lat: found.lat, lng: found.lng });
      update('ideas', id, set);
      if (!db.prepare('SELECT 1 FROM bring WHERE idea_id = ?').get(id)) {
        for (const n of found.needs || []) insert('bring', { ...pick(n, ['item', 'qty', 'category', 'each']), idea_id: id, created_by: i.created_by });
        if (found.needs?.length) update('ideas', id, { filled: filledMark(i.title) }); // worked out for the whole group
      }
    },
    /** Offer a plan entry to everyone as a normal idea. */
    showIdea: id => db.prepare('UPDATE ideas SET hidden = 0, archived = 0 WHERE id = ?').run(id),
    /** Start or car park of a route. The exact pin is what we navigate to. */
    setStart(id, routeUrl, start) {
      const old = db.prepare('SELECT * FROM ideas WHERE id = ?').get(id);
      if (!old || old.route_url !== routeUrl) return;
      const p = start?.parking;
      update('ideas', id, {
        route_checked: start?.retry ? null : routeUrl,
        ...(start && { lat: start.lat, lng: start.lng, place: start.place, pin_exact: 1, duration: old.duration || start.duration || null }),
        // never over a parking the group typed
        ...(p && (!old.parking || old.parking_auto) && { parking: p.name, parking_lat: p.lat, parking_lng: p.lng, parking_auto: 1 }),
      });
    },
    /** What the AI thinks; never over what somebody chose meanwhile. */
    setSlots: (id, slots) => db.prepare('UPDATE ideas SET slots = ? WHERE id = ? AND slots IS NULL').run(cleanSlots(slots)?.join() ?? null, id),
    setPin: (id, p) => update('ideas', id, { lat: p?.lat ?? null, lng: p?.lng ?? null }),
    requestPhoto: id => update('ideas', id, { image_url: 'wanted', image_page: null, image_credit: null }),
    /** Result of the photo search; null means nothing fitted. */
    setPhoto: (id, p) => update('ideas', id, { image_url: p?.url || 'none', image_page: p?.page || null, image_credit: p?.credit || null }),
    archiveIdea: (id, archived = true) => db.prepare('UPDATE ideas SET archived = ? WHERE id = ?').run(archived ? 1 : 0, id),
    deleteIdea(id) {
      if (db.prepare('SELECT 1 FROM schedule WHERE idea_id = ?').get(id)) {
        // still planned: it only leaves the ideas, the plan keeps its details and place
        db.prepare('DELETE FROM votes WHERE idea_id = ?').run(id);
        db.prepare('UPDATE ideas SET hidden = 1, archived = 1, worked = 1 WHERE id = ?').run(id);
        return;
      }
      db.prepare('DELETE FROM votes WHERE idea_id = ?').run(id);
      // unclaimed needs go with the idea; claimed ones stay as general items
      db.prepare('DELETE FROM bring WHERE idea_id = ? AND assignee_id IS NULL').run(id);
      db.prepare('UPDATE bring SET idea_id = NULL WHERE idea_id = ?').run(id);
      db.prepare('UPDATE schedule SET idea_id = NULL WHERE idea_id = ?').run(id);
      db.prepare('DELETE FROM ideas WHERE id = ?').run(id);
    },
    /** value: -1, 0 or 1 (replaces any earlier vote). */
    vote(ideaId, memberId, value) {
      value = Math.max(-1, Math.min(1, Math.trunc(Number(value) || 0)));
      db.prepare(`INSERT INTO votes (idea_id, member_id, value) VALUES (?, ?, ?)
        ON CONFLICT (idea_id, member_id) DO UPDATE SET value = excluded.value`).run(ideaId, memberId, value);
    },
    /** One star per member per stay: starring moves it; starring the starred idea removes it. */
    star(ideaId, memberId) {
      const idea = db.prepare('SELECT stay_id FROM ideas WHERE id = ?').get(ideaId);
      if (!idea) throw new Error('idea not found');
      const had = db.prepare('SELECT star FROM votes WHERE idea_id = ? AND member_id = ?').get(ideaId, memberId);
      db.prepare(`UPDATE votes SET star = 0 WHERE member_id = ? AND idea_id IN
        (SELECT id FROM ideas WHERE stay_id IS ?)`).run(memberId, idea.stay_id);
      if (!had?.star) {
        db.prepare(`INSERT INTO votes (idea_id, member_id, star) VALUES (?, ?, 1)
          ON CONFLICT (idea_id, member_id) DO UPDATE SET star = 1`).run(ideaId, memberId);
      }
    },
    // schedule
    addSchedule: (memberId, data) => {
      const d = pick(data, SCHED_FIELDS);
      if (!d.date || !d.slot || !d.title) throw new Error('date, slot and title required');
      const id = insert('schedule', { ...d, created_by: memberId });
      api.ensureCards(data.plain ? id : null);
      return id;
    },
    /** Every plan entry has an idea behind it; typed ones get a hidden one (hidden = also archived, so no list shows it). */
    ensureCards(plainId = null) {
      for (const x of db.prepare('SELECT * FROM schedule WHERE idea_id IS NULL OR idea_id NOT IN (SELECT id FROM ideas)').all()) {
        if (isGap(x) || x.auto) continue;
        const idea = insert('ideas', { ...cardFor(x), created_by: x.created_by, hidden: 1, archived: 1, worked: x.id === plainId ? 1 : 0 });
        db.prepare('UPDATE schedule SET idea_id = ? WHERE id = ?').run(idea, x.id);
      }
    },
    cardOf: id => db.prepare('SELECT i.* FROM schedule s JOIN ideas i ON i.id = s.idea_id WHERE s.id = ?').get(id),
    /** Dragged: into this part of the day (and day), in this order. */
    moveSchedule(id, { date, slot, order = [] }) {
      const x = db.prepare('SELECT * FROM schedule WHERE id = ?').get(id);
      if (!x) throw Object.assign(new Error('This entry is gone'), { status: 404 });
      api.updateSchedule(id, { ...(date && { date }), ...(slot && { slot }) });
      const now = db.prepare('SELECT date, slot FROM schedule WHERE id = ?').get(id);
      order.map(Number).forEach((n, k) => db.prepare('UPDATE schedule SET pos = ? WHERE id = ? AND date = ? AND slot = ?').run(k, n, now.date, now.slot));
    },
    updateSchedule(id, data) {
      const old = db.prepare('SELECT * FROM schedule WHERE id = ?').get(id);
      if (!old) return;
      const d = pick(data, SCHED_FIELDS);
      if ((d.slot && d.slot !== old.slot) || (d.date && d.date !== old.date)) update('schedule', id, { pos: null }); // its old position means nothing there
      if (old.auto) {
        if (d.date && d.date !== old.date) throw new Error('Check-in and check-out follow the dates of the stay. Change them under Settings, Stays');
        return update('schedule', id, pick(data, ['slot', 'note']));
      }
      update('schedule', id, d);
      const card = api.cardOf(id);
      if (card?.hidden && d.title && d.title !== old.title) {
        // something else now: the old details and place no longer fit
        update('ideas', card.id, { ...cardFor({ ...old, ...d }), description: null, details: null, duration: null, cost: null, source_url: null, place: null, maps_url: null, lat: null, lng: null, worked: 0 });
        db.prepare('DELETE FROM bring WHERE idea_id = ? AND assignee_id IS NULL').run(card.id);
      }
      api.ensureCards();
    },
    deleteSchedule(id) {
      if (db.prepare('SELECT auto FROM schedule WHERE id = ?').get(id)?.auto) throw new Error('Check-in and check-out always stay in the plan');
      const card = api.cardOf(id), row = db.prepare('SELECT * FROM schedule WHERE id = ?').get(id);
      if (row) {
        removed.set(Number(id), { row, card: card && db.prepare('SELECT * FROM ideas WHERE id = ?').get(card.id), bring: card ? db.prepare('SELECT * FROM bring WHERE idea_id = ?').all(card.id) : [] });
        if (removed.size > 50) removed.delete(removed.keys().next().value);
      }
      db.prepare('DELETE FROM schedule WHERE id = ?').run(id);
      if (card?.hidden && !db.prepare('SELECT 1 FROM schedule WHERE idea_id = ?').get(card.id)) api.deleteIdea(card.id);
    },
    /** Undo of deleteSchedule, with everything that went with it. Remembered until the next restart. */
    restoreSchedule(id) {
      const old = removed.get(Number(id));
      if (!old) throw Object.assign(new Error('This can no longer be undone'), { status: 404 });
      removed.delete(Number(id));
      if (old.card && !db.prepare('SELECT 1 FROM ideas WHERE id = ?').get(old.card.id)) {
        insert('ideas', old.card);
        for (const b of old.bring) {
          if (db.prepare('SELECT 1 FROM bring WHERE id = ?').get(b.id)) db.prepare('UPDATE bring SET idea_id = ? WHERE id = ?').run(old.card.id, b.id);
          else insert('bring', b);
        }
      }
      insert('schedule', old.row);
    },
    // bring list
    addBring: (memberId, data) => {
      const d = pick(data, BRING_FIELDS);
      if (!d.item) throw new Error('item required');
      return insert('bring', { ...d, created_by: memberId });
    },
    /** Take an open item. Fails if someone else took it first (no silent overwrite). */
    claimBring(id, memberId) {
      const r = db.prepare('UPDATE bring SET assignee_id = ? WHERE id = ? AND (assignee_id IS NULL OR assignee_id = ?)').run(memberId, id, memberId);
      if (r.changes) {
        const b = db.prepare('SELECT * FROM bring WHERE id = ?').get(id);
        if (isBuy(b)) update('bring', id, { buy: 0 }); // "I bring it" = it comes from home, no need to buy it
        return;
      }
      const b = db.prepare('SELECT b.item, m.name FROM bring b LEFT JOIN members m ON m.id = b.assignee_id WHERE b.id = ?').get(id);
      if (!b) throw Object.assign(new Error('Item not found'), { status: 404 });
      throw Object.assign(new Error(`${b.name} already brings ${b.item}`), { status: 409 });
    },
    updateBring(id, data, memberId = null) {
      const d = pick(data, BRING_FIELDS);
      if (d.done !== undefined && d.done_by === undefined) d.done_by = d.done ? memberId : null;
      update('bring', id, d);
    },
    /** "I have it": bought, or brought from home. Things from home that nobody took yet become theirs. */
    haveBring(id, memberId, on = true) {
      const b = db.prepare('SELECT * FROM bring WHERE id = ?').get(id);
      if (!b) throw Object.assign(new Error('Item not found'), { status: 404 });
      if (b.each) throw new Error('Everyone brings their own of this');
      if (!on) return void update('bring', id, { done: 0, done_by: null });
      if (b.done) return; // somebody else was faster, they keep it
      update('bring', id, { done: 1, done_by: memberId, ...(!isBuy(b) && b.assignee_id == null && { assignee_id: memberId }) });
    },
    // shared costs, in cents
    checkExpense(data, old = {}) {
      const known = new Set(db.prepare('SELECT id FROM members').all().map(m => m.id)), d = { ...old, ...data };
      const amount = Number(d.amount), paid_by = Number(d.paid_by), shares = [...new Set((Array.isArray(d.shares) ? d.shares : []).map(Number))].filter(x => known.has(x));
      if (!Number.isInteger(amount) || amount < 1 || amount > 10_000_000) throw new Error('How much was it?');
      if (!known.has(paid_by)) throw new Error('Who paid?');
      if (!shares.length) throw new Error('Who is it for?');
      return { kind: d.kind === 'payback' ? 'payback' : 'cost', title: String(d.title || '').trim().slice(0, 80) || 'Shopping', amount, paid_by, shares: JSON.stringify(shares), date: /^\d{4}-\d\d-\d\d$/.test(d.date || '') ? d.date : null };
    },
    addExpense: (memberId, data) => insert('expenses', { ...api.checkExpense(data), created_by: memberId }),
    updateExpense(id, data) {
      const old = db.prepare('SELECT * FROM expenses WHERE id = ?').get(id);
      if (!old) throw Object.assign(new Error('Not found'), { status: 404 });
      update('expenses', id, api.checkExpense(data, { ...old, shares: JSON.parse(old.shares) }));
    },
    deleteExpense(id) { db.prepare('DELETE FROM receipts WHERE expense_id = ?').run(id); db.prepare('DELETE FROM expenses WHERE id = ?').run(id); },
    setReceipt(id, data) {
      if (!db.prepare('SELECT 1 FROM expenses WHERE id = ?').get(id)) throw Object.assign(new Error('Not found'), { status: 404 });
      db.prepare('INSERT INTO receipts (expense_id, data) VALUES (?, ?) ON CONFLICT (expense_id) DO UPDATE SET data = excluded.data').run(id, data);
    },
    receipt: id => db.prepare('SELECT data FROM receipts WHERE expense_id = ?').get(id)?.data,
    deleteBring: id => db.prepare('DELETE FROM bring WHERE id = ?').run(id),

    setSetting: (key, value) => db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').run(key, value),
    getSetting: key => db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value ?? null,

    state() {
      const ideas = db.prepare(`SELECT i.*,
          COALESCE(SUM(v.value), 0) + 2 * COALESCE(SUM(v.star), 0) AS score
        FROM ideas i LEFT JOIN votes v ON v.idea_id = i.id
        GROUP BY i.id ORDER BY i.archived, score DESC, i.id DESC`).all();
      const votes = db.prepare('SELECT idea_id, member_id, value, star FROM votes WHERE value != 0 OR star = 1').all();
      for (const i of ideas) i.slots = cleanSlots(i.slots);
      for (const i of ideas) i.votes = votes.filter(v => v.idea_id === i.id).map(({ member_id, value, star }) => ({ member_id, value, star }));
      return {
        trip_name: db.prepare('SELECT value FROM settings WHERE key = ?').get('trip_name').value,
        trip: (() => {
          const g = k => db.prepare('SELECT value FROM settings WHERE key = ?').get(k)?.value ?? null;
          return { name: g('trip_name'), group_size: g('group_size') ? Number(g('group_size')) : null, dogs: g('dogs') || '', notes: g('notes') || '', setup_done: g('setup_done') === '1' };
        })(),
        ai_tips: JSON.parse(db.prepare('SELECT value FROM settings WHERE key = ?').get('ai_tips')?.value || '[]'),
        stays: db.prepare('SELECT * FROM stays ORDER BY start_date IS NULL, start_date, id').all()
          .map(s => ({ ...s, links: db.prepare('SELECT id, url, title, note FROM stay_links WHERE stay_id = ? ORDER BY id').all(s.id) })),
        members: db.prepare('SELECT id, name, emoji, picked, admin, team, checkin_text, checkin_lat, checkin_lng, checkin_at FROM members ORDER BY id').all(),
        ideas,
        schedule: db.prepare('SELECT * FROM schedule ORDER BY date, id').all()
          .map(s => ({ ...s, participants: JSON.parse(s.participants || '[]') })),
        bring: db.prepare('SELECT * FROM bring ORDER BY done, category, id').all(),
        expenses: db.prepare('SELECT e.*, r.expense_id IS NOT NULL AS photo FROM expenses e LEFT JOIN receipts r ON r.expense_id = e.id ORDER BY e.date DESC, e.id DESC').all().map(e => ({ ...e, shares: JSON.parse(e.shares) })),
        packed: db.prepare('SELECT member_id, item FROM packed ORDER BY item, member_id').all(),
      };
    },
  };
  api.ensureTransit();
  api.ensureCards(); // entries from before cards existed
  return api;
}
