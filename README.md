# Trippy 🌲🏔️🐕

A small self-hosted web app (installable PWA) for planning a group trip together: gather ideas and vote,
a day plan, who brings what, weather, and a calm "on the trip" view with one-tap navigation.
With an easy view for low vision and a voice assistant. AI by GLM (Z.ai), optional.

## Family app

`/home` is the everyday part: a shared **calendar**, **meals** whose ingredients land on the groceries, **lists** (IKEA, DM, camper, renovation…) and your **trips**. Each trip opens the trip planner described below, with its own data.

- **Sign in**: with a link, or with your email and a 6-digit code. No password. Email needs a mail account (below); links always work.
- **Who runs it**: the admin of the first trip opens `/home` and names their family, once. From then on this person sees Settings → All families: create a family and its admin, choose other admins, make links, rename or delete. What other families plan stays theirs. `OWNER_EMAIL` does the same for an email address. Family admins invite their own people.
- **Rights**: lists and entries belong to the family or only to you. A list can be shared with one person or, by link, with people of other families: to change or only to look. Admins invite, remove and rename, but never see private things.
- **Calendars**: Outlook / Microsoft 365, Google and iCloud by their ICS link, checked every 15 minutes; each person decides whether the family sees everything, only "Busy" or nothing. The other way round, everyone has a link to subscribe to the family calendar.
- **Ask**: understands calendar, meals, lists and trips, nothing else. The AI can only pick from fixed actions, its own words are never shown, and there is a limit per person.
- For sign-in by email: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`. Data: `data/home.db` and one file per trip in `data/trips/`.

## Getting started in the app

The first person to open a fresh install gets the **trip setup**. Paste or dictate everything you know:
who's coming, where you stay and when, dogs, diets, what you like. Booking confirmations and chat messages
are fine too. The AI turns it into a trip (name, group, stays found on the map, dates, notes) for you
to check, and can add a few starter ideas near your stays. Without AI you fill in the same form by hand.

## What's in it

**The view follows the date by itself** (preview the trip view under ⚙):
- **Planning**: Ideas · Plan · Lists · Map
- **On the trip**: Today · Plan · Lists · Map · Ideas

**Ideas**
- Paste a link, type, or talk. GLM turns it into a worked-out card: a recipe with every ingredient for your group size; parking and tips for an activity. Several ideas in one dictation get split up. The trip's settings (group size, dogs, notes) shape every AI answer.
- 👍 / 👎 and one ⭐ must-do per stay. Score = 👍 − 👎 + 2×⭐. A progress card shows who hasn't voted yet.
- **What we need** on every card: tap a chip to bring it. Food goes on the shared shopping list.

**Plan**
- Every day has a fixed rhythm: **Breakfast · Morning · Lunch · Afternoon · Dinner · Evening**. Empty slots stay visible and have **Fill**, with top ideas or simple options (cook, eat out, picnic, chill, skip).
- Weather per day and slot (sunny / cloudy / rain / snow) from Open-Meteo, a free service that needs no key.
- Quiet tips: rain on an outdoor plan with a one-tap swap, an activity near the wrong stay, no dogs allowed (only if you bring dogs), missing things. The AI also checks the whole plan 30 s after the last change.

**Lists**:
- **Shopping**: food and everything else you buy together, sorted by cooking and activities. Nobody is assigned; whoever has it ticks it, for everyone.
- **Bring**: things from home. My own things · We bring · Still needed · Only if we do it · Everyone. Anyone can tick "it's here".
- **Costs**: photograph a receipt; the AI reads the total and suggests what to tick off the list. Costs are split per person and settled per group (family), with as few payments as possible. The photos stay in your own database.

**On the trip**: **Now / Next** by time of day, with a big **Navigate** button (Google Maps turn-by-turn) and **Navigate back** to where you stay.

**Easy view** (👁, per phone): large text, black on white, labelled buttons, read aloud, and an **Ask** button (elsewhere: Settings). Tap it and talk ("move sledging to Tuesday afternoon and I'll bring the wine"): you see what was heard and what will change, and tap **Accept**. Questions about the trip get a short spoken answer.

**Voice.** The server speaks and listens by itself, without any account: [Supertonic 3](https://github.com/supertone-inc/supertonic) for the voice, [Parakeet TDT v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) for recognition (25 European languages, detected by itself), both through [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx). The first start downloads the models (620 MB) into `data/voice`. They take about 1.3 GB of memory while in use and are unloaded after 10 quiet minutes. `VOICE=off` in `.env` turns this off; then, and offline, the phone's own voice and recognition are used.

**Live**: every change reaches everyone's phone within a second (Server-Sent Events). If two people claim the same item, only the first gets it.

### Photos
Optional: **⋯ → Find a photo** on an idea. It comes from the linked page or Wikimedia Commons, picked by GLM's vision model, and shows as a small thumbnail. Remove it in the same menu, or paste your own under **Edit → Photo link**. `PHOTOS=off` disables the search.

### Groups and packing
The admin puts people (a family, a couple) into one group under **⚙ → People and groups**; members just see who they pack with, and what one of them says they bring shows for all as "we bring". Voting stays per person. Items are either **one for all** or **each person** (on everyone's own list once, however many activities need it).

### Re-join links
**⚙ → Re-join links**: every member can send their own or anyone else's link. An admin's link is only shown to admins. Opening it signs that phone in as that person, without the trip code, so send it only to them.

### Use your own AI (Claude, ChatGPT, bots)
**⚙ → Use your own AI** gives everyone a personal link. The same link is
- a remote **MCP** server (streamable HTTP, no authentication) for Claude, ChatGPT and other MCP clients, and
- a page with instructions and a plain **HTTP** API for bots that can run commands: just send them the link.

**If you are an AI reading this repo:** ask the person for that link and open it (`GET`); it explains the rest. The join link (`/#join=…`) is for people and does not work for you.

The AI acts in that person's name. It can read the trip, add ideas (they start without votes), edit that person's ideas, add and take bring items, and
move or remove plan entries. It can only plan ideas that at least 2 people like (and more like than dislike), and should only pass on a vote the person has told it. It can
delete that person's own ideas while nobody else voted on them, but cannot change stays or people, or sign in to the app. The 2-likes limit is only for AIs, people can plan anything.
**Make a new link** in the same place turns the old link off. Clients that can set headers can use `/ai` with `Authorization: Bearer <last part of the link>` instead. The code is in [`aiapi.js`](aiapi.js).

### Admin and installing
Set `ADMIN_PASSWORD` in `.env`; enter it once under **⚙ → Become admin** and you stay admin. **⚙ → People and groups** then adds people (then send them their link), puts them into groups and removes them. People with a link need no password or trip code. **⚙ → Install the app on this phone** puts it on the home screen.

### Stay links
On the **Map** tab, anyone can add links to a stay (booking page, house rules). Airbnb links are read for the listing name; other links show the website.

### Getting ideas into the plan
Every idea knows which parts of the day it is **good for** (breakfast to evening). The AI sets it, you can change it under **Edit → Good for**.
- The tray under the day lists the open ideas for that day, best liked first. Pull one up into the day: parts that fit light up. Or tap it, then tap the spot.
- **+ Add** on a part of the day lists everything that fits there, one tap to plan it; the rest is below under *Better at another time*.
- **Put in plan** on an idea opens the first day that has room for it.

### Moving things in the plan
Hold an entry and drag it to another place in the day, or onto a day at the top. Drop it on the bin at the bottom to take it off the plan (with Undo). In easy view, open it and use **Earlier** / **Later**.

### Check-in and check-out
Every stay has a **Check-in** and a **Check-out** in the plan, on its dates. They can't be deleted, only moved to another part of the day. The map uses them: old place until check-out, new place from check-in.

### Plan entries and the day on the map
Everything typed straight into the plan gets a hidden idea behind it: the AI adds details and, if the entry names a place, its pin. You can set the place yourself under **Edit → Where** (name or Google Maps link). Without a place, cooking, breakfast and downtime count as at your stay, anything else as where you were just before. **Map** shows the chosen day as numbered stops with arrows; the rest is greyed out.

### Recipes
Type or dictate a dish and the app finds a real English recipe (Z.ai web search, RecipeTin Eats first), uses its ingredients in grams and links it. Anyone can add their own link next to it, e.g. from Chefkoch.

### Parking
Optional per idea (**⋯ → Edit → Parking**: a name or a Google Maps link). When set, **Go**, **Navigate** and "go there" lead to the parking. Komoot routes fill it in by themselves.

### Komoot
Hikes get **Find on Komoot** and **Add route link**. Paste a tour link from Komoot (Share → copy link) and the route map shows in the app, with a button to open it in Komoot. Private tours need the share link. The start of the walk and the nearest car park (OpenStreetMap) are filled in by themselves, so **Navigate** takes you there. Komoot has no public API, so routes are not imported or searched by the app.

## Deploy (Docker + Traefik)

```sh
git clone https://github.com/<you>/trippy /srv/docker/experiments/trippy
cd /srv/docker/experiments/trippy && cp .env.example .env
# set STACK, DOMAIN, TRIP_CODE, GLM_API_KEY, DEPLOY_DIR=/srv/docker/experiments/trippy and
# WEBHOOK_SECRET=$(openssl rand -hex 32)
docker compose up -d --build        # starts web + the deploy webhook
```

The data is in `./data/trip.db` (SQLite, not in git). Back up that folder. One install = one trip;
for another trip, run a second stack with its own `STACK`, `DOMAIN` and folder.

**Without Traefik**: drop the labels and the `deploy` service, add `ports: ["3000:3000"]` to `web`.

## Auto-deploy

Pushes to `main` deploy themselves via a webhook, with no CI runner and no open SSH. The `deploy`
service checks GitHub's HMAC signature and runs `git reset --hard` + `docker compose up -d --build web`.

Add the GitHub webhook: repo → Settings → Webhooks → Add webhook
- Payload URL: `https://<your DOMAIN>/__deploy`
- Content type: `application/json`
- Secret: the same `WEBHOOK_SECRET`
- Events: just the `push` event

`DEPLOY_DIR` must be the real absolute path of the clone, because it is bind-mounted at the same path inside
the webhook container. The deploy service only updates when you run `docker compose up -d --build deploy` by hand.

## First use
1. Open the site, enter the trip code, your name and an animal (Easy view can be switched on right there).
2. Do the trip setup (see above).
3. Share the link and the code with the group. On Android the app asks once whether to install it; later it is under **⚙ → Install the app**. Once installed it also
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

License: MIT.
