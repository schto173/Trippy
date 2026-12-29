// Generates public/icons.js from lucide-static (ISC license). Run: node scripts/build-icons.mjs
import fs from 'node:fs';
const names = {
  idea: 'lightbulb', plan: 'calendar-days', bring: 'backpack', map: 'map', settings: 'settings',
  hike: 'mountain-snow', food: 'utensils', cook: 'chef-hat', rest: 'sofa', culture: 'landmark', travel: 'car',
  sun: 'sunrise', day: 'sun', cloud: 'cloud', rain: 'cloud-rain', swap: 'arrow-left-right', coffee: 'coffee', sandwich: 'sandwich', soup: 'soup', moon: 'moon', snow: 'snowflake',
  up: 'thumbs-up', down: 'thumbs-down', star: 'star', more: 'ellipsis', add: 'plus', check: 'check',
  pin: 'map-pin', nav: 'navigation', link: 'link', clock: 'clock', euro: 'euro', dog: 'dog', nodog: 'ban', home: 'house',
  left: 'chevron-left', right: 'chevron-right', mic: 'mic', speak: 'volume-2', sparkle: 'sparkles', edit: 'pencil',
  users: 'users', hand: 'hand', cart: 'shopping-cart', camera: 'camera', care: 'spray-can', camper: 'caravan', hammer: 'hammer', gift: 'gift', school: 'graduation-cap', lock: 'lock', share: 'share-2', repeat: 'repeat', sync: 'calendar-sync', userplus: 'user-plus', refresh: 'refresh-cw', phone: 'smartphone', receipt: 'receipt-euro', image: 'image', trash: 'trash-2', archive: 'archive', locate: 'locate-fixed',
  eye: 'eye', 'down-small': 'chevron-down', 'up-small': 'chevron-up', install: 'smartphone', checkin: 'log-in', checkout: 'log-out', fit: 'maximize', x: 'x', list: 'list-checks', crown: 'crown',
};
const out = {};
for (const [k, file] of Object.entries(names)) {
  const svg = fs.readFileSync(new URL(`../node_modules/lucide-static/icons/${file}.svg`, import.meta.url), 'utf8');
  out[k] = svg.replace(/<!--[\s\S]*?-->/g, '').match(/<svg[^>]*>([\s\S]*)<\/svg>/)[1].replace(/\s+/g, ' ').trim();
}
fs.writeFileSync(new URL('../public/icons.js', import.meta.url),
  `// Generated from lucide-static (ISC). Do not edit; run scripts/build-icons.mjs\nexport const ICONS = ${JSON.stringify(out, null, 0)};\n` +
  `export const icon = (name, cls = '') => \`<svg class="ic \${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">\${ICONS[name] || ''}</svg>\`;\n`);
console.log('icons', Object.keys(out).length);
