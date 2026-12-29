// Other calendars in (Outlook, Google, iCloud by their ICS link), our calendar out (as such a link).
import ICAL from 'ical.js';
import { addDays, occurrences } from './public/cal.js';
import { calendarUrl } from './family.js';

const MAX = 8_000_000;
const pad = n => String(n).padStart(2, '0');
/** A moment as the family's wall clock. */
export function wall(ms, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(ms).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}
/** The family's wall clock as a moment. */
export function moment(date, time, tz) {
  const want = Date.parse(`${date}T${time}:00Z`);
  let ms = want;
  for (let i = 0; i < 2; i++) { const w = wall(ms, tz); ms += want - Date.parse(`${w.date}T${w.time}:00Z`); }
  return ms;
}

/** ICS text -> events between two days, repeats worked out, in the family's time. */
export function readIcs(text, { from, to, tz }) {
  let root;
  try { root = new ICAL.Component(ICAL.parse(text)); } catch { throw new Error('This link does not lead to a calendar'); }
  if (root.name !== 'vcalendar') throw new Error('This link does not lead to a calendar');
  const zones = new Map();
  for (const z of root.getAllSubcomponents('vtimezone')) { const zone = new ICAL.Timezone(z); zones.set(zone.tzid, zone); }
  const at = t => {
    if (t.isDate) return { date: `${t.year}-${pad(t.month)}-${pad(t.day)}`, time: null };
    const plain = { date: `${t.year}-${pad(t.month)}-${pad(t.day)}`, time: `${pad(t.hour)}:${pad(t.minute)}` };
    if (t.zone === ICAL.Timezone.utcTimezone || t.zone?.tzid === 'UTC') return wall(t.toUnixTime() * 1000, tz);
    if (t.zone && t.zone !== ICAL.Timezone.localTimezone && zones.has(t.zone.tzid)) return wall(t.toUnixTime() * 1000, tz);
    if (t.timezone && t.timezone !== 'Z') { try { return wall(moment(plain.date, plain.time, t.timezone), tz); } catch { /* unknown name: as written */ } }
    return plain;
  };
  const main = [], changed = new Map();
  for (const c of root.getAllSubcomponents('vevent')) {
    for (const p of c.getAllProperties()) { const z = zones.get(p.getParameter('tzid')); if (z) for (const v of p.getValues()) if (v instanceof ICAL.Time) v.zone = z; }
    if (c.hasProperty('recurrence-id')) { const uid = c.getFirstPropertyValue('uid'); changed.set(uid, [...(changed.get(uid) || []), c]); } else main.push(c);
  }
  const out = [], limit = addDays(to, 1), early = addDays(from, -1);
  const put = (ev, start, end, k) => {
    if (out.length >= 4000 || /^cancelled$/i.test(ev.component.getFirstPropertyValue('status') || '')) return;
    const a = at(start), b = at(end);
    // the end of an all-day event is the day after; something that ends at midnight ends the day before
    let last = b.date;
    if (last > a.date && (!b.time || b.time === '00:00')) last = addDays(last, -1);
    if (last < from || a.date > to) return;
    out.push({ id: `${out.length}-${k}`, title: String(ev.summary || 'Busy').slice(0, 120), date: a.date, end: last > a.date ? last : null, from: a.time, to: a.time && b.time !== a.time ? b.time : null, place: String(ev.location || '').slice(0, 120) });
  };
  main.slice(0, 5000).forEach((c, k) => {
    try {
      const ev = new ICAL.Event(c, { strictExceptions: false });
      if (!ev.startDate) return;
      (changed.get(ev.uid) || []).forEach(x => ev.relateException(x));
      if (!ev.isRecurring()) return put(ev, ev.startDate, ev.endDate, k);
      const it = ev.iterator();
      for (let n = 0, t; n < 20000 && (t = it.next()); n++) {
        const day = `${t.year}-${pad(t.month)}-${pad(t.day)}`;
        if (day > limit) break;
        if (day < early && addDays(day, Math.ceil(ev.duration.toSeconds() / 86400)) < early) continue;
        const o = ev.getOccurrenceDetails(t); put(o.item, o.startDate, o.endDate, k);
      }
    } catch { /* one broken entry must not hide the others */ }
  });
  return out;
}

/** Loads a calendar link. Redirects are followed only to calendar services. */
export async function fetchIcs(url) {
  for (let hop = 0; hop < 4; hop++) {
    const res = await fetch(calendarUrl(url), { redirect: 'manual', headers: { Accept: 'text/calendar' }, signal: AbortSignal.timeout(20000) }).catch(e => { throw new Error(e.message.startsWith('This works') ? e.message : 'The calendar could not be reached'); });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { url = new URL(res.headers.get('location'), url).href; continue; }
    if (!res.ok) throw new Error([401, 403, 404].includes(res.status) ? 'This calendar link is not public or no longer valid' : `The calendar answered with an error (${res.status})`);
    let size = 0; const parts = [];
    for await (const p of res.body) { size += p.length; if (size > MAX) throw new Error('This calendar is too big'); parts.push(p); }
    return Buffer.concat(parts).toString('utf8');
  }
  throw new Error('The calendar could not be reached');
}

const clean = s => String(s || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
const fold = line => { const out = []; let cur = ''; for (const ch of line) { if (Buffer.byteLength(cur + ch) > 73) { out.push(cur); cur = ` ${ch}`; } else cur += ch; } return [...out, cur].join('\r\n'); };
/** What one person sees, as a calendar link for Outlook and others. Linked calendars are left out, or they would come back double. */
export function writeIcs({ family, events, trips, people }, today) {
  const from = addDays(today, -60), to = addDays(today, 400), L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Trippy//Family//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${clean(family.name)}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
  const compact = d => d.replaceAll('-', ''), stamp = ms => `${new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`, now = stamp(Date.parse(`${today}T00:00:00Z`));
  const add = (uid, title, date, end, a, b, place) => {
    L.push('BEGIN:VEVENT', `UID:${uid}@trippy`, `DTSTAMP:${now}`, `SUMMARY:${clean(title)}`);
    if (a) { const s = moment(date, a, family.tz), e = b ? moment(end || date, b, family.tz) : s + 3600000; L.push(`DTSTART:${stamp(s)}`, `DTEND:${stamp(Math.max(e, s))}`); }
    else L.push(`DTSTART;VALUE=DATE:${compact(date)}`, `DTEND;VALUE=DATE:${compact(addDays(end || date, 1))}`, 'TRANSP:TRANSPARENT');
    if (place) L.push(`LOCATION:${clean(place)}`);
    L.push('END:VEVENT');
  };
  const name = id => people.find(p => p.id === id)?.name;
  for (const e of events) for (const d of occurrences(e, from, to)) {
    const len = e.end ? Math.round((Date.parse(e.end) - Date.parse(e.date)) / 86400000) : 0;
    add(`${e.id}-${compact(d)}`, e.who.length ? `${e.title} (${e.who.map(name).filter(Boolean).join(', ')})` : e.title, d, len ? addDays(d, len) : null, e.from, e.to, e.place);
  }
  for (const t of trips) if (t.from) add(`trip-${t.id}`, t.name, t.from, t.to, null, null, '');
  return `${[...L, 'END:VCALENDAR'].map(fold).join('\r\n')}\r\n`;
}
