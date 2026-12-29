// Dates as plain text ("2027-01-05") and wall clock times ("15:30"), the same for everybody in the family.
const pad = n => String(n).padStart(2, '0');
const utc = d => new Date(`${d}T12:00:00Z`);
const iso = x => `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`;
export const isDate = d => /^\d{4}-\d\d-\d\d$/.test(d || '') && iso(utc(d)) === d;
export const isTime = t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t || '');
export const addDays = (d, n) => { const x = utc(d); x.setUTCDate(x.getUTCDate() + n); return iso(x); };
export const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / 86400000);
/** 0 = Monday */
export const weekday = d => (utc(d).getUTCDay() + 6) % 7;
export const monday = d => addDays(d, -weekday(d));
export const monthStart = d => `${d.slice(0, 8)}01`;
/** n months on; the 31st becomes the last day of a shorter month. */
export const addMonths = (d, n) => {
  const [y, m, day] = d.split('-').map(Number), first = new Date(Date.UTC(y, m - 1 + n, 1, 12));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0, 12)).getUTCDate();
  return `${first.getUTCFullYear()}-${pad(first.getUTCMonth() + 1)}-${pad(Math.min(day, last))}`;
};
export const REPEATS = [['', 'Never'], ['week', 'Every week'], ['2weeks', 'Every 2 weeks'], ['month', 'Every month'], ['year', 'Every year']];

/** First days of an event that touch from..to (both included), repeats worked out. */
export function occurrences(e, from, to) {
  const len = Math.max(0, daysBetween(e.date, e.end || e.date)), out = [], skip = new Set(e.skip || []), last = e.until && e.until < to ? e.until : to;
  const add = d => { if (d <= last && addDays(d, len) >= from && !skip.has(d)) out.push(d); };
  if (!e.repeat) { if (e.date <= to && addDays(e.date, len) >= from) out.push(e.date); return out; }
  const step = { week: 7, '2weeks': 14 }[e.repeat];
  if (step) {
    const jump = Math.max(0, Math.floor((daysBetween(e.date, from) - len) / step));
    for (let d = addDays(e.date, jump * step); d <= last; d = addDays(d, step)) add(d);
  } else {
    const n = e.repeat === 'year' ? 12 : 1;
    for (let k = 0, d = e.date; d <= last && k < 3000; k++, d = addMonths(e.date, k * n)) {
      // no 31st in this month, no 29 February this year: that one is left out
      if (d.slice(8) === e.date.slice(8)) add(d);
    }
  }
  return out;
}
/** Everything on one day, all-day things first, then by time. -> [{ e, date (first day) }] */
export function onDay(events, d) {
  return events.flatMap(e => occurrences(e, d, d).map(date => ({ e, date })))
    .sort((a, b) => ((a.e.from && a.date === d) ? a.e.from : '').localeCompare((b.e.from && b.date === d) ? b.e.from : '') || a.e.title.localeCompare(b.e.title));
}
