import { useMemo, useState } from 'preact/compat'
import { ChevronRight } from 'lucide-preact'
import { compact, pct, rate, stamp, usd } from './analytics.js'
import { pp } from './intelligence.js'
import { Coin } from './Coin.jsx'
import {
  breadthCalendar, contributions, correlation, dailyGrid, minPairs, scatter, sectorHeat, treemap,
} from './marketMaps.js'
import './marketMaps.css'

const views = ['Sector heatmap', 'Token treemap', 'Liquidity scatter', 'Contributions', 'Breadth calendar', 'Correlation matrix']
const date = (time) => new Date(time).toISOString().slice(0, 10)
const sizeLabels = { reserve: 'Reserves', volume: '24h volume', change: 'Absolute return' }
const amount = (size) => size < 1 ? usd(size) : compact(size)
const sizeText = (size, metric) => metric === 'change' ? `${size.toFixed(2)}%` : amount(size)
const tone = (n) => n > 0 ? 'green' : n < 0 ? 'red' : ''
const percent = (n) => `${n}%`

function heat(value, limit) {
  if (!value || !limit) return undefined
  return { background: `color-mix(in srgb, var(--${tone(value)}) ${9 + 29 * Math.abs(value) / limit}%, var(--panel))` }
}

function Sectors({ rows, benchmark, onSector }) {
  const groups = sectorHeat(rows)
  const limit = Math.max(Math.abs(groups[0].change), Math.abs(groups.at(-1).change))
  return (
    <>
      <div className="map-line">
        <h2>Average sector return</h2>
        <span className="benchmark">SOL {pct(benchmark)}</span>
        {groups.length === 1 && <button onClick={() => onSector('All sectors')}>All sectors</button>}
      </div>
      <div className="map-sectors">
        {groups.map((group) => (
          <button key={group.sector} style={heat(group.change, limit)} onClick={() => onSector(group.sector)}>
            <span><strong>{group.sector}</strong><ChevronRight aria-hidden="true" /></span>
            <b>{pct(group.change)}</b>
            <span>{pp(group.change - benchmark)} vs SOL</span>
            <span className="map-participation"><span style={{ width: percent(100 * group.wins / group.total) }} /></span>
            <span>{group.wins}/{group.total} beat SOL <strong>{rate(group)}</strong></span>
          </button>
        ))}
      </div>
      <p>Each token counts once. Green means a gain, red a loss. Stronger color marks a larger move. Bars show the share strictly ahead of SOL. Select a sector to filter the market.</p>
    </>
  )
}

function ScatterAxes({ plot }) {
  return (
    <>
      {[0, 25, 50, 75, 100].map((v) => (
        <span key={v} className="map-y" style={{ top: percent(v) }}>
          <span>{pct(plot.high - (plot.high - plot.low) * v / 100)}</span>
        </span>
      ))}
      {plot.ticks.map((value, i) => (
        <span key={i} className="map-x" style={{ left: percent(plot.ticks.length === 1 ? 50 : i * 50) }}>
          <span>{amount(value)}</span>
        </span>
      ))}
      <span className="map-y map-zero" style={{ top: percent(plot.zero) }} />
      <span className="map-y map-sol" style={{ top: percent(plot.sol) }} />
    </>
  )
}

// The ranked list duplicates all pointer targets, including overlapping dots
// and tiles too small for a label or a useful hit area.
function TokenPlot({ rows, tree, benchmark, onToken }) {
  const [metric, setMetric] = useState(() => !tree || rows.some((t) => t.reserve > 0) ? 'reserve' : 'change')
  const [active, setActive] = useState(null)
  const plot = useMemo(() => tree ? null : scatter(rows, benchmark), [tree, rows, benchmark])
  const cells = useMemo(() => tree ? treemap(rows, metric) : plot?.points, [rows, tree, metric, plot])
  const limit = tree ? cells.reduce((n, { row }) => Math.max(n, Math.abs(row.change)), 0) : 0
  const selected = cells?.find(({ row }) => row.id === active) ?? cells?.[0]
  const label = ({ row, size }) => `${row.symbol} · ${sizeLabels[metric]} ${sizeText(size, metric)} · Return ${pct(row.change)} · ${pp(row.edge)} vs SOL`
  return (
    <>
      <div className="map-line">
        <h2>{tree ? 'Token returns' : 'Return vs Solana reserves'}</h2>
        {tree ? (
          <label>Area
            <select value={metric} onChange={(e) => setMetric(e.currentTarget.value)}>
              {Object.entries(sizeLabels).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            </select>
          </label>
        ) : <span className="benchmark">SOL {pct(benchmark)} · dashed line</span>}
        <span>{cells?.length ?? 0}/{rows.length} plotted</span>
      </div>
      <p>{tree
        ? 'Area is proportional to the selected measure. Green indicates a positive return, red a negative one. Stronger color means a larger move.'
        : 'Logarithmic reserves (USD) → · Return ↑ · Green dots beat SOL, red trail it, grey tie. Current reserves are not executable depth or historical liquidity.'}
        {' '}Missing and zero {sizeLabels[metric].toLowerCase()} excluded.</p>
      {selected ? (
        <>
          <div className="map-reading">{label(selected)}</div>
          <div className="map-plot-layout">
            <div className={tree ? 'map-tree' : 'map-scatter'} aria-hidden="true">
              {!tree && <ScatterAxes plot={plot} />}
              {cells.map((cell) => {
                const { row, left, top, width, height, x, y } = cell
                return (
                  <span key={row.id} title={label(cell)} data-active={selected === cell || undefined}
                    className={tree ? 'map-tile' : `map-dot ${tone(row.edge)}`}
                    style={tree ? { left: percent(left), top: percent(top), width: percent(width), height: percent(height), ...heat(row.change, limit) }
                      : { left: percent(x), top: percent(y) }}
                    onPointerEnter={() => setActive(row.id)} onClick={() => onToken(row.id)}>
                    {tree && <span><b>{row.symbol}</b>{pct(row.change)}</span>}
                  </span>
                )
              })}
            </div>
            <div className="map-list scroll" role="group" aria-label="Plotted tokens, largest first">
              {cells.map((cell) => (
                <button key={cell.row.id} data-active={selected === cell || undefined}
                  aria-description={label(cell)} onFocus={() => setActive(cell.row.id)}
                  onPointerEnter={() => setActive(cell.row.id)} onClick={() => onToken(cell.row.id)}>
                  <Coin id={cell.row.id} /><b>{cell.row.symbol}</b><span>{sizeText(cell.size, metric)}</span>
                  <span className={tone(cell.row.change)}>{pct(cell.row.change)}</span>
                </button>
              ))}
            </div>
          </div>
          <p>Open a token from the chart or the ranked list. Use the list for small or overlapping marks.</p>
        </>
      ) : <div className="empty">No positive {sizeLabels[metric].toLowerCase()} in this selection.</div>}
    </>
  )
}

function Contributions({ stats, onToken }) {
  const { bars, max, gains, losses } = contributions(stats)
  return (
    <>
      <div className="map-line">
        <h2>Basket return {pct(stats.line.at(-1))}</h2>
        <strong className="green">Gains {pp(gains)}</strong><strong className="red">Losses {pp(losses)}</strong>
      </div>
      <p>Return × {stats.useReserves ? 'current reserve share' : 'equal weight'} in percentage points (pp), ranked by magnitude. Negative contributions extend left of zero. Totals use unrounded values.
        {stats.useReserves && ` ${bars.length}/${stats.rows.length} have known reserves; missing reserves receive no allocation.`}</p>
      <div className="map-bars scroll">
        <div className="map-bar"><span>Token</span><span>Weight</span><span>Return</span><span>0</span><span>Contribution</span></div>
        {bars.map(({ row, weight, value }) => (
          <button key={row.id} className="map-bar" onClick={() => onToken(row.id)}
            aria-description="Token, weight, return, contribution in percentage points. Open token details.">
            <b>{row.symbol}</b><span>{(100 * weight).toFixed(2)}%</span><span>{pct(row.change)}</span>
            <span className="map-track"><span className={tone(value)} style={{
              [value < 0 ? 'right' : 'left']: '50%', width: percent(max ? Math.abs(value) * 50 / max : 0),
            }} /></span>
            <b className={tone(value)}>{pp(value)}</b>
          </button>
        ))}
      </div>
    </>
  )
}

const monthName = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' })
function dayText(point, selected) {
  if (point.sol == null) return `${date(point.time)} · Missing SOL close; no matched return.`
  const breadth = point.total ? `${point.wins}/${point.total} beat SOL (${rate(point)})` : 'No matched token returns'
  return `${date(point.time)} · SOL ${pct(point.sol)} · ${breadth} · ${point.total}/${selected} matched`
}

function Calendar({ grid, selected }) {
  const [time, setTime] = useState(null)
  const days = useMemo(() => breadthCalendar(grid), [grid])
  const current = days.find((d) => d.time === time) ?? days.at(-1)
  const months = Object.groupBy(days, (d) => date(d.time).slice(0, 7))
  return (
    <>
      <p>Share beating SOL each day · {days.filter((d) => d.total).length}/{grid.days} days matched. Green above 50%, red below, stripes for missing comparisons. Select a date for counts.</p>
      <div className="map-reading" role="status">{dayText(current, selected)}</div>
      <div className="map-months">
        {Object.entries(months).map(([month, points]) => (
          <div key={month}>
            <h3>{monthName.format(points[0].time)}</h3>
            <div className="map-month">
              {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((day) => <span key={day}>{day}</span>)}
              {points.map((point, i) => {
                const d = new Date(point.time)
                return (
                  <button key={point.time} aria-description={dayText(point, selected)} title={dayText(point, selected)}
                    className={point.total ? '' : 'map-gap'} aria-pressed={point === current} onClick={() => setTime(point.time)}
                    style={{ gridColumn: i ? undefined : (d.getUTCDay() + 6) % 7 + 1, ...heat(point.total ? point.share - 0.5 : null, 0.5) }}>
                    {d.getUTCDate()}<b>{rate(point)}</b>
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

// Independent axes keep every cross-page comparison reachable with at most
// 8 × 8 cells mounted. Keep SOL pinned on both axes for orientation.
const pageSize = 7
function Matrix({ grid, rows, onToken }) {
  const [vertical, setVertical] = useState(0)
  const [horizontal, setHorizontal] = useState(0)
  const [pair, setPair] = useState(null)
  const pages = useMemo(() => {
    const sorted = grid.tokens.toSorted((a, b) => a.symbol.localeCompare(b.symbol))
    const pages = []
    for (let i = 0; i < sorted.length; i += pageSize) pages.push([grid.benchmark, ...sorted.slice(i, i + pageSize)])
    return pages
  }, [grid])
  const left = pages[vertical] ?? pages[0], top = pages[horizontal] ?? pages[0]
  const matrix = useMemo(() => left.map((a) => top.map((b) => ({ a, b, ...correlation(a.values, b.values) }))), [left, top])
  const current = matrix.find((row) => row[0].a.id === pair?.a)?.find((c) => c.b.id === pair.b) ?? matrix[1][0]
  const note = ({ a, b, r, count }) => `${a.symbol} × ${b.symbol} · ${r != null ? `r = ${r.toFixed(3)}` : count < minPairs ? 'Too few matches' : 'Constant returns'} · ${count}/${grid.days} days matched`
  function pageSelect(name, index, set) {
    return (
      <label>{name}
        <select value={pages[index] ? index : 0} onChange={(e) => set(Number(e.currentTarget.value))}>
          {pages.map((page, i) => <option value={i} key={i}>{page[1].symbol} – {page.at(-1).symbol}</option>)}
        </select>
      </label>
    )
  }
  return (
    <>
      <p>Pearson correlation of daily returns, matched separately per pair. At least {minPairs} common days and variation in both series required; otherwise —. Red −1 · neutral 0 · green +1. Small samples can be unstable.</p>
      {pages.length > 1 && <div className="map-line">{pageSelect('Rows', vertical, setVertical)}{pageSelect('Columns', horizontal, setHorizontal)}<span>SOL pinned on both axes</span></div>}
      <div className="map-line map-reading">
        <span role="status">{note(current)}</span>
        {rows.filter((row) => row.id === current.a.id || row.id === current.b.id).map((row) => (
          <button key={row.id} onClick={() => onToken(row.id)}>Open {row.symbol}</button>
        ))}
      </div>
      <div className="scroll" tabIndex="0" role="region" aria-label="Daily correlations">
        <table className="map-matrix" aria-label="Select a pair for its matched sample">
          <thead><tr><th scope="col">Token</th>{top.map((b) => <th key={b.id} scope="col">{b.symbol}</th>)}</tr></thead>
          <tbody>
            {matrix.map((row) => (
              <tr key={row[0].a.id}>
                <th scope="row">{row[0].a.symbol}</th>
                {row.map((cell) => (
                  <td key={cell.b.id}>
                    <button aria-description={note(cell)} title={note(cell)} aria-pressed={current === cell}
                      style={heat(cell.r, 1)} onClick={() => setPair({ a: cell.a.id, b: cell.b.id })}>
                      {cell.r == null ? '—' : cell.r.toFixed(2)}
                    </button>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

function DailyMaps({ result, data, period, onToken, loading, publicMode, openGuide, retry, calendar }) {
  const [days, setDays] = useState(period === '90D' ? 90 : 30)
  const grid = useMemo(() => dailyGrid(result.universe, data.sol, days), [result.universe, data.sol, days])
  if (!grid) return (
    <div className="empty" role="status">
      {publicMode ? <>Daily UTC closes require Analyst access. <button onClick={() => openGuide('history')}>View dated examples</button></>
        : loading ? 'Loading daily UTC closes…'
          : <>Daily UTC closes unavailable. {retry && <button onClick={() => retry()}>Retry history</button>}</>}
    </div>
  )
  const observed = grid.tokens.filter((token) => token.values.some(Number.isFinite)).length
  return (
    <>
      <div className="map-line">
        <h2>{calendar ? 'Daily breadth' : 'Daily correlations'}</h2>
        <label>Lookback
          <select value={days} onChange={(e) => setDays(Number(e.currentTarget.value))}>
            {[30, 90, 180].map((n) => <option key={n} value={n}>{n} days</option>)}
          </select>
        </label>
        <span>{date(grid.start)} → {date(grid.end)} UTC · {observed}/{result.selected} tokens with daily returns</span>
        {loading && <span role="status">Refreshing…</span>}
      </div>
      {calendar ? <Calendar grid={grid} selected={result.selected} /> : <Matrix grid={grid} rows={result.stats.rows} onToken={onToken} />}
      <p>One-day price returns ending at 00:00 UTC on each date, independent of the {period} headline. Both consecutive closes are required. Today’s selection can introduce survivorship bias; coverage varies by day.</p>
    </>
  )
}

export default function MarketMaps(props) {
  const { result, data, period, onToken, onSector } = props
  const [view, setView] = useState(views[0])
  const { stats } = result
  const benchmark = stats.benchmark.at(-1)
  const daily = view === 'Breadth calendar' || view === 'Correlation matrix'
  return (
    <section className="panel market-maps" aria-label="Market maps">
      <div className="map-controls" role="group" aria-label="Visualization">
        {views.map((name) => <button key={name} aria-pressed={name === view} onClick={() => setView(name)}>{name}</button>)}
      </div>
      {!daily && (
        <div className="map-meta">
          {period} · {stats.rows.length}/{result.selected} selected returns · Snapshot fetched {stamp(data.fetched)}
          {!stats.approximate && ` · Returns through ${stamp(data.sol.dailyEnd)}`}
        </div>
      )}
      {view === 'Sector heatmap' && <Sectors rows={stats.rows} benchmark={benchmark} onSector={onSector} />}
      {(view === 'Token treemap' || view === 'Liquidity scatter') && (
        <TokenPlot key={view} tree={view === 'Token treemap'} rows={stats.rows} benchmark={benchmark} onToken={onToken} />
      )}
      {view === 'Contributions' && <Contributions stats={stats} onToken={onToken} />}
      {daily && <DailyMaps {...props} calendar={view === 'Breadth calendar'} />}
    </section>
  )
}
