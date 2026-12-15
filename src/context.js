import { day, periods, windowDays } from '../lib/calendar.js'
import { pct, stamp } from './analytics.js'
import { classifyRegime, regimeRules, regimeTitles } from './intelligence.js'
import { qualityLabel } from './quality.js'
import { points } from './trends.js'

const historical = 'Historical percentile'
const yesterday = 'What changed since yesterday'
const positive = (n) => Number.isFinite(n) && n > 0
const percent = (n, total) => `${((100 * n) / total).toFixed(1)}%`
const unavailable = (title, body, detail = '') => ({ title, body, detail, quality: 'Unavailable', proof: [] })
function coverage(result, count, gaps = false) {
  const quality = qualityLabel(count, result.selected, result.quality === 'Stale data')
  return gaps && quality === 'Complete coverage' ? 'Partial coverage' : quality
}

function complete(daily, days) {
  if (!daily || daily.length <= days) return false
  for (let i = 1; i <= days + 1; i++) if (!positive(daily.at(-i))) return false
  return true
}

function percentile(result, sol, period) {
  const days = windowDays(period)
  const end = sol.dailyEnd
  if (!periods.includes(period) || !Number.isFinite(end) || end % day ||
      !Number.isFinite(new Date(end).getTime()) || !complete(sol.daily, days))
    return unavailable(historical, `A complete ${period} window of UTC closes for SOL is required.`)

  // Freeze membership at the latest close. A gap in any member invalidates the
  // entire earlier window, never just that token's contribution to breadth.
  const cohort = result.universe.filter((t) => t.dailyEnd === end && complete(t.daily, days))
  const count = cohort.length
  const date = (offset) => stamp(end - offset * day).slice(0, 10)
  const bounds = `${date(days)} → ${date(0)} UTC · ${count}/${result.selected} selected tokens`
  if (count < 5) return unavailable(historical, `At least 5 tokens need complete ${period} closes.`, bounds)

  const possible = sol.daily.length - days - 1
  const wins = new Array(possible + 1).fill(0)
  const benchmarks = []
  // Scan backwards from each series' own end. Shorter series have no older
  // closes, even if SOL's calendar extends farther back.
  function scan(prices, benchmark) {
    let streak = 0
    for (let i = 0; i <= possible + days; i++) {
      const start = prices.at(-1 - i)
      streak = positive(start) ? streak + 1 : 0
      const offset = i - days
      if (offset < 0 || wins[offset] < 0) continue
      if (streak <= days) wins[offset] = -1
      else {
        const ratio = prices.at(-1 - offset) / start
        if (benchmark) benchmarks[offset] = ratio
        else if (ratio > benchmarks[offset]) wins[offset]++
      }
    }
  }
  scan(sol.daily, true)
  for (const token of cohort) scan(token.daily, false)
  let prior = 0, lower = 0, ties = 0
  for (let i = 1; i <= possible; i++) {
    if (wins[i] < 0) continue
    prior++
    if (wins[i] < wins[0]) lower++
    if (wins[i] === wins[0]) ties++
  }
  const range = possible ? ` ending ${date(possible)} to ${date(1)}` : ''
  const detail = `${bounds} · ${prior}/${possible} valid prior windows${range}. Fixed current cohort; gaps excluded. Survivorship bias is possible.`
  if (prior < 20)
    return unavailable(historical, 'At least 20 earlier windows need uninterrupted closes for the same tokens and SOL.', detail)

  const rank = percent(lower, prior)
  const body = `${period} breadth: ${wins[0]}/${count} beat SOL (${percent(wins[0], count)}). Breadth was strictly lower in ${rank} of prior windows (${lower}/${prior}). Ties: ${ties}, not counted as lower.`
  return {
    title: historical, body, detail, basis: 'daily', asOf: stamp(end),
    quality: coverage(result, count, prior < possible),
    get proof() {
      const prices = (name, series) => `${name}: ${series.at(-days - 1)} → ${series.at(-1)} USD (${pct((series.at(-1) / series.at(-days - 1) - 1) * 100)}).`
      return [
        `Daily UTC closes, not quotes. Return = end / start − 1 over ${days} day(s). Breadth = tokens strictly beating SOL / ${count}.`,
        `Daily steps from ${date(possible)} through ${date(1)} UTC (prior end dates). Windows can overlap. ${possible - prior} skipped for missing or invalid closes.`,
        `Wins by end date, newest first (— = skipped): ${wins.map((n, i) => `${date(i)}: ${n < 0 ? '—' : n}`).join('; ')}`,
        `Percentile = 100 × ${lower} strictly lower / ${prior} valid = ${rank}. ${ties} ties remain in the denominator. Latest: ${wins[0]}/${count}.`,
        `Current matched window: ${date(days)} → ${date(0)} UTC.`,
        prices('SOL', sol.daily),
        ...cohort.map((t) => prices(t.id, t.daily)),
      ]
    },
  }
}

function pair(prices) {
  if (!prices || prices.length < 49) return null
  const start = prices.at(-49), middle = prices.at(-25), end = prices.at(-1)
  if (!positive(start) || !positive(middle) || !positive(end)) return null
  return { start, middle, end, prior: (middle / start - 1) * 100, latest: (end / middle - 1) * 100 }
}

function summarize(rows, key, benchmark) {
  const count = rows.length
  let wins = 0, up = 0, down = 0, sum = 0, gross = 0, biggest = 0, leader
  for (const row of rows) {
    const change = row[key]
    sum += change
    if (change > benchmark) wins++
    if (change < 0) down++
    if (change <= 0) continue
    up++
    gross += change
    if (change > biggest) {
      biggest = change
      leader = row.symbol
    }
  }
  const basket = sum / count
  const label = classifyRegime({ count, basket, up, down, leaderShare: gross ? biggest / gross : 0 })
  const regime = regimeTitles[label] ?? 'Unclassified (n < 5)'
  return {
    wins, regime, basket,
    concentration: gross ? `${leader} ${percent(biggest, gross)}` : 'no gains',
    proof: `${wins}/${count} beat SOL; ${up} up, ${down} down. Mean ${pct(basket)} → ${regime}. Largest gain / sum of gains: ${gross ? `${biggest} / ${gross} (${leader})` : 'undefined (no gains)'}.`,
  }
}

function changes(result, sol) {
  const benchmark = pair(sol.prices)
  if (!benchmark) return unavailable(yesterday, 'Two consecutive 24h sparkline windows for SOL are required.')
  const rows = [], entered = [], exited = []
  for (const token of result.universe) {
    const sample = pair(token.prices)
    if (!sample) continue
    rows.push({ ...sample, symbol: token.symbol, id: token.id })
    const before = sample.prior > benchmark.prior
    const after = sample.latest > benchmark.latest
    if (after !== before) (after ? entered : exited).push(token.symbol)
  }
  const count = rows.length
  if (!count) return unavailable(yesterday, 'No selected tokens have both 24h sparkline returns.')
  const prior = summarize(rows, 'prior', benchmark.prior)
  const latest = summarize(rows, 'latest', benchmark.latest)
  const delta = points(100 * (latest.wins - prior.wins) / count)
  const body = `Beat SOL: ${prior.wins}/${count} → ${latest.wins}/${count} (${delta} pp). Equal weight: ${prior.regime} (${pct(prior.basket)}) → ${latest.regime} (${pct(latest.basket)}). Largest share of gross gains: ${prior.concentration} → ${latest.concentration}.`
  // Rotation uses the whole basket, not the sector filter. Its medians are
  // comparable only when the upstream sparkline sample is complete.
  const sectors = count === result.universe.length ? result.model.rotation : []
  const sectorShift = (s) => `${s.sector} (n=${s.count}): ${points(s.shift)} pp`
  const extremes = sectors.length > 1 ? [sectors[0], sectors.at(-1)] : sectors
  const shifts = sectors.length
    ? `Median return shift vs SOL across the basket${sectors.length > 2 ? ' (highest and lowest)' : ''}: ${extremes.map(sectorShift).join('; ')}.`
    : 'Sector shifts unavailable.'
  const detail = `${count}/${result.selected} matched · prior → latest 24h · approximate hourly samples without timestamps, not quotes.`
  const inputs = (id, row) => `${id}: ${row.start} → ${row.middle} → ${row.end} USD; ${pct(row.prior)} → ${pct(row.latest)}.`
  const { move, participation, concentration } = regimeRules
  return {
    title: yesterday, body, quality: coverage(result, count), detail, entered, exited, shifts, basis: 'hourly',
    get proof() {
      return [
        'Hourly sparkline offsets −48, −24 and 0. Return = 100 × (end / start − 1). Wins require a strictly higher return than SOL.',
        inputs('SOL', benchmark), ...rows.map((row) => inputs(row.id, row)),
        `Prior: ${prior.proof}`, `Latest: ${latest.proof}`,
        `Breadth change = 100 × (${latest.wins} − ${prior.wins}) / ${count} = ${delta} pp. Entered: ${entered.join(', ') || 'none'}. Exited: ${exited.join(', ') || 'none'}.`,
        `Equal-weight mean, minimum 5 tokens. At least +${move}%: broad rally if ≥${participation * 100}% rose and leader supplied <${concentration * 100}% of gross gains, otherwise concentrated. At most −${move}% with ≥${participation * 100}% down: broad decline. Otherwise mixed. No historical reserve proxy.`,
        sectors.length
          ? `All basket sectors (${sectors.reduce((n, s) => n + s.count, 0)}/${result.basketSize} tokens). Shift = latest minus prior median token return relative to SOL.`
          : shifts,
        ...sectors.map((s) => `${sectorShift(s)} (${points(s.prior)} → ${points(s.latest)} pp).`),
      ]
    },
  }
}

export function contextInsights(result, sol, period) {
  return [percentile(result, sol, period), changes(result, sol)]
}
