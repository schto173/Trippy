// In-browser fake backend for the design preview. Mirrors server.js routes with sample data
// and canned "AI" answers, so the UI can be tried without a server or GLM.
(() => {
  const KEY = 'trip-demo-v5';
  const P = {
    feldberg: [47.874, 8.004], titisee: [47.896, 8.145], hinterzarten: [47.903, 8.106], triberg: [48.131, 8.231],
    freiburg: [47.999, 7.842], schluchsee: [47.818, 8.172], 'gérardmer': [48.073, 6.878], gerardmer: [48.073, 6.878],
    'la bresse': [48.006, 6.876], hohneck: [48.039, 7.013], colmar: [48.079, 7.358], strasbourg: [48.573, 7.752],
    munster: [48.040, 7.135], 'ballon d\'alsace': [47.822, 6.840], ravennaschlucht: [47.926, 8.068], 'kaysersberg': [48.138, 7.263],
  };
  const D = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const now = new Date();
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = n => { const x = new Date(base); x.setDate(x.getDate() + n); return D(x.getFullYear(), x.getMonth() + 1, x.getDate()); };
  const stamp = minAgo => new Date(Date.now() - minAgo * 60000).toISOString().slice(0, 19).replace('T', ' ');

  function seed() {
    const st = {
      seq: 100, trip_name: 'Black Forest & Vosges',
      stays: [
        { id: 1, name: 'Black Forest Airbnb', address: 'Hinterzarten', lat: 47.903, lng: 8.106, start_date: day(5), end_date: day(8) },
        { id: 2, name: 'Vosges Airbnb', address: 'Gérardmer', lat: 48.073, lng: 6.878, start_date: day(8), end_date: day(12) },
      ],
      members: [
        { id: 1, name: 'Tom', emoji: '🦊', checkin_text: null, checkin_lat: null, checkin_lng: null, checkin_at: null },
        { id: 2, name: 'Lynn', emoji: '🦉', checkin_text: 'At the Airbnb with the dogs', checkin_lat: 47.903, checkin_lng: 8.106, checkin_at: stamp(25) },
        { id: 3, name: 'Max', emoji: '🐻', checkin_text: 'Getting groceries in Titisee', checkin_lat: 47.899, checkin_lng: 8.152, checkin_at: stamp(70) },
        { id: 4, name: 'Sarah', emoji: '🦌', checkin_text: null, checkin_lat: null, checkin_lng: null, checkin_at: null },
      ],
      ideas: [], votes: [], schedule: [], bring: [],
    };
    const idea = (by, o) => { const id = ++st.seq; st.ideas.push({ id, kind: 'activity', dogs: 'unknown', weather: 'any', archived: 0, created_by: by, description: '', url: null, duration: null, cost: null, ...o }); st.votes.push({ idea_id: id, member_id: by, value: 1, star: 0 }); return id; };
    const a = idea(1, { title: 'Sledging at Feldberg', description: 'Long natural sledge run near the summit, sledges for rent at the lift.', place: 'Feldberg, Germany', lat: 47.874, lng: 8.004, stay_id: 1, duration: '2-3 h', cost: '~10 €/person', dogs: 'yes', weather: 'snow' });
    const b = idea(2, { title: 'Lake Titisee winter walk', description: 'Flat 6 km loop around the lake with cafés on the way. Easy with the dogs.', place: 'Titisee, Germany', lat: 47.896, lng: 8.145, stay_id: 1, duration: '2 h', cost: 'free', dogs: 'yes' });
    const c = idea(3, { title: 'Triberg waterfalls', description: 'Germany\'s highest waterfalls, lit up in the evening. Cuckoo clock shops next door.', place: 'Triberg, Germany', lat: 48.131, lng: 8.231, stay_id: 1, duration: '1.5 h', cost: '8 €/person', dogs: 'yes' });
    const d = idea(4, { kind: 'restaurant', title: 'Ferme-auberge dinner', description: 'Munster cheese, tourte and blueberry tart in a mountain farm. Book ahead.', place: 'Hohneck, France', lat: 48.039, lng: 7.013, stay_id: 2, cost: '~30 €/person', dogs: 'unknown' });
    const e = idea(1, { title: 'Colmar Christmas market', description: 'Old town with canals, still decorated after Christmas. Busy, so go early.', place: 'Colmar, France', lat: 48.079, lng: 7.358, stay_id: 2, duration: 'half day', cost: 'free', dogs: 'yes', weather: 'dry' });
    const f = idea(4, { kind: 'food', title: 'Raclette night', description: 'Cook at home: raclette with potatoes, ham and pickles.', place: null, lat: null, lng: null, stay_id: null, cost: '~12 €/person' });
    const g = idea(2, { title: 'Snowshoe hike Hohneck', description: 'Guided snowshoe tour with view over the Alsace plain. Dogs not allowed on the tour.', place: 'Hohneck, France', lat: 48.039, lng: 7.013, stay_id: 2, duration: '3 h', cost: '25 €/person', dogs: 'no', weather: 'snow' });
    const v = (i, m, val, star = 0) => { const x = st.votes.find(y => y.idea_id === i && y.member_id === m); x ? Object.assign(x, { value: val, star }) : st.votes.push({ idea_id: i, member_id: m, value: val, star }); };
    v(b, 3, 1); v(b, 4, 1, 1); v(a, 2, 1, 1); v(a, 3, 1); v(c, 1, 1); v(d, 1, 1, 1); v(d, 2, 1); v(e, 3, -1); v(f, 2, 1); v(f, 3, 1);
    const s = (o) => st.schedule.push({ id: ++st.seq, idea_id: null, note: null, cook_id: null, participants: [], ...o });
    s({ date: day(5), slot: 'afternoon', kind: 'travel', title: 'Drive to Hinterzarten', note: 'Key box code in the group chat' });
    s({ date: day(5), slot: 'evening', kind: 'meal', title: 'Cook: pasta (easy first night)', cook_id: 2 });
    s({ date: day(6), slot: 'morning', kind: 'activity', title: 'Lake Titisee winter walk', idea_id: b, participants: [] });
    s({ date: day(6), slot: 'afternoon', kind: 'downtime', title: 'Sauna & nap' });
    s({ date: day(6), slot: 'evening', kind: 'meal', title: 'Cook: Raclette night', idea_id: f, cook_id: 1 });
    s({ date: day(7), slot: 'afternoon', kind: 'activity', title: 'Sledging at Feldberg', idea_id: a, note: 'Leave 13:00, bring dog towels' });
    const bring = (item, qty, category, assignee_id, done = 0, note = null, idea_id = null) => st.bring.push({ id: ++st.seq, item, qty, category, assignee_id, done, note, idea_id });
    bring('Raclette machine', null, 'gear', 1, 0, null, f); bring('Raclette cheese', '1 kg', 'food', 1, 0, null, f); bring('Small potatoes', '1.5 kg', 'food', 4, 1, null, f); bring('Cornichons', '1 jar', 'food', null, 0, null, f);
    bring('Sledges', '2', 'gear', 3, 0, null, a); bring('Waterproof gloves', 'everyone', 'gear', null, 0, null, a); bring('Thermos with tea', null, 'gear', null, 0, null, a);
    bring('Dog leashes & poop bags', null, 'dogs', 2, 1, null, b); bring('Snacks for the walk', null, 'food', null, 0, null, b);
    bring('Snowshoes (or rent there)', '4 pairs', 'gear', null, 0, null, g); bring('Gaiters', null, 'gear', null, 0, null, g); bring('Board games', null, 'gear', 4, 1);
    bring('Dog food (5 days)', null, 'dogs', 2); bring('Dog towels', '4', 'dogs', 2, 1);
    bring('Wine', '6 bottles', 'food', null); bring('Snow chains', null, 'gear', 3); bring('Coffee & tea', null, 'food', null); bring('Bluetooth speaker', null, 'gear', 1, 1);
    return st;
  }

  let st;
  try { st = JSON.parse(localStorage.getItem(KEY)); } catch { st = null; }
  if (!st) st = seed();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} };
  const err = (msg, status = 400) => Object.assign(new Error(msg), { status });
  const find = (arr, id) => arr.find(x => x.id === id) || (() => { throw err('not found', 404); })();
  const clean = o => { const r = {}; for (const [k, v] of Object.entries(o || {})) r[k] = v === '' ? null : v; return r; };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const geo = q => { const k = Object.keys(P).find(n => String(q || '').toLowerCase().includes(n)); return k ? { lat: P[k][0], lng: P[k][1] } : null; };

  function state() {
    const ideas = st.ideas.map(i => {
      const vs = st.votes.filter(v => v.idea_id === i.id && (v.value || v.star));
      return { ...i, score: vs.reduce((s, v) => s + v.value + 2 * v.star, 0), votes: vs.map(({ member_id, value, star }) => ({ member_id, value, star })) };
    }).sort((a, b) => a.archived - b.archived || b.score - a.score || b.id - a.id);
    return {
      trip_name: st.trip_name, stays: [...st.stays].sort((a, b) => String(a.start_date).localeCompare(String(b.start_date))),
      members: st.members, ideas, schedule: [...st.schedule].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id),
      bring: [...st.bring].sort((a, b) => a.done - b.done || a.category.localeCompare(b.category) || a.id - b.id),
      me: 1, ai: true, weather: fakeWeather(), ai_tips: [],
    };
  }

  // Sample weather, fixed per trip day so tips are reproducible: day 3 afternoon rains (sledging planned), day 2 afternoon sunny.
  function fakeWeather() {
    const pattern = [
      { day: 'cloud', morning: 'cloud', afternoon: 'cloud', evening: 'snow' },
      { day: 'sun', morning: 'sun', afternoon: 'sun', evening: 'cloud' },
      { day: 'rain', morning: 'cloud', afternoon: 'rain', evening: 'rain' },
      { day: 'snow', morning: 'snow', afternoon: 'snow', evening: 'cloud' },
      { day: 'sun', morning: 'sun', afternoon: 'sun', evening: 'sun' },
      { day: 'cloud', morning: 'cloud', afternoon: 'rain', evening: 'cloud' },
      { day: 'snow', morning: 'snow', afternoon: 'cloud', evening: 'cloud' },
      { day: 'sun', morning: 'cloud', afternoon: 'sun', evening: 'sun' },
    ];
    const out = {};
    for (let n = 0; n < 8; n++) out[day(5 + n)] = pattern[n];
    return out;
  }

  // ---- fake AI ----
  const title = t => t.replace(/https?:\/\/\S+/g, '').replace(/[?!.]+$/, '').trim().replace(/^./, c => c.toUpperCase()).slice(0, 60);
  function fakeIdea({ text = '' }) {
    const url = text.match(/https?:\/\/\S+/)?.[0] || null;
    const t = text.toLowerCase();
    const kind = /restaurant|eat|dinner|lunch|auberge|café|cafe|essen|manger/.test(t) ? 'restaurant' : /cook|recipe|kochen|buy/.test(t) ? 'food' : 'activity';
    const g = geo(t) || (url && geo(url));
    const near = g ? (g.lng < 7.5 ? 2 : 1) : null;
    const place = Object.keys(P).find(n => t.includes(n) || (url || '').toLowerCase().includes(n));
    return {
      kind, title: title(text) || (place ? `Visit ${place[0].toUpperCase() + place.slice(1)}` : 'New idea from link'),
      description: url ? 'Summary of the linked page would appear here (preview uses sample AI).' : 'Tidied up from your note (preview uses sample AI).',
      url, place: place ? `${place[0].toUpperCase() + place.slice(1)}` : null, lat: g?.lat ?? null, lng: g?.lng ?? null, stay_id: near,
      duration: /walk|hike|sled|ski/.test(t) ? '2-3 h' : null, cost: null,
      dogs: /no dogs|dogs not/.test(t) ? 'no' : /dog|hund|chien/.test(t) ? 'yes' : 'unknown',
      weather: /sled|ski|snow/.test(t) ? 'snow' : 'any',
      needs: fakeNeeds(t, kind),
    };
  }
  function fakeNeeds(t, kind) {
    for (const [re, list] of NEEDS) if (re.test(t)) return list.map(([item, qty, category]) => ({ item, qty, category }));
    return kind === 'restaurant' ? [] : [{ item: 'Warm layers', qty: null, category: 'gear' }];
  }
  const RECIPES = {
    raclette: [['Raclette cheese', '1 kg'], ['Small potatoes', '1.5 kg'], ['Ham & salami', '400 g'], ['Cornichons', '1 jar'], ['Pearl onions', '1 jar'], ['White wine', '2 bottles']],
    fondue: [['Gruyère', '400 g'], ['Vacherin', '400 g'], ['Dry white wine', '1 bottle'], ['Baguettes', '3'], ['Kirsch', 'small bottle'], ['Garlic', '1 bulb']],
    chili: [['Minced beef', '800 g'], ['Kidney beans', '2 cans'], ['Chopped tomatoes', '2 cans'], ['Onions', '3'], ['Peppers', '2'], ['Rice', '500 g'], ['Sour cream', '1 tub']],
    tarte: [['Flammkuchen dough', '3'], ['Crème fraîche', '400 g'], ['Lardons', '300 g'], ['Onions', '3']],
  };
  function fakeShopping({ dish = '' }) {
    const k = Object.keys(RECIPES).find(r => dish.toLowerCase().includes(r));
    return (RECIPES[k] || [['Pasta', '800 g'], ['Passata', '2 jars'], ['Parmesan', '200 g'], ['Onions', '2'], ['Salad', '1 head']]).map(([item, qty]) => ({ item, qty }));
  }
  function fakeBring({ text = '' }) {
    const out = [];
    let who = null;
    for (let part of text.split(/,|;|\n|\band\b|\bund\b|\bet\b/i)) {
      part = part.trim();
      if (!part) continue;
      const m = st.members.find(x => new RegExp(`^${x.name}\\b`, 'i').test(part));
      if (m) { who = m.id; part = part.replace(new RegExp(`^${m.name}\\s*(brings|bringt|apporte|has|:)?\\s*(the\\s)?`, 'i'), ''); }
      part = part.replace(/^(the|some|a)\s+/i, '').trim();
      if (!part) continue;
      const c = /dog|hund|chien/i.test(part) ? 'dogs' : /cheese|wine|beer|food|bread|coffee|käse|wein|pasta|chocolate|snack/i.test(part) ? 'food' : /sled|ski|chain|game|towel|speaker|boots|machine/i.test(part) ? 'gear' : 'other';
      out.push({ item: part[0].toUpperCase() + part.slice(1), qty: null, category: c, assignee_id: who });
    }
    return out;
  }
  function fakePlan({ date }) {
    const s = state();
    const stay = s.stays.find(x => date >= x.start_date && date < x.end_date);
    const taken = new Set(s.schedule.filter(x => x.date === date).map(x => x.slot));
    const used = new Set(s.schedule.map(x => x.idea_id));
    const pool = s.ideas.filter(i => !i.archived && !used.has(i.id) && (!stay || !i.stay_id || i.stay_id === stay.id));
    const acts = pool.filter(i => i.kind === 'activity'), eats = pool.filter(i => i.kind !== 'activity');
    const out = [];
    const add = (slot, o) => { if (!taken.has(slot)) out.push({ date, slot, note: null, idea_id: null, ...o }); };
    if (acts[0]) add('morning', { kind: 'activity', title: acts[0].title, idea_id: acts[0].id, note: 'Top voted for this stay' });
    if (acts[1]) add('afternoon', { kind: 'activity', title: acts[1].title, idea_id: acts[1].id });
    else add('afternoon', { kind: 'downtime', title: 'Free time: nap, books, dog walk' });
    add('evening', eats[0] ? { kind: 'meal', title: eats[0].kind === 'restaurant' ? eats[0].title : `Cook: ${eats[0].title}`, idea_id: eats[0].id } : { kind: 'meal', title: 'Cook: chili, then board games' });
    return out;
  }

  function fakeBrainstorm({ text = '' }) {
    const parts = text.split(/(?:[.!?\n]+|\b(?:and then|and also|also|maybe|oh and|und|et puis)\b)/i).map(x => x && x.trim()).filter(x => x && x.length > 3);
    return parts.slice(0, 6).map(p => fakeIdea({ text: p }));
  }
  const NEEDS = [
    [/sled|rodel|luge/i, [['Sledges', '2', 'gear'], ['Waterproof gloves', 'everyone', 'gear'], ['Dog towels', '4', 'dogs']]],
    [/walk|hike|lake|wander/i, [['Thermos with tea', '2', 'gear'], ['Dog leashes & poop bags', null, 'dogs'], ['Head torch', '1', 'gear']]],
    [/snowshoe|ski/i, [['Ski goggles / sunglasses', null, 'gear'], ['Snacks for the trail', null, 'food']]],
    [/raclette/i, [['Raclette cheese', '1 kg', 'food'], ['Small potatoes', '1.5 kg', 'food'], ['Ham & salami', '400 g', 'food'], ['Cornichons', '1 jar', 'food']]],
    [/pasta/i, [['Pasta', '800 g', 'food'], ['Passata', '2 jars', 'food'], ['Parmesan', '200 g', 'food']]],
    [/fondue/i, [['Gruyère & Vacherin', '800 g', 'food'], ['Baguettes', '3', 'food']]],
    [/drive|travel/i, [['Snow chains', null, 'gear'], ['Dog car blanket', null, 'dogs']]],
  ];
  function fakeBringFromPlan() {
    const have = new Set(st.bring.map(b => b.item.toLowerCase()));
    const out = [];
    for (const s of st.schedule) for (const [re, list] of NEEDS) if (re.test(s.title)) for (const [item, qty, category] of list) {
      if (have.has(item.toLowerCase())) continue;
      have.add(item.toLowerCase());
      out.push({ item, qty, category, assignee_id: null, note: `for ${s.title}` });
    }
    return out;
  }

  // Rough stand-in for the real AI command interpreter (preview only).
  function fakeCommand({ text = '', day: viewDay }) {
    const t = text.toLowerCase().replace(/[.!?]/g, '');
    const words = q => q.split(/\s+/).filter(w => w.length > 3);
    const match = (list, key) => list.map(x => [x, words(t).filter(w => x[key].toLowerCase().includes(w)).length]).filter(([, n]) => n).sort((a, b) => b[1] - a[1])[0]?.[0];
    const days = []; for (let n = 5; n <= 12; n++) days.push(day(n));
    const names = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const when = () => {
      let d = null;
      if (/tomorrow|morgen|demain/.test(t)) d = day(Math.max(5, days.indexOf(viewDay) + 6));
      for (const [k, n] of names.entries()) if (t.includes(n)) d = days.find(x => new Date(x + 'T12:00').getDay() === k);
      const slot = /morning/.test(t) ? 'morning' : /evening|night|dinner/.test(t) ? 'evening' : /afternoon/.test(t) ? 'afternoon' : null;
      return { date: d, slot };
    };
    const me = 1;
    if (/^(new idea|idea|add idea)\b/.test(t)) { const title = text.replace(/^(new idea|add idea|idea)\s*:?\s*/i, ''); return { say: `I'll add the idea “${title}”.`, actions: [{ type: 'add_idea', title, kind: /evening|dinner|fondue|eat/.test(t) ? 'food' : 'activity', confirm: true }] }; }
    if (/(what|which).*(bring|have to)/.test(t)) return { say: '', actions: [{ type: 'read', what: 'bring', confirm: false }] };
    if (/(read|top).*(idea)|which ideas/.test(t)) return { say: '', actions: [{ type: 'read', what: 'ideas', confirm: false }] };
    if (/still free|what is free/.test(t)) return { say: '', actions: [{ type: 'read', what: 'day', confirm: false }] };
    if (/packed|bought|got the|have the/.test(t)) { const b = match(st.bring, 'item'); if (b) return { say: `Ticked off ${b.item}.`, actions: [{ type: 'done', bring_id: b.id, confirm: false }] }; }
    if (/bring|take care of|i'?ll get|add .* i bring/.test(t)) {
      const b = !/^add/.test(t) && match(st.bring.filter(x => x.assignee_id !== me), 'item');
      if (b) return { say: `Great, you bring ${b.item}.`, actions: [{ type: 'claim', bring_id: b.id, confirm: false }] };
      const item = text.replace(/^(add|i'?ll bring|i bring)\s*(the\s)?/i, '').replace(/,?\s*i bring (it|them)\s*$/i, '').trim();
      return { say: `I'll add ${item}, and you bring it.`, actions: [{ type: 'add_bring', item: item[0].toUpperCase() + item.slice(1), mine: true, confirm: false }] };
    }
    if (/(don'?t|do not|not) like|dislike|no to/.test(t)) { const i = match(st.ideas, 'title'); if (i) return { say: `Thumbs down for ${i.title}.`, actions: [{ type: 'vote', idea_id: i.id, value: -1, confirm: false }] }; }
    if (/like|love|yes to|vote for/.test(t)) { const i = match(st.ideas, 'title'); if (i) return { say: `Thumbs up for ${i.title}.`, actions: [{ type: 'vote', idea_id: i.id, value: 1, confirm: false }] }; }
    if (/^move|swap|put .* (on|to)/.test(t)) {
      const x = match(st.schedule, 'title') || (/this/.test(t) && st.schedule.find(y => y.date === viewDay));
      const w = when();
      if (x && (w.date || w.slot)) return { say: `I'll move ${x.title} to ${w.date ? new Date(w.date + 'T12:00').toLocaleDateString('en-GB', { weekday: 'long' }) : 'the same day'}${w.slot ? ` ${w.slot}` : ''}.`, actions: [{ type: 'move', schedule_id: x.id, ...w, confirm: true }] };
    }
    if (/^plan|^schedule|^fill/.test(t)) {
      const w = when(); const date = w.date || viewDay; const slot = w.slot || 'afternoon';
      const used = new Set(st.schedule.map(x => x.idea_id));
      const i = match(st.ideas, 'title') || state().ideas.find(y => !used.has(y.id) && y.kind === 'activity');
      if (i) return { say: `I'll plan ${i.title} on ${new Date(date + 'T12:00').toLocaleDateString('en-GB', { weekday: 'long' })} ${slot}.`, actions: [{ type: 'plan', date, slot, idea_id: i.id, title: i.title, confirm: true }] };
    }
    if (/remove|delete|cancel/.test(t)) { const x = match(st.schedule, 'title'); if (x) return { say: `I'll remove ${x.title} from the plan.`, actions: [{ type: 'remove', schedule_id: x.id, confirm: true }] }; }
    return { say: "Sorry, I didn't get that. In the preview I only understand simple commands, like the suggestions.", actions: [] };
  }

  const routes = [
    ['GET', /^\/api\/state$/, () => state()],
    ['PATCH', /^\/api\/trip$/, (b) => { st.trip_name = b.trip_name; }],
    ['POST', /^\/api\/stays$/, (b) => { const id = ++st.seq; st.stays.push({ id, name: 'New stay', address: null, lat: null, lng: null, start_date: null, end_date: null, ...clean(b) }); return { id }; }],
    ['PATCH', /^\/api\/stays\/(\d+)$/, (b, id) => { Object.assign(find(st.stays, id), clean(b)); }],
    ['DELETE', /^\/api\/stays\/(\d+)$/, (b, id) => { st.stays = st.stays.filter(x => x.id !== id); }],
    ['POST', /^\/api\/geocode$/, (b) => geo(b.q) || { error: 'not found' }],
    ['POST', /^\/api\/ideas$/, (b) => {
      if (!b.title) throw err('title required');
      const id = ++st.seq; st.ideas.push({ id, kind: 'activity', dogs: 'unknown', weather: 'any', archived: 0, created_by: 1, ...clean(b) });
      st.votes.push({ idea_id: id, member_id: 1, value: 1, star: 0 });
      for (const n of b.needs || []) if (n?.item) st.bring.push({ id: ++st.seq, item: n.item, qty: n.qty || null, category: n.category || 'other', assignee_id: null, done: 0, note: null, idea_id: id });
      return { id };
    }],
    ['PATCH', /^\/api\/ideas\/(\d+)$/, (b, id) => { const { votes, score, ...rest } = clean(b); Object.assign(find(st.ideas, id), rest); }],
    ['DELETE', /^\/api\/ideas\/(\d+)$/, (b, id) => { st.bring = st.bring.filter(x => !(x.idea_id === id && x.assignee_id == null)); st.bring.forEach(x => { if (x.idea_id === id) x.idea_id = null; }); st.ideas = st.ideas.filter(x => x.id !== id); st.votes = st.votes.filter(v => v.idea_id !== id); st.schedule.forEach(x => { if (x.idea_id === id) x.idea_id = null; }); }],
    ['POST', /^\/api\/ideas\/(\d+)\/vote$/, (b, id) => {
      const v = st.votes.find(x => x.idea_id === id && x.member_id === 1);
      const value = Math.max(-1, Math.min(1, Number(b.value) || 0));
      v ? v.value = value : st.votes.push({ idea_id: id, member_id: 1, value, star: 0 });
    }],
    ['POST', /^\/api\/ideas\/(\d+)\/star$/, (b, id) => {
      const i = find(st.ideas, id);
      const had = st.votes.find(x => x.idea_id === id && x.member_id === 1)?.star;
      st.votes.forEach(v => { if (v.member_id === 1 && st.ideas.find(x => x.id === v.idea_id)?.stay_id === i.stay_id) v.star = 0; });
      if (!had) { const v = st.votes.find(x => x.idea_id === id && x.member_id === 1); v ? v.star = 1 : st.votes.push({ idea_id: id, member_id: 1, value: 0, star: 1 }); }
    }],
    ['POST', /^\/api\/ideas\/(\d+)\/archive$/, (b, id) => { find(st.ideas, id).archived = b.archived === false ? 0 : 1; }],
    ['POST', /^\/api\/schedule$/, (b) => { if (!b.title) throw err('title required'); const id = ++st.seq; st.schedule.push({ id, idea_id: null, note: null, cook_id: null, participants: [], ...clean(b) }); return { id }; }],
    ['PATCH', /^\/api\/schedule\/(\d+)$/, (b, id) => { Object.assign(find(st.schedule, id), clean(b)); }],
    ['DELETE', /^\/api\/schedule\/(\d+)$/, (b, id) => { st.schedule = st.schedule.filter(x => x.id !== id); }],
    ['POST', /^\/api\/bring$/, (b) => ({ ids: (Array.isArray(b.items) ? b.items : [b]).map(i => { const id = ++st.seq; st.bring.push({ id, qty: null, category: 'other', assignee_id: null, done: 0, note: null, idea_id: null, ...clean(i), done: i.done ? 1 : 0 }); return id; }) })],
    ['POST', /^\/api\/bring\/(\d+)\/claim$/, (b, id) => {
      const x = find(st.bring, id);
      if (x.assignee_id != null && x.assignee_id !== 1) throw err(`${find(st.members, x.assignee_id).name} already brings ${x.item}`, 409);
      x.assignee_id = 1;
    }],
    ['POST', /^\/api\/ai\/needs\/(\d+)$/, async (b, id) => {
      await wait(800);
      const i = find(st.ideas, id);
      const have = new Set(st.bring.filter(x => x.idea_id === id).map(x => x.item.toLowerCase()));
      return { needs: fakeNeeds(`${i.title} ${i.description}`.toLowerCase(), i.kind).filter(n => !have.has(n.item.toLowerCase())) };
    }],
    ['PATCH', /^\/api\/bring\/(\d+)$/, (b, id) => { const x = clean(b); if ('done' in x) x.done = x.done ? 1 : 0; Object.assign(find(st.bring, id), x); }],
    ['DELETE', /^\/api\/bring\/(\d+)$/, (b, id) => { st.bring = st.bring.filter(x => x.id !== id); }],
    ['POST', /^\/api\/checkin$/, (b) => { Object.assign(find(st.members, 1), { checkin_text: b.text || null, checkin_lat: b.lat ?? 47.903, checkin_lng: b.lng ?? 8.106, checkin_at: stamp(0) }); }],
    ['POST', /^\/api\/ai\/idea$/, async (b) => { await wait(900); return fakeIdea(b); }],
    ['POST', /^\/api\/ai\/brainstorm$/, async (b) => { await wait(1100); return { ideas: fakeBrainstorm(b) }; }],
    ['POST', /^\/api\/ai\/bring-from-plan$/, async () => { await wait(1000); return { items: fakeBringFromPlan() }; }],
    ['POST', /^\/api\/ai\/command$/, async (b) => { await wait(600); return fakeCommand(b); }],
    ['POST', /^\/api\/ai\/shopping$/, async (b) => { await wait(800); return { items: fakeShopping(b) }; }],
    ['POST', /^\/api\/ai\/bring$/, async (b) => { await wait(700); return { items: fakeBring(b) }; }],
    ['POST', /^\/api\/ai\/plan$/, async (b) => { await wait(1000); return { items: fakePlan(b) }; }],
  ];

  // Answers are deep copies, like JSON over the network: the app must never hold live references to demo state.
  const copy = x => JSON.parse(JSON.stringify(x));
  window.DEMO_API = async (method, path, body) => {
    if (path === '/api/join') return copy({ token: 'demo', member: st.members[0] });
    for (const [m, re, fn] of routes) {
      const hit = method === m && path.match(re);
      if (hit) { const r = await fn(body || {}, hit[1] && Number(hit[1])); save(); return copy(r ?? { ok: true }); }
    }
    throw err(`No demo route for ${method} ${path}`, 404);
  };
  window.DEMO_RESET = () => { st = seed(); save(); };
  // Simulated friends: every ~25 s someone else takes an open item or votes, like a real group would.
  setInterval(() => {
    const open = st.bring.filter(b => b.assignee_id == null);
    const who = st.members[1 + Math.floor(Math.random() * 3)];
    if (open.length && Math.random() < 0.6) {
      const b = open[Math.floor(Math.random() * open.length)];
      b.assignee_id = who.id;
      window.DEMO_NOTICE?.(`${who.emoji} ${who.name} will bring ${b.item}`);
    } else {
      const i = st.ideas[Math.floor(Math.random() * st.ideas.length)];
      if (!i) return;
      const v = st.votes.find(x => x.idea_id === i.id && x.member_id === who.id);
      v ? (v.value = 1) : st.votes.push({ idea_id: i.id, member_id: who.id, value: 1, star: 0 });
      window.DEMO_NOTICE?.(`${who.emoji} ${who.name} likes ${i.title}`);
    }
    save();
    window.DEMO_CHANGED?.();
  }, 25000);
  try { localStorage.setItem('token', 'demo'); } catch {}
})();
