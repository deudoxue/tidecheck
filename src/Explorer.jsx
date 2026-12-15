import { memo, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'preact/compat'
import {
  ArrowDown, ArrowUp, ArrowUpRight, ChevronRight, Columns3, Eye, LayoutGrid,
  Maximize2, Minimize2, Rows3, Search, SlidersHorizontal, Star, Table2, X,
} from 'lucide-preact'
import { longWindow, periods } from '../lib/calendar.js'
import { compact, cutoff, pct, stamp, usd } from './analytics.js'
import { Spark } from './charts.jsx'
import { hasTrend, priceDirection, returnRanks } from './explorer.js'
import './explorer.css'

const pageSize = 12
const preferenceKey = 'tideExplorer'
const moves = {
  All: () => true,
  Gainers: t => t.change > 0,
  Losers: t => t.change < 0,
  'Beat SOL': t => t.edge > 0,
}
const delta = n => n > 0 ? 'green' : n < 0 ? 'red' : ''
const ascending = key => key === 'symbol' || key === 'sector' || key === 'rank'

function preferences() {
  try {
    const saved = JSON.parse(localStorage.getItem(preferenceKey))
    if (Array.isArray(saved?.hidden)) return { hidden: saved.hidden, cards: saved.cards === true }
  } catch {
    // Keep the controls usable if site storage is disabled.
  }
  return { hidden: [], cards: false }
}

function metrics(period) {
  return [
    ['price', 'Price', 'Latest global USD quote, not the price of a Solana swap.'],
    ['change', `${period} change`, longWindow(period)
      ? `USD return over ${period} between UTC midnight closes.`
      : `Trailing ${period} USD return from the global quote.`],
    ['rank', 'Rank', `Highest ${period} return ranks first in this selection, before table filters. Ties share a place. Arrows compare only tokens seen on both visits.`],
    ['edge', 'vs SOL', `${period} return minus SOL’s return in percentage points (pp). Positive can still mean a USD loss.`],
    ['reserve', 'Solana reserves', 'USD value of this token’s side of indexed Solana pools, not executable depth.'],
    ['volume', '24H DEX vol.', 'USD traded across indexed Solana pools in the past 24 hours, regardless of the return period.'],
    ['sector', 'Sector', 'The token’s assigned sector in the tracked Solana sample.'],
    ['trend', `${period} trend`, longWindow(period)
      ? 'Return path from daily UTC closes, scaled to each token’s own range.'
      : 'Sampled return path with approximate times, scaled to each token’s own range.'],
  ]
}

function Price({ price, updated, fetched, cached }) {
  const last = useRef(null)
  const [direction, setDirection] = useState(0)
  useLayoutEffect(() => {
    const next = cached ? 0 : priceDirection(last.current, price, updated, fetched)
    last.current = { price, updated, fetched }
    setDirection(next)
    if (!next) return
    const timer = setTimeout(() => setDirection(0), 2500)
    return () => clearTimeout(timer)
  }, [price, updated, fetched, cached])
  if (!direction) return usd(price)
  const up = direction > 0
  return (
    <span key={fetched} className={`ex-tick ${delta(direction)}`}>
      <span className="sr-only">Price {up ? 'up' : 'down'} since last update: </span>
      {up ? <ArrowUp aria-hidden="true" /> : <ArrowDown aria-hidden="true" />}{usd(price)}
    </span>
  )
}

function Rank({ id, ranking }) {
  const rank = ranking.ranks.get(id)
  const prior = ranking.before?.get(id)
  if (!prior) return <span title="No comparable rank from a previous visit">#{rank}</span>
  const now = ranking.after.get(id)
  const change = prior - now
  const title = `Among ${ranking.before.size} matched tokens: #${prior} last visit, #${now} now`
  return (
    <span title={title}>
      #{rank} <span className="sr-only">{title}</span>
      <span className={`ex-movement ${delta(change)}`} aria-hidden="true">
        {change > 0 ? <ArrowUp /> : change < 0 ? <ArrowDown /> : null}{Math.abs(change)}
      </span>
    </span>
  )
}

function value(key, t, period, ranking, fetched, cached) {
  switch (key) {
    case 'price': return <Price price={t.price} updated={t.updated} fetched={fetched} cached={cached} />
    case 'change': return <span className={`change ${delta(t.change)}`}><span className="reading" key={t.change}>{pct(t.change)}</span></span>
    case 'rank': return <Rank id={t.id} ranking={ranking} />
    case 'edge': return <span className={delta(t.edge)}>{pct(t.edge).slice(0, -1)} pp</span>
    case 'reserve':
    case 'volume': return <span title={usd(t[key])}>{compact(t[key])}</span>
    case 'sector': return <span className="tag">{t.sector}</span>
    case 'trend': return hasTrend(t, period)
      ? <span className={delta(t.change)}><Spark line={t.line} /></span>
      : <span title="Insufficient price history">—</span>
  }
}

function QuickPreview({ token: t, id, open, cached, close }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    ref.current.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [])
  return (
    <section className="ex-preview" id={id} ref={ref} aria-label={`${t.symbol} preview`}>
      <div className="between">
        <strong>{t.name || t.symbol} · {usd(t.price)}</strong>
        <button className="icon" aria-label="Close preview" onClick={close}><X aria-hidden="true" /></button>
      </div>
      <div className="ex-facts">
        {periods.map(p => Number.isFinite(t[p]) && (
          <span key={p}>{p} <b className={delta(t[p])}>{pct(t[p])}</b></span>
        ))}
        <span>Reserves <b>{usd(t.reserve)}</b></span>
        <span>24H DEX vol. <b>{usd(t.volume)}</b></span>
      </div>
      <div className="ex-facts">
        <span>{cached && 'Cached · '}Quote {stamp(t.updated)}</span>
        {t.dailyEnd && (Number.isFinite(t['30D']) || Number.isFinite(t['90D'])) && <span>Daily close {stamp(t.dailyEnd)}</span>}
        {t.mint && <a target="_blank" rel="noreferrer" href={`https://solscan.io/token/${t.mint}`}>
          Mint {t.mint.slice(0, 6)}…{t.mint.slice(-6)} <ArrowUpRight aria-hidden="true" />
        </a>}
        <button onClick={() => open(t.id)} aria-haspopup="dialog">Full details <ChevronRight aria-hidden="true" /></button>
      </div>
    </section>
  )
}

const TokenRow = memo(function TokenRow({ token: t, starred, toggle, open, Token, period, columns,
  ranking, fetched, cached, cards, preview, showPreview }) {
  const previewId = useId()
  const trigger = useRef(null)
  function close() {
    showPreview(null)
    trigger.current.focus()
  }
  function escape(event) {
    if (preview && event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
    }
  }
  const watch = (
    <button className={`icon star ${starred ? 'chosen' : ''}`} aria-label={`Watch ${t.symbol}`}
      aria-pressed={starred} onClick={event => { event.stopPropagation(); toggle(t.id) }}>
      <Star aria-hidden="true" />
    </button>
  )
  const identity = (
    <div className="ex-identity">
      <button onClick={() => open(t.id)} aria-haspopup="dialog" title={`Inspect ${t.name || t.symbol}`}>
        <Token token={t} />
      </button>
      <button className="icon" ref={trigger} aria-expanded={preview} aria-controls={preview ? previewId : undefined}
        aria-label={`Quick preview ${t.symbol}`} title={`Quick preview ${t.symbol}`}
        onClick={event => { event.stopPropagation(); showPreview(preview ? null : t.id) }}>
        <Eye aria-hidden="true" />
      </button>
    </div>
  )
  const details = preview && <QuickPreview id={previewId} token={t} open={open} cached={cached} close={close} />
  const cells = columns.map(([key, label, help]) => {
    const content = value(key, t, period, ranking, fetched, cached)
    return cards ? (
      <div key={key}><dt title={help}>{label}</dt><dd className={`ex-${key}`}>{content}</dd></div>
    ) : <td key={key} className={key === 'price' ? 'price' : `ex-${key}`}>{content}</td>
  })
  if (cards) return (
    <article className="ex-card" aria-label={t.symbol} onKeyDown={escape}>
      <div className="between">{identity}{watch}</div>
      {!!columns.length && <dl>{cells}</dl>}
      {details}
    </article>
  )
  return (
    <>
      <tr onKeyDown={escape} onClick={event => { if (!event.target.closest('button')) open(t.id) }}>
        <td>{watch}</td><td>{identity}</td>{cells}<td><ChevronRight aria-hidden="true" /></td>
      </tr>
      {preview && <tr className="ex-detail" onKeyDown={escape}>
        <td colSpan={columns.length + 3}>{details}</td>
      </tr>}
    </>
  )
})

function Heading({ column: [key, label, help], period, sort, asc, onSort }) {
  const description = useId()
  const sorted = key === sort
  const sortable = key !== 'trend'
  const Tag = sortable ? 'button' : 'span'
  const [tip, setTip] = useState(null)
  useEffect(() => {
    if (!tip) return
    const dismiss = () => setTip(null)
    function escape(event) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      dismiss()
    }
    window.addEventListener('keydown', escape)
    window.addEventListener('resize', dismiss)
    window.addEventListener('scroll', dismiss, true)
    return () => {
      window.removeEventListener('keydown', escape)
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('scroll', dismiss, true)
    }
  }, [tip])
  function explain(event) {
    if (!help || event.pointerType === 'touch') return
    const { left, right, bottom, top } = event.currentTarget.getBoundingClientRect()
    const above = bottom > window.innerHeight - 120
    setTip({
      left: `clamp(8px, ${(left + right) / 2 - 120}px, 100vw - 248px)`,
      ...(above ? { bottom: window.innerHeight - top } : { top: bottom }),
    })
  }
  return (
    <th scope="col" className={`ex-${key}`} aria-sort={sorted ? (asc ? 'ascending' : 'descending') : undefined}
      onPointerEnter={explain} onPointerLeave={() => setTip(null)}>
      <Tag tabIndex={sortable ? undefined : 0} aria-label={sortable ? label : undefined}
        aria-describedby={help ? description : undefined} onFocus={explain} onBlur={() => setTip(null)}
        onClick={sortable ? () => { setTip(null); onSort(key) } : explain}>
        {sorted && (asc ? <ArrowUp aria-hidden="true" /> : <ArrowDown aria-hidden="true" />)}
        {key === 'change' ? <span>{period}<span className="change-label"> change</span></span> : label}
      </Tag>
      {help && <span role="tooltip" id={description} className={tip ? 'ex-tip' : 'sr-only'} style={tip}>{help}</span>}
    </th>
  )
}

const Explorer = memo(function Explorer({ rows, stars, toggle, open, period, dense, toggleDensity,
  Token, Select, previous, cached, fetched }) {
  const [page, setPage] = useState(0)
  const root = useRef(null)
  const scroll = useRef(null)
  const fullscreen = useRef(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('All reserves')
  const [move, setMove] = useState('All')
  const [sort, setSort] = useState('change')
  const [asc, setAsc] = useState(false)
  const [configuring, setConfiguring] = useState(false)
  const [{ cards, hidden }, setPreferences] = useState(preferences)
  const [unsaved, setUnsaved] = useState(false)
  const [preview, showPreview] = useState(null)
  const [expanded, setExpanded] = useState(false)
  const options = useMemo(() => metrics(period), [period])
  const columns = useMemo(() => options.filter(([key]) => !hidden.includes(key)), [options, hidden])
  const rankVisible = !hidden.includes('rank')
  const ranking = useMemo(() => rankVisible && returnRanks(rows, period, previous, fetched, cached),
    [rankVisible, rows, period, previous, fetched, cached])
  const by = hidden.includes(sort) ? (hidden.includes('change') ? 'symbol' : 'change') : sort
  const up = by === sort ? asc : ascending(by)
  const visible = useMemo(() => {
    const term = query.trim().toLowerCase()
    const matches = rows.filter(t => moves[move](t) &&
      (!term || `${t.name} ${t.symbol} ${t.mint}`.toLowerCase().includes(term)) &&
      (filter === 'All reserves' ||
        (t.reserve != null && (filter === '≥ $1M' ? t.reserve >= cutoff : t.reserve < cutoff))))
    const field = by === 'rank' ? t => ranking.ranks.get(t.id) : t => t[by]
    return matches.sort((a, b) => {
      const left = field(a), right = field(b)
      if (left == null || right == null) return Number(left == null) - Number(right == null)
      return (up ? 1 : -1) * (typeof left === 'string' ? left.localeCompare(right) : left - right)
    })
  }, [rows, query, filter, move, by, up, ranking])
  const pages = Math.ceil(visible.length / pageSize)
  const current = Math.min(page, Math.max(pages - 1, 0))
  const start = current * pageSize
  const headers = [['symbol', 'Token'], ...columns]
  const sorts = cards && headers.filter(([key]) => key !== 'trend')
  const dialog = expanded === 'dialog'
  const Shell = dialog ? 'dialog' : 'section'
  useEffect(() => {
    function update() { setExpanded(document.fullscreenElement === root.current ? 'native' : false) }
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])
  useLayoutEffect(() => {
    if (!dialog) return
    const node = root.current
    node.showModal()
    fullscreen.current.focus()
    return () => node.close()
  }, [dialog])
  function expand() {
    if (expanded === 'native') return document.exitFullscreen()
    if (dialog) {
      setExpanded(false)
      requestAnimationFrame(() => fullscreen.current?.focus())
    } else if (document.fullscreenEnabled) {
      root.current.requestFullscreen().catch(() => setExpanded('dialog'))
    } else setExpanded('dialog')
  }
  function save(next) {
    setPreferences(next)
    try {
      localStorage.setItem(preferenceKey, JSON.stringify(next))
      setUnsaved(false)
    } catch {
      setUnsaved(true)
    }
  }
  function reset(next = 0) {
    setPage(next)
    showPreview(null)
    scroll.current.scrollTop = 0
  }
  function order(key) {
    reset()
    setAsc(by === key ? !up : ascending(key))
    setSort(key)
  }
  function turn(next) {
    reset(next)
    if (!expanded) root.current.scrollIntoView({ block: 'start' })
  }
  const body = visible.slice(start, start + pageSize).map(t => (
    <TokenRow key={t.id} token={t} starred={stars.includes(t.id)} toggle={toggle} open={open} Token={Token}
      period={period} columns={columns} ranking={ranking} fetched={fetched} cached={cached} cards={cards}
      preview={preview === t.id} showPreview={showPreview} />
  ))
  const expandLabel = expanded ? 'Exit fullscreen' : 'Fullscreen token explorer'
  const layoutLabel = cards ? 'Table view' : 'Card view'
  return (
    <Shell className="panel explorer" id="tokens" ref={root} aria-label="Token explorer"
      onCancel={dialog ? e => { e.stopPropagation(); expand() } : undefined}>
      <div className="explorer-head">
        <h2>Token explorer <span className="badge" aria-live="polite">{visible.length}</span></h2>
        <div className="move-filter" role="group" aria-label={`Filter by ${period} return`}>
          {Object.keys(moves).map(label => (
            <button key={label} aria-pressed={move === label} onClick={() => { setMove(label); reset() }}>{label}</button>
          ))}
        </div>
        <div className="controls">
          <label className="search">
            <Search aria-hidden="true" />
            <input type="search" placeholder="Search tokens…" aria-label="Search tokens" autoComplete="off"
              spellCheck={false} value={query} onInput={e => { setQuery(e.target.value); reset() }} />
          </label>
          <Select label="Filter table by reserves" icon={<SlidersHorizontal aria-hidden="true" />}
            value={filter} options={['All reserves', '≥ $1M', '< $1M']} onChange={v => { setFilter(v); reset() }} />
        </div>
        <div className="ex-tools">
          <button className="secondary density" aria-pressed={dense} title={dense ? 'Use comfortable rows' : 'Use compact rows'}
            aria-label="Compact rows" onClick={toggleDensity}><Rows3 aria-hidden="true" /></button>
          <button className="secondary" aria-label="Columns" title="Columns and metric definitions"
            aria-expanded={configuring} onClick={() => setConfiguring(!configuring)}><Columns3 aria-hidden="true" /></button>
          <button className="secondary" title={layoutLabel} aria-label={layoutLabel} onClick={() => save({ cards: !cards, hidden })}>
            {cards ? <Table2 aria-hidden="true" /> : <LayoutGrid aria-hidden="true" />}
          </button>
          <button className="secondary" ref={fullscreen} title={expandLabel} aria-label={expandLabel} onClick={expand}>
            {expanded ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
          </button>
        </div>
      </div>
      {configuring && (
        <div className="ex-options" role="group" aria-label="Visible columns">
          {options.map(([key, label, help]) => (
            <label key={key}>
              <input type="checkbox" checked={!hidden.includes(key)} aria-label={label} onChange={e => {
                save({ cards, hidden: e.target.checked ? hidden.filter(v => v !== key) : [...hidden, key] })
              }} />
              <span>{label}<small>{help}</small></span>
            </label>
          ))}
          <button onClick={() => save({ cards, hidden: [] })}>Reset columns</button>
          <button onClick={() => setConfiguring(false)}>Done</button>
        </div>
      )}
      {unsaved && <p className="ex-note" role="status">Storage unavailable. Layout changes won’t be saved.</p>}
      {cards && (
        <div className="ex-sort">
          Sort by
          <Select label="Sort tokens by" options={sorts.map(([, label]) => label)}
            value={sorts.find(([key]) => key === by)[1]} onChange={v => order(sorts.find(([, label]) => label === v)[0])} />
          <button className="secondary" aria-label={up ? 'Sort descending' : 'Sort ascending'} onClick={() => order(by)}>
            {up ? <ArrowUp aria-hidden="true" /> : <ArrowDown aria-hidden="true" />}
          </button>
        </div>
      )}
      {ranking.before && (
        <p className="ex-note">{period} rank in selection · Changes since last visit ({stamp(previous.fetched)}) among {ranking.before.size}/{rows.length} matched tokens</p>
      )}
      {expanded && <p className="ex-note">{period} · {cached ? 'Cached' : 'Retrieved'} {stamp(fetched)}</p>}
      <div className="scroll" tabIndex="0" role="region" aria-label="Token prices and returns" ref={scroll}>
        {cards ? <div className="ex-cards">{body}</div> : (
          <table>
            <thead>
              <tr>
                <th scope="col"><span className="sr-only">Watchlist</span></th>
                {headers.map(column => <Heading key={column[0]} column={column} period={period} sort={by} asc={up} onSort={order} />)}
                <th scope="col"><span className="sr-only">Details</span></th>
              </tr>
            </thead>
            <tbody>{body}</tbody>
          </table>
        )}
      </div>
      {pages > 1 && (
        <div className="between pager">
          <span aria-live="polite">{start + 1}–{Math.min(start + pageSize, visible.length)} of {visible.length} tokens</span>
          <div className="controls">
            <button className="secondary" disabled={!current} onClick={() => turn(current - 1)}>Previous</button>
            <button className="secondary" disabled={current + 1 === pages} onClick={() => turn(current + 1)}>Next</button>
          </div>
        </div>
      )}
      {!visible.length && (
        <div className="empty">
          No tokens match.{' '}
          <button onClick={() => { setQuery(''); setFilter('All reserves'); setMove('All'); reset() }}>Clear filters</button>
        </div>
      )}
    </Shell>
  )
})

export default Explorer
