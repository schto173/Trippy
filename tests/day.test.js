import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayStops, dayRoute, homes, inOrder, numbers, townOf } from '../public/day.js';
import { openDb } from '../db.js';
import { workOutQueue } from '../workout.js';

const A = { id: 1, name: 'Black Forest', lat: 47.9, lng: 8.1, start_date: '2026-12-28', end_date: '2026-12-31' };
const B = { id: 2, name: 'Vosges', lat: 48.07, lng: 6.88, start_date: '2026-12-31', end_date: '2027-01-04' };
const falls = { id: 5, kind: 'activity', title: 'Falls', place: 'Triberg', lat: 48.13, lng: 8.23 };
const x = (id, slot, title, o = {}) => ({ id, date: '2026-12-29', slot, title, kind: 'activity', ...o });
const names = s => s.map(q => `${q.n} ${q.name}${q.assumed ? '?' : ''}`);

test('unsaid places: eating in and chilling at the stay, the rest where we just were', () => {
  const stops = dayStops({ date: '2026-12-29', stays: [A, B], ideas: [falls], schedule: [
    x(6, 'evening', 'Board games', { kind: 'downtime' }), x(1, 'breakfast', 'Breakfast', { kind: 'meal' }), x(2, 'morning', 'Falls', { idea_id: 5 }),
    x(3, 'lunch', 'Picnic', { kind: 'meal' }), x(4, 'afternoon', 'Souvenir shops'), x(5, 'dinner', 'Cook: pasta', { kind: 'meal' })] });
  assert.deepEqual(names(stops), ['1 Black Forest?', '2 Triberg', '3 Triberg?', '4 Triberg?', '5 Black Forest?', '6 Black Forest?']);
  const r = dayRoute(stops);
  assert.deepEqual(r.spots.map(s => numbers(s.stops.map(q => q.n))), ['1, 5, 6', '2–4']);
  assert.deepEqual(r.legs.map(l => [l.from.name, l.to.name]), [['Black Forest', 'Triberg'], ['Triberg', 'Black Forest']]);
});
const auto = (id, date, slot, kind, stay) => ({ id, date, slot, title: kind, kind: 'travel', auto: kind, stay_id: stay.id });
test('moving day: old stay until check-out, on the way, new stay from check-in', () => {
  const date = '2026-12-31', d = o => ({ date, ...o });
  const stops = dayStops({ date, stays: [A, B], ideas: [{ id: 9, title: 'Colmar', lat: 48.08, lng: 7.36 }], schedule: [
    x(1, 'dinner', 'Cook: raclette', d({ kind: 'meal' })), x(2, 'lunch', 'Colmar', d({ idea_id: 9 })), x(3, 'breakfast', 'Breakfast', d({ kind: 'meal' })),
    x(4, 'afternoon', 'Walk around', d()), auto(5, date, 'morning', 'checkout', A), auto(6, date, 'afternoon', 'checkin', B)] });
  assert.deepEqual(names(stops), ['1 Black Forest?', '2 Black Forest', '3 Colmar', '4 Vosges', '5 Vosges?', '6 Vosges?']);
  assert.deepEqual(dayRoute(stops, homes(date, [A, B]).morning).legs.map(l => `${l.from.name}>${l.to.name}`), ['Black Forest>Colmar', 'Colmar>Vosges']);
});
test('first and last day: not at the stay before check-in or after check-out', () => {
  const first = dayStops({ date: '2026-12-28', stays: [A], schedule: [x(1, 'lunch', 'Motorway lunch', { date: '2026-12-28', kind: 'meal' }), auto(2, '2026-12-28', 'afternoon', 'checkin', A)] });
  assert.deepEqual(first.map(s => s.name), [undefined, 'Black Forest']);
  assert.equal(homes('2026-12-28', [A]).morning, null);
  assert.equal(homes('2026-12-31', [A]).evening, null);
});
test('the town is enough', () => {
  const t = address => townOf({ name: 'Cabin', address });
  assert.deepEqual(['Hinterzarten', 'Adlerweg 3, 79856 Hinterzarten, Germany', 'Gérardmer, Vosges, France', '12 Rue du Lac, 88400 Gérardmer', ''].map(t), ['Hinterzarten', 'Hinterzarten', 'Gérardmer', 'Gérardmer', 'Cabin']);
});
test('check-in and check-out always exist and follow the stay', () => {
  const db = openDb(), id = db.addStay({ name: 'Cabin', address: '79856 Hinterzarten', start_date: '2026-12-28', end_date: '2026-12-31' });
  const plan = () => db.state().schedule.map(s => `${s.date} ${s.slot} ${s.title}`);
  assert.deepEqual(plan(), ['2026-12-28 afternoon Check-in: Hinterzarten', '2026-12-31 morning Check-out: Hinterzarten']);
  const [inn] = db.state().schedule;
  assert.throws(() => db.deleteSchedule(inn.id), /always stay/);
  assert.throws(() => db.updateSchedule(inn.id, { date: '2026-12-29' }), /follow the dates/);
  db.updateSchedule(inn.id, { slot: 'evening', note: 'key box' });
  db.updateStay(id, { start_date: '2026-12-29' });
  assert.deepEqual([plan()[0], db.state().schedule[0].note, db.state().ideas.length], ['2026-12-29 evening Check-in: Hinterzarten', 'key box', 0]);
  db.deleteStay(id);
  assert.deepEqual(plan(), []);
});
test('typed entries get a hidden card that follows them', () => {
  const db = openDb(), me = db.join('Ann').id;
  const id = db.addSchedule(me, { date: '2026-12-29', slot: 'dinner', title: 'Cook: Chili', kind: 'meal' });
  const card = () => db.cardOf(id);
  assert.deepEqual([card().title, card().kind, card().hidden, card().archived], ['Chili', 'food', 1, 1]);
  db.setWorked(card().id, 'Chili', { details: 'Stir', needs: [{ item: 'Beans' }] });
  assert.equal(db.state().bring.length, 1);
  db.updateSchedule(id, { slot: 'lunch' });
  assert.equal(card().details, 'Stir');
  db.updateSchedule(id, { title: 'Museum', kind: 'activity' });
  assert.deepEqual([card().title, card().details, card().worked, db.state().bring.length], ['Museum', null, 0, 0]);
  db.deleteSchedule(id);
  assert.deepEqual([db.state().ideas.length, db.state().schedule.length], [0, 0]);
  db.addSchedule(me, { date: '2026-12-29', slot: 'lunch', title: 'No lunch (brunch)' });
  assert.equal(db.state().ideas.length, 0);
});
test('deleting a planned idea keeps its place in the plan', () => {
  const db = openDb(), me = db.join('Ann').id;
  const i = db.addIdea(me, { title: 'Falls', place: 'Triberg', lat: 48, lng: 8 });
  const s = db.addSchedule(me, { date: '2026-12-29', slot: 'morning', title: 'Falls', idea_id: i });
  db.deleteIdea(i);
  assert.deepEqual([db.cardOf(s).place, db.cardOf(s).hidden], ['Triberg', 1]);
});
test('the queue works entries out once and respects a typed place', async () => {
  const db = openDb(), me = db.join('Ann').id;
  const a = db.addSchedule(me, { date: '2026-12-29', slot: 'morning', title: 'Pool' });
  const b = db.addSchedule(me, { date: '2026-12-29', slot: 'evening', title: 'Chill', plain: true });
  db.updateIdea(db.cardOf(a).id, { place: 'My pool', lat: 1, lng: 2 });
  const seen = [];
  const run = workOutQueue(db, () => {}, async ({ idea }) => { seen.push(idea.title); return { details: 'Swim', place: 'Other', lat: 9, lng: 9 }; });
  await run(); await run();
  assert.deepEqual(seen, ['Pool']);
  assert.deepEqual([db.cardOf(a).details, db.cardOf(a).place, db.cardOf(a).lat, db.cardOf(b).details], ['Swim', 'My pool', 1, null]);
});

test('a day with one outing still starts at the stay', () => {
  const r = dayRoute(dayStops({ date: '2026-12-29', stays: [A], ideas: [falls], schedule: [x(1, 'morning', 'Falls', { idea_id: 5 })] }), A);
  assert.deepEqual([r.spots.map(s => numbers(s.stops.map(q => q.n))), r.legs.length], [['', '1'], 1]);
  assert.deepEqual(dayRoute([], A).spots, []);
});

test('dragging: new part of the day and order are kept; check-in stays on its date', () => {
  const db = openDb(), me = db.join('Ann').id;
  db.addStay({ name: 'Cabin', address: 'Hinterzarten', start_date: '2026-12-28', end_date: '2026-12-31' });
  const add = (slot, title) => db.addSchedule(me, { date: '2026-12-28', slot, title });
  const [a, b, c] = [add('morning', 'A'), add('afternoon', 'B'), add('afternoon', 'C')];
  const day = d => inOrder(db.state().schedule.filter(s => s.date === d)).map(s => s.title[0] + s.slot[0]);
  const inn = db.state().schedule.find(s => s.auto === 'checkin').id;
  assert.deepEqual(day('2026-12-28'), ['Am', 'Ca', 'Ba', 'Ca']); // check-in first
  db.moveSchedule(a, { slot: 'afternoon', order: [b, a, inn, c] });
  assert.deepEqual(inOrder(db.state().schedule.filter(s => s.date === '2026-12-28')).map(s => s.id), [b, a, inn, c]);
  db.moveSchedule(a, { date: '2026-12-29', slot: 'morning', order: [a] });
  assert.deepEqual(day('2026-12-29'), ['Am']);
  assert.throws(() => db.moveSchedule(inn, { date: '2026-12-29', slot: 'morning' }), /follow the dates/);
  db.updateSchedule(b, { slot: 'evening' });
  assert.equal(db.state().schedule.find(s => s.id === b).pos, null);
});
