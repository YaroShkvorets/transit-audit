export type Point = [number, number]
export type Box = [number, number, number, number]
export interface City {
  name: string
  agency: string
  accent: string
  timeZone: string
  bbox: Box
  center: Point
  gtfs: string
  home: string
  map: string
  osm: string
  initialRoute?: string
  credit: { en: string; fr: string }
  tags: {
    networks: string[]
    operators: string[]
    wikidata: string[]
    stopRefs: string[]
    digits: number
    bayKeys: string[]
    bayFromName: boolean
    routePrefix: string
  }
}
export interface Stop {
  ref: string
  name: string
  point: Point
  bay: string
  id?: string
  nearby?: { id: string; distance: number; ref: string; name: string }
}
export interface Pattern {
  trips: number
  head: string
  stops: Stop[]
  shapes: { id: string; points: Point[]; trips: number }[]
}
export interface Relation {
  id: number
  name: string
  stops: Stop[]
  paths: Point[][]
  gaps: { point: Point; from: string; to: string }[]
  missing: number
}
export interface Line {
  ref: string
  name: string
  patterns: Pattern[]
  relations: Relation[]
  masters: number[]
}
export type Status = 'review' | 'partial' | 'scheduled' | 'mapped' | 'match'
export interface Summary {
  ref: string
  name: string
  file: string
  trips: number
  patterns: number
  relations: number
  status: Status
  changes: number
}
export interface Inventory {
  from: string
  to: string
  osmDate: string
  feedDate: string
  routes: Summary[]
}

export function stopCode(raw: string, digits: number) {
  const value = raw.trim()
  return /^\d+$/.test(value) ? value.padStart(digits, '0') : value
}

export function distance(a: Point, b: Point) {
  const cos = Math.cos(((a[1] + b[1]) * Math.PI) / 360)
  return Math.hypot((a[0] - b[0]) * cos, a[1] - b[1]) * 111195
}
export type Issue = 'scheduled' | 'mapped' | 'order' | 'bay' | 'offset' | 'match'
export interface Call {
  a?: number
  b?: number
  issue: Issue
  metres?: number
}

// Longest common subsequence with a lower weight for conflicting platforms.
// Index visits, not unique codes. A loop can call at the same stop twice.
export function align(left: Stop[], right: Stop[]) {
  const n = left.length,
    m = right.length
  const scores = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  const flags = Array.from({ length: n }, () => new Uint8Array(m))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const a = left[i],
        b = right[j]
      let score = Math.max(scores[i + 1][j], scores[i][j + 1])
      if (a.ref && a.ref === b.ref) {
        const weight = (a.bay && a.bay !== b.bay) || distance(a.point, b.point) >= 30 ? 1 : 2
        if (scores[i + 1][j + 1] + weight >= score) {
          score = scores[i + 1][j + 1] + weight
          flags[i][j] = 1
        }
      }
      scores[i][j] = score
    }
  }
  const rows: Call[] = []
  let i = 0,
    j = 0
  while (i < n || j < m) {
    if (i < n && j < m && flags[i][j]) {
      const a = left[i],
        b = right[j]
      const metres = distance(a.point, b.point)
      const issue = a.bay && a.bay !== b.bay ? 'bay' : metres >= 30 ? 'offset' : 'match'
      rows.push({ a: i++, b: j++, issue, metres: Math.round(metres) })
    } else if (i < n && (j === m || scores[i + 1][j] >= scores[i][j + 1])) {
      rows.push({ a: i++, issue: 'scheduled' })
    } else rows.push({ b: j++, issue: 'mapped' })
  }
  const extra = rows.filter((row) => row.issue === 'mapped')
  for (const row of rows) {
    if (row.issue !== 'scheduled' || row.a === undefined) continue
    const { ref } = left[row.a]
    const other = ref && extra.find((c) => c.issue === 'mapped' && c.b !== undefined && right[c.b].ref === ref)
    if (other) {
      row.issue = 'order'
      other.issue = 'order'
    }
  }
  return {
    score: Math.round((100 * scores[0][0]) / (n + m || 1)),
    rows,
    changes: rows.filter((row) => row.issue !== 'match').length,
  }
}
export function matches(pattern: Pattern, relations: Relation[]) {
  const pairs = relations.map((r) => align(pattern.stops, r.stops))
  const best = pairs.reduce((choice, p, i) => (p.score > pairs[choice].score ? i : choice), 0)
  return { pairs, best }
}
export function summarize(line: Line, box: Box, file: string): Summary {
  const outside = ([x, y]: Point) => x < box[0] || x > box[2] || y < box[1] || y > box[3]
  let changes = 0,
    trips = 0,
    partial = line.relations.some((r) => r.missing > 0)
  const used = new Set<number>()
  let weak = false
  for (const pattern of line.patterns) {
    trips += pattern.trips
    partial ||= pattern.stops.some((s) => outside(s.point)) || pattern.shapes.some((s) => s.points.some(outside))
    const { pairs, best } = matches(pattern, line.relations)
    if (pairs.length) {
      changes += pairs[best].changes
      if (pairs[best].score >= 50) used.add(best)
      else weak = true
    }
  }
  const patterns = line.patterns.length,
    relations = line.relations.length
  const review =
    weak || changes || used.size !== relations || line.masters.length !== 1 || line.relations.some((r) => r.gaps.length)
  const status = partial ? 'partial' : !patterns ? 'mapped' : !relations ? 'scheduled' : review ? 'review' : 'match'
  return { ref: line.ref, name: line.name, trips, patterns, relations, status, changes, file }
}
