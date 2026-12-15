import { memo, useMemo, useState } from 'preact/compat'
import { compact, stamp, usd } from './analytics.js'
import { volatility } from './intelligence.js'
import { Skeleton } from './Skeleton.jsx'
import { useSnapshot } from './useSnapshot.js'
import './chart.css'

// The cursor moves independently of the price and volume scales.
const Bars = memo(function Bars({ candles, x, count }) {
  let top = -Infinity, bottom = Infinity, maxVolume = 1
  for (const bar of candles) {
    top = Math.max(top, bar[2])
    bottom = Math.min(bottom, bar[3])
    maxVolume = Math.max(maxVolume, bar[5])
  }
  const y = (value) => (top === bottom ? 82 : 8 + (148 * (top - value)) / (top - bottom))
  const width = Math.min(15, 350 / count)
  return candles.map(([ts, o, h, l, c, v], i) => (
    <g
      key={`${ts}:${o}:${h}:${l}:${c}:${v}`}
      transform={`translate(${x(i)} 0)`}
      color={c >= o ? 'var(--green)' : 'var(--red)'}
      fill="currentColor"
    >
      <path stroke="currentColor" d={`M0 ${y(h)}V${y(l)}`} />
      <rect
        x={-width / 2}
        width={width}
        y={y(Math.max(o, c))}
        height={Math.max(1, Math.abs(y(o) - y(c)))}
      />
      <rect
        x={-width / 2}
        width={width}
        y={201 - (v / maxVolume) * 33}
        height={(v / maxVolume) * 33}
        opacity=".45"
      />
    </g>
  ))
})

function Tape({ data: { candles, interval, fetched }, symbol }) {
  const [cursor, setCursor] = useState(null)
  const last = candles.length - 1
  const active = Math.min(cursor ?? last, last)
  const [time, open, high, low, close, volume] = candles[active]
  const { count, sigma, x } = useMemo(() => {
    const count = 1 + (candles[last][0] - candles[0][0]) / interval
    return {
      count,
      sigma: count === candles.length ? volatility(candles.map((c) => c[4])) : null,
      x: (i) => ((0.5 + (candles[i][0] - candles[0][0]) / interval) * 500) / count,
    }
  }, [candles, interval])
  const label = interval === 86400 ? '1D' : `${interval / 3600}H`
  const volatilityText = sigma == null ? 'insufficient continuous closes' : sigma.toFixed(2) + '%'
  const date = stamp(time * 1000)
  const o = usd(open), h = usd(high), l = usd(low), c = usd(close), v = compact(volume)
  const describe = `${date}: open ${o}, high ${h}, low ${l}, close ${c}, volume ${v}`
  const inspect = (e) => {
    if (!e.isPrimary) return
    const box = e.currentTarget.getBoundingClientRect()
    const target = (500 * (e.clientX - box.left)) / box.width
    // Missing intervals leave gaps; pick the nearest actual bar.
    let first = 0, end = last
    while (first < end) {
      const mid = Math.floor((first + end) / 2)
      if (target > (x(mid) + x(mid + 1)) / 2) first = mid + 1
      else end = mid
    }
    const tap = e.type === 'pointerdown' && e.pointerType === 'touch'
    if (tap) e.currentTarget.focus({ preventScroll: true })
    setCursor(tap && first === cursor ? null : first)
  }
  return (
    <div className="ohlcv">
      <div className="between">
        <b>Solana DEX · {label} candles</b>
        <span>{date}</span>
      </div>
      <p className="candle-values" aria-live="off">
        <span>O {o}</span> <span>H {h}</span> <span>L {l}</span> <span>C {c}</span> <span>Vol {v}</span>
      </p>
      <svg
        viewBox="0 0 500 202"
        role="slider"
        aria-label={`${symbol} OHLCV`}
        aria-description="Arrow keys step through candles. Page Up or Down moves ten bars. Home and End jump to the first and last."
        aria-valuetext={describe}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={active}
        tabindex="0"
        onPointerMove={inspect}
        onPointerDown={inspect}
        onPointerLeave={(e) => {
          if (e.pointerType !== 'touch') setCursor(null)
        }}
        onPointerCancel={() => setCursor(null)}
        onBlur={() => setCursor(null)}
        onKeyDown={(e) => {
          if (e.ctrlKey || e.altKey || e.metaKey) return
          if (e.key === 'Escape' && cursor != null) {
            e.preventDefault()
            e.stopPropagation()
            return setCursor(null)
          }
          const i = {
            ArrowLeft: active - 1, ArrowDown: active - 1, ArrowRight: active + 1, ArrowUp: active + 1,
            PageDown: active - 10, PageUp: active + 10, Home: 0, End: last,
          }[e.key]
          if (i != null) {
            e.preventDefault()
            setCursor(Math.max(0, Math.min(last, i)))
          }
        }}
      >
        {[8, 82, 156].map((level) => (
          <path key={level} stroke="var(--grid)" d={`M0 ${level}H500`} />
        ))}
        <Bars candles={candles} count={count} x={x} />
        <path stroke="var(--sub)" strokeDasharray="3 3" d={`M${x(active)} 0V202`} />
      </svg>
      <div className="between">
        <span>{stamp(candles[0][0] * 1000)}</span>
        <span>{stamp(candles[last][0] * 1000)}</span>
      </div>
      <p>Hover, tap or use arrow keys to inspect a candle.</p>
      <p>
        {label} volatility:{' '}
        <b className="reading" key={volatilityText}>{volatilityText}</b> ·{' '}
        {candles.length} bars. Sample SD of close-to-close log returns. UTC start times; latest bar may
        be open. Retrieved {stamp(fetched)}.
      </p>
    </div>
  )
}

export default function Candles({ id, symbol, period }) {
  const feed = useSnapshot(`/api/candles?id=${encodeURIComponent(id)}&period=${period}`)
  if (!feed.data && feed.loading) return <Skeleton>Loading onchain OHLCV…</Skeleton>
  return (
    <>
      {feed.error && (
        <p className="feed-note" role="status">
          {feed.data ? 'Refresh failed · showing the last OHLCV snapshot.' : 'Onchain OHLCV unavailable.'}{' '}
          <button disabled={feed.loading} onClick={feed.refresh}>{feed.loading ? 'Retrying…' : 'Retry'}</button>
        </p>
      )}
      {feed.data && <Tape data={feed.data} symbol={symbol} />}
    </>
  )
}
