import { readdirSync, readFileSync } from 'node:fs'

export function cities() {
  const root = new URL('./', import.meta.url)
  return readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
    .map(({ name: id }) => {
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) throw new Error(`Invalid city slug ${id}`)
      const city = JSON.parse(readFileSync(new URL(`${id}/city.json`, root), 'utf8'))
      for (const key of [
        'name',
        'agency',
        'accent',
        'center',
        'bbox',
        'timeZone',
        'gtfs',
        'osm',
        'map',
        'home',
        'credit',
        'tags',
      ]) {
        if (!city[key]) throw new Error(`${id} missing ${key}`)
      }
      const [w, s, e, n] = city.bbox
      if (!(w < e && s < n && w <= city.center[0] && city.center[0] <= e && s <= city.center[1] && city.center[1] <= n))
        throw new Error(`${id} invalid map bounds`)
      if (!/^[a-z0-9-]+$/.test(city.map) || !/^#[a-f0-9]{6}$/i.test(city.accent))
        throw new Error(`${id} invalid map or branding`)
      for (const source of [city.gtfs, city.osm, city.home])
        if (new URL(source).protocol !== 'https:') throw new Error(`${id} needs HTTPS sources`)
      return { ...city, id }
    })
}
export function mapAreas(list) {
  const areas = new Map()
  for (const { map, bbox } of list) {
    const prev = areas.get(map) ?? bbox
    areas.set(
      map,
      bbox.map((v, i) => (i < 2 ? Math.min(v, prev[i]) : Math.max(v, prev[i]))),
    )
  }
  return areas
}
if (process.argv[2] === '--areas') for (const [name, box] of mapAreas(cities())) console.log(name, box.join(','))
