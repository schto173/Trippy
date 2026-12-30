// The family part: people, calendar, meals, lists and who may see them. Everything about rights is decided here.
// No server code in this file: server and preview run exactly the same rules.
import { addDays, isDate, isTime, REPEATS } from './public/cal.js';

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const str = (v, max = 80) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const text = (v, max = 1000) => String(v ?? '').trim().slice(0, max);
const random = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
const mail = v => { const e = String(v ?? '').trim().toLowerCase(); return e.length <= 120 && /^[^\s@<>"',;:()[\]\\]+@[^\s@<>"',;:()[\]\\]+\.[a-z0-9-]{2,}$/.test(e) ? e : null; };
export { mail as email };
export const newId = () => random(6);
export const newKey = () => random(20);
const DAY = 86400000, INVITE_DAYS = 14;

/** Everything in memory, written through to wherever save/drop put it. */
export class Store {
  constructor({ save = () => {}, drop = () => {} } = {}) { this.kinds = {}; this.save = save; this.drop = drop; }
  map(kind) { return (this.kinds[kind] ||= new Map()); }
  load(kind, doc) { this.map(kind).set(doc.id, doc); }
  all(kind, test = () => true) { return [...this.map(kind).values()].filter(test); }
  get(kind, id) { return typeof id === 'string' ? this.map(kind).get(id) : undefined; }
  put(kind, doc) { this.map(kind).set(doc.id, doc); this.save(kind, doc); return doc; }
  del(kind, id) { if (this.map(kind).delete(id)) this.drop(kind, id); }
}

// what a new list looks like by its name
const LOOKS = [[/grocer|lebensmittel|einkauf|courses|supermarket|rewe|lidl|aldi|edeka|cactus|auchan|delhaize/i, 'cart'], [/ikea|furnitur|möbel|meuble/i, 'rest'], [/\bdm\b|drog|pharma|apothek|rossmann|müller/i, 'care'], [/camper|van|wohnmobil/i, 'camper'],
  [/renov|house|haus|maison|diy|bau|garden|garten/i, 'hammer'], [/gift|present|geschenk|cadeau|birthday/i, 'gift'], [/school|schule|école/i, 'school'], [/pack|holiday|urlaub|travel/i, 'bring'], [/pet|dog|cat|hund|katze|fressnapf/i, 'dog']];
export const looks = (name, type) => LOOKS.find(([re]) => re.test(name))?.[1] || (type === 'todo' ? 'list' : 'cart');
export const PERSON_COLORS = 8;

export class Family {
  /** hooks: changed(families, people), and for trips: tripCreate, tripJoin, tripOpen, tripInfo, tripAdopt; calendars: calRefresh */
  constructor(store, hooks = {}, now = () => Date.now(), owners = []) { this.s = store; this.hooks = hooks; this.now = now; this.owners = new Set(owners); }
  byEmail(email) { return email ? this.s.all('person', p => p.email === email)[0] : undefined; }
  /** Runs the app: decides which other families may start. */
  owner(p) { return !!p.owner || (!!p.email && this.owners.has(p.email)); }
  /** Nobody runs the app yet: the admin of the first trip may take it, once. */
  unowned() { return !this.s.all('person', p => this.owner(p)).length; }
  /** Another admin of the family has no power over whoever runs the app. */
  notOwner(me, p) { if (p.id !== me.id && this.owner(p) && !this.owner(me)) fail(`${p.name} runs the app and manages that alone`, 403); }
  ownerOnly(me) { if (!this.owner(me)) fail('Only the owner of the app can do that', 403); }
  member(family, id) { const p = this.s.get('person', id); if (!p || p.family !== family) fail('This person is not in that family', 404); return p; }
  mayStart(email) { return this.owners.has(email) || !!this.s.get('allowed', email); }
  arrived(p) { if (!p.joined) { this.s.put('person', { ...p, joined: true }); this.changed(p.family); } return p.key; }
  freeEmail(v) { const e = mail(v); if (!e) fail('Please check the email address'); if (this.byEmail(e)) fail('This email is already used in the app', 409); return e; }
  /** Later than anything before, so things keep the order in which they were added. */
  next() { this.last ??= Math.max(0, ...this.s.all('item').map(i => i.at)); return (this.last = Math.max(this.now(), this.last + 0.01)); }
  today() { return new Date(this.now()).toISOString().slice(0, 10); }
  me(key) { return typeof key === 'string' && key.length > 20 ? this.s.all('person', p => p.key === key)[0] : undefined; }
  people(family) { return this.s.all('person', p => p.family === family).sort((a, b) => a.at - b.at); }
  changed(...families) { this.hooks.changed?.(new Set([...families, ...this.s.all('person', p => this.owner(p)).map(p => p.family)])); } // whoever runs the app sees who joined where

  // ---------- rights ----------
  role(list, me) {
    if (list.by === me.id) return 'own';
    if (list.family === me.family && list.see === 'family') return me.admin ? 'own' : list.famRole === 'view' ? 'view' : 'edit';
    return list.guests?.[me.id] || null;
  }
  list(me, id, need = 'view') {
    const l = this.s.get('list', id), r = l && this.role(l, me);
    if (!r) fail('This list is not there any more', 404);
    if ((need === 'edit' && r === 'view') || (need === 'own' && r !== 'own')) fail(need === 'own' ? 'Only the person who made it or a family admin can do that' : 'You can look at this list, but not change it', 403);
    return l;
  }
  admin(me) { if (!me.admin) fail('Only a family admin can do that', 403); }
  event(me, id) {
    const e = this.s.get('event', id);
    if (!e || e.family !== me.family || (e.see === 'me' && e.by !== me.id)) fail('This entry is not there any more', 404);
    return e;
  }
  trip(me, id) { const t = this.s.get('trip', id); if (!t || !t.families.includes(me.family)) fail('This trip is not there any more', 404); return t; }
  listTouch(l) { this.changed(l.family, ...Object.keys(l.guests || {}).map(id => this.s.get('person', id)?.family).filter(Boolean)); }

  // ---------- people ----------
  addPerson(family, { name, emoji, admin = false, joined = true, email = null, owner = false }) {
    name = str(name, 30);
    if (!name) fail('What is your name?');
    const mates = this.people(family);
    if (mates.some(p => p.name.toLowerCase() === name.toLowerCase())) fail(`${name} is already in this family`, 409);
    if (mates.length >= 20) fail('A family can have up to 20 people');
    const used = new Set(mates.map(p => p.color)), color = [...Array(PERSON_COLORS).keys()].find(c => !used.has(c)) ?? mates.length % PERSON_COLORS;
    return this.s.put('person', { id: newId(), family, name, emoji: str(emoji, 8) || '🙂', color, admin, joined, email, ...(owner && { owner: true }), key: newKey(), feed: newKey(), at: this.now() });
  }
  signup({ name, family, emoji, tz, email = null, owner = false, joined = true }) {
    family = str(family, 40);
    if (!str(name, 30)) fail('What is your name?');
    if (!family) fail('What is your family called?');
    try { new Intl.DateTimeFormat('en', { timeZone: tz }); } catch { tz = null; }
    const f = this.s.put('family', { id: newId(), name: family, tz: tz || 'Europe/Berlin', invite: newKey().slice(0, 24), inviteAt: this.now(), at: this.now() });
    const me = this.addPerson(f.id, { name, emoji, admin: true, email, owner, joined });
    this.groceries(me);
    return { key: me.key };
  }
  invited(code) {
    const f = typeof code === 'string' && code && this.s.all('family', x => x.invite === code)[0];
    if (!f || this.now() - f.inviteAt > INVITE_DAYS * DAY) fail('This invitation is no longer valid. Ask for a new one', 404);
    return f;
  }
  peek(kind, code) { // what a link is about, before signing in
    if (kind === 'invite') return { family: this.invited(code).name };
    const x = this.byCode(kind, code);
    return { name: x.name, from: this.s.get('family', x.family || x.families?.[0])?.name || '' };
  }
  byCode(kind, code) {
    const x = ['list', 'trip'].includes(kind) && typeof code === 'string' && code && this.s.all(kind, d => (kind === 'list' ? d.link?.code : d.code) === code)[0];
    if (!x) fail('This link no longer works. Ask for a new one', 404);
    return x;
  }
  join(code, body) {
    const f = this.invited(code), p = this.addPerson(f.id, { name: body.name, emoji: body.emoji, email: body.email || null });
    this.changed(f.id);
    return { key: p.key };
  }

  // ---------- lists ----------
  makeList(me, { name, type, see, icon, main }) {
    name = str(name, 40);
    if (!name) fail('Give the list a name');
    type = type === 'todo' ? 'todo' : 'shop';
    return this.s.put('list', { id: newId(), family: me.family, by: me.id, name, type, icon: icon || looks(name, type), see: see === 'me' ? 'me' : 'family', famRole: 'edit', guests: {}, link: null, main: !!main, at: this.now() });
  }
  groceries(me) { return this.s.all('list', l => l.family === me.family && l.main)[0] || this.makeList(me, { name: 'Groceries', main: true }); }
  items(list) { return this.s.all('item', i => i.list === list); }
  addItem(me, list, b) {
    const t = str(b.text, 120);
    if (!t) fail('What should go on the list?');
    const who = this.s.get('person', b.who);
    return this.s.put('item', { id: newId(), list, text: t, qty: str(b.qty, 40), area: str(b.area, 40), due: isDate(b.due) ? b.due : null, who: who?.family === me.family ? who.id : null, done: false, by: me.id, meal: b.meal || null, at: this.next() });
  }

  // ---------- meals: what they need stands on the groceries, and leaves with them ----------
  syncMeal(me, meal) {
    const has = this.s.all('item', i => i.meal === meal.id), want = (meal.needs || []).filter(n => !n.have), key = x => x.toLowerCase();
    for (const i of has) if (!i.done && !want.some(n => key(n.item) === key(i.text))) this.s.del('item', i.id);
    if (!want.length) return;
    const list = this.groceries(me);
    for (const n of want) {
      const i = has.find(x => key(x.text) === key(n.item));
      if (!i) this.addItem(me, list.id, { text: n.item, qty: n.qty, meal: meal.id });
      else if (i.qty !== n.qty) this.s.put('item', { ...i, qty: n.qty });
    }
  }
  mealFrom(me, b, old = {}) {
    const d = { ...old, ...b }, title = str(d.title, 80), cook = this.s.get('person', d.cook);
    if (!title) fail('What do you want to eat?');
    if (!isDate(d.date)) fail('Which day?');
    const seen = new Set(), needs = (Array.isArray(d.needs) ? d.needs : []).map(n => ({ item: str(n?.item, 80), qty: str(n?.qty, 40), have: !!n?.have, ...(n?.auto && { auto: true }) })).filter(n => n.item && !seen.has(n.item.toLowerCase()) && seen.add(n.item.toLowerCase())).slice(0, 40);
    const count = v => (Number(v) >= 1 ? Math.min(50, Math.trunc(Number(v))) : null), people = count(d.people) || this.people(me.family).length;
    // what the ingredients were worked out for; a list from before this was noted belongs to the old name and number
    const made = d.filled || (old.needs?.length ? { title: old.title, people: old.people || this.people(me.family).length } : null);
    const filled = made && needs.length ? { title: str(made.title, 80), people: count(made.people) || people } : null;
    return { title, date: d.date, slot: d.slot === 'lunch' ? 'lunch' : 'dinner', cook: cook?.family === me.family ? cook.id : null, note: text(d.note), needs, people, filled };
  }
  eventFrom(me, b, old = {}) {
    const d = { ...old, ...b }, title = str(d.title, 100), family = new Set(this.people(me.family).map(p => p.id));
    if (!title) fail('What is it?');
    if (!isDate(d.date)) fail('Which day?');
    const from = isTime(d.from) ? d.from : null, end = isDate(d.end) && d.end > d.date ? d.end : null;
    if (isDate(d.end) && d.end < d.date) fail('It ends before it starts');
    if (d.end && d.end !== d.date && !isDate(d.end)) fail('Until which day?');
    let to = from && isTime(d.to) ? d.to : null;
    if (to && !end && to <= from) fail('It ends before it starts');
    const repeat = REPEATS.some(([v]) => v && v === d.repeat) ? d.repeat : null;
    return { title, date: d.date, end, from, to, repeat, until: repeat && isDate(d.until) ? d.until : null, skip: repeat && Array.isArray(d.skip) && old.date === d.date ? d.skip : [],
      who: [...new Set(Array.isArray(d.who) ? d.who : [])].filter(id => family.has(id)), place: str(d.place, 120), note: text(d.note), see: d.see === 'me' ? 'me' : 'family' };
  }
  bin(me, kind, docs) { const id = newId(); this.s.put('trash', { id, kind, docs, by: me.id, at: this.now() }); return { undo: id }; }

  // ---------- what one person sees ----------
  state(me) {
    const f = this.s.get('family', me.family), people = this.people(me.family), names = {};
    const know = id => { const p = this.s.get('person', id); if (p && p.family !== me.family) names[id] = { name: p.name, emoji: p.emoji, family: this.s.get('family', p.family)?.name }; };
    const lists = this.s.all('list').map(l => ({ l, role: this.role(l, me) })).filter(x => x.role).sort((a, b) => a.l.at - b.l.at).map(({ l, role }) => {
      const items = this.items(l.id).sort((a, b) => a.at - b.at);
      items.forEach(i => { know(i.by); know(i.doneBy); });
      if (l.family !== me.family) know(l.by);
      Object.keys(l.guests || {}).forEach(know);
      return { id: l.id, name: l.name, type: l.type, icon: l.icon, see: l.see, famRole: l.famRole, main: l.main, by: l.by, role, mine: l.family === me.family, from: l.family === me.family ? null : this.s.get('family', l.family)?.name,
        guests: role === 'own' ? l.guests : {}, shared: Object.keys(l.guests || {}).length > 0, link: role === 'own' ? l.link : null, items };
    });
    const cals = this.s.all('calendar', c => c.family === me.family && (c.by === me.id || c.show !== 'me'));
    return {
      me: { id: me.id, name: me.name, emoji: me.emoji, admin: me.admin, feed: me.feed, email: me.email || null, owner: this.owner(me) },
      ...(this.owner(me) && { families: this.s.all('family').sort((a, b) => a.at - b.at).map(x => ({ id: x.id, name: x.name, people: this.people(x.id).map(({ id, name, emoji, admin, joined, email }) => ({ id, name, emoji, admin, joined, email: email || null })) })), allowed: this.s.all('allowed').sort((a, b) => b.at - a.at).map(a => ({ email: a.id, started: !!this.byEmail(a.id) })) }),
      family: { id: f.id, name: f.name, tz: f.tz, ...(me.admin && { invite: this.now() - f.inviteAt < INVITE_DAYS * DAY ? f.invite : null }) },
      people: people.map(({ id, name, emoji, color, admin, joined, email }) => ({ id, name, emoji, color, admin, joined, ...(me.admin && { email: email || null }) })), names, lists,
      events: this.s.all('event', e => e.family === me.family && (e.see !== 'me' || e.by === me.id)),
      calendars: cals.map(c => ({ id: c.id, by: c.by, name: c.by === me.id || c.show === 'all' ? c.name : 'Calendar', show: c.show, ...(c.by === me.id && { error: c.error || null, checked: c.checked || null }),
        events: (c.events || []).map(e => (c.by === me.id || c.show === 'all' ? e : { id: e.id, date: e.date, end: e.end, from: e.from, to: e.to, title: 'Busy' })) })),
      meals: this.s.all('meal', m => m.family === me.family).sort((a, b) => a.date.localeCompare(b.date) || (a.slot === 'lunch' ? -1 : 1)),
      trips: this.s.all('trip', t => t.families.includes(me.family)).map(t => ({ id: t.id, name: t.name, from: t.from, to: t.to, ...this.hooks.tripInfo?.(t), families: t.families.map(x => this.s.get('family', x)?.name).filter(Boolean), code: t.code })).sort((a, b) => String(a.from || '9').localeCompare(String(b.from || '9'))),
    };
  }

  /** One request of a signed-in person. */
  handle(me, method, path, body) {
    const b = body && typeof body === 'object' ? body : {};
    for (const [m, re, fn] of ROUTES) { const hit = m === method && re.exec(path); if (hit) return fn.call(this, me, b, ...hit.slice(1)); }
    fail('Not found', 404);
  }
}

const ID = '([\\w-]{1,40})';
const route = (method, path, fn) => [method, new RegExp(`^${path.replaceAll(':id', ID)}$`), fn];
const ROUTES = [
  route('GET', '/state', function (me) { return this.state(me); }),
  route('PATCH', '/me', function (me, b) {
    const name = b.name === undefined ? me.name : str(b.name, 30);
    if (!name) fail('What is your name?');
    if (this.people(me.family).some(p => p.id !== me.id && p.name.toLowerCase() === name.toLowerCase())) fail(`${name} is already in this family`, 409);
    this.s.put('person', { ...me, name, emoji: str(b.emoji, 8) || me.emoji }); this.changed(me.family);
  }),
  route('GET', '/me/key', function (me) { return { key: me.key }; }),
  route('POST', '/me/renew', function (me) { const key = newKey(); this.s.put('person', { ...me, key, feed: newKey() }); return { key }; }), // signs out every other phone
  // the owner of the app: which other families may start
  route('POST', '/allowed', function (me, b) {
    if (!this.owner(me)) fail('Only the owner of the app can do that', 403);
    const id = this.freeEmail(b.email); if (!this.s.get('allowed', id)) this.s.put('allowed', { id, by: me.id, at: this.now() });
    return { mail: ['start', id, { by: me.name }] };
  }),
  route('POST', '/families', function (me, b) { // a new family with its admin; the link signs that person in
    this.ownerOnly(me);
    const email = b.email ? this.freeEmail(b.email) : null, { key } = this.signup({ name: b.admin, family: b.name, emoji: b.emoji, tz: this.s.get('family', me.family).tz, email, joined: false }), p = this.me(key);
    this.changed(me.family); return { id: p.family, person: p.id, key };
  }),
  route('PATCH', '/families/:id', function (me, b, id) { this.ownerOnly(me); const f = this.s.get('family', id), name = str(b.name, 40); if (!f) fail('This family is not there any more', 404); if (!name) fail('What is the family called?'); this.s.put('family', { ...f, name }); this.changed(id, me.family); }),
  route('DELETE', '/families/:id', function (me, b, id) {
    this.ownerOnly(me); if (id === me.family) fail('This is your own family'); if (!this.s.get('family', id)) fail('This family is not there any more', 404);
    const gone = new Set(this.people(id).map(p => p.id));
    for (const l of this.s.all('list')) { if (l.family === id) { this.items(l.id).forEach(i => this.s.del('item', i.id)); this.s.del('list', l.id); } else if (Object.keys(l.guests || {}).some(g => gone.has(g))) this.s.put('list', { ...l, guests: Object.fromEntries(Object.entries(l.guests).filter(([g]) => !gone.has(g))) }); }
    for (const kind of ['event', 'meal', 'calendar']) this.s.all(kind, d => d.family === id).forEach(d => this.s.del(kind, d.id));
    for (const t of this.s.all('trip', t => t.families.includes(id))) this.s.put('trip', { ...t, families: t.families.filter(x => x !== id) });
    gone.forEach(p => this.s.del('person', p)); this.s.del('family', id); this.changed(id, me.family);
  }),
  route('POST', '/families/:id/people', function (me, b, id) { this.ownerOnly(me); if (!this.s.get('family', id)) fail('This family is not there any more', 404); const p = this.addPerson(id, { name: b.name, emoji: b.emoji, admin: !!b.admin, joined: false }); this.changed(id, me.family); return { id: p.id, key: p.key }; }),
  route('PATCH', '/families/:id/people/:id', function (me, b, id, person) {
    this.ownerOnly(me); const p = this.member(id, person);
    if (b.admin === false && !this.people(id).some(x => x.admin && x.id !== person)) fail('Make somebody else admin first');
    this.s.put('person', { ...p, admin: !!b.admin }); this.changed(id, me.family);
  }),
  route('POST', '/families/:id/people/:id/link', function (me, b, id, person) { this.ownerOnly(me); const p = this.member(id, person); if (p.id === me.id) return { key: p.key }; const key = newKey(); this.s.put('person', { ...p, key }); this.changed(id); return { key }; }),
  route('POST', '/allowed/remove', function (me, b) { if (!this.owner(me)) fail('Only the owner of the app can do that', 403); this.s.del('allowed', String(b.email)); }),
  // family admin
  route('PATCH', '/family', function (me, b) { this.admin(me); const f = this.s.get('family', me.family), name = str(b.name, 40); if (!name) fail('What is your family called?'); this.s.put('family', { ...f, name }); this.changed(f.id); }),
  route('POST', '/family/invite', function (me) { this.admin(me); const f = this.s.get('family', me.family); const invite = newKey().slice(0, 24); this.s.put('family', { ...f, invite, inviteAt: this.now() }); this.changed(f.id); return { invite }; }),
  route('POST', '/people', function (me, b) { this.admin(me); const email = b.email ? this.freeEmail(b.email) : null, p = this.addPerson(me.family, { name: b.name, emoji: b.emoji, joined: false, email }); this.changed(me.family);
    return { id: p.id, ...(email && { mail: ['family', email, { by: me.name, family: this.s.get('family', me.family).name }] }) };
  }),
  route('POST', '/people/:id/mail', function (me, b, id) { // gives somebody an email to sign in with, or sends the invitation again
    this.admin(me); const p = this.s.get('person', id);
    if (!p || p.family !== me.family) fail('This person is not in your family', 404);
    if (p.email && b.email && mail(b.email) !== p.email) fail(`${p.name} can only change it on their own phone`, 403);
    const email = p.email || this.freeEmail(b.email); if (!p.email) { this.s.put('person', { ...p, email }); this.changed(me.family); }
    return { mail: ['family', email, { by: me.name, family: this.s.get('family', me.family).name }] };
  }),
  route('POST', '/people/:id/link', function (me, b, id) { // a fresh personal link; the old one stops working
    this.admin(me); const p = this.s.get('person', id);
    if (!p || p.family !== me.family) fail('This person is not in your family', 404);
    if (p.id === me.id) return { key: me.key };
    this.notOwner(me, p);
    const key = newKey(); this.s.put('person', { ...p, key }); return { key };
  }),
  route('PATCH', '/people/:id', function (me, b, id) {
    this.admin(me); const p = this.s.get('person', id);
    if (!p || p.family !== me.family) fail('This person is not in your family', 404);
    this.notOwner(me, p);
    if (p.id === me.id && b.admin === false && !this.people(me.family).some(x => x.admin && x.id !== me.id)) fail('Make somebody else admin first');
    this.s.put('person', { ...p, admin: b.admin === undefined ? p.admin : !!b.admin }); this.changed(me.family);
  }),
  route('DELETE', '/people/:id', function (me, b, id) {
    if (id !== me.id) this.admin(me);
    const p = this.s.get('person', id);
    if (!p || p.family !== me.family) fail('This person is not in your family', 404);
    this.notOwner(me, p);
    const others = this.people(me.family).filter(x => x.id !== id), heir = others.find(x => x.admin);
    if (!heir) fail(others.length ? 'Make somebody else admin first' : 'You are the only one in this family');
    for (const l of this.s.all('list')) {
      if (l.by === id && l.see === 'me') { this.items(l.id).forEach(i => this.s.del('item', i.id)); this.s.del('list', l.id); }
      else if (l.by === id || l.guests?.[id]) { const guests = { ...l.guests }; delete guests[id]; this.s.put('list', { ...l, guests, by: l.by === id ? heir.id : l.by }); }
    }
    for (const e of this.s.all('event', e => e.family === me.family)) {
      if (e.by === id && e.see === 'me') this.s.del('event', e.id);
      else if (e.who.includes(id)) { const who = e.who.filter(x => x !== id); who.length ? this.s.put('event', { ...e, who }) : this.s.del('event', e.id); } // it was only about them
    }
    for (const i of this.s.all('item', i => i.who === id)) this.s.put('item', { ...i, who: null });
    for (const m of this.s.all('meal', m => m.cook === id)) this.s.put('meal', { ...m, cook: null });
    for (const c of this.s.all('calendar', c => c.by === id)) this.s.del('calendar', c.id);
    this.s.del('person', id); this.changed(me.family);
  }),
  // calendar
  route('POST', '/events', function (me, b) { const e = this.s.put('event', { id: newId(), family: me.family, by: me.id, ...this.eventFrom(me, b) }); this.changed(me.family); return { id: e.id }; }),
  route('PATCH', '/events/:id', function (me, b, id) { const e = this.event(me, id); if (b.see === 'me' && e.by !== me.id) fail('Only the person who made it can hide it', 403); this.s.put('event', { ...e, ...this.eventFrom(me, b, e) }); this.changed(me.family); }),
  route('POST', '/events/:id/skip', function (me, b, id) { const e = this.event(me, id); if (!isDate(b.date)) fail('Which day?'); const skip = b.back ? e.skip.filter(d => d !== b.date) : [...new Set([...(e.skip || []), b.date])]; this.s.put('event', { ...e, skip }); this.changed(me.family); }),
  route('DELETE', '/events/:id', function (me, b, id) { const e = this.event(me, id); this.s.del('event', id); this.changed(me.family); return this.bin(me, 'event', [['event', e]]); }),
  // other calendars (Outlook, Google…) by their link
  route('POST', '/calendars', function (me, b) {
    const url = calendarUrl(b.url);
    if (this.s.all('calendar', c => c.by === me.id).length >= 5) fail('Five calendars per person are the limit');
    if (this.s.all('calendar', c => c.by === me.id && c.url === url).length) fail('This calendar is already connected', 409);
    const c = this.s.put('calendar', { id: newId(), family: me.family, by: me.id, name: str(b.name, 40) || 'Outlook', url, show: ['all', 'busy', 'me'].includes(b.show) ? b.show : 'busy', events: [] });
    return Promise.resolve(this.hooks.calRefresh?.(c)).then(() => { // a wrong link is not kept
      const now = this.s.get('calendar', c.id);
      if (now?.error) { this.s.del('calendar', c.id); fail(now.error); }
      this.changed(me.family); return { id: c.id, count: now?.events.length || 0 };
    });
  }),
  route('PATCH', '/calendars/:id', function (me, b, id) { const c = this.s.get('calendar', id); if (c?.by !== me.id) fail('This calendar is not yours', 404); this.s.put('calendar', { ...c, name: str(b.name, 40) || c.name, show: ['all', 'busy', 'me'].includes(b.show) ? b.show : c.show }); this.changed(me.family); }),
  route('POST', '/calendars/:id/refresh', function (me, b, id) { const c = this.s.get('calendar', id); if (c?.by !== me.id) fail('This calendar is not yours', 404); return Promise.resolve(this.hooks.calRefresh?.(c)).then(() => { this.changed(me.family); const e = this.s.get('calendar', id)?.error; if (e) fail(e); }); }),
  route('DELETE', '/calendars/:id', function (me, b, id) { const c = this.s.get('calendar', id); if (c?.by !== me.id) fail('This calendar is not yours', 404); this.s.del('calendar', id); this.changed(me.family); }),
  // meals
  route('POST', '/meals', function (me, b) { const m = this.s.put('meal', { id: newId(), family: me.family, by: me.id, ...this.mealFrom(me, b) }); this.syncMeal(me, m); this.changed(me.family); return { id: m.id }; }),
  route('PATCH', '/meals/:id', function (me, b, id) { const m = this.s.get('meal', id); if (m?.family !== me.family) fail('This meal is not there any more', 404); this.syncMeal(me, this.s.put('meal', { ...m, ...this.mealFrom(me, b, m) })); this.changed(me.family); }),
  route('DELETE', '/meals/:id', function (me, b, id) {
    const m = this.s.get('meal', id); if (m?.family !== me.family) fail('This meal is not there any more', 404);
    const gone = this.s.all('item', i => i.meal === id && !i.done); // what is already bought stays
    gone.forEach(i => this.s.del('item', i.id)); this.s.del('meal', id); this.changed(me.family);
    return this.bin(me, 'meal', [['meal', m], ...gone.map(i => ['item', i])]);
  }),
  // lists
  route('POST', '/lists', function (me, b) { const l = this.makeList(me, { name: b.name, type: b.type, see: b.see }); this.changed(me.family); return { id: l.id }; }),
  route('PATCH', '/lists/:id', function (me, b, id) {
    const l = this.list(me, id, 'own'), n = { ...l };
    if (b.name !== undefined) { n.name = str(b.name, 40); if (!n.name) fail('Give the list a name'); if (!l.main) n.icon = looks(n.name, l.type); }
    if (b.see !== undefined) { if (l.family !== me.family || (b.see === 'me' && l.main)) fail('The groceries belong to the whole family'); if (b.see === 'me' && l.by !== me.id) fail('Only the person who made it can hide it', 403); n.see = b.see === 'me' ? 'me' : 'family'; }
    if (b.famRole !== undefined) n.famRole = b.famRole === 'view' ? 'view' : 'edit';
    this.s.put('list', n); this.listTouch(l);
  }),
  route('DELETE', '/lists/:id', function (me, b, id) { const l = this.list(me, id, 'own'); if (l.main) fail('The groceries belong to the meals and stay'); const its = this.items(id); its.forEach(i => this.s.del('item', i.id)); this.s.del('list', id); this.listTouch(l); return this.bin(me, 'list', [['list', l], ...its.map(i => ['item', i])]); }),
  route('POST', '/lists/:id/guests', function (me, b, id) { // somebody of the family on a private list, or change what a guest may do
    const l = this.list(me, id, 'own'), p = this.s.get('person', b.person), guests = { ...l.guests };
    if (!p || (p.family !== me.family && !guests[p.id])) fail('This person is not in your family', 404);
    if (['view', 'edit'].includes(b.role)) guests[p.id] = b.role; else delete guests[p.id];
    this.s.put('list', { ...l, guests }); this.listTouch(l); this.changed(p.family);
  }),
  route('POST', '/lists/:id/link', function (me, b, id) { // a link for people outside the family; role null = off
    const l = this.list(me, id, 'own'), link = ['view', 'edit'].includes(b.role) ? { code: l.link?.role === b.role ? l.link.code : newKey().slice(0, 24), role: b.role } : null;
    this.s.put('list', { ...l, link }); this.listTouch(l); return { link };
  }),
  route('POST', '/lists/join', function (me, b) {
    const l = this.byCode('list', b.code);
    if (this.role(l, me)) return { id: l.id };
    this.s.put('list', { ...l, guests: { ...l.guests, [me.id]: l.link.role } }); this.listTouch(l); this.changed(me.family); return { id: l.id };
  }),
  route('POST', '/lists/:id/leave', function (me, b, id) { const l = this.list(me, id), guests = { ...l.guests }; if (!guests[me.id]) fail('This list belongs to your family'); delete guests[me.id]; this.s.put('list', { ...l, guests }); this.listTouch(l); this.changed(me.family); }),
  route('POST', '/lists/:id/items', function (me, b, id) {
    const l = this.list(me, id, 'edit'), add = (Array.isArray(b.items) ? b.items : [b]).slice(0, 50);
    if (this.items(id).length + add.length > 1000) fail('This list is full. Clear what is done first');
    const ids = add.map(i => this.addItem(me, id, { ...i, meal: null }).id); this.listTouch(l); return { ids };
  }),
  route('POST', '/lists/:id/clear', function (me, b, id) { const l = this.list(me, id, 'edit'), done = this.items(id).filter(i => i.done); done.forEach(i => this.s.del('item', i.id)); this.listTouch(l); return this.bin(me, 'items', done.map(i => ['item', i])); }),
  route('PATCH', '/items/:id', function (me, b, id) {
    const i = this.s.get('item', id); if (!i) fail('This is not on the list any more', 404);
    const l = this.list(me, i.list, 'edit'), n = { ...i };
    if (b.text !== undefined) { n.text = str(b.text, 120); if (!n.text) fail('What should go on the list?'); }
    if (b.qty !== undefined) n.qty = str(b.qty, 40);
    if (b.area !== undefined) n.area = str(b.area, 40);
    if (b.due !== undefined) n.due = isDate(b.due) ? b.due : null;
    if (b.who !== undefined) { const p = this.s.get('person', b.who); n.who = p && p.family === l.family ? p.id : null; }
    if (b.done !== undefined && !!b.done !== i.done) Object.assign(n, { done: !!b.done, doneBy: b.done ? me.id : null, doneAt: b.done ? this.now() : null });
    this.s.put('item', n); this.listTouch(l);
  }),
  route('DELETE', '/items/:id', function (me, b, id) { const i = this.s.get('item', id); if (!i) fail('This is not on the list any more', 404); const l = this.list(me, i.list, 'edit'); this.s.del('item', id); this.listTouch(l); return this.bin(me, 'item', [['item', i]]); }),
  route('POST', '/undo/:id', function (me, b, id) {
    const t = this.s.get('trash', id); if (t?.by !== me.id) fail('Too late to undo', 404);
    for (const [kind, doc] of t.docs) { if (kind === 'item' && !this.s.get('list', doc.list)) continue; this.s.put(kind, doc); if (kind === 'list') this.listTouch(doc); }
    this.s.del('trash', id); this.changed(me.family);
    for (const l of new Set(t.docs.filter(([k]) => k === 'item').map(([, d]) => d.list))) { const x = this.s.get('list', l); if (x) this.listTouch(x); }
  }),
  // trips: the trip planner itself does the rest
  route('POST', '/trips', function (me, b) {
    const name = str(b.name, 60); if (!name) fail('What is the trip called?');
    if (b.from && b.to && b.to < b.from) fail('It ends before it starts');
    const t = { id: newId(), name, from: isDate(b.from) ? b.from : null, to: isDate(b.to) ? b.to : isDate(b.from) ? b.from : null, families: [me.family], by: me.id, code: newKey().slice(0, 24), members: {} };
    const with_ = this.people(me.family).filter(p => p.id === me.id || !Array.isArray(b.who) || b.who.includes(p.id));
    this.hooks.tripCreate?.(t, me, with_, this.s.get('family', me.family)); this.s.put('trip', t); this.changed(me.family); return { id: t.id };
  }),
  route('POST', '/trips/join', function (me, b) {
    const t = this.byCode('trip', b.code);
    if (!t.families.includes(me.family)) { const n = { ...t, families: [...t.families, me.family], members: { ...t.members } }; this.hooks.tripJoin?.(n, this.people(me.family)); this.s.put('trip', n); this.changed(...n.families); }
    return { id: t.id };
  }),
  route('POST', '/trips/adopt', function (me, b) { // the trip this phone was already in, before there were families
    const t = this.hooks.tripAdopt?.(me, b.token, this.s.get('trip', '1')); if (!t) fail('That trip was not found', 404);
    this.s.put('trip', t); this.changed(...t.families); return { id: t.id };
  }),
  route('POST', '/trips/:id/open', function (me, b, id) { const t = { ...this.trip(me, id) }; t.members = { ...t.members }; const r = this.hooks.tripOpen(t, me, this.people(me.family)); this.s.put('trip', t); return r; }),
];

// only calendar services, so the server cannot be sent anywhere else
const CAL_HOSTS = /^(outlook\.(office365|office|live)\.com|calendar\.google\.com|p\d+-caldav\.icloud\.com|(www\.)?icloud\.com)$/;
export function calendarUrl(url) {
  let u; try { u = new URL(String(url || '').trim().replace(/^webcals?:/i, 'https:')); } catch { fail('Paste the whole ICS link from your calendar'); }
  if (u.protocol !== 'https:' || u.port || u.username || !CAL_HOSTS.test(u.hostname)) fail('This works with calendar links from Outlook, Microsoft 365, Google and iCloud');
  if (/^outlook\./.test(u.hostname) && /\.html$/i.test(u.pathname)) u.pathname = u.pathname.replace(/\.html$/i, '.ics'); // the other of the two links Outlook shows
  return u.href;
}
