# Transit audit

Compare bus schedules with OpenStreetMap, then check individual stops and streets in JOSM. The site runs in English and French. No account, backend or API key is needed.

The [city picker](https://yaroshkvorets.github.io/transit-audit/) links to [Ottawa](https://yaroshkvorets.github.io/transit-audit/ottawa/) and [Gatineau](https://yaroshkvorets.github.io/transit-audit/gatineau/). A link such as `/ottawa/#9/1/10072828` selects route 9, its second pattern and OSM relation 10072828. Pattern indexes can change with the schedule.

## Review a route

1. Search the route list or filter by status. The counts show scheduled stop patterns and OSM route relations. Export the city inventory as CSV to track progress.
2. Pick a direction and, where available, a GTFS shape. Check the suggested relation or select another. Several short trips can share the same best match.
3. Select a discrepancy to zoom in, check both stop numbers and look for a nearby platform. Inspect the raw lines at intersections. Green roads lie within 25 m of the schedule shape. Parallel or reversed roads can still be wrong.
4. Save GPX for a reference layer and open the live relation with [JOSM Remote Control](https://josm.openstreetmap.de/wiki/Help/Preferences/RemoteControl). Check detours, service dates, local evidence and source permissions before editing. Keep the relation history. Validate changes with PT Assistant.
5. Save your JOSM layer and preview its `.osm` file against the selected relation. It stays in the browser. After editing, refresh the relation from Overpass. If the request fails, the previous comparison stays on screen. The site never uploads changes.

A gap means adjacent member ways do not share endpoints. Check roundabouts and member order. **Partial** means the route extends beyond the OSM extract or members are missing. A route absent in one source may be seasonal, mistagged, outside the extract or temporarily suspended.

## Run locally

Install Node.js 24, npm, curl, unzip, git, [osmium-tool](https://osmcode.org/osmium-tool/) and the [PMTiles CLI](https://docs.protomaps.com/pmtiles/cli).

```sh
npm ci
npm run data
npm run basemap
npm run dev
```

Open the printed URL, then choose a city. Direct paths work at `/ottawa/` and `/gatineau/` in development. The site uses the configured Pages base path in production.

- `npm run data` uses cached sources in `.cache/`. Use `npm run data -- --refresh` to fetch them again.
- By default each city uses seven days starting today in its time zone. `npm run data -- --start YYYY-MM-DD --days 1` isolates one day. All selected dates must fall within both feeds. A window across a service change can contain both schedules.
- `npm run basemap` builds a local Protomaps PMTiles extract, glyphs and sprites. Cities covering the same area can share these files.
- `npm run lint`, `npm run typecheck` and `npm test` run offline. `npm run format` applies Biome. The pre-commit hook runs the checks.
- `npm run build -- --base /transit-audit/` generates the static site in `web/dist/`. Preview it with `npm run preview -w web -- --base /transit-audit/`.

## Data and deployment

The [city configurations](cities/README.md) drive the pipeline and web app. The Node pipeline reads GTFS calendars and exceptions, filters bus trips and groups them by public route number, direction and ordered stop sequence. Trips are weighted by service days. It reads OSM bus relations, masters and platforms with osmium. Only per-route data, previews and summaries are published. Raw downloads and generated files stay out of Git.

The app loads each selected route on demand. The same TypeScript code in `shared/` computes the inventory and browser comparisons. It aligns repeated stops in sequence and gives half credit for different bays and offsets of at least 30 m. Unpaired relations have no best pairing at or above 50%. Flag counts include both sides of an out-of-order stop. A nearby platform is a suggestion, never a confirmed match.

Pull requests run CI. With GitHub Pages set to **GitHub Actions**, the deploy workflow runs on pushes to main, daily at 09:23 UTC and on manual dispatch from main. It refreshes the two feeds and [BBBike extracts](https://download.bbbike.org/), caches the basemap monthly and publishes the complete artifact only after a successful build. The OSM snapshot can lag live edits.

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under the ODbL. Basemap by [Protomaps](https://protomaps.com/). Agency data and credits are linked from each city's About panel. This is an independent mapping tool. The project follows [Bike Ottawa Maps](https://github.com/BikeOttawa/bikeottawa-maps) conventions and includes its MIT notice.
