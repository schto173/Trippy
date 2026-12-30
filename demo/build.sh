#!/usr/bin/env bash
# Builds a static, server-less preview (sample data + simulated AI) into dist-demo/.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf dist-demo && mkdir -p dist-demo/vendor/leaflet
cp public/app.js public/icons.js public/cal.js public/home.js public/home.css public/komoot.js public/places.js public/group.js public/costs.js public/names.js public/recipes.js public/day.js public/kinds.js public/rejoin.js public/speech.js public/mic-worklet.js public/style.css demo/demo-api.js demo/home-demo.js dist-demo/
cp node_modules/leaflet/dist/leaflet.js node_modules/leaflet/dist/leaflet.css dist-demo/vendor/leaflet/
cp -r demo/tiles dist-demo/tiles
cp public/icons/sledge-192.png dist-demo/logo.png
# the family app runs its real rules in the browser
sed "s#'./public/cal.js'#'./cal.js'#" family.js > dist-demo/family.js
cp login.js dist-demo/login.js
{ echo "import { addDays, daysBetween, isDate, isTime, occurrences, REPEATS, weekday } from './cal.js'; import { whoAre, whoIs } from './names.js';"; sed -n '/^export const ONLY/,/^export async function understand/p' homeai.js | sed '$d'; } > dist-demo/homeai-check.js
sed -e 's#<title>Trip Planner</title>#<title>Trip planner preview</title>\n  <script>window.DEMO_HOME = "\#home"; addEventListener("click", e => { if (e.target.closest("a[href=\\"\#home\\"]")) { e.preventDefault(); parent.postMessage("home", "*"); } }, true);</script>#' \
    -e '/rel="manifest"/d; /rel="icon"/d; /apple-touch-icon/d' -e 's#="/\(vendor\|style\|app\)#="\1#g' \
    -e 's#<script type="module" src="app.js"></script>#<script src="demo-api.js"></script>\n  <script type="module" src="app.js"></script>#' \
    public/index.html > dist-demo/trip.html
sed -e 's#<title>Family</title>#<title>Family app preview</title>\n  <meta name="claude:search" content="Mobile preview of a family organiser app: shared calendar, weekly meal plan linked to the groceries, shopping and to-do lists with sharing, and trips planned together with other families. Runs on sample data.">#' \
    -e '/rel="manifest"/d; /rel="icon"/d; /apple-touch-icon/d' -e 's#="/#="#g' \
    -e 's#<script type="module" src="home.js"></script>#<script type="module" src="home-demo.js"></script>\n  <script type="module" src="home.js"></script>#' \
    public/home.html > dist-demo/index.html
echo "built dist-demo ($(find dist-demo -type f | wc -l) files)"
