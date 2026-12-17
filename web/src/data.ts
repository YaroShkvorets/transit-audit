import type { City, Line, Pattern, Relation } from '../../shared/audit'
import { type Entity, objects, relationOf } from '../../shared/osm'
export type Config = City & { id: string }
declare const __CITIES__: Config[]
export const cities = __CITIES__
export const base = import.meta.env.BASE_URL
export const dataDir = (c: Config) => `${base}data/${c.id}/`
export const cityPath = (c: Config) => `${base + c.id}/`
export function slug(path: string, prefix: string) {
  return path.slice(prefix.length).replace(/^\/|\/$/g, '')
}
export const osmURL = (id: string) => {
  const type = id.startsWith('n') ? 'node' : id.startsWith('w') ? 'way' : 'relation'
  return `https://www.openstreetmap.org/${type}/${id.slice(1)}`
}
export const josmURL = (id: number) =>
  `http://127.0.0.1:8111/load_object?objects=r${id}&relation_members=true&new_layer=true`

export const displayName = (str: string) =>
  str.replaceAll(' <> ', ' ↔ ').replace(/\p{Lu}{3,}/gu, (s) => s[0] + s.slice(1).toLowerCase())

function updated(elements: Entity[], id: number, city: City): Relation {
  const index = objects(elements)
  const rel = index.get(`r${id}`)
  if (!rel?.members?.length || rel.tags?.route !== 'bus') throw new Error('Missing bus relation')
  return relationOf(rel, index, city)
}
export async function live(id: number, city: City) {
  const query = `[out:json][timeout:30];rel(${id});(._;>>;);out body;`
  const response = await fetch(`https://overpass-api.de/api/interpreter?data=${encodeURIComponent(query)}`, {
    signal: AbortSignal.timeout(40000),
  })
  if (!response.ok) throw new Error(String(response.status))
  const data = await response.json()
  if (data.remark) throw new Error(data.remark)
  return updated(data.elements, id, city)
}
export function local(xml: string, id: number, city: City) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const elements: Entity[] = []
  for (const e of doc.querySelectorAll('osm > node,osm > way,osm > relation')) {
    const get = (key: string) => e.getAttribute(key) ?? ''
    if (get('action') === 'delete') continue
    const obj: Entity = { type: e.tagName, id: Number(get('id')), tags: {} }
    if (obj.type === 'node') {
      obj.lon = Number(get('lon'))
      obj.lat = Number(get('lat'))
    }
    if (obj.type === 'relation') obj.members = []
    if (obj.type === 'way') obj.nodes = []
    for (const child of e.children) {
      const attr = (k: string) => child.getAttribute(k) ?? ''
      if (child.tagName === 'tag' && obj.tags) obj.tags[attr('k')] = attr('v')
      if (child.tagName === 'nd') obj.nodes?.push(Number(attr('ref')))
      if (child.tagName === 'member')
        obj.members?.push({ type: attr('type'), ref: Number(attr('ref')), role: attr('role') })
    }
    elements.push(obj)
  }
  return updated(elements, id, city)
}
export function gpx(line: Line, pattern: Pattern, shape: number) {
  const text = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const point = ([x, y]: number[]) => `lat="${y}" lon="${x}"`
  const stops = pattern.stops.map(
    (s, i) => `<wpt ${point(s.point)}><name>${text(`${i + 1}. ${s.ref} ${s.name}`)}</name></wpt>`,
  )
  const track = pattern.shapes[shape]?.points.map((pt) => `<trkpt ${point(pt)}/>`).join('')
  return (
    '<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1" creator="transit-audit">' +
    stops.join('') +
    (track ? `<trk><name>${text(`${line.ref} ${pattern.head}`)}</name><trkseg>${track}</trkseg></trk>` : '') +
    '</gpx>'
  )
}
export function saveTrace(line: Line, p: Pattern, index: number) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([gpx(line, p, index)], { type: 'application/gpx+xml' }))
  a.download = `GTFS-${line.ref}-${p.shapes[index]?.id || line.patterns.indexOf(p)}.gpx`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
