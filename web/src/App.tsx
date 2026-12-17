import { type CSSProperties, useEffect, useRef, useState } from 'react'
import type { Inventory, Line, Summary } from '../../shared/audit'
import { Comparison } from './Comparison'
import { base, type Config, cities, cityPath, dataDir, displayName, slug } from './data'
import { type Lang, Language, labels, useText } from './i18n'

const brand = (city: Config) => ({ '--accent': city.accent }) as CSSProperties
const city = cities.find((c) => c.id === slug(location.pathname, base))

function useJson<T>(url: string) {
  const [data, setData] = useState<{ url: string; value?: T; error?: boolean }>()
  useEffect(() => {
    const controller = new AbortController()
    fetch(url, { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status))
        return r.json()
      })
      .then((value) => setData({ url, value }))
      .catch(() => {
        if (!controller.signal.aborted) setData({ url, error: true })
      })
    return () => controller.abort()
  }, [url])
  return data?.url === url ? data : undefined
}

function Pending({ error }: { error?: boolean }) {
  const t = useText()
  return (
    <p role="status" className="pending">
      {error ? t.error : t.loading}{' '}
      {error && (
        <button type="button" onClick={() => location.reload()}>
          {t.retry}
        </button>
      )}
    </p>
  )
}

function CityCard({ config }: { config: Config }) {
  const t = useText()
  const info = useJson<Inventory>(`${dataDir(config)}index.json`)
  return (
    <a className="city card" href={cityPath(config)} style={brand(config)}>
      <img className="preview" src={`${dataDir(config)}preview.svg`} alt="" />
      <div className="cityBody">
        <div>
          <small>{config.agency}</small>
          <h2>{config.name}</h2>
        </div>
        <div className="enter" aria-hidden="true">
          →
        </div>
      </div>
      {info?.value && (
        <div className="cityStats">
          <span>
            {info.value.routes.filter((r) => r.patterns).length} {t.routes}
          </span>
          <span>
            {info.value.routes.reduce((sum, r) => sum + r.relations, 0)} {t.relations}
          </span>
        </div>
      )}
    </a>
  )
}
function Cities() {
  const t = useText()
  return (
    <main className="home">
      <div className="homeInner">
        <h1>{slug(location.pathname, base) ? t.unknown : t.choose}</h1>
        <p>{t.intro}</p>
        <section className="choices">
          {cities.map((config) => (
            <CityCard key={config.id} config={config} />
          ))}
        </section>
        <footer>
          <a href="https://github.com/YaroShkvorets/transit-audit">{t.source} ↗</a>
          <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>
        </footer>
      </div>
    </main>
  )
}

function Directory({ routes, current, choose }: { routes: Summary[]; current: Summary; choose: (s: Summary) => void }) {
  const t = useText()
  const [query, setQuery] = useState(''),
    [filter, setFilter] = useState(''),
    [sort, setSort] = useState('number')
  const selected = useRef<HTMLAnchorElement>(null)
  const term = query.trim().toLocaleLowerCase()
  const show = routes.filter(
    (r) => (!filter || filter === r.status) && `${r.ref} ${r.name}`.toLocaleLowerCase().includes(term),
  )
  if (sort === 'trips') show.sort((a, b) => b.trips - a.trips)
  if (sort === 'flags') show.sort((a, b) => b.changes - a.changes)
  if (term) show.sort((a, b) => Number(b.ref === term) - Number(a.ref === term))
  useEffect(() => {
    selected.current?.scrollIntoView({ block: 'nearest' })
  }, [])
  return (
    <aside className="directory">
      <div className="find">
        <input
          type="search"
          aria-label={t.search}
          placeholder={t.search}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="filters">
          <select aria-label={t.status} value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">
              {t.all} ({routes.length})
            </option>
            {[...new Set(routes.map((r) => r.status))].map((k) => (
              <option key={k} value={k}>
                {t[k]} ({routes.filter((r) => r.status === k).length})
              </option>
            ))}
          </select>
          <select aria-label={t.sort} value={sort} onChange={(e) => setSort(e.target.value)}>
            <option value="number">{t.number}</option>
            <option value="trips">{t.busiest}</option>
            <option value="flags">{t.most}</option>
          </select>
        </div>
      </div>
      <div className="counts">
        <span>
          {t.route} · {show.length}
        </span>
        <span>GTFS</span>
        <span>OSM</span>
      </div>
      <nav>
        {!show.length && <p className="pending">{t.noRoutes}</p>}
        {show.map((r) => (
          <a
            key={r.ref}
            href={`#${encodeURIComponent(r.ref)}`}
            className="routeItem"
            ref={current === r ? selected : null}
            aria-current={current === r}
            onClick={() => choose(r)}
          >
            <div>
              <b className="number">{r.ref}</b>
              <span className={`state ${r.status}`}>{t[r.status]}</span>
            </div>
            <span>{r.patterns || '–'}</span>
            <span>{r.relations || '–'}</span>
            <small>{displayName(r.name)}</small>
          </a>
        ))}
      </nav>
    </aside>
  )
}

function Inspector({ city, inventory }: { city: Config; inventory: Inventory }) {
  const t = useText()
  const [browse, setBrowse] = useState(false)
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const sync = () => setHash(location.hash)
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])
  const [ref, p, r] = hash.slice(1).split('/')
  const routes = inventory.routes
  const current =
    routes.find((s) => encodeURIComponent(s.ref) === ref) ??
    routes.find((s) => s.ref === city.initialRoute) ??
    routes[0]
  const data = useJson<Line>(dataDir(city) + current.file)
  return (
    <main className={`audit${browse ? ' browse' : ''}`}>
      <button className="browseToggle" type="button" onClick={() => setBrowse(!browse)}>
        {browse ? t.close : `☰ ${t.all}`}
      </button>
      <Directory routes={routes} current={current} choose={() => setBrowse(false)} />
      {data?.value ? (
        <Comparison
          key={current.ref}
          city={city}
          summary={current}
          line={data.value}
          initial={Number(p)}
          osmId={Number(r)}
        />
      ) : (
        <Pending error={data?.error} />
      )}
    </main>
  )
}
function Network({ config, lang }: { config: Config; lang: Lang }) {
  const t = useText()
  const { value, error } = useJson<Inventory>(`${dataDir(config)}index.json`) ?? {}
  const guide = useRef<HTMLDialogElement>(null)
  if (!value) return <Pending error={error} />
  return (
    <>
      <div className="meta">
        <span>
          {t.schedule}{' '}
          <b>
            {value.from} – {value.to}
          </b>
        </span>
        <span>
          OSM <b>{value.osmDate.slice(0, 10)}</b>
        </span>
        <a href={`${dataDir(config)}routes.csv`} download>
          {t.csv} ↓
        </a>
        <button type="button" onClick={() => guide.current?.showModal()}>
          {t.help}
        </button>
      </div>
      <dialog ref={guide}>
        <button type="button" className="close" onClick={() => guide.current?.close()}>
          {t.close}
        </button>
        <h2>{t.help}</h2>
        <p>{t.notes}</p>
        <p>{t.reading}</p>
        <p>{t.editing}</p>
        <hr />
        <p>
          <a href={config.home}>{config.agency} ↗</a> · <a href={config.gtfs}>GTFS ↓</a> ·{' '}
          <a href={config.osm}>OSM ↓</a>
        </p>
        <p>
          {config.credit[lang]}
          {lang === 'fr' ? ' : ' : ': '}
          {value.feedDate}.
        </p>
        <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>
      </dialog>
      <Inspector city={config} inventory={value} />
    </>
  )
}

export function App() {
  const [lang, setLang] = useState<Lang>(() => {
    try {
      const saved = localStorage.getItem('language')
      if (saved === 'fr' || saved === 'en') return saved
    } catch {}
    return navigator.language.startsWith('fr') ? 'fr' : 'en'
  })
  const t = labels[lang]
  useEffect(() => {
    document.documentElement.lang = lang
    document.title = (city ? `${city.name} · ` : '') + t.brand
    try {
      localStorage.setItem('language', lang)
    } catch {}
  }, [lang, t])
  return (
    <Language.Provider value={lang}>
      <div className="app" style={city ? brand(city) : undefined}>
        <header>
          <a className="brand" href={base} title={t.allCities}>
            <img src={`${base}mark.svg`} alt="" />
            <strong>{t.brand}</strong>
          </a>
          {city && (
            <a href={base} className="currentCity">
              {city.name} <span>{city.agency}</span> ▾
            </a>
          )}
          <button type="button" className="language" onClick={() => setLang(lang === 'en' ? 'fr' : 'en')}>
            {t.language}
          </button>
        </header>
        {city ? <Network config={city} lang={lang} /> : <Cities />}
      </div>
    </Language.Provider>
  )
}
