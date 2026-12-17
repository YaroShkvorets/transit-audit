import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import {
  align,
  type Call,
  type Line,
  matches,
  type Point,
  type Relation,
  type Stop,
  type Summary,
} from '../../shared/audit'
import { type Config, displayName, josmURL, live, local, osmURL, saveTrace } from './data'
import { useText } from './i18n'

const MapView = lazy(() => import('./map/MapView'))
const empty: Point[] = []

interface Props {
  city: Config
  summary: Summary
  line: Line
  initial: number
  osmId: number
}
type Variant = { kind: 'live' | 'local'; relation: Relation }
export function Comparison({ city, summary, line, initial, osmId }: Props) {
  const t = useText()
  const [p, setP] = useState(line.patterns[initial] ? initial : 0)
  const [shapeIndex, setShape] = useState(0)
  const [manual, setManual] = useState(line.relations.findIndex((r) => r.id === osmId))
  const [all, setAll] = useState(false)
  const [active, select] = useState(-1)
  const [gap, setGap] = useState<Point>()
  const [variant, setVariant] = useState<Variant>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'fileError' | 'refreshError'>()
  const input = useRef<HTMLInputElement>(null)
  const chosen = useRef<HTMLButtonElement>(null)
  const pattern = line.patterns[p]
  const relations = useMemo(
    () => line.relations.map((r) => (variant?.relation.id === r.id ? variant.relation : r)),
    [line, variant],
  )
  const scores = useMemo(() => line.patterns.map((s) => matches(s, relations)), [line, relations])
  const index = manual >= 0 ? manual : (scores[p]?.best ?? 0)
  const relation = relations[index]
  const pair = useMemo(
    () => scores[p]?.pairs[index] ?? align(pattern?.stops ?? [], relation?.stops ?? []),
    [p, index, pattern, relation, scores],
  )
  const extra = relations.filter((_, i) => !scores.some((group) => group.best === i && group.pairs[i].score >= 50))
  const shape = pattern?.shapes[shapeIndex]?.points ?? empty
  const clear = () => {
    select(-1)
    setGap(undefined)
    setError(undefined)
  }
  function pick(i: number) {
    setGap(undefined)
    if (i >= 0 && pair.rows[i].issue === 'match') setAll(true)
    select(i)
  }
  useEffect(() => {
    const hash = [encodeURIComponent(line.ref), p, relation?.id ?? ''].join('/')
    history.replaceState(null, '', `#${hash}`)
  }, [line.ref, p, relation?.id])
  useEffect(() => {
    if (active >= 0) chosen.current?.scrollIntoView({ block: 'nearest' })
  }, [active])
  async function refresh(file?: File) {
    setBusy(true)
    clear()
    try {
      const result = file ? local(await file.text(), relation.id, city) : await live(relation.id, city)
      setManual(index)
      setVariant({ kind: file ? 'local' : 'live', relation: result })
    } catch {
      setError(file ? 'fileError' : 'refreshError')
    } finally {
      setBusy(false)
    }
  }
  function stopText(call: Call) {
    const a = call.a === undefined ? undefined : pattern?.stops[call.a]
    const b = call.b === undefined ? undefined : relation?.stops[call.b]
    const s = (a ?? b) as Stop
    const note =
      call.issue === 'bay'
        ? `GTFS ${a?.bay} / OSM ${b?.bay || '?'}`
        : call.issue === 'offset'
          ? `${call.metres} m`
          : null
    return { a, b, s, note }
  }
  const picked = pair.rows[active] ? stopText(pair.rows[active]) : null
  return (
    <section className="work">
      <div className="routeHeader">
        <b className="number">{line.ref}</b>
        <div className="title">
          <h1>{displayName(line.name)}</h1>
          <small>
            {summary.trips} {t.trips} · {summary.patterns} {t.patterns} · {relations.length} {t.relations}
          </small>
        </div>
        <div className="actions">
          {line.masters.map((id) => (
            <a key={id} href={osmURL(`r${id}`)} target="_blank" rel="noreferrer">
              {t.master} ↗
            </a>
          ))}
          {pattern && (
            <button type="button" onClick={() => saveTrace(line, pattern, shapeIndex)}>
              {t.export} ↓
            </button>
          )}
          {relation && (
            <a className="primary" target="_blank" rel="noreferrer" href={josmURL(relation.id)}>
              {t.edit} ↗
            </a>
          )}
        </div>
      </div>
      <div className="selectors">
        <label>
          <span className="scheduled">●</span> {t.pattern}
          <select
            disabled={!pattern || busy}
            value={p}
            onChange={(e) => {
              clear()
              setP(+e.target.value)
              setShape(0)
              setManual(-1)
            }}
          >
            {!pattern && <option>{t.noPattern}</option>}
            {line.patterns.map((a, i) => (
              <option
                value={i}
                key={a.shapes.map((s) => s.id).join(',') + a.head + a.stops.map((s) => s.ref + s.bay).join(',')}
              >
                {i + 1}. {a.head} · {a.trips} {t.trips} · {displayName(a.stops[0].name)} →{' '}
                {displayName(a.stops[a.stops.length - 1].name)}
              </option>
            ))}
          </select>
        </label>
        {pattern?.shapes.length > 1 && (
          <label className="shapes">
            {t.shape}
            <select
              value={shapeIndex}
              onChange={(e) => {
                setShape(+e.target.value)
                clear()
              }}
            >
              {pattern.shapes.map((s, i) => (
                <option key={s.id} value={i}>
                  {s.id} · {s.trips} {t.trips}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          <span className="mapped">●</span> {t.relation}
          <select
            disabled={!relation || busy}
            value={index}
            onChange={(e) => {
              clear()
              setManual(+e.target.value)
            }}
          >
            {!relation && <option>{t.noRelation}</option>}
            {relations.map((r, i) => (
              <option value={i} key={r.id}>
                {pattern ? `${scores[p].pairs[i].score}% · ` : ''}
                {r.name} · {r.id}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="panes">
        <Suspense fallback={<div className="pending">{t.loading}</div>}>
          <MapView
            city={city}
            shape={shape}
            pattern={pattern}
            relation={relation}
            rows={pair.rows}
            active={active}
            gap={gap}
            onSelect={pick}
          />
        </Suspense>
        <aside className="inspector">
          <div className="details">
            <h2>{t.compare}</h2>
            <div className="metrics">
              <span>
                GTFS <b>{pattern?.stops.length ?? '–'}</b>
              </span>
              <span>
                OSM <b>{relation?.stops.length ?? '–'}</b>
              </span>
              {pattern && relation && (
                <span>
                  {t.similarity} <b>{pair.score}%</b>
                </span>
              )}
            </div>
            {relation && (
              <div className="toolsRow">
                <a href={osmURL(`r${relation.id}`)} target="_blank" rel="noreferrer">
                  #{relation.id} ↗
                </a>
                <button type="button" disabled={busy} onClick={() => refresh()}>
                  {busy ? t.refreshing : t.refresh}
                </button>
                <button type="button" disabled={busy} onClick={() => input.current?.click()}>
                  {t.preview}
                </button>
                <input
                  hidden
                  type="file"
                  accept=".osm,.xml"
                  ref={input}
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) refresh(f)
                    e.target.value = ''
                  }}
                />
              </div>
            )}
          </div>
          <div className="alerts">
            {error && <p role="alert">{t[error]}</p>}
            {variant && variant.relation.id === relation?.id && (
              <p>
                {t[variant.kind]} ·{' '}
                <button
                  type="button"
                  onClick={() => {
                    clear()
                    setVariant(undefined)
                  }}
                >
                  {t.reset}
                </button>
              </p>
            )}
            {(summary.status === 'partial' || !!relation?.missing) && <p>{t.incomplete}</p>}
            {!pattern && <p>{t.noPattern}</p>}
            {!relation && <p>{t.noRelation}</p>}
            {pattern && relation && pair.score < 50 && <p>{t.weak}</p>}
            {pattern && !shape.length && <p>{t.noShape}</p>}
            {relation && !relation.paths.length && <p>{t.noWays}</p>}
            {!!relation?.gaps.length && (
              <p>
                {t.gaps} ·{' '}
                {relation.gaps.map((g, i) => (
                  <button
                    type="button"
                    key={`${g.from}-${g.to}`}
                    title={`${g.from} → ${g.to}`}
                    onClick={() => {
                      select(-1)
                      setGap(g.point)
                    }}
                  >
                    {i + 1}
                  </button>
                ))}
              </p>
            )}
            {pattern && !!extra.length && (
              <p>
                {t.unpaired} ·{' '}
                {extra.map((r) => (
                  <button
                    type="button"
                    disabled={busy}
                    key={r.id}
                    onClick={() => {
                      setManual(relations.indexOf(r))
                      clear()
                    }}
                  >
                    {r.id}
                  </button>
                ))}
              </p>
            )}
          </div>
          <div className="tabs">
            <button type="button" aria-pressed={!all} onClick={() => setAll(false)}>
              {t.flags} ({pair.changes})
            </button>
            <button type="button" aria-pressed={all} onClick={() => setAll(true)}>
              {t.showAll} ({pair.rows.length})
            </button>
          </div>
          {picked && (
            <div className="picked">
              <button className="close" type="button" aria-label={t.close} onClick={() => pick(-1)}>
                ×
              </button>
              {picked.a && (
                <p>
                  GTFS · {picked.a.ref} {picked.a.name}
                </p>
              )}
              {picked.b?.id && (
                <p>
                  <a href={osmURL(picked.b.id)} target="_blank" rel="noreferrer">
                    OSM · {picked.b.ref} {picked.b.name} ↗
                  </a>
                </p>
              )}
              {picked.a?.nearby && picked.a.nearby.id !== picked.b?.id && (
                <p>
                  {t.nearby} ·{' '}
                  <a target="_blank" rel="noreferrer" href={osmURL(picked.a.nearby.id)}>
                    {picked.a.nearby.ref} {picked.a.nearby.name} ({picked.a.nearby.distance} m) ↗
                  </a>
                </p>
              )}
              <a
                href={`https://www.openstreetmap.org/#map=19/${picked.s.point[1]}/${picked.s.point[0]}`}
                target="_blank"
                rel="noreferrer"
              >
                {t.view} ↗
              </a>
            </div>
          )}
          <div className="calls" key={`${p}:${index}:${all}`}>
            {pair.rows.map((call, i) => {
              if (!all && call.issue === 'match') return null
              const { a, b, s, note } = stopText(call)
              return (
                <button
                  className="call"
                  type="button"
                  key={`${String(call.a)}-${call.b}`}
                  ref={i === active ? chosen : null}
                  aria-pressed={active === i}
                  onClick={() => pick(i)}
                >
                  <span className="callTop">
                    <b className={call.issue}>
                      {t[call.issue]} {note}
                    </b>
                    <small>
                      {[
                        call.a !== undefined ? `GTFS ${call.a + 1}` : '',
                        call.b !== undefined ? `OSM ${call.b + 1}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </span>
                  <strong>{displayName(s.name) || t.stop}</strong>
                  <small>
                    {s.ref ? `#${s.ref}` : t.noRef}
                    {a && b && a.name.toLowerCase() !== b.name.toLowerCase() ? ` · ${b.name}` : ''}
                  </small>
                </button>
              )
            })}
            {(!pair.rows.length || (!pair.changes && !all)) && (
              <p className="pending">{pair.rows.length ? t.clean : t.noStops}</p>
            )}
          </div>
        </aside>
      </div>
    </section>
  )
}
