import { memo, useId, useLayoutEffect, useRef, flushSync } from 'preact/compat'
import { createRoot } from 'preact/compat/client'
import { pct, stamp } from './analytics.js'
import { geometry } from './chartGeometry.js'

export const valueText = (value) => Number.isFinite(value) ? pct(value) : '—'

export const Plot = memo(function Plot({ series, graph, animate = false }) {
  const id = useId()
  const previous = useRef(null)
  const trace = useRef(null)
  const shade = useRef(null)
  const { width, height, ticks, paths, labels, left, right, low, high, x, y } = graph
  const endpoint = labels.at(-1).index
  const close = series[0].line[endpoint]
  const tag = width >= 500 && Number.isFinite(close) && Math.abs(close) < 1000
  useLayoutEffect(() => {
    if (!animate || !matchMedia('(prefers-reduced-motion: no-preference)').matches) return
    // A refreshed snapshot can contain identical samples in new arrays.
    // Never key motion to the viewport, cursor or fetched timestamp.
    const prior = previous.current
    previous.current = series
    if (prior?.length === series.length && series.every(({ id, line }, i) =>
      prior[i].id === id && (line === prior[i].line || line.every((n, j) => n === prior[i].line[j]))
    )) return
    const fade = trace.current.animate({ opacity: [0.35, 1] }, { duration: 220, easing: 'ease-out' })
    const sweep = shade.current.animate(
      { clipPath: ['inset(0 100% 0 0)', 'inset(0 0% 0 0)'] },
      { duration: 360, easing: 'cubic-bezier(.2,.65,.4,1)' },
    )
    return () => {
      fade.cancel()
      sweep.cancel()
    }
  }, [animate, series])
  return (
    <g fontSize={width < 450 ? 11 : 12} fill="var(--muted)">
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="var(--accent)" stopOpacity=".32" />
          <stop offset=".7" stopColor="var(--accent)" stopOpacity=".08" />
          <stop offset="1" stopColor="var(--accent)" stopOpacity=".01" />
        </linearGradient>
      </defs>
      {ticks.map(({ value, label }) => (
        <g key={value}>
          <line x1={left} x2={right} y1={y(value)} y2={y(value)}
            stroke={value ? 'var(--grid)' : 'var(--muted)'} strokeDasharray={value ? 'none' : '3 4'}
            opacity={value ? 1 : 0.65} />
          {(!tag || Math.abs(y(value) - y(close)) > 20) &&
            <text x={width - 1} y={y(value) + 4} textAnchor="end">{label}</text>}
        </g>
      ))}
      {labels.map(({ index, label }, i) => (
        <g key={index}>
          <line x1={x(index)} x2={x(index)} y1={graph.top} y2={graph.bottom} stroke="var(--grid)" opacity=".55" />
          <text x={x(index)} y={height - 6}
            textAnchor={i === 0 ? 'start' : i === labels.length - 1 ? 'end' : 'middle'}>
            {label}
          </text>
        </g>
      ))}
      <g ref={trace}>
        <path ref={shade} d={paths[0].area} fill={`url(#${id})`} />
        {paths.map(({ path }, i) => (
          <path key={series[i].id} d={path} fill="none" stroke={series[i].color}
            strokeWidth={i ? 1.7 : 2.3} strokeLinecap="round" strokeLinejoin="round" />
        ))}
        {tag && (
          <g transform={`translate(${width - 68} ${y(close)})`}>
            <rect y="-11" width="68" height="22" rx="4" fill="var(--accent)" />
            <text x="34" y="4" textAnchor="middle" fontWeight="650" style={{ fill: 'var(--panel)' }}>{pct(close)}</text>
          </g>
        )}
        {high != null && [high, low].map((index) => {
          const value = series[0].line[index]
          const anchor = x(index) < left + 53 ? 'start' : x(index) > right - 53 ? 'end' : 'middle'
          return (
            <g key={index}>
              <circle cx={x(index)} cy={y(value)} r="3" fill="var(--accent)" stroke="var(--panel)" />
              <text x={x(index)} y={y(value) + (index === high ? -9 : 16)} textAnchor={anchor}
                style={{ fill: 'var(--accent)' }} stroke="var(--panel)" strokeWidth="4" paintOrder="stroke"
                fontWeight="600">
                {index === high ? 'High' : 'Low'} {pct(value)}
              </text>
            </g>
          )
        })}
      </g>
    </g>
  )
})

export function Crosshair({ graph, series, index, active }) {
  const { left, right, top, bottom, x, y } = graph
  const primary = series[0].line[index]
  return (
    <g>
      {active && (
        <g stroke="var(--muted)" strokeDasharray="3 3">
          <line x1={x(index)} x2={x(index)} y1={top} y2={bottom} />
          {Number.isFinite(primary) && <line x1={left} x2={right} y1={y(primary)} y2={y(primary)} />}
        </g>
      )}
      {series.map(({ line, color, id }) => Number.isFinite(line[index]) && (
        <g key={id} transform={`translate(${x(index)} ${y(line[index])})`} fill={color}>
          <circle r="8" opacity=".18" />
          <circle r="4" stroke="var(--panel)" strokeWidth="1.2" />
        </g>
      ))}
    </g>
  )
}

// Render the same plot at a fixed size, independent of the device, cursor and animation state.
function snapshot(node, series, times, approximate, period, range, publicReserves) {
  const theme = getComputedStyle(node)
  const colors = {}
  for (const name of ['panel', 'ink', 'muted', 'grid', 'accent', 'benchmark', 'compare1', 'compare2', 'compare3']) {
    colors[`--${name}`] = theme.getPropertyValue(`--${name}`)
  }
  const { first, span } = range
  const end = first + span
  const graph = geometry(series, times, range, 960, 320)
  const container = document.createElement('div')
  const root = createRoot(container)
  try {
    flushSync(() => root.render(
      <svg width="1024" height="480" viewBox="0 0 1024 480" style={colors}
        fontFamily="Inter Variable, sans-serif" fill="var(--ink)">
        <rect width="1024" height="480" fill="var(--panel)" />
        <text x="32" y="40" fontSize="21" fontWeight="600">Tidecheck · {period} returns</text>
        <text x="992" y="40" fontSize="14" textAnchor="end" fill="var(--muted)">
          {approximate && 'Approx. '}{stamp(times[first])} – {stamp(times[end])}
        </text>
        {series.map(({ id, name, color, line }, i) => (
          <text key={id} x={32 + i * 192} y="80" fontSize="15" fill={color} fontWeight="600">
            {name} {valueText(line[end])}
          </text>
        ))}
        <g transform="translate(32 96)"><Plot graph={graph} series={series} /></g>
        <text x="32" y="434" fontSize="13" fill="var(--muted)">
          Returns since {stamp(times[0])}{approximate && ' · Approximate sample times'}
        </text>
        <a href="https://www.coingecko.com/en/api/">
          <text x="32" y="460" fontSize="14" fill="var(--muted)">
            Powered by CoinGecko API https://www.coingecko.com/en/api/
          </text>
        </a>
        {publicReserves && (
          <a href="https://www.geckoterminal.com">
            <text x="992" y="460" fontSize="14" textAnchor="end" fill="var(--muted)">
              On-chain data provided by GeckoTerminal https://www.geckoterminal.com
            </text>
          </a>
        )}
      </svg>,
    ))
    const xml = new XMLSerializer().serializeToString(container.firstElementChild)
    return new Blob([xml], { type: 'image/svg+xml;charset=utf-8' })
  } finally {
    root.unmount()
  }
}

async function png(url) {
  const image = new Image()
  image.src = url
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = image.width * 2
  canvas.height = image.height * 2
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject()))
}

export async function downloadChart(format, node, series, times, approximate, period, range, publicReserves) {
  const svg = snapshot(node, series, times, approximate, period, range, publicReserves)
  const source = URL.createObjectURL(svg)
  const link = document.createElement('a')
  try {
    link.download = `tidecheck-${period}-${times[range.first + range.span]}.${format}`
    link.href = format === 'png' ? URL.createObjectURL(await png(source)) : source
    link.click()
  } finally {
    // Let the browser begin consuming the download before revoking its URL.
    setTimeout(() => {
      URL.revokeObjectURL(source)
      if (format === 'png' && link.href) URL.revokeObjectURL(link.href)
    }, 1000)
  }
}
