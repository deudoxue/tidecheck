import { lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/compat'
import { Surface } from './Surface.jsx'
import { Skeleton } from './Skeleton.jsx'
import { render } from 'preact'
import '@fontsource-variable/inter'
import { Coin } from './Coin.jsx'
import {
  ChartScatter,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleHelp,
  Copy,
  Info,
  Layers3,
  Moon,
  RefreshCw,
  BookOpen,
  FilePenLine,
  PanelsTopLeft,
  Newspaper,
  ChartNoAxesCombined,
  LayoutList,
  Droplets,
  ScanSearch,
  Compass,
  Star,
  Sun,
  X,
} from 'lucide-preact'
import './style.css'
import './workspace.css'
import { analyze, compact, pct, series, stamp, time, usd } from './analytics.js'
import { Breadth } from './charts.jsx'
import { Brief, StickyMarket, useVisit } from './Pulse.jsx'
import Explorer from './Explorer.jsx'
import './pulse.css'
import { joinHistory, longWindow, periods } from '../lib/calendar.js'
import { parseView, permalink, reportText, research, withLiquidity } from './research.js'
import { useSnapshot } from './useSnapshot.js'
import { sectors } from '../lib/universe.js'
const Chart = lazy(() => import('./Chart.jsx'))
const MarketMaps = lazy(() => import('./MarketMaps.jsx'))
const Validation = lazy(() => import('./Validation.jsx'))
const ResearchGuide = lazy(() => import('./ResearchGuide.jsx'))
const DailyStory = lazy(() => import('./DailyStory.jsx'))
const Policies = lazy(() => import('./Policies.jsx'))
const storyTitle = 'Today’s story'
const policies = ['Privacy policy', 'Terms of use']
const Coverage = lazy(() => import('./Coverage.jsx'))
const guideTitle = 'Research guide'
const coverageTitle = 'Data coverage'
const tour = new URL(location.href).searchParams.get('tour') === '1'
const jupiter = 'jupiter-exchange-solana'
const Candles = lazy(() => import('./Candles.jsx'))
const Intelligence = lazy(() => import('./Intelligence.jsx'))
const ResearchReport = lazy(() =>
  import('./ResearchReport.jsx').then((m) => ({ default: m.ResearchReport })),
)
const Trends = lazy(() => import('./Trends.jsx').then((m) => ({ default: m.Trends })))
const Liquidity = lazy(() => import('./Liquidity.jsx').then((m) => ({ default: m.Liquidity })))
const CommandCenter = lazy(() =>
  import('./CommandCenter.jsx').then((m) => ({ default: m.CommandCenter })),
)
const loadChain = () => import('./ChainDesk.jsx')
const Discovery = lazy(() => loadChain().then((m) => ({ default: m.Discovery })))
const TokenFlow = lazy(() => loadChain().then((m) => ({ default: m.TokenFlow })))
const embed = new URL(location.href).searchParams.get('embed') === '1'

const initial = parseView(location.href)
const views = [
  ['Tokens', LayoutList],
  ['Intelligence', ScanSearch],
  ['Maps', ChartScatter],
  ['Sector rotation', ChartNoAxesCombined],
  ['Liquidity', Droplets],
  ['Discover', Compass],
]

const apiLink = 'https://www.coingecko.com/en/api/'
const delta = (n) => (n > 0 ? 'green' : n < 0 ? 'red' : '')
const noun = (n) => (n === 1 ? 'token' : 'tokens')

function Source({ pro }) {
  return (
    <small className="source">
      Powered by{' '}
      <a href={apiLink} target="_blank" rel="noreferrer">
        CoinGecko API
      </a>
      {!pro && (
        <>
          {' '}
          · On-chain data provided by{' '}
          <a href="https://www.geckoterminal.com" target="_blank" rel="noreferrer">
            GeckoTerminal
          </a>
        </>
      )}
    </small>
  )
}

function Select({ value, options, onChange, label, icon }) {
  return (
    <label className="select">
      {icon}
      {value}
      <ChevronDown size={15} />
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </label>
  )
}

function DataStatus({ feed, children }) {
  return feed.error ? (
    <div className="panel empty" role="alert">
      Data unavailable. <button onClick={feed.refresh}>Retry</button>
    </div>
  ) : (
    <Skeleton>{children}</Skeleton>
  )
}

function Modal({ title, close, children }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={close}
      aria-labelledby="modal-title"
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="modal-content">
        <div className="between">
          <h2 id="modal-title">{title}</h2>
          <button className="icon" onClick={close} aria-label="Close">
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

function Methodology() {
  return (
    <div className="method">
      <h3>Which tokens count?</h3>
      <p>
        A fixed editorial list of 60 Solana mints across DeFi, Memes, DePIN, AI, Gaming and Infra. Each
        token belongs to one sector. This is a sample, not a network-wide index. Missing or incomplete
        price histories are excluded.
      </p>
      <h3>Basket vs. SOL</h3>
      <p>
        Each line starts at zero. For 24H and 7D the final return is CoinGecko’s USD quote. Sparkline
        times are approximate UTC (hourly, sampled every four hours on the weekly overview). The 30D and
        90D windows use aligned UTC midnight prices, excluding incomplete histories. Price and volume
        columns are current even when returns end at midnight. Global prices can differ from Solana DEX
        trades. Candles use onchain prices and volume, not global quotes.
      </p>
      <p>
        Equal weight gives each token one vote. Reserve weight scales each return by its share of current
        token-side Solana reserves. Missing or zero reserves carry no weight. This is a snapshot
        comparison, not a backtest.
      </p>
      <h3>How is the market regime determined?</h3>
      <p>
        These are descriptive rules for this selection, not forecasts. At least five tokens must
        carry positive weight. Count each of those once by USD direction, not performance vs SOL.
        Flat returns count in the denominator only.
      </p>
      <p>
        At +0.5% or more, a rally is broad if at least 60% rose and no single token supplied half of
        weighted gains before losses. Otherwise the rally is concentrated.
      </p>
      <p>
        At −0.5% or less, defensive rotation takes priority if the mean return at $1M or more in
        reserves beats the smaller cohort by at least 2 percentage points, with at least three
        observed tokens in each. This is a proxy, not evidence of fund flows. Otherwise, a fall
        across at least 60% is a broad decline. Other outcomes are mixed.
      </p>
      <h3>Rally Fragility Index</h3>
      <p>
        From +0.5%, Intelligence averages five equally weighted stresses: the top three shares of gross
        gains combined, the fraction not beating SOL, the return lost without the largest positive contributor,
        the absolute breadth gap across reserve cohorts, and sensitivity to reserve weighting. Inspect
        each formula and its impact under Verify calculation. Higher means more fragile, not more likely to fall.
      </p>
      <h3>What if one token were missing?</h3>
      <p>
        Market brief removes each token in turn and rescales the remaining weights. It prioritizes
        a clear reversal against SOL, otherwise the largest change. The breadth split still uses the full
        selection.
      </p>
      <h3>Market breadth</h3>
      <p>
        Every token that strictly beats SOL counts once, independent of chart weighting. A token can beat
        SOL and still lose money. “vs SOL” is the difference in percentage points (pp).
      </p>
      <h3>Why split at $1M?</h3>
      <p>
        The $1M split keeps reports and regime comparisons consistent. Change the reserves selector
        for an exploratory fixed or percentile split; percentiles use nearest rank among observed
        reserves and include ties in the upper group.
        Reserves cover the token’s side of all indexed Solana pools, not both sides or executable depth.
        Missing reserves enter neither group. DEX volume is always the past 24 hours.
      </p>
      <h3>Rolling breadth & rotation</h3>
      <p>
        Rolling breadth compares each token’s trailing 24-hour return to SOL, across the available week
        of hourly samples. Rotation compares sectors across the full basket, even when the chart is
        filtered to one sector. Both use daily windows independently of the 7D / 24H switch.
      </p>
      <h3>Liquidity divergence</h3>
      <p>
        We compare global USD prices with daily USD TVL for individual Raydium pools. A rising price with
        falling TVL is a divergence, not proof of withdrawals. TVL includes both sides of that pool and
        is different from token reserves across Solana.
      </p>
      <p>
        Quotes refresh every five minutes. Watchlists stay on this device unless you share a basket link.
        Not investment advice.
      </p>
    </div>
  )
}

function Token({ token: t }) {
  return (
    <div className="token">
      <Coin id={t.id} />
      <b>{t.symbol}</b>
      <span>{t.name}</span>
    </div>
  )
}

function Details({ token: t, period, stats, pro, openGuide, showCandles, sol, fetched }) {
  const [candles, setCandles] = useState(showCandles)
  const valid = Number.isFinite(t[period]) && stats
  const chart = valid && (longWindow(period) || !(t.missingSpark || sol.missingSpark))
    ? (stats.endpointsOnly ? analyze([t], sol, period, false) : stats) : null
  return (
    <>
      <div className="detail-price">
        {usd(t.price)}{' '}
        <span className={delta(t.change)}>
          {valid ? `${pct(t.change)} · ${period}` : `No complete ${period} history`}
        </span>
      </div>
      <div className="venue-quotes">
        <div>Global USD<b>{usd(t.price)}</b><small>Updated {stamp(t.updated)}</small></div>
        <div>Solana DEX<b>{usd(t.onchainPrice)}</b><small>{t.onchainPrice ? `Retrieved ${stamp(fetched)}` : 'Quote unavailable'}</small></div>
        <div>DEX vs global<b>{t.onchainPrice ? pct(100 * (t.onchainPrice / t.price - 1)) : '—'}</b><small>Not an execution price</small></div>
      </div>
      <div className="switch detail-mode">
        <button aria-pressed={!candles} onClick={() => setCandles(false)}>
          Global return
        </button>
        <button aria-pressed={candles} onClick={() => pro ? setCandles(true) : openGuide('pool')}>
          Solana OHLCV
        </button>
      </div>
      <Surface name="Price chart" key={candles ? 'candles' : 'global'}>
        {candles ? (
          <Candles key={`${t.id}:${period}`} id={t.id} symbol={t.symbol} period={period} />
        ) : (
          chart ? (
            <Chart label={t.symbol} line={t.line} benchmark={chart.benchmark}
              period={period} times={chart.times} approximate={chart.approximate} />
          ) : <p className="feed-note">No complete {period} path for this comparison.</p>
        )}
      </Surface>
      <dl>
        {[
          ['Solana token reserves', usd(t.reserve)],
          ['24h Solana DEX volume', usd(t.volume)],
          ['Market price updated', stamp(t.updated)],
        ].map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
        {t.pool && (
          <div>
            <dt>Top pool · both sides</dt>
            <dd>
              <a
                href={`https://www.geckoterminal.com/solana/pools/${t.pool.address}`}
                target="_blank"
                rel="noreferrer"
              >
                {t.pool.name} · {compact(t.pool.reserve)} <ArrowUpRight />
              </a>
            </dd>
          </div>
        )}
        <div>
          <dt>Solana mint</dt>
          <dd>
            <a href={`https://solscan.io/token/${t.mint}`} target="_blank" rel="noreferrer">
              {t.mint.slice(0, 6)}…{t.mint.slice(-6)} <ArrowUpRight />
            </a>
          </dd>
        </div>
      </dl>
      <Surface name="Onchain activity">
        {pro ? <TokenFlow token={t} fetched={fetched} /> : (
          <p className="feed-note">Public data · Live Solana candles, holders and swaps need Analyst access on the server.{' '}
            <button onClick={() => openGuide('pool')}>See Jupiter example</button>
          </p>
        )}
      </Surface>
    </>
  )
}

function Reading({ children }) {
  return <span key={children} className="reading">{children}</span>
}

function readPreference(name) {
  try {
    const value = localStorage.getItem(name)
    if (name !== 'tideStars') return value
    const ids = JSON.parse(value)
    if (Array.isArray(ids)) return ids.filter((id) => typeof id === 'string')
  } catch {
    // Embedded readers may block all storage.
  }
  return null
}

function App() {
  const market = useSnapshot('/api/market')
  const { error, loading, refresh } = market
  const [tab, setTab] = useState('Tokens')
  const [showCharts, setShowCharts] = useState(() => embed || tour || readPreference('tideCharts') !== 'hidden')
  const [modal, setModal] = useState(tour && !embed ? guideTitle : null)
  const [example, setExample] = useState('breadth')
  const [showCandles, setShowCandles] = useState(false)
  const [dailyRecap, setDailyRecap] = useState(false)
  function openGuide(id) {
    setExample(id)
    setModal(guideTitle)
  }
  function closeModal() {
    setModal(null)
    setShowCandles(false)
    setDailyRecap(false)
  }
  const [dense, setDense] = useState(() => readPreference('tideDensity') === 'compact')
  const [unsaved, setUnsaved] = useState(false)
  const [light, setLight] = useState(() => readPreference('theme') === 'light')
  const toggleDensity = useCallback(() => setDense((value) => !value), [])
  useEffect(() => {
    if (embed) return
    try {
      localStorage.tideDensity = dense ? 'compact' : 'comfortable'
      localStorage.theme = light ? 'light' : 'dark'
      localStorage.tideCharts = showCharts ? 'visible' : 'hidden'
    } catch {
      setUnsaved(true)
    }
  }, [dense, light, showCharts])
  const [stars, setStars] = useState(() => readPreference('tideStars') ?? [])
  const [watch, setWatch] = useState(false)
  const [shared, setShared] = useState(initial.basket)
  const [period, setPeriod] = useState(initial.period)
  const [sector, setSector] = useState(initial.sector)
  const [weight, setWeight] = useState(initial.weight)
  const [copied, setCopied] = useState('')
  const deep = tab === 'Intelligence'
  const requested = deep || tab === 'Liquidity' || modal === 'Share report' || modal === storyTitle
  const policy = policies.includes(modal)
  const needHourly = requested || tab === 'Sector rotation' ||
    (modal && !policy && !['Methodology', coverageTitle, guideTitle, 'Market regime'].includes(modal))
  const publicMode = market.data?.pro === false
  const hourly = useSnapshot('/api/market?part=hourly', !!needHourly && market.verified)
  const historyFeed = useSnapshot('/api/liquidity', requested && market.verified)
  const days = useSnapshot('/api/history', market.verified && !publicMode && (longWindow(period) || requested || tab === 'Maps'))
  const archive = useSnapshot('/api/market?part=observations', deep && market.verified)
  const liquidity = historyFeed.error ? null : historyFeed.data
  const scanning = (historyFeed.loading && !liquidity) || (requested && !publicMode && days.loading && !days.data)
  const latest =
    hourly.data && (hourly.verified || !market.verified) && hourly.data.pro === market.data?.pro && hourly.data.fetched >= market.data.fetched
      ? hourly.data
      : market.data
  const daily = !publicMode && (days.verified || !market.verified) ? days.data : null
  const data = useMemo(() => latest && joinHistory(latest, daily), [latest, daily])
  const cached = !market.verified || error || (longWindow(period) && !!daily && !days.verified)
  const previous = useVisit(data, !embed && !cached)
  useEffect(() => {
    document.documentElement.classList.toggle('light', light)
  }, [light])
  const toggle = useCallback(
    (id) => {
      const next = stars.includes(id) ? stars.filter((s) => s !== id) : [...stars, id]
      try {
        localStorage.tideStars = JSON.stringify(next)
      } catch {
        setUnsaved(true)
      }
      setStars(next)
    },
    [stars],
  )
  function navigate(toWatch) {
    setShared(null)
    setWatch(toWatch)
    setTab('Tokens')
    setSector('All sectors')
  }
  const basket = watch ? stars : shared
  const view = useMemo(() => ({ period, sector, weight, basket }), [period, sector, weight, basket])
  const link = useMemo(() => permalink(location.href, view), [view])
  useEffect(() => {
    if (embed) return
    // Private watchlists only enter a URL when their owner actively shares a link.
    const address = watch ? permalink(location.href, { ...view, basket: null }) : link
    history.replaceState(null, '', address)
    document.title = `${watch ? 'Watchlist' : shared ? 'Custom basket' : 'Solana'} · ${sector} · ${period} vs SOL | Tidecheck`
  }, [view, watch, link])
  const study = useMemo(() => data && research(data, view, cached), [data, view, cached])
  const result = useMemo(
    () => (study?.model && requested ? withLiquidity(study, liquidity, scanning) : study),
    [study, liquidity, scanning, requested],
  )
  const stats = result?.stats
  const plot = useMemo(() => {
    if (!stats?.endpointsOnly) return stats
    if (data.sol.missingSpark) return null
    const matched = stats.rows.filter(t => !t.missingSpark)
    if (!matched.length || (stats.useReserves && !matched.some(t => t.reserve > 0))) return null
    return analyze(matched, data.sol, period, stats.useReserves)
  }, [stats, data, period])
  const count = stats?.all.total ?? 0
  const spread = stats && stats.line.at(-1) - stats.benchmark.at(-1)
  const detail = useMemo(() => {
    if (!modal || !data) return null
    const row = stats?.rows.find((t) => t.id === modal)
    if (row) return row
    const token = data.tokens.find((t) => t.id === modal)
    if (!token) return null
    return {
      ...token,
      change: token[period],
      line: Number.isFinite(token[period]) ? series(token, period) : null,
    }
  }, [modal, data, stats, period])
  const scrollToAnalysis = useRef(false)
  useEffect(() => {
    if (!stats || !scrollToAnalysis.current) return
    scrollToAnalysis.current = false
    document.getElementById('analysis')?.scrollIntoView()
  }, [tab, stats, modal])
  function openExample(id) {
    closeModal()
    if (id === 'report') {
      setModal('Share report')
      return
    }
    navigate(false)
    setShowCharts(true)
    setWeight(id === 'history' ? 'Reserve weight' : 'Equal weight')
    setPeriod(id === 'history' ? '90D' : '7D')
    if (id === 'pool') {
      setShowCandles(true)
      setModal(jupiter)
    } else if (id === 'discover' || id === 'history') {
      run('tab', id === 'history' ? 'Intelligence' : 'Discover')
    } else window.scrollTo(0, 0)
  }
  function run(action, value) {
    switch (action) {
      case 'overview':
        navigate(false)
        break
      case 'watchlist':
        navigate(true)
        break
      case 'method':
        setModal('Methodology')
        break
      case 'density':
        toggleDensity()
        break
      case 'theme':
        setLight((v) => !v)
        break
      case 'period':
        if (publicMode && longWindow(value)) openGuide('history')
        else setPeriod(value)
        break
      case 'sector':
        setSector(value)
        break
      case 'report':
        if (stats) setModal('Share report')
        break
      case 'token':
        setModal(value)
        break
      case 'tab':
        if (publicMode && value === 'Discover') return openGuide('discover')
        scrollToAnalysis.current = true
        setTab(value)
        break
      case 'search':
        if (!stats) navigate(false)
        setTab('Tokens')
        requestAnimationFrame(() => document.querySelector('.explorer .search input')?.focus())
        break
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(reportText(result, data, link, true))
      setCopied('Copied')
    } catch {
      setModal('Share report')
    }
    setTimeout(() => setCopied(''), 2500)
  }
  const method = () => setModal('Methodology')
  const info = (
    <button className="icon info" onClick={method} aria-label="View methodology">
      <Info />
    </button>
  )
  const retry = (
    <button
      className="icon refresh"
      title="Refresh data (5 min cache)"
      aria-label="Refresh data"
      disabled={loading}
      onClick={refresh}
    >
      <RefreshCw className={loading ? 'spin' : ''} />
    </button>
  )
  const freshness = data && (
    <span className="freshness">
      <i className={cached ? 'benchmark' : 'green'} />
      <span title={`Server retrieval ${stamp(data.fetched)} · SOL quote ${stamp(data.sol.updated)}`}>
        {cached ? `Cached ${stamp(data.fetched)}` : daily && longWindow(period) ? `Close ${stamp(daily.end)}` : `SOL ${time(data.sol.updated)}`}
      </span> {retry}
    </span>
  )
  const awaitingDaily = longWindow(period) && !daily
  const graph = stats && (
    <Surface name="Performance chart">
      {stats.endpointsOnly && <p className="feed-note">
        Full basket {pct(stats.line.at(-1))} vs SOL {pct(stats.benchmark.at(-1))}.{' '}
        {plot ? `Chart only: ${plot.all.total}/${count} complete paths, reweighted.` : 'No complete path for comparison.'}
      </p>}
      {plot && <Chart
        label={plot === stats ? 'Basket' : 'Matched'}
        line={plot.line}
        benchmark={plot.benchmark}
        rows={plot.rows}
        publicReserves={publicMode && plot.useReserves}
        times={plot.times}
        approximate={plot.approximate}
        period={period}
        embed={embed}
      />}
      {embed && !plot && <Source pro={data.pro} />}
    </Surface>
  )
  if (embed)
    return (
      <main className="embed">
        {stats ? (
          <>
            <h1>{result.title}</h1>
            <p>
              {stats.useReserves ? 'Reserve' : 'Equal'} weight · {stamp(data.fetched)}{' '}
              {cached ? '· Cached' : ''}
            </p>
            {graph}
            <footer className="between">
              <a href={link} target="_blank" rel="noreferrer">
                Open Tidecheck <ArrowUpRight />
              </a>
            </footer>
          </>
        ) : publicMode && awaitingDaily ? (
          <p>Daily closes require Analyst access on the server. <a href="/?period=7D">Compare 7D</a></p>
        ) : !data || awaitingDaily ? (
          <DataStatus feed={data ? days : market}>Loading market…</DataStatus>
        ) : (
          <p>No complete observations for this selection.</p>
        )}
      </main>
    )
  return (
    <>
      <a className="skip" href={stats ? '#analysis' : '#market'}>Skip to market analysis</a>
      <header>
        <div className="wrap between">
          <button className="brand" onClick={() => navigate(false)}>
            <img src="/tide.svg" width="32" height="32" alt="" />
            Tidecheck
          </button>
          <nav aria-label="Main">
            <button aria-pressed={!watch} onClick={() => navigate(false)}>
              <PanelsTopLeft aria-hidden="true" />Overview
            </button>
            <button aria-pressed={watch} onClick={() => navigate(true)}>
              <Star aria-hidden="true" />
              Watchlist{stars.length > 0 && <span className="badge">{stars.length}</span>}
            </button>
            <button onClick={method}><BookOpen aria-hidden="true" />Methodology</button>
            <button onClick={() => openGuide('breadth')}><CircleHelp aria-hidden="true" />Guide</button>
          </nav>
          <div className="right">
            <Surface name="Shortcuts" quiet>
              <CommandCenter
                data={cached ? null : data}
                stats={cached ? null : stats}
                view={view}
                tab={tab}
                dense={dense}
                run={run}
              />
            </Surface>
            <button
              className="icon theme"
              onClick={() => setLight(!light)}
              aria-label="Toggle color theme"
              title={`Switch to ${light ? 'dark' : 'light'} theme`}
            >
              {light ? <Moon /> : <Sun />}
            </button>
            <button className="primary studio-launch" aria-label="Research Studio" title="Research Studio"
              disabled={!stats || cached} onClick={() => setModal('Share report')}>
              <FilePenLine aria-hidden="true" /> <span><span>Research </span>Studio</span>
            </button>
          </div>
        </div>
      </header>
      <main className={`wrap ${dense ? 'compact' : ''}`} id="market" tabIndex="-1">
        <div className="heading">
          <div className="instrument">
            <Coin id="solana" />
            <div className="page-title">
              <h1>{watch ? 'Your watchlist' : shared ? 'Shared basket' : 'Solana markets'}</h1>
              <div className="status">
                {stats ? (
                  <button className="coverage-link" title="Sources and coverage" aria-haspopup="dialog"
                    data-partial={count < result.selected || result.reserves < count || undefined}
                    aria-label={`Data coverage: ${count}/${result.selected} ${noun(result.selected)} · ${result.reserves}/${count} reserves`}
                    onClick={() => setModal(coverageTitle)}>
                    {count}/{result.selected} {noun(result.selected)} · {result.reserves}/{count} reserves <Info aria-hidden="true" />
                  </button>
                ) : data ? awaitingDaily ? 'Daily history' : 'No eligible tokens' : error ? 'Market unavailable' : 'Retrieving quotes…'}
              </div>
            </div>
          </div>
          {data && (
            <div className="market-tape">
              <div className="sol">
                <small>SOL<span className="quote-currency">/USD</span> · 24h</small>
                <div><b><Reading>{usd(data.sol.price)}</Reading></b>
                  <span className={delta(data.sol['24H'])}><Reading>{pct(data.sol['24H'])}</Reading></span>
                </div>
              </div>
              {stats && <>
                <div className="spread" title="Basket return minus SOL return, in percentage points">
                  <small>{period} <span className="spread-basket">basket </span>vs SOL</small>
                  <b className={delta(spread)}><Reading>{pct(spread).slice(0, -1)}</Reading> pp</b>
                </div>
                <div className="regime">
                  <small>Market regime</small>
                  <button className="regime-link" title="View evidence and classification rules" aria-haspopup="dialog"
                    onClick={() => setModal('Market regime')}>{result.regime.title} <ChevronRight aria-hidden="true" /></button>
                </div>
              </>}
            </div>
          )}
          <div className="controls">
            <Select label="Sector" value={sector} options={['All sectors', ...Object.keys(sectors)]}
              onChange={setSector} icon={<Layers3 aria-hidden="true" />} />
            <div className="time-controls">
              <div className="switch" role="group" aria-label="Return period">
                {periods.map((p) => (
                  <button key={p} aria-pressed={period === p} onClick={() => run('period', p)}>{p}</button>
                ))}
              </div>
              <button className="secondary chart-toggle" aria-label="Charts" aria-expanded={showCharts}
                title={showCharts ? 'Hide charts and focus on the table' : 'Show charts and market brief'}
                disabled={!stats} onClick={() => setShowCharts(value => !value)}>
                <ChartNoAxesCombined aria-hidden="true" /><span>Charts</span>
                {showCharts ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
              </button>
            </div>
          </div>
        </div>
        {!data ? (
          <>
            {error ? <>
              <DataStatus feed={market} />
              <button className="secondary" onClick={() => openGuide('breadth')}>Browse historical examples</button>
            </> : (
              <div className="opening-market">
                <div className="panels">
                  <Skeleton>Loading Solana markets…</Skeleton>
                  <Skeleton>Checking market breadth…</Skeleton>
                </div>
                <Skeleton>Loading token explorer…</Skeleton>
              </div>
            )}
          </>
        ) : (
          <>
            {unsaved && (
              <p role="status" className="notice">
                Storage unavailable. Settings and watchlist changes last for this session only.
              </p>
            )}
            {error && (
              <p className="notice">Refresh unavailable. Showing the last successful snapshot. {!stats && retry}</p>
            )}
            {publicMode && !cached && (
              <p className="public-note">Public data · Analyst features require server access.{' '}
                <button onClick={() => openGuide('history')}>View dated examples</button>
              </p>
            )}
            {shared && (
              <p className="shared-note">
                Viewing a shared selection with current prices. Stars update only your own watchlist.{' '}
                <button onClick={() => navigate(false)}>Open full market</button>
              </p>
            )}
            {awaitingDaily && publicMode ? (
              <div className="panel empty">
                Daily closes are unavailable on this server.
                <button onClick={() => openGuide('history')}>See historical example</button>
                <button onClick={() => setPeriod('7D')}>View 7D</button>
              </div>
            ) : awaitingDaily ? (
              <DataStatus feed={days}>Aligning daily observations across Solana markets…</DataStatus>
            ) : stats ? (
              <>
                <StickyMarket data={data} stats={stats} period={period} title={watch ? 'Watchlist' : shared ? 'Shared basket' : sector} cached={cached} />
                {longWindow(period) && (
                  <p className="period-note">
                    {count}/{result.selected} selected tokens with complete history · Returns through{' '}
                    {stamp(data.sol.dailyEnd)} · Current prices and reserves
                  </p>
                )}
                <div className="panels" hidden={!showCharts}>
                  <section className="panel performance">
                    <div className="between">
                      <h2>Relative performance {info}</h2>
                      {showCharts && freshness}
                      {stats.totalReserve > 0 && (
                        <Select
                          label="Basket weighting"
                          value={weight}
                          options={['Equal weight', 'Reserve weight']}
                          onChange={setWeight}
                        />
                      )}
                    </div>
                    {graph}
                  </section>
                  <section className="panel breadth">
                    <div className="between">
                      <h2>Market breadth {info}</h2>
                      <span className="breadth-window">{period} · {count} {noun(count)}</span>
                    </div>
                    <Breadth {...stats} />
                  </section>
                </div>
                <section className="brief" hidden={!showCharts}>
                  <h3>
                    <Newspaper aria-hidden="true" />
                    <span>Market brief<small>{result.quality}</small></span>
                  </h3>
                  <Brief result={result} period={period} sol={data.sol} previous={previous} />
                  <button className="open-report" aria-label="Explore today’s story" disabled={cached}
                    title="Explore today’s story · resets to the full 24H basket" onClick={() => {
                      navigate(false)
                      setWeight('Equal weight')
                      setPeriod('24H')
                      setModal(storyTitle)
                    }}>
                    Today’s story <ArrowUpRight aria-hidden="true" />
                  </button>
                  <button
                    className="icon"
                    disabled={cached}
                    aria-label="Copy brief"
                    title="Copy brief"
                    onClick={copy}
                  >
                    {copied ? <Check /> : <Copy />}
                  </button>
                </section>
                {!showCharts && <div className="compact-status">
                  {freshness}
                  <span>{stats.useReserves ? 'Reserve weight' : 'Equal weight'} · {result.quality}</span>
                </div>}
                <div className="section-nav" id="analysis" tabIndex="-1">
                  <div role="group" aria-label="Market analysis">
                    {views.map(([name, Icon]) => (
                      <button key={name} aria-label={name} aria-pressed={tab === name} onClick={() =>
                        publicMode && name === 'Discover' ? openGuide('discover') : setTab(name)}>
                        <Icon aria-hidden="true" />
                        {name === 'Sector rotation' ? <span><span className="sector-prefix">Sector </span>rotation</span> : name}
                      </button>
                    ))}
                  </div>
                  {result.fragility.score != null && <button className="rally-link" onClick={() => run('tab', 'Intelligence')}>
                    Rally fragility <b>{result.fragility.score}/100</b> <ChevronRight aria-hidden="true" />
                  </button>}
                  <Source pro={data.pro} />
                </div>
                <Surface key={tab} name={tab}>
                  {tab === 'Tokens' ? (
                    <Explorer
                      key={`${watch ? 'watch' : shared ? 'shared' : 'overview'}:${sector}`}
                      Token={Token}
                      Select={Select}
                      rows={stats.rows}
                      fetched={data.fetched}
                      previous={previous}
                      cached={cached}
                      stars={stars}
                      toggle={toggle}
                      open={setModal}
                      period={period}
                      dense={dense}
                      toggleDensity={toggleDensity}
                    />
                  ) : tab === 'Discover' ? (
                    publicMode ? <button className="secondary" onClick={() => openGuide('discover')}>View discovery example</button>
                      : <Discovery sol={data.sol} fetched={data.fetched} cached={cached} onToken={setModal} />
                  ) : tab === 'Maps' ? (
                    <MarketMaps result={result} data={data} period={period} onToken={setModal} onSector={setSector}
                      loading={days.loading && !daily} publicMode={publicMode} openGuide={openGuide} retry={days.refresh} />
                  ) : !result.model ? (
                    <DataStatus feed={cached ? market : hourly}>Loading hourly market history…</DataStatus>
                  ) : deep ? (
                    <Intelligence
                      result={result}
                      cached={cached}
                      period={period}
                      fetched={data.fetched}
                      sol={data.sol}
                      scanning={scanning}
                      publicMode={publicMode}
                      openGuide={openGuide}
                      loading={days.loading}
                      error={days.error}
                      retry={days.refresh}
                    >
                      <Surface name="Historical validation">
                        <Validation result={result} view={view} data={data}
                          observations={archive.data && archive.data.pro === data.pro ? archive.data.observations : []}
                          loading={archive.loading} error={archive.error} retry={archive.refresh} />
                      </Surface>
                    </Intelligence>
                  ) : tab === 'Sector rotation' ? (
                    <Trends model={result.model} sector={sector} onSector={setSector} />
                  ) : (
                    <Liquidity scan={result.scan} loading={scanning} onToken={setModal}
                      retry={historyFeed.error ? historyFeed.refresh : undefined} />
                  )}
                </Surface>
              </>
            ) : (
              <section className="panel empty">
                <Star />{' '}
                {longWindow(period) && basket?.length !== 0 ? (
                  <>
                    No complete {period} series for this selection.{' '}
                    <button onClick={() => setPeriod('7D')}>View 7D</button>
                  </>
                ) : sector !== 'All sectors' ? (
                  <>
                    No available tokens in {sector}.{' '}
                    <button onClick={() => setSector('All sectors')}>Show all sectors</button>
                  </>
                ) : (
                  <>
                    {shared
                      ? 'This link contains no available tokens.'
                      : 'Star tokens in the explorer to compare your own basket.'}{' '}
                    <button onClick={() => navigate(false)}>Explore tokens</button>
                  </>
                )}
              </section>
            )}
          </>
        )}
        <footer className="between policy-links">
          {data && <Source pro={data.pro} />}
          <div>
            <button onClick={method}><CircleHelp /> How it works</button>
            {policies.map((title) => <button key={title} onClick={() => setModal(title)}>{title}</button>)}
          </div>
          <span>For research only. Not financial advice.</span>
        </footer>
      </main>
      {(detail || policy || modal === 'Methodology' || modal === guideTitle ||
        (stats && ['Share report', storyTitle, coverageTitle, 'Market regime'].includes(modal))) && (
        <Modal key={modal}
          title={
            detail ? <Token token={detail} /> : modal === 'Share report' ? 'Research Studio' : modal
          }
          close={closeModal}
        >
          <Surface name={detail ? 'Token details' : modal}>
            {policy ? (
              <Policies privacy={modal === policies[0]} show={setModal} />
            ) : modal === storyTitle ? (
              cached || !result.model ? (
                <DataStatus feed={cached ? market : hourly}>Checking the latest observations…</DataStatus>
              ) : (
                <DailyStory result={result} fetched={data.fetched} scanning={scanning} open={setModal}
                  report={() => { setDailyRecap(true); setModal('Share report') }} />
              )
            ) : modal === guideTitle ? (
              <ResearchGuide initial={example} available={!cached} hasStudy={!!stats}
                hasJupiter={data?.tokens.some((t) => t.id === jupiter)} pro={data?.pro} run={openExample} />
            ) : modal === coverageTitle ? (
              <Coverage data={data} result={result} period={period} cached={cached} openGuide={openGuide} />
            ) : modal === 'Market regime' ? (
              <div className="method">
                <h3>{result.regime.title} · {period}</h3>
                <p>{result.regime.body}</p>
                <button className="secondary" onClick={method}>Classification rules</button>
              </div>
            ) : modal === 'Methodology' ? (
              <Methodology />
            ) : modal === 'Share report' ? (
              cached ? (
                <DataStatus feed={market}>Verifying market quotes…</DataStatus>
              ) : !result.model ? (
                <DataStatus feed={hourly}>Preparing hourly observations…</DataStatus>
              ) : (
                <ResearchReport
                  daily={dailyRecap}
                  result={result}
                  data={data}
                  link={link}
                  loading={scanning}
                  view={view}
                  liquidity={liquidity}
                />
              )
            ) : (
              <Details token={detail} period={period} stats={stats} pro={data.pro} sol={data.sol} fetched={data.fetched}
                openGuide={openGuide} showCandles={showCandles} />
            )}
          </Surface>
          {data && !policy && modal !== guideTitle && modal !== 'Share report' && <Source pro={data.pro} />}
        </Modal>
      )}
    </>
  )
}

render(<Surface name="Dashboard"><App /></Surface>, document.getElementById('root'))
