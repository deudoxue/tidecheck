import { pct } from './analytics.js'
import { regimeRules, pp } from './intelligence.js'
import { qualityLabel } from './quality.js'

const percent = value => `${(value * 100).toFixed(1)}%`
const mean = parts => parts.reduce((sum, part) => sum + part.value, 0) / parts.length

// These are stress diagnostics, not fitted weights or probabilities. Keep the
// denominator fixed: dropping an unavailable factor would change the scale.
export function fragility(stats, selected, stale = false) {
  const { rows, small, large, totalReserve, useReserves, all } = stats
  const basket = stats.line.at(-1)
  const title = 'Rally Fragility Index'
  const missing = body => ({ title, body, score: null })
  if (all.total < 5) return missing('At least five tokens with returns are required.')
  if (basket < regimeRules.move - 1e-12)
    return missing(`No rally to score. Basket ${pct(basket)}; the minimum move is +${regimeRules.move.toFixed(2)}%.`)
  if (small.total < 3 || large.total < 3)
    return missing('No score: each reserve cohort needs at least three observed tokens.')
  let equal = 0, weighted = 0, gross = 0, known = 0
  const top = []
  for (const row of rows) {
    equal += row.change / all.total
    const reserveShare = row.reserve > 0 ? row.reserve / totalReserve : 0
    if (reserveShare > 0) known++
    weighted += row.change * reserveShare
    const share = useReserves ? reserveShare : 1 / all.total
    const gain = share * row.change
    if (gain <= 0) continue
    gross += gain
    if (top.length === 3 && gain <= top[2].gain) continue
    top.push({ gain, row })
    top.sort((a, b) => b.gain - a.gain)
    if (top.length > 3) top.pop()
  }
  if (known < 5) return missing('No score: the weighting comparison needs five positive reserve readings.')
  const leader = top[0]
  const three = top.reduce((sum, item) => sum + item.gain, 0)
  const without = leader.row.without
  const factors = [
    { label: 'Top three gains', value: Math.min(1, three / gross),
      evidence: `${top.map(item => item.row.symbol).join(', ')}: ${pp(three)} ÷ ${pp(gross)} of gross positive contributions. Count at most three contributors.` },
    { label: 'Not beating SOL', value: (all.total - all.wins) / all.total,
      evidence: `${all.total - all.wins} of ${all.total} returns were at or below SOL (${pct(stats.benchmark.at(-1))}). Each token counts once.` },
    { label: 'Leader removal', value: Math.max(0, Math.min(1, (basket - without) / basket)),
      evidence: `Remove ${leader.row.symbol}, the largest positive contributor, then rescale the rest: (${pct(basket)} − ${pct(without)}) ÷ ${pct(basket)}. Clip to 0–100%.` },
    { label: 'Reserve cohort gap', value: Math.abs(small.wins / small.total - large.wins / large.total),
      evidence: `Absolute difference in breadth: |${small.wins}/${small.total} below $1M − ${large.wins}/${large.total} at $1M or more|. Unknown reserves excluded.` },
    { label: 'Weight sensitivity', value: Math.abs(equal - weighted) / (Math.abs(equal) + Math.abs(weighted)),
      evidence: `|Equal − reserve| ÷ (|equal| + |reserve|). Equal ${pct(equal)}; current reserves ${pct(weighted)}. Opposite signs give 100%.` },
  ]
  const average = mean(factors)
  const score = Math.round(100 * average)
  let low = 100, high = 0, driver = factors[0]
  for (const part of factors) {
    part.omitted = Math.round(100 * (average * factors.length - part.value) / (factors.length - 1))
    low = Math.min(low, part.omitted)
    high = Math.max(high, part.omitted)
    if (part.value > driver.value) driver = part
  }
  const smallest = Math.min(small.total, large.total)
  const quality = qualityLabel(smallest < 5 ? smallest : known, selected, stale)
  const detail = `${known}/${selected} with returns and positive reserves · ${useReserves ? 'current reserve' : 'equal'} weights`
  const body = `${score}/100. Largest factor: ${driver.label.toLowerCase()} (${percent(driver.value)}). Removing one factor at a time gives ${low}–${high}. Higher means more fragile, not a probability of loss.`
  return { title, body, quality, detail, factors, score, low, high, driver,
    proof: [
      `Index = 100 × mean of five fractions, rounded once. Each factor carries 20%. ${percent(average)} → ${score}/100.`,
      ...factors.map(part => `${part.label} · ${percent(part.value)}. ${part.evidence} Without this factor: ${part.omitted}/100.`),
      'Sensitivity reweights the remaining four factors to 25% each. The cutoffs and weights are editorial choices. Present reserves are not a historical strategy. Concentration naturally rises in small baskets.',
    ] }
}
