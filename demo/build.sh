#!/usr/bin/env bash
# Builds a static, server-less preview (sample data + simulated AI) into dist-demo/.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf dist-demo && mkdir -p dist-demo/vendor/leaflet
cp public/app.js public/icons.js public/komoot.js public/places.js public/group.js public/costs.js public/recipes.js public/day.js public/kinds.js public/rejoin.js public/speech.js public/mic-worklet.js public/style.css demo/demo-api.js dist-demo/
cp node_modules/leaflet/dist/leaflet.js node_modules/leaflet/dist/leaflet.css dist-demo/vendor/leaflet/
cp -r demo/tiles dist-demo/tiles
sed -e 's#<title>Trip Planner</title>#<title>Trip planner preview</title>\n  <meta name="claude:search" content="Mobile trip planner preview for a group holiday in two mountain cabins. People propose activities and food ideas, vote with thumbs and stars, plan each day in meal and activity slots, split a packing list and see stays and check-ins on a map. Light, blue-accented app with a bottom tab bar, running on sample data.">#' \
    -e '/rel="manifest"/d; /rel="icon"/d; /apple-touch-icon/d' \
    -e 's#<script type="module" src="app.js"></script>#<script src="demo-api.js"></script>\n  <script type="module" src="app.js"></script>#' \
    public/index.html > dist-demo/index.html
echo "built dist-demo ($(find dist-demo -type f | wc -l) files)"
