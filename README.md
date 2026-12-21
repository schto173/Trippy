# Trip Planner 🌲🏔️🐕

A small installable web app (PWA) for planning a group trip: ideas and voting, a day plan with meals, a bring list and a map.

## Deploy (Docker + Traefik)

```bash
sudo mkdir -p /srv/docker/trip-planner && cd /srv/docker/trip-planner
# copy the project files here (unzip)
cp .env.example .env && nano .env      # set TRIP_CODE and GLM_API_KEY
nano compose.yml                       # set your hostname + certresolver name
docker compose up -d --build
```

The data is stored in `/srv/docker/trip-planner/data/trip.db` (SQLite), so your existing rsync backup already covers it.

## First use
1. Open the site, enter the trip code, your name and an animal.
2. Tap ⚙️ and fill in both Airbnbs: address (tap 📍 to set the pin), check-in and check-out dates.
3. Share the link and the code with the group. In Chrome, use ⋮ → **Add to Home screen**.

## How it works
- **Ideas:** paste a link or dictate a sentence, then tap ✨. GLM fills in the card and you check it before posting.
  Each person gets 👍/👎 per idea and one ⭐ must-do per stay. Score = 👍 − 👎 + 2×⭐.
  Once installed, the app also shows up in Android's **Share** menu, so a Google Maps place or website can be shared straight into it.
- **Plan:** each day has breakfast, morning, lunch, afternoon, dinner and evening slots. Items can be an activity, meal, downtime or travel; anyone can tap Join.
  ✨ fills the free slots from the top-voted ideas. On a cooking meal, 🛒 turns the dish into a shopping list.
- **Bring:** type something like "Tom brings raclette, Lynn the dog food" and ✨ splits it per person. Tick items off as you pack.
- **Map:** shows the Airbnbs, the ideas, the selected day's plan and everyone's last "I'm here" check-in (shared only when the person taps it).

If no `GLM_API_KEY` is set, the AI buttons are off and everything can still be added manually.

## Dev
`npm install && TRIP_CODE=test npm start` runs it locally; `npm test` runs the tests.
