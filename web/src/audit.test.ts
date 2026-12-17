import { describe, expect, it } from 'vitest'
import {
  align,
  type Line,
  matches,
  type Pattern,
  type Point,
  type Relation,
  type Stop,
  summarize,
} from '../../shared/audit'
import { cities, gpx, josmURL, slug } from './data'
import { corridors } from './map/geometry'

const pt = (x: number, y = 0): Point => [x / 111195, y / 111195]
const stop = (ref: string, x = 0, bay = ''): Stop => ({ point: pt(x), ref, bay, name: 'West & North' })
const a = stop('11'),
  b = stop('22'),
  c = stop('33')
const rel = (id: number, stops: Stop[]): Relation => ({ id, stops, gaps: [], paths: [], missing: 0, name: 'bus' })
const pattern: Pattern = {
  stops: [a, b, c],
  trips: 7,
  head: '<Park>',
  shapes: [{ id: 'a', trips: 7, points: [pt(0), pt(120)] }],
}
const line: Line = { name: 'bus', ref: '9', patterns: [pattern], masters: [1], relations: [rel(2, [a, b, c])] }
describe('audit', () => {
  it('preserves repeat visits and detects out-of-order calls', () => {
    expect(align([a, b, a], [a, b, a]).score).toBe(100)
    expect(align([a, b, a], [a, b]).changes).toBe(1)
    expect(align([a, b, c], [b, a, c]).rows.filter((r) => r.issue === 'order')).toHaveLength(2)
  })
  it('checks bays and moved stops even if the public code agrees', () => {
    const left = [stop('3009', 0, 'D'), stop('7486')]
    const right = [stop('3009', 0, 'C'), stop('7486', 44)]
    expect(align(left, right).rows.map((r) => r.issue)).toEqual(['bay', 'offset'])
    expect(align([stop('')], [stop('')]).score).toBe(0)
  })
  it('finds the right direction and flags clipped extracts', () => {
    expect(matches(pattern, [rel(1, [c, b, a]), rel(2, [a, b, c])]).best).toBe(1)
    expect(summarize(line, [-1, -1, 1, 1], 'x').status).toBe('match')
    expect(summarize(line, [2, 2, 3, 3], 'x').status).toBe('partial')
  })
  it('compares both directions without drawing across a gap', () => {
    const path = [pt(0), pt(300)]
    const result = corridors(
      path,
      [
        [pt(50), pt(0)],
        [pt(250), pt(300)],
      ],
      false,
    )
    expect(result.shared.paths).toHaveLength(2)
    expect(result.scheduled.metres).toBeGreaterThan(130)
    expect(result.mapped.metres).toBe(0)
    expect(corridors(path, [[pt(0, 40), pt(300, 40)]], false).shared.metres).toBe(0)
  })
  it('supports a Pages repository prefix, city reload and root', () => {
    expect(cities.map((c) => c.id)).toContain('ottawa')
    expect(slug('/transit-audit/', '/transit-audit/')).toBe('')
    expect(slug('/transit-audit/ottawa/', '/transit-audit/')).toBe('ottawa')
    expect(slug('/gatineau', '/')).toBe('gatineau')
  })
  it('escapes GPX waypoints and links to the selected live object', () => {
    expect(gpx(line, pattern, 0)).toContain('1. 11 West &amp; North')
    expect(gpx(line, pattern, 0)).toContain('&lt;Park&gt;')
    expect(josmURL(123)).toContain('objects=r123&relation_members=true')
  })
})
