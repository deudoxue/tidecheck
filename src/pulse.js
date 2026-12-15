import { longWindow, windowDays } from '../lib/calendar.js'
import { cutoff, stamp, pct } from './analytics.js'

// The initial screen only needs three of the hourly observations for a
// prior-day comparison. Once hourly data arrives use the exact same offsets.
export function sampledDay(t) {
  return t.prices ? [t.prices.at(-49), t.prices.at(-25), t.prices.at(-1)] : t.sampledDay
}

function pair(t, period) {
  if (!longWindow(period)) return sampledDay(t)
  const width = windowDays(period)
  return t.daily?.length >= 2 * width + 1 && t.daily.slice(-2 * width - 1).every(p => p > 0)
    ? [t.daily.at(-2 * width - 1), t.daily.at(-width - 1), t.daily.at(-1)] : null
}

function compare(triple, benchmark, i) {
  return triple[i] / triple[i - 1] > benchmark[i] / benchmark[i - 1]
}

export function changeSummary(stats, sol, period, previous) {
  const prior = previous && new Map(previous.tokens.map(t => [t.id, t[period]]))
  let matched = 0, before = 0, after = 0
  if (prior && Number.isFinite(previous.sol[period])) {
    for (const row of stats.rows) {
      const old = prior.get(row.id)
      if (!Number.isFinite(old)) continue
      before += old > previous.sol[period]
      after += row.edge > 0
      matched++
    }
    if (matched) return `Since your visit (${stamp(previous.fetched)}), ${period} wins vs SOL went from ${before} to ${after} among ${matched} matched tokens.`
  }
  const bench = pair(sol, period)
  if (bench) for (const token of stats.rows) {
    const samples = pair(token, period)
    if (!samples) continue
    matched++
    before += compare(samples, bench, 1)
    after += compare(samples, bench, 2)
  }
  if (!matched) return 'Not enough matched observations for a prior window. No change inferred.'
  const basis = longWindow(period) ? `consecutive ${period} windows through ${stamp(sol.dailyEnd)}` : 'consecutive 24h windows · approximate hourly samples'
  return `${before} → ${after} of ${matched} beat SOL across ${basis}.`
}

export function watchSummary(stats) {
  const { all, influence, benchmark, line } = stats
  const sol = benchmark.at(-1)
  if (influence && influence.impact >= 0.005 && (influence.without > sol) !== (line.at(-1) > sol))
    return `${influence.symbol} changes the verdict. Without it: ${pct(influence.without)} vs SOL ${pct(sol)}.`
  const need = Math.floor(all.total / 2) + 1
  const lead = all.wins >= need
  const count = lead ? all.wins - need + 1 : need - all.wins
  return `${count} ${count === 1 ? 'token' : 'tokens'} would need to ${lead ? 'stop beating' : 'start beating'} SOL to ${lead ? 'lose' : 'gain'} a majority with this coverage.`
}

export function splitReserves(stats, choice) {
  if (choice === '$1M') return { threshold: cutoff, large: stats.large, small: stats.small }
  const known = stats.rows.filter(t => t.reserve != null)
  if (!known.length) return null
  let threshold
  if (choice.startsWith('P')) {
    const values = known.map(t => t.reserve).sort((a, b) => a - b)
    threshold = values[Math.ceil(values.length * Number(choice.slice(1)) / 100) - 1]
  } else threshold = choice === '$250K' ? 250_000 : 5_000_000
  const large = { total: 0, wins: 0 }, small = { total: 0, wins: 0 }
  for (const t of known) {
    const group = t.reserve >= threshold ? large : small
    group.total++
    if (t.edge > 0) group.wins++
  }
  return { threshold, large, small }
}
