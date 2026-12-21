# Trip Planner Implementation Plan

> Executed natively in this session (user asked to just build; trip is imminent).

**Goal:** Installable PWA for 4 friends to propose/vote ideas, plan days and meals, split the bring list, and see a map.
**Architecture:** One Node 22 Express server with node:sqlite, serving a vanilla-JS PWA. GLM (OpenAI-compatible) for AI parsing.
**Tech Stack:** Node 22, Express 4, node:sqlite, Leaflet 1.9 (vendored), node:test.
**Spec:** docs/design.md

## Global Constraints
- No build step; no native npm deps. Data in `/data/trip.db`.
- Env: TRIP_CODE, GLM_API_KEY, GLM_BASE_URL (default https://api.z.ai/api/coding/paas/v4), GLM_MODEL (default glm-5.3), PORT 3000.
- The API key never leaves the server.

## Review Focus
1. App works with GLM unset or failing → AI endpoints return 503 with a message; manual entry still works.
2. Link fetch fails (Instagram/Airbnb blocks) → fall back to URL + any text; never crash.
3. Same person votes twice → replaces, not adds; a second ⭐ in a stay moves the star.
4. Offline → the app shows the cached state and queues nothing silently (actions show an error toast).
5. Wrong/missing token → 401, and the client returns to the join screen.

## Tasks
1. **db.js**: schema + query helpers (settings, stays, members, ideas, votes, schedule, bring, checkins). Test: tests/db.test.js (vote replace, star move, score order).
2. **ai.js**: `fetchPage(url) -> {title, description, text, coords}`, `parseCoordsFromUrl(url)`, `glmJson(system, user) -> object`, `extractIdea({url,text,stays}) -> idea`, `shoppingList(dish, people) -> [{item, qty}]`, `geocode(q) -> {lat,lng}|null`. Test: tests/ai.test.js (Google Maps URL coords, JSON extraction from fenced reply).
3. **server.js**: REST API + auth middleware + static. Test: tests/api.test.js (join with wrong code 401, create idea, vote, state shape).
4. **public/**: index.html, app.js, style.css, manifest, sw.js, icons. Tabs: Ideas, Plan, Bring, Map; settings sheet.
5. **Docker**: Dockerfile, compose.yml (Traefik labels), README.
