/** Groups (families): who brings and packs together. Votes stay per person. */
export const itemKey = name => String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');

/** My id first, then everyone in my group. */
export const groupIds = (members, id) => {
  const team = members.find(m => m.id === id)?.team;
  return [id, ...members.filter(m => team != null && m.team === team && m.id !== id).map(m => m.id)];
};

/** Everyone, as the groups and those on their own. */
export const splitGroups = members => {
  const byTeam = new Map();
  for (const m of members) if (m.team != null) byTeam.set(m.team, [...(byTeam.get(m.team) || []), m]);
  return { groups: [...byTeam.values()], singles: members.filter(m => m.team == null) };
};

/** "Each person" items, one line per name however many activities need it. */
export const personalList = (bring, packed) => {
  const byKey = new Map();
  for (const b of bring.filter(x => x.each)) {
    const key = itemKey(b.item);
    const row = byKey.get(key) || { key, item: b.item.trim(), ids: [], ideaIds: [], packedBy: packed.filter(p => p.item === key).map(p => p.member_id) };
    row.ids.push(b.id);
    if (b.idea_id && !row.ideaIds.includes(b.idea_id)) row.ideaIds.push(b.idea_id);
    byKey.set(key, row);
  }
  return [...byKey.values()].sort((x, y) => x.item.localeCompare(y.item));
};
