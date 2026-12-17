import { type City, type Point, type Relation, type Stop, stopCode } from './audit.ts'

type Tags = Record<string, string>
export interface Member {
  type: string
  ref: number
  role: string
}
export interface Entity {
  type: string
  id: number
  tags?: Tags
  lat?: number
  lon?: number
  nodes?: number[]
  members?: Member[]
}

export function belongs(t: Tags, city: City) {
  const has = (field: string, values: string[]) =>
    t[field]?.split(';').some((value) => values.some((v) => v.toLowerCase() === value.trim().toLowerCase()))
  return !!(
    has('network', city.tags.networks) ||
    has('operator', city.tags.operators) ||
    has('network:wikidata', city.tags.wikidata)
  )
}

export function routeRef(tags: Tags, city: City) {
  const ref = tags.ref?.trim() ?? ''
  return ref.startsWith(city.tags.routePrefix) ? ref.slice(city.tags.routePrefix.length).trim() : ref
}
export function makeStop(id: string, t: Tags, point: Point, city: City): Stop {
  const name = t.name ?? ''
  const tag = (keys: string[]) => keys.map((k) => t[k]).find(Boolean)
  const suffix = city.tags.bayFromName && !name.includes('/') ? name.match(/ \(?(\d?[A-Z])\)?$/)?.[1] : ''
  return {
    id,
    point,
    name,
    ref: stopCode(tag(city.tags.stopRefs) ?? '', city.tags.digits),
    bay: tag(city.tags.bayKeys) || suffix || '',
  }
}

export const isPlatform = (t: Tags) => t.highway === 'bus_stop' || t.public_transport === 'platform'
export function objects(elements: Entity[]) {
  return new Map(elements.map((e) => [e.type[0] + e.id, e]))
}
export function pointOf(e: Entity, index: Map<string, Entity>): Point | undefined {
  if (e.lon !== undefined && e.lat !== undefined) return [e.lon, e.lat]
  if (e.nodes?.length) {
    const points = e.nodes.map((n) => index.get(`n${n}`)).filter((p) => p?.lon !== undefined && p.lat !== undefined)
    if (points.length)
      return [
        points.reduce((s, p) => s + (p?.lon ?? 0), 0) / points.length,
        points.reduce((s, p) => s + (p?.lat ?? 0), 0) / points.length,
      ]
  }
}
export function relationOf(rel: Entity, index: Map<string, Entity>, city: City): Relation {
  const paths: Point[][] = [],
    platforms: Stop[] = [],
    positions: Stop[] = [],
    gaps: Relation['gaps'] = []
  let missing = 0
  let last: { ends: number[]; id: string } | undefined
  for (const m of rel.members ?? []) {
    const id = m.type[0] + m.ref,
      e = index.get(id)
    if (!e) {
      missing++
      if (m.type === 'way') last = undefined
      continue
    }
    const t = e.tags ?? {}
    const platform = m.role.startsWith('platform') || (!m.role && isPlatform(t))
    if (platform || m.role.startsWith('stop') || t.public_transport === 'stop_position') {
      const point = pointOf(e, index)
      if (point) (platform ? platforms : positions).push(makeStop(id, t, point, city))
      else missing++
    } else if (e.nodes) {
      const nodes = e.nodes
      const path: Point[] = []
      for (const n of nodes) {
        const node = index.get(`n${n}`)
        if (node?.lat !== undefined && node.lon !== undefined) path.push([node.lon, node.lat])
      }
      if (path.length !== nodes.length || path.length < 2) {
        missing++
        last = undefined
        continue
      }
      const ends = [nodes[0], nodes[nodes.length - 1]]
      if (last && !last.ends.some((x) => ends.includes(x))) gaps.push({ point: path[0], from: last.id, to: id })
      paths.push(path)
      last = { ends, id }
    }
  }
  const t = rel.tags ?? {}
  const name = t.name || [t.from, t.to].filter(Boolean).join(' → ') || String(rel.id)
  return { id: rel.id, name, stops: platforms.length ? platforms : positions, paths, gaps, missing }
}
