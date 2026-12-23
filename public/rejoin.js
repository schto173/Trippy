/** Personal re-join links: whoever opens one is that person on this phone. */
export const rejoinLink = (origin, token) => `${origin}/#join=${token}`;
export const rejoinToken = hash => /^#join=([\w-]+)$/.exec(hash || '')?.[1] || null;
