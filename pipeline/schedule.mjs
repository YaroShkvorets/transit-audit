import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { parse } from 'csv-parse'
import { stopCode } from '../shared/audit.ts'

async function read(zip, table, visit) {
  const cmd = spawn('unzip', ['-p', zip, `${table}.txt`], { stdio: ['ignore', 'pipe', 'inherit'] })
  const done = once(cmd, 'close')
  const csv = cmd.stdout.pipe(parse({ columns: true, bom: true, skip_empty_lines: true, trim: true }))
  try {
    for await (const row of csv) visit(row)
  } catch (error) {
    cmd.kill()
    throw error
  }
  const [code] = await done
  if (code !== 0) throw new Error(`Cannot read ${table} in ${zip}`)
}
const compact = (iso) => iso.replaceAll('-', '')
export function serviceWindow(start, days) {
  return Array.from({ length: days }, (_, i) => {
    const day = new Date(`${start}T00:00:00Z`)
    day.setUTCDate(day.getUTCDate() + i)
    return {
      iso: day.toISOString().slice(0, 10),
      weekday: ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][day.getUTCDay()],
    }
  })
}
export function serviceCounts(window, calendar, exceptions) {
  const weights = new Map()
  for (const { iso, weekday } of window) {
    const day = compact(iso)
    const active = new Set(
      calendar.filter((r) => r.start_date <= day && day <= r.end_date && r[weekday] === '1').map((r) => r.service_id),
    )
    for (const r of exceptions) {
      if (r.date !== day) continue
      if (r.exception_type === '1') active.add(r.service_id)
      if (r.exception_type === '2') active.delete(r.service_id)
    }
    if (!active.size) continue
    for (const id of active) weights.set(id, (weights.get(id) ?? 0) + 1)
  }
  return weights
}

export async function schedule(zip, city, start, days) {
  const present = execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8' }).trim().split('\n')
  const optional = async (name) => {
    const rows = []
    if (present.includes(`${name}.txt`)) await read(zip, name, (r) => rows.push(r))
    return rows
  }
  const calendar = await optional('calendar'),
    exceptions = await optional('calendar_dates')
  const [info] = await optional('feed_info')
  const window = serviceWindow(start, days)
  const dates = exceptions.filter((e) => e.exception_type === '1').map((e) => e.date)
  const first = info?.feed_start_date || [...dates, ...calendar.map((r) => r.start_date)].sort()[0]
  const last = info?.feed_end_date || [...dates, ...calendar.map((r) => r.end_date)].sort().at(-1)
  const to = window.at(-1).iso
  if (!first || compact(start) < first || compact(to) > last)
    throw new Error(
      `${city.id} schedule covers ${first} to ${last}. Refresh or choose --start and --days within coverage.`,
    )
  const weights = serviceCounts(window, calendar, exceptions)
  const routes = new Map(),
    trips = new Map(),
    stops = new Map()
  await read(zip, 'routes', (r) => {
    if (r.route_type === '3') routes.set(r.route_id, r)
  })
  await read(zip, 'trips', (r) => {
    const weight = weights.get(r.service_id)
    if (weight && routes.has(r.route_id)) trips.set(r.trip_id, { ...r, weight, times: [] })
  })
  if (!trips.size) throw new Error(`No active bus trips for ${city.id}`)
  await read(zip, 'stops', (s) => {
    stops.set(s.stop_id, {
      ref: stopCode(s.stop_code || s.stop_id, city.tags.digits),
      name: s.stop_name,
      bay: s.platform_code || '',
      point: [Number(s.stop_lon), Number(s.stop_lat)],
    })
  })
  await read(zip, 'stop_times', (r) => trips.get(r.trip_id)?.times.push([Number(r.stop_sequence), r.stop_id]))
  const lines = new Map(),
    groups = new Map(),
    shapes = new Map()
  for (const t of trips.values()) {
    const route = routes.get(t.route_id)
    const ref = route.route_short_name
    if (!t.times.length || !ref) throw new Error(`Missing stops or route number for trip ${t.trip_id}`)
    const calls = t.times.sort((a, b) => a[0] - b[0]).map(([, id]) => stops.get(id))
    if (calls.some((s) => !s?.point.every(Number.isFinite))) throw new Error(`Invalid stop on ${ref}`)
    const key = JSON.stringify([ref, t.direction_id, calls.map((s) => [s.ref, s.bay, s.name])])
    if (!lines.has(ref))
      lines.set(ref, { ref, name: route.route_long_name || ref, patterns: [], relations: [], masters: [] })
    if (!groups.has(key)) {
      const pattern = { head: t.trip_headsign || calls.at(-1).name, stops: calls, shapes: [], trips: 0 }
      groups.set(key, pattern)
      lines.get(ref).patterns.push(pattern)
    }
    const pattern = groups.get(key)
    pattern.trips += t.weight
    if (t.shape_id) {
      if (!shapes.has(t.shape_id)) shapes.set(t.shape_id, [])
      const shape = pattern.shapes.find((s) => s.id === t.shape_id)
      if (shape) shape.trips += t.weight
      else pattern.shapes.push({ id: t.shape_id, trips: t.weight, points: shapes.get(t.shape_id) })
    }
    t.times.length = 0
  }
  if (present.includes('shapes.txt')) {
    await read(zip, 'shapes', (s) =>
      shapes.get(s.shape_id)?.push([Number(s.shape_pt_lon), Number(s.shape_pt_lat), Number(s.shape_pt_sequence)]),
    )
    for (const path of shapes.values()) {
      path.sort((a, b) => a[2] - b[2])
      for (const p of path) p.pop()
    }
  }
  const byTrips = (a, b) => b.trips - a.trips
  for (const line of lines.values()) {
    line.patterns.sort(byTrips)
    for (const p of line.patterns) p.shapes.sort(byTrips)
  }
  return { lines, from: start, to }
}
