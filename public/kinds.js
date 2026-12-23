// The kinds of ideas, shared by the app and the server.
export const IDEA_KINDS = ['activity', 'culture', 'home', 'restaurant', 'food'];
export const isFood = kind => kind === 'restaurant' || kind === 'food';
/** What an idea becomes in the day plan. */
export const planKind = kind => (isFood(kind) ? 'meal' : kind === 'home' ? 'downtime' : 'activity');
/** For the AI prompts. */
export const KIND_HELP = 'activity = outdoors or active; culture = museum, castle, church, old town, market, concert, show, exhibition; home = something to do together at the accommodation (board games, movie night, puzzle, sauna in the house; place is null, keep details very short); restaurant = eat out; food = cook or make it yourselves';
