import { layers, namedFlavor } from '@protomaps/basemaps'
import type { Feature, FeatureCollection } from 'geojson'
import {
  addProtocol,
  type GeoJSONSource,
  LngLatBounds,
  Map as MapLibreMap,
  NavigationControl,
  type StyleSpecification,
  setWorkerUrl,
} from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { Protocol } from 'pmtiles'
import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { Call, Pattern, Point, Relation } from '../../../shared/audit'
import { base, type Config } from '../data'
import { type Lang, Language, useText } from '../i18n'
import { corridors } from './geometry'

setWorkerUrl(workerUrl)
addProtocol('pmtiles', new Protocol().tile)
const colors = { shared: '#008064', scheduled: '#145fdb', mapped: '#cf3044', issue: '#df7900' }
const keys = ['shared', 'mapped', 'scheduled'] as const
const assets = new URL(base, location.origin).href
function style(city: Config, lang: Lang): StyleSpecification {
  const flavor = { ...namedFlavor('light'), water: '#b9d7e7', earth: '#f2f2ec', landcover: undefined, pois: undefined }
  const drawing = layers('basemap', flavor, { lang })
  const first = drawing.findIndex((l) => l.type === 'symbol')
  const lines: StyleSpecification['layers'] = [
    { id: 'casing', source: 'routes', type: 'line', paint: { 'line-color': '#ffffff', 'line-width': 8 } },
    ...keys.map((key) => ({
      id: key,
      type: 'line' as const,
      source: 'routes',
      filter: ['==', 'key', key] as ['==', string, string],
      paint: { 'line-color': colors[key], 'line-width': key === 'scheduled' ? 4 : 5 },
    })),
  ]
  return {
    version: 8,
    glyphs: `${assets}basemap-assets/fonts/{fontstack}/{range}.pbf`,
    sprite: `${assets}basemap-assets/sprites/v4/light`,
    sources: {
      basemap: {
        type: 'vector',
        url: `pmtiles://${assets}tiles/${city.map}.pmtiles`,
        attribution:
          '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · <a href="https://protomaps.com">Protomaps</a>',
      },
      routes: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      calls: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    },
    layers: [
      ...drawing.slice(0, first),
      ...lines,
      ...drawing.slice(first),
      {
        id: 'calls',
        type: 'circle',
        source: 'calls',
        paint: {
          'circle-radius': ['case', ['get', 'focused'], 10, ['get', 'flag'], 6, 3.5],
          'circle-color': ['get', 'color'],
          'circle-stroke-width': 2,
          'circle-stroke-color': ['case', ['get', 'focused'], '#102333', '#fff'],
        },
      },
    ],
  }
}

interface Props {
  city: Config
  shape: Point[]
  pattern?: Pattern
  relation?: Relation
  rows: Call[]
  active: number
  onSelect: (n: number) => void
  gap?: Point
}
export default function MapView({ city, shape, pattern, relation, rows, active, onSelect, gap }: Props) {
  const t = useText(),
    lang = useContext(Language)
  const ref = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<MapLibreMap>()
  const [raw, setRaw] = useState(false),
    [show, setShow] = useState(true)
  const [fit, setFit] = useState(0)
  const [failed, setFailed] = useState(false)
  const paths = useMemo(() => corridors(shape, relation?.paths ?? [], raw), [shape, relation, raw])
  const onPick = useRef(onSelect)
  onPick.current = onSelect
  useEffect(() => {
    if (!ref.current) return
    let m: MapLibreMap
    try {
      m = new MapLibreMap({
        container: ref.current,
        center: city.center,
        zoom: 11,
        style: style(city, lang),
        maxZoom: 20,
        dragRotate: false,
      })
    } catch {
      setFailed(true)
      return
    }
    m.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    m.on('load', () => setMap(m))
    m.on('error', (e) => {
      if ('sourceId' in e && e.sourceId === 'basemap') setFailed(true)
    })
    m.on('click', 'calls', (e) => {
      const f = e.features?.[0]
      if (f) onPick.current(Number(f.properties.index))
    })
    m.on('mouseenter', 'calls', () => {
      m.getCanvas().style.cursor = 'pointer'
    })
    m.on('mouseleave', 'calls', () => {
      m.getCanvas().style.cursor = ''
    })
    const observer = new ResizeObserver(() => {
      m.resize()
      setFit((n) => n + 1)
    })
    observer.observe(ref.current)
    return () => {
      observer.disconnect()
      m.remove()
      setMap(undefined)
    }
  }, [city, lang])
  useEffect(() => {
    if (!map) return
    const features: FeatureCollection['features'] = []
    for (const key of keys)
      if (paths[key].paths.length)
        features.push({
          type: 'Feature',
          properties: { key },
          geometry: { type: 'MultiLineString', coordinates: paths[key].paths },
        })
    map.getSource<GeoJSONSource>('routes')?.setData({ type: 'FeatureCollection', features })
    map.setPaintProperty('scheduled', 'line-dasharray', raw ? [2, 1.5] : [1, 0])
  }, [map, paths, raw])
  useEffect(() => {
    if (!map) return
    const features: Feature[] = []
    const push = (point: Point, index: number, color: string, flag: boolean) =>
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: point },
        properties: { index, color, flag, focused: index === active },
      })
    rows.forEach((r, i) => {
      if (!show && i !== active) return
      const a = r.a !== undefined ? pattern?.stops[r.a] : undefined,
        b = r.b !== undefined ? relation?.stops[r.b] : undefined
      if (r.issue === 'match' && b) push(b.point, i, colors.shared, false)
      else {
        if (b) push(b.point, i, colors.mapped, true)
        if (a) push(a.point, i, r.issue === 'scheduled' ? colors.scheduled : colors.issue, true)
      }
    })
    features.sort((a, b) => Number(a.properties?.focused) - Number(b.properties?.focused))
    map.getSource<GeoJSONSource>('calls')?.setData({ type: 'FeatureCollection', features })
  }, [rows, active, show, map, pattern, relation])
  useEffect(() => {
    if (!map) return
    const points = [
      ...shape,
      ...(relation?.paths.flat() ?? []),
      ...(pattern?.stops ?? []).map((s) => s.point),
      ...(relation?.stops ?? []).map((s) => s.point),
    ]
    const bounds = new LngLatBounds()
    for (const point of points) bounds.extend(point)
    if (bounds.isEmpty()) bounds.extend(city.center)
    map.fitBounds(bounds, {
      padding: { top: 60, bottom: 85, left: 40, right: 50 },
      maxZoom: 16,
      duration: fit ? 320 : 0,
    })
  }, [map, shape, relation, pattern, city, fit])
  useEffect(() => {
    if (!map) return
    const r = rows[active]
    const point =
      gap ?? (r?.a !== undefined ? pattern?.stops[r.a] : r?.b !== undefined ? relation?.stops[r.b] : undefined)?.point
    if (point) map.easeTo({ center: point, zoom: 17, duration: 350 })
  }, [map, active, rows, pattern, relation, gap])
  return (
    <section className="mapArea">
      <div className="map" ref={ref} />
      {failed && <div className="notice">{t.mapError}</div>}
      <div className="tools card">
        <button
          type="button"
          onClick={() => {
            onSelect(-1)
            setFit((n) => n + 1)
          }}
        >
          {t.fit}
        </button>
        <label>
          <input type="checkbox" checked={raw} onChange={() => setRaw(!raw)} />
          {t.raw}
        </label>
        <label>
          <input type="checkbox" checked={show} onChange={() => setShow(!show)} />
          {t.stops}
        </label>
      </div>
      <div className="legend card">
        {keys.map(
          (key) =>
            paths[key].metres > 0 && (
              <span key={key}>
                <i style={{ background: colors[key] }} />
                {raw ? (key === 'mapped' ? 'OSM' : 'GTFS') : t[key]}{' '}
                <b>
                  {paths[key].metres < 1000
                    ? `${Math.round(paths[key].metres)} m`
                    : `${(paths[key].metres / 1000).toFixed(1)} km`}
                </b>
              </span>
            ),
        )}
      </div>
    </section>
  )
}
