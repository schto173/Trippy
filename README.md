# Trippy 🌲🏔️🐕

A small installable web app (PWA) for planning a group trip: gather ideas and vote, a rough day plan,
who brings what, weather, and a calm "on the trip" view with one-tap navigation. Made for 4 friends
and 2 dogs (Black Forest + Vosges), with an easy view for low vision and a voice assistant.

## What's in it

**Two modes** (anyone can switch; it picks by date):
- **Planning**: Ideas · Plan · Bring · Map
- **On the trip**: Today · Map · Bring · Ideas

**Ideas**
- Paste a link, type, or talk. GLM turns it into a worked-out card: a recipe with every ingredient for a dish; parking, tips and dogs for an activity. Several ideas in one dictation get split up.
- 👍 / 👎 and one ⭐ must-do per stay. Score = 👍 − 👎 + 2×⭐. A progress card shows who hasn't voted yet.
- **What we need** on every card: tap a chip to bring it. Dishes get "I'll buy all".

**Plan**
- Every day has a fixed rhythm: **Breakfast · Morning · Lunch · Afternoon · Dinner · Evening**. Empty slots stay visible and have **Fill**, with top ideas or simple options (cook, eat out, picnic, chill, skip).
- Weather per day and slot (sunny / cloudy / rain / snow) from Open-Meteo, a free service that needs no key.
- Quiet tips: rain on an outdoor plan with a one-tap swap, an activity near the wrong Airbnb, no dogs allowed, missing things, empty slots. The AI also checks the whole plan 30 s after the last change.

**Bring**: My list (tick off) · Still needed, per activity (I'll bring it) · Only if we do it · Everyone.

**On the trip**: **Now / Next** by time of day, with a big **Navigate** button (Google Maps turn-by-turn) and **Navigate back to the Airbnb**.

**Easy view** (👁, per phone): large text, black on white, labelled buttons, read aloud, and an **Ask** voice assistant. It reads the screen, then does what you say ("I'll bring the wine", "move sledging to Tuesday afternoon"). Changes to the plan are confirmed first.

**Live**: every change reaches everyone's phone within a second (Server-Sent Events). If two people claim the same item, only the first gets it.

## Deploy (Docker + Traefik)

```sh
git clone https://github.com/schto173/trippy /srv/docker/experiments/trippy
cd /srv/docker/experiments/trippy && cp .env.example .env
# set STACK, DOMAIN, TRIP_CODE, GLM_API_KEY, DEPLOY_DIR=/srv/docker/experiments/trippy and
# WEBHOOK_SECRET=$(openssl rand -hex 32)
docker compose up -d --build        # starts web + the deploy webhook
```

The data is in `./data/trip.db` (SQLite, not in git), so the daily `/srv/docker` backup covers it.

## Auto-deploy

Pushes to `main` deploy themselves via a webhook, with no CI runner and no open SSH. The `deploy`
service checks GitHub's HMAC signature and runs `git reset --hard` + `docker compose up -d --build web`.

Add the GitHub webhook: repo → Settings → Webhooks → Add webhook
- Payload URL: `https://trippy.tome.lu/__deploy`
- Content type: `application/json`
- Secret: the same `WEBHOOK_SECRET`
- Events: just the `push` event

`DEPLOY_DIR` must be the real absolute path of the clone, because it is bind-mounted at the same path inside
the webhook container. The deploy service only updates when you run `docker compose up -d --build deploy` by hand.

## First use
1. Open the site, enter the trip code, your name and an animal (Easy view can be switched on right there).
2. ⚙️ → fill in both Airbnbs: address (📍 sets the pin), check-in and check-out dates.
3. Share the link and the code with the group. In Chrome: ⋮ → **Add to Home screen**. Once installed it also
   shows up in Android's Share menu, so a Google Maps place or a website can be shared straight in.

## Dev
```sh
npm install
TRIP_CODE=test npm start      # http://localhost:3000
npm test                      # node:test, no extra deps
./demo/build.sh               # static preview with sample data + simulated AI → dist-demo/
node scripts/build-icons.mjs  # regenerate public/icons.js from lucide-static
```
Env: `TRIP_CODE`, `GLM_API_KEY`, `GLM_BASE_URL`, `GLM_MODEL` (default glm-5.3), `GLM_REASONING` (default low),
`WEATHER=off`, `TIPS_DELAY_MS` (default 30000), `DATA_DIR`, `PORT`.

Map © OpenStreetMap contributors · weather by Open-Meteo · icons by Lucide (ISC).
