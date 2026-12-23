// Komoot links. There is no public Komoot API, so we only use share links and the official embed page.
const HOST = /^https?:\/\/(?:www\.)?komoot\.(?:com|de|fr|nl|it|es)\/(?:[a-z]{2}-[a-z]{2}\/)?/i;

/** Finds a Komoot route in any text ("Look at this https://www.komoot.com/tour/1?share_token=x"). */
export function komootRoute(text) {
  for (const raw of String(text || '').match(/https?:\/\/[^\s<>"']+/gi) || []) {
    const url = raw.replace(/[).,!?]+$/, '');
    if (!HOST.test(url)) continue;
    const m = url.replace(HOST, '').match(/^(tour|smarttour|invite-tour|collection|guide)\/(e?\d+)/i);
    if (!m) continue;
    const [, type, id] = m;
    const token = url.match(/[?&]share_token=([\w-]+)/)?.[1];
    // invite links can be opened but not embedded
    const embed = type === 'invite-tour' ? null
      : `https://www.komoot.com/${type}/${id}/embed?profile=1${token ? `&share_token=${token}` : ''}`;
    return { url, embed };
  }
  return null;
}

/** Ideas that look like something you walk. */
export const isHike = i => !!i && i.kind === 'activity'
  && /\b(hik(?:e|es|ing)|walk\w*|trail|loop|snowshoe\w*|wander\w*|spazier\w*|rundweg|rando\w*|balade)\b|wanderung/i.test(`${i.title} ${i.description || ''}`);

/** Komoot's "hiking routes starting around here" page. */
export const komootFind = (lat, lng, name) =>
  `https://www.komoot.com/discover/${encodeURIComponent(String(name || 'Location').split(',')[0].trim())}/@${lat},${lng}/tours?sport=hike`;
