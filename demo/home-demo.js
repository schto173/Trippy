// Preview of the family app without a server: the real rules (family.js) with a made-up family, kept in this browser.
import { Family, Store } from './family.js';
import { addDays, monday } from './cal.js';
import { Door } from './login.js';
import { checkActions, ONLY } from './homeai-check.js';

const KEEP = 'home-demo-4', mem = {};
const ls = { get: k => { try { return localStorage.getItem(k); } catch { return mem[k] ?? null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { mem[k] = v; } } };
const pad = n => String(n).padStart(2, '0'), t = new Date(), today = `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`, d = n => addDays(today, n);
let store;
const save = () => ls.set(KEEP, JSON.stringify(Object.fromEntries(Object.entries(store.kinds).map(([k, m]) => [k, [...m.values()]]))));
const outlook = () => [['Team meeting', 0, '09:30', '10:30', 'Room 4'], ['Client call', 1, '14:00', '15:00', 'Teams'], ['Workshop', 3, '09:00', '16:00', 'Trier'], ['Team meeting', 7, '09:30', '10:30', 'Room 4'], ['Review', 9, '11:00', '12:00', '']].map(([title, n, from, to, place], k) => ({ id: `d${k}`, title, date: d(n), end: null, from, to, place }));
const hooks = {
  tripOpen: () => ({ url: 'trip.html' }),
  calRefresh(c) { store.put('calendar', { ...c, events: outlook(), error: null, checked: Date.now() }); },
};
const app = () => new Family(store, hooks, undefined, ['lea@example.com']);
let door;
function seed() {
  store = new Store(); const f = app(), key = f.signup({ name: 'Lea', family: 'Family Berger', emoji: '🦊', tz: 'Europe/Berlin', email: 'lea@example.com' }).key; let me = f.me(key);
  const go = (path, b, who = me) => f.handle(store.get('person', who.id), 'POST', path, b), invite = f.state(me).family.invite;
  const paul = f.me(f.join(invite, { name: 'Paul', emoji: '🐻', email: 'paul@example.com' }).key); const mia = store.get('person', go('/people', { name: 'Mia', emoji: '🐰' }).id), max = store.get('person', go('/people', { name: 'Max', emoji: '🐸' }).id);
  const g = f.groceries(me).id, dm = go('/lists', { name: 'DM' }).id, ikea = go('/lists', { name: 'IKEA' }).id, camper = go('/lists', { name: 'Camper' }).id, ren = go('/lists', { name: 'House renovation', type: 'todo' }).id, gifts = go('/lists', { name: 'Gifts', see: 'me' }).id;
  go(`/lists/${g}/items`, { items: [{ text: 'Milk', qty: '2 l' }, { text: 'Bread' }, { text: 'Bananas' }, { text: 'Coffee' }] }); go(`/lists/${dm}/items`, { items: [{ text: 'Shampoo' }, { text: 'Washing powder' }, { text: 'Plasters' }] }); go(`/lists/${ikea}/items`, { items: [{ text: 'Shelf for Mia’s room' }, { text: 'Tea lights' }] }); go(`/lists/${camper}/items`, { items: [{ text: 'Gas bottle' }, { text: 'Water hose' }] });
  go(`/lists/${ren}/items`, { items: [{ text: 'Paint the hallway', area: 'Hallway', due: d(4), who: paul.id }, { text: 'Order new lamps', area: 'Hallway' }, { text: 'Call the electrician', area: 'Kitchen', due: d(0), who: me.id }, { text: 'Measure the worktop', area: 'Kitchen', due: d(-2) }, { text: 'Fix the tap', area: 'Bathroom' }] }); go(`/lists/${gifts}/items`, { items: [{ text: 'Headphones for Paul' }] });
  const milk = f.items(g)[1]; f.handle(paul, 'PATCH', `/items/${milk.id}`, { done: true });
  for (const e of [{ title: 'Dentist', date: d(0), from: '15:00', to: '15:45', who: [mia.id], place: 'Dr. Klein' }, { title: 'Football training', date: d(-6), from: '17:30', to: '19:00', who: [max.id], repeat: 'week' }, { title: 'Piano', date: d(-5), from: '16:00', to: '16:45', who: [mia.id], repeat: 'week' }, { title: 'Dinner with Anna & Ben', date: d(2), from: '19:00' }, { title: 'Paul in Hamburg', date: d(5), end: d(6), who: [paul.id] }, { title: 'Grandma’s birthday', date: d(10), repeat: 'year' }, { title: 'Bin day', date: d(1), repeat: '2weeks' }]) go('/events', e);
  go('/events', { title: 'Collect Paul’s present', date: d(3), from: '12:30', see: 'me' });
  const w = monday(today), n = i => (addDays(w, i) < today ? addDays(w, i) : addDays(w, i));
  go('/meals', { title: 'Lasagne', date: today, cook: paul.id, needs: [{ item: 'Minced beef', qty: '500 g' }, { item: 'Lasagne sheets', qty: '1 pack' }, { item: 'Tomato passata', qty: '700 ml' }, { item: 'Mozzarella', qty: '250 g' }, { item: 'Onions', qty: '2', have: true }] });
  for (const [i, title, needs] of [[1, 'Vegetable curry', ['Coconut milk', 'Cauliflower', 'Chickpeas']], [2, 'Pizza', ['Pizza dough', 'Salami']], [4, 'Pancakes', ['Eggs', 'Flour']]]) go('/meals', { title, date: d(i), cook: i % 2 ? me.id : null, needs: needs.map(item => ({ item, have: i > 3 })) });
  store.put('calendar', { id: 'demo-cal', family: me.family, by: paul.id, name: 'Work', url: 'x', show: 'busy', events: outlook().map(e => ({ ...e, id: `p${e.id}`, date: addDays(e.date, 1) })), error: null, checked: Date.now() });
  go('/allowed', { email: 'anna@example.com' }); go('/allowed', { email: 'the.webers@example.com' });
  // another family shares a list with us
  const other = f.me(f.signup({ name: 'Anna', family: 'Family Koch', emoji: '🦉', email: 'anna@example.com' }).key), party = go('/lists', { name: 'New Year’s party', type: 'shop' }, other).id; go(`/lists/${party}/items`, { items: [{ text: 'Raclette cheese', qty: '1 kg' }, { text: 'Fireworks' }, { text: 'Paper plates' }] }, other); go('/lists/join', { code: go(`/lists/${party}/link`, { role: 'edit' }, other).link.code });
  const trip = go('/trips', { name: 'Black Forest and Vosges', from: d(12), to: d(17) }).id; go('/trips/join', { code: store.get('trip', trip).code }, other);
  ls.set('home-demo-key', key); save();
}
try { const old = JSON.parse(ls.get(KEEP)); store = new Store(); for (const [k, docs] of Object.entries(old)) docs.forEach(x => store.load(k, x)); if (!app().me(ls.get('home-demo-key'))) throw 0; } catch { seed(); }

window.HOME_KEY = ls.get('home-demo-key');
/** Stands in for the AI: a few patterns, then the same gate as on the server. */
function pretend(text, st, at) {
  if (/\b(paid|owes?|costs?|euros?|€)\b/i.test(text) && st.trips[0]) return [{ type: 'trip', trip_id: st.trips[0].id, about: 'money' }];
  const s = text.toLowerCase().replace(/[.!?]+$/, ''), cap = x => x.trim().replace(/^./, c => c.toUpperCase()), days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const wd = days.findIndex(x => s.includes(x)), date = /tomorrow/.test(s) ? d(1) : wd >= 0 ? d(((wd - t.getDay() + 7) % 7) || 7) : d(0), tm = /\b(?:at )?(\d{1,2})(?::(\d\d))?\s*(am|pm)?\b/.exec(s.replace(/\d+ (l|kg|g)\b/g, '')), hour = tm && Number(tm[1]) % 24;
  const from = tm && (tm[3] || /\bat \d/.test(s) || tm[2]) ? `${pad(tm[3] === 'pm' && hour < 12 ? hour + 12 : !tm[3] && hour < 8 ? hour + 12 : hour)}:${tm[2] || '00'}` : null;
  if (/^(what|when|which|read|is there)/.test(s)) { const l = st.lists.find(x => s.includes(x.name.toLowerCase())); if (l) return [{ type: 'read', what: 'list', list_id: l.id }]; if (/week/.test(s)) return [{ type: 'read', what: 'week' }]; if (/eat|dinner|meal/.test(s)) return [{ type: 'read', what: 'meals' }]; if (/to do|todo/.test(s)) return [{ type: 'read', what: 'todos' }]; if (/today|tomorrow|day|plan|on\b/.test(s) && !/capital|weather|joke|president/.test(s)) return [{ type: 'read', what: 'day', date }]; return []; }
  if (/^(show|open)/.test(s)) return [{ type: 'show', tab: /list/.test(s) ? 'lists' : /meal/.test(s) ? 'meals' : /trip/.test(s) ? 'trips' : 'calendar', date }];
  const who = st.people.filter(p => new RegExp(`\\b${p.name.toLowerCase()}\\b`).test(s)).map(p => p.id), clean = x => cap(x.replace(/\b(on |this |next )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday|tomorrow|today)\b/gi, '').replace(/\b(at )?\d{1,2}(:\d\d)?\s*(am|pm)?\s*$/i, '').replace(/\b(at )\d{1,2}(:\d\d)?\s*(am|pm)?/i, '').replace(/\s+/g, ' '));
  const meal = /^(?:let'?s (?:eat|cook)|we eat|cook)\s+(.+)/i.exec(text); if (meal) return [{ type: 'add_meal', title: clean(meal[1]), date, day_said: /to(day|morrow|night)/.test(s) || wd >= 0 ? 'x' : '' }];
  const day_said = wd >= 0 || /to(day|morrow)/.test(s) ? 'x' : '', dish = /^add\s+(.+)/i.exec(text); if (dish && (at.tab === 'meals' || /\b(soup|pasta|pizza|curry|dish|lasagne|salad)\b/.test(s)) && at.tab !== 'lists') return [{ type: 'add_meal', title: /^this (dish|meal)$/.test(clean(dish[1]).toLowerCase()) ? '' : clean(dish[1]), date, day_said }];
  if (from || (wd >= 0 && !/^(add|buy)/.test(s))) return [{ type: 'add_event', title: clean(text.replace(/^add /i, '')), date, day_said, from, who }];
  const m = /^(?:add|buy|we need|get)\s+(.+?)(?:\s+(?:to|on)\s+(?:the\s+)?(.+))?$/i.exec(text.replace(/[.!?]+$/, '')); if (!m) return [];
  const list = (m[2] && st.lists.find(l => l.name.toLowerCase().includes(m[2].toLowerCase().replace(/ list$/, '').trim()))) || st.lists.find(l => l.main);
  return [{ type: 'add_items', list_id: list.id, items: m[1].split(/,| and /).map(cap) }];
}
const DISHES = [[/lasagn/i, 'Minced beef 500 g|Lasagne sheets 1 pack|Tomato passata 700 ml|Mozzarella 250 g|Onions 2'], [/carbonara/i, 'Spaghetti 500 g|Bacon 200 g|Eggs 4|Parmesan 100 g'], [/chili/i, 'Minced beef 500 g|Kidney beans 2 cans|Tomatoes 2 cans|Onions 2|Peppers 2'], [/raclette/i, 'Raclette cheese 800 g|Potatoes 1.5 kg|Cornichons 1 jar|Ham 200 g'], [/pancake|pfannkuchen/i, 'Flour 300 g|Eggs 4|Milk 600 ml']];
window.HOME_DEMO = async (method, path, body, key) => {
  const f = app(), fail = (m, status = 400) => { throw Object.assign(new Error(m), { status }); }; let r;
  await new Promise(ok => setTimeout(ok, path.startsWith('/ai/') ? 900 : 40));
  door ||= new Door(f); door.f = f; door.sent.clear(); // no mail here: the code is always 123456
  const fixed = (to, purpose = 'in') => { door.code(to, purpose); door.codes.get(`${purpose} ${to}`).code = '123456'; };
  if (path === '/signup') r = door.finish(body); else if (path === '/open') r = { ready: true };
  else if (path === '/login/code') { const { to } = door.ask(body); door.codes.get(`in ${to}`).code = '123456'; } else if (path === '/login') r = door.enter(body);
  else if (/^\/peek\//.test(path)) r = f.peek(...path.split('/').slice(2)); else if (/^\/join\//.test(path)) r = body.ticket ? door.finish(body, path.split('/')[2]) : f.join(path.split('/')[2], { name: body.name, emoji: body.emoji });
  else {
    const me = f.me(key); if (!me) fail('Please sign in again with your link', 401);
    if (path === '/ai/command') { const a = checkActions(pretend(body.text, f.state(me), body), f.state(me), { at: body, text: body.text }); r = a.length ? { actions: a } : { actions: [], no: ONLY }; }
    else if (path === '/ai/ingredients') { const x = DISHES.find(([re]) => re.test(body.dish)); r = { needs: (x ? x[1] : 'Potatoes 1 kg|Vegetables 500 g|Cream 200 ml').split('|').map(i => { const [, item, qty] = /^(\D+) (.+)$/.exec(i); return { item, qty }; }) }; }
    else if (path.startsWith('/ai/')) r = {};
    else if (path === '/me/email') fixed(f.freeEmail(body.email), `for ${me.id}`); else if (path === '/me/email/confirm') { door.check(body.email, body.code, `for ${me.id}`); store.put('person', { ...me, email: body.email }); }
    else { r = await f.handle(me, method, path, body); if (r?.mail) r = { ...r, sent: true }; }
    if (path === '/state') r = { ...r, ai: true, mail: true, voice: {} };
  }
  if (method !== 'GET') save();
  return r;
};
// the trip planner's own preview, on top of this one
window.HOME_TRIP = url => {
  const f = document.createElement('iframe'); f.src = url; f.title = 'Trip planner'; f.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:3000;background:#f3f5fa';
  document.body.append(f); addEventListener('message', function done(e) { if (e.data !== 'home' || e.source !== f.contentWindow) return; removeEventListener('message', done); f.remove(); });
};
