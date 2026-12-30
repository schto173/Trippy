// Family app: today, calendar, meals, lists, trips. Vanilla JS, no build step, same look as the trip planner.
import { icon } from './icons.js';
import { addDays, addMonths, daysBetween, monday, monthStart, occurrences, onDay, REPEATS } from './cal.js';
import { setupSpeech, speak as talk, hush, listen, canListen } from './speech.js';
import { foodKey, mergeNeeds } from './recipes.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DEMO = typeof window.HOME_DEMO === 'function';
const mem = {}; // where the browser stores nothing, it lasts until the app is closed
const ls = {
  get: k => { try { return localStorage.getItem(k) ?? mem[k] ?? null; } catch { return mem[k] ?? null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { mem[k] = String(v); } },
  del: k => { delete mem[k]; try { localStorage.removeItem(k); } catch { /* only in memory */ } },
};
const KEY = DEMO ? 'home-demo-key' : 'home-key';
const EMOJIS = ['🦊', '🐻', '🦉', '🐺', '🦌', '🐿️', '🐧', '🦔', '🐸', '🐙', '🦁', '🐨', '🐱', '🐶', '🐰', '🦋', '🐢', '🦄'];
const TABS = [['today', 'sun', 'Today'], ['calendar', 'plan', 'Calendar'], ['meals', 'food', 'Meals'], ['lists', 'list', 'Lists']];
if (DEMO) mem[KEY] = window.HOME_KEY;
let S = null, online = navigator.onLine;
try { S = JSON.parse(ls.get(`${KEY}-state`) || 'null'); } catch { /* start fresh */ }
const pad = n => String(n).padStart(2, '0');
const todayIso = () => { const t = new Date(); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`; };
const ui = { tab: 'today', view: ls.get('cal-view') === 'month' ? 'month' : 'week', day: todayIso(), month: monthStart(todayIso()), week: monday(todayIso()), list: null };

const isEasy = () => ls.get('easy') === '1';
const setEasy = on => { on ? ls.set('easy', '1') : ls.del('easy'); document.documentElement.classList.toggle('easy', on); };
setEasy(isEasy());

// ---------- server ----------
async function api(method, path, body) {
  if (DEMO) return JSON.parse(JSON.stringify((await window.HOME_DEMO(method, path, body && JSON.parse(JSON.stringify(body)), ls.get(KEY))) ?? { ok: true }));
  const res = await fetch(`/home/api${path}`, { method, headers: { 'Content-Type': 'application/json', 'x-key': ls.get(KEY) || '' }, body: body ? JSON.stringify(body) : undefined }).catch(() => { throw new Error('No connection, try again when you have signal'); });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) { signOut(); throw new Error(data.error); }
  if (!res.ok) throw Object.assign(new Error(data.error || `Error ${res.status}`), { status: res.status });
  return data;
}
function signOut() { ls.del(KEY); ls.del(`${KEY}-state`); S = null; live?.close(); closeSheet?.(); render(); }
let seq = 0, waiting = false;
async function refresh({ force = false } = {}) {
  if (!ls.get(KEY)) return;
  const mine = ++seq;
  try {
    const next = await api('GET', '/state');
    if (mine !== seq) return;
    const same = JSON.stringify(next) === JSON.stringify(S), was = online;
    S = next; online = true; ls.set(`${KEY}-state`, JSON.stringify(S));
    if (same && was && !force) return;
  } catch (e) { if (e.status || !ls.get(KEY)) return; online = false; }
  if (busyNow()) waiting = true; else render();
}
const busyNow = () => !!$('#sheet-root').children.length || !!rec || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
document.addEventListener('focusout', () => setTimeout(() => { if (waiting && !busyNow()) { waiting = false; render(); } }, 60));
let live = null;
function connect() {
  live?.close();
  if (DEMO) { window.HOME_CHANGED = () => refresh(); return; }
  if (!ls.get(KEY)) return;
  live = new EventSource(`/home/api/events-live?key=${encodeURIComponent(ls.get(KEY))}`);
  let t; live.onmessage = () => { clearTimeout(t); t = setTimeout(refresh, 120); };
}
/** Does something on the server, then shows the new state. */
async function act(fn, ok, undo) {
  try {
    const r = await fn();
    dirty = false;
    await refresh({ force: true });
    if (ok) toast(ok, false, r?.undo ? () => act(() => api('POST', `/undo/${r.undo}`), 'It is back').catch(() => {}) : undo);
    return r;
  } catch (e) { toast(e.message, true); throw e; }
}
function toast(msg, err = false, undo = null) {
  const el = document.createElement('div');
  el.append(msg); el.setAttribute('role', err ? 'alert' : 'status'); if (err) el.className = 'err';
  if (undo) { const b = document.createElement('button'); b.textContent = 'Undo'; b.onclick = () => { el.remove(); undo(); }; el.append(b); }
  $('#toast').replaceChildren(el);
  setTimeout(() => el.remove(), err || undo ? 5000 : 2600);
}

// ---------- people, days ----------
const person = id => S.people.find(p => p.id === id) || S.names[id];
const face = id => person(id)?.emoji || '';
const color = id => { const p = S.people.find(x => x.id === id); return p ? `var(--p${p.color % 8})` : 'var(--p6)'; };
const dt = d => new Date(`${d}T12:00`);
const fmt = (d, o = { weekday: 'short', day: 'numeric', month: 'short' }) => dt(d).toLocaleDateString('en-GB', o);
const dayName = (d, long = false) => { const n = daysBetween(todayIso(), d); return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : fmt(d, long ? { weekday: 'long', day: 'numeric', month: 'long' } : undefined); };
const others = () => S.people.filter(p => p.id !== S.me.id);
/** Own entries, linked calendars and trips in one list. */
function allEvents() {
  return [...S.events,
    ...S.calendars.flatMap(c => c.events.map(e => ({ ...e, id: `${c.id}/${e.id}`, cal: c, who: [c.by] }))),
    ...S.trips.filter(t => t.from).map(t => ({ id: `trip/${t.id}`, trip: t, title: t.name, date: t.from, end: t.to > t.from ? t.to : null, who: [] }))];
}
const dueOn = (d, late = false) => S.lists.flatMap(l => l.items.filter(i => !i.done && i.due && (i.due === d || (late && i.due < d))).map(i => ({ i, l })));
const mealsOn = d => S.meals.filter(m => m.date === d);
const open = l => l.items.filter(i => !i.done).length;
const opts = (pairs, sel) => pairs.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(sel ?? '') ? 'selected' : ''}>${esc(l)}</option>`).join('');

// ---------- pages ----------
function render() {
  const app = $('#app'), y = scrollY;
  if (!ls.get(KEY)) return renderStart(app);
  if (!S) { app.innerHTML = '<div class="empty"><span class="spinner"></span></div>'; return; }
  const had = document.activeElement?.dataset && JSON.stringify(document.activeElement.dataset), easy = isEasy(), t = todayIso();
  const [title, sub] = ui.tab === 'today' ? [fmt(t, { weekday: 'long' }), `${fmt(t, { day: 'numeric', month: 'long' })} · ${S.family.name}`] : [ui.tab === 'trips' ? 'Trips' : TABS.find(x => x[0] === ui.tab)[2], S.family.name];
  app.innerHTML = `
    <header class="top"><div class="toprow">
      ${ui.tab === 'trips' ? `<button class="icon-btn" data-tab="today" aria-label="Back to today">${icon('left')}</button>` : ''}
      <h1>${esc(title)}<span class="sub">${esc(sub)}</span></h1>
      <button class="icon-btn" data-act="settings" aria-label="Family and settings">${icon('settings')}</button>
    </div></header>
    ${online ? '' : '<div class="banner">Offline: showing what was saved last</div>'}
    ${DEMO ? '<div class="banner">Preview · made-up family, nothing is sent anywhere</div>' : ''}
    <main id="view"></main>
    <nav class="tabbar with-ask" style="--n:4" aria-label="Sections">
      ${TABS.map(([id, ic, l], n) => `${n === 2 ? `<button class="ask" data-act="add" aria-label="${easy ? 'Ask: say what you want to add, change or know' : 'Add something'}">${icon(easy ? 'mic' : 'add')}<span>${easy ? 'Ask' : 'Add'}</span></button>` : ''}<button data-tab="${id}" class="${ui.tab === id ? 'on' : ''}" aria-current="${ui.tab === id ? 'page' : 'false'}">${icon(ic)}${l}</button>`).join('')}
    </nav>`;
  ({ today: pageToday, calendar: pageCalendar, meals: pageMeals, lists: pageLists, trips: pageTrips })[ui.tab]($('#view'));
  scrollTo(0, y);
  if (had && had !== '{}') $$('#app button, #app input').find(b => JSON.stringify(b.dataset) === had)?.focus({ preventScroll: true });
}
function go(tab, more = {}) { Object.assign(ui, { list: null }, more, { tab }); waiting = false; render(); scrollTo(0, 0); }

function evRow({ e, date }, d) {
  const last = e.end ? addDays(date, daysBetween(e.date, e.end)) : date;
  const time = !e.from ? ['All day'] : date < d && last > d ? ['All day'] : date < d ? ['until', e.to || ''] : [e.from, last === date && e.to ? e.to : ''];
  const sub = [e.trip ? 'Trip' : '', e.place, e.cal && e.cal.name !== e.title ? e.cal.name : '', last > date ? `until ${fmt(last)}` : ''].filter(Boolean).map(esc).join(' · ');
  const who = e.who || [];
  return `<button class="ev" data-ev="${esc(e.id)}" data-on="${date}" style="--c:${e.trip ? 'var(--t-activity)' : who.length === 1 ? color(who[0]) : 'var(--brand)'}">
    <span class="when">${time[0] === 'All day' && e.trip ? icon('travel') : esc(time[0])}${time[1] ? `<small>${esc(time[1])}</small>` : ''}</span><span class="bar"></span>
    <span class="grow"><span class="t">${esc(e.title)}</span>${sub ? `<span class="muted" style="display:block">${sub}</span>` : ''}</span>
    ${e.see === 'me' ? `<span aria-label="Only you see this">${icon('lock')}</span>` : ''}${e.repeat ? icon('repeat') : ''}${who.length ? `<span class="faces" aria-label="${esc(who.map(x => person(x)?.name).join(', '))}">${who.map(face).join('')}</span>` : ''}</button>`;
}
const jobRow = ({ i, l }) => `<div class="bring-row"><button class="check" data-tick="${i.id}" aria-label="${esc(i.text)}: done"></button>
  <button class="grow" data-list="${l.id}" style="text-align:left"><span class="t">${esc(i.text)}</span><span class="muted" style="display:block">${esc(l.name)}${i.due < todayIso() ? ` · <span class="late">since ${fmt(i.due, { day: 'numeric', month: 'short' })}</span>` : ''}${i.who ? ` · ${face(i.who)} ${esc(person(i.who)?.name)}` : ''}</span></button></div>`;
const agenda = (d, late) => {
  const ev = onDay(allEvents(), d), jobs = dueOn(d, late);
  return `<div class="card agenda">${ev.map(x => evRow(x, d)).join('')}${jobs.map(jobRow).join('')}${ev.length || jobs.length ? '' : '<p class="quiet">Nothing planned.</p>'}</div>`;
};
const mealInfo = m => { const n = S.lists.reduce((k, l) => k + l.items.filter(i => i.meal === m.id && !i.done).length, 0), t = [m.slot === 'lunch' ? 'Lunch' : '', m.cook ? `${face(m.cook)} ${esc(person(m.cook)?.name)} cooks` : '', n ? `${n} to buy` : ''].filter(Boolean).join(' · '); return t ? `<small>${t}</small>` : ''; };
const mealCard = m => `<button class="mealcard" data-meal="${m.id}">${icon('cook')}<span class="grow"><b>${esc(m.title)}</b>${mealInfo(m)}</span></button>`;

/** One block of the overview: always the same colour and picture for the same thing, its title leads there. */
const block = (area, ic, title, more, body, to) => `<section class="topic a-${area}"><button class="bhead" ${to}><span class="badge">${icon(ic)}</span><b>${title}</b><span class="more">${more}</span>${icon('right')}</button>${body}</section>`;
const preview = (l, n = 4) => { const o = l.items.filter(i => !i.done); return `${o.slice(0, n).map(i => esc(i.text)).join(', ')}${o.length > n ? ` +${o.length - n}` : ''}`; };
/** A day in one line. */
const dayLine = d => { const ev = onDay(allEvents().filter(e => !e.trip), d); return ev.length ? `<button class="nextday" data-goday="${d}"><b>${daysBetween(todayIso(), d) === 1 ? 'Tomorrow' : fmt(d, { weekday: 'long' })}</b><span>${ev.slice(0, 2).map(({ e }) => `${e.from ? `${e.from} ` : ''}${esc(e.title)}`).join(' · ')}${ev.length > 2 ? ` +${ev.length - 2}` : ''}</span></button>` : ''; };

function pageToday(view) {
  const d = todayIso(), ev = onDay(allEvents(), d).filter(x => !x.e.trip), next = [1, 2, 3].map(n => dayLine(addDays(d, n))).join('');
  const meals = mealsOn(d), tomorrow = mealsOn(addDays(d, 1)), g = S.lists.find(l => l.main), shops = S.lists.filter(l => l.type === 'shop' && !l.main && open(l));
  const jobs = S.lists.filter(l => l.type === 'todo').flatMap(l => l.items.filter(i => !i.done).map(i => ({ i, l }))), due = jobs.filter(x => x.i.due && x.i.due <= d).sort((a, b) => a.i.due.localeCompare(b.i.due));
  const trip = S.trips.find(t => t.from && t.to >= d) || S.trips.find(t => !t.from), days = trip?.from ? daysBetween(d, trip.from) : null;
  view.innerHTML = `
    ${isEasy() ? `<button class="btn block" data-act="read" style="margin-bottom:1rem">${icon('speak')} Read today aloud</button>` : ''}
    ${trip && days !== null && days <= 0 ? tripBlock(trip, days) : ''}
    ${block('cal', 'plan', 'Today', '', `${ev.map(x => evRow(x, d)).join('') || '<p class="quiet">Nothing planned today.</p>'}${next ? `<div class="nextdays">${next}</div>` : ''}`, `data-goday="${d}"`)}
    ${block('meal', 'food', 'To eat', '', `${meals.map(m => `<button class="dish" data-meal="${m.id}"><b>${esc(m.title)}</b>${mealInfo(m)}</button>`).join('') || `<button class="dish none" data-newmeal="${d}">${icon('add')} What’s for dinner?</button>`}${tomorrow.length ? `<p class="then">Tomorrow: ${tomorrow.map(m => esc(m.title)).join(', ')}</p>` : ''}`, 'data-tab="meals"')}
    ${block('shop', 'cart', 'To buy', '', `${g ? `<button class="mainlist" data-list="${g.id}"><span class="grow"><b>${esc(g.name)}</b><small>${open(g) ? preview(g) : 'Nothing to buy'}</small></span>${open(g) ? `<span class="n">${open(g)}</span>` : icon('check')}</button>` : ''}${shops.length ? `<div class="mini">${shops.map(l => `<button data-list="${l.id}">${icon(l.icon)} ${esc(l.name)} <b>${open(l)}</b></button>`).join('')}</div>` : ''}`, 'data-tab="lists"')}
    ${jobs.length ? block('todo', 'check', 'To do', '', `${due.slice(0, 4).map(jobRow).join('') || '<p class="quiet">Nothing is due.</p>'}${jobs.length > Math.min(4, due.length) ? `<p class="then">${jobs.length - Math.min(4, due.length)} more without hurry</p>` : ''}`, S.lists.filter(l => l.type === 'todo').length === 1 ? `data-list="${S.lists.find(l => l.type === 'todo').id}"` : 'data-tab="lists"') : ''}
    ${trip && days !== null && days <= 0 ? '' : tripBlock(trip, days)}`;
}
const tripBlock = (t, days) => block('trip', 'travel', 'Trips', '', t ? `<button class="mainlist" data-trip="${t.id}"><span class="grow"><b>${esc(t.name)}</b><small>${days === null ? 'No dates yet' : days <= 0 ? `Until ${fmt(t.to)}. Open the plan` : `${fmt(t.from)} – ${fmt(t.to)}`}</small></span>${days > 0 ? `<span class="n">${days} day${days === 1 ? '' : 's'}</span>` : ''}</button>` : `<button class="dish none" data-act="new-trip">${icon('add')} Plan a trip</button>`, 'data-tab="trips"');

function pageCalendar(view) {
  const first = ui.month, start = monday(first), today = todayIso(), events = allEvents(), next = addMonths(first, 1), weeks = Math.ceil(daysBetween(start, next) / 7);
  const from = monday(ui.day), days = Array.from({ length: 7 }, (_, i) => addDays(from, i)), n = daysBetween(monday(today), from) / 7;
  const seg = `<div class="seg" role="tablist">${[['week', 'Week'], ['month', 'Month']].map(([v, l]) => `<button role="tab" data-view="${v}" aria-selected="${ui.view === v}">${l}</button>`).join('')}</div>`;
  const hint = S.calendars.some(c => c.by === S.me.id) || ls.get('cal-hint') ? '' : `<div class="hintbox row"><span class="grow">Show your Outlook calendar here too?</span><button class="btn small" data-act="calendars">Connect</button><button class="icon-only" data-act="cal-hint" aria-label="Hide">${icon('x')}</button></div>`;
  const nav = `<div class="weeknav"><button class="arrow" data-day="${addDays(ui.day, -7)}" aria-label="Week before">${icon('left')}</button><div><b>${n === 0 ? 'This week' : n === 1 ? 'Next week' : n === -1 ? 'Last week' : `${fmt(from, { day: 'numeric', month: 'short' })} – ${fmt(days[6], { day: 'numeric', month: 'short' })}`}</b><small>${Math.abs(n) < 2 ? `${fmt(from, { day: 'numeric', month: 'short' })} – ${fmt(days[6], { day: 'numeric', month: 'short' })}` : '<button class="linkbtn" data-act="to-today">Back to this week</button>'}</small></div><button class="arrow" data-day="${addDays(ui.day, 7)}" aria-label="Week after">${icon('right')}</button></div>`;
  const swipe = (box, go) => { let x0 = null, y0 = 0; box.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true }); box.addEventListener('touchend', e => { const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(e.changedTouches[0].clientY - y0)) go(dx < 0 ? 1 : -1); }); };
  if (isEasy()) { // no tiny month: a week of big days
    view.innerHTML = `${nav}${days.map(d => `<div class="section-title daylabel">${dayName(d, true)}<button class="icon-btn2 right" data-newev="${d}" aria-label="Add to ${fmt(d)}">${icon('add')}</button></div>${agenda(d)}`).join('')}`;
    return;
  }
  if (ui.view === 'week') {
    view.innerHTML = `${seg}<div id="week">${nav}<div class="card week">${days.map(d => { const ev = onDay(events, d), jobs = dueOn(d), ms = mealsOn(d); return `<div class="wday ${d === today ? 'today' : ''} ${d === dayOpen() ? 'on' : ''} ${d < today ? 'past' : ''}"><button class="d" data-newev="${d}" aria-label="${fmt(d, { weekday: 'long', day: 'numeric', month: 'long' })}, add something">${fmt(d, { weekday: 'short' })}<b>${Number(d.slice(8))}</b></button>
      <div class="things">${ev.map(x => evRow(x, d)).join('')}${jobs.map(jobRow).join('')}${ms.map(m => `<button class="wmeal" data-meal="${m.id}">${icon('cook')} ${esc(m.title)}</button>`).join('')}${ev.length || jobs.length || ms.length ? '' : `<button class="wfree" data-newev="${d}" aria-hidden="true" tabindex="-1"></button>`}</div></div>`; }).join('')}</div></div>
      ${hint}`;
    swipe($('#week', view), k => { ui.day = addDays(ui.day, 7 * k); ui.month = monthStart(ui.day); render(); });
    return;
  }
  const cell = d => {
    const on = onDay(events, d), trip = on.find(x => x.e.trip), rest = on.filter(x => !x.e.trip), n = rest.length + dueOn(d).length;
    const colors = [...new Set([...rest.map(x => (x.e.who?.length === 1 ? color(x.e.who[0]) : 'var(--brand)')), ...(dueOn(d).length ? ['var(--p6)'] : [])])].slice(0, 4);
    return `<button class="day ${d < first || d >= next ? 'out' : ''} ${d === today ? 'today' : ''} ${d === ui.day ? 'on' : ''} ${trip ? `trip ${trip.date === d ? 'first' : ''} ${trip.e.trip.to === d ? 'last' : ''}` : ''}" data-day="${d}" aria-pressed="${d === ui.day}" aria-label="${fmt(d, { weekday: 'long', day: 'numeric', month: 'long' })}${trip ? `, ${esc(trip.e.title)}` : ''}${n ? `, ${n} entr${n === 1 ? 'y' : 'ies'}` : ''}"><span class="n">${Number(d.slice(8))}</span><span class="dots">${colors.map(c => `<i style="--c:${c}"></i>`).join('')}</span></button>`;
  };
  view.innerHTML = `${seg}
    <div class="month" id="month"><div class="head"><button class="arrow" data-month="-1" aria-label="Month before">${icon('left')}</button><b aria-live="polite">${fmt(first, { month: 'long', year: 'numeric' })}</b><button class="arrow" data-month="1" aria-label="Month after">${icon('right')}</button></div>
      <div class="grid">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(x => `<span class="wd" aria-hidden="true">${x}</span>`).join('')}${Array.from({ length: weeks * 7 }, (_, i) => cell(addDays(start, i))).join('')}</div></div>
    <div class="section-title">${dayName(ui.day, true)}${ui.day === today ? '' : '<button class="linkbtn right" data-act="to-today">Back to today</button>'}</div>
    ${agenda(ui.day)}${mealsOn(ui.day).length ? `<div class="card" style="padding:0.6rem 0.9rem">${mealsOn(ui.day).map(mealCard).join('')}</div>` : ''}
    ${hint}`;
  swipe($('#month', view), toMonth);
}
const toMonth = n => { ui.month = addMonths(ui.month, n); ui.day = ui.month === monthStart(todayIso()) ? todayIso() : ui.month; render(); };

function pageMeals(view) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(ui.week, i)), now = monday(todayIso()), n = daysBetween(now, ui.week) / 7, g = S.lists.find(l => l.main);
  view.innerHTML = `<div class="weeknav"><button class="arrow" data-week="-7" aria-label="Week before">${icon('left')}</button><div><b>${n === 0 ? 'This week' : n === 1 ? 'Next week' : n === -1 ? 'Last week' : fmt(days[0], { day: 'numeric', month: 'long' })}</b><small>${fmt(days[0], { day: 'numeric', month: 'short' })} – ${fmt(days[6], { day: 'numeric', month: 'short' })}</small></div><button class="arrow" data-week="7" aria-label="Week after">${icon('right')}</button></div>
    <div class="card" style="padding:0.25rem 0.9rem">${days.map(d => { const ms = mealsOn(d); return `<div class="mealday ${d === todayIso() ? 'today' : ''} ${d === dayOpen() ? 'on' : ''}"><button class="d" data-pick="${d}" aria-label="${fmt(d, { weekday: 'long', day: 'numeric', month: 'long' })}, add something">${fmt(d, { weekday: 'short' })}<b>${Number(d.slice(8))}</b></button><div>${ms.map(mealCard).join('')}${ms.length ? '' : `<button class="free" data-newmeal="${d}" aria-label="${fmt(d)}: add a meal">${icon('add')} Add</button>`}</div></div>`; }).join('')}</div>
    ${g ? `<button class="btn light block" data-list="${g.id}">${icon('cart')} Groceries · ${open(g)} to buy</button>` : ''}`;
}

const seenBy = l => (!l.mine ? [icon('share'), `from ${esc(l.from)}`] : l.see === 'me' && !l.shared ? [icon('lock'), 'only you'] : l.shared ? [icon('share'), 'shared'] : ['', '']);
function pageLists(view) {
  if (ui.list && S.lists.some(l => l.id === ui.list)) return pageList(view, S.lists.find(l => l.id === ui.list));
  ui.list = null;
  const tile = l => { const [ic, t] = seenBy(l), n = open(l), type = l.type === 'todo' ? 'todo' : 'shop'; return `<button class="ltile a-${type} ${l.main ? 'wide' : ''}" data-list="${l.id}"><span class="row"><span class="badge">${icon(l.icon)}</span>${n ? `<span class="n" aria-label="${n} open">${n}</span>` : `<span class="n zero" aria-label="nothing open">${icon('check')}</span>`}</span><b>${esc(l.name)}</b><small>${t ? `${ic} ${t}` : n ? preview(l, l.main ? 5 : 2) : l.items.length ? 'All done' : 'Empty'}</small></button>`; };
  const part = (type, label) => { const all = S.lists.filter(l => l.type === type).sort((a, b) => b.main - a.main); return all.length ? `<h2 class="part">${label}</h2><div class="ltiles">${all.map(tile).join('')}</div>` : ''; };
  view.innerHTML = `${part('shop', 'To buy')}${part('todo', 'To do')}<button class="btn light block" data-act="new-list">${icon('add')} New list</button>`;
}
function itemRow(i, l) {
  const info = [i.qty && esc(i.qty), i.due && `<span class="${!i.done && i.due < todayIso() ? 'late' : ''}">${dayName(i.due)}</span>`, i.who && `${face(i.who)} ${esc(person(i.who)?.name)}`, i.done && i.doneBy && person(i.doneBy) && `${face(i.doneBy)} got it`].filter(Boolean).join(' · ');
  const body = `<span class="t">${esc(i.text)}</span>${info ? `<span class="muted">${info}</span>` : ''}`;
  return `<div class="bring-row ${i.done ? 'done' : ''}">${l.role === 'view' ? `<span class="check ro ${i.done ? 'on' : ''}">${i.done ? icon('check') : ''}</span><div class="grow">${body}</div>`
    : `<button class="check ${i.done ? 'on' : ''}" data-tick="${i.id}" aria-pressed="${i.done}" aria-label="${esc(i.text)}: ${i.done ? 'done' : 'not yet'}">${i.done ? icon('check') : ''}</button><button class="grow" data-item="${i.id}" aria-label="${esc(i.text)}, change">${body}</button>`}</div>`;
}
const split = t => t.split(/,|;|\n/).map(x => x.trim()).filter(Boolean).map(x => ({ text: x[0].toUpperCase() + x.slice(1) }));
function pageList(view, l) {
  const todo = l.items.filter(i => !i.done), done = l.items.filter(i => i.done).sort((a, b) => b.doneAt - a.doneAt), groups = new Map();
  for (const i of todo) { const m = i.meal && S.meals.find(x => x.id === i.meal), k = m ? `For ${m.title}` : i.area || ''; groups.set(k, [...(groups.get(k) || []), i]); }
  const card = its => `<div class="card" style="padding:0.25rem 0.9rem">${its.map(i => itemRow(i, l)).join('')}</div>`, [, seen] = seenBy(l), names = [...groups.keys()].sort((a, b) => !!a - !!b);
  view.innerHTML = `
    <div class="listhead"><button class="icon-btn2" data-act="lists" aria-label="All lists">${icon('left')}</button><h2>${esc(l.name)}${seen ? `<small>${seen}${l.role === 'view' ? ', you can look' : ''}</small>` : ''}</h2>
      <button class="icon-btn2" data-act="share-list" aria-label="Who sees this list">${icon(l.role === 'own' && l.see === 'me' && !l.shared ? 'lock' : 'share')}</button></div>
    ${l.role === 'view' ? '' : `<form class="addrow" id="add"><label for="add-t" class="sr">Add to ${esc(l.name)}</label><input id="add-t" placeholder="${l.type === 'todo' ? 'Paint the hallway…' : 'Milk, bread…'}" autocomplete="off" enterkeyhint="done"><button type="button" class="mic" id="add-mic" style="background:var(--tint)" aria-label="Start talking">${icon('mic')}</button><button class="btn light" aria-label="Add">${icon('add')}</button></form>`}
    ${names.map(k => `${k ? `<div class="group-head">${esc(k)} <span class="count">${groups.get(k).length}</span></div>` : ''}${card(groups.get(k))}`).join('') || `<div class="empty">${icon(l.icon)}<p>${done.length ? 'All done.' : 'Nothing on it yet.'}</p></div>`}
    ${done.length ? `<button class="btn ghost block" data-act="done" aria-expanded="${!!ui.done}">${ui.done ? 'Hide' : 'Show'} ${done.length} done</button>${ui.done ? `${card(done.slice(0, 60))}${l.role === 'view' ? '' : `<button class="btn ghost block" data-act="clear">${icon('trash')} Clear what is done</button>`}` : ''}` : ''}`;
  if (l.role === 'view') return;
  $('#add-mic', view).onclick = e => dictate($('#add-t', view), e.currentTarget);
  $('#add', view).onsubmit = async e => {
    e.preventDefault();
    const input = $('#add-t', view), items = split(input.value); if (!items.length) return;
    input.value = '';
    if (!(await act(() => api('POST', `/lists/${l.id}/items`, { items })).catch(() => null))) { input.value = items.map(i => i.text).join(', '); return; } // not saved: keep what was typed
    if (ui.list === l.id) { render(); $('#add-t')?.focus({ preventScroll: true }); } // the next one straight away
  };
}

function pageTrips(view) {
  const d = todayIso(), now = S.trips.filter(t => !t.to || t.to >= d), past = S.trips.filter(t => t.to && t.to < d).reverse();
  const card = t => `<div class="card"><button class="tripcard" data-trip="${t.id}"><span class="kind-badge">${icon('travel')}</span><span class="grow"><b>${esc(t.name)}</b><span class="muted">${t.from ? `${fmt(t.from)} – ${fmt(t.to)}` : 'no dates yet'}${t.families.length > 1 ? `<br>${esc(t.families.join(' & '))}` : ''}</span></span>${icon('right')}</button><div class="row" style="margin-top:0.6rem"><button class="btn small light" data-invite-trip="${t.id}">${icon('userplus')} Invite another family</button></div></div>`;
  view.innerHTML = `${now.map(card).join('') || `<div class="empty">${icon('travel')}<p>Plan a trip on your own or with other families: ideas and votes, a plan for each day, what to bring, and who owes whom.</p></div>`}
    <button class="btn block" data-act="new-trip">${icon('add')} New trip</button>${past.length ? `<div class="section-title">Past trips</div>${past.map(card).join('')}` : ''}`;
}

// ---------- start: sign up, join, or open a link ----------
const link = () => /^#(me|invite|list|trip|signin)=([\w.%@+-]+)$/.exec(location.hash) || null;
let pending = null; try { pending = JSON.parse(ls.get('home-pending') || 'null'); } catch {}
let about = null; // what the link leads to
// where somebody is in signing in: kept, because Android may close the app while they look at their mail
let door = {}; try { door = JSON.parse(ls.get('home-door') || '{}'); if (Date.now() - door.at > 3600000) door = {}; } catch {}
const setDoor = d => { door = { ...d, at: Date.now() }; ls.set('home-door', JSON.stringify(door)); };
async function renderStart(app) {
  if (pending && !about) { about = await api('GET', `/peek/${pending.kind}/${pending.code}`).catch(e => ({ error: e.message })); if (about.error) { toast(about.error, true); ls.del('home-pending'); pending = null; about = null; } return renderStart(app); }
  const inviting = pending?.kind === 'invite', invite = inviting ? pending.code : undefined, again = () => renderStart(app);
  const easy = `<button type="button" class="switch ${isEasy() ? 'on' : ''}" id="easy" aria-pressed="${isEasy()}"><span class="knob"></span><span>Easy view<small>Large text, strong contrast, read aloud</small></span></button>`;
  const page = (h, p, body) => { app.innerHTML = `<form class="join" id="f" novalidate><img class="logo" src="${DEMO ? 'logo.png' : '/icons/sledge-192.png'}" alt="" width="96" height="96"><h1>${h}</h1><p class="muted" style="text-align:center;margin-top:0">${p}</p>${body}${easy}</form>`; $('#easy').onclick = () => { setEasy(!isEasy()); again(); }; };
  const submit = fn => { let on = false; $('#f').onsubmit = async e => { e?.preventDefault?.(); if (on) return; on = true; const b = $('#ok'); b.disabled = true; try { await fn(); } catch (x) { toast(x.message, true); } on = false; b.disabled = false; }; };
  if (door.step === 'code') {
    page('Check your mail', `We sent a code to <b>${esc(door.email)}</b>`, `<label for="c">Code</label><input id="c" class="codebox" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000000" ${DEMO ? 'value="123456"' : ''}>
      <button class="btn ember block" id="ok" style="margin-top:0.8rem">Sign in</button><div class="row" style="justify-content:space-between;margin:0.4rem 0 1rem"><button type="button" class="linkbtn" id="again">Send a new code</button><button type="button" class="linkbtn" id="other">Other email</button></div>`);
    const c = $('#c'); c.focus({ preventScroll: true });
    submit(async () => { const x = await api('POST', '/login', { email: door.email, code: c.value, invite }); if (x.key) return enter(x.key); setDoor({ step: 'name', email: door.email, ticket: x.ticket, kind: x.kind, family: x.family }); again(); });
    c.oninput = () => { if (c.value.replace(/\D/g, '').length === 6) $('#f').requestSubmit(); };
    $('#other').onclick = () => { setDoor({ email: door.email }); again(); };
    $('#again').onclick = () => api('POST', '/login/code', { email: door.email, invite }).then(() => toast('A new code is on its way'), e => toast(e.message, true));
    return;
  }
  if (door.step === 'name') {
    let emoji = EMOJIS[Math.floor(Math.random() * 12)]; const joining = door.kind === 'join';
    page(joining ? `Join ${esc(door.family)}` : 'Your family', joining ? 'You see the same calendar, meals and lists' : 'You can invite the others right after', `<label for="n">Your name</label><input id="n" maxlength="30" autocomplete="given-name" placeholder="e.g. Alex">
      ${joining ? '' : '<label for="fam">Name of your family</label><input id="fam" maxlength="40" autocomplete="family-name" placeholder="e.g. Schmitz">'}
      <label>Pick your animal</label><div class="emoji-grid">${EMOJIS.map(e => `<button type="button" data-e="${e}" class="${e === emoji ? 'on' : ''}" aria-label="Animal ${e}">${e}</button>`).join('')}</div><button class="btn ember block" id="ok" style="margin:1.1rem 0">${joining ? 'Join' : 'Start'}</button>`);
    $$('[data-e]', app).forEach(b => b.onclick = () => { emoji = b.dataset.e; $$('[data-e]', app).forEach(x => x.classList.toggle('on', x === b)); });
    submit(async () => {
      const who = { ticket: door.ticket, name: $('#n').value, emoji, tz: Intl.DateTimeFormat().resolvedOptions().timeZone };
      if (joining && !invite) { setDoor({}); again(); throw new Error('Please open the invitation link again'); }
      let x; try { x = joining ? await api('POST', `/join/${invite}`, who) : await api('POST', '/signup', { ...who, family: $('#fam').value }); } catch (e) { if (e.status === 403 && !door.plain) { setDoor({ email: door.email }); again(); } throw e; }
      await enter(x.key); if (!joining) welcome();
    });
    return;
  }
  const { ready } = await api('GET', '/open').catch(() => ({ ready: true }));
  const token = !DEMO && !pending && ls.get('token'), claim = token ? await api('POST', '/claim', { token }).catch(() => null) : null;
  if (ls.get(KEY) || door.step) return;
  const by = about && !inviting ? `${esc(about.from)} shares “${esc(about.name)}” with you` : '';
  if (claim?.name) { // the admin of the trip on this phone starts the whole thing
    page('Your family app', `${claim.emoji} ${esc(claim.name)}, you are the admin of the trip, so you run this app`, `<label for="fam">Name of your family</label><input id="fam" maxlength="40" placeholder="e.g. Schmitz"><button class="btn ember block" id="ok" style="margin:0.8rem 0 1rem">Start</button>`);
    return submit(async () => { const x = await api('POST', '/claim/start', { token, family: $('#fam').value, tz: Intl.DateTimeFormat().resolvedOptions().timeZone }); await enter(x.key); welcome(); });
  }
  if (inviting && (!ready || door.plain)) { setDoor({ step: 'name', kind: 'join', family: about.family, plain: true }); return again(); }
  page(inviting ? `Join ${esc(about.family)}` : 'Trippy', by || (inviting ? 'You see the same calendar, meals and lists' : 'Calendar, meals, lists and trips for the whole family'),
    ready ? `<label for="em">Your email</label><input id="em" type="email" inputmode="email" autocomplete="email" autocapitalize="off" spellcheck="false" maxlength="120" value="${esc(door.email)}" placeholder="name@example.com"><button class="btn ember block" id="ok" style="margin-top:0.8rem">Send me a code</button>${inviting ? '<p style="text-align:center"><button type="button" class="linkbtn" id="plain">Join without email</button></p>' : '<p class="muted" style="text-align:center">No password needed. The app is by invitation.</p>'}`
      : `<div class="hintbox"><b>You need a link.</b><br>Open the link you got from your family, or ask the person who told you about the app.</div>`);
  $('#plain')?.addEventListener('click', () => { setDoor({ step: 'name', kind: 'join', family: about.family, plain: true }); again(); });
  if (!DEMO && !pending) $('#easy').insertAdjacentHTML('afterend', '<p style="text-align:center"><a class="linkbtn" href="/trip/1/">Join a trip with a trip code</a></p>');
  if (ready) submit(async () => { const to = $('#em').value.trim(); if (!to) return $('#em').focus(); await api('POST', '/login/code', { email: to, invite }); setDoor({ step: 'code', email: to }); again(); });
}
async function enter(key) {
  if (pending?.kind === 'invite') { ls.del('home-pending'); pending = null; about = null; }
  door = {}; ls.del('home-door'); ls.set(KEY, key); S = null; ls.del(`${KEY}-state`); ui.tab = 'today';
  document.activeElement?.blur?.(); // a focused field would hold the new page back
  await refresh({ force: true }); waiting = false; render(); connect(); await usePending();
  // this phone was in a trip before there were families: bring it along
  if (!DEMO && ls.get('token') && S && !S.trips.some(t => t.id === '1')) await api('POST', '/trips/adopt', { token: ls.get('token') }).then(() => refresh({ force: true })).catch(() => {});
}
async function usePending() {
  if (!pending || !S) return;
  const p = pending; pending = null; about = null; ls.del('home-pending');
  if (p.kind === 'invite') return toast(`You are already in ${S.family.name}`, true);
  try { const { id } = await api('POST', `/${p.kind}s/join`, { code: p.code }); await refresh({ force: true }); go(`${p.kind}s`, p.kind === 'list' ? { list: id } : {}); toast(p.kind === 'list' ? 'The list is with your lists now' : 'You are on this trip now'); } catch (e) { toast(e.message, true); }
}
async function useLink() {
  const l = link(); if (!l) return;
  history.replaceState(null, '', location.pathname + location.search);
  if (l[1] === 'signin') { if (!ls.get(KEY)) { let e = ''; try { e = decodeURIComponent(l[2]); } catch { /* typed in then */ } setDoor({ email: e }); render(); } return; }
  if (l[1] === 'me') {
    if (ls.get(KEY) === l[2]) return;
    if (S && !(await askUser(`This phone belongs to ${S.me.name}. Use the other link instead?`, 'Use it'))) return;
    const res = DEMO ? { ok: true } : await fetch('/home/api/state', { headers: { 'x-key': l[2] } }).catch(() => null);
    if (!res?.ok) return toast(res ? 'This link no longer works. Ask your family admin for a new one' : 'No connection, open the link again later', true);
    return enter(l[2]);
  }
  pending = { kind: l[1], code: l[2] }; about = null; ls.set('home-pending', JSON.stringify(pending));
  if (ls.get(KEY)) { if (!S) await refresh({ force: true }); usePending(); } else render();
}
const welcome = () => sheet(`<h2>Welcome, ${esc(S.me.name)}</h2><p class="lead">Now invite the others with a link.</p><button class="btn ember block" id="inv">${icon('userplus')} Invite the family</button>
  <button class="btn ghost block" data-close style="margin-top:0.5rem">Later</button>`, el => { $('#inv', el).onclick = invite; });

/** What to say after something that also sends a mail. */
const mailed = (r, to) => (r.sent === false ? toast(`${r.why} (${to})`, true) : toast(`Mail sent to ${to}`));
/** Shares a link, or shows it to copy. */
async function share(title, text, url) {
  if (navigator.share && !DEMO) { try { await navigator.share({ title, text, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { if (DEMO) throw 0; await navigator.clipboard.writeText(url); toast('Link copied'); }
  catch { sheet(`<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="copybox"><input readonly value="${esc(url)}" aria-label="Link"></div>${DEMO ? '<p class="muted">In the real app your phone’s share menu opens here (WhatsApp, mail…).</p>' : ''}<button class="btn block" data-close style="margin-top:0.7rem">Close</button>`, el => { $('input', el).onfocus = e => e.target.select(); }); }
}
const base = () => `${DEMO ? 'https://trippy.example' : location.origin}/home`;
async function inviteLink() {
  let code = S.family.invite;
  if (!code) code = (await act(() => api('POST', '/family/invite')).catch(() => ({}))).invite;
  if (code) share(`Join ${S.family.name}`, `Join our family app ${S.family.name}. The link works for 14 days.`, `${base()}#invite=${code}`);
}
/** Whoever opens it is signed in as this person. */
const personalLink = (name, key, more = '') => share(`Link for ${name}`, `${name}, this is your own link to our family app${more}. Open it on your phone and keep it to yourself.`, `${base()}#me=${key}`);
function invite() {
  sheet(`<h2>Add to ${esc(S.family.name)}</h2><button class="btn block" id="lnk">${icon('share')} Send one link to everybody</button><p class="muted">For your family chat. Everybody opens it and types their name. The link works for 14 days.</p>
    <div class="section-title">Or add one person</div><label for="v-n">Name</label><input id="v-n" maxlength="30" autocomplete="off"><div id="v-mail"><label for="v-e">Email</label><input id="v-e" type="email" autocapitalize="off" autocomplete="off" maxlength="120" placeholder="Leave empty to use a link"></div>
    <div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn ember" id="ok">Add</button></div>`, (el, close) => {
    $('#lnk', el).onclick = inviteLink; if (!S.mail && !DEMO) $('#v-mail', el).hidden = true;
    $('#ok', el).onclick = async () => {
      const name = $('#v-n', el).value.trim(), to = $('#v-e', el).value.trim(); if (!name) { $('#v-n', el).focus(); return toast('What is their name?', true); }
      const x = await act(() => api('POST', '/people', { name, email: to || null, emoji: EMOJIS.find(e => !S.people.some(p => p.emoji === e)) || EMOJIS[0] })); close(); to ? mailed(x, to) : personalLink(name, (await api('POST', `/people/${x.id}/link`)).key);
    };
  });
}
/** Only for the owner of the app: all families, their admins and links. What they plan stays theirs. */
function families() {
  sheet(`<h2>All families</h2><p class="muted" style="margin-top:0">Only you see this. You manage who is in, you don’t see their calendars or lists.</p>
    ${S.families.map(f => `<button class="lcard" data-f="${f.id}"><span class="kind-badge shop">${icon('users')}</span><span class="grow"><b>${esc(f.name)}</b><span class="muted" style="display:block">${f.people.map(p => `${p.emoji} ${esc(p.name)}${p.admin ? ' (admin)' : ''}`).join(', ')}</span></span>${icon('right')}</button>`).join('')}
    <button class="btn ember block" id="new" style="margin-top:0.9rem">${icon('add')} New family</button>
    ${S.mail || DEMO ? `<div class="section-title">Let a family start by email</div><div class="row"><label for="a-e" class="sr">Email</label><input id="a-e" class="grow" type="email" autocapitalize="off" autocomplete="off" maxlength="120" placeholder="friend@example.com"><button class="btn light" id="a-ok" style="flex:none">Invite</button></div>
    ${S.allowed.length ? `<div class="card" style="padding:0.25rem 0.9rem;margin-top:0.9rem">${S.allowed.map(a => `<div class="prow"><span class="grow" style="overflow-wrap:anywhere"><b>${esc(a.email)}</b><span class="muted" style="display:block">${a.started ? 'uses the app' : 'invited'}</span></span>${a.started ? icon('check') : `<button class="icon-btn2" data-un="${esc(a.email)}" aria-label="Take ${esc(a.email)} off the list">${icon('trash')}</button>`}</div>`).join('')}</div>` : ''}` : ''}`, el => {
    $$('[data-f]', el).forEach(b => b.onclick = () => (b.dataset.f === S.family.id ? settings() : oneFamily(b.dataset.f)));
    $('#new', el).onclick = () => sheet(`<h2>New family</h2><label for="f-n">Name of the family</label><input id="f-n" maxlength="40" autocomplete="off"><label for="f-a">Who is their admin?</label><input id="f-a" maxlength="30" autocomplete="off" placeholder="First name"><p class="muted">You get a link for this person. With it they are in, and can invite the rest of their family.</p><div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn ember" id="ok">Create</button></div>`, (e2, close) => {
      $('#ok', e2).onclick = async () => { const admin = $('#f-a', e2).value.trim(), x = await act(() => api('POST', '/families', { name: $('#f-n', e2).value, admin, emoji: EMOJIS[Math.floor(Math.random() * 12)] })); close(); oneFamily(x.id); personalLink(admin, x.key); };
    });
    $('#a-ok', el)?.addEventListener('click', e => busy(e.currentTarget, 'Sending…', async () => { const to = $('#a-e', el).value.trim(); if (!to) return $('#a-e', el).focus(); const x = await api('POST', '/allowed', { email: to }); await refresh({ force: true }); dirty = false; families(); mailed(x, to); }));
    $$('[data-un]', el).forEach(b => b.onclick = () => act(() => api('POST', '/allowed/remove', { email: b.dataset.un }), 'Taken off the list').then(families, () => {}));
  });
}
function oneFamily(id) {
  const f = S.families.find(x => x.id === id); if (!f) return families();
  const again = p => p.then(() => oneFamily(id), () => {});
  sheet(`<h2>${esc(f.name)}</h2>${f.people.map(p => `<div class="card"><div class="row"><span style="font-size:1.5rem">${p.emoji}</span><span class="grow"><b>${esc(p.name)}</b><span class="muted" style="display:block">${p.joined ? 'uses the app' : 'has not opened the link yet'}</span></span></div>
      <div class="row wrap" style="margin-top:0.6rem"><button class="btn small ${p.joined ? 'light' : ''}" data-link="${p.id}">${icon('link')} ${p.joined ? 'New link' : 'Send link'}</button><button class="btn small light" data-adm="${p.id}" aria-pressed="${p.admin}">${p.admin ? `${icon('check')} Admin` : 'Make admin'}</button></div></div>`).join('')}
    <button class="btn light block" id="add">${icon('userplus')} Add somebody</button><div style="height:0.8rem"></div>
    <button class="menuitem" id="ren">${icon('edit')} Rename</button><button class="menuitem danger" id="del">${icon('trash')} Delete this family</button><button class="btn ghost block" id="all">All families</button>`, el => {
    const person_ = x => f.people.find(p => p.id === x);
    $$('[data-link]', el).forEach(b => b.onclick = async () => { const p = person_(b.dataset.link); if (p.joined && !(await askUser(`${p.name} is signed out on their devices. Make a new link?`, 'New link'))) return; const x = await act(() => api('POST', `/families/${id}/people/${p.id}/link`)).catch(() => null); if (x) personalLink(p.name, x.key); });
    $$('[data-adm]', el).forEach(b => b.onclick = () => again(act(() => api('PATCH', `/families/${id}/people/${b.dataset.adm}`, { admin: !person_(b.dataset.adm).admin }))));
    $('#add', el).onclick = () => nameSheet(`Add to ${esc(f.name)}`, 'You get a link for this person.', '', async (name, close) => { const x = await act(() => api('POST', `/families/${id}/people`, { name, emoji: EMOJIS.find(e => !f.people.some(p => p.emoji === e)) })); close(); oneFamily(id); personalLink(name.trim(), x.key); });
    $('#ren', el).onclick = () => nameSheet('Name of the family', '', f.name, async (name, close) => { await act(() => api('PATCH', `/families/${id}`, { name })); close(); oneFamily(id); });
    $('#del', el).onclick = async () => { if (await askUser(`Delete ${f.name} with its calendar, meals and lists? This cannot be undone.`)) await act(() => api('DELETE', `/families/${id}`), `${f.name} deleted`).then(families, () => {}); };
    $('#all', el).onclick = families;
  });
}

// ---------- sheets ----------
let closeSheet = null, dirty = false, cancelAsk = null;
function sheet(html, mount) {
  const root = $('#sheet-root'), before = $('.sheet', root);
  if (rec) { rec.cancel(); rec = null; }
  root.innerHTML = `<div class="backdrop ${before ? 'still' : ''}"><div class="sheet" role="dialog" aria-modal="true"><div class="sheethead"><div class="grab"></div><button class="sheet-x" aria-label="Close">${icon('x')}</button></div>${html}</div></div>`;
  const el = $('.sheet', root); dirty = false;
  const close = closeSheet = () => { root.innerHTML = ''; closeSheet = null; dirty = false; if (rec) { rec.cancel(); rec = null; } hush(); waiting = false; render(); };
  el.addEventListener('input', () => { dirty = true; });
  $('.backdrop', root).onclick = e => { if (e.target.classList.contains('backdrop')) dismiss(); };
  $('.sheet-x', el).onclick = dismiss;
  $$('[data-close]', el).forEach(b => b.onclick = close);
  mount?.(el, close);
  $$('.actions .btn.ember, .actions .btn.danger', el).forEach(b => { const run = b.onclick; if (run) b.onclick = async e => { if (b.dataset.busy) return; b.dataset.busy = '1'; try { await run.call(b, e); } catch { /* shown */ } finally { delete b.dataset.busy; } }; });
  let y0 = null, dy = 0; // pull down to close
  el.addEventListener('touchstart', e => { y0 = el.scrollTop <= 0 && !e.target.closest('input, textarea, select') ? e.touches[0].clientY : null; dy = 0; }, { passive: true });
  el.addEventListener('touchmove', e => { if (y0 == null) return; dy = e.touches[0].clientY - y0; if (dy <= 0) { if (el.style.transform) el.style.transform = ''; else y0 = null; return; } if (e.cancelable) e.preventDefault(); el.style.transition = 'none'; el.style.transform = `translateY(${dy}px)`; }, { passive: false });
  const end = () => { if (y0 == null) return; y0 = null; el.style.transition = ''; el.style.transform = ''; if (dy > 110) dismiss(); };
  el.addEventListener('touchend', end); el.addEventListener('touchcancel', () => { dy = 0; end(); });
  const h = $('h2', el); if (h) { el.setAttribute('aria-label', h.textContent); h.tabIndex = -1; h.focus({ preventScroll: true }); }
  arm();
}
async function dismiss() { if (dirty && $('#sheet-root .actions .btn.ember') && !(await askUser('Close without saving?', 'Discard', 'Keep editing'))) return; closeSheet?.(); }
function askUser(q, yes = 'Delete', no = 'Cancel') {
  return new Promise(resolve => {
    const w = document.createElement('div'); w.className = 'backdrop dialog';
    w.innerHTML = `<div class="askbox" role="alertdialog" aria-modal="true" aria-label="${esc(q)}"><p>${esc(q)}</p><div class="actions"><button class="btn ghost" data-a="0">${esc(no)}</button><button class="btn danger" data-a="1">${esc(yes)}</button></div></div>`;
    $('#sheet-root').append(w);
    const done = v => { w.remove(); cancelAsk = null; if (waiting && !busyNow()) { waiting = false; render(); } resolve(v); }; cancelAsk = () => done(false);
    w.onclick = e => { const a = e.target.closest('[data-a]')?.dataset.a; if (a) done(a === '1'); else if (e.target === w) done(false); };
    $('[data-a="0"]', w).focus(); arm();
  });
}
// the phone's back button: closes what is open, then the list, then goes to Today, then leaves
let armed = false;
const back = () => !!$('#sheet-root').children.length || (!!S && (ui.tab !== 'today' || !!ui.list));
function arm() { if (armed || !back()) return; try { history.pushState({ home: 1 }, ''); armed = true; } catch { /* preview */ } }
document.addEventListener('click', () => setTimeout(arm));
addEventListener('popstate', () => { if (link()) return; armed = false; if (cancelAsk) cancelAsk(); else if (closeSheet) dismiss(); else if (ui.list) { ui.list = null; render(); } else if (S && ui.tab !== 'today') go('today'); else return history.back(); setTimeout(arm); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (cancelAsk) cancelAsk(); else if (closeSheet) dismiss(); } });

/** Who: everyone, or some. */
function whoPick(el, sel) {
  const box = $('#who', el), on = new Set(sel);
  const draw = () => { box.innerHTML = `<button type="button" class="chip ${on.size ? '' : 'on'}" data-w="" aria-pressed="${!on.size}">Everyone</button>${S.people.map(p => `<button type="button" class="chip ${on.has(p.id) ? 'on' : ''}" data-w="${p.id}" aria-pressed="${on.has(p.id)}">${p.emoji} ${esc(p.name)}</button>`).join('')}`; $$('[data-w]', box).forEach(b => b.onclick = () => { const w = b.dataset.w; dirty = true; if (!w) on.clear(); else if (!on.delete(w)) on.add(w); if (on.size === S.people.length && S.people.length > 1) on.clear(); draw(); }); };
  draw(); return () => [...on];
}
const toggle = (id, on, label, small) => `<button type="button" class="switch ${on ? 'on' : ''}" id="${id}" aria-pressed="${on}"><span class="knob"></span><span>${label}${small ? `<small>${small}</small>` : ''}</span></button>`;
const flip = (b, fn) => { b.onclick = () => { const on = !b.classList.contains('on'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); dirty = true; fn?.(on); }; };

function eventSheet(e = {}, on = null) {
  if (e.trip) return openTrip(e.trip.id);
  if (e.cal) return sheet(`<h2>${esc(e.title)}</h2><p class="lead">${fmt(e.date, { weekday: 'long', day: 'numeric', month: 'long' })}${e.from ? `, ${e.from}${e.to ? ` – ${e.to}` : ''}` : ''}</p>${e.place ? `<p>${icon('pin')} ${esc(e.place)}</p>` : ''}<p class="muted">From ${face(e.cal.by)} ${esc(person(e.cal.by)?.name)}’s ${esc(e.cal.name)}. Change it there, it follows here within 15 minutes.</p><button class="btn block" data-close>Close</button>`);
  const isNew = !e.id, more = !!(e.end || e.repeat || e.place || e.note || e.see === 'me');
  sheet(`<h2>${isNew ? 'New entry' : 'Entry'}</h2>
    <label for="e-t">What</label><input id="e-t" value="${esc(e.title)}" placeholder="Dentist, football, birthday…" maxlength="100">
    <label for="e-d">Day</label><input id="e-d" type="date" value="${e.date || ui.day}">
    <div class="grid2"><div><label for="e-f">From</label><input id="e-f" type="time" value="${e.from || ''}"></div><div><label for="e-u">Until</label><input id="e-u" type="time" value="${e.to || ''}"></div></div>
    <label>Who</label><div class="chips wrap" id="who" style="flex-wrap:wrap;margin:0;padding:0"></div>
    <details class="fold" ${more ? 'open' : ''}><summary>${icon('more')}<span class="grow">More</span>${icon('down-small')}</summary><div class="foldbody">
      <div class="grid2"><div><label for="e-e">Last day</label><input id="e-e" type="date" value="${e.end || ''}"></div><div><label for="e-r">Repeats</label><select id="e-r">${opts(REPEATS, e.repeat || '')}</select></div></div>
      <label for="e-p">Where</label><input id="e-p" value="${esc(e.place)}" maxlength="120"><label for="e-n">Note</label><textarea id="e-n" rows="2">${esc(e.note)}</textarea>
      ${isNew || e.by === S.me.id ? toggle('e-me', e.see === 'me', 'Only I see this') : ''}</div></details>
    <div class="actions">${isNew ? '<button class="btn ghost" data-close>Cancel</button>' : `<button class="btn danger" id="del">${icon('trash')} Delete</button>`}<button class="btn ember" id="ok">Save</button></div>`, (el, close) => {
    const who = whoPick(el, e.who || []), f = $('#e-f', el), u = $('#e-u', el), length = e.from && e.to ? mins(e.to) - mins(e.from) : 60; let moved = !!e.to;
    if ($('#e-me', el)) flip($('#e-me', el));
    u.onchange = () => { moved = true; };
    f.onchange = () => { if (f.value && (!u.value || !moved || u.value <= f.value) && mins(f.value) + length < 1440) u.value = clock(mins(f.value) + length); if (!f.value) u.value = ''; };
    if (isNew) setTimeout(() => $('#e-t', el)?.focus(), 60);
    $('#ok', el).onclick = async () => {
      const b = { title: $('#e-t', el).value, date: $('#e-d', el).value, from: f.value || null, to: f.value ? u.value || null : null, end: $('#e-e', el).value || null, repeat: $('#e-r', el).value || null, place: $('#e-p', el).value, note: $('#e-n', el).value, who: who(), see: $('#e-me', el)?.classList.contains('on') ? 'me' : 'family' };
      if (!b.title.trim()) { $('#e-t', el).focus(); return toast('What is it?', true); }
      if (e.id && e.by !== S.me.id) delete b.see;
      await act(() => (isNew ? api('POST', '/events', b) : api('PATCH', `/events/${e.id}`, b)), isNew ? `${dayName(b.date)}: ${b.title.trim()}` : 'Saved');
      ui.day = b.date; ui.month = monthStart(b.date); close();
    };
    if (!isNew) $('#del', el).onclick = async () => {
      if (e.repeat && on) return sheet(`<h2>Delete ${esc(e.title)}?</h2><button class="menuitem" id="one">${icon('plan')} Only ${fmt(on)}</button><button class="menuitem danger" id="all">${icon('trash')} All of them</button>`, (el2, close2) => {
        $('#one', el2).onclick = () => act(() => api('POST', `/events/${e.id}/skip`, { date: on }), `Removed on ${fmt(on)}`, () => act(() => api('POST', `/events/${e.id}/skip`, { date: on, back: true }), 'It is back').catch(() => {})).then(close2, () => {});
        $('#all', el2).onclick = () => act(() => api('DELETE', `/events/${e.id}`), `Removed: ${e.title}`).then(close2, () => {});
      });
      await act(() => api('DELETE', `/events/${e.id}`), `Removed: ${e.title}`); close();
    };
  });
}
const mins = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)), clock = m => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;

function mealSheet(m = {}) {
  const isNew = !m.id, rows = (m.needs || []).map(n => ({ ...n })), past = [...new Map(S.meals.filter(x => x.id !== m.id && x.needs.length).map(x => [x.title.toLowerCase(), x])).values()].slice(-12).reverse();
  let slot = m.slot || 'dinner';
  let filled = m.filled || (m.needs?.length ? { title: m.title, people: m.people || S.people.length } : null);
  sheet(`<h2>${isNew ? 'New meal' : 'Meal'}</h2>
    <label for="m-t">What do we eat?</label><div class="addrow"><input id="m-t" value="${esc(m.title)}" placeholder="Lasagne" maxlength="80" autocomplete="off"><button type="button" class="mic" id="m-mic" style="background:var(--tint)" aria-label="Say the dish">${icon('mic')}</button></div>
    ${isNew && past.length ? `<div class="chips" style="margin-top:0.5rem">${past.map((x, k) => `<button type="button" class="chip" data-past="${k}">${esc(x.title)}</button>`).join('')}</div>` : ''}
    <div class="grid2"><div><label for="m-d">Day</label><input id="m-d" type="date" value="${m.date || todayIso()}"></div><div><label for="m-c">Who cooks</label><select id="m-c">${opts([['', 'Not decided'], ...S.people.map(p => [p.id, `${p.emoji} ${p.name}`])], m.cook)}</select></div></div>
    <label for="m-p">For how many people</label><input id="m-p" type="number" inputmode="numeric" min="1" max="50" value="${esc(m.people || S.people.length)}">
    <div class="seg" style="margin:0.7rem 0 0">${[['lunch', 'Lunch'], ['dinner', 'Dinner']].map(([v, l]) => `<button type="button" data-slot="${v}" aria-selected="${slot === v}">${l}</button>`).join('')}</div>
    <div class="section-title">${icon('cart')} Ingredients <span class="count">ticked = to buy</span></div>
    <div id="needs"></div>
    <div class="addrow"><label for="m-n" class="sr">Add ingredients</label><input id="m-n" placeholder="Mince, onions…" autocomplete="off"><button type="button" class="btn light" id="m-add" aria-label="Add">${icon('add')}</button></div>
    ${S.ai ? `<button type="button" class="btn light block" id="m-ai"></button>` : ''}
    <label for="m-note">Note or link to the recipe</label><textarea id="m-note" rows="2">${esc(m.note)}</textarea>
    <div class="actions">${isNew ? '<button class="btn ghost" data-close>Cancel</button>' : `<button class="btn danger" id="del">${icon('trash')} Delete</button>`}<button class="btn ember" id="ok">Save</button></div>`, (el, close) => {
    const heads = () => Math.max(1, Math.min(50, Math.trunc(Number($('#m-p', el).value)) || S.people.length));
    const newDish = () => !!filled && foodKey(filled.title) !== foodKey($('#m-t', el).value);
    // the button is only there when it would change something
    const offer = () => {
      const b = $('#m-ai', el); if (!b || b.disabled) return;
      const made = filled && rows.length;
      b.hidden = !!made && !newDish() && filled.people === heads();
      b.innerHTML = `${icon('sparkle')} ${!made ? 'Fill in the ingredients' : newDish() ? 'Update for the new dish' : `Update amounts for ${heads()}`}`;
    };
    const draw = () => {
      offer();
      $('#needs', el).innerHTML = rows.map((n, k) => `<div class="need-row ${n.have ? 'off' : ''}"><button type="button" class="check ${n.have ? '' : 'on'}" data-have="${k}" aria-pressed="${!n.have}" aria-label="${esc(n.item)}: ${n.have ? 'we have it' : 'buy it'}">${n.have ? '' : icon('check')}</button><input class="grow" data-k="${k}" data-f="item" value="${esc(n.item)}" aria-label="Ingredient"><input class="qty" data-k="${k}" data-f="qty" value="${esc(n.qty)}" placeholder="Amount" aria-label="How much ${esc(n.item)}"><button type="button" class="icon-only" data-rm="${k}" aria-label="Remove ${esc(n.item)}">${icon('trash')}</button></div>`).join('');
      $$('[data-k]', el).forEach(x => x.oninput = () => { rows[x.dataset.k][x.dataset.f] = x.value; });
      $$('[data-have]', el).forEach(b => b.onclick = () => { const n = rows[b.dataset.have]; n.have = !n.have; dirty = true; draw(); });
      $$('[data-rm]', el).forEach(b => b.onclick = () => { rows.splice(Number(b.dataset.rm), 1); dirty = true; draw(); });
    };
    const add = () => { rows.push(...split($('#m-n', el).value).map(x => ({ item: x.text, qty: '' }))); $('#m-n', el).value = ''; draw(); };
    draw(); $('#m-t', el).addEventListener('input', offer); $('#m-p', el).oninput = offer; if (isNew) setTimeout(() => $('#m-t', el)?.focus(), 60);
    $('#m-mic', el).onclick = e => { dirty = true; dictate($('#m-t', el), e.currentTarget); };
    $('#m-add', el).onclick = add; $('#m-n', el).onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); add(); } };
    $$('[data-past]', el).forEach(b => b.onclick = () => { const x = past[b.dataset.past]; $('#m-t', el).value = x.title; $('#m-note', el).value ||= x.note || ''; rows.splice(0, rows.length, ...x.needs.map(n => ({ ...n }))); filled = x.filled || { title: x.title, people: x.people || S.people.length }; dirty = true; draw(); });
    $$('[data-slot]', el).forEach(b => b.onclick = () => { slot = b.dataset.slot; dirty = true; $$('[data-slot]', el).forEach(x => x.setAttribute('aria-selected', x === b)); });
    $('#m-ai', el)?.addEventListener('click', async e => {
      const btn = e.currentTarget;
      await busy(btn, 'One moment…', async () => {
        const dish = $('#m-t', el).value.trim(); if (!dish) { $('#m-t', el).focus(); throw new Error('What do you want to cook?'); }
        const people = heads(), other = newDish(), fresh = await ingredients(dish, people, rows.map(n => n.item).filter(Boolean));
        if (!fresh.length) throw new Error('I don’t know that dish. Type the ingredients yourself');
        if (!el.isConnected) return;
        rows.splice(0, rows.length, ...mergeNeeds(rows, fresh, other)); filled = { title: dish, people }; dirty = true; draw();
      });
      offer();
    });
    $('#ok', el).onclick = async () => {
      if ($('#m-n', el).value.trim()) add();
      const b = { title: $('#m-t', el).value, date: $('#m-d', el).value, slot, cook: $('#m-c', el).value || null, note: $('#m-note', el).value, needs: rows, people: Number($('#m-p', el).value) || null, filled };
      if (!b.title.trim()) { $('#m-t', el).focus(); return toast('What do you want to eat?', true); }
      const n = rows.filter(x => x.item.trim() && !x.have).length;
      await act(() => (isNew ? api('POST', '/meals', b) : api('PATCH', `/meals/${m.id}`, b)), n ? `Saved, ${n} on the groceries` : 'Saved'); if (ui.tab === 'meals') ui.week = monday(b.date); close();
    };
    if (!isNew) $('#del', el).onclick = async () => { await act(() => api('DELETE', `/meals/${m.id}`), `Removed: ${m.title}`); close(); };
  });
}
/** Something to buy or to do, onto the list that fits. */
function quickItem(type) {
  const all = S.lists.filter(l => l.type === type && l.role !== 'view').sort((a, b) => b.main - a.main), last = ls.get(`last-${type}`); let on = (type === 'todo' && all.find(l => l.id === last)) || all[0];
  sheet(`<h2>${type === 'todo' ? 'To do' : 'To buy'}</h2><label for="k-t">What</label><div class="row"><input id="k-t" class="grow" maxlength="300" autocomplete="off" placeholder="${type === 'todo' ? 'Paint the hallway' : 'Milk, bread…'}"><button type="button" class="mic" id="k-m" style="background:var(--tint)" aria-label="Start talking">${icon('mic')}</button></div>
    ${all.length > 1 ? `<label>Which list</label><div class="chips wrap" style="flex-wrap:wrap;margin:0;padding:0">${all.map(l => `<button type="button" class="chip ${l === on ? 'on' : ''}" data-l="${l.id}" aria-pressed="${l === on}">${icon(l.icon)} ${esc(l.name)}</button>`).join('')}</div>` : ''}
    ${type === 'todo' ? `<div class="grid2"><div><label for="k-d">Until</label><input id="k-d" type="date"></div><div><label for="k-w">Who</label><select id="k-w">${opts([['', 'Anyone'], ...S.people.map(p => [p.id, `${p.emoji} ${p.name}`])])}</select></div></div>` : ''}
    <div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn ember" id="ok">Add</button></div>`, (el, close) => {
    const t = $('#k-t', el); setTimeout(() => t.isConnected && t.focus(), 60);
    $('#k-m', el).onclick = e => dictate(t, e.currentTarget);
    $$('[data-l]', el).forEach(b => b.onclick = () => { on = all.find(l => l.id === b.dataset.l); $$('[data-l]', el).forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); });
    t.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('#ok', el).click(); } };
    $('#ok', el).onclick = async () => {
      const items = type === 'todo' ? (t.value.trim() ? [{ text: t.value, due: $('#k-d', el).value || null, who: on?.mine === false ? null : $('#k-w', el).value || null }] : []) : split(t.value);
      if (!items.length) { t.focus(); return toast('What is it?', true); }
      const x = await act(async () => { const id = on?.id || (await api('POST', '/lists', { name: 'To do', type })).id; ls.set(`last-${type}`, id); return api('POST', `/lists/${id}/items`, { items }); }); // the first to-do makes the list
      if (x) { const l = S.lists.find(y => y.items.some(i => i.id === x.ids[0])); close(); toast(`On ${l?.name || 'the list'}: ${items.map(i => i.text).join(', ')}`); }
    };
  });
}
async function busy(btn, label, fn) { const html = btn.innerHTML; btn.disabled = true; btn.innerHTML = `<span class="spinner"></span> ${label}`; try { await fn(); } catch (e) { toast(e.message, true); } btn.disabled = false; btn.innerHTML = html; }

function itemSheet(i, l) {
  const areas = [...new Set(l.items.map(x => x.area).filter(Boolean))], todo = l.type === 'todo';
  sheet(`<h2>${todo ? 'To do' : 'To buy'}</h2><label for="i-t">What</label><input id="i-t" value="${esc(i.text)}" maxlength="120">
    ${todo ? `<div class="grid2"><div><label for="i-d">Until</label><input id="i-d" type="date" value="${i.due || ''}"></div><div><label for="i-w">Who</label><select id="i-w">${opts([['', 'Anyone'], ...S.people.map(p => [p.id, `${p.emoji} ${p.name}`])], i.who)}</select></div></div>
      <label for="i-a">Room or part</label><input id="i-a" value="${esc(i.area)}" list="areas" placeholder="Kitchen" maxlength="40"><datalist id="areas">${areas.map(a => `<option value="${esc(a)}">`).join('')}</datalist>` : `<label for="i-q">Amount</label><input id="i-q" value="${esc(i.qty)}" placeholder="2 l" maxlength="40">`}
    <div class="actions"><button class="btn danger" id="del">${icon('trash')} Delete</button><button class="btn ember" id="ok">Save</button></div>`, (el, close) => {
    if (!l.mine && todo) $('#i-w', el).closest('div').hidden = true;
    $('#ok', el).onclick = async () => { await act(() => api('PATCH', `/items/${i.id}`, { text: $('#i-t', el).value, ...(todo ? { due: $('#i-d', el).value || null, area: $('#i-a', el).value, ...(l.mine && { who: $('#i-w', el).value || null }) } : { qty: $('#i-q', el).value }) })); close(); };
    $('#del', el).onclick = async () => { await act(() => api('DELETE', `/items/${i.id}`), `Removed: ${i.text}`); close(); };
  });
}
const TEMPLATES = [['IKEA', 'shop'], ['DM', 'shop'], ['Camper', 'shop'], ['House renovation', 'todo'], ['Garden', 'todo'], ['Gifts', 'shop']];
function newList() {
  let type = 'shop';
  const have = new Set(S.lists.map(l => l.name.toLowerCase()));
  sheet(`<h2>New list</h2><label for="l-n">Name</label><input id="l-n" maxlength="40" placeholder="IKEA" autocomplete="off">
    <div class="chips wrap" style="flex-wrap:wrap;margin:0.5rem 0 0;padding:0">${TEMPLATES.filter(([n]) => !have.has(n.toLowerCase())).map(([n, t]) => `<button type="button" class="chip" data-n="${n}" data-t="${t}">${n}</button>`).join('')}</div>
    <div class="seg" style="margin:0.8rem 0 0">${[['shop', 'cart', 'To buy'], ['todo', 'list', 'To do']].map(([v, ic, t]) => `<button type="button" data-type="${v}" aria-selected="${v === type}">${icon(ic)} ${t}</button>`).join('')}</div>
    ${toggle('l-me', false, 'Only I see this', 'You can share it later')}
    <div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn ember" id="ok">Create</button></div>`, (el, close) => {
    const pick = t => { type = t; $$('[data-type]', el).forEach(b => b.setAttribute('aria-selected', b.dataset.type === t)); };
    $$('[data-type]', el).forEach(b => b.onclick = () => pick(b.dataset.type)); $$('[data-n]', el).forEach(b => b.onclick = () => { $('#l-n', el).value = b.dataset.n; pick(b.dataset.t); }); flip($('#l-me', el));
    $('#ok', el).onclick = async () => { const name = $('#l-n', el).value; if (!name.trim()) { $('#l-n', el).focus(); return toast('Give the list a name', true); } const r = await act(() => api('POST', '/lists', { name, type, see: $('#l-me', el).classList.contains('on') ? 'me' : 'family' })); close(); go('lists', { list: r.id }); };
  });
}
function shareList(id) {
  const l = S.lists.find(x => x.id === id); if (!l) return closeSheet?.();
  if (l.role !== 'own') return sheet(`<h2>${esc(l.name)}</h2><p class="lead">${l.mine ? 'This list belongs to the whole family.' : `${esc(person(l.by)?.name)} (${esc(l.from)}) shares this list with you. ${l.role === 'view' ? 'You can look at it.' : 'You can change it.'}`}</p>${l.mine ? '' : '<button class="btn danger block" id="leave">Leave this list</button>'}`, (el, close) => { $('#leave', el)?.addEventListener('click', () => act(() => api('POST', `/lists/${id}/leave`), 'You left the list').then(close, () => {})); });
  const again = async fn => { await act(fn).catch(() => {}); shareList(id); }, may = [['edit', 'can change it'], ['view', 'can only look']];
  const shown = Object.keys(l.guests).filter(g => l.see === 'me' || !S.people.some(p => p.id === g)), addable = l.see === 'me' ? others().filter(p => !l.guests[p.id]) : [];
  sheet(`<h2>Who sees ${esc(l.name)}?</h2>
    ${l.main ? '<p class="muted">The whole family. Meals put their ingredients here.</p>' : `<div class="seg wide">${[['family', 'users', 'The family'], ['me', 'lock', 'Only me']].map(([v, ic, t]) => `<button data-see="${v}" aria-selected="${l.see === v}">${icon(ic)} ${t}</button>`).join('')}</div>`}
    ${l.see === 'family' && others().length ? `<label for="s-r">The family</label><select id="s-r">${opts(may, l.famRole)}</select>` : ''}
    ${shown.length ? `<div class="section-title">Also shared with</div><div class="card" style="padding:0.25rem 0.9rem">${shown.map(g => `<div class="prow"><span class="pface" style="--c:${color(g)}">${face(g)}</span><span class="grow"><b>${esc(person(g)?.name)}</b>${S.names[g] ? `<span class="muted" style="display:block">${esc(S.names[g].family)}</span>` : ''}</span><select class="how" data-guest="${g}" aria-label="What ${esc(person(g)?.name)} may do">${opts([...may, ['', 'remove']], l.guests[g])}</select></div>`).join('')}</div>` : ''}
    ${addable.length ? `<label>Add from the family</label><div class="chips wrap" style="flex-wrap:wrap;margin:0;padding:0">${addable.map(p => `<button class="chip" data-add="${p.id}">${icon('add')} ${p.emoji} ${esc(p.name)}</button>`).join('')}</div>` : ''}
    <div class="section-title">${icon('link')} With somebody outside the family</div>
    <p class="muted" style="margin-top:0">Whoever opens the link has the list in their own app.</p>
    <div class="row"><select id="s-l" aria-label="What people with the link may do">${opts(may, l.link?.role || 'edit')}</select><button class="btn" id="s-go" style="flex:none">${icon('share')} Send link</button></div>${l.link ? '<button class="linkbtn" id="s-off">Switch the link off</button>' : ''}
    ${l.main ? '' : `<div style="height:1rem"></div><button class="menuitem" id="ren">${icon('edit')} Rename</button><button class="menuitem danger" id="del">${icon('trash')} Delete the list</button>`}`, (el, close) => {
    $$('[data-see]', el).forEach(b => b.onclick = () => again(() => api('PATCH', `/lists/${id}`, { see: b.dataset.see })));
    if ($('#s-r', el)) $('#s-r', el).onchange = e => again(() => api('PATCH', `/lists/${id}`, { famRole: e.target.value }));
    $$('[data-guest]', el).forEach(x => x.onchange = () => again(() => api('POST', `/lists/${id}/guests`, { person: x.dataset.guest, role: x.value }))); $$('[data-add]', el).forEach(b => b.onclick = () => again(() => api('POST', `/lists/${id}/guests`, { person: b.dataset.add, role: 'edit' })));
    $('#s-go', el).onclick = async () => { const r = await act(() => api('POST', `/lists/${id}/link`, { role: $('#s-l', el).value })).catch(() => null); if (r) { shareList(id); share(l.name, `${S.me.name} shares the list “${l.name}” with you.`, `${base()}#list=${r.link.code}`); } };
    $('#s-off', el)?.addEventListener('click', () => again(() => api('POST', `/lists/${id}/link`, { role: null })));
    $('#ren', el)?.addEventListener('click', () => sheet(`<h2>Rename</h2><label for="r-n">Name</label><input id="r-n" maxlength="40" value="${esc(l.name)}"><div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn ember" id="ok">Save</button></div>`, (e2, c2) => { $('#ok', e2).onclick = async () => { await act(() => api('PATCH', `/lists/${id}`, { name: $('#r-n', e2).value })); c2(); }; }));
    $('#del', el)?.addEventListener('click', async () => { if (!(await askUser(`Delete “${l.name}” with everything on it?`))) return; await act(() => api('DELETE', `/lists/${id}`), `Deleted: ${l.name}`).then(() => { ui.list = null; close(); }, () => {}); });
  });
}

function newTrip() {
  sheet(`<h2>New trip</h2><label for="t-n">Where to?</label><input id="t-n" maxlength="60" placeholder="Black Forest"><div class="grid2"><div><label for="t-f">From</label><input id="t-f" type="date" min="${todayIso()}"></div><div><label for="t-t">Until</label><input id="t-t" type="date"></div></div>
    <label>Who comes along</label><div class="chips wrap" id="who" style="flex-wrap:wrap;margin:0;padding:0"></div><p class="muted">Costs are split between these people. Other families can join later with a link.</p>
    <div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn ember" id="ok">Create</button></div>`, (el, close) => {
    const who = whoPick(el, []); $('#t-f', el).onchange = e => { const t = $('#t-t', el); t.min = e.target.value; if (!t.value || t.value < e.target.value) t.value = e.target.value; };
    $('#ok', el).onclick = async () => { const name = $('#t-n', el).value; if (!name.trim()) { $('#t-n', el).focus(); return toast('Where to?', true); } const w = who(); await act(() => api('POST', '/trips', { name, from: $('#t-f', el).value, to: $('#t-t', el).value, ...(w.length && { who: w }) }), 'Trip created. Tap it to start planning'); close(); };
  });
}
async function openTrip(id, say = '') { try { if (say) sessionStorage.setItem('ask-now', JSON.stringify({ text: say, at: Date.now() })); } catch { /* it can be said again there */ } try { const { url } = await api('POST', `/trips/${id}/open`); if (DEMO) window.HOME_TRIP(url); else location.href = url; } catch (e) { toast(e.message, true); } }

// ---------- settings ----------
function settings() {
  sheet(`<h2>${esc(S.family.name)}</h2>
    <div class="card" style="padding:0.25rem 0.9rem">${S.people.map(p => `<${S.me.admin || p.id === S.me.id ? `button data-person="${p.id}"` : 'div'} class="prow"><span class="pface" style="--c:var(--p${p.color % 8})">${p.emoji}</span><span class="grow"><b>${esc(p.name)}</b>${p.id === S.me.id ? ' <span class="muted">(you)</span>' : p.joined ? '' : `<span class="muted" style="display:block">${p.email ? 'invited' : 'no sign-in yet'}</span>`}</span>${p.admin ? '<span class="tag">admin</span>' : ''}${S.me.admin || p.id === S.me.id ? icon('right') : ''}</${S.me.admin || p.id === S.me.id ? 'button' : 'div'}>`).join('')}</div>
    ${S.me.admin ? `<button class="btn ember block" id="inv">${icon('userplus')} Add somebody</button>` : ''}
    <div style="height:0.8rem"></div>
    <button class="menuitem" id="cals">${icon('sync')} <span class="grow">Outlook and other calendars</span>${icon('right')}</button>
    <button class="menuitem" id="dev">${icon('phone')} <span class="grow">Sign-in and devices</span>${icon('right')}</button>
    ${S.me.owner ? `<button class="menuitem" id="oth">${icon('share')} <span class="grow">All families</span>${icon('right')}</button>` : ''}
    ${S.me.admin ? `<button class="menuitem" id="fam">${icon('edit')} <span class="grow">Rename the family</span></button>` : ''}
    ${toggle('t-easy', isEasy(), 'Easy view on this phone', 'Large text, strong contrast, read aloud')}`, el => {
    $$('[data-person]', el).forEach(b => b.onclick = () => personSheet(b.dataset.person));
    $('#inv', el)?.addEventListener('click', invite); $('#cals', el).onclick = calendars;
    $('#fam', el)?.addEventListener('click', () => nameSheet('Name of the family', '', S.family.name, async (name, close) => { await act(() => api('PATCH', '/family', { name })); close(); }));
    $('#oth', el)?.addEventListener('click', families); $('#dev', el).onclick = devices;
    $('#t-easy', el).onclick = () => { setEasy(!isEasy()); closeSheet(); settings(); };
  });
}
function devices() {
  sheet(`<h2>Sign-in and devices</h2>${S.me.email ? `<p class="lead">You sign in with <b>${esc(S.me.email)}</b>. On another phone or computer, open ${esc(base().replace('https://', ''))} and use the same email.</p>` : `<p class="lead">You came in with a personal link.${S.mail || DEMO ? ' Add your email, then you can sign in anywhere.' : ' It also works on your other phone or computer. Keep it to yourself.'}</p><button class="btn block" id="own" style="margin-bottom:0.8rem">${icon('link')} My own link</button>`}
    ${S.mail || DEMO ? `<button class="menuitem" id="ch">${icon('edit')} <span class="grow">${S.me.email ? 'Change my email' : 'Add my email'}</span></button>` : ''}<button class="menuitem" id="out">${icon('phone')} <span class="grow">Sign out on this device</span></button><button class="menuitem danger" id="all">${icon('lock')} <span>Sign out all my other devices<span class="muted" style="display:block">If a phone is lost. Your calendar link for Outlook changes too.</span></span></button>`, el => {
    $('#own', el)?.addEventListener('click', async () => { const { key } = await api('GET', '/me/key'); share('Your own link', 'Open this on your other phone or computer. Keep it to yourself.', `${base()}#me=${key}`); });
    if ($('#ch', el)) $('#ch', el).onclick = () => sheet(`<h2>Your email</h2><label for="y-e">New email</label><input id="y-e" type="email" autocapitalize="off" autocomplete="email" maxlength="120"><div id="y-c" hidden><label for="y-k">Code from the mail</label><input id="y-k" class="codebox" inputmode="numeric" autocomplete="one-time-code" maxlength="7"></div><div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn ember" id="ok">Send code</button></div>`, (e2, close) => {
      let sent = null; $('#ok', e2).onclick = async () => {
        try { if (!sent) { const to = $('#y-e', e2).value.trim(); await api('POST', '/me/email', { email: to }); sent = to; $('#y-e', e2).disabled = true; $('#y-c', e2).hidden = false; $('#y-k', e2).focus(); $('#ok', e2).textContent = 'Save'; return; }
          await api('POST', '/me/email/confirm', { email: sent, code: $('#y-k', e2).value }); } catch (x) { return toast(x.message, true); }
        await refresh({ force: true }); close(); toast('Saved');
      };
    });
    $('#out', el).onclick = async () => { if (await askUser(S.me.email ? 'Sign out here?' : 'Without an email you need your own link to come back. Save it first (My own link).', 'Sign out')) signOut(); };
    $('#all', el).onclick = async () => { if (!(await askUser('Sign out everywhere except here?', 'Sign out'))) return; const x = await api('POST', '/me/renew').catch(e => toast(e.message, true)); if (x?.key) { ls.set(KEY, x.key); await refresh({ force: true }); connect(); toast('Only this device is signed in now'); } };
  });
}
const nameSheet = (title, text, value, save, label = 'Name', type = 'text') => sheet(`<h2>${title}</h2>${text ? `<p class="muted" style="margin-top:0">${text}</p>` : ''}<label for="x-n">${label}</label><input id="x-n" type="${type}" autocapitalize="${type === 'email' ? 'off' : 'on'}" maxlength="${type === 'email' ? 120 : 40}" value="${esc(value)}"><div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn ember" id="ok">Save</button></div>`, (el, close) => { setTimeout(() => $('#x-n', el)?.focus(), 60); $('#ok', el).onclick = () => save($('#x-n', el).value, close); });
function personSheet(id) {
  const p = S.people.find(x => x.id === id), mine = id === S.me.id; if (!p) return settings();
  if (mine) {
    let emoji = p.emoji;
    return sheet(`<h2>You</h2><label for="p-n">Name</label><input id="p-n" maxlength="30" value="${esc(p.name)}"><label>Animal</label><div class="emoji-grid">${[...new Set([p.emoji, ...EMOJIS])].slice(0, 18).map(e => `<button data-e="${e}" class="${e === emoji ? 'on' : ''}" aria-label="Animal ${e}">${e}</button>`).join('')}</div><div class="actions"><button class="btn ghost" data-close>Cancel</button><button class="btn ember" id="ok">Save</button></div>`, (el, close) => {
      $$('[data-e]', el).forEach(b => b.onclick = () => { emoji = b.dataset.e; dirty = true; $$('[data-e]', el).forEach(x => x.classList.toggle('on', x === b)); }); $('#ok', el).onclick = async () => { await act(() => api('PATCH', '/me', { name: $('#p-n', el).value, emoji }), 'Saved'); close(); };
    });
  }
  sheet(`<h2>${p.emoji} ${esc(p.name)}</h2>${p.email ? `<p class="muted" style="margin-top:0">${esc(p.email)}${p.joined ? '' : ', invited'}</p>` : ''}${toggle('adm', p.admin, 'Family admin', 'Can invite and remove people and manage the family’s lists')}
    <div style="height:0.6rem"></div>${!S.mail && !DEMO ? '' : p.email ? (p.joined ? '' : `<button class="menuitem" id="ml">${icon('refresh')} <span>Send the invitation again</span></button>`) : `<button class="menuitem" id="ml">${icon('edit')} <span>Add an email<span class="muted" style="display:block">To sign in with a code</span></span></button>`}<button class="menuitem" id="lnk">${icon('link')} <span>Make a personal link<span class="muted" style="display:block">Signs in without email, for children. ${p.joined ? 'Signs out their other devices.' : ''}</span></span></button><button class="menuitem danger" id="rm">${icon('trash')} Remove from the family</button>`, el => {
    $('#adm', el).onclick = () => act(() => api('PATCH', `/people/${id}`, { admin: !p.admin })).then(() => personSheet(id), () => {});
    $('#ml', el)?.addEventListener('click', async () => {
      if (p.email) return act(() => api('POST', `/people/${id}/mail`)).then(x => mailed(x, p.email), () => {});
      nameSheet(`Email of ${esc(p.name)}`, 'They get a mail that explains how to sign in.', '', async (v, close) => { const x = await act(() => api('POST', `/people/${id}/mail`, { email: v })); close(); mailed(x, v.trim()); }, 'Email', 'email');
    });
    $('#lnk', el).onclick = async () => { if (p.joined && !(await askUser(`${p.name} is signed out on their devices. Make a new link?`, 'New link'))) return; const r = await act(() => api('POST', `/people/${id}/link`)).catch(() => null); if (r) personalLink(p.name, r.key); };
    $('#rm', el).onclick = async () => { if (await askUser(`Remove ${p.name}? Their private lists are deleted, the family’s stay.`, 'Remove')) await act(() => api('DELETE', `/people/${id}`), `${p.name} removed`).then(settings, () => {}); };
  });
}
const SHOW = [['busy', 'The family only sees “Busy”'], ['all', 'The family sees everything'], ['me', 'Only I see it']];
function calendars() {
  const mine = S.calendars.filter(c => c.by === S.me.id);
  sheet(`<h2>Calendars</h2>
    ${mine.map(c => `<div class="card"><div class="row"><span class="kind-badge shop">${icon('sync')}</span><span class="grow"><b>${esc(c.name)}</b><span class="muted" style="display:block">${c.error ? `<span class="late">${esc(c.error)}</span>` : `${c.events.length} entries${c.checked ? `, checked ${new Date(c.checked).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : ''}`}</span></span><button class="icon-btn2" data-cref="${c.id}" aria-label="Check now">${icon('refresh')}</button><button class="icon-btn2" data-crm="${c.id}" aria-label="Disconnect ${esc(c.name)}">${icon('trash')}</button></div><select data-cshow="${c.id}" aria-label="Who sees it" style="margin-top:0.6rem">${opts(SHOW, c.show)}</select></div>`).join('')}
    <div class="section-title">Outlook → here</div>
    <div class="hintbox"><b>Once, on a computer:</b><ol><li>Open Outlook on the web, then Settings → Calendar → Shared calendars.</li><li>Under “Publish a calendar”, pick the calendar and “Can view all details”, then Publish.</li><li>Copy the <b>ICS</b> link and paste it here.</li></ol></div>
    <label for="c-u">ICS link</label><input id="c-u" type="url" placeholder="https://outlook.office365.com/…/calendar.ics" autocomplete="off"><label for="c-n">Name</label><input id="c-n" value="Outlook" maxlength="40"><label for="c-s">Who sees it</label><select id="c-s">${opts(SHOW, 'busy')}</select>
    <button class="btn ember block" id="c-ok" style="margin-top:0.8rem">Connect</button><p class="muted">Google and iCloud calendars work the same way.</p>
    <div class="section-title">Here → Outlook</div><p class="muted" style="margin-top:0">Shows the family calendar and trips inside Outlook: Add calendar → Subscribe from web, and paste this link. Keep it to yourself.</p><button class="btn light block" id="c-out">${icon('link')} My calendar link</button>`, el => {
    $('#c-ok', el).onclick = e => busy(e.currentTarget, 'Reading the calendar…', async () => { const r = await api('POST', '/calendars', { url: $('#c-u', el).value, name: $('#c-n', el).value, show: $('#c-s', el).value }); await refresh({ force: true }); dirty = false; calendars(); toast(`Connected, ${r.count} entries`); });
    $$('[data-cshow]', el).forEach(x => x.onchange = () => act(() => api('PATCH', `/calendars/${x.dataset.cshow}`, { show: x.value }), 'Saved').catch(() => {}));
    $$('[data-cref]', el).forEach(b => b.onclick = () => act(() => api('POST', `/calendars/${b.dataset.cref}/refresh`), 'Up to date').then(calendars, () => {}));
    $$('[data-crm]', el).forEach(b => b.onclick = async () => { if (await askUser('Disconnect this calendar? Nothing changes in Outlook.', 'Disconnect')) await act(() => api('DELETE', `/calendars/${b.dataset.crm}`), 'Disconnected').then(calendars, () => {}); });
    $('#c-out', el).onclick = () => share('Family calendar', 'Link for Outlook, Google or Apple Calendar:', `${base()}/cal/${S.me.feed}.ics`);
  });
}

// ---------- speaking and asking ----------
setupSpeech({ can: () => S?.voice || {}, post: async (path, body, type) => { const res = await fetch(`/home${path}`, { method: 'POST', headers: { 'Content-Type': type, 'x-key': ls.get(KEY) || '' }, body, signal: AbortSignal.timeout(20000) }); if (!res.ok) throw new Error(`Error ${res.status}`); return res; } });
const speak = t => talk(t).then(ok => { if (!ok) toast('Read aloud is not available on this phone', true); });
let rec = null, micBlocked = false;
function dictate(input, btn) {
  if (rec) return rec.stop();
  if (!canListen()) { input.focus(); return toast('Tap the mic on your keyboard to talk'); }
  const before = input.value ? `${input.value.trim()} ` : ''; btn.classList.add('live');
  rec = listen({ onText: t => { input.value = before + t; }, onLevel: () => {}, onWait: () => {}, onEnd: ({ error }) => { rec = null; btn.classList.remove('live'); if (error === 'blocked') { micBlocked = true; toast('Microphone blocked: use the mic on your keyboard', true); } else if (error === 'failed') toast('That didn’t work, please try again', true); } });
}
const list = a => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`;
/** One day in words. The app itself says it, never the AI. */
function dayWords(d) {
  const ev = onDay(allEvents(), d).map(({ e }) => `${e.from ? `${e.from}: ` : ''}${e.title}${e.who?.length ? ` for ${list(e.who.map(x => person(x)?.name))}` : ''}`), jobs = dueOn(d, d === todayIso()).map(x => x.i.text), ms = mealsOn(d).map(m => `${m.title} for ${m.slot}`);
  return `${dayName(d, true)}. ${ev.length ? `${ev.join('. ')}.` : 'Nothing in the calendar.'}${jobs.length ? ` To do: ${list(jobs)}.` : ''}${ms.length ? ` To eat: ${list(ms)}.` : ''}`;
}
function answer(a) {
  const d = a.date || todayIso();
  if (a.what === 'day') return dayWords(d);
  if (a.what === 'week') return Array.from({ length: 7 }, (_, i) => addDays(d, i)).filter(x => onDay(allEvents(), x).length || dueOn(x).length || mealsOn(x).length).map(dayWords).join(' ') || 'Nothing is planned for the next seven days.';
  if (a.what === 'meals') return Array.from({ length: 7 }, (_, i) => addDays(d, i)).flatMap(x => mealsOn(x).map(m => `${dayName(x)}: ${m.title}.`)).join(' ') || 'No meals are planned yet.';
  if (a.what === 'todos') { const t = S.lists.filter(l => l.type === 'todo').flatMap(l => l.items.filter(i => !i.done)); return t.length ? `To do: ${list(t.slice(0, 12).map(i => i.text))}${t.length > 12 ? `, and ${t.length - 12} more` : ''}.` : 'Nothing left to do.'; }
  const l = S.lists.find(x => x.id === a.list_id), it = l.items.filter(i => !i.done); return it.length ? `${l.name}: ${list(it.slice(0, 20).map(i => i.text))}${it.length > 20 ? `, and ${it.length - 20} more` : ''}.` : `${l.name} is empty.`;
}
function describe(a) {
  const ev = S.events.find(e => e.id === a.event_id), meal = S.meals.find(m => m.id === a.meal_id), time = x => (x.from ? `, ${x.from}${x.to ? ` – ${x.to}` : ''}` : ''), of = S.lists.find(l => l.items.some(i => i.id === a.item_id)), it = of?.items.find(i => i.id === a.item_id), info = (...x) => x.filter(Boolean).join(', ');
  const several = w => (w?.length > 1 ? list(w.map(x => person(x).name)) : ''), rep = r => r && REPEATS.find(x => x[0] === r)[1].toLowerCase();
  switch (a.type) {
    case 'add_items': { const l = S.lists.find(x => x.id === a.list_id); return a.items.map(i => [l.icon, `${i.text}${i.qty ? ` (${i.qty})` : ''}`, info(`On ${l.name}`, i.area, i.due && dayName(i.due), a.items.length > 1 && i.who && person(i.who).name)]); }
    case 'tick': return [['check', it.text, `Done on ${of.name}`]];
    case 'untick': return [['x', it.text, `Not done yet, back on ${of.name}`]];
    case 'delete_item': return [['trash', it.text, `Delete from ${of.name}`]];
    case 'edit_item': return [['edit', it.text, info(a.text && `Now “${a.text}”`, a.qty, a.area, a.due && dayName(a.due))]];
    case 'clear_done': return [['trash', S.lists.find(l => l.id === a.list_id).name, 'Clear what is done']];
    case 'add_list': return [['list', a.name, info(a.kind === 'todo' ? 'New to-do list' : 'New shopping list', a.see === 'me' && 'only you see it')]];
    case 'add_event': return [['plan', a.title, info(`${a.date && a.end ? dayName(a.date, true) : ''}${a.end ? ` – ${fmt(a.end)}` : ''}${time(a)}`, several(a.who), rep(a.repeat), a.place, a.see === 'me' && 'only you see it')]];
    case 'edit_event': return [['edit', ev.title, info(a.title && `Now “${a.title}”`, (a.date || a.from) && `${dayName(a.date || ev.date, true)}${time(a.from ? a : ev)}`, several(a.who), rep(a.repeat), a.place)]];
    case 'delete_event': return [['trash', ev.title, a.date ? `Only on ${fmt(a.date)}` : `Delete${ev.repeat ? ' all of them' : ` it on ${dayName(ev.date)}`}`]];
    case 'add_meal': return [['cook', a.title, info('Meal', a.people && `for ${a.people}`, a.ingredients && 'ingredients on the groceries')]];
    case 'edit_meal': return [['cook', meal.title, info(a.title && `Now “${a.title}”`, a.date && dayName(a.date, true), a.slot, a.people && `for ${a.people}`, a.add && `Add ${a.add.map(x => x.item).join(', ')}`)]];
    case 'delete_meal': return [['trash', meal.title, `Remove it on ${dayName(meal.date)}`]];
    case 'add_trip': return [['travel', a.name, info('New trip', a.from && `${fmt(a.from)}${a.to ? ` – ${fmt(a.to)}` : ''}`)]];
  }
  return [];
}
/** The person in a change, to correct before accepting. -> { label, get, set } */
const whoIn = a => {
  if ((a.type === 'add_event' || a.type === 'edit_event') && a.who && a.who.length < 2 && (a.who.length || a.unsure)) return { label: 'For', none: 'Everyone', get: () => a.who[0], set: v => { a.who = v ? [v] : []; } };
  if (a.type === 'add_items' && a.items.length === 1 && (a.items[0].who || a.unsure)) return { label: 'Who', none: 'Anyone', get: () => a.items[0].who, set: v => { a.items[0].who = v; } };
  if (a.type === 'edit_item' && 'who' in a) return { label: 'Who', none: 'Anyone', get: () => a.who, set: v => { a.who = v; } };
  if (/_meal$/.test(a.type) && 'cook' in a) return { label: 'Cooks', none: 'Not decided', get: () => a.cook, set: v => { a.cook = v; } };
  return null;
};
const ingredients = (dish, people, listed = []) => api('POST', '/ai/ingredients', { dish, people, listed, lang: (navigator.language || 'en').slice(0, 2) }).then(r => r.needs);
async function run(a) {
  const { type, unsure, event_id, item_id, meal_id, ...b } = a;
  switch (type) {
    case 'add_items': return api('POST', `/lists/${a.list_id}/items`, { items: a.items });
    case 'tick': case 'untick': return api('PATCH', `/items/${item_id}`, { done: type === 'tick' });
    case 'edit_item': return api('PATCH', `/items/${item_id}`, b);
    case 'delete_item': return api('DELETE', `/items/${item_id}`);
    case 'clear_done': return api('POST', `/lists/${a.list_id}/clear`);
    case 'add_list': return api('POST', '/lists', { name: a.name, type: a.kind, see: a.see });
    case 'add_event': return api('POST', '/events', b);
    case 'edit_event': return api('PATCH', `/events/${event_id}`, b);
    case 'delete_event': return a.date ? api('POST', `/events/${event_id}/skip`, { date: a.date }) : api('DELETE', `/events/${event_id}`);
    case 'add_meal': {
      const people = b.people || S.people.length, needs = a.ingredients ? await ingredients(a.title, people) : [];
      return api('POST', '/meals', { ...b, people, needs: needs.map(n => ({ ...n, auto: true })), filled: needs.length ? { title: a.title, people } : null });
    }
    case 'edit_meal': {
      const { add = [], ...change } = b, m = S.meals.find(x => x.id === meal_id), title = change.title || m.title, people = change.people || m.people || S.people.length;
      const made = m.filled || (m.needs.length ? { title: m.title, people: m.people || S.people.length } : null), newDish = !!made && foodKey(made.title) !== foodKey(title);
      let needs = [...m.needs, ...add.filter(x => !m.needs.some(n => foodKey(n.item) === foodKey(x.item)))], filled = made;
      // another dish or another number of people: the list follows, if there was one
      if (made && (newDish || made.people !== people)) await ingredients(title, people, needs.map(n => n.item)).then(fresh => { if (fresh.length) { needs = mergeNeeds(needs, fresh, newDish); filled = { title, people }; } }, () => toast('The ingredients could not be updated', true));
      return api('PATCH', `/meals/${meal_id}`, { ...change, needs, filled });
    }
    case 'delete_meal': return api('DELETE', `/meals/${meal_id}`);
    case 'add_trip': return api('POST', '/trips', b);
  }
}
/** The day somebody is looking at: today, the one tapped last if it is still on the screen, or none. */
const weekShown = () => (ui.tab === 'meals' ? ui.week : ui.tab === 'calendar' && (isEasy() || ui.view === 'week') ? monday(ui.day) : null);
function dayOpen() {
  if (ui.tab === 'today') return todayIso();
  if (ui.tab === 'calendar' && !weekShown()) return ui.day;
  const w = weekShown(); return w && ui.picked >= w && ui.picked <= addDays(w, 6) ? ui.picked : null;
}
/** When a new meal or appointment is, to change before accepting. */
const whenIn = a => a.type === 'add_meal' || (a.type === 'add_event' && !a.end);
function dayOpts(sel) {
  const from = weekShown() || todayIso(), days = Array.from({ length: 14 }, (_, i) => addDays(from, i)); if (sel && !days.includes(sel)) { days.push(sel); days.sort(); }
  return opts([...(sel ? [] : [['', 'Which day?']]), ...days.map(d => [d, fmt(d, { weekday: 'short', day: 'numeric', month: 'short' })])], sel);
}
/** The + of the whole app: pick what it is, or just say or type it, see what was understood, accept. */
function ask(given = '', open = dayOpen()) {
  const day = open || (weekShown() > todayIso() ? weekShown() : todayIso()), onList = ui.tab === 'lists' && S.lists.find(l => l.id === ui.list);
  sheet(`<h2>Add${open ? ` <small class="muted">${dayName(open, true)}</small>` : onList ? ` <small class="muted">${esc(onList.name)}</small>` : ''}</h2><div class="addgrid" id="kinds">${[['cal', 'plan', 'Appointment'], ['shop', 'cart', 'To buy'], ['meal', 'food', 'Meal'], ['todo', 'check', 'To do']].map(([a, ic, l]) => `<button class="a-${a}" data-kind="${a}"><span class="badge">${icon(ic)}</span>${l}</button>`).join('')}</div><div class="askv"><button class="askmic" id="mic" aria-label="Talk">${icon('mic')}</button><p class="askstate" id="st" aria-live="polite"></p>
    <form id="fm" class="row" hidden><textarea id="tx" rows="1" maxlength="300" aria-label="What was heard" enterkeyhint="go"></textarea><button class="btn ember" id="go" aria-label="Send" hidden>${icon('right')}</button></form><div id="v-out" aria-live="polite"></div></div>`, (el, close) => {
    const out = $('#v-out', el), state = $('#st', el), form = $('#fm', el), input = $('#tx', el), mic = $('#mic', el), send = $('#go', el); let turn = 0;
    const kinds = $('#kinds', el); $$('[data-kind]', el).forEach(b => b.onclick = () => { if (rec) { rec.cancel(); rec = null; } ({ cal: () => eventSheet({ date: day }), meal: () => mealSheet({ date: day }), shop: () => quickItem('shop'), todo: () => quickItem('todo') })[b.dataset.kind](); });
    const show = (t, typing = false) => { form.hidden = false; input.value = t; input.style.height = 'auto'; input.style.height = `${input.scrollHeight + 4}px`; send.hidden = !typing; if (typing) input.focus(); };
    const type = why => { state.textContent = why; show(input.value, true); };
    const start = () => {
      if (rec) return rec.stop();
      turn++; out.innerHTML = ''; if (!isEasy()) kinds.hidden = true; form.hidden = true; input.value = '';
      if (!canListen() || micBlocked) return type('Type what you want to add or change');
      mic.classList.add('live'); state.innerHTML = 'Listening…<br><button type="button" class="linkbtn">Type instead</button>';
      $('button', state).onclick = () => { turn++; rec?.cancel(); rec = null; mic.classList.remove('live'); type(''); };
      rec = listen({ once: true, onText: t => show(t), onLevel: v => mic.style.setProperty('--lv', v), onWait: () => { mic.classList.remove('live'); state.innerHTML = '<span class="spinner"></span>'; },
        onEnd: ({ text, error }) => { rec = null; mic.classList.remove('live'); if (!el.isConnected) return; if (text) return handle(text); if (error === 'blocked') { micBlocked = true; return type('Microphone is blocked. Type it instead'); } if (error === 'none') state.textContent = 'I didn’t hear anything. Tap to try again'; else type('The microphone didn’t work. Tap it again, or type'); } });
    };
    const handle = async text => {
      const mine = ++turn; kinds.hidden = true; show(text); out.innerHTML = ''; state.innerHTML = '<span class="spinner"></span>'; let r;
      try { r = S.ai ? await api('POST', '/ai/command', { text, today: todayIso(), tab: ui.tab, day: open, week: weekShown(), list: ui.tab === 'lists' ? ui.list : null }) : { actions: [], no: 'This needs AI on the server.' }; } catch (e) { r = { actions: [], no: e.message }; }
      if (mine !== turn || !el.isConnected) return;
      state.textContent = '';
      const trip = r.actions.find(a => a.type === 'trip'); if (trip) { state.innerHTML = `<span class="spinner"></span> Opening ${esc(S.trips.find(t => t.id === trip.trip_id).name)}…`; await openTrip(trip.trip_id, text); if (DEMO) close(); return; }
      const read = r.actions.find(a => a.type === 'read'), jump = r.actions.find(a => a.type === 'show'), changes = r.actions.filter(a => !['read', 'show'].includes(a.type));
      if (read) { const t = answer(read); out.innerHTML = `<p class="say">${esc(t)}</p>`; return speak(t); }
      if (jump && !changes.length) { close(); return go(jump.tab, { ...(jump.list_id && { list: jump.list_id }), ...(jump.date && { day: jump.date, month: monthStart(jump.date), week: monday(jump.date) }) }); }
      const blank = changes.find(a => a.type === 'new_meal'); if (blank && changes.length === 1) return mealSheet({ date: blank.date || day, slot: blank.slot }); // which dish was not said
      if (blank) changes.splice(changes.indexOf(blank), 1);
      if (!changes.length) { out.innerHTML = `<p class="say">${esc(r.no || 'I didn’t understand that. Could you say it a bit differently?')}</p>`; if (isEasy()) speak(r.no); return; }
      out.innerHTML = `<ul class="changes">${changes.map((c, k) => describe(c).map(([ic, a, b], n, all) => { const w = n === all.length - 1 && whoIn(c); return `<li>${icon(ic)}<span class="grow"><b>${esc(a)}</b><small>${esc(b)}</small>${n === 0 && c.unsure ? `<small class="unsure">I don’t know “${esc(c.unsure.join('”, “'))}”</small>` : ''}${w ? `<label class="whosel">${w.label} <select data-who="${k}">${opts([['', w.none], ...S.people.map(p => [p.id, `${p.emoji} ${p.name}`])], w.get())}</select></label>` : ''}${n === 0 && whenIn(c) ? `<span class="whosel"><select data-when="${k}" aria-label="Day">${dayOpts(c.date)}</select>${c.slot ? `<select data-part="${k}" aria-label="Lunch or dinner">${opts([['lunch', 'Lunch'], ['dinner', 'Dinner']], c.slot)}</select>` : ''}</span>` : ''}</span></li>`; }).join('')).join('')}</ul><button class="btn ember block accept" id="ok">${icon('check')} Accept</button>`;
      if (isEasy()) speak(`${list(changes.flatMap(c => { const w = whoIn(c); return describe(c).map(([, a, b]) => `${a}, ${b}${w ? `, ${w.label} ${person(w.get())?.name || w.none}` : ''}`); }))}. ${changes.some(a => whenIn(a) && !a.date) ? 'Which day?' : 'Accept?'}`);
      const ready = () => { $('#ok', out).disabled = changes.some(a => whenIn(a) && !a.date); }; ready();
      $$('[data-when]', out).forEach(x => x.onchange = () => { changes[x.dataset.when].date = x.value || null; ready(); }); $$('[data-part]', out).forEach(x => x.onchange = () => { changes[x.dataset.part].slot = x.value; });
      $$('[data-who]', out).forEach(x => x.onchange = () => whoIn(changes[x.dataset.who]).set(x.value || null));
      $('#ok', out).onclick = async e => { e.currentTarget.disabled = true; if (changes.some(a => a.ingredients)) state.innerHTML = '<span class="spinner"></span> Finding the ingredients…'; hush(); let n = 0; for (const a of changes) await run(a).then(() => { n++; }, x => toast(x.message, true)); await refresh({ force: true }); if (n === changes.length) { close(); const w = changes.length === 1 && whenIn(changes[0]) && changes[0]; toast(w ? `${w.title}: ${dayName(w.date, true)}` : 'Done'); } else state.textContent = `${n} of ${changes.length} done`; };
    };
    mic.onclick = start; input.oninput = () => { send.hidden = false; }; input.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (input.value.trim()) handle(input.value.trim()); } }; form.onsubmit = e => { e.preventDefault(); if (input.value.trim()) handle(input.value.trim()); };
    if (S.voice?.hear) api('POST', '/ai/warm').catch(() => {});
    if (given) return handle(given);
    if (isEasy()) return start(); // talk straight away
    state.innerHTML = 'or say it: “Dentist Tuesday at 3”'; form.hidden = false; input.placeholder = 'or type it';
  });
}

// ---------- taps ----------
$('#app').addEventListener('click', e => {
  const t = e.target.closest('button'); if (!t) return;
  const d = t.dataset;
  if (d.tab) return go(d.tab);
  if (d.goday) return go('calendar', { day: d.goday, month: monthStart(d.goday) });
  if (d.day) { ui.day = d.day; ui.month = monthStart(d.day); return render(); }
  if (d.view) { ui.view = d.view; ls.set('cal-view', d.view); return render(); }
  if (d.month) return toMonth(Number(d.month));
  if (d.week) { ui.week = addDays(ui.week, Number(d.week)); return render(); }
  if (d.ev) { const x = allEvents().find(y => y.id === d.ev); return x && eventSheet(x, d.on); }
  if (d.newev) { ui.picked = d.newev; render(); return ask('', d.newev); }
  if (d.meal) return mealSheet(S.meals.find(m => m.id === d.meal));
  if (d.newmeal) { ui.picked = d.newmeal; return mealSheet({ date: d.newmeal }); }
  if (d.pick) { ui.picked = d.pick; render(); return ask('', d.pick); }
  if (d.list) return go('lists', { list: d.list });
  if (d.item) { const l = S.lists.find(x => x.items.some(i => i.id === d.item)); return l && itemSheet(l.items.find(i => i.id === d.item), l); }
  if (d.tick) {
    const i = S.lists.flatMap(l => l.items).find(x => x.id === d.tick); if (!i) return;
    const done = !i.done; Object.assign(i, { done, doneBy: done ? S.me.id : null, doneAt: done ? Date.now() : null }); seq++; navigator.vibrate?.(8); render(); // at once, the server follows
    return act(() => api('PATCH', `/items/${i.id}`, { done }), done ? `Done: ${i.text}` : '', done ? () => act(() => api('PATCH', `/items/${i.id}`, { done: false })).catch(() => {}) : null).catch(() => refresh({ force: true }));
  }
  if (d.trip) return openTrip(d.trip);
  if (d.inviteTrip) { const x = S.trips.find(y => y.id === d.inviteTrip); return share(`Trip: ${x.name}`, `Come along: ${x.name}. Open the link and your whole family is on the trip.`, `${base()}#trip=${x.code}`); }
  switch (d.act) {
    case 'settings': return settings();
    case 'add': return ask();
    case 'read': return speak(dayWords(todayIso()));
    case 'to-today': ui.day = todayIso(); ui.month = monthStart(ui.day); return render();
    case 'calendars': return calendars();
    case 'cal-hint': ls.set('cal-hint', '1'); return render();
    case 'new-list': return newList();
    case 'lists': ui.list = null; return render();
    case 'share-list': return shareList(ui.list);
    case 'done': ui.done = !ui.done; return render();
    case 'clear': return act(() => api('POST', `/lists/${ui.list}/clear`), 'Cleared').catch(() => {});
    case 'new-trip': return newTrip();
  }
});
$('#app').addEventListener('submit', e => e.preventDefault());

addEventListener('hashchange', useLink);
addEventListener('online', () => refresh()); addEventListener('offline', () => { online = false; if (!busyNow()) render(); });
let shown = todayIso();
const wake = () => { if (document.hidden) return; const d = todayIso(); if (d !== shown) { if (ui.day === shown) { ui.day = d; ui.month = monthStart(d); } ui.week = monday(d); shown = d; if (!busyNow()) render(); } refresh(); };
document.addEventListener('visibilitychange', wake); setInterval(wake, 60000);
if (!DEMO && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('/service-worker', { scope: '/', updateViaCache: 'none' }).then(reg => document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); })).catch(() => {});
  let first = !navigator.serviceWorker.controller, due = false; const reload = () => { if (due && !busyNow()) location.reload(); };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (first) { first = false; return; } due = true; reload(); }); document.addEventListener('visibilitychange', reload);
}
render(); useLink(); refresh(); connect();
