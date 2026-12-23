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
