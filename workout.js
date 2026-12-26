import { IDEA_KINDS, KIND_HELP } from './public/kinds.js';
import { glmJson, tidyDetails, cleanNeeds, tripContext, groupSize, aiEnabled, sortSlots } from './ai.js';
import { tryLocate } from './locate.js';
import { groundRecipe } from './recipes.js';
import { isCoords } from './public/places.js';

/** Turns a bare plan entry ("Swimming pool") into something with details and, if it names one, a place. */
export async function workOut({ idea, item, stay, ctx, stays = [], people = 4 }) {
  const ai = await glmJson(`You help a group with their trip:
${ctx}
They typed an entry straight into their day plan. Work it out so it is useful on the day. Reply with JSON only:
{"generic": true if there is nothing helpful to add (e.g. "Chill", "Pack bags", "Breakfast at the house"), else false,
"kind":"activity|culture|home|restaurant|food (${KIND_HELP}; food only if the entry says that they cook or make it)",
"description":"one helpful sentence, or null",
"details":"3-5 short practical lines separated by \\n (what to expect, best time, tickets, getting there; nothing obvious like clothes, water, phones or leashes); null if generic or food",
"place":"only if the entry names or clearly means ONE specific place: its name as typed into Google Maps, with town. Otherwise null: never guess a business",
"dish":"for food: common English name of the dish, or null if no particular dish",
"duration":"or null","cost":"or null"}`,
  `Entry: ${item.title}${item.note ? `\nNote: ${item.note}` : ''}\nWhen: ${item.date}, ${item.slot}${item.kind ? ` (${item.kind})` : ''}\nStaying at: ${stay ? `${stay.name}${stay.address ? `, ${stay.address}` : ''}` : 'unknown'}`);
  const out = { kind: IDEA_KINDS.includes(ai.kind) ? ai.kind : idea.kind };
  if (!ai.generic) {
    for (const k of ['description', 'duration', 'cost']) if (ai[k]) out[k] = String(ai[k]).slice(0, 300);
    if (ai.details) out.details = tidyDetails(ai.details);
  }
  if (ai.place && !isCoords(ai.place) && !idea.place && !idea.maps_url && out.kind !== 'food') {
    const g = await tryLocate({ place: ai.place }, stays);
    // a town-only hit is fine for "Drive to Hinterzarten", too vague for a business
    if (g && (!g.approx || item.kind === 'travel')) Object.assign(out, { place: String(ai.place).slice(0, 120), lat: g.lat, lng: g.lng });
  }
  if (out.kind === 'food' && ai.dish) {
    const r = await groundRecipe({ title: idea.title, dish: ai.dish, ctx, people });
    if (r.source_url) Object.assign(out, { source_url: r.source_url, details: r.details, needs: cleanNeeds(r.needs), ...(r.duration && { duration: r.duration }) });
  }
  return out;
}

/** Works through plan entries that nobody worked out yet, one at a time. */
export function workOutQueue(db, onChange, work = workOut) {
  const failed = new Map();
  let running = false;
  const key = i => `${i.id} ${i.title}`;
  const next = s => s.ideas.find(i => i.hidden && !i.worked && s.schedule.some(x => x.idea_id === i.id) && !(failed.get(key(i)) > Date.now()));
  return async function run() {
    if (running || (work === workOut && !aiEnabled())) return;
    running = true;
    try {
      for (let s = db.state(), idea = next(s); idea; s = db.state(), idea = next(s)) {
        const item = s.schedule.find(x => x.idea_id === idea.id);
        const ctx = tripContext(s);
        const stay = s.stays.find(x => item.date >= x.start_date && item.date < x.end_date) || s.stays.find(x => x.end_date === item.date);
        try {
          const found = await work({ idea, item, stay, ctx, stays: s.stays, people: groupSize(ctx) });
          db.setWorked(idea.id, idea.title, found);
          onChange();
        } catch (e) {
          failed.set(key(idea), Date.now() + 10 * 60_000);
          console.warn(`not worked out "${idea.title}":`, e.message);
        }
      }
    } finally { running = false; }
  };
}

/** Sorts ideas into parts of the day, 20 at a time, if nobody did yet. Until then the app guesses (kinds.js). */
export function slotQueue(db, onChange, sort = sortSlots) {
  let running = false, pause = 0;
  return async function run() {
    if (running || Date.now() < pause || (sort === sortSlots && !aiEnabled())) return;
    running = true;
    const asked = new Set();
    try {
      for (;;) {
        const todo = db.state().ideas.filter(i => !i.slots && !i.hidden && !i.archived && !asked.has(i.id)).slice(0, 20);
        if (!todo.length) break;
        const found = await sort(todo);
        for (const i of todo) { asked.add(i.id); if (found.has(i.id)) db.setSlots(i.id, found.get(i.id)); }
        if (found.size) onChange();
      }
    } catch (e) { pause = Date.now() + 10 * 60_000; console.warn('ideas not sorted by time of day:', e.message); }
    finally { running = false; }
  };
}
