// Recipes: we only link to Chefkoch's own search and recipe pages.
const NOISE = /\b(cook|kochen|cuisiner|night|evening|dinner|lunch|party|abend|soir[ée]e|homemade|easy)\b/gi;

/** "Cook: Raclette night (easy)" -> "Raclette" */
export const dishName = title => {
  const t = String(title || '');
  return t.replace(/\([^)]*\)/g, ' ').replace(NOISE, ' ').replace(/[:/?#%\\]/g, ' ').replace(/\s+/g, ' ').trim() || t.replace(/[/?#%\\]/g, ' ').trim();
};
export const chefkochSearch = dish => `https://www.chefkoch.de/rs/s0/${encodeURIComponent(dishName(dish))}/Rezepte.html`;
export const isChefkoch = url => /^https?:\/\/(www\.|m\.|mobile\.)?chefkoch\.de\//i.test(String(url || ''));
/** The recipe the ingredients come from (source_url), and the group's own link next to it. */
export const siteOf = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return 'website'; } };

/** "Onions" and "onion", "Zwiebeln" and "Zwiebel" are the same thing. */
export const foodKey = name => String(name || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/\([^)]*\)/g, ' ').split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  .map(w => (w.length < 4 ? w : w.replace(/ies$/, 'y').replace(/oes$/, 'o').replace(/([^s])s$/, '$1').replace(/([elr])n$/, '$1'))).join(' ');

/** A new ingredient list laid over the one a meal has: same things get the new amount, never a second line.
 *  Typed by hand stays; what was filled in for another dish goes. */
export function mergeNeeds(rows, fresh, newDish = false) {
  const left = new Map();
  for (const n of fresh) if (!left.has(foodKey(n.item))) left.set(foodKey(n.item), n);
  const out = [];
  for (const r of rows) {
    const k = foodKey(r.item), n = left.get(k);
    if (n) { left.delete(k); out.push({ ...r, qty: r.auto ? n.qty || r.qty : r.qty || n.qty || '' }); }
    else if (!(newDish && r.auto)) out.push(r);
  }
  return [...out, ...[...left.values()].map(n => ({ item: n.item, qty: n.qty || '', auto: true }))];
}

/** What a list of ingredients was worked out for; empty people = the whole group. */
export const filledMark = (title, people) => `${foodKey(title)}|${people || ''}`;
