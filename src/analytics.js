import { day, longWindow, windowDays } from '../lib/calendar.js'

export const cutoff = 1_000_000
export const pct = (n) => `${n > 0 ? '+' : ''}${n.toFixed(2)}%`
const fractional = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 4 })
const dollars = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const abbreviated = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 })
export const usd = (n) => (n == null ? '—' : '$' + (n < 1 ? fractional : dollars).format(n))
export const compact = (n) => (n == null ? '—' : '$' + abbreviated.format(n))
export const rate = (group) => (group.total ? `${Math.round((100 * group.wins) / group.total)}%` : '—')
export const time = (date) => new Date(date).toISOString().slice(11, 16) + ' UTC'
export const stamp = (date) => new Date(date).toISOString().slice(0, 10) + ' ' + time(date)

// CoinGecko's hourly samples have no timestamps. Anchor both ends to the quoted window return.
export function series(token, window) {
  if (longWindow(window)) {
    const prices = token.daily.slice(-windowDays(window) - 1)
    return prices.map((value) => (value / prices[0] - 1) * 100)
  }
  if (token.missingSpark) return [0, token[window]]
  const hours = window === '24H' ? 24 : 168
  const start = token.price / (1 + token[window] / 100)
  if (token.samples) {
    return [0, ...token.samples[window].map((value) => (value / start - 1) * 100), token[window]]
  }
  const line = new Array(hours + 1)
  line[0] = 0
  // The final sample aligns with the quote, which replaces it at index hours.
  const offset = token.prices.length - 1 - hours
  for (let i = 1; i < hours; i++) line[i] = (token.prices[offset + i] / start - 1) * 100
  line[hours] = token[window]
  return line
}

export function analyze(tokens, sol, window, weighted, endpointsOnly = false) {
  // A valid return is not evidence of an intraday path. Never change the basket
  // halfway through a chart or draw an interpolated trace through missing prices.
  const incomplete = !longWindow(window) && (sol.missingSpark || tokens.some(t => t.missingSpark))
  const rows = tokens.map((t) => ({
    ...t,
    change: t[window],
    edge: t[window] - sol[window],
    line: endpointsOnly ? [0, t[window]] : series(t, window),
  }))
  const group = (list) => ({ wins: list.filter((t) => t.edge > 0).length, total: list.length })
  const small = group(rows.filter((t) => t.reserve != null && t.reserve < cutoff))
  const large = group(rows.filter((t) => t.reserve >= cutoff))
  const all = group(rows)
  endpointsOnly ||= !!incomplete
  const benchmark = endpointsOnly ? [0, sol[window]] : series(sol, window)
  const totalReserve = rows.reduce((sum, row) => sum + (row.reserve ?? 0), 0)
  const useReserves = weighted && totalReserve > 0
  const weight = (row) => (useReserves ? (row.reserve ?? 0) / totalReserve : 1 / rows.length)
  const line = new Array(benchmark.length).fill(0)
  for (const row of rows) {
    const share = weight(row)
    if (!share) continue
    if (endpointsOnly) line[1] += row.change * share
    else for (let i = 1; i < line.length; i++) line[i] += row.line[i] * share
  }
  // Drop each constituent once and redistribute its weight proportionally.
  let influence = null
  const basket = line.at(-1)
  for (const row of rows) {
    const share = weight(row)
    if (!share) continue
    // A dominant position can round to 100% or erase small contributions
    // during subtraction. Rebuild the remainder in that case.
    const contribution = share * row.change
    let without
    if (share > 0.5 || Math.abs(basket - contribution) < Math.abs(contribution) * 1e-8) {
      let sum = 0, remaining = 0
      for (const peer of rows) {
        if (peer === row) continue
        const w = weight(peer)
        sum += peer.change * w
        remaining += w
      }
      if (!remaining) continue
      without = sum / remaining
    } else without = (basket - contribution) / (1 - share)
    row.without = without
    const impact = Math.abs(without - basket)
    if (impact > (influence?.impact ?? 0)) influence = { id: row.id, symbol: row.symbol, without, impact }
  }
  const approximate = !longWindow(window)
  const end = approximate ? Date.parse(sol.updated) : sol.dailyEnd
  const step = (windowDays(window) * day) / (benchmark.length - 1)
  const times = benchmark.map((_, i) => end - (benchmark.length - 1 - i) * step)
  return {
    rows,
    all,
    small,
    large,
    line,
    benchmark,
    useReserves,
    totalReserve,
    influence,
    times,
    approximate,
    endpointsOnly,
  }
}

export function brief({ all, small, large, line, benchmark, useReserves, influence }) {
  const basket = useReserves ? 'Reserve-weighted' : 'Equal-weight'
  const sol = benchmark.at(-1)
  const lead = `${basket} basket ${pct(line.at(-1))} vs SOL ${pct(sol)}.`
  const breadth =
    small.total && large.total
      ? ` Below $1M in Solana reserves, ${rate(small)} beat SOL versus ${rate(large)} at $1M or more.`
      : ` ${all.wins} of ${all.total} ${all.total === 1 ? 'token' : 'tokens'} beat SOL.`
  if (!influence || influence.impact < 0.005) return lead + breadth
  const { symbol, without } = influence
  const verdict = without > sol ? 'ahead of' : without < sol ? 'behind' : 'level with'
  return `${lead} Without ${symbol}, the basket would be ${pct(without)}, ${verdict} SOL.${breadth}`
}
