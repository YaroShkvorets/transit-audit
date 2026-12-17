#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p web/public/tiles .cache
build=$(curl -fsSL --retry 3 https://build-metadata.protomaps.dev/builds.json | node -p "JSON.parse(require('node:fs').readFileSync(0)).at(-1).key")
while read -r name bbox; do
  pmtiles extract "https://build.protomaps.com/$build" ".cache/$name.pmtiles" --bbox="$bbox" --maxzoom=15
  mv ".cache/$name.pmtiles" "web/public/tiles/$name.pmtiles"
done < <(node cities/cities.mjs --areas)
assets=.cache/basemaps-assets
if [[ ! -d $assets ]]; then
  git clone --quiet --depth 1 --filter=blob:none --sparse https://github.com/protomaps/basemaps-assets "$assets"
fi
git -C "$assets" sparse-checkout set --no-cone '/fonts/Noto Sans Regular/' '/fonts/Noto Sans Medium/' '/fonts/Noto Sans Italic/' '/sprites/v4/light*'
mkdir -p web/public/basemap-assets/sprites/v4
cp -R "$assets/fonts" web/public/basemap-assets/
cp "$assets"/sprites/v4/light* web/public/basemap-assets/sprites/v4/
