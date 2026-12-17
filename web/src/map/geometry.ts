import { distance, type Point } from '../../../shared/audit'

interface Edge {
  a: Point
  b: Point
  length: number
}
function edges(paths: Point[][]) {
  const result: Edge[] = []
  for (const path of paths) {
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i]
      const metres = distance(a, b),
        count = Math.ceil(metres / 12)
      let start = a
      for (let j = 1; j <= count; j++) {
        const end: Point = j === count ? b : [a[0] + ((b[0] - a[0]) * j) / count, a[1] + ((b[1] - a[1]) * j) / count]
        result.push({ a: start, b: end, length: metres / count })
        start = end
      }
    }
  }
  return result
}

// Compare short pieces in a local projection. A fixed grid limits
// point-to-segment checks to nearby roads, even on long express trips.
export function corridors(gtfs: Point[], ways: Point[][], raw: boolean) {
  const cos = Math.cos(((gtfs[0] ?? ways[0]?.[0] ?? [0, 0])[1] * Math.PI) / 180)
  const project = ([x, y]: Point): Point => [x * 111195 * cos, y * 111195]
  const midpoint = ({ a, b }: Edge): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  function index(items: Edge[]) {
    const buckets = new Map<string, [Point, Point][]>()
    const cell = ([x, y]: Point) => [Math.floor(x / 40), Math.floor(y / 40)]
    for (const edge of items) {
      const key = cell(project(midpoint(edge))).join()
      const bucket = buckets.get(key) ?? []
      bucket.push([project(edge.a), project(edge.b)])
      buckets.set(key, bucket)
    }
    return (edge: Edge) => {
      const p = project(midpoint(edge)),
        [i, j] = cell(p)
      for (let x = i - 1; x <= i + 1; x++)
        for (let y = j - 1; y <= j + 1; y++) {
          for (const [a, b] of buckets.get(`${x},${y}`) ?? []) {
            const dx = b[0] - a[0],
              dy = b[1] - a[1]
            const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)))
            if (Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy) <= 25) return true
          }
        }
      return false
    }
  }
  const bucket = () => ({ paths: [] as Point[][], metres: 0 })
  const out = { shared: bucket(), mapped: bucket(), scheduled: bucket() }
  const a = edges([gtfs]),
    b = edges(ways)
  function classify(items: Edge[], near: (e: Edge) => boolean, key: 'mapped' | 'scheduled') {
    for (const edge of items) {
      const shared = !raw && near(edge)
      if (shared && key === 'scheduled') continue
      const target = out[shared ? 'shared' : key],
        prev = target.paths.at(-1)
      if (prev?.at(-1) === edge.a) prev.push(edge.b)
      else target.paths.push([edge.a, edge.b])
      target.metres += edge.length
    }
  }
  classify(b, index(a), 'mapped')
  classify(a, index(b), 'scheduled')
  return out
}
