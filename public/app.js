import { rejoinLink, rejoinToken } from './rejoin.js';
import { groupIds, splitGroups, personalList, itemKey } from './group.js';
// Trip Planner PWA client (vanilla JS, no build step)
import { icon } from './icons.js';
import { isCoords, placeOf, navName, isMapsLink, autoMapsUrl, mapsLinkOf, goUrl, parkingUrl, navUrl, mapUrl as gmaps } from './places.js';
import { dayStops, dayRoute, homes, numbers, inOrder, townOf } from './day.js';
import { dishName, chefkochSearch, siteOf, filledMark } from './recipes.js';
import { isFood, planKind, slotsOf } from './kinds.js';
import { isBuy, balances, settle, euro, toCents } from './costs.js';
import { setupSpeech, speak as talk, hush, listen, canListen } from './speech.js';
import { komootRoute, isHike, komootFind } from './komoot.js';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Fixed rhythm of every day: meal, activity, meal, activity, meal, activity
const SLOTS = [
  { id: 'breakfast', label: 'Breakfast', icon: 'coffee', meal: true },
  { id: 'morning', label: 'Morning', icon: 'sun' },
  { id: 'lunch', label: 'Lunch', icon: 'sandwich', meal: true },
  { id: 'afternoon', label: 'Afternoon', icon: 'day' },
  { id: 'dinner', label: 'Dinner', icon: 'soup', meal: true },
  { id: 'evening', label: 'Evening', icon: 'moon' },
];
const hasDogs = () => !!S?.trip?.dogs;
const isMeal = slot => SLOTS.find(s => s.id === slot)?.meal || false;
const TYPES = [['activity', 'Things to do'], ['culture', 'Culture'], ['home', 'At home'], ['restaurant', 'Eat out'], ['food', 'Cook together']];
const KIND = { activity: { icon: 'hike', label: 'Activity' }, culture: { icon: 'culture', label: 'Culture' }, home: { icon: 'rest', label: 'At home' }, restaurant: { icon: 'food', label: 'Eat out' }, food: { icon: 'cook', label: 'Cook / buy' } };
const ITEM_KINDS = { activity: ['hike', 'Activity'], meal: ['soup', 'Meal'], downtime: ['rest', 'At home / downtime'], travel: ['travel', 'Travel'] };
const isCulture = x => x.kind === 'activity' && S.ideas.find(i => i.id === x.idea_id)?.kind === 'culture';
const kindIcon = x => (x.auto || (isCulture(x) ? 'culture' : ITEM_KINDS[x.kind]?.[0]) || 'hike');
const badge = k => (isFood(k) || k === 'meal' ? 'food' : k === 'downtime' ? 'home' : k);
const WX = { sun: ['day', 'Sunny'], cloud: ['cloud', 'Cloudy'], rain: ['rain', 'Rain'], snow: ['snow', 'Snow'] };
const WX_NEAR = { breakfast: 'morning', lunch: 'afternoon', dinner: 'evening' };
const wx = (d, slot = 'day') => S?.weather?.[d]?.[slot] || S?.weather?.[d]?.[WX_NEAR[slot]] || null;
const wxBadge = (k, withLabel = true) => k ? `<span class="wx wx-${k}" title="${WX[k][1]}">${icon(WX[k][0])}${withLabel ? WX[k][1] : `<span class="sr">${WX[k][1]}</span>`}</span>` : '';
const CATS = { food: 'Food', gear: 'Gear', dogs: 'Dogs', other: 'Other' };
const EMOJIS = ['🦊', '🐻', '🦉', '🐺', '🦌', '🐿️', '🐧', '🦔', '🐸', '🐙', '🌲', '⛄'];

// Every trip has its own address and its own memory on the phone. The first one also lives at /.
const TRIP = /^\/trip\/(\w+)/.exec(location.pathname)?.[1] || '1';
const BASE = location.pathname.startsWith('/trip/') ? `/trip/${TRIP}` : '';
const SHARED = new Set(['easy', 'voice', 'install-asked']); // the same in all trips and the family app
const mine = k => (TRIP === '1' || SHARED.has(k) ? k : `${TRIP}:${k}`);
const ls = {
  get: k => { try { return localStorage.getItem(mine(k)); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(mine(k), v); } catch {} },
  del: k => { try { localStorage.removeItem(mine(k)); } catch {} },
};
const DEMO = typeof window.DEMO_API === 'function';
/** The family app, if this phone uses it. */
const homeUrl = () => { try { return DEMO ? window.DEMO_HOME : (localStorage.getItem('home-key') || (TRIP === '1' && me()?.admin)) && '/home'; } catch { return null; } };
const store = {
  get token() { return ls.get('token'); },
  set token(v) { v ? ls.set('token', v) : ls.del('token'); },
};

let S = null; // server state
const ui = { tab: ls.get('tab') || 'ideas', stayFilter: 'all', showArchived: false, day: null, othersOpen: false };
let online = navigator.onLine;
let map = null;
try { S = JSON.parse(ls.get('state') || 'null'); } catch { S = null; }

// ---------- easy view ----------
const isEasy = () => ls.get('easy') === '1';
function setEasy(on) {
  on ? ls.set('easy', '1') : ls.del('easy');
  document.documentElement.classList.toggle('easy', on);
}
setEasy(isEasy());

// ---------- views follow the date: planning before the trip, Today first during it ----------
/** The Ask button is on every screen, unless somebody switched it off. */
const askOn = () => isEasy() || ls.get('voice') !== '0';
const MODE_TABS = {
  planning: [['ideas', 'idea', 'Ideas'], ['plan', 'plan', 'Plan'], ['bring', 'list', 'Lists'], ['map', 'map', 'Map']],
  trip: [['today', 'sun', 'Today'], ['plan', 'plan', 'Plan'], ['bring', 'list', 'Lists'], ['map', 'map', 'Map'], ['ideas', 'idea', 'Ideas']],
};
function autoMode() {
  const days = S ? tripDays() : [];
  return days.length && todayIso() >= days[0] && todayIso() <= days.at(-1) ? 'trip' : 'planning';
}
const mode = () => (ui.previewTrip ? 'trip' : autoMode()); // the preview lasts until the app is closed
ls.del('mode'); // older versions stored a choice
let shownMode = null, shownDay = null;
/** The trip starts, ends, or the app is opened during it: go to the first tab, on today. */
function followDate() {
  const m = mode(), today = todayIso();
  if (m !== shownMode && (shownMode || m === 'trip') && !ui.keepTab) { ui.tab = MODE_TABS[m][0][0]; ls.set('tab', ui.tab); }
  if (shownDay && today !== shownDay && ui.day === shownDay) ui.day = null; // past midnight
  ui.keepTab = false; shownMode = m; shownDay = today;
}

// ---------- speech ----------
setupSpeech({
  can: () => S?.voice || {},
  post: async (path, body, type) => {
    const res = await fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': type, 'x-token': store.token || '' }, body, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`Error ${res.status}`);
    return res;
  },
});
const speak = text => talk(text).then(ok => { if (!ok) toast('Read aloud is not available on this phone', true); });
let rec = null;
let micBlocked = false; // remember a refusal: say it once, then stop trying
/** Toggle dictation into a textarea. Falls back to the keyboard's own mic. */
function dictate(textarea, btn) {
  if (rec) { rec.stop(); return; }
  if (!canListen()) { textarea.focus(); return toast('Tap the mic on your keyboard to talk'); }
  const startText = textarea.value ? textarea.value.trim() + ' ' : '';
  const wide = btn.classList.contains('mic-wide');
  const label = html => { if (wide) btn.innerHTML = html; };
  if (wide) btn.dataset.idle ||= btn.innerHTML;
  btn.classList.add('live'); btn.setAttribute('aria-label', 'Stop talking');
  label(`${icon('x')} Listening… tap when done`);
  rec = listen({
    onText: t => { textarea.value = startText + t; textarea.dispatchEvent(new Event('input', { bubbles: true })); },
    onLevel: v => btn.style.setProperty('--lv', v),
    onWait: () => label('<span class="spinner"></span> One moment…'),
    onEnd: ({ error }) => {
      rec = null; btn.classList.remove('live'); btn.setAttribute('aria-label', 'Start talking');
      label(btn.dataset.idle);
      if (error === 'blocked') { if (!micBlocked) toast('Microphone blocked: use the mic on your keyboard', true); micBlocked = true; textarea.focus(); }
      else if (error === 'failed') toast("That didn't work, please try again", true);
    },
  });
}

// ---------- api ----------
async function api(method, path, body) {
  if (DEMO) return window.DEMO_API(method, path, body instanceof Blob ? body : body && JSON.parse(JSON.stringify(body)));
  const photo = body instanceof Blob;
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': photo ? body.type : 'application/json', 'x-token': store.token || '' },
    body: photo ? body : body ? JSON.stringify(body) : undefined,
  }).catch(() => { throw new Error('No connection, try again when you have signal'); });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/api/join') { store.token = null; S = null; ls.del('state'); render(); throw new Error(data.error || 'Please join again'); }
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

/**
 * Fetch fresh state and redraw if it changed.
 * force: the user's own action, redraw now (unless a sheet is open; closing it redraws).
 * Otherwise (someone else's change) wait while the user is typing, talking or moving the map, then redraw.
 */
let pendingRender = false;
let refreshSeq = 0; // only the newest answer counts, late ones are dropped
let forceNext = false;
async function refresh({ force = false } = {}) {
  if (!store.token) return;
  forceNext ||= force;
  const seq = ++refreshSeq;
  const before = JSON.stringify(S) + online;
  let fresh = null, ok = false;
  try { fresh = await api('GET', '/api/state'); ok = true; } catch { /* offline */ }
  if (!store.token || seq !== refreshSeq) return;
  force = forceNext; forceNext = false;
  online = ok;
  if (ok) { S = fresh; ls.set('state', JSON.stringify(S)); }
  if (JSON.stringify(S) + online === before && !pendingRender) return;
  if (ui.setupView && !S?.trip?.setup_done) return; // don't wipe the onboarding form; it redraws itself
  const sheetOpen = $('#sheet-root').children.length > 0;
  if (sheetIdea && !cancelAsk) ideaSheet(sheetIdea.id, sheetIdea.opt);
  if (sheetOpen || (!force && isBusy())) { pendingRender = !sheetOpen || pendingRender; return; }
  pendingRender = false;
  render();
}

/** Show the result of a tap at once, tell the server after; if that fails the real state comes back. */
async function quick(change, send, okMsg, undo) {
  refreshSeq++; // an answer already on its way is older than this tap
  navigator.vibrate?.(8);
  const old = JSON.stringify(S);
  change();
  if (sheetIdea) ideaSheet(sheetIdea.id, sheetIdea.opt); else if (!$('#sheet-root').children.length) render();
  try { await send(); if (okMsg) toast(okMsg, false, undo); }
  catch (e) { toast(e.message, true); S = JSON.parse(old); if (sheetIdea) ideaSheet(sheetIdea.id, sheetIdea.opt); else if (!$('#sheet-root').children.length) render(); }
  await refresh({ force: true });
}

async function act(fn, okMsg) {
  try {
    const r = await fn();
    sheetDirty = false;
    if (okMsg) toast(okMsg);
    await refresh({ force: true });
    return r;
  } catch (e) { toast(e.message, true); throw e; }
}

const isBusy = () => {
  const a = document.activeElement;
  return dragging || rec || (a && ['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName)) || !!$('.leaflet-popup');
};
// redraw postponed remote changes as soon as the user is done typing
document.addEventListener('focusout', () => setTimeout(() => { if (pendingRender && !isBusy() && !$('#sheet-root').children.length) { pendingRender = false; render(); } }, 50));

// Live updates: the server pushes a ping on every change by anyone (Server-Sent Events)
let live = null;
function connectLive() {
  if (DEMO) { window.DEMO_CHANGED = () => refresh(); window.DEMO_NOTICE = msg => toast(msg); return; }
  live?.close(); // one connection, also after opening another link
  if (!('EventSource' in window) || !store.token) return;
  const es = live = new EventSource(`${BASE}/api/events?token=${encodeURIComponent(store.token)}`);
  let t = null;
  es.onmessage = () => { clearTimeout(t); t = setTimeout(() => refresh(), 150); };
  es.onopen = () => refresh();
}

function toast(msg, err = false, undo = null) {
  const el = document.createElement('div');
  el.append(msg);
  el.setAttribute('role', err ? 'alert' : 'status');
  if (err) el.className = 'err';
  if (undo) {
    const b = document.createElement('button');
    b.textContent = 'Undo';
    b.onclick = () => { el.remove(); undo(); };
    el.append(b);
  }
  $('#toast').replaceChildren(el); // one at a time
  setTimeout(() => el.remove(), err || undo ? 4500 : 2600);
}

// ---------- helpers ----------
const me = () => S?.members.find(m => m.id === S.me);
const member = id => S?.members.find(m => m.id === id);
const face = id => member(id)?.emoji || '❔';
const stay = id => S?.stays.find(s => s.id === id);
const stayColor = s => `var(--stay-${Math.max(0, S.stays.indexOf(s)) % 3})`;
const fmtDay = (d, long) => new Date(d + 'T12:00').toLocaleDateString('en-GB', long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' });
const todayIso = () => { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
const addDays = (d, n) => { const x = new Date(d + 'T12:00'); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const ago = iso => {
  if (!iso) return '';
  const min = Math.round((Date.now() - new Date(iso.replace(' ', 'T') + 'Z')) / 60000);
  return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : min < 1440 ? `${Math.round(min / 60)} h ago` : `${Math.round(min / 1440)} d ago`;
};
const pts = n => `${n} pt${Math.abs(n) === 1 ? '' : 's'}`;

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
const myGroup = () => groupIds(S.members, S.me);
const inGroup = id => myGroup().includes(id);
const paired = () => myGroup().length > 1;
const personal = () => personalList(S.bring, S.packed || []);
const iPacked = (name, id = S.me) => (S.packed || []).some(p => p.member_id === id && p.item === itemKey(name));
const tickItem = (name, id = S.me) => api('POST', '/api/packed', { item: name, member_id: id, packed: !iPacked(name, id) });
// where a thing comes from: the shopping list, somebody's home, or everyone has their own
const HOW = [['buy', 'We buy it'], ['home', 'From home'], ['each', 'Each person']];
const howOf = b => (b.each ? 'each' : isBuy(b) ? 'buy' : 'home');
const howBody = v => ({ each: v === 'each', buy: v === 'each' ? null : v === 'buy' ? 1 : 0 });
const howSelect = (attr, b) => `<select class="how" ${attr} aria-label="Where ${esc(b.item)} comes from">${opts(HOW, howOf(b))}</select>`;
const myVote = i => i.votes.find(v => v.member_id === S.me) || { value: 0, star: 0 };
function similarIdeas(title) {
  const GENERIC = new Set(['night', 'evening', 'morning', 'afternoon', 'dinner', 'lunch', 'breakfast', 'walk', 'visit', 'trip', 'with', 'tour', 'house', 'airbnb', 'cook', 'abend', 'soir', 'soirée', 'winter', 'day', 'the', 'and']);
  const words = t => new Set(String(t).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 3 && !GENERIC.has(w)));
  const a = words(title);
  if (!a.size) return [];
  return S.ideas.filter(i => { const b = words(i.title); return [...a].some(w => b.has(w)); });
}
function daySpeech(d) {
  const st = stayForDay(d);
  const items = S.schedule.filter(s => s.date === d);
  const parts = [`${fmtDay(d, true)}. ${st ? `Staying at ${st.name}.` : ''}${wx(d) ? ` Weather: ${WX[wx(d)][1]}.` : ''}`];
  for (const sl of SLOTS) {
    const its = items.filter(i => i.slot === sl.id);
    if (its.length) parts.push(its.map(x => `${sl.label}: ${x.title}.${x.note ? ` ${x.note}.` : ''}`).join(' '));
  }
  // the gaps in one breath, not one sentence each
  const free = SLOTS.filter(sl => !items.some(i => i.slot === sl.id)).map(sl => sl.label.toLowerCase());
  if (free.length) parts.push(items.length ? `Still free: ${free.join(', ')}.` : 'Nothing planned yet.');
  return parts.join(' ');
}

// ---------- render ----------
// sections the person opened or closed stay that way when others change something
const openState = new Map();
document.addEventListener('toggle', e => { if (e.target.dataset?.key) openState.set(e.target.dataset.key, e.target.open); }, true);
const keepOpen = (key, byDefault = false) => `data-key="${key}" ${openState.get(key) ?? byDefault ? 'open' : ''}`;

function render() {
  const y = window.scrollY;
  // a redraw replaces every element, so put the focus back (matters for TalkBack and keyboards)
  const had = document.activeElement?.closest?.('#app button, #app [role=button]');
  const same = had && { data: JSON.stringify(had.dataset) };
  requestAnimationFrame(() => {
    window.scrollTo(0, y);
    if (same && same.data !== '{}' && document.activeElement === document.body) {
      [...document.querySelectorAll('#app button, #app [role=button]')].find(b => JSON.stringify(b.dataset) === same.data)?.focus({ preventScroll: true });
    }
  });
  const app = $('#app');
  if (!store.token) return renderJoin(app);
  if (!S) { app.innerHTML = '<div class="empty"><span class="spinner"></span></div>'; return; }
  if (me()?.picked === 0) return renderPickAnimal(app);
  if (S.trip && !S.trip.setup_done) { ui.setupView = true; return renderSetup(app); }
  ui.setupView = false;
  followDate();
  const days = tripDays();
  const today = todayIso();
  if (!ui.day || !days.includes(ui.day)) ui.day = days.includes(today) ? today : days[0] || null;
  const sub = days.length ? `${fmtDay(days[0])} – ${fmtDay(days.at(-1))}` : 'Set your dates in settings';
  const easy = isEasy();
  const m = mode();
  const tabs = MODE_TABS[m];
  if (!tabs.some(t => t[0] === ui.tab)) ui.tab = tabs[0][0];
  app.innerHTML = `
    <header class="top">
     <div class="toprow">
      ${homeUrl() ? `<a class="icon-btn" href="${homeUrl()}" aria-label="Back to the family app">${icon('home')}</a>` : ''}
      <h1>${esc(S.trip_name)}<span class="sub">${sub} · ${S.members.map(x => x.emoji).join(' ')}</span></h1>
      <button class="icon-btn" data-act="settings" aria-label="Trip settings">${icon('settings')}</button>
     </div>
    </header>
    ${online ? '' : '<div class="banner">Offline: showing the last saved plan</div>'}
    ${DEMO ? '<div class="banner">Preview · sample data, simulated AI</div>' : ''}
    <main id="view"></main>

    <nav class="tabbar ${askOn() ? 'with-ask' : ''}" style="--n:${tabs.length}" aria-label="Sections">
      ${tabs.map(([id, ic, l], n) => `${n === 2 && askOn() ? `<button class="ask" data-act="assistant" aria-label="Voice assistant: reads this screen and listens">${icon('mic')}<span>Ask</span></button>` : ''}<button data-tab="${id}" class="${ui.tab === id ? 'on' : ''}" aria-current="${ui.tab === id ? 'page' : 'false'}">${icon(ic)}${l}</button>`).join('')}
    </nav>`;
  ({ today: renderToday, ideas: renderIdeas, plan: renderPlan, bring: renderBring, map: renderMap })[ui.tab]($('#view'));
  showDay();
  offerInstall();
}

function renderJoin(app) {
  let emoji = EMOJIS[Math.floor(Math.random() * EMOJIS.length)];
  app.innerHTML = `
    <div class="join">
      <img class="logo" src="/icons/sledge-192.png" alt="" width="104" height="104">
      <h1>Trip Planner</h1>
      <p class="muted" style="text-align:center">Plan a trip together</p>
      <label for="j-code">Trip code</label><input id="j-code" autocomplete="off" autocapitalize="off" placeholder="from the group chat">
      <label for="j-name">Your name</label><input id="j-name" placeholder="e.g. Alex" maxlength="30">
      <label>Pick your animal</label>
      <div class="emoji-grid">${EMOJIS.map(e => `<button data-e="${e}" class="${e === emoji ? 'on' : ''}" aria-label="Animal ${e}">${e}</button>`).join('')}</div>
      <button class="switch ${isEasy() ? 'on' : ''}" id="j-easy" aria-pressed="${isEasy()}"><span class="knob"></span><span>Easy view<small>Large text, strong contrast, read aloud</small></span></button>
      <button class="btn ember block" id="j-go" style="margin-top:1.1rem">Let's go</button>
    </div>`;
  app.querySelectorAll('.emoji-grid button').forEach(b => b.onclick = () => {
    emoji = b.dataset.e;
    app.querySelectorAll('.emoji-grid button').forEach(x => x.classList.toggle('on', x === b));
  });
  $('#j-easy').onclick = () => { setEasy(!isEasy()); renderJoin(app); };
  $('#j-go').onclick = async () => {
    try {
      const r = await api('POST', '/api/join', { code: $('#j-code').value, name: $('#j-name').value, emoji });
      store.token = r.token;
      S = null;
      render();
      await refresh({ force: true });
      connectLive();
    } catch (e) { toast(e.message, true); }
  };
}

/** First visit through a link: choose your animal, once. */
function renderPickAnimal(app) {
  if ($('.pickanimal', app)) return; // live updates must not redraw under the finger
  app.innerHTML = `
    <div class="join pickanimal">
      <h1>Hi ${esc(me().name)}!</h1>
      <p class="muted" style="text-align:center">Pick your animal</p>
      <div class="emoji-grid">${EMOJIS.map(e => `<button data-e="${e}" aria-label="Animal ${e}">${e}</button>`).join('')}</div>
      <button class="switch ${isEasy() ? 'on' : ''}" id="p-easy" aria-pressed="${isEasy()}"><span class="knob"></span><span>Easy view<small>Large text, strong contrast, read aloud</small></span></button>
    </div>`;
  $('#p-easy').onclick = e => { setEasy(!isEasy()); e.currentTarget.classList.toggle('on', isEasy()); e.currentTarget.setAttribute('aria-pressed', isEasy()); };
  app.querySelectorAll('[data-e]').forEach(b => b.onclick = () => act(() => api('PUT', '/api/me', { emoji: b.dataset.e })));
}

// ----- onboarding: tell the app about the trip, it sets itself up -----
function renderSetup(app, draft = null) {
  if (draft) return renderSetupReview(app, draft);
  const easy = isEasy(), given = /(\d{4}-\d\d-\d\d) to (\d{4}-\d\d-\d\d)/.exec(S.trip?.notes || ''); // the dates from the family app
  app.innerHTML = `
    <div class="setup">
      ${homeUrl() ? `<a class="btn small ghost" href="${homeUrl()}">${icon('home')} Family app</a>` : ''}
      <div class="hero">${icon('hike')}</div>
      <h1>Let's set up your trip</h1>
      <p>Tell me everything you know, in any order: who's coming, where you stay and when, dogs, kids, diets, what you like.
        Paste booking confirmations or chat messages, or just talk.</p>
      <div class="card compose">
        ${easy ? `<button class="btn block mic-wide" id="s-mic">${icon('mic')} Tap and talk</button>` : ''}
        <label for="s-text" class="sr">About the trip</label>
        <textarea id="s-text" rows="8" style="${easy ? 'margin-top:0.6rem' : ''}" placeholder="e.g. We're 4 friends with 2 dogs. First 3 nights from 28 Dec in an Airbnb in Hinterzarten, then until 4 Jan in Gérardmer. We love hiking, one of us is vegetarian.">${esc(ls.get('setup-text') ?? S.trip?.notes)}</textarea>
        <div class="row" style="margin-top:0.6rem">
          ${easy ? '' : `<button class="mic" id="s-mic" aria-label="Start talking">${icon('mic')}</button>`}
          <button class="btn ember grow" id="s-go" ${S.ai ? '' : 'disabled'}>${icon('sparkle')} Set it up</button>
        </div>
      </div>
      ${S.ai ? '' : '<p class="muted">AI is off on the server (no GLM_API_KEY), so set it up by hand.</p>'}
      <button class="btn ghost block" id="s-manual">${icon('edit')} Set up by hand instead</button>
    </div>`;
  const ta = $('#s-text');
  ta.oninput = () => ls.set('setup-text', ta.value);
  $('#s-mic').onclick = e => dictate(ta, e.currentTarget);
  $('#s-manual').onclick = () => renderSetupReview(app, { trip_name: S.trip_name, group_size: S.members.length || null, dogs: '', notes: '', stays: given ? [{ start_date: given[1], end_date: given[2] }] : [], people: [], missing: [] });
  $('#s-go').onclick = e => {
    if (rec) rec.stop();
    if (!ta.value.trim()) return toast('Tell me a bit about the trip first', true);
    busy(e.currentTarget, 'Reading…', async () => {
      const d = await api('POST', '/api/ai/setup', { text: ta.value, today: todayIso() });
      renderSetupReview(app, d);
    });
  };
}

function renderSetupReview(app, d) {
  const stayCard = (s, n) => `
    <div class="card" data-stay="${n}" style="border-left:6px solid var(--stay-${n % 3})">
      <div class="row"><input data-f="name" value="${esc(s.name)}" placeholder="Name, e.g. Lake cabin" aria-label="Stay name"><button class="btn small ghost" data-rm="${n}" aria-label="Remove this stay">${icon('trash')}</button></div>
      <label>Address or town</label>
      <div class="row"><input data-f="address" value="${esc(s.address)}" placeholder="Street, town, country"><button class="btn light" data-geo="${n}" aria-label="Find on map">${icon('pin')}</button></div>
      <div class="muted" data-geo-status="${n}">${s.lat != null ? `${icon('check')} Found on the map` : 'Not on the map yet: tap the pin button'}</div>
      <div class="grid2">
        <div><label>Check-in</label><input type="date" data-f="start_date" value="${esc(s.start_date)}"></div>
        <div><label>Check-out</label><input type="date" data-f="end_date" value="${esc(s.end_date)}"></div>
      </div>
    </div>`;
  app.innerHTML = `
    <div class="setup">
      <h1>Here is your trip</h1>
      <p class="muted">Check and fix anything, then create it. Everything can be changed later in settings.</p>
      ${d.missing?.length ? `<div class="tip" role="note">${icon('idea')}<div class="grow"><b>Still unclear:</b> ${d.missing.map(esc).join(' · ')}</div></div>` : ''}
      <div class="card">
        <label for="r-name">Trip name</label><input id="r-name" value="${esc(d.trip_name)}">
        <div class="grid2">
          <div><label for="r-size">People</label><input id="r-size" type="number" min="1" max="50" value="${esc(d.group_size)}"></div>
          <div><label for="r-dogs">Dogs</label><input id="r-dogs" value="${esc(d.dogs)}" placeholder="none"></div>
        </div>
        ${d.people?.length ? `<p class="muted">Mentioned: ${d.people.map(esc).join(', ')}. ${TRIP === '1' ? 'Everyone joins with the trip code and picks their own name.' : 'They join with the link their family got.'}</p>` : ''}
        <label for="r-notes">Notes for planning</label><textarea id="r-notes" rows="3" placeholder="diet, interests, kids, car…">${esc(d.notes)}</textarea>
      </div>
      <div class="section-title">${icon('home')} Where you stay</div>
      <div id="r-stays">${d.stays.map(stayCard).join('') || '<p class="muted">No stays yet.</p>'}</div>
      <button class="btn light block" id="r-add">${icon('add')} Add a stay</button>
      ${S.ai ? `<button class="switch on" id="r-starter" aria-pressed="true" style="margin-top:1rem"><span class="knob"></span><span>Add a few starter ideas<small>The AI suggests activities near your stays, a dish and a local place to eat. Everyone can vote on them.</small></span></button>` : ''}
      <div class="actions">
        <button class="btn ghost" id="r-back">${icon('left')} Back</button>
        <button class="btn ember" id="r-create">${icon('check')} Create the trip</button>
      </div>
    </div>`;
  const read = () => {
    d.trip_name = $('#r-name').value; d.group_size = $('#r-size').value; d.dogs = $('#r-dogs').value; d.notes = $('#r-notes').value;
    app.querySelectorAll('[data-stay]').forEach(c => {
      const s = d.stays[Number(c.dataset.stay)];
      c.querySelectorAll('[data-f]').forEach(i => {
        if (i.dataset.f === 'address' && i.value !== (s.address || '')) { s.lat = null; s.lng = null; }
        s[i.dataset.f] = i.value || null;
      });
    });
  };
  $('#r-back').onclick = () => { read(); renderSetup(app); };
  $('#r-add').onclick = () => { read(); d.stays.push({ name: '', address: '', start_date: d.stays.at(-1)?.end_date || null, end_date: null }); renderSetupReview(app, d); };
  app.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { read(); d.stays.splice(Number(b.dataset.rm), 1); renderSetupReview(app, d); });
  app.querySelectorAll('[data-geo]').forEach(b => b.onclick = async () => {
    read();
    const s = d.stays[Number(b.dataset.geo)], st = app.querySelector(`[data-geo-status="${b.dataset.geo}"]`);
    st.textContent = 'Looking up…';
    const g = await api('POST', '/api/geocode', { q: s.address || s.name }).catch(() => ({}));
    if (g.lat == null) { st.textContent = 'Not found: try "town, country"'; return; }
    s.lat = g.lat; s.lng = g.lng; st.innerHTML = `${icon('check')} ${esc(g.label || 'Found on the map')}`;
  });
  $('#r-starter')?.addEventListener('click', e => { const b = e.currentTarget; b.classList.toggle('on'); b.setAttribute('aria-pressed', b.classList.contains('on')); });
  $('#r-create').onclick = e => {
    read();
    const stays = d.stays.filter(s => s.name || s.address).map(s => ({ ...s, name: s.name || s.address }));
    const bad = stays.find(s => s.start_date && s.end_date && s.end_date <= s.start_date);
    if (bad) return toast(`Check-out must be after check-in (${bad.name})`, true);
    const starter = !!$('#r-starter')?.classList.contains('on');
    busy(e.currentTarget, 'Creating…', async () => {
      for (const s of stays) if (s.lat == null && (s.address || s.name)) {
        const g = await api('POST', '/api/geocode', { q: s.address || s.name }).catch(() => ({}));
        if (g.lat != null) { s.lat = g.lat; s.lng = g.lng; }
      }
      await api('POST', '/api/setup', { trip: { name: d.trip_name, group_size: d.group_size, dogs: d.dogs, notes: d.notes }, stays, starter });
      ls.del('setup-text');
      ui.tab = 'ideas'; ui.day = null;
      await refresh({ force: true });
      render();
      toast(starter ? 'Trip ready! Starter ideas are on their way…' : 'Trip ready!');
    });
  };
}

// ----- Ideas tab -----
function composeBox() {
  const easy = isEasy();
  if (easy) return `
    <div class="card compose">
      <button class="btn block mic-wide" data-act="mic">${icon('mic')} Tap and talk</button>
      <label for="magic" class="sr">Your ideas</label>
      <textarea id="magic" style="margin-top:0.6rem" placeholder="What you say appears here. Several ideas at once are fine.">${esc(ls.get('draft') || '')}</textarea>
      <div class="row" style="margin-top:0.6rem">
        <button class="btn ember grow" data-act="magic" ${S.ai ? '' : 'disabled'}>${icon('sparkle')} Make ideas</button>
        <button class="btn light" data-act="manual-idea">${icon('edit')} Type</button>
      </div>
    </div>`;
  // one line until you use it, then it opens up
  const draft = ls.get('draft') || '';
  return `
    <div class="card compose slim ${draft || !S.ai ? 'used' : ''}">
      <div class="row field">
        <label for="magic" class="sr">New idea</label>
        <textarea id="magic" class="grow" rows="1" placeholder="Add an idea: link, text or voice">${esc(draft)}</textarea>
        <button class="mic" data-act="mic" aria-label="Start talking">${icon('mic')}</button>
      </div>
      <div class="more">
        <div class="row">
          <button class="btn light" data-act="manual-idea">${icon('edit')} By hand</button>
          <button class="btn ember grow" data-act="magic" ${S.ai ? '' : 'disabled'}>${icon('sparkle')} Add</button>
        </div>
        <p class="hint">${S.ai ? 'Several ideas at once are fine, they get split up.' : 'AI is off on the server, so add ideas by hand.'}</p>
      </div>
    </div>`;
}

/** Coloured by type, so the list can be read without reading. */
const tile = i => (hasPhoto(i) ? `<img class="tile" src="${esc(i.image_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
  : `<span class="tile t-${KIND[i.kind] ? i.kind : 'activity'}">${icon((KIND[i.kind] || KIND.activity).icon)}</span>`);

function ideaRow(i, { scheduled, best }) {
  const v = myVote(i);
  const mine = v.star ? ['star', 'your must-do'] : v.value > 0 ? ['up', 'you said yes'] : v.value < 0 ? ['down', 'you said no'] : null;
  const info = [i.duration, i.cost, !i.duration && !i.cost && S.stays.length > 1 && i.stay_id && stay(i.stay_id)?.name].filter(Boolean).map(esc).join(' · ');
  return `<button class="irow" data-open-idea="${i.id}" aria-label="${esc(i.title)}, ${pts(i.score)}${mine ? `, ${mine[1]}` : ', not voted yet'}. Open">
    ${tile(i)}
    <span class="grow"><b>${esc(i.title)}</b><span class="info">${scheduled.has(i.id) ? `<span class="planned">${icon('plan')}planned</span>` : ''}${info ? `<span>${info}</span>` : ''}</span></span>
    ${mine ? `<span class="myvote ${mine[0]}">${icon(mine[0])}</span>` : ''}
    <span class="pts ${best === i ? 'best' : ''}">${best === i ? icon('crown') : ''}${i.score}</span>
  </button>`;
}

const waiting = () => S.ideas.filter(i => !i.archived && !myVote(i).value && !myVote(i).star && (ui.stayFilter === 'all' || String(i.stay_id) === ui.stayFilter));

function renderIdeas(view) {
  const live = S.ideas.filter(i => !i.archived);
  const shown = live.filter(i => ui.stayFilter === 'all' || String(i.stay_id) === ui.stayFilter);
  const open = waiting();
  const voted = shown.filter(i => !open.includes(i));
  const old = S.ideas.filter(i => i.archived && !i.hidden);
  const ctx = { scheduled: new Set(S.schedule.map(s => s.idea_id)), best: live.find(i => i.score > 1) };
  const list = l => `<div class="ilist">${l.map(i => ideaRow(i, ctx)).join('')}</div>`;
  view.innerHTML = `
    ${composeBox()}
    ${S.stays.length > 1 && live.length ? `<div class="chips" role="group" aria-label="Which stay">
      ${[['all', 'All'], ...S.stays.map(s => [String(s.id), s.name])].map(([k, l]) => `<button class="chip ${ui.stayFilter === k ? 'on' : ''}" data-stayf="${k}" aria-pressed="${ui.stayFilter === k}">${esc(l)}</button>`).join('')}
    </div>` : ''}
    ${S.stays.filter(s => String(s.id) === ui.stayFilter).map(stayLinks).join('')}
    ${open.length ? `<div class="votenow"><div class="grow"><b>${open.length} to vote on</b><span class="muted" aria-label="Votes so far per person">${S.members.map(mm => `${mm.emoji} ${live.filter(i => i.votes.some(v => v.member_id === mm.id)).length}`).join('  ')}</span></div>
        <button class="btn" data-act="vote-start">${icon('up')} Start voting</button></div>
      ${TYPES.map(([k, l]) => { const g = open.filter(i => (KIND[i.kind] ? i.kind : 'activity') === k); return g.length ? `<h2 class="type t-${k}">${l} <span>${g.length}</span></h2>${list(g)}` : ''; }).join('')}` : ''}
    ${!shown.length ? `<div class="empty">${icon('idea')}<p>${live.length ? 'No ideas for this stay yet.' : 'No ideas yet. Talk or paste a link above.'}</p></div>` : ''}
    ${voted.length ? `<h2 class="type">You voted on <span>${voted.length}</span></h2>${list(voted)}` : ''}
    ${old.length ? `<button class="lnk quiet" data-act="archived" aria-expanded="${ui.showArchived}" style="margin-top:0.8rem">${icon('archive')} ${ui.showArchived ? 'Hide' : 'Show'} ${old.length} archived</button>${ui.showArchived ? list(old) : ''}` : ''}`;
  const ta = $('#magic');
  const grow = () => { if (isEasy()) return; ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight + 2, 200)}px`; };
  ta.oninput = () => { ls.set('draft', ta.value); ta.closest('.compose').classList.toggle('used', !!ta.value || !S.ai); grow(); };
  if (ta.value) grow();
}

const nudgeRow = x => (isEasy() ? `<div class="row" style="margin-bottom:0.6rem"><button class="btn small light grow" data-nudge="-1" data-item="${x.id}">${icon('up-small')} Earlier</button><button class="btn small light grow" data-nudge="1" data-item="${x.id}">${icon('down-small')} Later</button></div>` : '');

/** Everything about one idea, and where you vote. With item: opened from the plan. voting: go on to the next one after a vote. */
function ideaSheet(id, { item = null, voting = false } = {}) {
  const i = S.ideas.find(x => x.id === id);
  if (item) item = S.schedule.find(x => x.id === item.id);
  if (!i || (item === undefined)) { sheetBack = null; return closeSheet?.(); }
  const v = myVote(i), easy = isEasy(), food = i.kind === 'food';
  const stop = item && dayStops({ ...S, date: item.date }).find(s => s.item.id === item.id);
  const left = voting ? waiting().length : 0;
  const tags = [
    !item && S.schedule.some(x => x.idea_id === i.id) && `${icon('plan')}in the plan`,
    `${icon(SLOTS[slotIdx(slotsOf(i)[0])].icon)}${slotNames(slotsOf(i))}`,
    i.duration && `${icon('clock')}${esc(i.duration)}`,
    i.cost && `${icon('euro')}${esc(i.cost)}`,
    i.weather === 'snow' ? `${icon('snow')}needs snow` : i.weather === 'dry' ? `${icon('sun')}dry weather` : null,
    !food && hasDogs() && i.dogs === 'yes' && `${icon('dog')}dogs ok`,
    !food && hasDogs() && i.dogs === 'no' && `${icon('nodog')}no dogs`,
  ].filter(Boolean).map(t => `<span class="tag">${t}</span>`).join('');
  const voters = i.votes.filter(x => x.value || x.star).map(x => `<span class="voter">${face(x.member_id)} ${icon(x.star ? 'star' : x.value < 0 ? 'down' : 'up')}</span>`).join('');
  sheet(`
    <h2>${esc(i.title)}</h2>
    ${item ? `<button class="whenrow" data-item-menu="${item.id}">${icon('plan')}<span class="grow"><b>${fmtDay(item.date)}, ${SLOTS[slotIdx(item.slot)]?.label.toLowerCase()}</b>${item.note ? `<span class="muted">${esc(item.note)}</span>` : ''}</span>${icon('edit')} Edit</button>
      ${nudgeRow(item)}
      ${stop?.assumed ? `<p class="muted where-guess">${icon('pin')} ${stop.name ? `Probably at ${esc(stop.name)}.` : 'No place yet.'} <button class="linkbtn" data-item-menu="${item.id}" data-where="1">Set the place</button></p>` : ''}` : ''}
    ${photoBlock(i)}
    ${i.description ? `<p class="lead">${esc(i.description)}</p>` : ''}
    ${tags ? `<div>${tags}</div>` : ''}
    ${i.hidden && !i.worked && S.ai && !DEMO ? `<p class="muted"><span class="spinner"></span> Looking up details…</p>` : ''}
    ${i.details ? `<div class="dbox"><b>${food ? 'Recipe' : 'Good to know'}</b>${!food && S.ai && /\d/.test(i.details) ? ' <span class="muted">by AI, check times and prices</span>' : ''}<div class="dtext">${esc(i.details).replace(/\n/g, '<br>')}</div>
      <button class="lnk quiet" data-say-details="${i.id}">${icon('speak')} Read aloud</button></div>` : ''}
    ${needsBlock(i)}
    <div class="links">
      ${goUrl(i) && !food ? `<a class="lnk" href="${esc(mapsLinkOf(i) || goUrl(i))}" target="_blank" rel="noopener">${icon('pin')} ${esc(placeOf(i) || 'Map')}</a>` : ''}
      ${parkingUrl(i) ? `<a class="lnk" href="${esc(parkingUrl(i))}" target="_blank" rel="noopener" aria-label="${esc(isMapsLink(i.parking) ? 'Parking' : `Parking: ${i.parking}`)}">${icon('nav')} Parking</a>` : ''}
      ${i.source_url ? `<a class="lnk" href="${esc(i.source_url)}" target="_blank" rel="noopener">${icon('cook')} Recipe: ${esc(siteOf(i.source_url))}</a>` : ''}
      ${i.url && i.url !== i.route_url ? `<a class="lnk" href="${esc(i.url)}" target="_blank" rel="noopener">${icon(food ? 'cook' : 'link')} ${food ? esc(siteOf(i.url)) : 'Website'}</a>` : ''}
      ${food && !(i.source_url && i.url) ? `<button class="lnk ${i.source_url || i.url ? 'quiet' : ''}" data-recipe="${i.id}">${icon(i.source_url || i.url ? 'add' : 'cook')} ${i.source_url ? 'Own link' : 'Find a recipe'}</button>` : ''}
      ${komootRoute(i.route_url) ? `<button class="lnk" data-route="${i.id}">${icon('hike')} Komoot route</button>` : isHike(i) ? `<button class="lnk quiet" data-route-add="${i.id}">${icon('add')} Route</button>` : ''}
      ${S.bring.some(b => b.idea_id === i.id) ? '' : `<button class="lnk quiet" data-needs-edit="${i.id}">${icon('add')} To bring</button>`}
      ${easy ? `<button class="lnk" data-say-idea="${i.id}">${icon('speak')} Read all</button>` : ''}
    </div>
    ${i.hidden ? '' : `<div class="votes"><b>${pts(i.score)}</b>${voters || '<span class="muted">No votes yet</span>'}</div>`}
    <div class="row tools">
      ${item ? '' : `<button class="btn small ghost grow" data-schedule-idea="${i.id}">${icon('plan')} Put in plan</button>`}
      <button class="btn small ghost grow" data-idea-menu="${i.id}">${icon('more')} More</button>
    </div>
    ${i.hidden || i.archived ? (item && goUrl(i) ? `<div class="actions"><a class="btn" href="${esc(goUrl(i))}" target="_blank" rel="noopener">${icon('nav')} Navigate</a></div>` : '') : `<div class="actions votebar">
      ${left > 1 ? `<div class="counter">${left} left to vote on</div>` : ''}
      <button class="vote main yes ${v.value > 0 ? 'on' : ''}" data-vote="${i.id}" data-v="1" aria-pressed="${v.value > 0}">${icon('up')} Yes</button>
      <button class="vote main no ${v.value < 0 ? 'on' : ''}" data-vote="${i.id}" data-v="-1" aria-pressed="${v.value < 0}">${icon('down')} No</button>
      <button class="vote star ${v.star ? 'on' : ''}" data-star="${i.id}" aria-pressed="${!!v.star}" aria-label="My one must-do for this stay">${icon('star')}${easy ? ' Must do' : ''}</button>
    </div>`}
  `, el => { el.classList.add('ideasheet'); });
  sheetBack = null;
  sheetIdea = { id, opt: { item, voting } };
}

const routeLink = (i, cls = 'btn small light', label = 'Route') => {
  const r = komootRoute(i?.route_url);
  return r ? `<a class="${cls}" href="${esc(r.url)}" target="_blank" rel="noopener" aria-label="Open the route for ${esc(i.title)} in Komoot">${icon('hike')} ${label}</a>` : '';
};

function routeSheet(i) {
  const r = komootRoute(i.route_url);
  if (!r) return routeForm(i);
  sheet(`
    <h2>${esc(i.title)}</h2>
    ${r.embed && !DEMO ? `<iframe class="komoot" src="${esc(r.embed)}" title="Komoot map of the route" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>
      <p class="muted">Map empty? The tour is private: share it from Komoot and paste that link.</p>`
    : `<p class="muted">${DEMO ? 'The preview cannot load the Komoot map. On your server it shows here.' : 'This kind of link can only be opened in Komoot.'}</p>`}
    ${routeLink(i, 'btn ember navbtn', 'Open in Komoot')}
    <div class="actions"><button class="btn ghost" id="r-change">Change link</button><button class="btn light" data-close>Close</button></div>
  `, el => { $('#r-change', el).onclick = () => routeForm(i); });
}

function routeForm(i) {
  const home = i.lat != null ? i : stay(i.stay_id) || S.stays[0];
  sheet(`
    <h2>Komoot route</h2>
    ${home?.lat != null ? `<a class="btn light block" href="${komootFind(home.lat, home.lng, (!isCoords(i.place) && i.place) || home.name)}" target="_blank" rel="noopener">${icon('hike')} Find a route on Komoot</a>` : ''}
    <p class="muted">In Komoot: open the tour, tap Share, copy the link and paste it here.</p>
    <label for="r-url">Link</label><input id="r-url" value="${esc(i.route_url)}" placeholder="https://www.komoot.com/tour/…">
    <div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn ember" id="r-save">Save</button></div>
  `, (el, close) => {
    $('#r-save', el).onclick = async () => {
      const v = $('#r-url', el).value.trim();
      const r = komootRoute(v);
      if (v && !r) return toast('That is not a Komoot tour link');
      await act(() => api('PATCH', `/api/ideas/${i.id}`, { route_url: r?.url || '' }), v ? 'Route added' : 'Route removed');
      close();
    };
  });
}

/** A dish: let the app find an English recipe, and / or keep your own link next to it. */
function recipeForm(i) {
  sheet(`
    <h2>Recipe for ${esc(i.title)}</h2>
    ${S.ai ? `<label for="c-dish">Dish</label><input id="c-dish" value="${esc(dishName(i.title))}">
    <button class="btn light block" id="c-ai" style="margin-top:0.6rem">${icon('sparkle')} ${i.source_url ? 'Find another recipe' : 'Find a recipe in English'}</button>` : ''}
    <label for="c-url">Your own link, e.g. from Chefkoch</label><input id="c-url" type="url" value="${esc(i.url)}" placeholder="https://www.chefkoch.de/rezepte/…">
    <a class="lnk quiet" id="c-find" target="_blank" rel="noopener">${icon('cook')} Search on Chefkoch</a>
    <div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn ember" id="c-save">Save link</button></div>
  `, (el, close) => {
    const dish = $('#c-dish', el), find = $('#c-find', el);
    const sync = e => { e?.stopPropagation(); find.href = chefkochSearch(dish?.value || i.title); }; // only a search word: nothing to lose
    if (dish) dish.oninput = sync;
    sync();
    $('#c-ai', el)?.addEventListener('click', e => busy(e.currentTarget, 'Looking for a good one…', async () => {
      const r = await api('POST', `/api/ai/recipe/${i.id}`, { dish: dish.value });
      if (!r.source_url) throw new Error('No recipe found, try another name for the dish');
      ideaForm({ ...i, source_url: r.source_url, details: r.details, duration: r.duration || i.duration, newNeeds: r.needs }, { title: 'Use this recipe?', saveLabel: 'Use it' });
    }));
    $('#c-save', el).onclick = async () => {
      const v = $('#c-url', el).value.trim(), url = v.match(/https?:\/\/\S+/)?.[0] || '';
      if (v && !url) return toast('Paste the full link, starting with https://', true);
      await act(() => api('PATCH', `/api/ideas/${i.id}`, { url }), url ? 'Link saved' : 'Link removed');
      close();
    };
  });
}

/** Photos are opt-in and small; tap for the big picture and who took it. */
const hasPhoto = i => /^https:\/\//.test(i?.image_url || '');
function photoBlock(i) {
  if (i?.image_url === 'wanted') return `<div class="muted">${icon('sparkle')} Looking for a photo…</div>`;
  if (i?.image_url === 'none') return '<div class="muted">No good photo found</div>';
  if (!hasPhoto(i)) return '';
  return `<button class="thumb" data-photo="${i.id}" aria-label="Show the photo of ${esc(i.title)}"><img src="${esc(i.image_url)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentNode.hidden=true"></button>`;
}

function photoSheet(i) {
  sheet(`<h2>${esc(i.title)}</h2>
    <img class="bigphoto" src="${esc(i.image_url)}" alt="Photo: ${esc(i.title)}" referrerpolicy="no-referrer">
    ${i.image_credit ? `<p class="muted">${i.image_page ? `<a href="${esc(i.image_page)}" target="_blank" rel="noopener">${esc(i.image_credit)}</a>` : esc(i.image_credit)}</p>` : ''}
    <button class="btn ghost block" data-close>Close</button>`);
}

function needsBlock(i) {
  const needs = S.bring.filter(b => b.idea_id === i.id);
  const shared = needs.filter(b => !b.each);
  const covered = shared.filter(b => (isBuy(b) ? b.done : b.assignee_id != null)).length;
  if (!needs.length) return ''; // most things need nothing; "+ To bring" sits with the links
  if (i.kind === 'food' && needs.length > 4) {
    const left = shared.filter(b => !b.done).length;
    return `<div class="needs">
      <div class="needs-head">${icon('cart')} ${needs.length} ingredients <span class="count">${left ? `${left} still to get` : 'we have everything'}</span></div>
      <div class="row wrap" style="margin-top:0.45rem">
        <button class="btn small light" data-needs-edit="${i.id}">${icon('list')} Show list</button>
      </div>
    </div>`;
  }
  return `<div class="needs">
    <div class="needs-head">${icon(i.kind === 'food' ? 'cart' : 'bring')} ${i.kind === 'food' ? 'Ingredients' : 'What we need'} ${needs.length ? `${shared.length ? `<span class="count">${covered} of ${shared.length} sorted</span>` : ''}` : ''}</div>
    <div class="needs-chips">
      ${needs.map(b => {
        if (b.each) {
          const on = iPacked(b.item);
          return `<button class="need ${on ? 'taken mine' : ''}" data-pack="${esc(b.item)}" aria-pressed="${on}" aria-label="${esc(b.item)}: everyone needs their own, ${on ? 'you have it' : 'tap when you have yours'}">
            <span class="who">${icon(on ? 'check' : 'users')}</span>${esc(b.item)} <small>each</small></button>`;
        }
        if (isBuy(b)) return `<button class="need ${b.done ? 'taken' : ''}" data-got="${b.id}" aria-pressed="${!!b.done}" aria-label="${esc(b.item)}: ${b.done ? 'we have it' : 'on the shopping list, tap when we have it'}">
          <span class="who">${icon(b.done ? 'check' : 'cart')}</span>${esc(b.item)}${b.qty ? ` <small>${esc(b.qty)}</small>` : ''}</button>`;
        const who = b.assignee_id ? member(b.assignee_id) : null;
        const mineB = b.assignee_id != null && inGroup(b.assignee_id);
        return `<button class="need ${who ? 'taken' : ''} ${mineB ? 'mine' : ''}" data-need="${b.id}" aria-label="${esc(b.item)}: ${who ? `${esc(who.name)} brings it${mineB ? ', tap to give back' : ''}` : 'nobody yet, tap to bring it'}">
          <span class="who">${who ? who.emoji : icon('hand')}</span>${esc(b.item)}${b.qty ? ` <small>${esc(b.qty)}</small>` : ''}</button>`;
      }).join('')}
      <button class="need add" data-needs-edit="${i.id}" aria-label="Add or change what ${esc(i.title)} needs">${icon('edit')} Edit</button>
    </div>
  </div>`;
}

/** Edit the needs of one idea: list, add (typed / dictated, comma separated), AI suggestions. */
function needsSheet(ideaId) {
  const i = S.ideas.find(x => x.id === ideaId);
  const needs = S.bring.filter(b => b.idea_id === ideaId);
  const people = i.people || S.trip?.group_size || S.members.length;
  const renamed = !!i.filled && i.filled.split('|')[0] !== filledMark(i.title).split('|')[0];
  const stale = !!i.filled && i.filled !== filledMark(i.title, i.people);
  sheet(`
    <h2>${esc(i.title)}: ${i.kind === 'food' ? 'ingredients' : 'what we need'}</h2>
    ${i.kind === 'food' ? `<label for="n-people">For how many people</label><input id="n-people" type="number" inputmode="numeric" min="1" max="50" value="${esc(people)}">` : ''}
    <div class="card" style="padding:0.25rem 0.9rem">
      ${needs.length ? needs.map(b => `<div class="need-edit">
        <div class="need-row"><input class="grow" data-edit="${b.id}" data-f="item" value="${esc(b.item)}" aria-label="Item"><input class="qty" data-edit="${b.id}" data-f="qty" value="${esc(b.qty)}" placeholder="Amount" aria-label="How much ${esc(b.item)}"><button class="icon-only" data-s-del="${b.id}" aria-label="Remove ${esc(b.item)}">${icon('trash')}</button></div>
        <div class="row">${howSelect(`data-s-how="${b.id}"`, b)}
          <span class="muted grow">${b.each ? 'on everyone’s list' : isBuy(b) ? (b.done ? 'we have it' : '') : b.assignee_id ? `${face(b.assignee_id)} ${esc(member(b.assignee_id)?.name)}` : ''}</span>
          ${b.each || isBuy(b) ? '' : b.assignee_id == null ? `<button class="btn small light" data-s-claim="${b.id}">${icon('hand')} ${paired() ? 'We’ll' : 'I’ll'} bring it</button>` : inGroup(b.assignee_id) ? `<button class="btn small ghost" data-s-unclaim="${b.id}">Give back</button>` : ''}</div>
      </div>`).join('') : '<p class="muted">Nothing listed yet.</p>'}
    </div>
    ${needs.filter(b => !b.each && !isBuy(b) && b.assignee_id == null).length > 1 ? `<button class="btn light block" id="n-all" style="margin-bottom:0.4rem">${icon('hand')} ${paired() ? 'We’ll' : 'I’ll'} bring everything still open</button>` : ''}
    <label for="n-text">Add items (separate with commas)</label>
    <div class="row"><input id="n-text" placeholder="e.g. sledges, warm gloves, thermos"><button class="mic" id="n-mic" style="background:var(--tint)" aria-label="Start talking">${icon('mic')}</button></div>
    <label class="check-row"><input type="checkbox" id="n-mine"> ${paired() ? 'We' : 'I'} bring these from home</label>
    <div class="actions">
      ${S.ai && (!needs.length || stale) ? `<button class="btn light" id="n-ai">${icon('sparkle')} ${!needs.length ? 'Suggest' : renamed ? 'Update for the new name' : `Update for ${people} people`}</button>` : ''}
      <button class="btn ember" id="n-add">${icon('add')} Add</button>
    </div>
  `, el => {
    const reopen = async () => { await refresh(); needsSheet(ideaId); };
    el.querySelectorAll('[data-s-claim]').forEach(b => b.onclick = async () => { await api('POST', `/api/bring/${b.dataset.sClaim}/claim`).catch(e => toast(e.message, true)); reopen(); });
    el.querySelectorAll('[data-s-unclaim]').forEach(b => b.onclick = async () => { await api('PATCH', `/api/bring/${b.dataset.sUnclaim}`, { assignee_id: null, done: false }).catch(e => toast(e.message, true)); reopen(); });
    el.querySelectorAll('[data-edit]').forEach(x => x.onchange = async () => {
      if (x.dataset.f === 'item' && !x.value.trim()) return reopen(); // a name cannot be empty
      await api('PATCH', `/api/bring/${x.dataset.edit}`, { [x.dataset.f]: x.value.trim() }).catch(e => toast(e.message, true));
      await refresh();
    });
    el.querySelectorAll('[data-s-how]').forEach(x => x.onchange = async () => {
      await api('PATCH', `/api/bring/${x.dataset.sHow}`, howBody(x.value)).catch(e => toast(e.message, true));
      reopen();
    });
    el.querySelectorAll('[data-s-del]').forEach(b => b.onclick = async () => { await api('DELETE', `/api/bring/${b.dataset.sDel}`).catch(e => toast(e.message, true)); reopen(); });
    $('#n-all', el)?.addEventListener('click', async () => { for (const b of needs.filter(x => !x.each && !isBuy(x) && x.assignee_id == null)) await api('POST', `/api/bring/${b.id}/claim`).catch(() => {}); reopen(); });
    const ta = $('#n-text', el);
    ta.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('#n-add', el).click(); } };
    $('#n-mic', el).onclick = e => dictate(ta, e.currentTarget);
    $('#n-add', el).onclick = async () => {
      const items = ta.value.split(/,|;|\n|\band\b|\bund\b|\bet\b/i).map(x => x.trim()).filter(Boolean)
        .map(item => ({ item: item[0].toUpperCase() + item.slice(1), idea_id: ideaId, assignee_id: $('#n-mine', el).checked ? S.me : null, ...($('#n-mine', el).checked && { buy: 0 }), category: isFood(i.kind) ? 'food' : 'gear' }));
      if (!items.length) return toast('Type or say what is needed', true);
      try { await api('POST', '/api/bring', { items }); toast(`Added ${items.length}`); } catch (e) { return toast(e.message, true); }
      reopen();
    };
    $('#n-ai', el)?.addEventListener('click', e => busy(e.currentTarget, 'Thinking…', async () => {
      const r = await api('POST', `/api/ai/needs/${ideaId}`);
      const done = () => api('PATCH', `/api/ideas/${ideaId}`, { filled: true });
      const add = r.needs.map(n => ({ ...n, idea_id: ideaId, assignee_id: null }));
      if (!needs.length) {
        if (!add.length) return toast('Nothing to add');
        return previewBring(add, `Suggested for ${i.title}`, async () => { await done(); await reopen(); });
      }
      // an update: new amounts on the same lines, only what is missing is added
      for (const c of r.change || []) await api('PATCH', `/api/bring/${c.id}`, { qty: c.qty });
      if (add.length) await api('POST', '/api/bring', { items: add });
      const gone = renamed ? needs.filter(b => r.gone?.includes(b.id) && b.assignee_id == null && !b.done) : [];
      if (gone.length && await ask(`Not part of ${i.title}: ${gone.map(b => b.item).join(', ')}. Remove?`, 'Remove', 'Keep')) {
        for (const b of gone) await api('DELETE', `/api/bring/${b.id}`);
      }
      await done();
      toast('Updated');
      await reopen();
    }));
    $('#n-people', el)?.addEventListener('change', async e => { await api('PATCH', `/api/ideas/${ideaId}`, { people: e.target.value }).catch(x => toast(x.message, true)); await reopen(); });
  });
}

// ----- day navigator (Plan + Map) -----
function dayNav(d) {
  const days = tripDays();
  const idx = days.indexOf(d);
  let st = stayForDay(d);
  const today = todayIso();
  const count = x => S.schedule.filter(s => s.date === x).length;
  const { morning, evening } = homes(d, S.stays);
  const nextStay = morning && evening && morning !== evening ? evening : null;
  if (nextStay) st = morning;
  const easy = isEasy();
  return `
    <div class="daynav ${wx(d) ? `sky-${wx(d)}` : ''}">
      <div class="head">
        <button class="arrow" data-day="${days[idx - 1] || ''}" ${idx <= 0 ? 'disabled' : ''} aria-label="Previous day">${icon('left')}</button>
        <div class="title" aria-live="polite"><b>${d === today ? 'Today' : easy ? new Date(d + 'T12:00').toLocaleDateString('en-GB', { weekday: 'long' }) : fmtDay(d)}</b>${d === today ? `<span>${fmtDay(d)}</span>` : easy ? `<span>${new Date(d + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}</span>` : ''}</div>
        <button class="arrow" data-day="${days[idx + 1] || ''}" ${idx >= days.length - 1 ? 'disabled' : ''} aria-label="Next day">${icon('right')}</button>
      </div>
      <div class="where">${wxBadge(wx(d))}${st ? `<span class="staydot" style="--c:${stayColor(st)}">${esc(st.name)}${nextStay ? ` → ${esc(nextStay.name)}` : ''}</span>` : ''}</div>
      <div class="strip" role="group" aria-label="Pick a day">
        ${days.map(x => {
          const s = stayForDay(x);
          const c = count(x);
          return `<button data-day="${x}" class="${wx(x) ? `sky-${wx(x)}` : ''} ${x === d ? 'on' : ''} ${x === today ? 'today' : ''}" style="--c:${s ? stayColor(s) : 'var(--line)'}" aria-pressed="${x === d}" aria-label="${fmtDay(x)}, ${wx(x) ? WX[wx(x)][1] + ', ' : ''}${c} planned">
            <small>${new Date(x + 'T12:00').toLocaleDateString('en-GB', { weekday: easy ? 'short' : 'narrow' })}</small>
            <span class="n">${Number(x.slice(8))}</span>
            <span class="wxs">${wx(x) ? icon(WX[wx(x)][0]) : ''}${easy && wx(x) ? `<em>${WX[wx(x)][1]}</em>` : ''}</span>
            <span class="dots">${'<i></i>'.repeat(Math.min(c, 4))}</span></button>`;
        }).join('')}
      </div>
    </div>`;
}
/** A long trip scrolls sideways: keep the chosen day in sight. */
function showDay() {
  const strip = $('.strip'), on = $('.strip .on');
  if (strip && on) strip.scrollLeft = on.offsetLeft - strip.offsetLeft - (strip.clientWidth - on.clientWidth) / 2;
}
// ---------- hold an entry to move it ----------
let dragging = null;
const HOLD = 380; // ms; a tap opens, a swipe scrolls, holding picks up
const OPEN_DAY = 800; // ms resting on a day until it opens (the same in style.css)
const slotItems = (date, slot) => inOrder(S.schedule.filter(x => x.date === date && x.slot === slot));

/** Saves a new position and offers Undo. order: ids of that part of the day, from top to bottom. */
function moveItem(x, { date = x.date, slot, order }) {
  const from = { date: x.date, slot: x.slot, order: slotItems(x.date, x.slot).map(y => y.id) };
  const put = p => quick(() => {
    const it = S.schedule.find(y => y.id === x.id);
    Object.assign(it, { date: p.date, slot: p.slot, pos: null });
    p.order.forEach((id, k) => { const y = S.schedule.find(z => z.id === id); if (y) y.pos = k; });
  }, () => api('POST', `/api/schedule/${x.id}/move`, p), p === from ? 'Moved back' : `${x.title}: ${p.date !== from.date ? `${fmtDay(p.date)}, ` : ''}${SLOTS[slotIdx(p.slot)].label.toLowerCase()}`, p === from ? null : () => put(from));
  return put({ date, slot, order });
}
/** Off the plan, with Undo. */
const takeOff = x => quick(() => { S.schedule = S.schedule.filter(y => y.id !== x.id); }, () => api('DELETE', `/api/schedule/${x.id}`), `Removed: ${x.title}`, () => act(() => api('POST', `/api/schedule/${x.id}/restore`), 'It is back').catch(() => {}));
/** One step up or down the day, for easy view where dragging is hard. */
function nudge(x, dir) {
  const own = slotItems(x.date, x.slot).map(y => y.id), k = own.indexOf(x.id);
  if (own[k + dir] !== undefined) { own.splice(k, 1); own.splice(k + dir, 0, x.id); return moveItem(x, { slot: x.slot, order: own }); }
  const next = SLOTS[slotIdx(x.slot) + dir];
  if (!next) return toast(dir < 0 ? 'It is already the first' : 'It is already the last');
  const there = slotItems(x.date, next.id).map(y => y.id);
  return moveItem(x, { slot: next.id, order: dir < 0 ? [...there, x.id] : [x.id, ...there] });
}

/** Lifts something: a plan entry ({ x }) or an idea from the tray ({ idea }). */
function startDrag(el, p, { x = null, idea = null }) {
  const r = el.getBoundingClientRect(), ghost = el.cloneNode(true), card = $('#daycard');
  ghost.className += ' ghost';
  Object.assign(ghost.style, { width: `${r.width}px`, left: `${r.left}px`, top: `${r.top}px` });
  document.body.append(ghost);
  let spot = el;
  if (idea) { spot = document.createElement('div'); spot.className = 'item'; spot.innerHTML = `<div class="t">${icon((KIND[idea.kind] || KIND.activity).icon)}<span class="grow">${esc(idea.title)}</span></div>`; }
  spot.classList.add('lifted');
  // show where it makes sense
  const about = idea || S.ideas.find(i => i.id === x.idea_id), good = about && slotsOf(about);
  const mark = () => good && card.querySelectorAll('.slot').forEach(sl => sl.classList.add(good.includes(sl.dataset.slot) ? 'fit' : 'nofit'));
  mark();
  document.body.classList.add('moving');
  navigator.vibrate?.(25);
  // the tab bar becomes the bin; check-in and check-out always stay
  const bin = x && !x.auto ? document.createElement('div') : null;
  if (bin) { bin.className = 'bin'; bin.innerHTML = `${icon('trash')} Drop here to remove`; document.body.append(bin); }
  dragging = { x, idea, bin, el: spot, ghost, card, dx: p.clientX - r.left, dy: p.clientY - r.top, px: p.clientX, py: p.clientY, y0: p.clientY, day: null, mark, from: ui.day };
  const loop = () => {
    if (!dragging) return;
    const v = dragging.py < 130 ? -(130 - dragging.py) / 8 : dragging.py > innerHeight - 140 && !(idea && !dragging.away) ? (dragging.py - innerHeight + 140) / 8 : 0;
    if (v && !dragging.trash) { window.scrollBy(0, v); placeDrag(); }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
/** Resting on a day opens it in the middle of the drag. Only the contents change: what the finger holds must stay on the page, or the touch ends. */
function openDay(date) {
  const d = dragging;
  if (!d) return;
  ui.day = date; d.day = null;
  $('.daynav').outerHTML = dayNav(date); showDay();
  d.card.innerHTML = daySlots(date); d.card.className = `card ${wx(date) ? `sky-${wx(date)}` : ''}`;
  if (d.x) {
    const own = $(`.item[data-open-item="${d.x.id}"]`, d.card), box = $(`.slot[data-slot="${d.x.slot}"] .slotbox`, d.card);
    if (own) own.replaceWith(d.el); else box.insertBefore(d.el, [...box.children].find(c => !c.classList.contains('item')) || null);
  }
  d.mark();
  navigator.vibrate?.(15);
  placeDrag();
}
/** Puts it where the finger is; over a day at the top it goes to that day, and a moment later that day opens. */
function placeDrag() {
  const d = dragging, y = d.py;
  d.ghost.style.left = `${d.px - d.dx}px`; d.ghost.style.top = `${y - d.dy}px`;
  const was = d.day;
  d.day = d.x?.auto ? null : [...document.querySelectorAll('.strip button')].find(b => { const r = b.getBoundingClientRect(); return d.px >= r.left && d.px <= r.right && y >= r.top && y <= r.bottom && (b.dataset.day !== d.x?.date || b.dataset.day !== ui.day); }) || null;
  if (d.day !== was) {
    was?.classList.remove('drop'); d.day?.classList.add('drop');
    clearTimeout(d.timer);
    const date = d.day?.dataset.day;
    if (date && date !== ui.day) d.timer = setTimeout(openDay, OPEN_DAY, date);
  }
  if (d.idea) {
    // an idea only lands once it left the tray, and not on the header or the tabs
    if (d.y0 - y > 50) d.away = true;
    const over = d.away && y < innerHeight - ($('.tabbar')?.offsetHeight || 0) && y > d.card.getBoundingClientRect().top;
    if (d.day || !over) return d.el.remove();
  }
  const trash = !!d.bin && y > innerHeight - d.bin.offsetHeight;
  if (trash !== !!d.trash) { d.trash = trash; d.bin.classList.toggle('drop', trash); d.ghost.classList.toggle('out', trash); d.el.classList.toggle('leaving', trash); if (trash) navigator.vibrate?.(15); }
  if (d.day || trash) return;
  const rows = [...d.card.querySelectorAll('.slot')];
  const row = rows.find(s => y < s.getBoundingClientRect().bottom) || rows.at(-1), box = $('.slotbox', row);
  const before = [...box.querySelectorAll('.item:not(.lifted)')].find(i => { const r = i.getBoundingClientRect(); return y < r.top + r.height / 2; }) || [...box.children].find(c => !c.classList.contains('item'));
  if (before ? d.el.nextElementSibling !== before || d.el.parentNode !== box : box.lastElementChild !== d.el) box.insertBefore(d.el, before || null);
}
function endDrag(ok) {
  const { x, idea, el, ghost, day, bin, trash, from } = dragging;
  clearTimeout(dragging.timer);
  if (!ok) ui.day = from;
  const slot = el.closest('.slot')?.dataset.slot, order = slot ? [...el.parentNode.querySelectorAll('.item')].map(i => Number(i.dataset.openItem) || null) : [];
  ghost.remove(); bin?.remove(); day?.classList.remove('drop'); document.body.classList.remove('moving');
  dragging = null;
  // the tap that ends a drag must not open the entry
  const eat = e => { e.stopPropagation(); e.preventDefault(); };
  document.addEventListener('click', eat, { capture: true, once: true });
  setTimeout(() => document.removeEventListener('click', eat, { capture: true }), 350);
  if (idea) {
    if (!ok || !(day || slot)) return render();
    ls.set('tray-used', '1');
    return planIdea(idea, day ? { date: day.dataset.day, slot: freeSlot(idea, day.dataset.day) || slotsOf(idea)[0] } : { slot, order }).catch(() => render());
  }
  ls.set('dragged', '1');
  if (ok && trash) return takeOff(x);
  const same = day ? day.dataset.day === x.date : ui.day === x.date && slot === x.slot && order.join() === slotItems(x.date, x.slot).map(y => y.id).join();
  if (!ok || same) return render();
  if (day) return moveItem(x, { date: day.dataset.day, slot: x.slot, order: [...slotItems(day.dataset.day, x.slot).map(y => y.id), x.id] });
  moveItem(x, { date: ui.day, slot, order });
}
/** Holding picks up (el, point). up: pulling upwards does too, for the tray, which itself only scrolls sideways. */
function holdToDrag(root, selector, begin, { up = false } = {}) {
  let timer = null, start = null;
  const stop = () => { clearTimeout(timer); timer = null; };
  const go = p => { const { el } = start; stop(); begin(el, p); };
  const move = p => { Object.assign(dragging, { px: p.clientX, py: p.clientY }); placeDrag(); };
  const end = ok => { stop(); start = null; if (dragging) endDrag(ok); };
  const down = (e, p) => {
    const el = e.target.closest(selector);
    if (!el || e.target.closest('a')) return;
    start = { x: p.clientX, y: p.clientY, el };
    timer = setTimeout(() => go(p), HOLD);
  };
  const before = p => {
    if (!start || !timer) return;
    const dx = p.clientX - start.x, dy = p.clientY - start.y;
    if (up && dy < -8 && -dy > Math.abs(dx)) return go(p);
    if (Math.hypot(dx, dy) > 9) stop();
  };
  root.addEventListener('touchstart', e => { if (e.touches.length === 1) down(e, e.touches[0]); else end(false); }, { passive: true });
  root.addEventListener('touchmove', e => { if (!dragging) before(e.touches[0]); if (dragging) { e.preventDefault(); move(e.touches[0]); } }, { passive: false });
  root.addEventListener('touchend', e => { if (dragging) e.preventDefault(); end(true); });
  root.addEventListener('touchcancel', () => end(false));
  root.addEventListener('contextmenu', e => { if (dragging || timer) e.preventDefault(); });
  // mouse, for a computer
  root.addEventListener('mousedown', e => {
    if (e.button) return;
    down(e, e);
    if (start) e.preventDefault();
    const mm = m => { if (!dragging) before(m); if (dragging) move(m); };
    const mu = () => { document.removeEventListener('mousemove', mm); document.removeEventListener('mouseup', mu); end(true); };
    document.addEventListener('mousemove', mm); document.addEventListener('mouseup', mu);
  });
}

// ---------- ideas into the plan ----------
const slotNames = list => list.map((id, k) => (k ? SLOTS[slotIdx(id)].label.toLowerCase() : SLOTS[slotIdx(id)].label)).join(', ');
const likes = i => {
  const up = i.votes.filter(v => v.value > 0 || v.star).length, down = i.votes.filter(v => v.value < 0).length;
  return `<span class="likes ${up > 1 && !down ? 'hot' : ''}" aria-label="${up} like it${down ? `, ${down} don't` : ''}">${icon('up')}${up}${down ? `<i>${icon('down')}${down}</i>` : ''}</span>`;
};
/** On the day we change houses, ideas of both stays are fine. */
const fitsDay = (i, d) => { const h = Object.values(homes(d, S.stays)).filter(Boolean); return !i.stay_id || !h.length || h.some(s => s.id === i.stay_id); };
/** Ideas that can still be planned on a day, best liked first. */
const openIdeas = d => { const planned = new Set(S.schedule.map(x => x.idea_id)); return S.ideas.filter(i => !i.archived && !planned.has(i.id) && fitsDay(i, d)).sort((a, b) => b.score - a.score || b.id - a.id); };
const freeSlot = (i, d) => slotsOf(i).find(sl => !S.schedule.some(x => x.date === d && x.slot === sl && !x.auto));

/** order: ids of that part of the day from top to bottom, null = this one. */
async function planIdea(i, { date = ui.day, slot, order = [] }) {
  const title = i.kind === 'food' && !/^cook/i.test(i.title) ? `Cook: ${i.title}` : i.title;
  let id;
  ui.placing = null;
  await act(async () => {
    ({ id } = await api('POST', '/api/schedule', { date, slot, title, idea_id: i.id, kind: planKind(i.kind), participants: [] }));
    if (order.length > 1) await api('POST', `/api/schedule/${id}/move`, { date, slot, order: order.map(x => x ?? id) });
  });
  toast(`${i.title}: ${fmtDay(date)}, ${SLOTS[slotIdx(slot)].label.toLowerCase()}`, false, () => act(() => api('DELETE', `/api/schedule/${id}`), 'Taken off the plan'));
}
/** "Put in plan": shows the day, and the person taps where it goes. */
function startPlacing(i) {
  const days = tripDays().filter(d => fitsDay(i, d));
  if (!days.length) return toast('Set stay dates in settings first', true);
  const today = todayIso(), ahead = days.filter(d => d >= today);
  const list = [ui.day, ...(ahead.length ? ahead : days)].filter(d => days.includes(d));
  ui.day = list.find(d => freeSlot(i, d)) || list[0];
  ui.placing = i.id;
  if (closeSheet) { sheetBack = null; closeSheet(); }
  goTab('plan');
  showSpot();
}
/** Scrolls the first good spot into sight. */
const showSpot = () => setTimeout(() => $('.free.here:not(.off)')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 80);

/** The ideas for this day at the bottom of the plan: pull one up, or tap it and then the place. */
function tray(d) {
  const i = ui.placing && S.ideas.find(x => x.id === ui.placing);
  if (i) return `<div class="tray placing" role="status"><div class="row">${tile(i)}<span class="grow"><b>${esc(i.title)}</b><small>Tap where it goes · best: ${slotNames(slotsOf(i)).toLowerCase()}</small></span>
      <button class="icon-only" data-open-idea="${i.id}" aria-label="Details">${icon('more')}</button><button class="icon-only" data-act="place-stop" aria-label="Cancel">${icon('x')}</button></div></div>`;
  if (isEasy()) return ''; // there the Add buttons list everything
  const list = openIdeas(d), shut = ls.get('tray') === '0';
  if (!list.length) return '';
  return `<div class="tray ${shut ? 'shut' : ''}">
    <button class="trayhead" data-act="tray" aria-expanded="${!shut}"><b>Ideas for this day</b><span class="count">${list.length}</span><span class="grow muted">${shut || ls.get('tray-used') ? '' : 'pull one up'}</span>${icon(shut ? 'up-small' : 'down-small')}</button>
    ${shut ? '' : `<div class="traylist">${list.map(x => `<button class="tcard" data-place="${x.id}" aria-label="${esc(x.title)}, good for ${slotNames(slotsOf(x))}. Tap to choose where">
      <b>${esc(x.title)}</b><span class="foot">${likes(x)}<span class="when">${slotsOf(x).map(sl => icon(SLOTS[slotIdx(sl)].icon)).join('')}</span></span></button>`).join('')}</div>`}
  </div>`;
}

function swipeDays(el) {
  let x0 = null, y0 = null;
  el.addEventListener('touchstart', e => { x0 = e.target.closest('.strip, .chips') ? null : e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
  el.addEventListener('touchmove', () => { if (dragging) x0 = null; }, { passive: true }); // a drag is no swipe
  el.addEventListener('touchend', e => {
    if (x0 == null || dragging) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    x0 = null;
    if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx)) return;
    const days = tripDays(), i = days.indexOf(ui.day) + (dx < 0 ? 1 : -1);
    if (days[i]) { ui.day = days[i]; render(); }
  });
}

// ----- Plan tab -----
/** All parts of one day with what is planned. */
function daySlots(d) {
  const items = S.schedule.filter(s => s.date === d), putting = ui.placing && S.ideas.find(i => i.id === ui.placing);
  const good = putting && slotsOf(putting);
  const addButton = (sl, its) => (putting
    ? `<button class="free here ${good.includes(sl.id) ? '' : 'off'}" data-here="${sl.id}" aria-label="Put it here: ${sl.label}">${icon('add')} ${good.includes(sl.id) ? 'Put it here' : 'Here'}</button>`
    : its.length ? (sl.meal ? '' : `<button class="add-slot" data-fill="${sl.id}">${icon('add')} Add more</button>`)
      : `<button class="free" data-fill="${sl.id}" aria-label="${sl.label} is empty, add something">${icon('add')} Add</button>`);
  return `
      ${SLOTS.map(sl => {
        const its = inOrder(items.filter(x => x.slot === sl.id));
        return `<div class="slot ${sl.meal ? 'meal-slot' : ''}" data-slot="${sl.id}">
          <div class="slot-label">${icon(sl.icon)}${sl.label}${sl.meal ? '' : wxBadge(wx(d, sl.id))}</div>
          <div class="slotbox">
            ${its.map(planItem).join('')}
            ${addButton(sl, its)}
          </div>
        </div>`;
      }).join('')}
`;
}
function renderPlan(view) {
  const days = tripDays();
  if (!days.length) {
    view.innerHTML = `<div class="empty">${icon('plan')}<p>Add your Airbnbs with check-in and check-out dates first.</p>
      <button class="btn" data-act="settings">${icon('settings')} Set up stays</button></div>`;
    return;
  }
  const d = ui.day;
  const items = S.schedule.filter(s => s.date === d);
  const free = SLOTS.filter(sl => !items.some(x => x.slot === sl.id));
  if (!S.ideas.some(i => i.id === ui.placing)) ui.placing = null;
  view.innerHTML = `
    ${dayNav(d)}
    <div class="card ${wx(d) ? `sky-${wx(d)}` : ''}" id="daycard">${daySlots(d)}</div>
    ${items.length > 1 && !ls.get('dragged') ? `<p class="muted" style="text-align:center;margin:0 0 0.6rem">Hold an entry to move it. Rest on a day to open it</p>` : ''}
    ${tipCard()}
    <div class="row">
      ${S.ai && free.length ? `<button class="btn light grow" data-act="suggest-day">${icon('sparkle')} Fill ${free.length === SLOTS.length ? 'the whole day' : `${free.length} empty slot${free.length > 1 ? 's' : ''}`}</button>` : ''}
      <button class="btn light ${S.ai && free.length ? '' : 'grow'}" data-act="say-day" aria-label="Read this day aloud">${icon('speak')}${isEasy() || !S.ai || !free.length ? ' Read day' : ''}</button>
    </div>
    ${tray(d)}`;
  // before swipeDays, so a drag never counts as a swipe
  holdToDrag($('#daycard'), '.item[data-open-item]', (el, p) => { const x = S.schedule.find(y => y.id === Number(el.dataset.openItem)); if (x) startDrag(el, p, { x }); });
  const list = $('.traylist');
  if (list) {
    holdToDrag(list, '.tcard', (el, p) => { const idea = S.ideas.find(y => y.id === Number(el.dataset.place)); if (idea) startDrag(el, p, { idea }); }, { up: true });
    list.scrollLeft = ui.trayLeft?.[d] || 0;
    list.onscroll = () => { ui.trayLeft = { [d]: list.scrollLeft }; };
  }
  swipeDays($('#daycard'));
}

/** Everything that can go into one part of a day, one tap each: what fits first, best liked on top. */
function fillSheet(date, slot) {
  const sl = SLOTS[slotIdx(slot)], meal = isMeal(slot), wet = ['rain', 'snow'].includes(wx(date, slot));
  const bad = i => (wet && i.weather === 'dry') || (i.weather === 'snow' && wx(date, slot) && wx(date, slot) !== 'snow');
  const all = openIdeas(date);
  const fits = all.filter(i => slotsOf(i).includes(slot)).sort((a, b) => bad(a) - bad(b)); // stable: likes stay in order
  const rest = all.filter(i => !fits.includes(i));
  const row = (i, off) => `<button class="irow ${off ? 'off' : ''}" data-pick-idea="${i.id}">${tile(i)}
      <span class="grow"><b>${esc(i.title)}</b><span class="info"><span>${[off && slotNames(slotsOf(i)), i.duration, !off && i.cost, wet && i.weather === 'dry' && 'better when dry', i.weather === 'snow' && 'needs snow', hasDogs() && i.dogs === 'no' && 'no dogs'].filter(Boolean).map(esc).join(' · ')}</span></span></span>${likes(i)}</button>`;
  const quick = meal
    ? [
        ['meal', 'cook', slot === 'breakfast' ? 'At the house' : 'Cook at home', slot === 'breakfast' ? 'Breakfast at the house' : 'Cook at home'],
        ['meal', 'food', 'Eat out', 'Eat out (to decide)'],
        ...(slot === 'lunch' ? [['meal', 'sandwich', 'Picnic', 'Picnic lunch']] : []),
        ...(slot !== 'dinner' ? [['skip', 'x', slot === 'lunch' ? 'Skip (brunch)' : 'Sleep in', slot === 'lunch' ? 'No lunch (brunch)' : 'No breakfast (sleep in)']] : []),
      ]
    : [['downtime', 'rest', 'Chill', 'Chill at the house'], hasDogs() ? ['activity', 'dog', 'Dog walk', 'Dog walk around the house'] : ['activity', 'hike', 'Walk around', 'Walk around the area'], ...(slot === 'evening' ? [['downtime', 'rest', 'Games night', 'Board games by the fire'], ['downtime', 'moon', 'Movie night', 'Movie night']] : [])];
  sheet(`
    <h2>${fmtDay(date)} · ${sl.label} ${meal ? '' : wxBadge(wx(date, slot))}</h2>
    <div class="chips wrap">${quick.map(([, ic, label], n) => `<button class="chip" data-quick="${n}">${icon(ic)}${label}</button>`).join('')}</div>
    <form class="row" id="p-own"><label for="p-title" class="sr">Something else</label><input id="p-title" placeholder="Something else…" autocomplete="off" enterkeyhint="done"><button class="btn light" aria-label="Add">${icon('add')}</button></form>
    ${fits.length ? `<h2 class="type">Ideas that fit <span>${fits.length}</span></h2><div class="ilist">${fits.map(i => row(i)).join('')}</div>` : `<p class="muted">No open idea fits here${rest.length ? '' : '. Add some on the Ideas page'}.</p>`}
    ${rest.length ? `<h2 class="type">Better at another time <span>${rest.length}</span></h2><div class="ilist">${rest.map(i => row(i, true)).join('')}</div>` : ''}
  `, (el, close) => {
    const add = async body => { await act(() => api('POST', '/api/schedule', { date, slot, participants: [], ...body }), 'Planned'); close(); };
    el.querySelectorAll('[data-pick-idea]').forEach(b => b.onclick = async () => {
      if (b.dataset.busy) return; b.dataset.busy = '1';
      try { await planIdea(S.ideas.find(x => x.id === Number(b.dataset.pickIdea)), { date, slot }); } catch { delete b.dataset.busy; return; }
      close();
    });
    el.querySelectorAll('[data-quick]').forEach(b => b.onclick = () => {
      const [k, , , title] = quick[Number(b.dataset.quick)];
      add({ kind: k === 'skip' ? 'downtime' : k, title, plain: true });
    });
    $('#p-own', el).onsubmit = e => {
      e.preventDefault();
      const title = $('#p-title', el).value.trim();
      if (title) add({ title, kind: meal ? 'meal' : 'activity' });
    };
  });
}

// ----- quiet tips: instant rule checks + the server's AI check -----
function planTipsLocal() {
  const tips = [];
  const days = tripDays();
  if (!days.length) return tips;
  const byIdea = id => S.ideas.find(i => i.id === id);
  const planned = new Set(S.schedule.map(x => x.idea_id).filter(Boolean));
  // weather: outdoor things on a wet slot -> offer a swap with a drier day at the same stay
  for (const x of S.schedule) {
    const i = byIdea(x.idea_id), w = wx(x.date, x.slot);
    if (!i || i.kind !== 'activity' || !['rain', 'snow'].includes(w) || (w === 'snow' && i.weather === 'snow')) continue;
    if (i.weather !== 'dry' && w !== 'rain') continue;
    const st = stayForDay(x.date);
    // best alternative: same stay, drier, slot free > downtime > other activity; never travel or meals; sun before clouds
    const rank = d => {
      const o = S.schedule.filter(y => y.date === d && y.slot === x.slot);
      if (o.some(y => y.kind === 'travel' || y.kind === 'meal') || o.length > 1) return null;
      return (o.length ? (o[0].kind === 'downtime' ? 1 : 2) : 0) * 2 + (wx(d, x.slot) === 'sun' ? 0 : 1);
    };
    const alt = days.filter(d => d !== x.date && d >= todayIso() && stayForDay(d) === st && ['sun', 'cloud'].includes(wx(d, x.slot)) && rank(d) != null)
      .sort((a, b) => rank(a) - rank(b))[0];
    if (!alt) continue;
    const other = S.schedule.find(y => y.date === alt && y.slot === x.slot);
    tips.push({ id: `wx-${x.id}-${x.date}-${alt}`, text: `${WX[w][1]} expected ${fmtDay(x.date)} ${x.slot} for ${i.title}. ${fmtDay(alt)} looks ${WX[wx(alt, x.slot)][1].toLowerCase()}${other ? `: swap with ${other.title}?` : ', and that slot is free.'}`,
      swap: { a: x.id, aDate: x.date, b: other?.id || null, bDate: alt } });
  }
  // problems first
  for (const x of S.schedule) {
    const i = byIdea(x.idea_id), st = stayForDay(x.date);
    if (i?.stay_id && st && !fitsDay(i, x.date)) tips.push({ id: `stay-${x.id}-${x.date}`, text: `${i.title} is near ${stay(i.stay_id)?.name}, but ${fmtDay(x.date)} you're at ${st.name}.`, go: x.date });
    if (hasDogs() && i?.dogs === 'no') tips.push({ id: `dogs-${x.id}`, text: `No dogs at ${i.title} (${fmtDay(x.date)}). Who stays with them?`, go: x.date });
  }
  const seen = new Map();
  for (const x of S.schedule) if (x.idea_id) { if (seen.has(x.idea_id)) tips.push({ id: `twice-${x.id}`, text: `${byIdea(x.idea_id)?.title} is planned twice.`, go: x.date }); seen.set(x.idea_id, x); }
  for (const id of planned) {
    const open = S.bring.filter(b => b.idea_id === id && !b.each && !isBuy(b) && b.assignee_id == null);
    if (open.length) tips.push({ id: `needs-${id}-${open.length}`, text: `${byIdea(id)?.title}: nobody brings ${open.map(b => b.item).join(', ')} yet.`, bring: true });
  }
  return [...tips, ...(S.ai_tips || [])];
}
const dismissed = () => { try { return new Set(JSON.parse(ls.get('tips-off') || '[]')); } catch { return new Set(); } };
function tipCard() {
  const off = dismissed();
  const tips = planTipsLocal().filter(t => !off.has(t.id));
  if (!tips.length) return '';
  const n = Math.min(ui.tipIdx || 0, tips.length - 1);
  const t = tips[n];
  ui.tipNow = t;
  return `<div class="tip" role="note">
    ${icon(t.id?.startsWith('ai-') ? 'sparkle' : 'idea')}
    <div class="grow">${esc(t.text)}
      <div class="row wrap" style="margin-top:0.35rem">
        ${t.swap ? `<button class="btn small" data-act="tip-swap">${icon('swap')} ${t.swap.b ? 'Swap' : 'Move'}</button>` : ''}
        ${t.go ? `<button class="btn small light" data-day="${t.go}">Show day</button>` : ''}
        ${t.bring ? `<button class="btn small light" data-tab="bring">Bring list</button>` : ''}
        ${tips.length > 1 ? `<button class="btn small ghost" data-act="tip-next" aria-label="Next tip">${n + 1} of ${tips.length} ${icon('right')}</button>` : ''}
      </div>
    </div>
    <button class="tip-x" data-act="tip-off" aria-label="Hide this tip">${icon('x')}</button>
  </div>`;
}

function planItem(x) {
  const idea = x.idea_id && S.ideas.find(i => i.id === x.idea_id);
  const kindIc = kindIcon(x);
  const st = x.auto === 'checkin' && stay(x.stay_id);
  const where = idea ? goUrl(idea) : st?.lat != null ? navUrl(st.lat, st.lng, st.address) : null;
  return `<div class="item ${isCulture(x) ? "culture" : x.kind}" data-open-item="${x.id}" role="button" tabindex="0" aria-label="${esc(x.title)}, open">
    <div class="t">${icon(kindIc)}<span class="grow">${esc(x.title)}</span></div>
    ${x.note ? `<div class="muted">${esc(x.note)}</div>` : ''}
    ${x.kind === 'meal' && x.cook_id ? `<div class="muted">${icon('cook')} ${face(x.cook_id)} ${esc(member(x.cook_id)?.name || '')} cooks</div>` : ''}
    ${where || idea?.route_url ? `<div class="row wrap" style="margin-top:0.4rem">
      ${routeLink(idea, 'btn small light', 'Komoot')}
      ${where ? `<a class="btn small light" href="${esc(where)}" target="_blank" rel="noopener" aria-label="Navigate to ${esc(!idea ? st.name : idea.parking ? `the parking for ${idea.title}` : placeOf(idea) || idea.title)}">${icon('nav')} Go</a>` : ''}
    </div>` : ''}
  </div>`;
}

// ----- Bring tab -----
const tick = b => `<button class="check ${b.done ? 'on' : ''}" data-got="${b.id}" aria-pressed="${!!b.done}" aria-label="${esc(b.item)}: ${b.done ? 'we have it' : 'not yet'}">${b.done ? icon('check') : ''}</button>`;
function bringRow(b, mode) {
  if (isBuy(b)) mode = 'buy';
  const forIdea = b.idea_id && S.ideas.find(i => i.id === b.idea_id);
  // one quiet line: how much, what for, who
  const info = [
    b.qty && esc(b.qty),
    forIdea ? `for ${esc(forIdea.title)}` : b.note && esc(b.note),
    mode === 'mine' && b.assignee_id !== S.me && `${face(b.assignee_id)} ${esc(member(b.assignee_id)?.name || '')}`,
  ].filter(Boolean).join(' · ');
  const text = `<div class="grow" data-bedit="${b.id}" role="button" tabindex="0" aria-label="${esc(b.item)}, edit"><div class="t">${esc(b.item)}</div>${info ? `<div class="muted">${info}</div>` : ''}</div>`;
  if (mode === 'buy') return `
    <div class="bring-row ${b.done ? 'done' : ''}">${tick(b)}${text}${b.done && (b.done_by || b.assignee_id) ? `<span class="muted" aria-label="${esc(member(b.done_by || b.assignee_id)?.name)} has it">${face(b.done_by || b.assignee_id)}</span>` : ''}</div>`;
  if (mode === 'mine') return `
    <div class="bring-row ${b.done ? 'done' : ''}">
      ${tick(b)}
      ${text}
    </div>`;
  if (mode === 'open') return `
    <div class="bring-row">
      ${tick(b)}
      ${text}
      <button class="btn small light" data-claim="${b.id}" aria-label="${paired() ? 'We' : 'I'} bring ${esc(b.item)}">${icon('hand')} ${paired() ? 'We’ll' : 'I’ll'} bring it</button>
    </div>`;
  return `
    <div class="bring-row ${b.done ? 'done' : ''}">
      ${tick(b)}
      ${text}
      <button class="avatar-btn" data-bwho="${b.id}" aria-label="Brought by ${esc(member(b.assignee_id)?.name || 'nobody')}, change">${b.assignee_id ? face(b.assignee_id) : icon('hand')}</button>
    </div>`;
}

const off = i => i?.archived && !i.hidden; // hidden ones belong to the plan, so they count
const LISTS = [['buy', 'cart', 'Shopping'], ['home', 'bring', 'Bring'], ['costs', 'euro', 'Costs']];
function renderBring(view) {
  const part = ui.list || 'buy';
  view.innerHTML = `<div class="seg" role="tablist">${LISTS.map(([id, ic, label]) => `<button role="tab" data-list="${id}" aria-selected="${id === part}">${icon(ic)} ${label}</button>`).join('')}</div><div id="list-part"></div>`;
  ({ buy: renderShopping, home: renderHome, costs: renderCosts })[part]($('#list-part', view));
}

/** What we buy together. Nobody is in charge of an item, whoever has it ticks it. */
function renderShopping(view) {
  const planned = new Set(S.schedule.map(x => x.idea_id).filter(Boolean));
  const groups = new Map();
  for (const b of S.bring.filter(isBuy)) {
    const i = b.idea_id && S.ideas.find(x => x.id === b.idea_id), dish = !i && b.note?.match(/^for (.+)/i)?.[1];
    if (off(i) && !b.done) continue;
    const key = i ? `i${i.id}` : dish ? `d${dish.toLowerCase()}` : '';
    const g = groups.get(key) || { key, name: i?.title || dish || '', maybe: !!i && !planned.has(i.id),
      cat: i ? (isFood(i.kind) || i.kind === 'restaurant' ? 'Cooking' : 'Activities') : dish || b.category === 'food' ? 'Cooking' : 'Other', items: [] };
    if (!key && b.category !== 'food') { const o = groups.get('other') || { key: 'other', name: '', cat: 'Other', items: [] }; o.items.push(b); groups.set('other', o); continue; }
    g.items.push(b); groups.set(key, g);
  }
  const all = [...groups.values()], sure = all.filter(g => !g.maybe), maybe = all.filter(g => g.maybe && g.items.some(b => !b.done));
  const have = all.flatMap(g => g.items).filter(b => b.done), left = sure.flatMap(g => g.items).filter(b => !b.done).length;
  const card = g => {
    const open = g.items.filter(b => !b.done);
    return open.length ? `${g.name || (g.cat === 'Cooking' && sure.length > 1) ? `<div class="group-head">${esc(g.name || 'Other food')} <span class="count">${open.length}</span></div>` : ''}
      <div class="card" style="padding:0.25rem 0.9rem">${open.map(b => bringRow({ ...b, idea_id: null, note: g.name ? null : b.note })).join('')}</div>` : '';
  };
  const cats = [['Cooking', 'cook'], ['Activities', 'hike'], ['Other', 'bring']];
  view.innerHTML = `
    <form class="row" id="buy-add"><label for="buy-text" class="sr">Add to the shopping list</label><input id="buy-text" class="grow" placeholder="Add milk, bread…" autocomplete="off" enterkeyhint="done">
      <button type="button" class="mic" id="buy-mic" style="background:var(--tint)" aria-label="Start talking">${icon('mic')}</button><button class="btn light" aria-label="Add">${icon('add')}</button></form>
    ${left ? '' : `<div class="empty">${icon('cart')}<p>${have.length ? 'We have everything.' : 'Nothing to buy yet.'}</p></div>`}
    ${cats.map(([c, ic]) => { const html = sure.filter(g => g.cat === c).sort((a, b) => !a.name - !b.name).map(card).join(''); return html && `<div class="section-title">${icon(ic)} ${c}</div>${html}`; }).join('')}
    <button class="btn ${left ? 'light' : ''} block" data-act="receipt" style="margin-top:0.9rem">${icon('camera')} Shopping done? Add the receipt</button>
    ${maybe.length ? `<button class="btn ghost block" data-act="maybe" aria-expanded="${!!ui.maybeOpen}">${ui.maybeOpen ? 'Hide' : 'Show'} what ideas outside the plan would need</button>${ui.maybeOpen ? maybe.map(card).join('') : ''}` : ''}
    ${have.length ? `<button class="btn ghost block" data-act="have" aria-expanded="${!!ui.haveOpen}">${ui.haveOpen ? 'Hide' : 'Show'} what we have (${have.length})</button>
      ${ui.haveOpen ? `<div class="card" style="padding:0.25rem 0.9rem">${have.map(b => bringRow(b)).join('')}</div>` : ''}` : ''}`;
  $('#buy-mic', view).onclick = e => dictate($('#buy-text', view), e.currentTarget);
  $('#buy-add', view).onsubmit = async e => {
    e.preventDefault();
    const items = $('#buy-text', view).value.split(/,|;|\n/).map(x => x.trim()).filter(Boolean).map(x => ({ item: x[0].toUpperCase() + x.slice(1), category: 'food', buy: 1 }));
    if (!items.length) return;
    $('#buy-text', view).value = ''; $('#buy-text', view).blur();
    await act(() => api('POST', '/api/bring', { items }), items.length > 1 ? `Added ${items.length}` : `Added ${items[0].item}`).catch(() => {});
  };
}

// ----- Costs -----
const units = () => { const { groups, singles } = splitGroups(S.members); return [...groups, ...singles.map(m => [m])].map(g => g.map(m => m.id)).sort((a, b) => b.includes(S.me) - a.includes(S.me)); };
const names = ids => ids.map(id => member(id)?.name).filter(Boolean).join(' & ');
const faces = ids => ids.map(face).join('');
function renderCosts(view) {
  const list = S.expenses || [], spent = list.filter(e => e.kind === 'cost'), pays = settle(list, S.members), us = myGroup();
  view.innerHTML = `
    <div class="row"><button class="btn ember grow" data-act="receipt">${icon('camera')} Add receipt</button><button class="btn light" data-act="cost">${icon('edit')} Type it in</button></div>
    ${list.length ? `<div class="section-title">${icon('swap')} Who owes whom</div>
    <div class="card">${pays.length ? pays.map((p, n) => { const mine = p.from.some(id => us.includes(id)) || p.to.some(id => us.includes(id)); return `<div class="owes">
        <div class="grow"><b>${faces(p.from)} ${esc(names(p.from))}</b><div>${p.from.length > 1 ? 'owe' : 'owes'} ${faces(p.to)} ${esc(names(p.to))}</div></div>
        <div class="sum"><b>${euro(p.cents)}</b>${mine ? `<button class="btn small light" data-payback="${n}">Paid back</button>` : ''}</div></div>`; }).join('') : `<p style="margin:0">${icon('check')} All even, nobody owes anything.</p>`}</div>
    <div class="section-title">${icon('receipt')} Together ${euro(spent.reduce((n, e) => n + e.amount, 0))}</div>
    <div class="card" style="padding:0.25rem 0.9rem">${list.map(e => `<div class="bring-row" data-cost="${e.id}" role="button" tabindex="0" aria-label="${esc(e.title)}, ${euro(e.amount)}, open">
      <span class="kind-badge ${e.kind === 'payback' ? '' : 'food'}" style="width:2.2rem;height:2.2rem">${icon(e.kind === 'payback' ? 'swap' : e.photo ? 'receipt' : 'cart')}</span>
      <div class="grow"><div class="t">${esc(e.title)}</div><div class="muted">${face(e.paid_by)} ${esc(member(e.paid_by)?.name)} ${e.kind === 'payback' ? `to ${esc(names(e.shares))}` : 'paid'}${e.shares.length < S.members.length && e.kind !== 'payback' ? ` · for ${faces(e.shares)}` : ''}</div></div>
      <b>${euro(e.amount)}</b></div>`).join('')}</div>` : `<div class="empty">${icon('receipt')}<p>Take a photo of a receipt. The app shares the costs and shows who owes whom.</p></div>`}`;
}

/** Any photo -> a JPEG small enough to send on a bad connection, still readable. */
async function shrink(file) {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => { throw new Error('This photo cannot be opened'); });
  const k = Math.min(1, 2000 / Math.max(img.width, img.height)), c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('This photo cannot be opened'))), 'image/jpeg', 0.8));
}
function takePhoto(camera) {
  return new Promise(resolve => {
    const f = document.createElement('input');
    f.type = 'file'; f.accept = 'image/*'; f.id = 'photo-in'; f.hidden = true;
    if (camera) f.setAttribute('capture', 'environment');
    $('#photo-in')?.remove(); document.body.append(f);
    f.onchange = () => { resolve(f.files[0] || null); f.remove(); };
    f.click();
  });
}
async function receipt(camera = true) {
  const file = await takePhoto(camera);
  if (!file) return;
  try { costForm({}, await shrink(file)); } catch (e) { toast(e.message, true); }
}

function costForm(e = {}, photo = null) {
  const isNew = !e.id, all = units(), had = new Set(e.shares || S.members.map(m => m.id));
  const on = new Set(all.map((u, n) => (u.some(id => had.has(id)) ? n : -1)).filter(n => n >= 0)), touched = new Set();
  let bought = [], pic = photo && URL.createObjectURL(photo);
  sheet(`
    <h2>${isNew ? 'Add costs' : e.kind === 'payback' ? 'Paid back' : 'Costs'}</h2>
    <div id="c-pic">${pic ? `<img class="receipt" src="${pic}" alt="Your photo of the receipt">` : e.photo ? `<button class="btn light block" id="c-show">${icon('receipt')} Show the receipt</button>` : ''}</div>
    <div id="c-ai" aria-live="polite"></div>
    <div class="grid2">
      <div><label for="c-sum">Amount in €</label><input id="c-sum" class="money" inputmode="decimal" autocomplete="off" value="${e.amount ? (e.amount / 100).toFixed(2) : ''}" placeholder="0.00"></div>
      <div><label for="c-by">Who paid</label><select id="c-by">${opts(S.members.map(m => [m.id, `${m.emoji} ${m.name}`]), e.paid_by || S.me)}</select></div>
    </div>
    <label for="c-title">What for</label><input id="c-title" value="${esc(e.title)}" placeholder="Supermarket" autocomplete="off">
    ${e.kind === 'payback' ? `<p class="muted">To ${esc(names(e.shares))}</p>` : `<label>Shared by</label><div class="chips wrap" id="c-who">${all.map((u, n) => `<button type="button" class="chip" data-u="${n}">${faces(u)} ${esc(names(u))} <b></b></button>`).join('')}</div>`}
    <div id="c-bought"></div>
    ${isNew && photo ? `<button class="linkbtn" id="c-other">Take another photo</button>` : isNew ? `<button class="linkbtn" id="c-gallery">${icon('image')} Pick a photo of the receipt</button>` : ''}
    <div class="actions">${isNew ? '<button class="btn ghost" data-close>Cancel</button>' : `<button class="btn danger" id="c-del">${icon('trash')} Delete</button>`}<button class="btn ember" id="c-save">Save</button></div>
  `, (el, close) => {
    const sum = $('#c-sum', el), title = $('#c-title', el);
    const shares = () => [...on].sort().flatMap(n => { const old = all[n].filter(id => had.has(id)); return !touched.has(n) && old.length ? old : all[n]; });
    const draw = () => {
      const cents = toCents(sum.value), who = shares();
      el.querySelectorAll('[data-u]').forEach(b => {
        const n = Number(b.dataset.u), yes = on.has(n), mine = who.filter(id => all[n].includes(id));
        b.classList.toggle('on', yes); b.setAttribute('aria-pressed', yes);
        $('b', b).textContent = yes && cents ? euro(mine.reduce((s, id) => s - balances([{ id: e.id || 0, amount: cents, paid_by: -1, shares: who }], S.members).get(id), 0)) : '';
      });
    };
    draw(); sum.oninput = draw;
    el.querySelectorAll('[data-u]').forEach(b => b.onclick = () => { const n = Number(b.dataset.u); touched.add(n); on.has(n) ? on.delete(n) : on.add(n); draw(); });
    const drawBought = () => {
      $('#c-bought', el).innerHTML = bought.length ? `<label>Also tick off on the list</label><div class="needs-chips">${bought.map(b => `<button type="button" class="need ${b.on ? 'taken' : ''}" data-b="${b.id}" aria-pressed="${b.on}"><span class="who">${icon(b.on ? 'check' : 'x')}</span>${esc(b.item)}</button>`).join('')}</div>` : '';
      el.querySelectorAll('[data-b]').forEach(x => x.onclick = () => { const b = bought.find(y => y.id === Number(x.dataset.b)); b.on = !b.on; drawBought(); });
    };
    if (photo && S.ai) {
      const say = $('#c-ai', el);
      say.innerHTML = '<p class="muted"><span class="spinner"></span> Reading the receipt… You can also type.</p>';
      api('POST', '/api/ai/receipt', photo).then(r => {
        if (!el.isConnected) return;
        if (r.total && !sum.value) sum.value = (r.total / 100).toFixed(2);
        if (r.shop && !title.value) title.value = r.shop;
        if (r.date) e.date = r.date;
        bought = r.bought.map(id => S.bring.find(b => b.id === id)).filter(b => b && !b.done).map(b => ({ id: b.id, item: b.item, on: true }));
        say.innerHTML = `<p class="muted">${r.total ? 'Please check the amount.' : 'I can’t read the total. Please type it.'}</p>`;
        draw(); drawBought();
      }).catch(() => { if (el.isConnected) say.innerHTML = '<p class="muted">The receipt could not be read. Please type the amount.</p>'; });
    }
    $('#c-other', el)?.addEventListener('click', () => receipt());
    $('#c-gallery', el)?.addEventListener('click', () => receipt(false));
    $('#c-show', el)?.addEventListener('click', ev => busy(ev.currentTarget, 'Loading…', async () => {
      const r = DEMO ? { url: (await api('GET', `/api/expenses/${e.id}/photo`)).url } : await fetch(`${BASE}/api/expenses/${e.id}/photo`, { headers: { 'x-token': store.token } }).then(async x => { if (!x.ok) throw new Error('The photo could not be loaded'); return { url: URL.createObjectURL(await x.blob()) }; });
      setTimeout(() => { $('#c-pic', el).innerHTML = `<img class="receipt big" src="${r.url}" alt="Photo of the receipt">`; });
    }));
    $('#c-save', el).onclick = ev => {
      const body = { title: title.value.trim() || 'Shopping', amount: toCents(sum.value), paid_by: Number($('#c-by', el).value), shares: e.kind === 'payback' ? e.shares : shares(), kind: e.kind || 'cost', date: e.date || todayIso() };
      if (!body.amount) { sum.focus(); return toast('How much was it?', true); }
      if (!body.shares.length) return toast('Who is it for?', true);
      busy(ev.currentTarget, 'Saving…', async () => {
        const id = isNew ? (await api('POST', '/api/expenses', body)).id : (await api('PATCH', `/api/expenses/${e.id}`, body), e.id);
        let lost = false;
        if (photo) await api('PUT', `/api/expenses/${id}/photo`, photo).catch(() => { lost = true; });
        for (const b of bought.filter(x => x.on)) await api('POST', `/api/bring/${b.id}/have`, { on: true }).catch(() => {});
        ui.tab = 'bring'; ui.list = 'costs';
        await refresh({ force: true }); close();
        toast(lost ? 'Saved, but the photo did not get through' : `Saved: ${euro(body.amount)}`, lost);
      });
    };
    $('#c-del', el)?.addEventListener('click', async () => {
      if (!(await ask(`Delete “${e.title}” (${euro(e.amount)})?`))) return;
      await act(() => api('DELETE', `/api/expenses/${e.id}`), 'Deleted').catch(() => {}); close();
    });
  });
}

/** What people bring from home. */
function renderHome(view) {
  const ideaOf = b => b.idea_id && S.ideas.find(i => i.id === b.idea_id);
  const planned = new Set(S.schedule.map(x => x.idea_id).filter(Boolean));
  const group = myGroup();
  const shared = S.bring.filter(b => !b.each && !isBuy(b));
  const mine = shared.filter(b => b.assignee_id != null && group.includes(b.assignee_id));
  const open = shared.filter(b => b.assignee_id == null && !off(ideaOf(b)));
  const own = personal().filter(r => !r.ideaIds.length || r.ideaIds.some(id => !off(S.ideas.find(i => i.id === id))) || r.ids.some(id => !S.bring.find(b => b.id === id).idea_id));
  const ownDone = own.filter(r => r.packedBy.includes(S.me)).length;
  const mineDone = mine.filter(b => b.done).length;
  const allDone = shared.filter(b => b.done).length;
  // everyone else, shown per group
  const rest = S.members.filter(m => !group.includes(m.id));
  const byGroup = [...new Map(rest.map(m => { const ids = groupIds(S.members, m.id).sort(); return [ids.join(), ids]; })).values()];
  const ownRow = r => {
    const on = r.packedBy.includes(S.me);
    const names = r.ideaIds.map(id => S.ideas.find(i => i.id === id)?.title).filter(Boolean);
    const later = r.ideaIds.length && !r.ideaIds.some(id => planned.has(id));
    return `<div class="bring-row ${on ? 'done' : ''}">
      <button class="check ${on ? 'on' : ''}" data-pack="${esc(r.item)}" aria-pressed="${on}" aria-label="${esc(r.item)}: ${on ? 'you have it' : 'not yet'}">${on ? icon('check') : ''}</button>
      <div class="grow" data-bedit="${r.ids[0]}" data-all="${r.ids.join()}" role="button" tabindex="0"><div class="t">${esc(r.item)}</div>${names.length ? `<div class="muted">for ${esc(names.join(', '))}${later ? ' (if we do it)' : ''}</div>` : ''}</div>
      ${group.slice(1).map(id => `<button class="mate ${r.packedBy.includes(id) ? 'on' : ''}" data-pack="${esc(r.item)}" data-member="${id}" aria-pressed="${r.packedBy.includes(id)}" aria-label="${esc(r.item)} for ${esc(member(id)?.name)}">${r.packedBy.includes(id) ? icon('check') : ''}<span>${esc(member(id)?.name)}</span></button>`).join('')}
    </div>`;
  };
  // group open items: general + planned ideas first ("needed"), then ideas not in the plan yet ("if we do it")
  const groups = new Map();
  for (const b of open) { const k = b.idea_id && ideaOf(b) ? b.idea_id : 0; (groups.get(k) || groups.set(k, []).get(k)).push(b); }
  const sure = [...groups.keys()].filter(k => k === 0 || planned.has(k));
  const maybe = [...groups.keys()].filter(k => k !== 0 && !planned.has(k))
    .sort((a, b) => (S.ideas.find(i => i.id === b)?.score || 0) - (S.ideas.find(i => i.id === a)?.score || 0));
  const groupCard = k => {
    const i = k && S.ideas.find(x => x.id === k);
    return `<div class="group-head">${i ? `${icon(KIND[i.kind]?.icon || 'hike')} ${esc(i.title)}${i.hidden ? '' : ` <span class="count">${pts(i.score)}</span>`}` : `${icon('bring')} General`}</div>
      <div class="card" style="padding:0.25rem 0.9rem">${groups.get(k).map(b => bringRow({ ...b, idea_id: null, note: k ? null : b.note }, 'open')).join('')}</div>`;
  };
  const openCount = n => `${n} item${n === 1 ? '' : 's'}`;
  view.innerHTML = `
    <div class="row">
      <button class="btn light grow" data-act="bring-add">${icon('add')} Add item</button>
      ${S.ai && S.schedule.some(x => !x.auto) ? `<button class="btn light" data-act="bring-from-plan" aria-label="Check the plan for missing things">${icon('sparkle')} Check plan</button>` : ''}
    </div>
    ${paired() ? `<p class="muted packwith">${icon('users')} You pack with ${esc(group.slice(1).map(id => `${member(id)?.emoji} ${member(id)?.name}`).join(', '))}</p>` : ''}

    ${own.length ? `<div class="section-title">${icon('users')} My own things <span class="count">${ownDone} of ${own.length}</span></div>
      <div class="card" style="padding:0.25rem 0.9rem">${own.map(ownRow).join('')}</div>` : ''}

    <div class="section-title">${icon('list')} ${paired() ? 'We bring' : 'I bring'} <span class="count">${mineDone} of ${mine.length}</span></div>
    <div class="card" style="padding:0.25rem 0.9rem">
      ${mine.length ? `<div class="progress"><div style="width:${(100 * mineDone) / mine.length}%"></div></div>${mine.map(b => bringRow(b, 'mine')).join('')}` : `<p class="muted">Nothing yet. Tick or take something below.</p>`}
    </div>

    ${sure.length ? `<div class="section-title">${icon('hand')} Still needed <span class="count">${openCount(sure.reduce((n, k) => n + groups.get(k).length, 0))}</span></div>
      ${sure.map(groupCard).join('')}` : ''}
    ${maybe.length ? `<div class="section-title">${icon('idea')} Only if we do it <span class="count">ideas not in the plan yet</span></div>
      <button class="btn ghost block" data-act="maybe" aria-expanded="${!!ui.maybeOpen}">${ui.maybeOpen ? 'Hide' : 'Show'} ${openCount(maybe.reduce((n, k) => n + groups.get(k).length, 0))} for ${maybe.length} idea${maybe.length > 1 ? 's' : ''}</button>
      ${ui.maybeOpen ? maybe.map(groupCard).join('') : ''}` : ''}

    <div class="section-title">${icon('users')} Everyone <span class="count">${allDone} of ${shared.length} there</span></div>
    ${rest.length ? `<button class="btn ghost block" data-act="others" ${byGroup.length ? '' : 'hidden'} aria-expanded="${ui.othersOpen}">${ui.othersOpen ? 'Hide' : 'Show'} what the others bring</button>` : ''}
    ${ui.othersOpen ? byGroup.map(ids => {
      const l = shared.filter(b => ids.includes(b.assignee_id));
      return `<div class="group-head">${esc(ids.map(id => `${member(id)?.emoji} ${member(id)?.name}`).join(' & '))}</div>
        <div class="card" style="padding:0.25rem 0.9rem">
          ${own.length ? `<p class="muted">Own things: ${ids.map(id => `${member(id)?.emoji} ${own.filter(r => r.packedBy.includes(id)).length}/${own.length}`).join(' · ')}</p>` : ''}
          ${l.length ? l.map(b => bringRow(b, 'other')).join('') : '<p class="muted">Nothing taken yet.</p>'}</div>`;
    }).join('') : ''}`;
}

// ----- Today (trip mode) -----
const slotIdx = id => SLOTS.findIndex(s => s.id === id);
function nowSlot() {
  const h = new Date().getHours();
  return h < 10 ? 0 : h < 12 ? 1 : h < 14 ? 2 : h < 18 ? 3 : h < 20 ? 4 : 5;
}
const mealItems = x => S.bring.filter(b => (x.idea_id && b.idea_id === x.idea_id) || (b.note && b.note.toLowerCase().includes(x.title.replace(/^(cook|kochen|cuisiner)\s*:\s*/i, '').toLowerCase().slice(0, 12))));

function renderToday(view) {
  const days = tripDays();
  if (!days.length) {
    view.innerHTML = `<div class="empty">${icon('plan')}<p>No trip dates yet.</p><button class="btn" data-act="settings">${icon('settings')} Set up stays</button></div>`;
    return;
  }
  const today = todayIso();
  const d = ui.day;
  const isToday = d === today;
  const before = today < days[0];
  const items = inOrder(S.schedule.filter(s => s.date === d));
  const now = isToday ? nowSlot() : -1;
  // "Now" = what belongs to the current part of the day; otherwise the next thing coming up
  const current = isToday ? items.find(x => slotIdx(x.slot) === now) : null;
  const next = current || items.find(x => slotIdx(x.slot) >= now) || null;
  const free = SLOTS.filter(sl => !items.some(x => x.slot === sl.id) && (!isToday || slotIdx(sl.id) >= now));
  const home = stayForDay(d);
  const tomorrow = inOrder(S.schedule.filter(s => s.date === addDays(d, 1)));
  const meals = items.filter(x => x.kind === 'meal' && x.cook_id);
  const idea = x => x?.idea_id && S.ideas.find(i => i.id === x.idea_id);
  const goBtn = x => {
    const st = x.auto === 'checkin' && stay(x.stay_id);
    if (st?.lat != null) return `<a class="btn ember navbtn" href="${esc(navUrl(st.lat, st.lng, st.address))}" target="_blank" rel="noopener">${icon('nav')} Navigate to ${esc(townOf(st))}</a>`;
    const i = idea(x);
    if (!i || !goUrl(i)) return '';
    return `<a class="btn ember navbtn" href="${esc(goUrl(i))}" target="_blank" rel="noopener">${icon('nav')} Navigate to ${esc(i.parking ? 'parking' : placeOf(i) || i.title)}</a>`;
  };
  const daysLeft = Math.round((new Date(days[0] + 'T12:00') - new Date(today + 'T12:00')) / 86400000);
  view.innerHTML = `
    ${before ? `<div class="banner" style="border-radius:0.75rem;margin-bottom:0.75rem">Preview: the trip starts in ${daysLeft} day${daysLeft > 1 ? 's' : ''}. <button class="linkbtn" data-act="preview-off">Back to planning</button></div>` : ''}
    ${dayNav(d)}
    ${next ? `<div class="card nextup">
      <div class="muted"><b class="nowtag ${current ? 'live' : ''}">${current ? 'Now' : isToday ? 'Next' : 'First up'}</b> · ${SLOTS[slotIdx(next.slot)].label} ${wxBadge(wx(d, next.slot))}</div>
      <h2>${icon(kindIcon(next))} ${esc(next.title)}</h2>
      ${photoBlock(idea(next))}
      ${next.note ? `<p>${esc(next.note)}</p>` : ''}
      ${next.kind === 'meal' && next.cook_id ? `<p>${icon('cook')} ${face(next.cook_id)} ${esc(member(next.cook_id)?.name)} cooks</p>` : ''}
      ${goBtn(next)}
      ${routeLink(idea(next), 'btn light navbtn', 'Walking route in Komoot')}
      <div class="row readrow"><button class="btn small ghost grow" data-act="say-next">${icon('speak')} Read this</button><button class="btn small ghost grow" data-act="say-day">${icon('plan')} Read day</button></div>
    </div>` : `<div class="card nextup"><h2>${icon('rest')} ${items.length ? 'All done for today' : 'Nothing planned. Enjoy!'}</h2>
      <div class="row wrap"><button class="btn light" data-act="say-day">${icon('speak')} Read the day</button></div></div>`}
    ${home?.lat != null ? `<a class="btn ghost block" style="margin-bottom:0.75rem" href="${navUrl(home.lat, home.lng, home.address)}" target="_blank" rel="noopener">${icon('home')} Back to ${esc(home.name)}</a>` : ''}

    ${items.length ? `<div class="section-title">${icon('plan')} The day</div>
    <div class="card" style="padding:0.25rem 0.9rem">
      ${items.map(x => {
        const past = isToday && slotIdx(x.slot) < now;
        return `<div class="bring-row ${past ? 'done' : ''}" data-open-item="${x.id}" role="button" tabindex="0">
          <span class="kind-badge ${badge(isCulture(x) ? 'culture' : x.kind)}" style="width:2.2rem;height:2.2rem">${icon(kindIcon(x))}</span>
          <div class="grow"><div class="t">${esc(x.title)}</div><div class="muted">${SLOTS[slotIdx(x.slot)].label}</div></div>
          ${x === next ? `<span class="tag ok">${current ? 'now' : 'next'}</span>` : ''}
        </div>`;
      }).join('')}
    </div>` : ''}

    ${meals.map(x => {
      const its = mealItems(x);
      if (!its.length) return '';
      return `<div class="section-title">${icon('cook')} ${esc(x.title.replace(/^(cook|kochen|cuisiner)\s*:\s*/i, ''))} <span class="count">${face(x.cook_id)} cooks</span></div>
      <div class="card" style="padding:0.25rem 0.9rem">${its.map(b => bringRow({ ...b, idea_id: null, note: null }, 'other')).join('')}</div>`;
    }).join('')}

    ${free.length ? `<div class="freeline"><span class="muted">Still free:</span>${free.map(sl => `<button class="chip" data-fill="${sl.id}">${icon('add')}${sl.label}</button>`).join('')}</div>` : ''}

    ${tomorrow.length ? `<div class="section-title">${icon('right')} Tomorrow</div>
    <div class="card muted">${tomorrow.map(x => `${SLOTS[slotIdx(x.slot)].label}: <b>${esc(x.title)}</b>`).join('<br>')}</div>` : ''}`;
  swipeDays(view);
}

// ----- Map tab -----
/** A stay with its links (booking page, house rules, ...). Anyone can add one. */
const stayLinks = s => `<div class="card staycard" style="border-left:6px solid ${stayColor(s)}">
  <div class="row"><div class="grow"><b>${esc(s.name)}</b>${s.address ? `<div class="muted">${esc(s.address)}</div>` : ''}</div>
    ${s.lat != null ? `<a class="btn small light" href="${esc(navUrl(s.lat, s.lng, s.address))}" target="_blank" rel="noopener" aria-label="Navigate to ${esc(s.name)}">${icon('nav')} Go</a>` : ''}</div>
  ${(s.links || []).map(l => `<div class="bring-row">
    <a class="grow" href="${esc(l.url)}" target="_blank" rel="noopener"><span class="t">${icon('link')} ${esc(l.title || l.url)}</span>${l.note ? `<span class="muted">${esc(l.note)}</span>` : ''}</a>
    <button class="icon-only" data-unlink="${l.id}" aria-label="Remove the link ${esc(l.title || l.url)}">${icon('trash')}</button>
  </div>`).join('')}
  <button class="lnk quiet" data-addlink="${s.id}">${icon('add')} Add link</button>
</div>`;

function stayLinkForm(s) {
  sheet(`
    <h2>Add a link to ${esc(s.name)}</h2>
    <label for="l-url">Link</label><input id="l-url" type="url" placeholder="https://www.airbnb.com/rooms/…">
    <p class="muted">Airbnb links show the listing’s name. Other links show the website.</p>
    <div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn ember" id="l-save">Add</button></div>
  `, (el, close) => {
    $('#l-save', el).onclick = async e => {
      const url = $('#l-url', el).value.trim();
      if (!/https?:\/\//.test(url)) return toast('Paste a full link, starting with https://', true);
      busy(e.currentTarget, 'Reading…', async () => {
        await api('POST', `/api/stays/${s.id}/links`, { url });
        await refresh({ force: true });
        close();
      });
    };
  });
}

function renderMap(view) {
  const days = tripDays();
  const d = ui.day;
  const stops = d ? dayStops({ ...S, date: d }) : [];
  view.innerHTML = `
    ${days.length ? dayNav(d) : ''}
    <div class="mapwrap">
      <div id="map" role="application" aria-label="Map of the day"></div>
      <button class="mapbtn" data-act="fit" aria-label="${ui.mapAll ? 'Show this day' : 'Show everything'}">${icon('fit')}</button>
    </div>
    ${stops.length ? `<div class="ilist stoplist">${stops.map(s => `<button class="irow" data-open-item="${s.item.id}">
        <span class="num ${s.assumed ? 'guess' : ''}">${s.n}</span>
        <span class="grow"><b>${esc(s.item.title)}</b><span class="info"><span>${SLOTS[slotIdx(s.item.slot)]?.label} · ${s.name ? `${s.assumed ? 'probably ' : ''}${esc(s.name)}` : 'no place yet'}</span></span></span>${icon('right')}</button>`).join('')}</div>`
      : days.length ? '<p class="muted" style="text-align:center">Nothing planned this day yet.</p>' : ''}
    <div class="section-title">${icon('home')} Stays</div>
    ${S.stays.map(stayLinks).join('') || '<p class="muted">No stays yet.</p>'}
`;
  mountMap(stops);
}

/** A slightly bent line, so there and back do not lie on top of each other. Points in lat/lng plus the arrow in the middle. */
function bend(a, b) {
  const Z = 12, p = map.project([a.lat, a.lng], Z), q = map.project([b.lat, b.lng], Z);
  const dx = q.x - p.x, dy = q.y - p.y, c = { x: (p.x + q.x) / 2 - dy * 0.16, y: (p.y + q.y) / 2 + dx * 0.16 };
  const at = t => ({ x: (1 - t) ** 2 * p.x + 2 * t * (1 - t) * c.x + t * t * q.x, y: (1 - t) ** 2 * p.y + 2 * t * (1 - t) * c.y + t * t * q.y });
  const ll = o => map.unproject([o.x, o.y], Z);
  const m = at(0.54), n = at(0.56);
  return { line: Array.from({ length: 25 }, (_, k) => ll(at(k / 24))), mid: ll(m), deg: (Math.atan2(n.y - m.y, n.x - m.x) * 180) / Math.PI };
}

function mountMap(stops, el = 'map') {
  if (map) { map.remove(); map = null; }
  const demoBounds = [[47.55, 6.45], [48.75, 8.55]];
  map = L.map(el, { zoomControl: false, ...(DEMO ? { minZoom: 7, maxZoom: 13, maxBounds: demoBounds } : {}) }).setView([48.0, 7.5], 8);
  L.tileLayer(DEMO ? 'tiles/{z}/{x}/{y}.png' : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    { maxZoom: DEMO ? 13 : 18, maxNativeZoom: DEMO ? 11 : 18, minZoom: DEMO ? 7 : 0, bounds: DEMO ? demoBounds : undefined, attribution: '© OpenStreetMap' }).addTo(map);
  const { spots, legs } = dayRoute(stops, ui.day && homes(ui.day, S.stays).morning);
  const today = spots.length > 0;
  const taken = p => spots.some(s => Math.abs(s.lat - p.lat) < 0.0008 && Math.abs(s.lng - p.lng) < 0.0012);
  const pin = (html, cls, size) => L.divIcon({ html: `<div class="pin ${cls}">${html}</div>`, className: '', iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
  const all = [];
  // everything else: small and grey while a day is shown
  for (const s of S.stays) if (s.lat != null) {
    all.push([s.lat, s.lng]);
    if (!taken(s)) L.marker([s.lat, s.lng], { icon: pin(icon('home'), today ? 'home off' : 'home', today ? 26 : 34), title: s.name }).addTo(map)
      .bindPopup(`<b>${esc(s.name)}</b><br>${esc(s.address || '')}<br>${s.start_date ? `${fmtDay(s.start_date)} → ${fmtDay(s.end_date)}` : ''}`);
  }
  for (const i of S.ideas) if (i.lat != null && !i.archived) {
    all.push([i.lat, i.lng]);
    if (!taken(i)) L.marker([i.lat, i.lng], { icon: pin(icon((KIND[i.kind] || KIND.activity).icon), today ? 'off' : '', today ? 24 : 34), title: i.title }).addTo(map)
      .bindPopup(`<b>${esc(i.title)}</b><br>${pts(i.score)}${today ? ', not on this day' : ''}<br><a href="${esc(goUrl(i))}" target="_blank" rel="noopener">Directions</a>`);
  }
  // the day: numbered spots and arrows to the next one
  for (const { from, to } of legs) {
    const { line, mid, deg } = bend(from, to);
    L.polyline(line, { color: '#fff', weight: 8, opacity: 0.9, interactive: false }).addTo(map);
    L.polyline(line, { color: '#2a52c6', weight: 4, interactive: false }).addTo(map);
    L.marker(mid, { interactive: false, keyboard: false, zIndexOffset: 300, icon: L.divIcon({ className: '', iconSize: [26, 26], iconAnchor: [13, 13], html: `<svg class="arrowhead" viewBox="0 0 26 26" style="transform:rotate(${deg.toFixed(0)}deg)"><path d="M6 4 22 13 6 22 10 13Z"/></svg>` }) }).addTo(map);
  }
  for (const s of spots) {
    const ns = numbers(s.stops.map(x => x.n));
    L.marker([s.lat, s.lng], { zIndexOffset: 600, title: s.name, icon: L.divIcon({ className: 'stopwrap', iconSize: null, html: `<div class="stop ${s.home ? 'home' : ''} ${s.assumed && !s.home ? 'guess' : ''}">${s.home ? icon('home') : ''}${ns ? `<b>${ns}</b>` : ''}</div>` }) }).addTo(map)
      .bindPopup(`<b>${esc(s.name)}</b><br>${s.stops.length ? '' : 'You start here'}${s.stops.map(x => `${x.n}. ${esc(x.item.title)}`).join('<br>')}<br><a href="${esc((s.stops.find(x => !x.assumed && x.idea && goUrl(x.idea)) && goUrl(s.stops.find(x => !x.assumed && x.idea && goUrl(x.idea)).idea)) || navUrl(s.lat, s.lng))}" target="_blank" rel="noopener">Directions</a>`);
  }
  const show = (l, anim = false) => {
    if (l.length === 1) map.setView(l[0], 13, { animate: anim });
    else if (l.length) map.fitBounds(l, { padding: [48, 48], maxZoom: 14, animate: anim });
  };
  const dayView = () => [...spots.map(s => [s.lat, s.lng]), ...legs.flatMap(l => bend(l.from, l.to).line)];
  // a redraw keeps the part of the map you were looking at, unless the day looks different now
  const sig = `${ui.day} ${spots.map(s => `${s.lat},${s.lng}`).join(' ')}`;
  if (ui.mapView?.sig === sig) map.setView(ui.mapView.at, ui.mapView.zoom, { animate: false });
  else { ui.mapAll = false; show(today ? dayView() : all); }
  map.on('moveend', () => { if (map) ui.mapView = { sig, at: map.getCenter(), zoom: map.getZoom() }; });
  ui.fitMap = () => { ui.mapAll = !ui.mapAll && today; show(ui.mapAll || !today ? [...all, ...dayView()] : dayView(), true); };
  setTimeout(() => map?.invalidateSize(), 50);
}

// ---------- sheets ----------
let sheetDirty = false; // something typed that is not saved yet
let closeSheet = null; // closes the open sheet
let sheetIdea = null; // the idea shown in the open sheet, redrawn when something changes
let sheetBack = null; // idea to return to when the current form closes
let comingFrom = null;
let cancelAsk = null; // answers an open yes/no question with no
function sheet(html, onMount) {
  const root = $('#sheet-root');
  const before = $('.sheet', root);
  const kept = before && { title: $('h2', before)?.textContent, top: before.scrollTop };
  root.innerHTML = `<div class="backdrop ${before ? 'still' : ''}"><div class="sheet" role="dialog" aria-modal="true">
    <div class="sheethead"><div class="grab"></div><button class="sheet-x" aria-label="Close">${icon('x')}</button></div>${html}</div></div>`;
  const el = $('.sheet', root);
  sheetDirty = false; sheetIdea = null;
  if (comingFrom) { sheetBack = comingFrom; comingFrom = null; } else if (!before) sheetBack = null;
  const close = closeSheet = () => {
    if (sheetBack) { const b = sheetBack; sheetBack = null; pendingRender = true; return ideaSheet(b.id, b.opt); }
    sheetIdea = null;
    root.innerHTML = ''; closeSheet = null; sheetDirty = false;
    if (rec) { rec.cancel(); rec = null; }
    hush();
    pendingRender = false;
    render();
  };
  el.addEventListener('input', () => { sheetDirty = true; });
  $('.backdrop', root).onclick = e => { if (e.target.classList.contains('backdrop')) dismissSheet(); };
  $('.sheet-x', el).onclick = dismissSheet;
  root.querySelectorAll('[data-close]').forEach(b => b.onclick = close);
  onMount?.(el, close);
  // a second tap while it is still saving must not save twice
  el.querySelectorAll('.actions .btn.ember, .actions .btn.danger').forEach(b => {
    const run = b.onclick;
    if (run) b.onclick = async e => {
      if (b.dataset.busy) return;
      b.dataset.busy = '1';
      try { await run.call(b, e); } catch { /* already shown */ } finally { delete b.dataset.busy; }
    };
  });
  dragToClose(el);
  const h = $('h2', el);
  if (h) {
    el.setAttribute('aria-label', h.textContent);
    h.setAttribute('tabindex', '-1');
    h.focus({ preventScroll: true });
    if (kept?.title === h.textContent) el.scrollTop = kept.top; // same sheet redrawn
  }
  armBack();
}
/** Close by X, back button, swipe or tap outside: ask first if something would be lost. */
async function dismissSheet() {
  if (sheetDirty && $('#sheet-root .actions .btn.ember') && !(await ask('Close without saving?', 'Discard', 'Keep editing'))) return;
  closeSheet?.();
}
function dragToClose(el) {
  let y0 = null, dy = 0;
  el.addEventListener('touchstart', e => {
    y0 = el.scrollTop <= 0 && !e.target.closest('input, textarea, select, iframe') ? e.touches[0].clientY : null; dy = 0;
  }, { passive: true });
  el.addEventListener('touchmove', e => {
    if (y0 == null) return;
    dy = e.touches[0].clientY - y0;
    if (dy <= 0) { if (el.style.transform) el.style.transform = ''; else y0 = null; return; }
    if (e.cancelable) e.preventDefault();
    el.style.transition = 'none'; el.style.transform = `translateY(${dy}px)`;
  }, { passive: false });
  const end = () => {
    if (y0 == null) return;
    y0 = null; el.style.transition = ''; el.style.transform = '';
    if (dy > 110) dismissSheet();
  };
  el.addEventListener('touchend', end);
  el.addEventListener('touchcancel', () => { dy = 0; end(); });
}

// ---------- the phone's back button: closes what is open, then goes to the first tab, then leaves ----------
let backArmed = false;
const homeTab = () => MODE_TABS[mode()][0][0];
const canGoBack = () => $('#sheet-root').children.length > 0 || !!(store.token && S && !ui.setupView && ui.tab !== homeTab());
function armBack() {
  if (backArmed || !canGoBack()) return;
  try { history.pushState({ trippy: 1 }, ''); backArmed = true; } catch { /* not allowed in some previews */ }
}
document.addEventListener('click', () => setTimeout(armBack));
window.addEventListener('popstate', () => {
  if (rejoinToken(location.hash)) return;
  backArmed = false;
  if (cancelAsk) cancelAsk();
  else if (closeSheet) dismissSheet();
  else if (canGoBack()) goTab(homeTab());
  else return history.back();
  setTimeout(armBack);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { if (cancelAsk) cancelAsk(); else if (closeSheet) dismissSheet(); }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('div[role=button]')) { e.preventDefault(); e.target.click(); }
});
function goTab(tab) {
  if (ui.tab !== tab) ui.mapView = null;
  if (tab !== 'plan') ui.placing = null;
  ui.tab = tab; ls.set('tab', tab);
  render();
  requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, 0)));
}

const opts = (pairs, sel) => pairs.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(sel ?? '') ? 'selected' : ''}>${esc(l)}</option>`).join('');
const stayOpts = sel => opts([['', 'Any stay'], ...S.stays.map(s => [s.id, s.name])], sel);
const memberOpts = (sel, none = 'Nobody yet') => opts([['', none], ...S.members.map(m => [m.id, `${m.emoji} ${m.name}`])], sel);
const slotOpts = sel => opts(SLOTS.map(s => [s.id, s.label]), sel);

function readIdeaForm(el, draft) {
  const picked = [...el.querySelectorAll('[data-slotpick].on')].map(b => b.dataset.slotpick);
  return {
    // only a guess that nobody touched: the AI may still sort it
    slots: draft.slots || $('#f-slots', el).dataset.touched ? picked : undefined,
    title: $('#f-title', el).value.trim(), description: $('#f-desc', el).value.trim(), details: $('#f-details', el).value.trim(),
    kind: $('#f-kind', el).value, stay_id: $('#f-stay', el).value ? Number($('#f-stay', el).value) : null,
    duration: $('#f-dur', el).value, cost: $('#f-cost', el).value, dogs: $('#f-dogs', el).value,
    weather: $('#f-weather', el).value, place: $('#f-place', el).value.trim(), url: $('#f-url', el).value.trim(), route_url: $('#f-route', el).value.trim(), image_url: $('#f-image', el)?.value.trim(),
    lat: draft.lat ?? null, lng: draft.lng ?? null,
    // the built link follows the place; only a different one is kept
    maps_url: [autoMapsUrl(draft), ''].includes($('#f-maps', el).value.trim()) ? '' : $('#f-maps', el).value.trim(),
    parking: $('#f-parking', el).value.trim(),
    source_url: draft.source_url || '',
    needs: draft.id ? undefined : draft.needs,
    // the whole group is the normal case and stays empty, so it follows the group
    people: draft.people || Number($('#f-people', el).value) !== Number(S.trip?.group_size || S.members.length) ? $('#f-people', el).value : null,
    filled: draft.newNeeds ? true : undefined,
  };
}
async function saveIdea(body, draft) {
  if (!body.title) throw new Error('Give it a title');
  if (body.maps_url && !isMapsLink(body.maps_url)) throw new Error('That is not a Google Maps link');
  const moved = (body.place || '') !== (draft.place || '') || (body.maps_url || '') !== (draft.maps_url || '');
  if (moved) { body.lat = null; body.lng = null; }
  if ((body.place || body.maps_url) && body.lat == null && body.kind !== 'food') {
    const g = await api('POST', '/api/geocode', { place: body.place, maps_url: body.maps_url }).catch(e => ({ down: e.message }));
    if (g.lat != null) { body.lat = g.lat; body.lng = g.lng; }
    if (g.lat == null || g.approx) setTimeout(() => toast(g.down ? `Saved, but without a map pin: ${g.down}` : g.approx ? 'The map only knows the town. Paste the Google Maps link for the exact spot' : 'Not found on the map. Paste its Google Maps link under Edit → Links', true), 900);
  }
  return draft.id ? api('PATCH', `/api/ideas/${draft.id}`, body) : api('POST', '/api/ideas', body);
}
/** Writes the edited list of an existing idea; who brings what stays. */
async function saveNeeds(ideaId, before, rows) {
  const kept = new Map(rows.filter(n => n.id && n.item.trim()).map(n => [n.id, n]));
  for (const old of before) {
    const n = kept.get(old.id);
    if (!n) await api('DELETE', `/api/bring/${old.id}`);
    else if (n.item !== old.item || (n.qty || '') !== (old.qty || '') || howOf(n) !== howOf(old)) await api('PATCH', `/api/bring/${old.id}`, { item: n.item.trim(), qty: n.qty || '', ...(howOf(n) !== howOf(old) && howBody(howOf(n))) });
  }
  const items = rows.filter(n => !n.id && n.item.trim()).map(n => ({ ...n, idea_id: ideaId, assignee_id: null }));
  if (items.length) await api('POST', '/api/bring', { items });
}
const fold = (key, ic, label, body, open = false) => `<details class="fold" ${keepOpen(key, open)}><summary>${icon(ic)}<span class="grow">${label}</span>${icon('down-small')}</summary><div class="foldbody">${body}</div></details>`;
const ideaFields = draft => `
    <label for="f-title">Title</label><input id="f-title" value="${esc(draft.title)}">
    <div class="grid2">
      <div><label for="f-kind">Type</label><select id="f-kind">${opts([['activity', 'Activity'], ['culture', 'Culture'], ['home', 'At home (games, movies…)'], ['restaurant', 'Eat out'], ['food', 'Cook / buy']], draft.kind)}</select></div>
      <div><label for="f-stay">Stay</label><select id="f-stay">${stayOpts(draft.stay_id)}</select></div>
    </div>
    <div class="label" id="l-slots">Good for</div>
    <div class="chips wrap" id="f-slots" role="group" aria-labelledby="l-slots">${SLOTS.map(sl => { const on = slotsOf(draft).includes(sl.id); return `<button type="button" class="chip ${on ? 'on' : ''}" data-slotpick="${sl.id}" aria-pressed="${on}">${icon(sl.icon)}${sl.label}</button>`; }).join('')}</div>
    <div class="isfood"><label for="f-people">For how many people</label><input id="f-people" type="number" inputmode="numeric" min="1" max="50" value="${esc(draft.people || S.trip?.group_size || S.members.length)}"></div>
    <label for="f-desc">Description</label><textarea id="f-desc" rows="2">${esc(draft.description)}</textarea>
    <div class="nofood"><label for="f-place">Place (name as on Google Maps)</label><input id="f-place" value="${esc(isCoords(draft.place) ? draft.title : draft.place)}" placeholder="Restaurant Adler, Hinterzarten"></div>
    ${fold('f-more', 'list', draft.kind === 'food' ? 'Recipe, time, cost' : 'Details, time, cost', `
      <label for="f-details">${draft.kind === 'food' ? 'Recipe' : 'Details'}</label><textarea id="f-details" rows="${draft.details ? 6 : 2}" placeholder="steps, tips, how to get there…">${esc(draft.details)}</textarea>
      <div class="grid2">
        <div><label for="f-dur">Duration</label><input id="f-dur" value="${esc(draft.duration)}" placeholder="2 h"></div>
        <div><label for="f-cost">Cost</label><input id="f-cost" value="${esc(draft.cost)}" placeholder="free"></div>
        <div class="nofood" ${hasDogs() ? '' : 'hidden'}><label for="f-dogs">Dogs</label><select id="f-dogs">${opts([['unknown', 'Not sure'], ['yes', 'Dogs ok'], ['no', 'No dogs']], draft.dogs)}</select></div>
        <div class="nofood"><label for="f-weather">Weather</label><select id="f-weather">${opts([['any', 'Any weather'], ['snow', 'Needs snow'], ['dry', 'Dry only']], draft.weather)}</select></div>
      </div>`)}
    ${fold('f-links', 'link', 'Links and parking', `
      <div class="nofood"><label for="f-maps">Google Maps link</label><input id="f-maps" value="${esc(mapsLinkOf(draft))}" placeholder="filled in from the place"></div>
      <div class="nofood"><label for="f-parking">Parking</label><input id="f-parking" value="${esc(draft.parking)}" placeholder="name or Google Maps link"></div>
      <div class="nofood"><label for="f-route">Komoot route</label><input id="f-route" value="${esc(draft.route_url)}" placeholder="https://www.komoot.com/tour/…"></div>
      <label for="f-url">${draft.kind === 'food' ? 'Own recipe link' : 'Website'}</label><input id="f-url" value="${esc(draft.url)}" placeholder="https://…">
      ${draft.id ? `<label for="f-image">Photo link</label><input id="f-image" value="${esc(hasPhoto(draft) ? draft.image_url : '')}" placeholder="optional">` : ''}`)}`;

function ideaForm(draft, { title = 'New idea', saveLabel = 'Post idea' } = {}) {
  const sim = draft.id ? [] : similarIdeas(draft.title);
  const needCount = (draft.id ? S.bring.filter(b => b.idea_id === draft.id) : draft.needs || []).length;
  sheet(`
    <h2>${title}</h2>
    ${sim.length ? `<div class="card" style="background:var(--accent-soft);border:0;padding:0.7rem">
      Looks similar to ${sim.map(s => `<b>${esc(s.title)}</b>`).join(', ')}.
      <div class="row wrap" style="margin-top:0.4rem">${sim.slice(0, 2).map(s => `<button class="btn small" data-upvote="${s.id}">${icon('up')} Vote “${esc(s.title)}” instead</button>`).join('')}</div>
    </div>` : ''}
    ${draft.source_url ? `<a class="lnk" href="${esc(draft.source_url)}" target="_blank" rel="noopener">${icon('cook')} Recipe from ${esc(siteOf(draft.source_url))}</a>` : ''}
    ${draft.unread && draft.kind === 'food' ? `<div class="tip" role="note">${icon('idea')}<div class="grow">The website didn’t let the app read this recipe, so the ingredients below are the AI’s own version. For the original, copy the recipe’s text and paste that instead.</div></div>` : ''}
    ${ideaFields(draft)}
    ${fold('f-needs', draft.kind === 'food' ? 'cart' : 'bring', `${draft.kind === 'food' ? 'Ingredients' : 'What we need'}${needCount ? ` <span class="count">${needCount}</span>` : ''}`, `<div id="f-needs"></div>
      <div class="row" style="margin-top:0.4rem"><input id="f-need" placeholder="add item, e.g. sledges" aria-label="Add item"><button class="btn light" id="f-need-add" aria-label="Add item">${icon('add')}</button></div>`)}
    <div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn ember" id="f-save">${saveLabel}</button></div>
  `, (el, close) => {
    const kindSync = () => el.querySelectorAll('.nofood').forEach(x => { x.style.display = $('#f-kind', el).value === 'food' || x.hidden ? 'none' : ''; }); el.querySelectorAll('.isfood').forEach(x => { x.style.display = $('#f-kind', el).value === 'food' ? '' : 'none'; });
    $('#f-kind', el).addEventListener('change', kindSync); kindSync();
    el.querySelectorAll('[data-slotpick]').forEach(b => b.onclick = () => {
      const on = b.classList.toggle('on'); b.setAttribute('aria-pressed', on);
      $('#f-slots', el).dataset.touched = '1'; sheetDirty = true;
    });
    $('#f-kind', el).addEventListener('change', () => { // another type, another guess
      if (draft.slots || $('#f-slots', el).dataset.touched) return;
      const guess = slotsOf({ kind: $('#f-kind', el).value, title: $('#f-title', el).value });
      el.querySelectorAll('[data-slotpick]').forEach(b => { const on = guess.includes(b.dataset.slotpick); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    });
    // edited on a copy, so Cancel changes nothing
    const before = draft.id ? S.bring.filter(b => b.idea_id === draft.id) : [];
    // a new recipe replaces the ingredients; what someone already said they bring stays
    const merged = () => {
      const hit = n => before.find(b => itemKey(b.item) === itemKey(n.item));
      return [...draft.newNeeds.map(n => (hit(n) ? { ...hit(n), qty: n.qty } : n)), ...before.filter(b => (b.assignee_id != null || b.done) && !draft.newNeeds.some(n => hit(n) === b))];
    };
    const rows = (draft.newNeeds ? merged() : draft.id ? before : draft.needs || []).map(n => ({ ...n }));
    if (!draft.id) draft.needs = rows;
    const drawNeeds = () => {
      $('#f-needs', el).innerHTML = rows.map((n, k) => `<div class="need-row">
        <input class="grow" data-n="${k}" data-f="item" value="${esc(n.item)}" aria-label="Item">
        <input class="qty" data-n="${k}" data-f="qty" value="${esc(n.qty)}" placeholder="Amount" aria-label="How much ${esc(n.item)}">
        <button type="button" class="icon-only" data-rm="${k}" aria-label="Remove ${esc(n.item)}">${icon('trash')}</button></div>
        <div style="margin:-0.1rem 0 0.5rem">${howSelect(`data-how="${k}"`, n)}</div>`).join('') || '<span class="muted">Nothing yet</span>';
      el.querySelectorAll('[data-n]').forEach(x => x.oninput = () => { rows[x.dataset.n][x.dataset.f] = x.value; });
      el.querySelectorAll('[data-how]').forEach(x => x.onchange = () => Object.assign(rows[x.dataset.how], howBody(x.value)));
      el.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { rows.splice(Number(b.dataset.rm), 1); drawNeeds(); });
    };
    const addNeed = () => {
      const v = $('#f-need', el).value.split(',').map(x => x.trim()).filter(Boolean);
      rows.push(...v.map(item => ({ item, category: isFood($('#f-kind', el).value) ? 'food' : 'gear' })));
      $('#f-need', el).value = ''; drawNeeds();
    };
    $('#f-need-add', el).onclick = addNeed;
    $('#f-need', el).onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addNeed(); } };
    drawNeeds();
    el.querySelectorAll('[data-upvote]').forEach(b => b.onclick = async () => {
      await act(() => api('POST', `/api/ideas/${b.dataset.upvote}/vote`, { value: 1 }), 'Voted');
      ls.del('draft'); close();
    });
    $('#f-save', el).onclick = async () => {
      addNeed(); // typed but not yet added
      try { await act(async () => { await saveIdea(readIdeaForm(el, draft), draft); if (draft.id) await saveNeeds(draft.id, before, rows); }, draft.id ? 'Saved' : 'Posted'); }
      catch { return; }
      if (!draft.id) ls.del('draft');
      close();
    };
  });
}

/** Go through several AI ideas one by one: big, simple, read aloud. */
/** A whole list at once: untick what you don't want, add the rest. Nobody has voted on them yet. */
function pickIdeas(drafts) {
  const keep = new Set(drafts.filter(d => !d.exists));
  sheet(`
    <h2>${drafts.length} ideas found</h2>
    <div class="card" style="padding:0.25rem 0.9rem">
      ${drafts.map((d, n) => `<div class="bring-row">
        <button class="check ${keep.has(d) ? 'on' : ''}" data-pick="${n}" aria-pressed="${keep.has(d)}" aria-label="Add ${esc(d.title)}">${keep.has(d) ? icon('check') : ''}</button>
        <div class="grow"><div class="t">${esc(d.title)}</div><div class="muted">${d.exists ? `Already there: ${esc(d.exists)}` : esc([KIND[d.kind]?.label, stay(d.stay_id)?.name, d.duration].filter(Boolean).join(' · '))}</div></div>
      </div>`).join('')}
    </div>
    <div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn ember" id="l-add"></button></div>
  `, (el, close) => {
    const add = $('#l-add', el);
    const count = () => { add.textContent = `Add ${keep.size} idea${keep.size === 1 ? '' : 's'}`; add.disabled = !keep.size; };
    count();
    el.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => {
      const d = drafts[b.dataset.pick], on = !keep.has(d);
      on ? keep.add(d) : keep.delete(d);
      b.classList.toggle('on', on); b.innerHTML = on ? icon('check') : ''; b.setAttribute('aria-pressed', on);
      count();
    });
    add.onclick = () => busy(add, 'Adding…', async () => {
      let n = 0;
      for (const d of drafts.filter(x => keep.has(x))) { await saveIdea({ ...d, vote: false }, d); keep.delete(d); n++; } // after an error, the rest can be tried again
      ls.del('draft'); if ($('#magic')) $('#magic').value = '';
      close(); await refresh({ force: true });
      toast(`Added ${n} idea${n === 1 ? '' : 's'}`);
    });
  });
}
function reviewIdeas(drafts) {
  let n = 0, posted = 0;
  const show = () => {
    if (n >= drafts.length) {
      ls.del('draft');
      $('#sheet-root').innerHTML = '';
      render();
      toast(posted ? `Posted ${posted} idea${posted > 1 ? 's' : ''}` : 'Nothing posted');
      return;
    }
    const d = drafts[n];
    const sim = d.exists ? S.ideas.filter(i => i.title === d.exists) : similarIdeas(d.title);
    const say = () => speak(`Idea ${n + 1} of ${drafts.length}. ${d.title}. ${d.description || ''}${d.needs?.length ? ` We would need: ${d.needs.map(x => x.item).join(', ')}.` : ''}${sim.length ? ` Similar to ${sim[0].title}, which is already there.` : ''}`);
    sheet(`
      <div class="review">
        <div class="counter">Idea ${n + 1} of ${drafts.length}</div>
        <h2 class="sr">Check idea</h2>
        <h3>${esc(d.title)}</h3>
        ${d.description ? `<p>${esc(d.description)}</p>` : ''}
        <div>${d.place ? `<span class="tag">${icon('pin')}${esc(d.place)}</span>` : ''}${d.stay_id ? `<span class="tag">${icon('home')}${esc(stay(d.stay_id)?.name)}</span>` : ''}${!hasDogs() ? '' : d.dogs === 'yes' ? `<span class="tag ok">${icon('dog')}dogs ok</span>` : d.dogs === 'no' ? `<span class="tag warn">${icon('nodog')}no dogs</span>` : ''}</div>
        ${d.source_url ? `<a class="lnk" href="${esc(d.source_url)}" target="_blank" rel="noopener">${icon('cook')} Recipe: ${esc(siteOf(d.source_url))}</a>` : ''}
        ${d.details ? `<details class="idetails"><summary>${icon(d.kind === 'food' ? 'cook' : 'list')} ${d.kind === 'food' ? 'Recipe' : 'Details'}</summary><div class="dtext">${esc(d.details).replace(/\n/g, '<br>')}</div></details>` : ''}
        ${d.needs?.length ? `<p style="font-size:1rem;margin:0.5rem 0 0"><b>${d.kind === 'food' ? 'Ingredients' : 'What we need'}:</b> ${d.needs.map(n => esc(n.qty ? `${n.item} (${n.qty})` : n.item)).join(', ')}</p>` : ''}
        ${sim.length ? `<p class="card" style="background:var(--accent-soft);border:0;font-size:1rem">Already there: <b>${esc(sim[0].title)}</b></p>` : ''}
        <div class="actions" style="flex-direction:column">
          ${sim.length ? `<button class="btn ember block" id="r-vote">${icon('up')} Vote for “${esc(sim[0].title)}”</button>` : `<button class="btn ember block" id="r-post">${icon('check')} Post it</button>`}
          <button class="btn light block" id="r-say">${icon('speak')} Read aloud</button>
          ${sim.length ? `<button class="btn ghost block" id="r-post">${icon('add')} Post as a new idea anyway</button>` : ''}
          <div class="row"><button class="btn ghost grow" id="r-edit">${icon('edit')} Change</button><button class="btn ghost grow" id="r-skip">${icon('x')} Skip</button></div>
        </div>
      </div>`, el => {
      if (isEasy()) say();
      $('#r-say', el).onclick = say;
      $('#r-skip', el).onclick = () => { n++; show(); };
      $('#r-post', el)?.addEventListener('click', async () => { try { await saveIdea({ ...d }, d); posted++; } catch (e) { return toast(e.message, true); } n++; show(); refresh(); });
      $('#r-vote', el)?.addEventListener('click', async () => { await api('POST', `/api/ideas/${sim[0].id}/vote`, { value: 1 }).catch(() => {}); n++; show(); refresh(); });
      $('#r-edit', el).onclick = () => {
        sheet(`<h2>Change idea</h2>${ideaFields(d)}<div class="actions"><button class="btn ghost" id="e-back">Back</button><button class="btn ember" id="e-save">Post it</button></div>`, el2 => {
          $('#e-back', el2).onclick = show;
          $('#e-save', el2).onclick = async () => { try { await saveIdea(readIdeaForm(el2, d), d); posted++; } catch (e) { return toast(e.message, true); } n++; show(); refresh(); };
        });
      };
    });
  };
  show();
}

/** Check-in / check-out: always there, on the dates of the stay. Only the time of day and a note can be set. */
function transitSheet(x) {
  const s = stay(x.stay_id);
  sheet(`
    <h2>${esc(x.title)}</h2>
    ${nudgeRow(x)}
    <p class="lead">${esc(s?.name)}${s?.address ? `<br><span class="muted">${esc(s.address)}</span>` : ''}</p>
    <div class="links">
      ${s?.lat != null ? `<a class="lnk" href="${esc(navUrl(s.lat, s.lng, s.address))}" target="_blank" rel="noopener">${icon('nav')} Navigate</a>` : ''}
      ${(s?.links || []).map(l => `<a class="lnk" href="${esc(l.url)}" target="_blank" rel="noopener">${icon('link')} ${esc(l.title || l.url)}</a>`).join('')}
    </div>
    <label for="x-slot">When on ${fmtDay(x.date)}</label><select id="x-slot">${slotOpts(x.slot)}</select>
    <label for="x-note">Note</label><input id="x-note" value="${esc(x.note)}" placeholder="e.g. from 15:00, key box 1234">
    <p class="muted">The day follows the dates of the stay. Change those under Settings, Stays.</p>
    <div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn ember" id="x-save">Save</button></div>
  `, (el, close) => {
    el.querySelectorAll('[data-nudge]').forEach(b => b.onclick = async () => { await nudge(S.schedule.find(y => y.id === x.id), Number(b.dataset.nudge)); transitSheet(S.schedule.find(y => y.id === x.id)); });
    $('#x-save', el).onclick = async () => {
      await act(() => api('PATCH', `/api/schedule/${x.id}`, { slot: $('#x-slot', el).value, note: $('#x-note', el).value }), 'Saved');
      close();
    };
  });
}

function scheduleForm(x, toWhere = false) {
  const card = S.ideas.find(i => i.id === x.idea_id);
  const where0 = card ? card.maps_url || card.place || '' : '';
  const guess = x.id && dayStops({ ...S, date: x.date }).find(s => s.item.id === x.id && s.assumed)?.name;
  const chosen = { date: x.date, slot: x.slot };
  const good = card ? slotsOf(card) : [];
  sheet(`
    <h2>Edit plan entry</h2>
    <div class="label" id="l-date">Day</div>
    <div class="chips" role="group" aria-labelledby="l-date">${tripDays().map(d => `<button type="button" class="chip ${d === x.date ? 'on' : ''}" data-set="date" data-v="${d}" aria-pressed="${d === x.date}">${fmtDay(d)}</button>`).join('')}</div>
    <div class="label" id="l-slot">When</div>
    <div class="chips wrap" role="group" aria-labelledby="l-slot">${SLOTS.map(sl => `<button type="button" class="chip ${sl.id === x.slot ? 'on' : ''} ${card && !good.includes(sl.id) ? 'off' : ''}" data-set="slot" data-v="${sl.id}" aria-pressed="${sl.id === x.slot}">${icon(sl.icon)}${sl.label}</button>`).join('')}</div>
    <label for="s-kind">Type</label><select id="s-kind">${opts(Object.entries(ITEM_KINDS).map(([k, [, l]]) => [k, l]), x.kind)}</select>
    <label for="s-title">Title</label><input id="s-title" value="${esc(x.title)}" placeholder="e.g. Raclette night, Nap & board games">
    <div id="s-where-wrap"><label for="s-where">Where (name or Google Maps link)</label><input id="s-where" value="${esc(where0)}" placeholder="${esc(guess ? `probably ${guess}` : 'same place as before')}"></div>
    <label for="s-note">Note</label><input id="s-note" value="${esc(x.note)}" placeholder="meet 10:00 at the car">
    <div id="s-cook-wrap"><label for="s-cook">Who cooks</label><select id="s-cook">${memberOpts(x.cook_id, '–')}</select></div>

    ${x.kind === 'meal' && S.ai ? `<button class="btn light block" id="s-shop" style="margin-top:0.75rem">${icon('cart')} Shopping list for this meal</button>` : ''}
    <div class="actions">
      <button class="btn danger" id="s-del">${icon('trash')} Delete</button>
      <button class="btn ember" id="s-save">Save</button>
    </div>
  `, (el, close) => {
    const kindSel = $('#s-kind', el), cookWrap = $('#s-cook-wrap', el);
    const syncKind = () => { cookWrap.style.display = kindSel.value === 'meal' ? '' : 'none'; };
    kindSel.onchange = syncKind; syncKind();
    el.querySelectorAll('[data-set]').forEach(b => b.onclick = () => {
      chosen[b.dataset.set] = b.dataset.v; sheetDirty = true;
      el.querySelectorAll(`[data-set="${b.dataset.set}"]`).forEach(o => { o.classList.toggle('on', o === b); o.setAttribute('aria-pressed', o === b); });
    });
    $('.chips .on', el)?.scrollIntoView({ block: 'nearest', inline: 'center' });
    $('#s-save', el).onclick = async () => {
      const body = {
        ...chosen, kind: kindSel.value,
        title: $('#s-title', el).value.trim(), note: $('#s-note', el).value.trim(),
        cook_id: kindSel.value === 'meal' && $('#s-cook', el).value ? Number($('#s-cook', el).value) : null,
      };
      if (!body.title) return toast('Give it a title', true);
      const where = $('#s-where', el).value.trim();
      if (where !== where0) body.where = where;
      const r = await act(() => api('PATCH', `/api/schedule/${x.id}`, body), 'Saved');
      if (r?.unplaced) toast('Saved, but not found on the map. Paste its Google Maps link instead', true);
      else if (r?.approx) toast('The map only knows the town. Paste the Google Maps link for the exact spot', true);
      ui.day = body.date;
      close();
    };
    if (toWhere) setTimeout(() => $('#s-where', el).focus(), 50);
    $('#s-del', el).addEventListener('click', async () => {
      sheetBack = null; close(); takeOff(x);
    });
    $('#s-shop', el)?.addEventListener('click', async e => {
      const b = e.currentTarget;
      b.innerHTML = '<span class="spinner"></span> Thinking…';
      try {
        const dish = x.title.replace(/^(cook|kochen|cuisiner)\s*:\s*/i, '');
        const r = await api('POST', '/api/ai/shopping', { dish, people: S.members.length || 4 });
        previewBring(r.items.map(i => ({ ...i, category: 'food', note: `for ${dish}` })), `Shopping: ${dish}`);
      } catch (err) { toast(err.message, true); b.textContent = 'Try again'; }
    });
  });
}

function previewBring(items, title = 'Add to the list', after = null) {
  if (!items.length) return toast('Nothing new to add', true);
  sheet(`
    <h2>${esc(title)}</h2>
    <p class="muted">Untick what you don't need.</p>
    <div class="card" style="padding:0.25rem 0.9rem">
      ${items.map((b, n) => `<div class="bring-row">
        <button class="check on" data-pick="${n}" aria-pressed="true" aria-label="Keep ${esc(b.item)}">${icon('check')}</button>
        <div class="grow"><div class="t">${esc(b.item)}</div><div class="muted">${CATS[b.category] || ''}${b.qty ? ` · ${esc(b.qty)}` : ''}${b.note ? ` · ${esc(b.note)}` : ''}</div></div>
        ${b.each ? `<span class="tag">${icon('users')} each person</span>` : isBuy(b) ? `<span class="tag">${icon('cart')} buy</span>` : `<select data-who="${n}" style="width:auto;max-width:8rem" aria-label="Who brings ${esc(b.item)}">${memberOpts(b.assignee_id, 'Open')}</select>`}
      </div>`).join('')}
    </div>
    <div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn ember" id="p-add">Add to list</button></div>
  `, (el, close) => {
    const keep = new Set(items.map((_, n) => n));
    el.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => {
      const n = Number(b.dataset.pick);
      keep.has(n) ? keep.delete(n) : keep.add(n);
      b.classList.toggle('on', keep.has(n)); b.innerHTML = keep.has(n) ? icon('check') : '';
      b.setAttribute('aria-pressed', keep.has(n));
    });
    $('#p-add', el).onclick = async () => {
      const chosen = items.map((b, n) => ({ ...b, assignee_id: Number(el.querySelector(`[data-who="${n}"]`)?.value) || null })).filter((_, n) => keep.has(n));
      await act(() => api('POST', '/api/bring', { items: chosen }), `Added ${chosen.length} items`);
      after ? after() : close();
    };
  });
}

function bringAddSheet() {
  sheet(`
    <h2>Add to the list</h2>
    <div class="row" style="align-items:flex-start">
      <label for="b-text" class="sr">Items</label>
      <textarea id="b-text" class="grow" rows="3" placeholder="e.g. “Sarah brings wine and chocolate, Max the snow chains”"></textarea>
      <button class="mic" id="b-mic" style="background:var(--tint)" aria-label="Start talking">${icon('mic')}</button>
    </div>
    <div class="actions">
      ${S.ai ? `<button class="btn ember" id="b-ai">${icon('sparkle')} Sort it out</button>` : ''}
      <button class="btn light" id="b-manual">${icon('edit')} One item</button>
    </div>
  `, el => {
    const ta = $('#b-text', el);
    $('#b-mic', el).onclick = e => dictate(ta, e.currentTarget);
    $('#b-manual', el).onclick = () => bringForm({ item: ta.value.trim() });
    $('#b-ai', el)?.addEventListener('click', async e => {
      if (!ta.value.trim()) return toast('Type or say what people bring', true);
      busy(e.currentTarget, 'Sorting…', async () => { const r = await api('POST', '/api/ai/bring', { text: ta.value }); previewBring(r.items); });
    });
  });
}

function bringForm(b = {}, all = [b.id]) { // all: the same "each person" thing listed for several activities
  const isNew = !b.id;
  sheet(`
    <h2>${isNew ? 'Add item' : 'Edit item'}</h2>
    <label for="b-item">Item</label><input id="b-item" value="${esc(b.item)}" placeholder="Raclette cheese">
    <div class="grid2">
      <div><label for="b-qty">Amount</label><input id="b-qty" value="${esc(b.qty)}" placeholder="1 kg"></div>
      <div><label for="b-cat">Category</label><select id="b-cat">${opts(Object.entries(CATS), b.category || 'other')}</select></div>
    </div>
    <label for="b-how">Where it comes from</label><select id="b-how">${opts([['buy', 'We buy it (shopping list)'], ['home', 'Somebody brings it from home'], ['each', 'Each person brings their own']], howOf(b))}</select>
    <label for="b-who" data-home>Who brings it</label><select id="b-who" data-home>${memberOpts(b.assignee_id ?? (isNew ? '' : ''), 'Nobody yet (open)')}</select>
    <label for="b-note">Note</label><input id="b-note" value="${esc(b.note)}">
    <div class="actions">
      ${isNew ? '<button class="btn ghost" data-close>Cancel</button>' : `<button class="btn danger" id="b-del">${icon('trash')} Delete</button>`}
      <button class="btn ember" id="b-save">Save</button>
    </div>
  `, (el, close) => {
    const how = $('#b-how', el), showWho = () => el.querySelectorAll('[data-home]').forEach(x => { x.hidden = how.value !== 'home'; });
    how.onchange = showWho; showWho();
    if (isNew && !b.how) $('#b-cat', el).onchange = () => { how.value = $('#b-cat', el).value === 'food' ? 'buy' : 'home'; showWho(); };
    $('#b-save', el).onclick = async () => {
      const body = { item: $('#b-item', el).value.trim(), qty: $('#b-qty', el).value, category: $('#b-cat', el).value, assignee_id: how.value === 'home' ? Number($('#b-who', el).value) || null : null, note: $('#b-note', el).value, ...howBody(how.value) };
      if (!body.item) return toast('What is it?', true);
      await act(() => isNew ? api('POST', '/api/bring', body) : Promise.all(all.map(id => api('PATCH', `/api/bring/${id}`, body))));
      close();
    };
    $('#b-del', el)?.addEventListener('click', async () => {
      if (!(await ask(`Delete “${b.item}”?`))) return;
      await act(() => Promise.all(all.map(id => api('DELETE', `/api/bring/${id}`))), 'Removed'); close();
    });
  });
}

async function adminSheet() {
  if (!me()?.admin) return adminLogin();
  const { groups, singles } = splitGroups(S.members);
  const bin = m => (m.id === S.me ? '' : `<button class="btn small ghost" data-remove="${m.id}" aria-label="Remove ${esc(m.name)}">${icon('trash')}</button>`);
  const who = m => `<span>${m.emoji} ${esc(m.name)}${m.id === S.me ? ' <span class="muted">(you)</span>' : ''}</span>`;
  sheet(`
    <h2>People and groups</h2>
    ${groups.map((g, n) => `<div class="teambox">
      <div class="row"><b class="grow">${icon('users')} Group ${n + 1}</b><button class="btn small ghost" data-split="${g[0].id}">Split up</button></div>
      ${g.map(m => `<div class="bring-row"><div class="grow t">${who(m)}</div>${bin(m)}</div>`).join('')}
      ${singles.length ? `<button class="btn small light block" data-join="${n}">${icon('add')} Add ticked people to group ${n + 1}</button>` : ''}
    </div>`).join('')}
    ${singles.length ? `<div class="section-title">Not in a group</div>
    <div class="card" style="padding:0.25rem 0.9rem">${singles.map(m => `<div class="bring-row">
      <label class="check-row grow"><input type="checkbox" value="${m.id}"> ${who(m)}</label>${bin(m)}
    </div>`).join('')}</div>
    ${singles.length > 1 ? `<button class="btn light block" id="a-group">${icon('users')} Make a new group of the ticked</button>` : ''}` : ''}
    <div class="section-title">${icon('add')} Add a person</div>
    <label for="a-name">Their name</label><input id="a-name" maxlength="30" placeholder="e.g. Alex">
    <p class="muted">Then send them their link. They need no password or trip code.</p>
    <div class="actions"><button class="btn ghost" id="a-back">Back</button><button class="btn ember" id="a-save">Add</button></div>
  `, el => {
    const admin = async (path, body, done) => {
      try { await api('POST', path, body); } catch (e) { return toast(e.message, true); }
      await refresh({ force: true });
      toast(done);
      adminSheet();
    };
    const ticked = () => [...el.querySelectorAll('input[type=checkbox]:checked')].map(x => Number(x.value));
    $('#a-back', el).onclick = settingsSheet;
    $('#a-group', el)?.addEventListener('click', () => {
      if (ticked().length < 2) return toast('Tick at least two people', true);
      admin('/api/admin/group', { member_ids: ticked() }, 'Group made');
    });
    el.querySelectorAll('[data-join]').forEach(b => b.onclick = () => {
      if (!ticked().length) return toast('First tick who to add, below', true);
      admin('/api/admin/group', { member_ids: [...groups[b.dataset.join].map(m => m.id), ...ticked()] }, 'Added to the group');
    });
    // one id on its own dissolves that whole group
    el.querySelectorAll('[data-split]').forEach(b => b.onclick = () => admin('/api/admin/group', { member_ids: [Number(b.dataset.split)] }, 'Group split up'));
    el.querySelectorAll('[data-remove]').forEach(b => b.onclick = async () => {
      const m = member(Number(b.dataset.remove));
      // ask() opens on top; redraw the sheet either way
      if (await ask(`Remove ${m.name}? Their votes are deleted, what they bring is open again and their link stops working.`, 'Remove')) await admin('/api/admin/remove', { member_id: m.id }, `${m.name} removed`);
      else adminSheet();
    });
    $('#a-save', el).onclick = () => {
      const name = $('#a-name', el).value.trim();
      if (!name) return toast('Who is it?', true);
      admin('/api/members', { name }, `${name} added`);
    };
  });
}

function adminLogin() {
  sheet(`
    <h2>Become admin</h2>
    <p class="muted">Enter the password once. From then on you can add, group and remove people.</p>
    <label for="a-pw">Admin password</label><input id="a-pw" type="password" autocomplete="current-password">
    <div class="actions"><button class="btn ghost" id="a-back">Back</button><button class="btn ember" id="a-go">Make me admin</button></div>
  `, el => {
    $('#a-back', el).onclick = settingsSheet;
    $('#a-go', el).onclick = async () => {
      const pw = $('#a-pw', el).value;
      try { await api('POST', '/api/admin/check', { admin_password: pw }); } catch (e) { return toast(e.message, true); }
      await refresh({ force: true });
      toast('You are admin now');
      adminSheet();
    };
    $('#a-pw', el).onkeydown = e => { if (e.key === 'Enter') $('#a-go', el).click(); };
  });
}

// Chrome hands us this when the app can be installed
let installPrompt = null;
const isInstalled = () => ['standalone', 'fullscreen', 'minimal-ui'].some(m => matchMedia(`(display-mode: ${m})`).matches) || navigator.standalone === true;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; offerInstall(); });
/** Ask once per phone, as soon as the person is in and nothing else is open. After that it is only in the settings. */
let offerTimer = null;
function offerInstall() {
  const can = () => installPrompt && !ls.get('install-asked') && !isInstalled() && matchMedia('(pointer: coarse)').matches
    && !document.hidden && $('.tabbar') && !$('#sheet-root').children.length && !isBusy();
  clearTimeout(offerTimer);
  if (!can()) return; // the next redraw tries again
  offerTimer = setTimeout(() => {
    if (!can()) return;
    ls.set('install-asked', '1');
    if (!ls.get('install-asked')) return; // cannot remember it: better never than every time
    sheet(`<div class="installask"><img src="/icons/sledge-192.png" alt="" width="72" height="72">
      <h2>Install the app?</h2>
      <p class="muted">It goes on your home screen and shows the plan without signal too.</p></div>
      <button class="btn ember block" id="i-yes">${icon('install')} Install</button>
      <button class="btn ghost block" data-close style="margin-top:0.55rem">Not now</button>`, (el, close) => {
      $('#i-yes', el).onclick = () => { installApp(); close(); };
    });
  }, 1200);
}
window.addEventListener('appinstalled', () => { installPrompt = null; ls.set('install-asked', '1'); toast('Installed: look for “Trip” on your home screen'); });
async function installApp() {
  if (installPrompt) {
    const p = installPrompt;
    installPrompt = null;
    p.prompt();
    return;
  }
  toast(isInstalled() ? 'You are already in the installed app'
    : 'Open in Chrome, then menu ⋮ → “Add to Home screen”');
}

/** The personal link for Claude, ChatGPT or a bot (aiapi.js on the server). */
async function aiSheet() {
  let path;
  try { path = (await api('GET', '/api/ai-link')).path; } catch (e) { return toast(e.message, true); }
  const url = location.origin + BASE + path;
  const copy = async (text, done, box) => {
    try { await navigator.clipboard.writeText(text); toast(done); }
    catch { box.innerHTML = `<textarea readonly rows="4" style="margin-top:0.6rem" aria-label="Copy this">${esc(text)}</textarea>`; $('textarea', box).select(); }
  };
  sheet(`<h2>Use your own AI</h2>
    <p>It can add ideas, fill the bring list and plan, in your name. A bot that can open links only needs this message:</p>
    <button class="btn ember block" id="ai-msg">${icon('sparkle')} Copy message for your AI</button>
    <button class="btn light block" id="ai-url" style="margin-top:0.55rem">${icon('link')} Copy only the link</button>
    <div id="ai-box"></div>
    <details class="idetails" style="margin:0.9rem 0"><summary>${icon('list')} Using the Claude or ChatGPT app?</summary><div class="dtext">These need the link once as a connector:<br>
      <b>Claude:</b> Customize → Connectors → Add custom connector, paste the link, no sign in.<br>
      <b>ChatGPT:</b> on a computer, open chatgpt.com/plugins → + → Add custom MCP server. Paste the link as Server URL, No authentication, Create as a plugin, then install it. In a chat, type @ and pick it.<br>
      <b>Doesn't work?</b> Ask your AI for a list and paste it under Ideas.</div></details>
    <button class="btn ghost block" id="ai-new">Make a new link</button>
    <p class="muted">Voting stays with you. An AI can only plan ideas that at least 2 of you like. The link is only for you, don't share it.</p>`, el => {
    const box = $('#ai-box', el);
    $('#ai-msg', el).onclick = () => copy(`This is my personal link to our trip app: ${url}\nOpen it first. It explains how you can read our trip and add ideas, things to bring and plans for me. Don't share the link.`, 'Copied. Paste it to your AI', box);
    $('#ai-url', el).onclick = () => copy(url, 'Link copied', box);
    $('#ai-new', el).onclick = async () => {
      if (!(await ask('Make a new link? The old one stops working, so your AI needs the new one.', 'New link'))) return;
      try { await api('POST', '/api/ai-link/new'); } catch (e) { return toast(e.message, true); }
      await aiSheet(); toast('This is your new link');
    };
  });
}

async function showLinks(box) {
  let links;
  try { links = await api('GET', '/api/links'); } catch (e) { box.innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; }
  // mine first
  links.sort((a, b) => (b.id === S.me) - (a.id === S.me));
  box.innerHTML = links.map(m => `<div class="bring-row">
    <div class="grow t">${m.emoji} ${esc(m.name)}${m.id === S.me ? ' <span class="muted">(you)</span>' : ''}</div>
    <button class="btn small light" data-send="${m.id}" aria-label="Send ${esc(m.name)}'s link">${icon('link')} Send</button>
  </div>`).join('');
  box.querySelectorAll('[data-send]').forEach(b => b.onclick = async () => {
    const m = links.find(x => x.id === Number(b.dataset.send));
    const url = rejoinLink(location.origin + BASE, m.token);
    try {
      if (navigator.share) await navigator.share({ title: S.trip_name, text: `${m.name}, your link to ${S.trip_name}:`, url });
      else { await navigator.clipboard.writeText(url); toast('Link copied'); }
    } catch (e) {
      // share sheet closed, or no clipboard here: show the link to copy by hand
      if (e.name !== 'AbortError') b.parentNode.insertAdjacentHTML('afterend', `<input readonly value="${esc(url)}" aria-label="Link for ${esc(m.name)}">`);
    }
  });
}

/** Opened from a re-join link: become that person, if the link is still good. */
async function useRejoinLink() {
  const token = rejoinToken(location.hash);
  if (!token || DEMO) return;
  const inChatApp = /; wv\)|FBAN|FBAV|Instagram|Line\//.test(navigator.userAgent);
  if (!inChatApp) history.replaceState(null, '', `${BASE}/`);
  else toast('To install the app: menu ⋮ → “Open in Chrome”');
  const res = await fetch(`${BASE}/api/state`, { headers: { 'x-token': token } }).catch(() => null);
  if (!res?.ok) return toast(res ? 'That link no longer works' : 'No connection, open the link again later', true);
  store.token = token;
  S = null; ls.del('state');
  render();
  await refresh({ force: true });
  connectLive();
}
window.addEventListener('hashchange', useRejoinLink);

function settingsSheet() {
  const m = me();
  sheet(`
    <h2>Settings</h2>
    <div class="me"><span>${m?.emoji}</span><b>${esc(m?.name)}</b>${m?.admin ? '<span class="tag">admin</span>' : ''}</div>
    <button class="switch ${isEasy() ? 'on' : ''}" id="t-easy" aria-pressed="${isEasy()}"><span class="knob"></span><span>Easy view on this phone<small>Large text, strong contrast, read aloud</small></span></button>
    <button class="switch ${askOn() ? 'on' : ''}" id="t-voice" aria-pressed="${askOn()}"><span class="knob"></span><span>Ask button<small>Say what you want to change, check it, accept it. Always on in easy view.</small></span></button>
    <div style="height:0.9rem"></div>
    ${DEMO || TRIP !== '1' ? '' : `<a class="fold rowbtn" href="/home" style="text-decoration:none;color:inherit">${icon('home')}<span class="grow">Family app<small class="muted" style="display:block;font-weight:400">Calendar, meals and lists for every day</small></span>${icon('right')}</a>`}
    ${fold('set-trip', 'edit', 'Trip details', `
      <label for="t-name">Trip name</label><input id="t-name" value="${esc(S.trip_name)}">
      <div class="grid2">
        <div><label for="t-size">People</label><input id="t-size" type="number" inputmode="numeric" min="1" max="50" value="${esc(S.trip?.group_size || S.members.length)}"></div>
        <div><label for="t-dogs">Dogs</label><input id="t-dogs" value="${esc(S.trip?.dogs)}" placeholder="none"></div>
      </div>
      <label for="t-notes">Notes for planning (the AI uses these)</label><textarea id="t-notes" rows="2" placeholder="diet, interests, kids, car…">${esc(S.trip?.notes)}</textarea>
      <button class="btn ember block" id="t-save" style="margin-top:0.75rem">Save trip details</button>`)}
    ${fold('set-stays', 'home', `Stays <span class="count">${S.stays.length}</span>`, `
      ${S.stays.map(s => `
      <div class="card" data-stay-card="${s.id}" style="border-left:6px solid ${stayColor(s)}">
        <label>Name</label><input data-f="name" value="${esc(s.name)}" placeholder="Name" aria-label="Name">
        <label>Address</label>
        <div class="row"><input data-f="address" value="${esc(s.address)}" placeholder="Street, town" aria-label="Address"><button class="btn light" data-geo="${s.id}" aria-label="Find on map">${icon('pin')}</button></div>
        <div class="muted" data-geo-status="${s.id}">${s.lat != null ? 'Found on the map' : 'No pin yet: tap the pin button after entering the address'}</div>
        <div class="grid2">
          <div><label>Check-in</label><input type="date" data-f="start_date" value="${esc(s.start_date)}" aria-label="Check-in"></div>
          <div><label>Check-out</label><input type="date" data-f="end_date" value="${esc(s.end_date)}" aria-label="Check-out"></div>
        </div>
        <div class="row" style="margin-top:0.6rem"><button class="btn small danger" data-del-stay="${s.id}">Remove</button><button class="btn small right" data-save-stay="${s.id}">Save stay</button></div>
      </div>`).join('')}
      <button class="btn light block" id="add-stay">${icon('add')} Add stay</button>`, !S.stays.length)}
    ${fold('set-links', 'link', 'Re-join links', `
      <p class="muted">For a new phone. Whoever opens a link is that person, so send it only to them.</p>
      <div id="t-links"><p class="muted">Loading…</p></div>`)}
    <button class="fold rowbtn" id="t-addperson">${icon('users')}<span class="grow">${m?.admin ? 'People and groups' : 'Become admin'}</span>${icon('right')}</button>
    <button class="fold rowbtn" id="t-ai">${icon('sparkle')}<span class="grow">Use your own AI</span></button>
    ${isInstalled() ? '' : `<button class="fold rowbtn" id="t-install">${icon('install')}<span class="grow">Install the app on this phone</span></button>`}
    ${tripDays().length && todayIso() < tripDays()[0] && !ui.previewTrip ? `<button class="fold rowbtn" id="t-preview">${icon('sun')}<span class="grow">Preview the view for during the trip</span></button>` : ''}
    ${S.schedule.some(x => !x.auto) ? '' : `<button class="fold rowbtn" id="t-redo">${icon('sparkle')}<span class="grow">Run the trip setup again</span></button>`}
    ${DEMO ? '<button class="btn light block" id="demo-reset" style="margin-top:0.55rem">Reset sample data</button><button class="btn light block" id="demo-onboard" style="margin-top:0.5rem">Try the onboarding (empty trip)</button>' : ''}
  `, (el, close) => {
    $('#t-easy', el).onclick = () => { setEasy(!isEasy()); settingsSheet(); };
    showLinks($('#t-links', el));
    $('#t-addperson', el).onclick = adminSheet;
    $('#t-ai', el).onclick = aiSheet;
    $('#t-install', el)?.addEventListener('click', installApp);
    $('#t-voice', el).onclick = () => { ls.set('voice', ls.get('voice') === '0' ? '1' : '0'); settingsSheet(); };
    $('#t-save', el).onclick = async () => {
      await act(() => api('PATCH', '/api/trip', { name: $('#t-name', el).value, group_size: $('#t-size', el).value, dogs: $('#t-dogs', el).value, notes: $('#t-notes', el).value }), 'Saved').catch(() => {});
    };
    $('#t-preview', el)?.addEventListener('click', () => { ui.previewTrip = true; close(); });
    $('#t-redo', el)?.addEventListener('click', async () => { await act(() => api('PATCH', '/api/trip', { setup_done: false })); close(); });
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
      status.textContent = `Found: ${g.label || 'on the map'}`;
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
    $('#demo-onboard', el)?.addEventListener('click', async () => { window.DEMO_EMPTY(); await refresh({ force: true }); close(); });
    $('#demo-reset', el)?.addEventListener('click', async () => { window.DEMO_RESET(); ui.day = null; await refresh(); close(); toast('Sample data reset'); });
  });
}

/** In-app yes/no dialog (window.confirm is blocked in some contexts). */
function ask(question, yes = 'Delete', no = 'Cancel') {
  return new Promise(resolve => {
    const wrap = document.createElement('div');
    wrap.className = 'backdrop dialog';
    wrap.innerHTML = `<div class="askbox" role="alertdialog" aria-modal="true" aria-label="${esc(question)}"><p>${esc(question)}</p>
      <div class="actions"><button class="btn ghost" data-a="0">${esc(no)}</button><button class="btn danger" data-a="1">${esc(yes)}</button></div></div>`;
    $('#sheet-root').append(wrap);
    const done = v => { wrap.remove(); cancelAsk = null; resolve(v); };
    cancelAsk = () => done(false);
    wrap.onclick = e => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a !== undefined) done(a === '1'); else if (e.target === wrap) done(false);
    };
    $('[data-a="0"]', wrap).focus();
    armBack();
  });
}

function menu(title, buttons) {
  sheet(`<h2>${esc(title)}</h2>${buttons.map((b, n) => `<button class="menuitem ${b.cls || ''}" data-m="${n}">${b.label}</button>`).join('')}`, (el, close) => {
    el.querySelectorAll('[data-m]').forEach(btn => btn.onclick = async () => {
      const b = buttons[Number(btn.dataset.m)];
      try { await b.run(); } catch {} finally { if (!b.keep) close(); }
    });
  });
}

function previewPlan(items) {
  sheet(`
    <h2>Suggestion for ${fmtDay(ui.day)}</h2>
    <p class="muted">Untick what you don't want.</p>
    <div class="card" style="padding:0.25rem 0.9rem">
      ${items.map((x, n) => { const sl = SLOTS.find(s => s.id === x.slot); return `<div class="bring-row">
        <button class="check on" data-pick="${n}" aria-pressed="true" aria-label="Keep ${esc(x.title)}">${icon('check')}</button>
        <div class="grow"><div class="t">${esc(x.title)}</div>
        <div class="muted">${sl.label}${x.note ? ` · ${esc(x.note)}` : ''}</div></div>
      </div>`; }).join('')}
    </div>
    <div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn ember" id="pp-add">Add to plan</button></div>
  `, (el, close) => {
    const keep = new Set(items.map((_, n) => n));
    el.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => {
      const n = Number(b.dataset.pick);
      keep.has(n) ? keep.delete(n) : keep.add(n);
      b.classList.toggle('on', keep.has(n)); b.innerHTML = keep.has(n) ? icon('check') : '';
    });
    $('#pp-add', el).onclick = async () => {
      await act(async () => { for (const [n, x] of items.entries()) if (keep.has(n)) await api('POST', '/api/schedule', { ...x, participants: [] }); }, 'Day planned');
      close();
    };
  });
}

async function busy(btn, label, fn) {
  const html = btn.innerHTML;
  btn.disabled = true; btn.innerHTML = `<span class="spinner"></span> ${label}`;
  try { await fn(); } catch (e) { toast(e.message, true); }
  btn.disabled = false; btn.innerHTML = html;
}

// ---------- voice assistant ----------
const nextUp = () => {
  const today = todayIso();
  const items = inOrder(S.schedule.filter(x => x.date === today));
  const now = nowSlot();
  return items.find(x => slotIdx(x.slot) === now) || items.find(x => slotIdx(x.slot) > now) || null;
};
function screenSummary() {
  const tab = ui.tab;
  if (tab === 'today') {
    const x = ui.day === todayIso() ? nextUp() : inOrder(S.schedule.filter(y => y.date === ui.day))[0];
    if (!x) return `${fmtDay(ui.day, true)}. Nothing planned. Enjoy!`;
    const w = wx(x.date, x.slot);
    const i = x.idea_id && S.ideas.find(y => y.id === x.idea_id);
    return `${slotIdx(x.slot) === nowSlot() && x.date === todayIso() ? 'Now' : 'Next'}: ${x.title}, ${x.slot}.${w ? ` Weather: ${WX[w][1]}.` : ''}${i?.lat != null || i?.place ? '' : ''}`;
  }
  if (tab === 'plan' || tab === 'map') return daySpeech(ui.day);
  if (tab === 'ideas') {
    const live = S.ideas.filter(i => !i.archived);
    const todo = live.filter(i => { const v = myVote(i); return !v.value && !v.star; });
    return `${live.length} ideas. ${todo.length ? `${todo.length} are waiting for your vote, for example ${todo[0].title}.` : 'You voted on all of them.'} Top ideas: ${live.slice(0, 3).map(i => i.title).join(', ')}.`;
  }
  if (tab === 'bring') {
    if (ui.list === 'costs') {
      const pays = settle(S.expenses || [], S.members);
      return `Together we spent ${euro((S.expenses || []).filter(e => e.kind === 'cost').reduce((n, e) => n + e.amount, 0))}. ${pays.map(p => `${names(p.from)} ${p.from.length > 1 ? 'owe' : 'owes'} ${names(p.to)} ${euro(p.cents)}.`).join(' ') || 'Nobody owes anything.'}`;
    }
    const planned = new Set(S.schedule.map(x => x.idea_id)), buy = S.bring.filter(b => isBuy(b) && !b.done && (!b.idea_id || planned.has(b.idea_id)));
    const toBuy = buy.length ? `Still to buy: ${buy.map(b => b.item).join(', ')}.` : 'Nothing to buy.';
    if ((ui.list || 'buy') === 'buy') return toBuy;
    const mine = S.bring.filter(b => !b.each && !isBuy(b) && b.assignee_id != null && inGroup(b.assignee_id) && !b.done);
    const own = personal().filter(r => !r.packedBy.includes(S.me));
    const open = S.bring.filter(b => !b.each && !isBuy(b) && !b.done && b.assignee_id == null);
    return `${own.length ? `Your own things still to pack: ${own.map(r => r.item).join(', ')}.` : ''} ${mine.length ? `${paired() ? 'Your group still needs' : 'You still need'} to bring ${mine.map(b => b.item).join(', ')}.` : 'Nothing else left to bring.'} ${open.length ? `Nobody brings ${open.slice(0, 4).map(b => b.item).join(', ')}${open.length > 4 ? ' and more' : ''} yet.` : ''}`;
  }
  return '';
}
/** Run one action through the normal API. Returns a spoken result or a navigation target. */
async function runAction(a) {
  const idea = id => S.ideas.find(i => i.id === id);
  const sch = id => S.schedule.find(x => x.id === id);
  switch (a.type) {
    case 'vote': await api('POST', `/api/ideas/${a.idea_id}/vote`, { value: a.value }); return;
    case 'star': await api('POST', `/api/ideas/${a.idea_id}/star`); return;
    case 'claim':
    case 'unclaim':
    case 'undone':
    case 'done': {
      const b = S.bring.find(x => x.id === a.bring_id), off = a.type === 'unclaim' || a.type === 'undone';
      // "each person" items are ticked for yourself
      if (b?.each) { if (iPacked(b.item) === off) await tickItem(b.item); return; }
      if (a.type === 'claim') await (a.who === S.me ? api('POST', `/api/bring/${a.bring_id}/claim`) : api('PATCH', `/api/bring/${a.bring_id}`, { assignee_id: a.who, buy: 0 }));
      else if (a.type === 'unclaim') await api('PATCH', `/api/bring/${a.bring_id}`, { assignee_id: null, done: false });
      else await api('POST', `/api/bring/${a.bring_id}/have`, { on: !off });
      return;
    }
    case 'add_need':
    case 'add_bring': await api('POST', '/api/bring', { item: a.item, qty: a.qty || '', idea_id: a.idea_id || null, assignee_id: a.who || null, category: a.category || (a.idea_id && isFood(idea(a.idea_id)?.kind) ? 'food' : a.idea_id ? 'gear' : 'other'), ...(a.who ? { buy: 0 } : a.from && howBody(a.from)) }); return;
    case 'edit_bring': await api('PATCH', `/api/bring/${a.bring_id}`, { ...(a.item && { item: a.item }), ...(a.qty != null && { qty: a.qty }), ...(a.from && howBody(a.from)), ...(a.who && { assignee_id: a.who, each: false, buy: 0 }) }); return;
    case 'remove_bring': await api('DELETE', `/api/bring/${a.bring_id}`); return;
    case 'add_cost': await api('POST', '/api/expenses', { title: a.title, amount: a.cents, paid_by: a.paid_by, shares: a.shares, date: todayIso() }); ui.tab = 'bring'; ui.list = 'costs'; return;
    case 'edit_cost': await api('PATCH', `/api/expenses/${a.cost_id}`, { ...(a.title && { title: a.title }), ...(a.cents && { amount: a.cents }), ...(a.paid_by && { paid_by: a.paid_by }), ...(a.shares && { shares: a.shares }) }); return;
    case 'remove_cost': await api('DELETE', `/api/expenses/${a.cost_id}`); return;
    case 'paid_back': await api('POST', '/api/expenses', { kind: 'payback', title: 'Paid back', amount: a.cents, paid_by: a.from, shares: [a.to], date: todayIso() }); ui.tab = 'bring'; ui.list = 'costs'; return;
    case 'edit_idea': await api('PATCH', `/api/ideas/${a.idea_id}`, { ...(a.title && { title: a.title }), ...(a.description && { description: a.description }), ...(KIND[a.kind] && { kind: a.kind }) }); return;
    case 'archive_idea': await api('POST', `/api/ideas/${a.idea_id}/archive`, { archived: true }); return;
    case 'rename': await api('PATCH', `/api/schedule/${a.schedule_id}`, { title: a.title }); return;
    case 'plan': {
      const i = a.idea_id && idea(a.idea_id);
      await api('POST', '/api/schedule', { date: a.date, slot: a.slot, idea_id: a.idea_id || null, title: a.title || i?.title || 'Plan', kind: i ? planKind(i.kind) : a.kind || 'activity', participants: [] });
      ui.day = a.date; return;
    }
    case 'move': { const b = {}; if (a.date) b.date = a.date; if (a.slot) b.slot = a.slot; await api('PATCH', `/api/schedule/${a.schedule_id}`, b); if (a.date) ui.day = a.date; return; }
    case 'remove': await api('DELETE', `/api/schedule/${a.schedule_id}`); return;
    case 'add_idea': await api('POST', '/api/ideas', { title: a.title, description: a.description || '', kind: a.kind || 'activity' }); return;
    case 'read': {
      if (a.what === 'day') return { say: daySpeech(a.date || ui.day) };
      const keep = ui.tab, part = ui.list; ui.tab = { next: 'today', ideas: 'ideas', bring: 'bring', shopping: 'bring', costs: 'bring' }[a.what] || keep; ui.list = { bring: 'home', shopping: 'buy', costs: 'costs' }[a.what] || part;
      const t = screenSummary(); ui.tab = keep; ui.list = part; return { say: t };
    }
    case 'navigate': {
      const x = a.schedule_id ? sch(a.schedule_id) : null;
      const i = idea(a.idea_id || x?.idea_id);
      const st = a.stay_id ? stay(a.stay_id) : x?.auto ? stay(x.stay_id) : null;
      const p = i && goUrl(i) ? { url: goUrl(i), name: i.title } : st?.lat != null ? { lat: st.lat, lng: st.lng, q: st.address, name: st.name } : null;
      return p ? { nav: p } : { say: 'I have no place for that.' };
    }
    case 'show': if (MODE_TABS[mode()].some(t => t[0] === a.tab)) ui.tab = a.tab; if (a.tab === 'bring' && ['buy', 'home', 'costs'].includes(a.part)) ui.list = a.part; if (a.date) ui.day = a.date; return;
  }
}

/** Quick answers that need no AI (and work offline). */
function localCommand(t) {
  const s = t.toLowerCase();
  if (/^(what'?s next|next|was kommt|et après)/.test(s)) return { say: '', actions: [{ type: 'read', what: 'next' }] };
  if (/^(read|lies|lis)\b.*\b(day|tag|jour)\b|^read the (whole )?day/.test(s)) return { say: '', actions: [{ type: 'read', what: 'day' }] };
  if (/^(navigate|take me|go there|let'?s go|drive|bring mich|emmène)/.test(s)) {
    if (/airbnb|house|home|haus|maison/.test(s)) { const st = stayForDay(ui.day || todayIso()); if (st) return { say: '', actions: [{ type: 'navigate', stay_id: st.id }] }; }
    const x = nextUp() || S.schedule.filter(y => y.date === ui.day)[0];
    if (x) return { say: '', actions: [{ type: 'navigate', schedule_id: x.id }] };
  }
  return null;
}

/** One understood change in plain words, made from what will really happen. -> [icon, what, details] */
function describe(a) {
  const t = (list, id, key = 'title') => S[list].find(x => x.id === id)?.[key] || '';
  const when = x => [x.date && fmtDay(x.date, true), x.slot && SLOTS.find(s => s.id === x.slot)?.label].filter(Boolean).join(', ');
  switch (a.type) {
    case 'vote': return a.value > 0 ? ['up', t('ideas', a.idea_id), 'You like it'] : a.value < 0 ? ['down', t('ideas', a.idea_id), "You don't like it"] : ['x', t('ideas', a.idea_id), 'Take back your vote'];
    case 'star': return ['star', t('ideas', a.idea_id), 'Your must-do'];
    case 'claim': return ['bring', t('bring', a.bring_id, 'item'), 'From home'];
    case 'undone': return ['x', t('bring', a.bring_id, 'item'), 'Not there yet'];
    case 'unclaim': return ['x', t('bring', a.bring_id, 'item'), "You don't bring it any more"];
    case 'done': return ['check', t('bring', a.bring_id, 'item'), 'Tick it off'];
    case 'add_need':
    case 'add_bring': return ['add', `${a.item}${a.qty ? ` (${a.qty})` : ''}`, [a.idea_id && `For ${t('ideas', a.idea_id)}`, a.who ? 'From home' : a.from === 'each' ? 'Each person brings their own' : (a.from ? a.from === 'buy' : isBuy({ item: a.item, category: a.category || (a.idea_id && isFood(S.ideas.find(x => x.id === a.idea_id)?.kind) ? 'food' : 'other') })) ? 'On the shopping list' : 'On the bring list'].filter(Boolean).join(' · ')];
    case 'edit_bring': return ['edit', t('bring', a.bring_id, 'item'), [a.item && `Now “${a.item}”`, a.qty, a.from && !a.who && HOW.find(h => h[0] === a.from)[1], a.who && 'From home'].filter(Boolean).join(' · ')];
    case 'remove_bring': return ['trash', t('bring', a.bring_id, 'item'), 'Take it off the list'];
    case 'add_cost': return ['euro', `${a.title}: ${euro(a.cents)}`, `For ${a.shares.length === S.members.length ? 'everybody' : names(a.shares)}`];
    case 'edit_cost': { const e = S.expenses.find(x => x.id === a.cost_id); return ['euro', e.title, [a.title && `Now “${a.title}”`, a.cents && `${euro(e.amount)} → ${euro(a.cents)}`, a.shares && `for ${names(a.shares)}`].filter(Boolean).join(' · ')]; }
    case 'remove_cost': { const e = S.expenses.find(x => x.id === a.cost_id); return ['trash', `${e.title}: ${euro(e.amount)}`, 'Delete these costs']; }
    case 'paid_back': return ['swap', `Paid back: ${euro(a.cents)}`, ''];
    case 'edit_idea': return ['edit', t('ideas', a.idea_id), [a.title && `Now “${a.title}”`, a.description, KIND[a.kind]?.label].filter(Boolean).join(' · ')];
    case 'archive_idea': return ['x', t('ideas', a.idea_id), 'Put this idea away'];
    case 'rename': return ['edit', t('schedule', a.schedule_id), `Now “${a.title}”`];
    case 'plan': return ['plan', a.title || t('ideas', a.idea_id), when(a)];
    case 'move': { const x = S.schedule.find(y => y.id === a.schedule_id) || {}; return ['right', x.title, `Move to ${when({ date: a.date || x.date, slot: a.slot || x.slot })}`]; }
    case 'remove': { const x = S.schedule.find(y => y.id === a.schedule_id) || {}; return ['trash', x.title, `Take it off ${when(x)}`]; }
    case 'add_idea': return [KIND[a.kind]?.icon || 'idea', a.title, `New idea · ${KIND[a.kind]?.label || 'Activity'}`];
  }
  return ['check', a.type, ''];
}

/** The people in a change, each can be corrected before accepting. -> [[field, label, may stay open]] */
const peopleIn = a => ({ add_cost: [['paid_by', 'Paid by']], paid_back: [['from', 'From'], ['to', 'To']], claim: [['who', 'Brings it']] })[a.type] || (a.type === 'edit_cost' && 'paid_by' in a ? [['paid_by', 'Paid by']] : ['add_need', 'add_bring', 'edit_bring'].includes(a.type) && ('who' in a && (a.who || a.unsure)) ? [['who', 'Brings it']] : []);
const planWhen = (a, k) => (a.type !== 'plan' ? '' : `<span class="whosel"><select data-when="${k}:date" aria-label="Day">${opts([...new Set([...tripDays(), a.date])].sort().map(d => [d, fmtDay(d, true)]), a.date)}</select><select data-when="${k}:slot" aria-label="Part of the day">${opts(SLOTS.map(s => [s.id, s.label]), a.slot)}</select></span>`);
const changeRow = (a, k) => { const [ic, what, info] = describe(a); return `<li>${icon(ic)}<span class="grow"><b>${esc(what)}</b>${info ? `<small>${esc(info)}</small>` : ''}${a.unsure ? `<small class="unsure">I don’t know “${esc(a.unsure.join('”, “'))}”</small>` : ''}${peopleIn(a).map(([f, l]) => `<label class="whosel">${l} <select data-who="${k}:${f}">${a[f] == null ? '<option value="">Who?</option>' : ''}${opts(S.members.map(m => [m.id, `${m.emoji} ${m.name}`]), a[f])}</select></label>`).join('')}${planWhen(a, k)}</span></li>`; };
/** Talk, see what was understood, accept. Nothing is read out or explained before that. */
function assistant(given = '') {
  if (rec) { rec.cancel(); rec = null; }
  sheet(`<h2 class="sr">Ask</h2><div class="askv">
    <button class="askmic" id="v-mic" aria-label="Talk">${icon('mic')}</button>
    <p class="askstate" id="v-state" aria-live="polite"></p>
    <form id="v-form" class="row" hidden><textarea id="v-text" rows="1" aria-label="What was heard" enterkeyhint="go"></textarea><button class="btn ember" id="v-go" aria-label="Send" hidden>${icon('right')}</button></form>
    <div id="v-out" aria-live="polite"></div>
  </div>`, (el, close) => {
    const out = $('#v-out', el), state = $('#v-state', el), form = $('#v-form', el), input = $('#v-text', el), mic = $('#v-mic', el), go = $('#v-go', el);
    let turn = 0, sent = '';
    const show = (text, { typing = false } = {}) => {
      form.hidden = false; input.value = text; input.style.height = 'auto'; input.style.height = `${input.scrollHeight + 4}px`;
      go.hidden = !typing; if (typing) input.focus();
    };
    const type = why => { state.textContent = why; show(input.value, { typing: true }); };
    const start = () => {
      if (rec) return rec.stop();
      turn++; out.innerHTML = ''; form.hidden = true; input.value = '';
      if (!canListen() || micBlocked) return type('Type what you want to change');
      mic.classList.add('live'); mic.setAttribute('aria-label', 'Done talking'); state.innerHTML = 'Listening…<br><button type="button" class="linkbtn">Type instead</button>';
      $('button', state).onclick = () => { turn++; rec?.cancel(); rec = null; mic.classList.remove('live'); type(''); };
      rec = listen({
        once: true,
        onText: t => show(t),
        onLevel: v => mic.style.setProperty('--lv', v),
        onWait: () => { mic.classList.remove('live'); state.innerHTML = '<span class="spinner"></span>'; },
        onEnd: ({ text, error }) => {
          rec = null; mic.classList.remove('live'); mic.setAttribute('aria-label', 'Talk again');
          if (!el.isConnected) return;
          if (text) return handle(text);
          if (error === 'blocked') { micBlocked = true; return type('Microphone is blocked. Type it instead'); }
          if (error === 'none') state.textContent = "I didn't hear anything. Tap to try again";
          else type("The microphone didn't work. Tap it again, or type");
        },
      });
    };
    const handle = async text => {
      const mine = ++turn;
      sent = text; show(text); out.innerHTML = '';
      state.innerHTML = '<span class="spinner"></span>';
      let r = localCommand(text);
      try { if (!r) r = S.ai ? await api('POST', '/api/ai/command', { text, tab: ui.tab, part: ui.list || 'buy', day: ui.day, today: todayIso() }) : { say: 'This needs AI on the server.', actions: [] }; }
      catch (e) { r = { say: e.message, actions: [] }; }
      if (mine !== turn || !el.isConnected) return; // talking again, or closed
      const direct = r.actions.filter(a => ['read', 'navigate', 'show'].includes(a.type)), changes = r.actions.filter(a => !direct.includes(a));
      const said = r.say && !changes.length ? [r.say] : [];
      let nav = null;
      for (const a of direct) { const x = await runAction(a); if (x?.say && !said.length) said.push(x.say); if (x?.nav) nav = x.nav; }
      if (!changes.length && !nav && !said.length && direct.length) return close(); // "show me Friday": just go there
      state.textContent = '';
      if (!changes.length && !nav && !said.length) said.push("Sorry, I didn't get that. Tap to try again.");
      const rows = changes.map(describe);
      out.innerHTML = `${said.length ? `<p class="say">${esc(said.join(' '))}</p>` : ''}
        ${nav ? `<a class="btn ember navbtn" href="${esc(nav.url || navUrl(nav.lat, nav.lng, nav.q))}" target="_blank" rel="noopener">${icon('nav')} Go to ${esc(nav.name)}</a>` : ''}
        ${rows.length ? `<ul class="changes">${changes.map(changeRow).join('')}</ul>
        <button class="btn ember block accept" id="v-yes">${icon('check')} Accept</button>` : ''}`;
      const yes = $('#v-yes', out), ready = () => { if (yes) yes.disabled = changes.some(a => peopleIn(a).some(([f]) => a[f] == null)); }; ready();
      out.querySelectorAll('[data-who]').forEach(x => x.onchange = () => { const [k, f] = x.dataset.who.split(':'); changes[k][f] = Number(x.value) || null; ready(); });
      out.querySelectorAll('[data-when]').forEach(x => x.onchange = () => { const [k, f] = x.dataset.when.split(':'); changes[k][f] = x.value; });
      if (yes) yes.onclick = async () => {
        if (yes.disabled) return; yes.disabled = true;
        const failed = [];
        for (const a of changes) { try { await runAction(a); } catch (e) { failed.push(e.message); } }
        close(); // also stops talking
        await refresh({ force: true });
        if (failed.length) toast(failed[0], true); else { navigator.vibrate?.(12); toast('Done'); }
        if (isEasy()) speak(failed.length ? failed[0] : 'Done.');
      };
      // read an answer; in easy view also what will change
      if (said.length) speak(said.join(' ')); else if (isEasy() && rows.length) speak(`${changes.map((a, k) => `${rows[k][1]}: ${rows[k][2]}${peopleIn(a).map(([f, l]) => `, ${l} ${member(a[f])?.name || 'I don’t know who'}`).join('')}`).join('. ')}. ${yes.disabled ? 'Please choose who.' : 'Accept?'}`);
    };
    mic.onclick = start;
    input.oninput = () => { go.hidden = !input.value.trim() || input.value.trim() === sent; };
    input.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (input.value.trim()) handle(input.value.trim()); } };
    input.onfocus = () => { if (rec) { rec.cancel(); rec = null; mic.classList.remove('live'); state.textContent = ''; } };
    form.onsubmit = e => { e.preventDefault(); if (input.value.trim()) handle(input.value.trim()); };
    if (given) handle(given); else start();
  });
}

// ---------- events ----------
document.addEventListener('click', async e => {
  const t = e.target.closest('button, [data-bedit], [data-open-item], [data-cost]');
  const inIdea = !!t?.closest('.ideasheet');
  if (!t || (t.closest('#sheet-root') && !inIdea) || e.target.closest('a')) return; // links inside a row just open
  const d = t.dataset;
  // a form opened from an idea comes back to that idea
  comingFrom = inIdea && sheetIdea; setTimeout(() => { comingFrom = null; });
  if (d.openIdea) return ideaSheet(Number(d.openIdea));
  if (d.openItem) {
    const x = S.schedule.find(y => y.id === Number(d.openItem));
    if (x.auto) return transitSheet(x);
    return S.ideas.some(i => i.id === x.idea_id) ? ideaSheet(x.idea_id, { item: x }) : scheduleForm(x);
  }
  if (d.stayf) { ui.stayFilter = d.stayf; return render(); }

  if (d.tab) return goTab(d.tab);
  if (d.day) { ui.day = d.day; render(); if (isEasy()) speak(fmtDay(d.day, true)); return; }

  if (d.vote) {
    const i = S.ideas.find(x => x.id === Number(d.vote));
    const old = myVote(i).value;
    const vote = value => quick(() => {
      const x = S.ideas.find(y => y.id === i.id);
      let mine = x.votes.find(y => y.member_id === S.me);
      if (!mine) x.votes.push(mine = { member_id: S.me, value: 0, star: 0 });
      x.score += value - mine.value;
      mine.value = value;
    }, () => api('POST', `/api/ideas/${i.id}/vote`, { value }), value ? `${value > 0 ? 'Yes' : 'No'}: ${i.title}` : 'Vote removed', value === old ? null : () => vote(old));
    const value = old === Number(d.v) ? 0 : Number(d.v);
    const next = inIdea && sheetIdea?.opt.voting && value && waiting().find(x => x.id !== i.id);
    if (inIdea && value) { if (next) sheetIdea = { id: next.id, opt: { voting: true } }; else { sheetBack = null; closeSheet(); } }
    return vote(value);
  }
  if (d.star) return act(() => api('POST', `/api/ideas/${d.star}/star`), 'Your must-do for this stay');
  if (d.sayIdea) {
    const i = S.ideas.find(x => x.id === Number(d.sayIdea));
    const nd = S.bring.filter(b => b.idea_id === i.id);
    return speak(`${i.title}. ${i.description || ''} ${i.score} points.${nd.length ? ` We need: ${nd.map(b => `${b.item}, ${b.each ? 'everyone brings their own' : isBuy(b) ? (b.done ? 'we have it' : 'on the shopping list') : b.assignee_id ? `${member(b.assignee_id)?.name} brings it` : 'nobody yet'}`).join('; ')}.` : ''} ${!hasDogs() ? '' : i.dogs === 'yes' ? 'Dogs are allowed.' : i.dogs === 'no' ? 'No dogs.' : ''}`);
  }
  if (d.sayDetails) { const i = S.ideas.find(x => x.id === Number(d.sayDetails)); return speak(`${i.title}. ${i.details.replace(/\n/g, '. ')}`); }
  if (d.scheduleIdea) {
    const i = S.ideas.find(x => x.id === Number(d.scheduleIdea));
    return startPlacing(i);
  }
  if (d.place) { ui.placing = Number(d.place); ls.set('tray-used', '1'); render(); return showSpot(); }
  if (d.here) return planIdea(S.ideas.find(x => x.id === ui.placing), { slot: d.here }).catch(() => {});
  if (d.photo) {
    const i = S.ideas.find(x => x.id === Number(d.photo));
    return i && photoSheet(i);
  }
  if (d.recipe) return recipeForm(S.ideas.find(x => x.id === Number(d.recipe)));
  if (d.route || d.routeAdd) {
    const i = S.ideas.find(x => x.id === Number(d.route || d.routeAdd));
    return i && routeSheet(i);
  }
  if (d.ideaMenu) {
    const i = S.ideas.find(x => x.id === Number(d.ideaMenu));
    return menu(i.title, [
      { label: `${icon('edit')} Edit`, run: () => ideaForm(i, { title: 'Edit idea', saveLabel: 'Save' }), keep: true },
      ...(hasPhoto(i) ? [{ label: `${icon('x')} Remove photo`, run: () => act(() => api('PATCH', `/api/ideas/${i.id}`, { image_url: '' }), 'Photo removed') }]
        : S.ai && !DEMO ? [{ label: `${icon('sparkle')} Find a photo`, run: () => act(() => api('POST', `/api/ideas/${i.id}/photo`), 'Looking for one') }] : []),
      ...(i.hidden ? [{ label: `${icon('up')} Let everyone vote on it`, run: () => act(() => api('POST', `/api/ideas/${i.id}/show`), 'It is on the Ideas page now') }] : [
      { label: `${icon('archive')} ${i.archived ? 'Bring back' : 'Archive (not this time)'}`, run: () => act(() => api('POST', `/api/ideas/${i.id}/archive`, { archived: !i.archived })) },
      { label: `${icon('trash')} Delete`, cls: 'danger', run: async () => (await ask('Delete this idea for everyone?')) && act(() => api('DELETE', `/api/ideas/${i.id}`), 'Deleted') },
      ]),
    ]);
  }
  if (d.fill) return fillSheet(ui.day, d.fill);
  if (d.nudge) return nudge(S.schedule.find(x => x.id === Number(d.item)), Number(d.nudge));
  if (d.itemMenu) return scheduleForm(S.schedule.find(x => x.id === Number(d.itemMenu)), !!d.where);
  if (d.got) {
    const b = S.bring.find(x => x.id === Number(d.got)), on = !b.done;
    const set = v => { b.done = v ? 1 : 0; b.done_by = v ? S.me : null; if (v && !isBuy(b) && b.assignee_id == null) b.assignee_id = S.me; };
    const free = b.assignee_id == null && !isBuy(b); // undo gives it back too
    return quick(() => set(on), () => api('POST', `/api/bring/${b.id}/have`, { on }), on ? `We have it: ${b.item}` : '', on ? () => act(() => api('PATCH', `/api/bring/${b.id}`, { done: false, ...(free && { assignee_id: null }) })) : undefined);
  }
  if (d.list) { ui.list = d.list; $('main')?.scrollTo?.(0, 0); return render(); }
  if (d.cost) return costForm(S.expenses.find(x => x.id === Number(d.cost)));
  if (d.payback) {
    const p = settle(S.expenses, S.members)[Number(d.payback)], pick = ids => (ids.includes(S.me) ? S.me : ids[0]);
    return ask(`${names(p.from)} gave ${names(p.to)} ${euro(p.cents)}?`, 'Yes, paid').then(ok => ok && act(() => api('POST', '/api/expenses', { kind: 'payback', title: 'Paid back', amount: p.cents, paid_by: pick(p.from), shares: [pick(p.to)], date: todayIso() }), 'Paid back').catch(() => {}));
  }
  if (d.addlink) return stayLinkForm(stay(Number(d.addlink)));
  if (d.unlink) return ask('Remove this link for everyone?', 'Remove').then(ok => ok && act(() => api('DELETE', `/api/stay-links/${d.unlink}`), 'Removed'));
  if (d.pack) {
    const who = Number(d.member) || S.me, on = !iPacked(d.pack, who), key = itemKey(d.pack);
    return quick(() => { S.packed = (S.packed || []).filter(p => p.member_id !== who || p.item !== key).concat(on ? { member_id: who, item: key } : []); },
      () => api('POST', '/api/packed', { item: d.pack, member_id: who, packed: on }));
  }
  if (d.need) {
    const b = S.bring.find(x => x.id === Number(d.need));
    if (b.assignee_id == null) return act(() => api('POST', `/api/bring/${b.id}/claim`), `${paired() ? 'We bring' : 'You bring'}: ${b.item}`);
    if (inGroup(b.assignee_id)) return act(() => api('PATCH', `/api/bring/${b.id}`, { assignee_id: null, done: false }), 'Given back');
    return toast(`${member(b.assignee_id)?.name} brings ${b.item}`);
  }
  if (d.needsEdit) return needsSheet(Number(d.needsEdit));
  if (d.claim) {
    const b = S.bring.find(x => x.id === Number(d.claim));
    return quick(() => { b.assignee_id = S.me; }, () => api('POST', `/api/bring/${b.id}/claim`), `On your list: ${b.item}`, () => act(() => api('PATCH', `/api/bring/${b.id}`, { assignee_id: null })));
  }
  if (d.bedit) return bringForm(S.bring.find(x => x.id === Number(d.bedit)), (d.all || d.bedit).split(',').map(Number));
  if (d.bwho) {
    const b = S.bring.find(x => x.id === Number(d.bwho));
    return menu(`Who brings ${b.item}?`, [
      ...S.members.map(m => ({ label: `${m.emoji} ${esc(m.name)}`, cls: m.id === b.assignee_id ? 'on' : '', run: () => act(() => api('PATCH', `/api/bring/${b.id}`, { assignee_id: m.id })) })),
      { label: 'Nobody yet (open)', run: () => act(() => api('PATCH', `/api/bring/${b.id}`, { assignee_id: null })) },
    ]);
  }

  switch (d.act) {
    case 'settings': return settingsSheet();
    case 'place-stop': ui.placing = null; return render();
    case 'tray': ls.set('tray', ls.get('tray') === '0' ? '1' : '0'); return render();
    case 'vote-start': return ideaSheet(waiting()[0].id, { voting: true });
    case 'archived': ui.showArchived = !ui.showArchived; return render();
    case 'tip-next': ui.tipIdx = (ui.tipIdx || 0) + 1; if (ui.tipIdx >= planTipsLocal().filter(x => !dismissed().has(x.id)).length) ui.tipIdx = 0; return render();
    case 'tip-off': { const off = dismissed(); off.add(ui.tipNow.id); ls.set('tips-off', JSON.stringify([...off].slice(-200))); return render(); }
    case 'tip-swap': {
      const w = ui.tipNow.swap;
      ui.day = w.bDate;
      return act(async () => {
        await api('PATCH', `/api/schedule/${w.a}`, { date: w.bDate });
        if (w.b) await api('PATCH', `/api/schedule/${w.b}`, { date: w.aDate });
      }, w.b ? 'Swapped' : 'Moved');
    }
    case 'maybe': ui.maybeOpen = !ui.maybeOpen; return render();
    case 'have': ui.haveOpen = !ui.haveOpen; return render();
    case 'receipt': return receipt();
    case 'cost': return costForm();
    case 'others': ui.othersOpen = !ui.othersOpen; return render();
    case 'mic': return dictate($('#magic'), t);
    case 'manual-idea': return ideaForm({ title: $('#magic')?.value.trim() || '', kind: 'activity', dogs: 'unknown', weather: 'any' });
    case 'magic': {
      if (rec) rec.stop();
      const text = $('#magic').value.trim();
      if (!text) return toast('Talk, type or paste a link first', true);
      return busy(t, 'Reading…', async () => {
        const isLink = text.match(/https?:\/\//g)?.length === 1; // several links = a list of ideas
        if (isLink) return ideaForm(await api('POST', '/api/ai/idea', { text }), { title: 'Check & post' });
        const r = await api('POST', '/api/ai/brainstorm', { text });
        if (!r.ideas.length) throw new Error('No ideas found in that, try again');
        if (r.ideas.length === 1 && !isEasy()) return ideaForm(r.ideas[0], { title: 'Check & post' });
        if (r.ideas.length > 2 && !isEasy()) return pickIdeas(r.ideas);
        reviewIdeas(r.ideas);
      });
    }
    case 'preview-off': ui.previewTrip = false; return render();
    case 'bring-add': return bringAddSheet();
    case 'bring-from-plan':
      return busy(t, 'Checking the plan…', async () => {
        const r = await api('POST', '/api/ai/bring-from-plan');
        if (!r.items.length) return toast('Nothing new needed for the plan so far');
        previewBring(r.items, 'Needed for the plan');
      });
    case 'suggest-day':
      return busy(t, 'Planning…', async () => {
        const r = await api('POST', '/api/ai/plan', { date: ui.day });
        if (!r.items.length) return toast('No free slots or ideas to fill', true);
        previewPlan(r.items);
      });
    case 'say-day': return speak(daySpeech(ui.day));
    case 'say-next': return speak(screenSummary());
    case 'assistant': return assistant();
    case 'fit': return ui.fitMap?.();
  }
});

// ---------- boot ----------
window.addEventListener('online', refresh);
window.addEventListener('offline', () => { online = false; if (!isBusy()) render(); });
const dayChanged = () => { if (shownDay && shownDay !== todayIso()) pendingRender = true; };
document.addEventListener('visibilitychange', () => { if (!document.hidden) { dayChanged(); refresh(); } });
setInterval(() => { if (!document.hidden) { dayChanged(); refresh(); } }, DEMO ? 15000 : 60000); // fallback if live updates drop
connectLive();
if (!DEMO && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/service-worker', { scope: '/', updateViaCache: 'none' }).then(reg => {
    // an installed app can stay open for days: look for updates when it comes back to the front
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => {});
  let first = !navigator.serviceWorker.controller, waiting = false;
  const reload = () => { if (waiting && !isBusy() && !$('#sheet-root').children.length) { waiting = false; location.reload(); } };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (first) { first = false; return; } waiting = true; reload(); });
  document.addEventListener('visibilitychange', reload);
}

// Share target: Android "Share → Trip Planner" drops text/url into the idea box
const shared = new URLSearchParams(location.search);
if (shared.has('text') || shared.has('url') || shared.has('title')) {
  ls.set('draft', [shared.get('title'), shared.get('text'), shared.get('url')].filter(Boolean).join(' '));
  ui.tab = 'ideas'; ui.keepTab = true;
  history.replaceState(null, '', `${BASE}/`);
}

render();
const loaded = refresh();
useRejoinLink();
/** Something about this trip was said in the family app: go on with it here. */
(async () => {
  let x = null; try { x = JSON.parse(sessionStorage.getItem('ask-now')); sessionStorage.removeItem('ask-now'); } catch { /* nothing */ }
  if (!x?.text || Date.now() - x.at > 60000) return;
  for (let k = 0; k < 40 && !(S?.trip?.setup_done && $('.tabbar')); k++) { await loaded; await new Promise(ok => setTimeout(ok, 150)); }
  if (S?.trip?.setup_done) assistant(String(x.text).slice(0, 300));
})();
