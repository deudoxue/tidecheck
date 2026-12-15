import { useEffect, useMemo, useRef, useState } from 'preact/compat'
import { ArrowUp, ChevronDown } from 'lucide-preact'
import { day } from '../lib/calendar.js'
import { pct, rate, usd } from './analytics.js'
import { changeSummary, watchSummary } from './pulse.js'

const key = 'tide:visit:v1'
function readVisit() {
  try {
    const saved = JSON.parse(localStorage.getItem(key))
    if (saved?.fetched > Date.now() - 30 * day && saved.sol && Array.isArray(saved.tokens) &&
        (!saved.pro || saved.accessUntil > Date.now())) return saved
    if (saved) localStorage.removeItem(key)
  } catch { /* Storage is optional. */ }
  return null
}

function extract({ id, price, '24H': daily, '7D': weekly, '30D': month, '90D': quarter }) {
  return { id, price, '24H': daily, '7D': weekly, '30D': month, '90D': quarter }
}

// One baseline per page lifetime, not a moving target on every refresh or filter.
export function useVisit(data, enabled) {
  const [previous] = useState(readVisit)
  const written = useRef(null)
  useEffect(() => {
    if (!enabled || !data || (data.pro && !data.accessUntil)) return
    const { fetched, pro, accessUntil, sol, tokens } = data
    const version = `${pro}:${fetched}:${sol.dailyEnd || ''}`
    if (written.current === version) return
    try {
      localStorage.setItem(key, JSON.stringify({ fetched, pro, accessUntil, sol: extract(sol), tokens: tokens.map(extract) }))
      written.current = version
    } catch { /* A blocked store must not stop live analysis. */ }
  }, [data, enabled])
  return enabled && previous?.pro === data?.pro && previous?.fetched < data?.fetched &&
    (!previous.pro || previous.accessUntil > Date.now()) ? previous : null
}

export function Brief({ result, period, sol, previous }) {
  const { stats, summary } = result
  const change = useMemo(() => changeSummary(stats, sol, period, previous), [stats, sol, period, previous])
  return <div className="brief-body">
    <div><b>What happened</b><p>{summary}</p></div>
    <div><b>What changed</b><p>{change}</p></div>
    <div><b>What to watch</b><p>{watchSummary(stats)}</p></div>
  </div>
}

export function StickyMarket({ data, stats, period, title, cached }) {
  const [pinned, pin] = useState(false)
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => pin(entry.boundingClientRect.bottom < 0 ||
      (!entry.isIntersecting && entry.boundingClientRect.top < 0)))
    observer.observe(document.querySelector('#market .heading'))
    return () => observer.disconnect()
  }, [])
  if (!pinned) return null
  const gap = stats.line.at(-1) - stats.benchmark.at(-1)
  return <aside className="market-pin" aria-label="Current market selection"><div className="wrap">
    <button onClick={() => { window.scrollTo(0, 0); document.querySelector('.heading .coverage-link')?.focus({ preventScroll: true }) }}>
      <ArrowUp aria-hidden="true" />{period} <span>{title}</span>
    </button>
    <span>SOL <b>{usd(data.sol.price)}</b></span>
    <span className="pin-return">Basket <b>{pct(stats.line.at(-1))}</b></span>
    <span title="Basket return minus SOL in percentage points">vs SOL <b className={gap > 0 ? 'green' : gap < 0 ? 'red' : ''}>{pct(gap).slice(0, -1)} pp</b></span>
    <span className="pin-breadth">Beat SOL <b>{rate(stats.all)}</b></span>
    {cached && <strong>Cached</strong>}
  </div></aside>
}

export function ReserveControl({ choice, change }) {
  return <label className="split-setting">Reserves
    <strong>{choice}<ChevronDown aria-hidden="true" /></strong>
    <select aria-label="Reserve split" value={choice} onChange={e => change(e.currentTarget.value)}>
      {['$250K', '$1M', '$5M', 'P25', 'P50', 'P75'].map(value => <option key={value}>{value}</option>)}
    </select>
  </label>
}
