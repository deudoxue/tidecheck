import { day } from '../lib/calendar.js'

export function sectorHeat(rows) {
  const groups = new Map()
  for (const { sector, change, edge } of rows) {
    if (!groups.has(sector)) groups.set(sector, { sector, change: 0, wins: 0, total: 0 })
    const group = groups.get(sector)
    group.total++
    group.change += change
    if (edge > 0) group.wins++
  }
  const sectors = [...groups.values()]
  for (const group of sectors) group.change /= group.total
  return sectors.sort((a, b) => b.change - a.change)
}

export function contributions({ rows, useReserves, totalReserve }) {
  const bars = []
  let gains = 0, losses = 0, max = 0
  for (const row of rows) {
    if (useReserves && row.reserve == null) continue
    const weight = useReserves ? row.reserve / totalReserve : 1 / rows.length
    const value = weight * row.change
    if (value > 0) gains += value
    else losses += value
    max = Math.max(max, Math.abs(value))
    bars.push({ row, weight, value })
  }
  bars.sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
  return { bars, gains, losses, max }
}

const positive = (n) => Number.isFinite(n) && n > 0

// Bisect the longer side near half the total area. Never enlarge small positions
// to fit labels: the accompanying ranked list keeps every token accessible.
export function treemap(rows, metric) {
  const cells = []
  let total = 0
  for (const row of rows) {
    const size = metric === 'change' ? Math.abs(row.change) : row[metric]
    if (!positive(size)) continue
    total += size
    cells.push({ row, size })
  }
  cells.sort((a, b) => b.size - a.size)
  function place(start, end, sum, left, top, width, height) {
    if (end === start + 1) {
      Object.assign(cells[start], { left, top, width, height })
      return
    }
    let mid = start + 1, before = cells[start].size
    while (mid < end - 1 && before * 2 + cells[mid].size <= sum) before += cells[mid++].size
    // Sum the smaller side directly, even if one dominant token rounds to 100%.
    let after = 0
    for (let i = mid; i < end; i++) after += cells[i].size
    if (width * 1.7 >= height) {
      const split = width * (before / sum)
      place(start, mid, before, left, top, split, height)
      place(mid, end, after, left + split, top, width * (after / sum), height)
    } else {
      const split = height * (before / sum)
      place(start, mid, before, left, top, width, split)
      place(mid, end, after, left, top + split, width, height * (after / sum))
    }
  }
  if (cells.length) place(0, cells.length, total, 0, 0, 100, 100)
  return cells
}

export function scatter(rows, benchmark) {
  const points = []
  let low = Math.min(0, benchmark), high = Math.max(0, benchmark)
  for (const row of rows) {
    if (!positive(row.reserve)) continue
    low = Math.min(low, row.change)
    high = Math.max(high, row.change)
    points.push({ row, size: row.reserve })
  }
  if (!points.length) return null
  points.sort((a, b) => b.size - a.size)
  const min = points.at(-1).size, max = points[0].size
  const start = Math.log10(min), span = Math.log10(max) - start
  const ticks = span ? [min, 10 ** (start + span / 2), max] : [min]
  if (low === high) { low = -1; high = 1 }
  const y = (n) => 100 * (high - n) / (high - low)
  for (const point of points) {
    point.x = span ? 100 * (Math.log10(point.size) - start) / span : 50
    point.y = y(point.row.change)
  }
  return { points, ticks, high, low, sol: y(benchmark), zero: y(0) }
}

// Each slot is the 24 hours ending at a specific UTC midnight. Align even
// shorter or lagging series by date, never by the position of the last quote.
function returns({ daily, dailyEnd }, end, days) {
  const values = new Array(days).fill(null)
  if (!daily || !Number.isFinite(dailyEnd) || dailyEnd % day) return values
  const offset = daily.length - days + (end - dailyEnd) / day
  for (let i = 0; i < days; i++) {
    const a = daily[offset + i - 1], b = daily[offset + i]
    if (positive(a) && positive(b)) {
      const change = (b / a - 1) * 100
      if (Number.isFinite(change)) values[i] = change
    }
  }
  return values
}

export function dailyGrid(universe, sol, requested) {
  const end = sol.dailyEnd
  if (!Number.isFinite(end) || end % day || !(sol.daily?.length > 1)) return null
  const days = Math.min(requested, sol.daily.length - 1)
  const start = end - (days - 1) * day
  const benchmark = { id: 'solana', symbol: 'SOL', values: returns(sol, end, days) }
  const tokens = universe.map(({ id, symbol, daily, dailyEnd }) => ({
    id, symbol, values: returns({ daily, dailyEnd }, end, days),
  }))
  return { start, end, days, benchmark, tokens }
}

export function breadthCalendar({ start, benchmark, tokens }) {
  return benchmark.values.map((sol, i) => {
    let total = 0, wins = 0
    if (sol != null) {
      for (const { values } of tokens) {
        if (values[i] == null) continue
        total++
        if (values[i] > sol) wins++
      }
    }
    return { time: start + i * day, sol, wins, total, share: total ? wins / total : null }
  })
}

export const minPairs = 10

// Online centered sums over the intersection only; one token's gap need not
// remove the same day from every other pair in the matrix.
export function correlation(a, b) {
  let count = 0, x = 0, y = 0, xx = 0, yy = 0, xy = 0
  for (let i = 0; i < a.length; i++) {
    if (a[i] == null || b[i] == null) continue
    count++
    const dx = a[i] - x, dy = b[i] - y
    x += dx / count
    y += dy / count
    xx += dx * (a[i] - x)
    yy += dy * (b[i] - y)
    xy += dx * (b[i] - y)
  }
  const r = count >= minPairs && xx > 0 && yy > 0 ? xy / Math.sqrt(xx) / Math.sqrt(yy) : null
  return { count, r: Number.isFinite(r) ? Math.max(-1, Math.min(1, r)) : null }
}
