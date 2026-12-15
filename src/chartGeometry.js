const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const hour = new Intl.DateTimeFormat('en-US', {
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC',
})

export const minSpan = 4
export const clamp = (value, low, high) => Math.max(low, Math.min(high, value))

// A span counts intervals, not points: both ends are included.
export function zoomRange({ first, span }, last, factor, anchor = first + span / 2) {
  const next = clamp(Math.round(span * factor), Math.min(last, minSpan), last)
  const offset = span ? ((anchor - first) * next) / span : 0
  return { first: clamp(Math.round(anchor - offset), 0, last - next), span: next }
}

function labels(times, first, span, width) {
  const duration = times[first + span] - times[first]
  const hours = duration <= 86400000
  const limit = Math.min(span, clamp(Math.floor(width / 78), 1, 7))
  const mixed = !hours && duration < 86400000 * limit
  const count = mixed ? Math.min(limit, Math.max(1, Math.floor(width / 124))) : limit
  const ticks = []
  for (let n = 0; n <= count; n++) {
    const index = first + (count ? Math.round((n * span) / count) : 0)
    const time = times[index]
    const label = hours ? hour.format(time) : day.format(time)
    ticks.push({ index, label: mixed ? `${label} ${hour.format(time)}` : label })
  }
  return ticks
}

function pathFor(line, first, end, x, y, bottom) {
  let path = '', area = '', segment = '', start
  // Each finite run gets its own fill, never a bridge across a gap.
  for (let i = first; i <= end + 1; i++) {
    if (i <= end && Number.isFinite(line[i])) {
      if (!segment) start = x(i)
      segment += `${segment ? 'L' : 'M'}${x(i)} ${y(line[i])}`
    } else if (segment) {
      path += segment
      if (bottom) area += `${segment}L${x(i - 1)} ${bottom}L${start} ${bottom}Z`
      segment = ''
    }
  }
  return { path, area }
}

export function geometry(series, times, { first, span }, width, height) {
  const end = first + span
  let min = Infinity, max = -Infinity, low, high
  for (let n = 0; n < series.length; n++) {
    const { line } = series[n]
    for (let i = first; i <= end; i++) {
      const value = line[i]
      if (!Number.isFinite(value)) continue
      if (value < min) {
        min = value
        if (!n) low = i
      }
      if (value > max) {
        max = value
        if (!n) high = i
      }
    }
  }
  if (low === high) low = high = undefined
  if (min === Infinity) min = max = 0
  if (min === max) {
    const pad = Math.abs(min) * 0.05 || 1
    min -= pad
    max += pad
  }
  const raw = (max - min) / 4
  const unit = 10 ** Math.floor(Math.log10(raw))
  const step = unit * [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((v) => v >= raw / unit)
  const from = Math.floor(min / step), to = Math.ceil(max / step)
  const decimals = clamp(1 - Math.floor(Math.log10(step)), 0, 12)
  const ticks = Array.from({ length: to - from + 1 }, (_, n) => {
    const value = (from + n) * step
    return { value, label: `${+value.toFixed(decimals)}%` }
  })
  const gutter = Math.max(width >= 500 ? 78 : 44, ...ticks.map(({ label }) => label.length * 8 + 10))
  const left = 8, right = Math.max(left + 1, width - gutter), top = 22, bottom = height - 44
  const x = (i) => Math.round((left + (right - left) * (span ? (i - first) / span : 0.5)) * 10) / 10
  const y = (v) => Math.round((bottom - ((v / step - from) / (to - from)) * (bottom - top)) * 10) / 10
  const paths = series.map(({ line }, i) => pathFor(line, first, end, x, y, i ? 0 : bottom))
  return {
    width, height, left, right, top, bottom, x, y, ticks, paths, low, high,
    labels: labels(times, first, span, right - left),
  }
}
