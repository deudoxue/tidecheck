import { day, longWindow, windowDays } from '../lib/calendar.js'
import { analyze } from './analytics.js'
import { fragility } from './fragility.js'
import { regimeRules } from './intelligence.js'

const midnight = time => Math.floor(time / day) * day
const positive = n => Number.isFinite(n) && n > 0
const change = (start, end) => (end / start - 1) * 100
const horizon = 7

// A missing exit invalidates the outcome, not the signal. Never redistribute
// the position of an asset that disappeared after the score was observed.
function archiveEdge(start, exit, rows, totalReserve, weighted) {
  if (!exit || !positive(start.sol.price) || !positive(exit.sol.price)) return null
  const prices = new Map(exit.tokens.map(t => [t.id, t.price]))
  let basket = 0
  for (const row of rows) {
    const weight = weighted ? (row.reserve ?? 0) / totalReserve : 1 / rows.length
    if (!weight) continue
    const end = prices.get(row.id)
    if (!positive(row.price) || !positive(end)) return null
    basket += weight * change(row.price, end)
  }
  return basket - change(start.sol.price, exit.sol.price)
}

function dailyReturn(token, time, days) {
  if (!token?.daily) return null
  const end = token.daily.length - 1 - (token.dailyEnd - time) / day
  if (end < days || end >= token.daily.length) return null
  for (let i = end - days; i <= end; i++) if (!positive(token.daily[i])) return null
  return change(token.daily[end - days], token.daily[end])
}

function archiveDays(data, observations, view) {
  const { period, weight, sector, basket } = view
  const ids = basket && new Set(basket)
  const weighted = weight === 'Reserve weight'
  const daily = longWindow(period) && new Map(data.tokens.map(t => [t.id, t]))
  const days = windowDays(period)
  const dates = new Map()
  for (const entry of observations) {
    if (entry.fetched <= data.fetched) dates.set(midnight(entry.fetched), entry)
  }
  const history = []
  for (const [time, entry] of dates) {
    const members = entry.tokens.filter(t => (!ids || ids.has(t.id)) && (sector === 'All sectors' || sector === t.sector))
    const sol = daily ? dailyReturn(data.sol, time, days) : entry.sol[period]
    const rows = []
    for (const t of members) {
      const value = daily ? dailyReturn(daily.get(t.id), time, days) : t[period]
      if (Number.isFinite(value)) rows.push(daily ? { ...t, [period]: value } : t)
    }
    const point = {
      fetched: entry.fetched, members, count: rows.length, score: null, edge: null,
      reserves: rows.filter(t => t.reserve != null).length,
      reason: 'Missing SOL or member returns.',
    }
    history.push(point)
    if (!Number.isFinite(sol) || !rows.length) continue
    const stats = analyze(rows, { [period]: sol }, period, weighted, true)
    const index = fragility(stats, members.length)
    if (index.score == null) {
      point.reason = index.body
      continue
    }
    point.score = index.score
    point.factors = index.factors
    const exit = dates.get(time + horizon * day)
    point.edge = archiveEdge(entry, exit, rows, stats.totalReserve, weighted)
    if (point.edge != null) point.exit = exit.fetched
  }
  return history
}

// Equal-weight proxy from the current selection. Only the trailing window
// determines membership; future observations are used solely for performance.
function priceStudy(universe, sol, period) {
  if (!sol.daily) return null
  const days = windowDays(period)
  const series = universe.filter(t => t.daily && t.dailyEnd === sol.dailyEnd)
    .map(t => ({ prices: t.daily, offset: t.daily.length - sol.daily.length, streak: 0 }))
  const rallies = []
  let solStreak = 0, windows = 0
  for (let i = 0; i < sol.daily.length; i++) {
    solStreak = positive(sol.daily[i]) ? solStreak + 1 : 0
    let count = 0, total = 0, largest = 0, gross = 0
    for (const item of series) {
      const end = i + item.offset
      item.streak = positive(item.prices[end]) ? item.streak + 1 : 0
      if (item.streak <= days) continue
      const value = change(item.prices[end - days], item.prices[end])
      total += value
      count++
      if (value > 0) {
        largest = Math.max(largest, value)
        gross += value
      }
    }
    if (count < 5 || solStreak <= days) continue
    windows++
    if (total / count < regimeRules.move - 1e-12) continue
    const time = sol.dailyEnd - (sol.daily.length - 1 - i) * day
    const point = { time, score: 100 * largest / gross, edge: null }
    rallies.push(point)
    if (!positive(sol.daily[i + horizon])) continue
    let next = 0
    for (const { prices, offset, streak } of series) {
      if (streak <= days) continue
      const end = i + offset
      if (!positive(prices[end + horizon])) {
        next = null
        break
      }
      next += change(prices[end], prices[end + horizon])
    }
    if (next != null) point.edge = next / count - change(sol.daily[i], sol.daily[i + horizon])
  }
  return {
    start: sol.dailyEnd - (sol.daily.length - 1) * day, end: sol.dailyEnd,
    windows, rallies: rallies.length, groups: outcomes(rallies),
  }
}

function outcomes(points) {
  const groups = [[], []]
  for (const point of points) groups[Number(point.score >= 50 - 1e-12)].push(point)
  return groups.map(group => {
    const values = group.map(p => p.edge).filter(Number.isFinite)
    const n = values.length
    const mean = n ? values.reduce((sum, n) => sum + n, 0) / n : null
    const sd = n > 1 ? Math.sqrt(values.reduce((sum, n) => sum + (n - mean) ** 2, 0) / (n - 1)) : null
    return { signals: group.length, n, mean, sd, wins: values.filter(n => n > 0).length }
  })
}

// Doubling one factor makes its weight 2/6 and every other weight 1/6.
function sensitivity(current, points) {
  const factors = current.factors ?? points.at(-1)?.factors
  if (!factors) return []
  return factors.map(({ label }, i) => {
    const reweight = parts => Math.round(100 * (parts.reduce((sum, f) => sum + f.value, 0) + parts[i].value) / (parts.length + 1))
    let switches = 0
    for (const p of points) if ((reweight(p.factors) >= 50) !== (p.score >= 50)) switches++
    return { label, score: current.factors ? reweight(current.factors) : null, switches }
  })
}

export function validation(result, view, data, observations) {
  const history = archiveDays(data, observations, view)
  const points = history.filter(p => p.score != null && p.fetched < midnight(data.fetched))
  const scores = points.map(p => p.score).sort((a, b) => a - b)
  const current = result.fragility
  const n = scores.length
  const percentile = n && current.score != null ? 100 * scores.filter(s => s <= current.score).length / n : null
  const bins = [0, 0, 0, 0, 0]
  for (const score of scores) bins[Math.min(4, Math.floor(score / 20))]++
  return {
    history, n, percentile, bins, groups: outcomes(points),
    median: n ? (scores[Math.floor(n / 2)] + scores[Math.floor((n - 1) / 2)]) / 2 : null,
    sensitivity: sensitivity(current, points),
    prices: priceStudy(result.universe, data.sol, view.period),
  }
}
