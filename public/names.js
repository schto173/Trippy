// Speech recognition writes names the way they sound ("High Knee", "Balasch"). Finds the person who is meant.
const plain = s => String(s ?? '').toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[^a-z]/g, '');
/** Letters that sound alike become the same letter. */
const sound = s => plain(s).replace(/tsch|sch|tch|sh|ch|zs|cz|sz/g, 's').replace(/kn/g, 'n').replace(/ph/g, 'f').replace(/igh/g, 'i').replace(/h/g, '').replace(/ck|[cqg]/g, 'k').replace(/[wb]/g, 'v').replace(/[yj]/g, 'i').replace(/ee|ea|ie|ei|ai/g, 'i').replace(/oo|ou/g, 'u').replace(/[zx]/g, 's').replace(/d/g, 't').replace(/(.)\1+/g, '$1');
const distance = (a, b) => {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; }
  return row[b.length];
};
const alike = (a, b) => (a && b ? 1 - distance(a, b) / Math.max(a.length, b.length) : 0);
const score = (said, name) => {
  const a = sound(said), b = sound(name), short = Math.min(a.length, b.length);
  const start = short >= 3 && (a.startsWith(b) || b.startsWith(a)) ? 0.85 : 0; // "Bala" for Balázs
  return Math.max(alike(a, b), alike(plain(said), plain(name)), start);
};
const ME = new Set(['i', 'me', 'my', 'myself', 'we', 'us', 'ich', 'mir', 'mich', 'wir', 'uns', 'ech', 'mech', 'mir', 'je', 'moi', 'nous', 'user', 'theuser']);

/** A person's id from an id, "#3", "me" or a name as it was heard; null when nobody fits clearly. */
export function whoIs(said, people, me = null) {
  if (said == null || said === '') return null;
  const byId = people.find(p => String(p.id) === String(said).replace(/^#/, '').trim());
  if (byId) return byId.id;
  const p = plain(said); if (!p) return null;
  const same = people.filter(x => plain(x.name) === p); if (same.length === 1) return same[0].id;
  if (me != null && ME.has(p)) return me;
  const best = people.map(x => ({ id: x.id, n: score(said, x.name) })).sort((a, b) => b.n - a.n);
  return best[0]?.n >= 0.6 && best[0].n - (best[1]?.n || 0) >= 0.12 ? best[0].id : null;
}
/** Several people. -> { ids, unsure: names nobody fits } */
export function whoAre(said, people, me = null) {
  const ids = [], unsure = [];
  for (const x of Array.isArray(said) ? said : said == null || said === '' ? [] : [said]) { const id = whoIs(x, people, me); if (id == null) unsure.push(String(x).slice(0, 30)); else if (!ids.includes(id)) ids.push(id); }
  return { ids, unsure };
}
