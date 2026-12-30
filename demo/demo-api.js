// In-browser fake backend for the design preview. Mirrors server.js routes with sample data
// and canned "AI" answers, so the UI can be tried without a server or GLM.
(() => {
  const KEY = 'trip-demo-v101';
  let whoIs = () => null; import('./names.js').then(m => { whoIs = m.whoIs; });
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
      trip: { group_size: 4, dogs: '2 dogs', notes: 'We love hiking and cosy evenings; one vegetarian.', setup_done: true },
      stays: [
        { id: 1, name: 'Black Forest Airbnb', address: 'Hinterzarten', lat: 47.903, lng: 8.106, start_date: day(5), end_date: day(8) },
        { id: 2, name: 'Vosges Airbnb', address: 'Gérardmer', lat: 48.073, lng: 6.878, start_date: day(8), end_date: day(12) },
      ],
      members: [
        { id: 1, name: 'Alex', emoji: '🦊', checkin_text: null, checkin_lat: null, checkin_lng: null, checkin_at: null },
        { id: 2, name: 'Sam', emoji: '🦉', checkin_text: 'At the Airbnb with the dogs', checkin_lat: 47.903, checkin_lng: 8.106, checkin_at: stamp(25) },
        { id: 3, name: 'Jo', emoji: '🐻', checkin_text: 'Getting groceries in Titisee', checkin_lat: 47.899, checkin_lng: 8.152, checkin_at: stamp(70) },
        { id: 4, name: 'Kim', emoji: '🦌', checkin_text: null, checkin_lat: null, checkin_lng: null, checkin_at: null },
      ],
      ideas: [], votes: [], schedule: [], bring: [],
    };
    const idea = (by, o) => { const id = ++st.seq; st.ideas.push({ id, kind: 'activity', dogs: 'unknown', weather: 'any', archived: 0, created_by: by, description: '', url: null, duration: null, cost: null, ...o }); st.votes.push({ idea_id: id, member_id: by, value: 1, star: 0 }); return id; };
    const a = idea(1, { title: 'Sledging at Feldberg', description: 'Long natural sledge run near the summit, sledges for rent at the lift.', place: 'Feldberg, Germany', lat: 47.874, lng: 8.004, stay_id: 1, duration: '2-3 h', cost: '~10 €/person', dogs: 'yes', weather: 'snow' });
    const b = idea(2, { title: 'Lake Titisee winter walk', description: 'Flat 6 km loop around the lake with cafés on the way. Easy with the dogs.', place: 'Titisee, Germany', lat: 47.896, lng: 8.145, stay_id: 1, duration: '2 h', cost: 'free', dogs: 'yes' });
    const c = idea(3, { title: 'Triberg waterfalls', description: 'Germany\'s highest waterfalls, lit up in the evening. Cuckoo clock shops next door.', place: 'Triberg, Germany', lat: 48.131, lng: 8.231, stay_id: 1, duration: '1.5 h', cost: '8 €/person', dogs: 'yes' });
    const d = idea(4, { kind: 'restaurant', title: 'Ferme-auberge dinner', description: 'Munster cheese, tourte and blueberry tart in a mountain farm. Book ahead.', place: 'Hohneck, France', lat: 48.039, lng: 7.013, stay_id: 2, cost: '~30 €/person', dogs: 'unknown' });
    const e = idea(1, { title: 'Colmar Christmas market', description: 'Old town with canals, still decorated after Christmas. Busy, so go early.', place: 'Colmar, France', lat: 48.079, lng: 7.358, stay_id: 2, duration: 'half day', cost: 'free', dogs: 'yes', weather: 'dry' });
    const f = idea(4, { kind: 'food', title: 'Raclette night', description: 'Melted cheese over potatoes, everyone at the table for hours.', details: 'Serves 4 · about 30 min\n1. Boil the small potatoes in their skins, 20 min.\n2. Heat up the raclette grill.\n3. Put cold cuts, pickles and onions on the table.\n4. Everyone melts their own cheese over the potatoes.', place: null, lat: null, lng: null, stay_id: null, duration: '30 min', cost: '~12 €/person' });
    const g = idea(2, { title: 'Snowshoe hike Hohneck', description: 'Guided snowshoe tour with view over the Alsace plain. Dogs not allowed on the tour.', place: 'Hohneck, France', lat: 48.039, lng: 7.013, stay_id: 2, duration: '3 h', cost: '25 €/person', dogs: 'no', weather: 'snow' });
    const v = (i, m, val, star = 0) => { const x = st.votes.find(y => y.idea_id === i && y.member_id === m); x ? Object.assign(x, { value: val, star }) : st.votes.push({ idea_id: i, member_id: m, value: val, star }); };
    v(b, 3, 1); v(b, 4, 1, 1); v(a, 2, 1, 1); v(a, 3, 1); v(c, 1, 1); v(d, 1, 1, 1); v(d, 2, 1); v(e, 3, -1); v(f, 2, 1); v(f, 3, 1);
    const s = (o) => st.schedule.push({ id: ++st.seq, idea_id: null, note: null, cook_id: null, participants: [], ...o });
    s({ date: day(5), slot: 'dinner', kind: 'meal', title: 'Cook: pasta (easy first night)', cook_id: 2 });
    s({ date: day(6), slot: 'morning', kind: 'activity', title: 'Lake Titisee winter walk', idea_id: b, participants: [] });
    s({ date: day(6), slot: 'afternoon', kind: 'downtime', title: 'Sauna & nap' });
    s({ date: day(6), slot: 'breakfast', kind: 'meal', title: 'Breakfast at the house' });
    s({ date: day(6), slot: 'lunch', kind: 'meal', title: 'Picnic lunch at the lake' });
    s({ date: day(6), slot: 'dinner', kind: 'meal', title: 'Cook: Raclette night', idea_id: f, cook_id: 1 });
    s({ date: day(7), slot: 'afternoon', kind: 'activity', title: 'Sledging at Feldberg', idea_id: a, note: 'Leave 13:00, bring dog towels' });
    const bring = (item, qty, category, assignee_id, done = 0, note = null, idea_id = null) => st.bring.push({ id: ++st.seq, item, qty, category, assignee_id, done, note, idea_id });
    bring('Hiking boots', null, 'gear', null, 0, null, b); bring('Hiking boots', null, 'gear', null, 0, null, g); bring('Headlamp', null, 'gear', null, 0, null, a);
    for (const x of st.bring) x.each = 1;
    st.members[0].team = st.members[1].team = 1; st.members[2].team = st.members[3].team = 2;
    st.packed = [{ member_id: 2, item: 'hiking boots' }];
    bring('Raclette machine', null, 'gear', 1, 0, null, f); bring('Raclette cheese', '1 kg', 'food', 1, 0, null, f); bring('Small potatoes', '1.5 kg', 'food', 4, 1, null, f); bring('Cornichons', '1 jar', 'food', null, 0, null, f);
    bring('Sledges', '2', 'gear', 3, 0, null, a); bring('Waterproof gloves', 'everyone', 'gear', null, 0, null, a); bring('Thermos with tea', null, 'gear', null, 0, null, a);
    bring('Dog leashes & poop bags', null, 'dogs', 2, 1, null, b); bring('Snacks for the walk', null, 'food', null, 0, null, b);
    bring('Snowshoes (or rent there)', '4 pairs', 'gear', null, 0, null, g); bring('Gaiters', null, 'gear', null, 0, null, g); bring('Board games', null, 'gear', 4, 1);
    st.expenses = [{ id: 9001, kind: 'cost', title: 'Supermarket', amount: 8640, paid_by: 1, shares: st.members.map(m => m.id), date: day(0), photo: 0 }, { id: 9002, kind: 'cost', title: 'Bakery', amount: 1280, paid_by: 3, shares: st.members.map(m => m.id), date: day(0), photo: 0 }];
    bring('Dog food (5 days)', null, 'dogs', 2); bring('Dog towels', '4', 'dogs', 2, 1);
    bring('Wine', '6 bottles', 'food', null); bring('Snow chains', null, 'gear', 3); bring('Coffee & tea', null, 'food', null); bring('Bluetooth speaker', null, 'gear', 1, 1);
    ensureTransit(st);
    ensureCards(st);
    return st;
  }
  // like the real server: every plan entry has an idea behind it, typed ones a hidden one
  function ensureTransit(st) {
    const old = st.schedule.filter(x => x.auto);
    st.schedule = st.schedule.filter(x => !x.auto);
    for (const s of st.stays) for (const [auto, date, slot, word] of [['checkin', s.start_date, 'afternoon', 'Check-in'], ['checkout', s.end_date, 'morning', 'Check-out']]) {
      if (date) st.schedule.push({ id: ++st.seq, idea_id: null, note: null, cook_id: null, participants: [], slot, ...old.find(x => x.stay_id === s.id && x.auto === auto), date, kind: 'travel', title: `${word}: ${String(s.address || s.name).split(',')[0]}`, stay_id: s.id, auto });
    }
  }
  function ensureCards(st) {
    for (const x of st.schedule) if (!x.auto && !st.ideas.some(i => i.id === x.idea_id) && !/^no (breakfast|lunch)/i.test(x.title)) {
      const id = ++st.seq;
      st.ideas.push({ id, title: x.title.replace(/^cook\s*:\s*/i, ''), kind: x.kind === 'downtime' ? 'home' : x.kind !== 'meal' ? 'activity' : /^cook/i.test(x.title) ? 'food' : 'restaurant', dogs: 'unknown', weather: 'any', created_by: 1, hidden: 1, archived: 1, worked: 1 });
      x.idea_id = id;
    }
  }

  let st;
  try { st = JSON.parse(localStorage.getItem(KEY)); } catch { st = null; }
  if (!st) st = seed();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {} };
  const err = (msg, status = 400) => Object.assign(new Error(msg), { status });
  const find = (arr, id) => arr.find(x => x.id === id) || (() => { throw err('not found', 404); })();
  const photos = {};
  const clean = o => { const r = {}; for (const [k, v] of Object.entries(o || {})) r[k] = v === '' ? null : v; return r; };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const geo = q => { const k = Object.keys(P).find(n => String(q || '').toLowerCase().includes(n)); return k ? { lat: P[k][0], lng: P[k][1] } : null; };

  function where(id, text) {
    if (text === undefined) return;
    const i = find(st.ideas, find(st.schedule, id).idea_id), g = geo(text);
    Object.assign(i, { place: text || null, lat: g?.lat ?? null, lng: g?.lng ?? null });
  }

  function state() {
    const ideas = st.ideas.map(i => {
      const vs = st.votes.filter(v => v.idea_id === i.id && (v.value || v.star));
      return { ...i, score: vs.reduce((s, v) => s + v.value + 2 * v.star, 0), votes: vs.map(({ member_id, value, star }) => ({ member_id, value, star })) };
    }).sort((a, b) => a.archived - b.archived || b.score - a.score || b.id - a.id);
    return {
      trip_name: st.trip_name, trip: { name: st.trip_name, ...st.trip }, stays: [...st.stays].sort((a, b) => String(a.start_date).localeCompare(String(b.start_date))),
      members: st.members, packed: st.packed || [], expenses: st.expenses || [], ideas, schedule: [...st.schedule].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id),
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

  // Preview stand-in for the onboarding parser: picks up a few obvious things; GLM does the real job on the server.
  function fakeSetup(text) {
    const t = text.toLowerCase();
    const num = (t.match(/\b(\d+|two|three|four|five|six)\s+(?:of us|people|friends|persons)/) || [])[1];
    const words = { two: 2, three: 3, four: 4, five: 5, six: 6 };
    const dogs = (t.match(/\b(\d+|a|one|two|three)\s+dogs?\b/) || [])[0] || '';
    const known = [['hinterzarten', 'Black Forest Airbnb', 'Hinterzarten, Germany', 47.903, 8.106], ['gérardmer', 'Vosges Airbnb', 'Gérardmer, France', 48.073, 6.878], ['gerardmer', 'Vosges Airbnb', 'Gérardmer, France', 48.073, 6.878], ['titisee', 'Titisee flat', 'Titisee-Neustadt, Germany', 47.896, 8.145], ['colmar', 'Colmar flat', 'Colmar, France', 48.079, 7.358]];
    const found = known.filter(([k]) => t.includes(k)).filter((x, n, a) => a.findIndex(y => y[1] === x[1]) === n);
    return {
      trip_name: found.length ? found.map(f => f[2].split(',')[0]).join(' & ') : 'Our trip',
      group_size: num ? Number(num) || words[num] : null, people: [], dogs: dogs ? dogs.replace(/^a\b|^one\b/, '1') : '',
      notes: /vegetarian/.test(t) ? 'One vegetarian.' : '',
      stays: found.map(([, name, address, lat, lng], n) => ({ name, address, lat, lng, start_date: day(5 + n * 3), end_date: day(8 + n * 4) })),
      missing: ['Preview only: the simulated AI recognises a few towns (Hinterzarten, Gérardmer, Titisee, Colmar) and guesses the dates. On your server GLM reads everything you wrote.'],
    };
  }

  // ---- fake AI ----
  // The preview can't reach GLM, so it knows a handful of dishes. On the real server GLM writes a recipe for anything.
  const DISHES = [
    [/chili/, 'Chili con carne night', 'A hearty one-pot chili that warms everyone up after a cold day outside.', '50 min', '~15 € total',
      ['Fry 2 diced onions and 2 garlic cloves until soft.', 'Brown 750 g minced beef.', 'Stir in tomato paste, cumin, paprika and chili flakes for 1 min.', 'Add the chopped tomatoes, kidney beans and corn.', 'Simmer 25-30 min, season with salt and a pinch of sugar.', 'Serve with rice, sour cream and grated cheese.'],
      [['Minced beef', '750 g'], ['Onions', '2'], ['Garlic', '2 cloves'], ['Chopped tomatoes', '2 cans'], ['Kidney beans', '1 can'], ['Corn', '1 can'], ['Tomato paste', '1 small tube'], ['Cumin & paprika', '1 tbsp each'], ['Chili flakes', '1 tsp'], ['Rice', '300 g'], ['Sour cream', '200 g'], ['Grated cheese', '150 g']]],
    [/raclette/, 'Raclette night', 'Melted cheese over potatoes, everyone at the table for hours.', '30 min', '~12 €/person',
      ['Boil the small potatoes in their skins, 20 min.', 'Heat up the raclette grill.', 'Put cold cuts, pickles and onions on the table.', 'Everyone melts their own cheese and pours it over the potatoes.'],
      [['Raclette cheese', '1 kg'], ['Small potatoes', '1.5 kg'], ['Ham & salami', '400 g'], ['Cornichons', '1 jar'], ['Pearl onions', '1 jar'], ['Raclette grill', '1']]],
    [/fondue/, 'Cheese fondue evening', 'Classic Swiss fondue, perfect after a snowy day.', '30 min', '~12 €/person',
      ['Rub the pot with garlic.', 'Warm the white wine, melt in the grated cheese while stirring.', 'Add kirsch and cornstarch, stir until smooth.', 'Serve with bread cubes on the burner.'],
      [['Gruyère', '400 g'], ['Vacherin', '400 g'], ['Dry white wine', '300 ml'], ['Garlic', '1 clove'], ['Kirsch', 'small bottle'], ['Cornstarch', '1 tbsp'], ['Baguettes', '3'], ['Fondue set', '1']]],
    [/tartiflette/, 'Tartiflette', 'Savoyard potato gratin with reblochon, very cosy.', '1 h', '~20 € total',
      ['Boil and slice 1.2 kg potatoes.', 'Fry lardons and onions.', 'Layer potatoes, lardons, onions and a splash of cream in a dish.', 'Top with the halved reblochon, bake 25 min at 200 °C.'],
      [['Potatoes', '1.2 kg'], ['Reblochon', '1 whole'], ['Lardons', '250 g'], ['Onions', '2'], ['Cream', '200 ml'], ['Green salad', '1 head']]],
    [/pasta|spaghetti|bolognese/, 'Pasta night', 'Quick and easy, good for an arrival evening.', '30 min', '~10 € total',
      ['Fry onion and garlic, add the passata and simmer 15 min.', 'Cook the pasta.', 'Mix, top with parmesan.'],
      [['Pasta', '500 g'], ['Passata', '2 jars'], ['Onion', '1'], ['Garlic', '2 cloves'], ['Parmesan', '150 g'], ['Salad', '1 head']]],
    [/flammkuchen|tarte flamb/, 'Flammkuchen', 'Alsatian thin tart with cream, onions and lardons.', '30 min', '~12 € total',
      ['Roll out the dough on baking paper.', 'Spread crème fraîche, add onion rings and lardons.', 'Bake 12 min at 250 °C.'],
      [['Flammkuchen dough', '3 packs'], ['Crème fraîche', '400 g'], ['Lardons', '300 g'], ['Onions', '3']]],
    [/pancake|crêpe|crepe/, 'Pancake breakfast', 'Slow breakfast with pancakes.', '30 min', '~8 € total',
      ['Whisk flour, eggs, milk and a pinch of salt.', 'Fry thin pancakes in butter.', 'Serve with jam, sugar or Nutella.'],
      [['Flour', '400 g'], ['Eggs', '6'], ['Milk', '1 l'], ['Butter', '100 g'], ['Jam / Nutella', '1 jar']]],
  ];
  const ACTS = [
    [/sled|rodel|luge/, 'Park at the lift, rent sledges at the valley station if you have none.\nGo early, runs get busy after noon.\nKeep the dogs on a leash near the run.', [['Sledges', '2', 'gear'], ['Dog towels', '4', 'dogs'], ['Thermos with tea', '1', 'gear']]],
    [/walk|hike|lake|wander|see/, 'Flat loop, about 1.5-2 h.\nParking at the lake, paid.\nCafés on the way, dogs welcome on terraces.', [['Thermos with tea', '1', 'gear'], ['Dog leashes & poop bags', null, 'dogs'], ['Snacks', null, 'food']]],
    [/snowshoe|ski/, 'Book a guide or rent snowshoes at the station.\nCheck the snow report the day before.', [['Snacks for the trail', null, 'food'], ['Thermos with tea', '1', 'gear']]],
    [/market|christmas|old town|colmar|strasbourg/, 'Park outside the old town, walk in.\nGo before 11:00, it gets crowded.\nDogs ok, but busy streets.', [['Shopping bags', '2', 'other']]],
    [/therm|spa|bath|sauna/, 'Book online to skip the queue.\nSauna areas are usually textile-free.\nNo dogs: someone stays home or take turns.', [['Swimsuits', 'everyone', 'gear'], ['Bathrobes or big towels', null, 'gear'], ['Flip-flops', null, 'gear']]],
  ];
  const title = t => t.replace(/https?:\/\/\S+/g, '').replace(/[?!.]+$/, '').trim().replace(/^./, c => c.toUpperCase()).slice(0, 60);
  function fakeIdea({ text = '' }) {
    const url = text.match(/https?:\/\/\S+/)?.[0] || null;
    const t = text.toLowerCase();
    const kind = /restaurant|eat|dinner|lunch|auberge|café|cafe|essen|manger/.test(t) ? 'restaurant' : /cook|recipe|kochen|buy/.test(t) ? 'food' : /museum|castle|church|old town|concert|theat|exhibit|market/.test(t) ? 'culture' : /game|movie|film|puzzle|karaoke/.test(t) ? 'home' : 'activity';
    const g = geo(t) || (url && geo(url));
    const near = g ? (g.lng < 7.5 ? 2 : 1) : null;
    const place = Object.keys(P).find(n => t.includes(n) || (url || '').toLowerCase().includes(n));
    const dish = DISHES.find(([re]) => re.test(t));
    if (dish || kind === 'food') {
      if (!dish) return { kind: 'food', title: title(text), description: 'Preview only: the simulated AI knows a few dishes (chili, raclette, fondue, tartiflette, pasta, flammkuchen, pancakes). On your server GLM writes the recipe for any dish.', details: null, url: null, place: null, lat: null, lng: null, stay_id: null, duration: null, cost: null, dogs: 'unknown', weather: 'any', needs: [] };
      const [, ttl, desc, dur, cost, steps, ing] = dish;
      return { kind: 'food', title: ttl, description: desc, details: `Serves 4 · about ${dur}\n${steps.map((x, n) => `${n + 1}. ${x}`).join('\n')}`, url: null, place: null, lat: null, lng: null, stay_id: null, duration: dur, cost, dogs: 'unknown', weather: 'any', needs: ing.map(([item, qty]) => ({ item, qty, category: /grill|set/i.test(item) ? 'gear' : 'food' })) };
    }
    const act = ACTS.find(([re]) => re.test(t));
    return {
      details: act ? act[1] : null,
      kind, title: title(text) || (place ? `Visit ${place[0].toUpperCase() + place.slice(1)}` : 'New idea from link'),
      description: url ? 'Preview only: on your server GLM reads the linked page and summarises it here.' : act ? 'Worked out by the simulated preview AI. On your server GLM does this for anything.' : 'Preview only: the simulated AI knows just a few kinds of activity. On your server GLM works out any idea.',
      url, place: place ? `${place[0].toUpperCase() + place.slice(1)}` : null, lat: g?.lat ?? null, lng: g?.lng ?? null, stay_id: near,
      duration: /walk|hike|sled|ski/.test(t) ? '2-3 h' : null, cost: null,
      dogs: /no dogs|dogs not/.test(t) ? 'no' : /dog|hund|chien/.test(t) ? 'yes' : 'unknown',
      weather: /sled|ski|snow/.test(t) ? 'snow' : 'any',
      needs: fakeNeeds(t, kind),
    };
  }
  function fakeNeeds(t, kind) {
    const dish = DISHES.find(([re]) => re.test(t));
    if (dish) return dish[6].map(([item, qty]) => ({ item, qty, category: /grill|set/i.test(item) ? 'gear' : 'food' }));
    const act = ACTS.find(([re]) => re.test(t));
    if (act) return act[2].map(([item, qty, category]) => ({ item, qty, category }));
    return []; // unknown in the preview: better nothing than nonsense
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
    const acts = pool.filter(i => i.kind === 'activity'), eats = pool.filter(i => i.kind === 'restaurant' || i.kind === 'food');
    const out = [];
    const add = (slot, o) => { if (!taken.has(slot)) out.push({ date, slot, note: null, idea_id: null, ...o }); };
    add('breakfast', { kind: 'meal', title: 'Breakfast at the house' });
    if (acts[0]) add('morning', { kind: 'activity', title: acts[0].title, idea_id: acts[0].id, note: 'Top voted for this stay' });
    add('lunch', { kind: 'meal', title: 'Picnic lunch on the way' });
    if (acts[1]) add('afternoon', { kind: 'activity', title: acts[1].title, idea_id: acts[1].id });
    else add('afternoon', { kind: 'downtime', title: 'Free time: nap, books, dog walk' });
    add('dinner', eats[0] ? { kind: 'meal', title: eats[0].kind === 'restaurant' ? eats[0].title : `Cook: ${eats[0].title}`, idea_id: eats[0].id } : { kind: 'meal', title: 'Cook: chili con carne' });
    add('evening', { kind: 'downtime', title: 'Board games by the fire' });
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
      const slot = /breakfast|brunch/.test(t) ? 'breakfast' : /lunch/.test(t) ? 'lunch' : /dinner|supper/.test(t) ? 'dinner' : /morning/.test(t) ? 'morning' : /evening|night/.test(t) ? 'evening' : /afternoon/.test(t) ? 'afternoon' : null;
      return { date: d, slot };
    };
    const me = 1, paid = /^(.*?)\s*(?:paid|spent)\s+(?:for\s+(.+?)\s+)?(\d+(?:[.,]\d+)?)\s*(?:euros?|€)?(?:\s*(\d\d))?\s*(?:for|at|on)?\s*(.*)$/i.exec(text.replace(/[.!?]+$/, ''));
    if (paid) { const by = whoIs(paid[1] || 'I', st.members, me), what = (paid[5] || paid[2] || 'Shopping').replace(/^(the|a) /i, ''); return { say: '', actions: [{ type: 'add_cost', title: what[0].toUpperCase() + what.slice(1), cents: Math.round(Number(`${paid[3].replace(',', '.')}${paid[4] ? `.${paid[4]}` : ''}`) * 100), paid_by: by, shares: st.members.map(m => m.id), ...(by == null && { unsure: [paid[1]] }) }] }; }
    if (/who owes|costs|spent/.test(t)) return { say: '', actions: [{ type: 'read', what: 'costs' }] };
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
    return { say: "Sorry, I didn't get that. The preview only understands simple commands, like “I'll bring the wine”.", actions: [] };
  }

  const routes = [
    ['GET', /^\/api\/state$/, () => state()],
    ['PATCH', /^\/api\/trip$/, (b) => {
      if ((b.name ?? b.trip_name)?.trim()) st.trip_name = (b.name ?? b.trip_name).trim();
      for (const k of ['group_size', 'dogs', 'notes']) if (b[k] != null) st.trip[k] = k === 'group_size' ? Number(b[k]) || null : b[k];
      if (b.setup_done != null) st.trip.setup_done = !!b.setup_done;
    }],
    ['POST', /^\/api\/ai\/setup$/, async (b) => { await wait(1200); return fakeSetup(b.text || ''); }],
    ['POST', /^\/api\/setup$/, (b) => {
      st.stays = (b.stays || []).map(x => ({ id: ++st.seq, lat: null, lng: null, ...x }));
      st.trip_name = b.trip?.name || st.trip_name;
      st.trip = { group_size: Number(b.trip?.group_size) || null, dogs: b.trip?.dogs || '', notes: b.trip?.notes || '', setup_done: true };
      if (b.starter) setTimeout(() => {
        for (const t of ['sledging at the Feldberg', 'winter walk around Titisee', 'raclette', 'Colmar old town']) {
          const i = fakeIdea({ text: t }); const id = ++st.seq;
          st.ideas.push({ id, archived: 0, created_by: 1, ...i, needs: undefined });
          for (const n of i.needs || []) st.bring.push({ id: ++st.seq, item: n.item, qty: n.qty, category: n.category, assignee_id: null, done: 0, note: null, idea_id: id });
        }
        save(); window.DEMO_CHANGED?.(); window.DEMO_NOTICE?.('4 starter ideas added');
      }, 2500);
    }],
    ['POST', /^\/api\/stays$/, (b) => { const id = ++st.seq; st.stays.push({ id, name: 'New stay', address: null, lat: null, lng: null, start_date: null, end_date: null, ...clean(b) }); return { id }; }],
    ['PATCH', /^\/api\/stays\/(\d+)$/, (b, id) => { Object.assign(find(st.stays, id), clean(b)); }],
    ['DELETE', /^\/api\/stays\/(\d+)$/, (b, id) => { st.stays = st.stays.filter(x => x.id !== id); }],
    ['POST', /^\/api\/geocode$/, (b) => geo(b.q || b.place) || { error: 'not found' }],
    ['POST', /^\/api\/ai-link\/new$/, () => ({ path: '/ai/only-in-the-real-app' })],
    ['GET', /^\/api\/ai-link$/, () => ({ path: '/ai/only-in-the-real-app' })],
    ['POST', /^\/api\/ideas$/, (b) => {
      if (!b.title) throw err('title required');
      const id = ++st.seq; st.ideas.push({ id, kind: 'activity', dogs: 'unknown', weather: 'any', archived: 0, created_by: 1, ...clean(b) });
      if (b?.vote !== false) st.votes.push({ idea_id: id, member_id: 1, value: 1, star: 0 });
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
    ['POST', /^\/api\/schedule$/, (b) => { if (!b.title) throw err('title required'); const id = ++st.seq; st.schedule.push({ id, idea_id: null, note: null, cook_id: null, participants: [], ...clean(b) }); ensureCards(st); where(id, b.where); return { id }; }],
    ['PATCH', /^\/api\/schedule\/(\d+)$/, (b, id) => { Object.assign(find(st.schedule, id), clean(b)); where(id, b.where); }],
    ['POST', /^\/api\/ideas\/(\d+)\/show$/, (b, id) => { Object.assign(find(st.ideas, id), { hidden: 0, archived: 0 }); }],
    ['POST', /^\/api\/schedule\/(\d+)\/move$/, (b, id) => {
      Object.assign(find(st.schedule, id), { slot: b.slot, date: b.date, pos: null });
      (b.order || []).forEach((n, k) => { find(st.schedule, n).pos = k; });
    }],
    ['DELETE', /^\/api\/schedule\/(\d+)$/, (b, id) => { st.gone = st.schedule.find(x => x.id === id); st.schedule = st.schedule.filter(x => x.id !== id); }],
    ['POST', /^\/api\/schedule\/(\d+)\/restore$/, () => { if (st.gone) st.schedule.push(st.gone); st.gone = null; }],
    ['POST', /^\/api\/bring$/, (b) => ({ ids: (Array.isArray(b.items) ? b.items : [b]).map(i => { const id = ++st.seq; st.bring.push({ id, qty: null, category: 'other', assignee_id: null, done: 0, note: null, idea_id: null, ...clean(i), done: i.done ? 1 : 0 }); return id; }) })],
    ['POST', /^\/api\/bring\/(\d+)\/claim$/, (b, id) => {
      const x = find(st.bring, id);
      if (x.assignee_id != null && x.assignee_id !== 1) throw err(`${find(st.members, x.assignee_id).name} already brings ${x.item}`, 409);
      x.assignee_id = 1; x.buy = 0;
    }],
    ['POST', /^\/api\/bring\/(\d+)\/have$/, (b, id) => { const x = find(st.bring, id); x.done = b.on === false ? 0 : 1; x.done_by = x.done ? 1 : null; if (x.done && x.category !== 'food' && x.assignee_id == null) x.assignee_id = 1; }],
    ['POST', /^\/api\/expenses$/, (b) => { const id = ++st.seq; (st.expenses ||= []).unshift({ id, ...clean(b) }); return { id }; }],
    ['PATCH', /^\/api\/expenses\/(\d+)$/, (b, id) => { Object.assign(find(st.expenses, id), clean(b)); }],
    ['DELETE', /^\/api\/expenses\/(\d+)$/, (b, id) => { st.expenses = st.expenses.filter(x => x.id !== id); }],
    ['PUT', /^\/api\/expenses\/(\d+)\/photo$/, async (b, id) => { photos[id] = URL.createObjectURL(b); find(st.expenses, id).photo = 1; }],
    ['GET', /^\/api\/expenses\/(\d+)\/photo$/, (b, id) => { if (!photos[id]) throw err('The preview keeps photos only until you reload', 404); return { url: photos[id] }; }],
    ['POST', /^\/api\/ai\/receipt$/, async () => { await wait(1500); return { shop: 'Supermarket', total: 4320, date: null, bought: st.bring.filter(x => x.category === 'food' && !x.done).slice(0, 2).map(x => x.id) }; }],
    ['POST', /^\/api\/ai\/needs\/(\d+)$/, async (b, id) => {
      await wait(800);
      const i = find(st.ideas, id);
      const have = new Set(st.bring.filter(x => x.idea_id === id).map(x => x.item.toLowerCase()));
      return { needs: fakeNeeds(`${i.title} ${i.description}`.toLowerCase(), i.kind).filter(n => !have.has(n.item.toLowerCase())) };
    }],
    ['PATCH', /^\/api\/bring\/(\d+)$/, (b, id) => { const x = clean(b); if ('done' in x) x.done = x.done ? 1 : 0; Object.assign(find(st.bring, id), x); }],
    ['DELETE', /^\/api\/bring\/(\d+)$/, (b, id) => { st.bring = st.bring.filter(x => x.id !== id); }],
    ['POST', /^\/api\/members$/, (b) => {
      if (!b.name) throw err('name required');
      if (st.members.some(m => m.name.toLowerCase() === b.name.toLowerCase())) throw err(`${b.name} is already in`, 409);
      const id = Math.max(...st.members.map(m => m.id)) + 1;
      st.members.push({ id, name: b.name, emoji: '🙂', checkin_text: null, checkin_lat: null, checkin_lng: null, checkin_at: null });
      return { id };
    }],
    ['POST', /^\/api\/admin\/check$/, () => { find(st.members, 1).admin = 1; }],
    ['POST', /^\/api\/admin\/group$/, (b) => {
      const ids = (b.member_ids || []).map(Number), team = Math.max(0, ...st.members.map(m => m.team || 0)) + 1;
      const old = st.members.find(m => m.id === ids[0])?.team;
      for (const m of st.members) if (old != null && m.team === old) m.team = null;
      for (const m of st.members) if (ids.includes(m.id)) m.team = team;
      for (const m of st.members) if (m.team != null && st.members.filter(o => o.team === m.team).length < 2) m.team = null;
    }],
    ['POST', /^\/api\/admin\/remove$/, (b) => {
      const id = Number(b.member_id);
      st.members = st.members.filter(m => m.id !== id);
      st.votes = st.votes.filter(v => v.member_id !== id);
      for (const x of st.bring) if (x.assignee_id === id) { x.assignee_id = null; x.done = 0; }
    }],
    ['PUT', /^\/api\/me$/, (b) => { Object.assign(find(st.members, 1), { emoji: b.emoji, picked: 1 }); }],
    ['GET', /^\/api\/links$/, () => st.members.map(({ id, name, emoji }) => ({ id, name, emoji, token: `demo-${id}` }))],
    ['POST', /^\/api\/stays\/(\d+)\/links$/, (b, id) => {
      const s = find(st.stays, id), host = new URL(b.url).hostname.replace(/^www\./, '');
      (s.links ||= []).push({ id: ++st.seq, url: b.url, title: /airbnb/.test(host) ? 'Airbnb listing (name shows on your server)' : host, note: null });
    }],
    ['DELETE', /^\/api\/stay-links\/(\d+)$/, (b, id) => { for (const s of st.stays) s.links = (s.links || []).filter(l => l.id !== id); }],
    ['POST', /^\/api\/packed$/, (b) => {
      const item = String(b.item).trim().toLowerCase(), member_id = Number(b.member_id) || 1;
      st.packed = (st.packed || []).filter(p => p.item !== item || p.member_id !== member_id);
      if (b.packed) st.packed.push({ member_id, item });
    }],
    ['POST', /^\/api\/checkin$/, (b) => { Object.assign(find(st.members, 1), { checkin_text: b.text || null, checkin_lat: b.lat ?? 47.903, checkin_lng: b.lng ?? 8.106, checkin_at: stamp(0) }); }],
    ['POST', /^\/api\/ai\/idea$/, async (b) => { await wait(900); return fakeIdea(b); }],
    ['POST', /^\/api\/ai\/brainstorm$/, async (b) => { await wait(1100); return { ideas: fakeBrainstorm(b) }; }],
    ['POST', /^\/api\/ai\/bring-from-plan$/, async () => { await wait(1000); return { items: fakeBringFromPlan() }; }],
    ['POST', /^\/api\/ai\/recipe\/(\d+)$/, async () => { await wait(900); return { source_url: 'https://www.recipetineats.com/', details: 'Serves 4 · about 30 min\n1. (The preview has no real recipe search.)', needs: [{ item: 'Raclette cheese', qty: '800 g', category: 'food' }, { item: 'Small potatoes', qty: '1 kg', category: 'food' }] }; }],
    ['POST', /^\/api\/ai\/command$/, async (b) => { await wait(600); return fakeCommand(b); }],
    ['POST', /^\/api\/ai\/shopping$/, async (b) => { await wait(800); return { items: fakeShopping(b) }; }],
    ['POST', /^\/api\/ai\/bring$/, async (b) => { await wait(700); return { items: fakeBring(b) }; }],
    ['POST', /^\/api\/ai\/plan$/, async (b) => { await wait(1000); return { items: fakePlan(b) }; }],
  ];

  // Answers are deep copies, like JSON over the network: the app must never hold live references to demo state.
  const copy = x => JSON.parse(JSON.stringify(x));
  window.DEMO_API = async (method, path, body) => {
    if (method !== 'GET' && /^\/api\/(stays|setup)/.test(path)) setTimeout(() => { ensureTransit(st); save(); });
    if (path === '/api/join') return copy({ token: 'demo', member: st.members[0] });
    for (const [m, re, fn] of routes) {
      const hit = method === m && path.match(re);
      if (hit) { const r = await fn(body || {}, hit[1] && Number(hit[1])); save(); return copy(r ?? { ok: true }); }
    }
    throw err(`No demo route for ${method} ${path}`, 404);
  };
  window.DEMO_RESET = () => { st = seed(); save(); };
  window.DEMO_EMPTY = () => { st = seed(); st.stays = []; st.schedule = []; st.ideas = []; st.votes = []; st.bring = []; st.trip = { group_size: null, dogs: '', notes: '', setup_done: false }; st.trip_name = 'Our trip'; save(); };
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
