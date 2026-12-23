import { fetchPage } from './ai.js';

export function isAirbnb(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === 'abnb.me' || /^((www|[a-z]{2})\.)?airbnb\.(com|de|fr|lu|be|ch|at|nl|it|es|ie|ca|co\.uk|com\.au)$/.test(host);
  } catch { return false; }
}

/** Title and note for a stay link. Only Airbnb pages are read; others show their site name. */
export async function describeLink(url, page = fetchPage) {
  if (!isAirbnb(url)) return { title: new URL(url).hostname.replace(/^www\./, ''), note: null };
  const p = await page(url);
  return { title: p.title?.slice(0, 140) || 'Airbnb', note: p.description?.slice(0, 160) || null };
}
