# Trip Planner: design (2026-12-21)

## Intent
A small installable web app (PWA, Android/Chrome) for a 4-person group trip with 2 dogs:
a few nights in a Black Forest Airbnb, then a few nights in a Vosges Airbnb, in late December.
The goal is to agree on activities, food and packing together without much typing, and to end up
with a clear day-by-day plan and a map showing where everyone is.

## Goals
- Propose ideas with almost no typing: paste a link or dictate/type a sentence, and GLM turns it into a tidy card.
- Gamified-light voting: 👍/👎 plus one ⭐ "must do" per person per stay; ideas ranked by score.
- Schedule per day: morning / afternoon / evening activity slots plus breakfast / lunch / dinner meals; downtime blocks; who joins.
- Meals: cook at home (dish + cook) or eat out (linked restaurant idea). AI can turn a dish into a shopping list for the bring list.
- Bring list: items, quantity, who brings it, done checkbox, categories (food, gear, dogs, other).
- Map: both Airbnbs, idea locations, today's plan, each person's last "I'm here" check-in.
- Works offline with the last saved data (weak mountain signal).

## Non-goals / anti-goals
- No accounts/passwords, no live GPS tracking, no app store, no multi-trip SaaS.
- Must not feel like a heavy project tool.

## Approach (chosen)
Self-hosted on Tom's server: Docker Compose behind Traefik (network `traefik_default`), data bind-mounted
under /srv/docker/trip-planner. Alternatives rejected: a Claude artifact (friends would need Claude
access; no real PWA install), a hosted SaaS such as Wanderlog (no custom voting/AI/bring list).

## How
- Node 22 + Express, built-in `node:sqlite` (no native deps), one container.
- Frontend: vanilla JS, no build step, Leaflet + OpenStreetMap tiles; manifest + service worker.
- Auth: shared trip code (env) → pick/create your name → random token kept on the phone.
- Sync: polling a single `/api/state` every 15 s plus refresh on actions; the last state is cached in localStorage.
- AI: Z.ai GLM via the OpenAI-compatible endpoint (env `GLM_BASE_URL`, `GLM_API_KEY`, `GLM_MODEL`, default glm-5.3).
  The server fetches the link, extracts meta and text, GLM returns JSON; geocoding via Nominatim; Google Maps
  URLs are parsed for coordinates. Duplicate hint by title similarity.
- Trip settings (name, stays with dates and address) are editable in the app.

## Left to builder
Visual style, icons, exact prompts.
