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
