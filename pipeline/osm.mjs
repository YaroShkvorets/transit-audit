import { execFileSync } from 'node:child_process'
import { distance } from '../shared/audit.ts'
import { belongs, isPlatform, makeStop, objects, pointOf, relationOf, routeRef } from '../shared/osm.ts'

const types = { n: 'node', w: 'way', r: 'relation' }
const decode = (s) => s.replace(/%([0-9a-f]+)%/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
// osmium's OPL format escapes delimiters as %hex%. Ignore editor metadata.
export function parseObject(line) {
  const [key, ...fields] = line.split(' ')
  const e = { type: types[key[0]], id: Number(key.slice(1)), tags: {} }
  for (const field of fields) {
    const value = field.slice(1)
    if (!value) continue
    switch (field[0]) {
      case 'x':
        e.lon = Number(value)
        break
      case 'y':
        e.lat = Number(value)
        break
      case 'N':
        e.nodes = value.split(',').map((id) => Number(id.slice(1)))
        break
      case 'T':
        e.tags = Object.fromEntries(value.split(',').map((pair) => pair.split('=').map(decode)))
        break
      case 'M':
        e.members = value.split(',').map((member) => {
          const [key, role] = member.split('@')
          return { type: types[key[0]], ref: Number(key.slice(1)), role: decode(role ?? '') }
        })
        break
    }
  }
  return e
}
export function extract(path) {
  const osmDate = execFileSync('osmium', ['fileinfo', '-g', 'header.option.osmosis_replication_timestamp', path], {
    encoding: 'utf8',
  }).trim()
  const bbox = execFileSync('osmium', ['fileinfo', '-g', 'header.boxes', path], { encoding: 'utf8' })
    .match(/-?\d+(?:\.\d+)?/g)
    ?.map(Number)
  const opl = execFileSync(
    'osmium',
    [
      'tags-filter',
      path,
      'r/route=bus',
      'r/route_master=bus',
      'nw/highway=bus_stop',
      'nw/public_transport=platform',
      '-f',
      'opl',
    ],
    { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  )
  return { index: objects(opl.trim().split('\n').map(parseObject)), osmDate, bbox }
}

function candidates(city, index) {
  const cells = new Map()
  for (const [id, e] of index) {
    const t = e.tags
    if (!isPlatform(t) || ((t.network || t.operator) && !belongs(t, city))) continue
    const point = pointOf(e, index)
    if (!point) continue
    const cell = point.map((v) => Math.round(v * 1000)).join()
    if (!cells.has(cell)) cells.set(cell, [])
    cells.get(cell).push(makeStop(id, t, point, city))
  }
  return (stop) => {
    const [x, y] = stop.point.map((v) => Math.round(v * 1000))
    let score = Infinity
    for (let i = x - 2; i <= x + 2; i++)
      for (let j = y - 1; j <= y + 1; j++) {
        for (const s of cells.get([i, j].join()) ?? []) {
          const d = distance(s.point, stop.point)
          if (d > (stop.ref === s.ref ? 100 : 30)) continue
          const cost = d + (s.ref === stop.ref ? 0 : 35) + (stop.bay && s.bay !== stop.bay ? 60 : 0)
          if (cost < score) {
            stop.nearby = { name: s.name, ref: s.ref, id: s.id, distance: Math.round(d) }
            score = cost
          }
        }
      }
  }
}

export function addMapped(lines, city, index) {
  const parents = new Map()
  function line(ref, name) {
    if (!lines.has(ref)) lines.set(ref, { ref, name: name || ref, patterns: [], relations: [], masters: [] })
    return lines.get(ref)
  }
  const relations = Array.from(index.values()).filter((e) => e.type === 'relation')
  for (const e of relations) {
    const t = e.tags
    if (t.type !== 'route_master' || t.route_master !== 'bus' || !belongs(t, city)) continue
    const ref = routeRef(t, city) || `?${e.id}`
    line(ref, t.name).masters.push(e.id)
    for (const m of e.members ?? []) if (m.type === 'relation') parents.set(m.ref, ref)
  }
  for (const e of relations) {
    const t = e.tags
    if (t.type !== 'route' || t.route !== 'bus' || (!belongs(t, city) && !parents.has(e.id))) continue
    const ref = routeRef(t, city) || parents.get(e.id) || `?${e.id}`
    line(ref, t.name).relations.push(relationOf(e, index, city))
  }
  const suggest = candidates(city, index)
  const stops = new Set()
  for (const route of lines.values()) for (const p of route.patterns) for (const s of p.stops) stops.add(s)
  for (const stop of stops) suggest(stop)
}
