// Trip Planner PWA client (vanilla JS, no build step)
const $ = (sel, root = document) => root.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const SLOTS = [
  { id: 'breakfast', label: 'Breakfast', icon: '🥐' },
  { id: 'morning', label: 'Morning', icon: '🌄' },
  { id: 'lunch', label: 'Lunch', icon: '🥪' },
  { id: 'afternoon', label: 'Afternoon', icon: '⛷️' },
  { id: 'dinner', label: 'Dinner', icon: '🍲' },
  { id: 'evening', label: 'Evening', icon: '🔥' },
];
const MEAL_SLOTS = ['breakfast', 'lunch', 'dinner'];
const KIND_ICON = { activity: '🥾', restaurant: '🍽️', food: '🧀' };
const ITEM_KINDS = { activity: '🥾 Activity', meal: '🍲 Meal', downtime: '🛋️ Downtime', travel: '🚗 Travel' };
const CATS = { food: '🧀 Food', gear: '🎿 Gear', dogs: '🐕 Dogs', other: '📦 Other' };
const EMOJIS = ['🦊', '🐻', '🦉', '🐺', '🦌', '🐿️', '🐧', '🦔', '🐸', '🐙', '🌲', '⛄'];

const ls = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  del: k => { try { localStorage.removeItem(k); } catch {} },
};
const DEMO = typeof window.DEMO_API === 'function';
const store = {
  get token() { return ls.get('token'); },
  set token(v) { v ? ls.set('token', v) : ls.del('token'); },
};

let S = null; // server state
let ui = { tab: ls.get('tab') || 'ideas', stayFilter: 'all', kindFilter: 'all', showArchived: false, day: null, bringFilter: 'all' };
let online = navigator.onLine;
let map = null;

try { S = JSON.parse(ls.get('state') || 'null'); } catch { S = null; }

// ---------- api ----------
async function api(method, path, body) {
  if (DEMO) return window.DEMO_API(method, path, body && JSON.parse(JSON.stringify(body)));
  const res = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-token': store.token || '' },
    body: body ? JSON.stringify(body) : undefined,
  }).catch(() => { throw new Error('No connection, try again when you have signal'); });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/api/join') { store.token = null; render(); throw new Error(data.error || 'Please join again'); }
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

async function refresh() {
  if (!store.token) return;
  const before = JSON.stringify(S) + online;
  try {
    S = await api('GET', '/api/state');
    online = true;
    ls.set('state', JSON.stringify(S));
  } catch (e) {
    online = false;
  }
  if (JSON.stringify(S) + online !== before && !isBusy()) render();
}

/** Run an action, then refresh. */
async function act(fn, okMsg) {
  try {
    const r = await fn();
    if (okMsg) toast(okMsg);
    await refresh();
    return r;
  } catch (e) { toast(e.message, true); throw e; }
}

const isBusy = () => {
  const a = document.activeElement;
  return $('#sheet-root').children.length > 0 || (a && ['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName));
};

function toast(msg, err = false) {
  const el = document.createElement('div');
  el.textContent = msg;
  if (err) el.className = 'err';
  $('#toast').append(el);
  setTimeout(() => el.remove(), err ? 4500 : 2500);
}

// ---------- helpers ----------
const me = () => S?.members.find(m => m.id === S.me);
const member = id => S?.members.find(m => m.id === id);
const face = id => member(id)?.emoji || '❔';
const stay = id => S?.stays.find(s => s.id === id);
const fmtDay = d => new Date(d + 'T12:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const todayIso = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const addDays = (d, n) => { const x = new Date(d + 'T12:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const gmaps = (lat, lng, q) => lat != null ? `https://www.google.com/maps/search/?api=1&query=${lat},${lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
const ago = iso => {
  if (!iso) return '';
  const min = Math.round((Date.now() - new Date(iso.replace(' ', 'T') + 'Z')) / 60000);
  return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : min < 1440 ? `${Math.round(min / 60)} h ago` : `${Math.round(min / 1440)} d ago`;
};

function tripDays() {
  const dated = S.stays.filter(s => s.start_date && s.end_date);
  if (!dated.length) return [];
  const start = dated.map(s => s.start_date).sort()[0];
  const end = dated.map(s => s.end_date).sort().at(-1);
  const days = [];
  for (let d = start; d <= end && days.length < 40; d = addDays(d, 1)) days.push(d);
  return days;
}
function stayForDay(d) {
  return S.stays.find(s => s.start_date && s.end_date && d >= s.start_date && d < s.end_date)
    || S.stays.find(s => s.end_date === d);
}
const myVote = i => i.votes.find(v => v.member_id === S.me) || { value: 0, star: 0 };
function similarIdeas(title) {
  const words = t => new Set(String(t).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 3));
  const a = words(title);
  if (!a.size) return [];
  return S.ideas.filter(i => { const b = words(i.title); return [...a].some(w => b.has(w)); });
}

// ---------- render ----------
function render() {
  const app = $('#app');
  if (!store.token) return renderJoin(app);
  if (!S) { app.innerHTML = '<div class="empty"><div class="spinner"></div></div>'; return; }
  const m = me();
  const days = tripDays();
  const today = todayIso();
  const sub = days.length ? `${fmtDay(days[0])} – ${fmtDay(days.at(-1))}` : 'Set your dates in ⚙️';
  app.innerHTML = `
    <header class="top">
      <h1>${esc(S.trip_name)}<span class="sub">${sub} · ${S.members.map(x => x.emoji).join(' ')}</span></h1>
      <button class="icon-btn" data-act="settings" aria-label="Settings">⚙️</button>
    </header>
    ${online ? '' : '<div class="offline">Offline: showing the last saved plan</div>'}
    ${DEMO ? '<div class="offline" style="background:var(--snow);color:var(--forest)">Preview: sample data, simulated AI. You are 🦊 Tom.</div>' : ''}
    <main id="view"></main>
    <nav class="tabbar">
      ${[['ideas', '💡', 'Ideas'], ['plan', '📅', 'Plan'], ['bring', '🎒', 'Bring'], ['map', '🗺️', 'Map']]
        .map(([id, ic, l]) => `<button data-tab="${id}" class="${ui.tab === id ? 'on' : ''}"><span>${ic}</span>${l}</button>`).join('')}
    </nav>`;
  if (!ui.day) ui.day = days.includes(today) ? today : days[0] || null;
  const view = $('#view');
  ({ ideas: renderIdeas, plan: renderPlan, bring: renderBring, map: renderMap })[ui.tab](view, m);
}

function renderJoin(app) {
  let emoji = EMOJIS[Math.floor(Math.random() * EMOJIS.length)];
  app.innerHTML = `
    <div class="join">
      <div class="hero">🌲🏔️🐕</div>
      <h1>Trip Planner</h1>
      <p class="muted" style="text-align:center">Black Forest &amp; Vosges</p>
      <label>Trip code</label><input id="j-code" autocomplete="off" autocapitalize="off" placeholder="from the group chat">
      <label>Your name</label><input id="j-name" placeholder="e.g. Tom" maxlength="30">
      <label>Pick your animal</label>
      <div class="emoji-grid">${EMOJIS.map(e => `<button data-e="${e}" class="${e === emoji ? 'on' : ''}">${e}</button>`).join('')}</div>
      <button class="btn ember block" id="j-go" style="margin-top:18px">Let's go</button>
    </div>`;
  app.querySelectorAll('.emoji-grid button').forEach(b => b.onclick = () => {
    emoji = b.dataset.e;
    app.querySelectorAll('.emoji-grid button').forEach(x => x.classList.toggle('on', x === b));
  });
  $('#j-go').onclick = async () => {
    try {
      const r = await api('POST', '/api/join', { code: $('#j-code').value, name: $('#j-name').value, emoji });
      store.token = r.token;
      S = null;
      render();
      await refresh();
    } catch (e) { toast(e.message, true); }
  };
}

// ----- Ideas tab -----
function renderIdeas(view) {
  const ideas = S.ideas.filter(i =>
    (ui.showArchived || !i.archived) &&
    (ui.stayFilter === 'all' || String(i.stay_id) === ui.stayFilter) &&
    (ui.kindFilter === 'all' || (ui.kindFilter === 'food' ? i.kind !== 'activity' : i.kind === 'activity')));
  const scheduled = new Set(S.schedule.map(s => s.idea_id));
  view.innerHTML = `
    <div class="card magic">
      <textarea id="magic" placeholder="Paste a link or just say it… e.g. “sledging at Feldberg, dogs ok?”">${esc(ls.get('draft') || '')}</textarea>
      <div class="row" style="margin-top:8px">
        <button class="btn ember grow" data-act="magic" ${S.ai ? '' : 'disabled'}>✨ Add idea</button>
        <button class="btn light" data-act="manual-idea">✏️ Manual</button>
      </div>
      <p class="hint">${S.ai ? 'Tip: tap 🎤 on your keyboard and just talk.' : 'AI is off on the server, add manually.'}</p>
    </div>
    <div class="chips">
      <button class="chip ${ui.stayFilter === 'all' ? 'on' : ''}" data-stay="all">All stays</button>
      ${S.stays.map(s => `<button class="chip ${ui.stayFilter === String(s.id) ? 'on' : ''}" data-stay="${s.id}">${esc(s.name)}</button>`).join('')}
    </div>
    <div class="chips" style="margin-top:6px">
      ${[['all', 'Everything'], ['activity', '🥾 Things to do'], ['food', '🍽️ Food']].map(([k, l]) =>
        `<button class="chip ${ui.kindFilter === k ? 'on' : ''}" data-kind="${k}">${l}</button>`).join('')}
      <button class="chip ${ui.showArchived ? 'on' : ''}" data-act="archived">🗄️ Archived</button>
    </div>
    <div style="margin-top:12px">
      ${ideas.length ? ideas.map((i, n) => ideaCard(i, n, scheduled.has(i.id))).join('') :
        '<div class="empty"><div class="big">💡</div>No ideas yet. Paste a link above!</div>'}
    </div>`;
  const ta = $('#magic');
  ta.oninput = () => ls.set('draft', ta.value);
}

function ideaCard(i, n, isScheduled) {
  const v = myVote(i);
  const tags = [
    i.duration && `⏱ ${esc(i.duration)}`,
    i.cost && `💶 ${esc(i.cost)}`,
    i.weather === 'snow' ? '❄️ needs snow' : i.weather === 'dry' ? '☀️ dry weather' : null,
  ].filter(Boolean).map(t => `<span class="tag">${t}</span>`).join('');
  const dogTag = i.dogs === 'yes' ? '<span class="tag ok">🐕 dogs ok</span>' : i.dogs === 'no' ? '<span class="tag warn">🚫🐕 no dogs</span>' : '';
  const voters = i.votes.map(x => `${face(x.member_id)}${x.star ? '⭐' : x.value < 0 ? '👎' : ''}`).join(' ');
  const top = n < 3 && i.score > 0 && !i.archived;
  return `
    <div class="card idea ${i.archived ? 'archived' : ''} ${top && n === 0 ? 'best' : ''}">
      ${top ? `<div class="rank">${['🥇 Top pick', '🥈 Runner-up', '🥉 Third'][n]}</div>` : ''}
      <div class="row" style="align-items:flex-start">
        <div class="kind">${KIND_ICON[i.kind] || '💡'}</div>
        <div class="grow">
          <h3>${esc(i.title)}</h3>
          <div class="muted">${i.stay_id ? esc(stay(i.stay_id)?.name || '') : 'Any stay'} · by ${face(i.created_by)}${isScheduled ? ' · 📅 planned' : ''}</div>
        </div>
        <div class="score">${i.score}<small>pts</small></div>
      </div>
      ${i.description ? `<p style="margin:8px 0 4px">${esc(i.description)}</p>` : ''}
      <div>${tags}${dogTag}</div>
      <div class="row wrap" style="margin-top:6px;font-size:.86rem">
        ${i.place || i.lat != null ? `<a href="${gmaps(i.lat, i.lng, i.place)}" target="_blank" rel="noopener">📍 ${esc(i.place || 'Map')}</a>` : ''}
        ${i.url ? `<a href="${esc(i.url)}" target="_blank" rel="noopener">🔗 Link</a>` : ''}
      </div>
      <div class="votebar">
        <button class="vote ${v.value > 0 ? 'on' : ''}" data-vote="${i.id}" data-v="1">👍</button>
        <button class="vote ${v.value < 0 ? 'on' : ''}" data-vote="${i.id}" data-v="-1">👎</button>
        <button class="vote star ${v.star ? 'on' : ''}" data-star="${i.id}" title="Your one must-do for this stay">⭐</button>
        <button class="vote" data-schedule-idea="${i.id}">📅</button>
        <button class="vote" data-idea-menu="${i.id}">⋯</button>
        <span class="voters">${voters}</span>
      </div>
    </div>`;
}

// ----- Plan tab -----
function renderPlan(view) {
  const days = tripDays();
  if (!days.length) {
    view.innerHTML = `<div class="empty"><div class="big">📅</div>Add your Airbnbs with check-in and check-out dates first.<br><br>
      <button class="btn" data-act="settings">⚙️ Set up stays</button></div>`;
    return;
  }
  const d = ui.day;
  const st = stayForDay(d);
  const items = S.schedule.filter(s => s.date === d);
  view.innerHTML = `
    <div class="chips" id="daychips">
      ${days.map(x => `<button class="chip ${x === d ? 'on' : ''}" data-day="${x}">${x === todayIso() ? '📍 ' : ''}${fmtDay(x)}</button>`).join('')}
    </div>
    <div class="day-head">
      <h2>${fmtDay(d)}</h2>
      <span class="muted">🏠 ${esc(st?.name || '–')}${st?.start_date === d ? ' · check-in' : ''}${st?.end_date === d ? ' · check-out' : ''}</span>
    </div>
    ${S.ai ? `<button class="btn light block" data-act="suggest-day" style="margin:6px 0 10px">✨ Suggest the free slots of this day</button>` : ''}
    <div class="card">
      ${SLOTS.map(sl => {
        const its = items.filter(x => x.slot === sl.id);
        return `<div class="slot">
          <div class="slot-label"><span>${sl.icon}</span>${sl.label}</div>
          <div>
            ${its.map(planItem).join('')}
            <button class="add-slot" data-add-slot="${sl.id}">＋ add</button>
          </div>
        </div>`;
      }).join('')}
    </div>`;
  $('#daychips .on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
}

function planItem(x) {
  const idea = x.idea_id && S.ideas.find(i => i.id === x.idea_id);
  const inIt = x.participants.includes(S.me);
  const who = x.participants.length ? x.participants.map(face).join('') : '<span class="muted">everyone</span>';
  return `<div class="item ${x.kind}">
    <div class="row">
      <div class="grow t">${esc(x.title)}</div>
      <button class="btn small ghost" data-item-menu="${x.id}">⋯</button>
    </div>
    ${x.note ? `<div class="muted">${esc(x.note)}</div>` : ''}
    ${x.kind === 'meal' && x.cook_id ? `<div class="muted">👩‍🍳 ${face(x.cook_id)} ${esc(member(x.cook_id)?.name || '')}</div>` : ''}
    <div class="row" style="margin-top:6px">
      <span class="who">${who}</span>
      ${idea?.lat != null || idea?.place ? `<a class="right" href="${gmaps(idea.lat, idea.lng, idea.place)}" target="_blank" rel="noopener">📍 go</a>` : ''}
      <button class="btn small ${inIt ? '' : 'light'} ${idea?.lat != null || idea?.place ? '' : 'right'}" data-join-item="${x.id}">${inIt ? '✓ I\'m in' : 'Join'}</button>
    </div>
  </div>`;
}

// ----- Bring tab -----
function renderBring(view) {
  const list = S.bring.filter(b => ui.bringFilter === 'all' || (ui.bringFilter === 'mine' ? b.assignee_id === S.me : b.assignee_id == null));
  const done = S.bring.filter(b => b.done).length;
  const groups = {};
  for (const b of list) (groups[b.assignee_id ?? 0] ||= []).push(b);
  const order = [...S.members.map(m => m.id), 0].filter(k => groups[k]);
  view.innerHTML = `
    <div class="card magic">
      <textarea id="bring-magic" placeholder="e.g. “Tom brings raclette and wine, Lynn the dog food and sledges”"></textarea>
      <div class="row" style="margin-top:8px">
        <button class="btn ember grow" data-act="bring-magic" ${S.ai ? '' : 'disabled'}>✨ Add to list</button>
        <button class="btn light" data-act="bring-manual">✏️ Manual</button>
      </div>
    </div>
    <div class="card" style="padding:10px 14px">
      <div class="row"><b>${done} / ${S.bring.length}</b><span class="muted">packed</span></div>
      <div class="progress"><div style="width:${S.bring.length ? (100 * done) / S.bring.length : 0}%"></div></div>
    </div>
    <div class="chips">
      ${[['all', 'Everyone'], ['mine', `${me()?.emoji || ''} Mine`], ['open', '❔ Nobody yet']].map(([k, l]) =>
        `<button class="chip ${ui.bringFilter === k ? 'on' : ''}" data-bfilter="${k}">${l}</button>`).join('')}
    </div>
    ${order.length ? order.map(k => `
      <div class="section-title">${k ? `${face(k)} ${esc(member(k)?.name)}` : '❔ Not assigned'}</div>
      <div class="card" style="padding:4px 14px">
        ${groups[k].map(b => `
          <div class="bring-row ${b.done ? 'done' : ''}">
            <button class="check ${b.done ? 'on' : ''}" data-bdone="${b.id}">${b.done ? '✓' : ''}</button>
            <div class="grow" data-bedit="${b.id}">
              <div class="t">${esc(b.item)}</div>
              <div class="muted">${CATS[b.category] || ''}${b.qty ? ` · ${esc(b.qty)}` : ''}${b.note ? ` · ${esc(b.note)}` : ''}</div>
            </div>
            <button class="avatar-btn" data-bwho="${b.id}">${b.assignee_id ? face(b.assignee_id) : '❔'}</button>
          </div>`).join('')}
      </div>`).join('') : '<div class="empty"><div class="big">🎒</div>Nothing on the list yet.</div>'}`;
}

// ----- Map tab -----
function renderMap(view) {
  const days = tripDays();
  const d = ui.day;
  const items = d ? S.schedule.filter(s => s.date === d && s.idea_id) : [];
  view.innerHTML = `
    <div class="row" style="margin-bottom:10px">
      <button class="btn ember grow" data-act="checkin">📍 I'm here</button>
      <button class="btn light" data-act="fit">🔍 Fit</button>
    </div>
    <div id="map"></div>
    ${days.length ? `<div class="chips" style="margin-top:10px">${days.map(x => `<button class="chip ${x === d ? 'on' : ''}" data-mapday="${x}">${fmtDay(x)}</button>`).join('')}</div>` : ''}
    <div class="section-title">Who is where</div>
    <div class="card" style="padding:6px 14px">
      ${S.members.map(m => `<div class="bring-row"><span style="font-size:1.3rem">${m.emoji}</span>
        <div class="grow"><b>${esc(m.name)}</b><div class="muted">${m.checkin_at ? `${esc(m.checkin_text || 'Checked in')} · ${ago(m.checkin_at)}` : 'No check-in yet'}</div></div>
        ${m.checkin_lat != null ? `<a href="${gmaps(m.checkin_lat, m.checkin_lng)}" target="_blank" rel="noopener">📍</a>` : ''}</div>`).join('')}
    </div>`;

  if (map) { map.remove(); map = null; }
  const demoBounds = [[47.55, 6.45], [48.75, 8.55]];
  map = L.map('map', { zoomControl: false, attributionControl: true, ...(DEMO ? { minZoom: 7, maxZoom: 13, maxBounds: demoBounds } : {}) }).setView([48.0, 7.5], 8);
  L.tileLayer(DEMO ? 'tiles/{z}/{x}/{y}.png' : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    { maxZoom: DEMO ? 13 : 18, maxNativeZoom: DEMO ? 11 : 18, minZoom: DEMO ? 7 : 0, bounds: DEMO ? demoBounds : undefined, attribution: '© OpenStreetMap' }).addTo(map);
  const icon = (html, cls = 'pin') => L.divIcon({ html: `<div class="${cls}">${html}</div>`, className: '', iconSize: [34, 34], iconAnchor: [17, 17] });
  const pts = [];
  for (const s of S.stays) if (s.lat != null) {
    L.marker([s.lat, s.lng], { icon: icon('🏠', 'pin home'), zIndexOffset: 500 }).addTo(map)
      .bindPopup(`<b>${esc(s.name)}</b><br>${esc(s.address || '')}<br>${s.start_date ? `${fmtDay(s.start_date)} → ${fmtDay(s.end_date)}` : ''}`);
    pts.push([s.lat, s.lng]);
  }
  const todayIds = new Set(items.map(x => x.idea_id));
  for (const i of S.ideas) if (i.lat != null && !i.archived) {
    const hot = todayIds.has(i.id);
    L.marker([i.lat, i.lng], { icon: icon(hot ? '📌' : KIND_ICON[i.kind] || '💡'), opacity: hot || !todayIds.size ? 1 : 0.45, zIndexOffset: hot ? 400 : 0 }).addTo(map)
      .bindPopup(`<b>${esc(i.title)}</b><br>${i.score} pts${hot ? ' · planned today' : ''}<br><a href="${gmaps(i.lat, i.lng)}" target="_blank">Directions</a>`);
    if (hot || !todayIds.size) pts.push([i.lat, i.lng]);
  }
  for (const m of S.members) if (m.checkin_lat != null) {
    L.marker([m.checkin_lat, m.checkin_lng], { icon: icon(m.emoji, 'pin person'), zIndexOffset: 1000 }).addTo(map)
      .bindPopup(`<b>${esc(m.name)}</b><br>${esc(m.checkin_text || '')}<br>${ago(m.checkin_at)}`);
    pts.push([m.checkin_lat, m.checkin_lng]);
  }
  const fit = () => pts.length && map.fitBounds(pts, { padding: [40, 40], maxZoom: 13 });
  fit();
  ui.fitMap = fit;
  setTimeout(() => map?.invalidateSize(), 50);
}

// ---------- sheets ----------
function sheet(html, onMount) {
  const root = $('#sheet-root');
  root.innerHTML = `<div class="backdrop"><div class="sheet"><div class="grab"></div>${html}</div></div>`;
  const close = () => { root.innerHTML = ''; render(); };
  $('.backdrop', root).onclick = e => { if (e.target.classList.contains('backdrop')) close(); };
  root.querySelectorAll('[data-close]').forEach(b => b.onclick = close);
  onMount?.($('.sheet', root), close);
}

const opts = (pairs, sel) => pairs.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(sel ?? '') ? 'selected' : ''}>${esc(l)}</option>`).join('');
const stayOpts = sel => opts([['', 'Any stay'], ...S.stays.map(s => [s.id, s.name])], sel);
const memberOpts = (sel, none = 'Nobody yet') => opts([['', none], ...S.members.map(m => [m.id, `${m.emoji} ${m.name}`])], sel);
const dayOpts = sel => opts(tripDays().map(d => [d, fmtDay(d)]), sel);
const slotOpts = sel => opts(SLOTS.map(s => [s.id, `${s.icon} ${s.label}`]), sel);

function ideaForm(draft, { title = 'New idea', saveLabel = 'Post idea' } = {}) {
  const sim = draft.id ? [] : similarIdeas(draft.title);
  sheet(`
    <h2>${title}</h2>
    ${sim.length ? `<div class="card" style="background:var(--ember-soft);border:0;padding:10px">
      Looks similar to ${sim.map(s => `<b>${esc(s.title)}</b>`).join(', ')}.
      <div class="row" style="margin-top:6px">${sim.slice(0, 2).map(s => `<button class="btn small" data-upvote="${s.id}">👍 Vote “${esc(s.title)}” instead</button>`).join('')}</div>
    </div>` : ''}
    <label>Title</label><input id="f-title" value="${esc(draft.title)}">
    <label>Description</label><textarea id="f-desc" rows="3">${esc(draft.description)}</textarea>
    <div class="grid2">
      <div><label>Type</label><select id="f-kind">${opts([['activity', '🥾 Activity'], ['restaurant', '🍽️ Eat out'], ['food', '🧀 Cook / buy']], draft.kind)}</select></div>
      <div><label>Stay</label><select id="f-stay">${stayOpts(draft.stay_id)}</select></div>
      <div><label>Duration</label><input id="f-dur" value="${esc(draft.duration)}" placeholder="2 h"></div>
      <div><label>Cost</label><input id="f-cost" value="${esc(draft.cost)}" placeholder="free"></div>
      <div><label>Dogs</label><select id="f-dogs">${opts([['unknown', '🤷 Not sure'], ['yes', '🐕 Dogs ok'], ['no', '🚫 No dogs']], draft.dogs)}</select></div>
      <div><label>Weather</label><select id="f-weather">${opts([['any', 'Any weather'], ['snow', '❄️ Needs snow'], ['dry', '☀️ Dry only']], draft.weather)}</select></div>
    </div>
    <label>Place</label><input id="f-place" value="${esc(draft.place)}" placeholder="Titisee, Germany">
    <label>Link</label><input id="f-url" value="${esc(draft.url)}" placeholder="https://…">
    <p class="muted">${draft.lat != null ? '📍 Location found' : 'No pin yet: it will be looked up from “Place”.'}</p>
    <div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn ember" id="f-save">${saveLabel}</button></div>
  `, (el, close) => {
    el.querySelectorAll('[data-upvote]').forEach(b => b.onclick = async () => {
      await act(() => api('POST', `/api/ideas/${b.dataset.upvote}/vote`, { value: 1 }), 'Voted 👍');
      ls.del('draft'); close();
    });
    $('#f-save', el).onclick = async () => {
      const place = $('#f-place', el).value.trim();
      const body = {
        title: $('#f-title', el).value.trim(), description: $('#f-desc', el).value.trim(),
        kind: $('#f-kind', el).value, stay_id: $('#f-stay', el).value ? Number($('#f-stay', el).value) : null,
        duration: $('#f-dur', el).value, cost: $('#f-cost', el).value, dogs: $('#f-dogs', el).value,
        weather: $('#f-weather', el).value, place, url: $('#f-url', el).value.trim(),
        lat: draft.lat ?? null, lng: draft.lng ?? null,
      };
      if (place && place !== draft.place) { body.lat = null; body.lng = null; }
      if (place && body.lat == null) {
        const g = await api('POST', '/api/geocode', { q: place }).catch(() => ({}));
        if (g.lat != null) { body.lat = g.lat; body.lng = g.lng; }
      }
      await act(() => draft.id ? api('PATCH', `/api/ideas/${draft.id}`, body) : api('POST', '/api/ideas', body), draft.id ? 'Saved' : 'Posted 🎉');
      if (!draft.id) ls.del('draft');
      close();
    };
  });
}

function scheduleForm(x) {
  const isNew = !x.id;
  const ideasList = S.ideas.filter(i => !i.archived);
  sheet(`
    <h2>${isNew ? 'Add to plan' : 'Edit plan item'}</h2>
    <div class="grid2">
      <div><label>Day</label><select id="s-date">${dayOpts(x.date)}</select></div>
      <div><label>When</label><select id="s-slot">${slotOpts(x.slot)}</select></div>
    </div>
    <label>Type</label><select id="s-kind">${opts(Object.entries(ITEM_KINDS), x.kind)}</select>
    ${isNew ? `<label>From an idea (optional)</label><select id="s-idea">${opts([['', '–'], ...ideasList.map(i => [i.id, `${i.score} pts · ${i.title}`])], x.idea_id)}</select>` : ''}
    <label>Title</label><input id="s-title" value="${esc(x.title)}" placeholder="e.g. Raclette night, Nap & board games">
    <label>Note</label><input id="s-note" value="${esc(x.note)}" placeholder="meet 10:00 at the car">
    <div id="s-cook-wrap"><label>Who cooks</label><select id="s-cook">${memberOpts(x.cook_id, '–')}</select></div>
    <label>Who joins (none = everyone)</label>
    <div class="emoji-grid" id="s-who">${S.members.map(m => `<button data-m="${m.id}" class="${x.participants?.includes(m.id) ? 'on' : ''}" title="${esc(m.name)}">${m.emoji}</button>`).join('')}</div>
    ${!isNew && x.kind === 'meal' && S.ai ? '<button class="btn light block" id="s-shop" style="margin-top:12px">🛒 Make shopping list for the bring list</button>' : ''}
    <div class="actions">
      ${isNew ? '<button class="btn ghost" data-close>Cancel</button>' : '<button class="btn danger" id="s-del">Delete</button>'}
      <button class="btn ember" id="s-save">Save</button>
    </div>
  `, (el, close) => {
    const who = new Set(x.participants || []);
    el.querySelectorAll('#s-who button').forEach(b => b.onclick = () => {
      const id = Number(b.dataset.m);
      who.has(id) ? who.delete(id) : who.add(id);
      b.classList.toggle('on', who.has(id));
    });
    const kindSel = $('#s-kind', el), cookWrap = $('#s-cook-wrap', el);
    const syncKind = () => { cookWrap.style.display = kindSel.value === 'meal' ? '' : 'none'; };
    kindSel.onchange = syncKind; syncKind();
    $('#s-slot', el).onchange = e => { if (MEAL_SLOTS.includes(e.target.value) && isNew) { kindSel.value = 'meal'; syncKind(); } };
    const ideaSel = $('#s-idea', el);
    if (ideaSel) ideaSel.onchange = () => {
      const i = S.ideas.find(y => y.id === Number(ideaSel.value));
      if (i) { $('#s-title', el).value = i.title; kindSel.value = i.kind === 'activity' ? 'activity' : 'meal'; syncKind(); }
    };
    $('#s-save', el).onclick = async () => {
      const body = {
        date: $('#s-date', el).value, slot: $('#s-slot', el).value, kind: kindSel.value,
        title: $('#s-title', el).value.trim(), note: $('#s-note', el).value.trim(),
        cook_id: kindSel.value === 'meal' && $('#s-cook', el).value ? Number($('#s-cook', el).value) : null,
        participants: [...who],
      };
      if (ideaSel) body.idea_id = ideaSel.value ? Number(ideaSel.value) : null;
      if (!body.title) return toast('Give it a title', true);
      await act(() => isNew ? api('POST', '/api/schedule', body) : api('PATCH', `/api/schedule/${x.id}`, body), 'Planned 📅');
      ui.day = body.date;
      close();
    };
    $('#s-del', el)?.addEventListener('click', async () => { await act(() => api('DELETE', `/api/schedule/${x.id}`), 'Removed'); close(); });
    $('#s-shop', el)?.addEventListener('click', async e => {
      e.target.innerHTML = '<span class="spinner"></span> Thinking…';
      try {
        const dish = x.title.replace(/^(cook|kochen|cuisiner)\s*:\s*/i, '');
        const r = await api('POST', '/api/ai/shopping', { dish, people: S.members.length || 4 });
        previewBring(r.items.map(i => ({ ...i, category: 'food', assignee_id: x.cook_id, note: dish })), `Shopping: ${dish}`);
      } catch (err) { toast(err.message, true); e.target.textContent = '🛒 Try again'; }
    });
  });
}

function previewBring(items, title = 'Add to bring list') {
  if (!items.length) return toast('Nothing found to add', true);
  sheet(`
    <h2>${esc(title)}</h2>
    <p class="muted">Untick what you don't need, tap the face to change who brings it.</p>
    <div class="card" style="padding:4px 14px">
      ${items.map((b, n) => `<div class="bring-row">
        <button class="check on" data-pick="${n}">✓</button>
        <div class="grow"><div class="t">${esc(b.item)}</div><div class="muted">${CATS[b.category] || ''}${b.qty ? ` · ${esc(b.qty)}` : ''}</div></div>
        <select data-who="${n}" style="width:auto">${memberOpts(b.assignee_id, '❔')}</select>
      </div>`).join('')}
    </div>
    <div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn ember" id="p-add">Add</button></div>
  `, (el, close) => {
    const keep = new Set(items.map((_, n) => n));
    el.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => {
      const n = Number(b.dataset.pick);
      keep.has(n) ? keep.delete(n) : keep.add(n);
      b.classList.toggle('on', keep.has(n)); b.textContent = keep.has(n) ? '✓' : '';
    });
    $('#p-add', el).onclick = async () => {
      const chosen = items.map((b, n) => ({ ...b, assignee_id: Number(el.querySelector(`[data-who="${n}"]`).value) || null })).filter((_, n) => keep.has(n));
      await act(() => api('POST', '/api/bring', { items: chosen }), `Added ${chosen.length} items 🎒`);
      close();
    };
  });
}

function bringForm(b = {}) {
  const isNew = !b.id;
  sheet(`
    <h2>${isNew ? 'Add item' : 'Edit item'}</h2>
    <label>Item</label><input id="b-item" value="${esc(b.item)}" placeholder="Raclette cheese">
    <div class="grid2">
      <div><label>Amount</label><input id="b-qty" value="${esc(b.qty)}" placeholder="1 kg"></div>
      <div><label>Category</label><select id="b-cat">${opts(Object.entries(CATS), b.category || 'other')}</select></div>
    </div>
    <label>Who brings it</label><select id="b-who">${memberOpts(b.assignee_id ?? (isNew ? S.me : ''))}</select>
    <label>Note</label><input id="b-note" value="${esc(b.note)}">
    <div class="actions">
      ${isNew ? '<button class="btn ghost" data-close>Cancel</button>' : '<button class="btn danger" id="b-del">Delete</button>'}
      <button class="btn ember" id="b-save">Save</button>
    </div>
  `, (el, close) => {
    $('#b-save', el).onclick = async () => {
      const body = { item: $('#b-item', el).value.trim(), qty: $('#b-qty', el).value, category: $('#b-cat', el).value, assignee_id: Number($('#b-who', el).value) || null, note: $('#b-note', el).value };
      if (!body.item) return toast('What is it?', true);
      await act(() => isNew ? api('POST', '/api/bring', body) : api('PATCH', `/api/bring/${b.id}`, body));
      close();
    };
    $('#b-del', el)?.addEventListener('click', async () => { await act(() => api('DELETE', `/api/bring/${b.id}`), 'Removed'); close(); });
  });
}

function settingsSheet() {
  const m = me();
  sheet(`
    <h2>⚙️ Trip settings</h2>
    <label>Trip name</label><input id="t-name" value="${esc(S.trip_name)}">
    <div class="section-title">Stays (Airbnbs)</div>
    ${S.stays.map(s => `
      <div class="card" data-stay-card="${s.id}">
        <input data-f="name" value="${esc(s.name)}" placeholder="Name">
        <label>Address</label>
        <div class="row"><input data-f="address" value="${esc(s.address)}" placeholder="Street, town"><button class="btn small light" data-geo="${s.id}">📍</button></div>
        <div class="muted" data-geo-status="${s.id}">${s.lat != null ? `Pin set (${s.lat.toFixed(4)}, ${s.lng.toFixed(4)})` : 'No pin yet: tap 📍 after entering the address'}</div>
        <div class="grid2">
          <div><label>Check-in</label><input type="date" data-f="start_date" value="${esc(s.start_date)}"></div>
          <div><label>Check-out</label><input type="date" data-f="end_date" value="${esc(s.end_date)}"></div>
        </div>
        <div class="row" style="margin-top:10px"><button class="btn small danger" data-del-stay="${s.id}">Remove</button><button class="btn small right" data-save-stay="${s.id}">Save stay</button></div>
      </div>`).join('')}
    <button class="btn light block" id="add-stay">＋ Add stay</button>
    <div class="section-title">You</div>
    <div class="card"><div class="row"><span style="font-size:1.6rem">${m?.emoji}</span><b class="grow">${esc(m?.name)}</b><button class="btn small ghost" id="logout">Switch person</button></div></div>
    ${DEMO ? '<button class="btn light block" id="demo-reset">↺ Reset sample data</button>' : ''}
    <p class="muted">Install: Chrome menu ⋮ → “Add to Home screen”.</p>
    <div class="actions"><button class="btn ghost" data-close>Close</button><button class="btn ember" id="t-save">Save name</button></div>
  `, (el, close) => {
    $('#t-save', el).onclick = async () => { await act(() => api('PATCH', '/api/trip', { trip_name: $('#t-name', el).value }), 'Saved'); close(); };
    const fields = id => {
      const card = el.querySelector(`[data-stay-card="${id}"]`);
      const o = {};
      card.querySelectorAll('[data-f]').forEach(i => { o[i.dataset.f] = i.value; });
      return o;
    };
    el.querySelectorAll('[data-geo]').forEach(b => b.onclick = async () => {
      const id = b.dataset.geo, f = fields(id), status = el.querySelector(`[data-geo-status="${id}"]`);
      status.textContent = 'Looking up…';
      const g = await api('POST', '/api/geocode', { q: f.address || f.name }).catch(e => ({ error: e.message }));
      if (g.lat == null) { status.textContent = 'Not found: try “town, country”'; return; }
      await api('PATCH', `/api/stays/${id}`, { ...f, lat: g.lat, lng: g.lng });
      status.textContent = `Pin set (${g.lat.toFixed(4)}, ${g.lng.toFixed(4)}) ✓`;
      refresh();
    });
    el.querySelectorAll('[data-save-stay]').forEach(b => b.onclick = async () => {
      const f = fields(b.dataset.saveStay);
      if (f.start_date && f.end_date && f.end_date <= f.start_date) return toast('Check-out must be after check-in', true);
      await act(() => api('PATCH', `/api/stays/${b.dataset.saveStay}`, f), 'Stay saved');
      ui.day = null;
    });
    el.querySelectorAll('[data-del-stay]').forEach(b => b.onclick = async () => {
      if (!(await ask('Remove this stay?', 'Remove'))) return;
      await act(() => api('DELETE', `/api/stays/${b.dataset.delStay}`));
      settingsSheet();
    });
    $('#add-stay', el).onclick = async () => { await act(() => api('POST', '/api/stays', { name: 'New stay' })); settingsSheet(); };
    $('#demo-reset', el)?.addEventListener('click', async () => { window.DEMO_RESET(); ui.day = null; await refresh(); close(); toast('Sample data reset'); });
    $('#logout', el).onclick = () => { store.token = null; S = null; ls.del('state'); $('#sheet-root').innerHTML = ''; render(); };
  });
}

/** In-app yes/no dialog (window.confirm is blocked in some contexts). */
function ask(question, yes = 'Delete') {
  return new Promise(resolve => {
    const root = $('#sheet-root');
    const wrap = document.createElement('div');
    wrap.className = 'backdrop';
    wrap.style.zIndex = 950;
    wrap.innerHTML = `<div class="sheet"><div class="grab"></div><h2>${esc(question)}</h2>
      <div class="actions"><button class="btn ghost" data-a="0">Cancel</button><button class="btn danger" data-a="1">${esc(yes)}</button></div></div>`;
    root.append(wrap);
    wrap.onclick = e => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === undefined && e.target !== wrap) return;
      wrap.remove();
      resolve(a === '1');
    };
  });
}

function menu(title, buttons) {
  sheet(`<h2>${esc(title)}</h2>${buttons.map((b, n) => `<button class="btn ${b.cls || 'light'} block" style="margin-bottom:8px" data-m="${n}">${b.label}</button>`).join('')}
    <button class="btn ghost block" data-close>Cancel</button>`, (el, close) => {
    el.querySelectorAll('[data-m]').forEach(btn => btn.onclick = async () => {
      const b = buttons[Number(btn.dataset.m)];
      try { await b.run(); } catch {} finally { if (!b.keep) close(); }
    });
  });
}

// ---------- events ----------
document.addEventListener('click', async e => {
  const t = e.target.closest('button, [data-bedit]');
  if (!t || t.closest('#sheet-root')) return;
  const d = t.dataset;

  if (d.tab) { ui.tab = d.tab; ls.set('tab', d.tab); render(); window.scrollTo(0, 0); return; }
  if (d.stay) { ui.stayFilter = d.stay; return render(); }
  if (d.kind) { ui.kindFilter = d.kind; return render(); }
  if (d.day) { ui.day = d.day; return render(); }
  if (d.mapday) { ui.day = d.mapday; return render(); }
  if (d.bfilter) { ui.bringFilter = d.bfilter; return render(); }

  if (d.vote) {
    const i = S.ideas.find(x => x.id === Number(d.vote));
    const v = Number(d.v);
    return act(() => api('POST', `/api/ideas/${d.vote}/vote`, { value: myVote(i).value === v ? 0 : v }));
  }
  if (d.star) return act(() => api('POST', `/api/ideas/${d.star}/star`), '⭐ is your must-do for this stay');
  if (d.scheduleIdea) {
    const i = S.ideas.find(x => x.id === Number(d.scheduleIdea));
    if (!tripDays().length) return toast('Set stay dates in ⚙️ first', true);
    const days = tripDays();
    const firstDay = (i.stay_id && days.find(x => stayForDay(x)?.id === i.stay_id)) || ui.day || days[0];
    return scheduleForm({ date: firstDay, slot: i.kind === 'activity' ? 'afternoon' : 'dinner', kind: i.kind === 'activity' ? 'activity' : 'meal', title: i.title, idea_id: i.id, participants: [] });
  }
  if (d.ideaMenu) {
    const i = S.ideas.find(x => x.id === Number(d.ideaMenu));
    return menu(i.title, [
      { label: '✏️ Edit', run: () => ideaForm(i, { title: 'Edit idea', saveLabel: 'Save' }), keep: true },
      { label: i.archived ? '♻️ Bring back' : '🗄️ Archive (not this time)', run: () => act(() => api('POST', `/api/ideas/${i.id}/archive`, { archived: !i.archived })) },
      { label: '🗑️ Delete', cls: 'danger', run: async () => (await ask('Delete this idea for everyone?')) && act(() => api('DELETE', `/api/ideas/${i.id}`), 'Deleted') },
    ]);
  }
  if (d.addSlot) {
    return scheduleForm({ date: ui.day, slot: d.addSlot, kind: MEAL_SLOTS.includes(d.addSlot) ? 'meal' : 'activity', title: '', participants: [] });
  }
  if (d.itemMenu) return scheduleForm(S.schedule.find(x => x.id === Number(d.itemMenu)));
  if (d.joinItem) {
    const x = S.schedule.find(y => y.id === Number(d.joinItem));
    const p = new Set(x.participants);
    p.has(S.me) ? p.delete(S.me) : p.add(S.me);
    return act(() => api('PATCH', `/api/schedule/${x.id}`, { participants: [...p] }));
  }
  if (d.bdone) {
    const b = S.bring.find(x => x.id === Number(d.bdone));
    return act(() => api('PATCH', `/api/bring/${b.id}`, { done: !b.done }));
  }
  if (d.bedit) return bringForm(S.bring.find(x => x.id === Number(d.bedit)));
  if (d.bwho) {
    const b = S.bring.find(x => x.id === Number(d.bwho));
    return menu(`Who brings ${b.item}?`, [
      ...S.members.map(m => ({ label: `${m.emoji} ${m.name}`, cls: m.id === b.assignee_id ? '' : 'light', run: () => act(() => api('PATCH', `/api/bring/${b.id}`, { assignee_id: m.id })) })),
      { label: '❔ Nobody yet', run: () => act(() => api('PATCH', `/api/bring/${b.id}`, { assignee_id: null })) },
    ]);
  }

  switch (d.act) {
    case 'settings': return settingsSheet();
    case 'archived': ui.showArchived = !ui.showArchived; return render();
    case 'manual-idea': return ideaForm({ title: $('#magic')?.value.trim() || '', kind: 'activity', dogs: 'unknown', weather: 'any' });
    case 'magic': {
      const text = $('#magic').value.trim();
      if (!text) return toast('Paste a link or type something first', true);
      t.disabled = true; t.innerHTML = '<span class="spinner"></span> Reading…';
      try {
        const draft = await api('POST', '/api/ai/idea', { text });
        ideaForm(draft, { title: '✨ Check & post' });
      } catch (err) { toast(err.message, true); }
      t.disabled = false; t.innerHTML = '✨ Add idea';
      return;
    }
    case 'bring-manual': return bringForm();
    case 'bring-magic': {
      const text = $('#bring-magic').value.trim();
      if (!text) return toast('Type what people bring', true);
      t.disabled = true; t.innerHTML = '<span class="spinner"></span> Sorting…';
      try { const r = await api('POST', '/api/ai/bring', { text }); previewBring(r.items); }
      catch (err) { toast(err.message, true); }
      t.disabled = false; t.innerHTML = '✨ Add to list';
      return;
    }
    case 'suggest-day': {
      t.disabled = true; t.innerHTML = '<span class="spinner"></span> Planning…';
      try {
        const r = await api('POST', '/api/ai/plan', { date: ui.day });
        if (!r.items.length) toast('No free slots or ideas to fill', true);
        else previewPlan(r.items);
      } catch (err) { toast(err.message, true); }
      t.disabled = false; t.innerHTML = '✨ Suggest the free slots of this day';
      return;
    }
    case 'checkin': return checkin();
    case 'fit': return ui.fitMap?.();
  }
});

function previewPlan(items) {
  sheet(`
    <h2>✨ Suggestion for ${fmtDay(ui.day)}</h2>
    <p class="muted">Untick what you don't want.</p>
    <div class="card" style="padding:4px 14px">
      ${items.map((x, n) => `<div class="bring-row">
        <button class="check on" data-pick="${n}">✓</button>
        <div class="grow"><div class="t">${SLOTS.find(s => s.id === x.slot).icon} ${esc(x.title)}</div>
        <div class="muted">${SLOTS.find(s => s.id === x.slot).label}${x.note ? ` · ${esc(x.note)}` : ''}</div></div>
      </div>`).join('')}
    </div>
    <div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn ember" id="pp-add">Add to plan</button></div>
  `, (el, close) => {
    const keep = new Set(items.map((_, n) => n));
    el.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => {
      const n = Number(b.dataset.pick);
      keep.has(n) ? keep.delete(n) : keep.add(n);
      b.classList.toggle('on', keep.has(n)); b.textContent = keep.has(n) ? '✓' : '';
    });
    $('#pp-add', el).onclick = async () => {
      await act(async () => { for (const [n, x] of items.entries()) if (keep.has(n)) await api('POST', '/api/schedule', { ...x, participants: [] }); }, 'Day planned 📅');
      close();
    };
  });
}

function checkin() {
  const d = ui.day;
  const planned = S.schedule.filter(s => s.date === todayIso() || s.date === d).map(s => s.title);
  sheet(`
    <h2>📍 Where are you?</h2>
    <input id="c-text" placeholder="e.g. at the lake with the dogs" list="c-list">
    <datalist id="c-list">${[...new Set([...planned, ...S.stays.map(s => s.name)])].map(t => `<option value="${esc(t)}">`).join('')}</datalist>
    <p class="muted">Your phone location is shared once, only when you tap this.</p>
    <div class="actions"><button class="btn ghost" id="c-nogps">Text only</button><button class="btn ember" id="c-gps">📍 Share location</button></div>
  `, (el, close) => {
    const send = async pos => {
      await act(() => api('POST', '/api/checkin', { text: $('#c-text', el).value.trim(), lat: pos?.coords.latitude, lng: pos?.coords.longitude }), 'Checked in');
      close();
    };
    $('#c-nogps', el).onclick = () => send(null);
    $('#c-gps', el).onclick = e => {
      e.target.innerHTML = '<span class="spinner"></span>';
      navigator.geolocation.getCurrentPosition(send, () => { toast('Could not get location, sent text only', true); send(null); }, { enableHighAccuracy: true, timeout: 10000 });
    };
  });
}

// ---------- boot ----------
window.addEventListener('online', refresh);
window.addEventListener('offline', () => { online = false; if (!isBusy()) render(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
setInterval(() => { if (!document.hidden) refresh(); }, 15000);
if (!DEMO && 'serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});

// Share target: Android "Share → Trip Planner" drops text/url into the idea box
const shared = new URLSearchParams(location.search);
if (shared.has('text') || shared.has('url') || shared.has('title')) {
  const text = [shared.get('title'), shared.get('text'), shared.get('url')].filter(Boolean).join(' ');
  ls.set('draft', text);
  ui.tab = 'ideas';
  history.replaceState(null, '', '/');
}

render();
refresh();
