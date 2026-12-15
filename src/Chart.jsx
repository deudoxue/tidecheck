import { useId, useLayoutEffect, useMemo, useRef, useState } from 'preact/compat'
import { ChartNoAxesCombined, Download, Eye, EyeOff, Maximize2, Minimize2, Minus, Plus, RefreshCw, RotateCcw, Search, X } from 'lucide-preact'
import { stamp } from './analytics.js'
import { clamp, geometry, minSpan, zoomRange } from './chartGeometry.js'
import { Crosshair, downloadChart, Plot, valueText } from './ChartPlot.jsx'
import './chart.css'

const noRows = []
const maxComparisons = 3

function Dialog({ children, title, close, className }) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog ref={ref} className={`panel ${className}`} aria-label={title}
      onCancel={(event) => { event.stopPropagation(); close() }}
      onClick={(event) => { if (event.target === event.currentTarget) close() }}>
      {children}
    </dialog>
  )
}

function Icon({ title, children, ...props }) {
  return <button className="icon" title={title} aria-label={title} {...props}>{children}</button>
}

function Compare({ rows, selected, setSelected, close }) {
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const matches = needle ? rows.filter(({ symbol, id }) => `${symbol} ${id}`.toLowerCase().includes(needle)) : rows
  return (
    <Dialog title="Compare tokens" className="tc-picker" close={close}>
      <div>
        <div className="between">
          <h2>Compare tokens</h2>
          <Icon title="Close comparison picker" onClick={close}><X /></Icon>
        </div>
        <label className="search">
          <Search />
          <input type="search" autoFocus value={query} aria-label="Search comparison tokens" placeholder="Find a token"
            onChange={(event) => setQuery(event.target.value)} />
        </label>
        <div className="tc-options">
          {matches.map(({ id, symbol, line }) => {
            const checked = selected.includes(id)
            return (
              <label key={id}>
                <input type="checkbox" checked={checked} disabled={!checked && selected.length === maxComparisons}
                  onChange={() => setSelected(checked ? selected.filter((key) => key !== id) : [...selected, id])} />
                <strong>{symbol}</strong>
                <span>{valueText(line.at(-1))}</span>
              </label>
            )
          })}
          {!matches.length && <p role="status">No tokens found.</p>}
        </div>
        <div className="between">
          <span role="status">{selected.length} of {maxComparisons} selected</span>
          <button className="primary" onClick={close}>Done</button>
        </div>
      </div>
    </Dialog>
  )
}

function View({ series, rows, selected, setSelected, showSol, setShowSol, times, approximate, period, embed, publicReserves }) {
  const last = times.length - 1
  const [range, setRange] = useState({ first: 0, span: last })
  const { first, span } = range
  const end = first + span
  const zoomed = span < last
  const [expanded, setExpanded] = useState(false)
  const [picking, setPicking] = useState(false)
  const [download, setDownload] = useState(null)
  const [cursor, setCursor] = useState(null)
  const hint = useId()
  const compare = useRef(null)
  const drag = useRef(null)
  const chart = useRef(null)
  const shell = useRef(null)
  useLayoutEffect(() => {
    const onFullscreen = () => setExpanded(document.fullscreenElement === shell.current ? 'native' : false)
    document.addEventListener('fullscreenchange', onFullscreen)
    return () => document.removeEventListener('fullscreenchange', onFullscreen)
  }, [])
  function toggleFullscreen() {
    if (expanded === 'native') return document.exitFullscreen()
    if (expanded) return setExpanded(false)
    if (!document.fullscreenEnabled) return setExpanded('dialog')
    // Embedded pages and some mobile browsers disallow native fullscreen.
    shell.current.requestFullscreen().catch(() => setExpanded('dialog'))
  }
  const [{ width, height }, setSize] = useState({ width: 600, height: 216 })
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([{ contentRect }]) => setSize(contentRect))
    observer.observe(chart.current)
    return () => observer.disconnect()
  }, [expanded])
  const graph = useMemo(() => geometry(series, times, range, width, height), [series, times, range, width, height])
  const { left, right, x } = graph
  const index = cursor ?? end
  const date = `${approximate ? 'Approx. ' : ''}${stamp(times[index])}`
  const zoom = (factor) => {
    const next = zoomRange(range, last, factor, cursor ?? undefined)
    setRange(next)
    if (cursor != null) setCursor(clamp(cursor, next.first, next.first + next.span))
  }
  function reset() {
    setCursor(null)
    setRange({ first: 0, span: last })
  }
  function onKeyDown(event) {
    const { key } = event
    if (key === 'Escape' && cursor != null) {
      event.preventDefault()
      event.stopPropagation()
      return setCursor(null)
    }
    const target = {
      ArrowLeft: index - 1, ArrowRight: index + 1, ArrowDown: index - 1, ArrowUp: index + 1,
      PageDown: index - span, PageUp: index + span, Home: 0, End: last,
    }[key]
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (target == null && !['+', '=', '-', '0'].includes(key)) return
    event.preventDefault()
    if (key === '0') return reset()
    if (target == null) return zoom(key === '-' ? 2 : 0.5)
    const next = clamp(target, 0, last)
    if (next < first || next > end) setRange({ first: next < first ? next : next - span, span })
    setCursor(next)
  }
  function point(event) {
    if (!event.isPrimary) return
    const start = drag.current
    const step = span / (right - left)
    if (start && zoomed && (start.panning || Math.abs(event.clientX - start.x) > 4)) {
      start.panning = true
      const offset = Math.round((start.x - event.clientX) * step)
      const next = clamp(start.first + offset, 0, last - span)
      if (next !== first) setRange({ first: next, span })
      setCursor(null)
      return
    }
    const offset = event.clientX - event.currentTarget.getBoundingClientRect().left - left
    const sample = first + clamp(Math.round(offset * step), 0, span)
    if (start?.dismiss === sample) return
    if (start) start.dismiss = null
    setCursor(sample)
  }
  function startDrag(event) {
    if (!event.isPrimary || event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const touch = event.pointerType === 'touch'
    if (touch) event.currentTarget.focus({ preventScroll: true })
    drag.current = { x: event.clientX, first, dismiss: touch ? cursor : null }
    point(event)
  }
  async function save(event) {
    const format = event.currentTarget.value
    event.currentTarget.value = ''
    setDownload('saving')
    try {
      await downloadChart(format, chart.current, series, times, approximate, period, range, publicReserves)
      setDownload(null)
    } catch {
      setDownload('error')
    }
  }
  const saving = download === 'saving'
  const primary = series[0]
  const primaryReturn = valueText(primary.line.at(-1))
  const solReturn = showSol && valueText(series[1].line.at(-1))
  const solTitle = showSol ? 'Hide SOL benchmark' : 'Show SOL benchmark'
  const content = (
    <div ref={shell} className={`tc-chart${embed ? ' tc-embed' : ''}`}>
      {expanded && <h2>{primary.name} · {period} performance</h2>}
      <div className="tc-head">
        <div className="legend">
          <span><i className="accent" />{primary.name} <b className="reading" key={primaryReturn}>{primaryReturn}</b></span>
          <button title={solTitle} aria-pressed={showSol} onClick={() => setShowSol(!showSol)}>
            <i className="benchmark" />SOL {showSol && <b className="reading" key={solReturn}>{solReturn}</b>}
            {showSol ? <Eye /> : <EyeOff />}
          </button>
        </div>
        <div className="tc-tools" role="group" aria-label="Chart controls">
          {!!rows.length && (
            <button ref={compare} className="tc-add" onClick={() => setPicking(true)} aria-haspopup="dialog">
              <ChartNoAxesCombined />Compare
            </button>
          )}
          <Icon title="Zoom out" disabled={!zoomed} onClick={() => zoom(2)}><Minus /></Icon>
          <Icon title="Zoom in" disabled={span <= minSpan} onClick={() => zoom(0.5)}><Plus /></Icon>
          <Icon title="Reset zoom" disabled={!zoomed} onClick={reset}><RotateCcw /></Icon>
          <label className="icon tc-download" title={saving ? 'Preparing chart…' : 'Download chart'}>
            {saving ? <RefreshCw className="spin" /> : <Download />}
            <select aria-label="Download chart" aria-busy={saving} value="" onChange={save}>
              <option value="" disabled>{saving ? 'Preparing chart…' : 'Download chart'}</option>
              <option value="png" disabled={saving}>PNG image</option>
              <option value="svg" disabled={saving}>SVG image</option>
            </select>
          </label>
          <Icon title={expanded ? 'Exit fullscreen' : 'Fullscreen chart'} onClick={toggleFullscreen}>
            {expanded ? <Minimize2 /> : <Maximize2 />}
          </Icon>
        </div>
      </div>
      {selected.length > 0 && (
        <div className="tc-tags">
          {series.map(({ id, name, line, color }, i) => i >= (showSol ? 2 : 1) && (
            <button key={id} aria-label={`Remove ${name} comparison`} aria-description={valueText(line.at(-1))} style={{ color }}
              onClick={() => {
                compare.current.focus({ preventScroll: true })
                setSelected(selected.filter((key) => key !== id))
              }}>
              {name} <span className="reading" key={valueText(line.at(-1))}>{valueText(line.at(-1))}</span> <X />
            </button>
          ))}
        </div>
      )}
      {download === 'error' && <p role="alert" className="red">Chart download failed. Try the other image format.</p>}
      <div className="chart" ref={chart} data-zoomed={zoomed}>
        <svg width="100%" height="100%" role="slider" tabindex="0"
          aria-label={`${primary.name} ${period} returns by UTC sample`}
          aria-describedby={hint}
          aria-valuemin={0} aria-valuemax={last} aria-valuenow={index}
          aria-valuetext={`${date}: ${series.map(({ name, line }) => `${name} ${Number.isFinite(line[index]) ? valueText(line[index]) : 'unavailable'}`).join(', ')}`}
          onKeyDown={onKeyDown} onBlur={() => setCursor(null)}
          onFocus={(event) => { if (event.target.matches(':focus-visible')) setCursor(end) }}
          onPointerDown={startDrag} onPointerMove={point}
          onPointerUp={() => { if (drag.current?.dismiss != null) setCursor(null) }}
          onLostPointerCapture={() => { drag.current = null }}
          onPointerCancel={() => setCursor(null)}
          onPointerLeave={(event) => { if (event.pointerType !== 'touch') setCursor(null) }}>
          <Plot series={series} graph={graph} animate />
          <Crosshair series={series} graph={graph} index={index} active={cursor != null} />
        </svg>
        {cursor != null && (
          <div className="tooltip" aria-hidden="true" style={{
            left: width < 425 ? 0 : clamp(x(index) + (x(index) > width / 2 ? -224 : 12), 0, width - 212),
            ...(width < 425 && graph.y(primary.line[index]) < height / 2 && { top: 'auto', bottom: 0 }),
          }}>
            <span>{date}</span>
            {series.map(({ id, color, name, line }) => (
              <div key={id}>{name}<b style={{ color }}>{valueText(line[index])}</b></div>
            ))}
          </div>
        )}
      </div>
      <p id={hint} className="tc-hint">
        Arrows move between samples. Home / End jump to the first / last. + / − zoom, 0 resets. Esc hides values.
      </p>
      <p className="tc-touch">Tap to inspect · Tap the same point to dismiss</p>
      {(zoomed || expanded || embed) && (
        <div className="tc-caption">
          {zoomed && <span>{+(last / span).toFixed(1)}× · Drag or use arrow keys to pan</span>}
          {(expanded || zoomed) && <span>{approximate && 'Approx. '}{stamp(times[first])} – {stamp(times[end])}</span>}
          {(expanded || embed) && (
            <span className="tc-sources">
              <a href="https://www.coingecko.com/en/api/" target="_blank" rel="noreferrer">Powered by CoinGecko API</a>
              {publicReserves && (
                <a href="https://www.geckoterminal.com" target="_blank" rel="noreferrer">
                  On-chain data provided by GeckoTerminal
                </a>
              )}
            </span>
          )}
        </div>
      )}
      {picking && <Compare rows={rows} selected={selected} setSelected={setSelected} close={() => setPicking(false)} />}
    </div>
  )
  return expanded === 'dialog' ? (
    <Dialog title="Fullscreen chart" className="tc-full" close={() => setExpanded(false)}>{content}</Dialog>
  ) : content
}

export default function Chart({ line, benchmark, label = 'Basket', times, approximate, rows = noRows, period, embed = false, publicReserves = false }) {
  const [ids, setSelected] = useState([])
  const [showSol, setShowSol] = useState(true)
  const compared = useMemo(() => ids.map((id) => rows.find((row) => row.id === id)).filter(Boolean), [rows, ids])
  const series = useMemo(() => {
    const list = [{ id: 'primary', name: label, line, color: 'var(--accent)' }]
    if (showSol) list.push({ id: 'benchmark', name: 'SOL', line: benchmark, color: 'var(--benchmark)' })
    compared.forEach(({ id, symbol, line }, i) => {
      list.push({ id, name: symbol, line, color: `var(--compare${i + 1})` })
    })
    return list
  }, [line, benchmark, label, compared, showSol])
  if (!times.length) return <div className="empty" role="status">No chart samples available.</div>
  return (
    <View key={`${period}:${times.length}`} series={series} rows={rows} selected={compared.map(({ id }) => id)}
      setSelected={setSelected} showSol={showSol} setShowSol={setShowSol}
      times={times} approximate={approximate} period={period} embed={embed} publicReserves={publicReserves} />
  )
}
