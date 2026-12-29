// The shopping list and the shared costs. Money is always whole cents.
import { splitGroups } from './group.js';

const EQUIPMENT = /\b(machine|grill|maker|set|pan|pot|board|corkscrew|opener|candles?|lighter|thermos|flasks?|bowls?|glasses|mugs?)\b/i;
const EDIBLE = /\b(water|snacks?|drinks?|wine|beers?|bread|milk|cheese|chocolate|fruit|coffee|tea|juice|food|treats|eggs?|pasta|spaghetti|noodles|rice|avocados?|(sweet)?corn|parmesan|butter|cream|yogh?urt|oil|sauce|salad|meat|ham|bacon|sausages?|chicken|beef|fish|salmon|potatoes|tomato(es)?|onions?|garlic|vegetables|veggies|lemons?|apples?|bananas?|oranges?|flour|sugar|salt|pepper|cereals?|muesli|jam|honey|pizza|baguettes?|croissants?|cake|cookies|biscuits|crisps|chips|nuts|soup|spices|prosecco|champagne|gin|rum|schnapps)\b/i;
/** Things we buy together stand on one list for everybody; the rest somebody brings from home. buy: 1, 0 or empty = guess. */
export const isBuy = b => !b.each && (b.buy == null ? !EQUIPMENT.test(b.item) && (b.category === 'food' || EDIBLE.test(b.item)) : !!b.buy);

/** What everyone paid minus what they used, in cents. A rest of a few cents goes round, so nobody always pays it. */
export function balances(expenses, members) {
  const net = new Map(members.map(m => [m.id, 0]));
  const add = (id, c) => net.set(id, (net.get(id) || 0) + c);
  for (const e of expenses) {
    const who = [...e.shares].sort((a, b) => a - b), n = who.length;
    if (!n) continue;
    add(e.paid_by, e.amount);
    const each = Math.floor(e.amount / n), rest = e.amount - each * n;
    who.forEach((id, k) => add(id, -(each + ((k + (e.id || 0)) % n < rest ? 1 : 0))));
  }
  return net;
}

/** Who pays whom, with as few payments as possible. Groups (families) count as one, inside a group nobody owes anything. */
export function settle(expenses, members) {
  const net = balances(expenses, members), { groups, singles } = splitGroups(members);
  const units = [...groups, ...singles.map(m => [m])].map(g => ({ ids: g.map(m => m.id), left: g.reduce((s, m) => s + net.get(m.id), 0) }));
  const out = [];
  const pay = (from, to, cents) => { out.push({ from: from.ids, to: to.ids, cents }); from.left += cents; to.left -= cents; };
  for (const a of units) { const b = a.left < 0 && units.find(u => u.left === -a.left); if (b) pay(a, b, b.left); } // straight pairs first
  for (;;) {
    const from = units.reduce((a, b) => (b.left < a.left ? b : a)), to = units.reduce((a, b) => (b.left > a.left ? b : a));
    if (from.left >= 0 || to.left <= 0) return out;
    pay(from, to, Math.min(-from.left, to.left));
  }
}

export const euro = c => `${(c / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
/** "43,20", "1.234,50 €", "12" -> cents, or null. */
export function toCents(text) {
  let t = String(text ?? '').replace(/[^\d.,]/g, '');
  const cut = Math.max(t.lastIndexOf(','), t.lastIndexOf('.'));
  if (cut >= 0 && t.length - cut - 1 <= 2) t = `${t.slice(0, cut).replace(/[.,]/g, '')}.${t.slice(cut + 1)}`; else t = t.replace(/[.,]/g, '');
  const c = Math.round(Number(t) * 100);
  return t && c > 0 ? c : null;
}
