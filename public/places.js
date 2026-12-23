// Where Google Maps should take you: a place name whenever we have one, a bare pin only as a last resort.
const NUM = String.raw`-?\d{1,3}\.\d+\s*°?\s*[NSEWO]?`;
const COORDS = new RegExp(String.raw`^\W*(?:lat(?:itude)?\W*)?${NUM}[\s,;/]+(?:(?:lng|lon(?:gitude)?)\W*)?${NUM}\W*$`, 'i');

export const isCoords = s => COORDS.test(String(s || '').trim());

/** The name to show and to search for. Old ideas may have coordinates as their place. */
export const placeOf = i => (isCoords(i?.place) ? i.title : i?.place || null);

/** What to search for: nothing when we have the exact pin (car park of a route). */
export const navName = i => (i?.pin_exact ? null : placeOf(i));

const target = (lat, lng, name) => (name && !isCoords(name) ? encodeURIComponent(name) : lat != null ? `${lat},${lng}` : encodeURIComponent(name || ''));

/** Opens Google Maps and starts turn-by-turn navigation right away (Android). */
export const navUrl = (lat, lng, name) => `https://www.google.com/maps/dir/?api=1&destination=${target(lat, lng, name)}&dir_action=navigate`;
export const mapUrl = (lat, lng, name) => `https://www.google.com/maps/search/?api=1&query=${target(lat, lng, name)}`;

/** A link copied from Google Maps (share or address bar). */
export const isMapsLink = s => /^https:\/\/((www\.)?google\.[a-z]{2,3}(\.[a-z]{2})?\/maps|maps\.google\.[a-z]{2,3}(\.[a-z]{2})?\/|maps\.app\.goo\.gl\/|goo\.gl\/maps\/)/i.test(String(s || '').trim());

const somewhere = i => i?.kind !== 'food' && (i?.lat != null || !!i?.place);
/** The link built from the place name (or the exact pin of a route's car park). Never invented by the AI. */
export const autoMapsUrl = i => (somewhere(i) ? mapUrl(i.lat, i.lng, navName(i)) : null);
/** What the idea's Maps link is: the one the group pasted, else the built one. */
export const mapsLinkOf = i => i?.maps_url || autoMapsUrl(i);
/** The parking spot: a pasted Maps link, a found car park (exact pin) or a typed name. */
export const parkingUrl = i => {
  if (!i?.parking) return null;
  if (isMapsLink(i.parking)) return i.parking;
  return i.parking_lat != null ? navUrl(i.parking_lat, i.parking_lng) : navUrl(null, null, i.parking);
};
/** Where "Go" and "Navigate" lead: the parking when there is one. */
export const goUrl = i => parkingUrl(i) || i?.maps_url || (somewhere(i) ? navUrl(i.lat, i.lng, navName(i)) : null);
