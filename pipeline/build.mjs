import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { cities } from '../cities/cities.mjs'
import { summarize } from '../shared/audit.ts'
import { addMapped, extract } from './osm.mjs'
import { preview } from './preview.mjs'
import { schedule } from './schedule.mjs'

const { values } = parseArgs({
  options: { refresh: { type: 'boolean' }, start: { type: 'string' }, days: { type: 'string', default: '7' } },
})
const days = Number(values.days)
if (!Number.isInteger(days) || days < 1 || days > 31) throw new Error('Use 1 to 31 days')
const dateIn = (zone, date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
mkdirSync('.cache', { recursive: true })
function download(url, path) {
  if (!existsSync(path) || values.refresh) {
    console.log('Fetching', url)
    execFileSync('curl', ['-fsSLR', '--retry', '3', '--max-time', '240', url, '-o', `${path}.tmp`], {
      stdio: 'inherit',
    })
    renameSync(`${path}.tmp`, path)
  }
  return path
}
const csvCell = (v) =>
  '"' +
  String(v)
    .replace(/^[=+@-]/, "'$&")
    .replaceAll('"', '""') +
  '"'
const inputs = new Map()
for (const city of cities()) {
  const { id, map, osm } = city
  if (inputs.has(map) && inputs.get(map).url !== osm) throw new Error(`Different OSM sources for ${map}`)
  const dir = `web/public/data/${id}`
  mkdirSync(dir, { recursive: true })
  const zip = download(city.gtfs, `.cache/${id}.zip`)
  const start = values.start ?? dateIn(city.timeZone, new Date())
  console.log('Reading', id, start)
  const { lines, from, to } = await schedule(zip, city, start, days)
  if (!inputs.has(map)) inputs.set(map, { url: osm, ...extract(download(osm, `.cache/${map}.osm.pbf`)) })
  const { index, osmDate, bbox } = inputs.get(map)
  addMapped(lines, city, index)
  const routes = []
  const csv = ['ref,name,status,trips,patterns,relations,stop_flags,first_day,last_day,osm']
  const ordered = [...lines.values()].sort(
    (a, b) =>
      Number(a.ref.startsWith('?')) - Number(b.ref.startsWith('?')) ||
      a.ref.localeCompare(b.ref, 'en', { numeric: true }),
  )
  for (const [i, line] of ordered.entries()) {
    const file = `route-${i}.json`
    const row = summarize(line, bbox ?? city.bbox, file)
    writeFileSync(`${dir}/${file}`, JSON.stringify(line))
    routes.push(row)
    csv.push(
      [row.ref, row.name, row.status, row.trips, row.patterns, row.relations, row.changes, from, to, osmDate]
        .map(csvCell)
        .join(','),
    )
  }
  writeFileSync(`${dir}/preview.svg`, preview(city, lines))
  const feedDate = dateIn(city.timeZone, statSync(zip).mtime)
  writeFileSync(`${dir}/routes.csv`, `${csv.join('\r\n')}\r\n`)
  writeFileSync(`${dir}/index.json`, JSON.stringify({ from, to, feedDate, osmDate, routes }))
  console.log(
    id,
    routes.length,
    'lines,',
    routes.reduce((n, r) => n + r.relations, 0),
    'relations,',
    osmDate,
  )
}
