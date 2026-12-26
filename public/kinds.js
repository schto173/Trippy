// The kinds of ideas, shared by the app and the server.
export const IDEA_KINDS = ['activity', 'culture', 'home', 'restaurant', 'food'];
export const isFood = kind => kind === 'restaurant' || kind === 'food';
/** What an idea becomes in the day plan. */
export const planKind = kind => (isFood(kind) ? 'meal' : kind === 'home' ? 'downtime' : 'activity');
/** For the AI prompts. */
export const KIND_HELP = 'activity = outdoors or active; culture = museum, castle, church, old town, market, concert, show, exhibition; home = something to do together at the accommodation (board games, movie night, puzzle, sauna in the house; place is null, keep details very short); restaurant = eat out; food = cook or make it yourselves';

/** The parts of a day, in order. */
export const DAY_SLOTS = ['breakfast', 'morning', 'lunch', 'afternoon', 'dinner', 'evening'];
/** For the AI prompts. */
export const SLOT_HELP = `every part of the day in which it really makes sense, one or more of ${DAY_SLOTS.join(', ')}. Think of opening hours, daylight (dark at about 17:00 in winter), the duration and what people normally do: a hike = morning, afternoon; a museum = morning, afternoon; a hut with cake = lunch, afternoon; dinner restaurant = dinner; a hearty dish = lunch, dinner; mulled wine = afternoon, evening; board games or a film = evening; an all-evening event = evening only. breakfast, lunch and dinner are only for eating`;
/** Anything (list, "morning,evening", null) -> list in day order, or null if nothing is known. */
export function cleanSlots(v) {
  const list = Array.isArray(v) ? v : String(v || '').split(',');
  const out = DAY_SLOTS.filter(s => list.some(x => String(x).trim().toLowerCase() === s));
  return out.length ? out : null;
}
/** A good guess until the AI or a person has said it. */
function guessSlots({ kind, title = '', description = '' }) {
  const t = `${title} ${description}`.toLowerCase(), says = re => re.test(t);
  if (/\b(breakfast|brunch|frühstück|pancakes?|porridge)\b/.test(title.toLowerCase())) return ['breakfast'];
  if (says(/glühwein|mulled wine|punch\b|cookies|\bcakes?\b|kuchen/) && isFood(kind)) return ['afternoon', 'evening'];
  if (isFood(kind)) return says(/\b(hike|walk|hut|hütte|café|cafe)\b/) ? ['lunch', 'afternoon'] : ['lunch', 'dinner'];
  if (kind === 'home') return ['afternoon', 'evening'];
  if (says(/firework|concert|theat|night ?walk|torch|evening|by night/)) return ['evening'];
  if (says(/christmas market|weihnachtsmarkt|sauna|\bspa\b|therm|pool\b/)) return ['afternoon', 'evening'];
  return ['morning', 'afternoon'];
}
export const slotsOf = idea => cleanSlots(idea.slots) || guessSlots(idea);
