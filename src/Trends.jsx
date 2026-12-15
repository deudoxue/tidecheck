import { useId, useRef, useState } from 'preact/compat'
import { ArrowDown, ArrowDownRight, ArrowUpRight, Minus, X } from 'lucide-preact'
import { points } from './trends.js'
import './trends.css'

const all = 'All sectors'
const share = (wins, total) => `${((100 * wins) / total).toFixed(1)}%`
const tone = (n) => (n > 0 ? 'green' : n < 0 ? 'red' : '')

function History({ wins, total, children }) {
  const last = wins.length - 1
  const [cursor, setCursor] = useState(null)
  const index = Math.min(cursor ?? last, last)
  const position = `${(100 * index) / last}%`
  const value = share(wins[index], total)
  const age = index === last ? 'Latest sample' : `~${last - index}h ago`
  const move = (i) => setCursor(Math.max(0, Math.min(i, last)))
  function inspect(event) {
    if (!event.isPrimary) return
    const { left, width } = event.currentTarget.getBoundingClientRect()
    const next = Math.round(((event.clientX - left) * last) / width)
    if (event.type === 'pointerdown' && event.pointerType === 'touch' && cursor === next) setCursor(null)
    else move(next)
  }
  function navigate(event) {
    if (event.ctrlKey || event.altKey || event.metaKey) return
    const keys = {
      ArrowLeft: index - 1,
      ArrowDown: index - 1,
      ArrowRight: index + 1,
      ArrowUp: index + 1,
      PageDown: index - 24,
      PageUp: index + 24,
      Home: 0,
      End: last,
    }
    if (event.key === 'Escape') setCursor(null)
    if (keys[event.key] == null) return
    event.preventDefault()
    move(keys[event.key])
  }
  return (
    <div
      className="trend-history"
      role="slider"
      tabIndex={0}
      aria-label="Rolling 24h share beating SOL by hourly sample"
      aria-description="Arrow keys step one hour. Page Up and Down step one day. Home and End jump to the first and last samples. Escape hides values."
      aria-valuemin={0}
      aria-valuemax={last}
      aria-valuenow={index}
      aria-valuetext={`${age}: ${wins[index]} of ${total} beat SOL, ${value}`}
      onKeyDown={navigate}
      onFocus={(event) => { if (event.currentTarget.matches(':focus-visible')) setCursor(index) }}
      onBlur={() => setCursor(null)}
      onPointerDown={(event) => {
        event.currentTarget.focus({ preventScroll: true })
        inspect(event)
      }}
      onPointerMove={inspect}
      onPointerLeave={(event) => {
        if (event.pointerType !== 'touch') setCursor(null)
      }}
      onPointerCancel={() => setCursor(null)}
    >
      {children}
      {cursor !== null && (
        <>
          <div className="trend-crosshair" style={{ left: position }} />
          <div
            className="trend-tooltip"
            aria-hidden="true"
            style={{
              left: `clamp(0px, ${position} - 74px, 100% - 148px)`,
              [wins[index] * 2 > total ? 'bottom' : 'top']: 8,
            }}
          >
            {age} <b>{value}</b>
            <span>{wins[index]} of {total} beat SOL</span>
          </div>
        </>
      )}
      <span className="trend-dot" style={{ left: position, bottom: `${(100 * wins[index]) / total}%` }} />
    </div>
  )
}

function BreadthHistory({ model: { wins, total, change }, sector }) {
  const id = useId()
  const Direction = change > 0 ? ArrowUpRight : change < 0 ? ArrowDownRight : Minus
  const last = wins.length - 1
  const path = 'M' + wins.map((n, i) => `${(100 * i) / last} ${100 - (100 * n) / total}`).join('L')
  const latestShare = share(wins[last], total)
  const movement = points(change)
  return (
    <section className="panel trend-breadth">
      <h2>Historical market breadth</h2>
      <p>Rolling 24h share beating SOL · {sector}</p>
      <div className="trend-reading" role="status">
        <strong className="reading" key={latestShare}>{latestShare}</strong>
        <span className="reading" key={`${wins[last]}/${total}`}>{wins[last]} of {total} ahead</span>
        <span className={`reading trend-change ${tone(change)}`} key={movement}>
          <Direction /> {movement} pp
        </span>
        <span>vs 24h ago</span>
      </div>
      <History key={sector} wins={wins} total={total}>
        {[0, 25, 50, 75, 100].map((level) => (
          <span key={level} className="trend-rule" style={{ bottom: `${level}%` }}>
            <span>{level}%</span>
          </span>
        ))}
        <svg key={path} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="var(--accent)" stopOpacity=".22" />
              <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={`${path}L100 100H0Z`} fill={`url(#${id})`} />
          <path d={path} vectorEffect="non-scaling-stroke" fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" />
        </svg>
        <div className="trend-ages">
          <span>~6d ago</span><span>4d</span><span>2d</span><span>Latest</span>
        </div>
      </History>
      <p className="trend-note">
        <span className="trend-keys">Arrows move one hour. Page Up / Down moves one day. Esc hides values. </span>
        <span className="trend-touch">Tap or drag to inspect hourly samples. </span>
        Each token counts once. Hourly samples can differ from quoted returns.
      </p>
    </section>
  )
}

function Rotation({ rows, sector, onSector }) {
  const selected = useRef(null)
  const largest = Math.max(Math.abs(rows[0].shift), Math.abs(rows.at(-1).shift))
  return (
    <section className="panel trend-rotation">
      <div className="between">
        <h2>Narrative rotation</h2>
        {sector !== all && (
          <button className="trend-reset" onClick={() => {
            selected.current?.focus({ preventScroll: true })
            onSector(all)
          }}>
            <X /> All sectors
          </button>
        )}
      </div>
      <p>Median 24h return vs SOL in percentage points (pp)</p>
      <div className="trend-row trend-head" aria-hidden="true">
        <span>Sector (n)</span>
        <span>Prior 24h</span>
        <span>Latest 24h</span>
        <span>Shift <ArrowDown /></span>
      </div>
      {rows.map(({ sector: name, count, prior, latest, shift }) => (
        <button
          key={name}
          ref={sector === name ? selected : null}
          className="trend-row"
          aria-pressed={sector === name}
          aria-label={`${name}, ${count} ${count === 1 ? 'token' : 'tokens'}, prior 24h ${points(prior)} pp, latest 24h ${points(latest)} pp, shift ${points(shift)} pp`}
          onClick={() => onSector(sector === name ? all : name)}
        >
          <span>{name} <small>({count})</small></span>
          <span className="reading" key={`prior:${points(prior)}`}>{points(prior)}</span>
          <span className="reading" key={`latest:${points(latest)}`}>{points(latest)}</span>
          <span className={tone(shift)}>
            <span className="trend-scale">
              <span style={{
                [shift < 0 ? 'right' : 'left']: '50%',
                width: `${largest ? (50 * Math.abs(shift)) / largest : 0}%`,
              }} />
            </span>
            <b className="reading" key={points(shift)}>{points(shift)}</b>
          </span>
        </button>
      ))}
      <p className="trend-note">Ranked by shift between hourly sample windows. Select a sector to filter.</p>
    </section>
  )
}

export function Trends({ model, sector, onSector }) {
  return (
    <div className="trends">
      {model.total > 0 ? <BreadthHistory model={model} sector={sector} /> : (
        <p className="panel" role="status">{model.breadthSummary}</p>
      )}
      {model.rotation.length > 0 && <Rotation rows={model.rotation} sector={sector} onSector={onSector} />}
    </div>
  )
}
