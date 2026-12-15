import { pct, stamp, usd } from './analytics.js'
import { pp } from './intelligence.js'

const contribution = (row, stats) => row.change * shareOf(row, stats)
export const shareOf = (row, stats) => stats.useReserves ? (row.reserve ?? 0) / stats.totalReserve : 1 / stats.all.total

// Build the full calculation trail only when a reader asks to inspect it.
export function calculation(finding, { stats, model, scan }, sol) {
  if ('proof' in finding) return finding.proof
  const { small, large, rows, all, benchmark, line, useReserves } = stats
  const basket = line.at(-1)
  const weighted = rows.filter(r => shareOf(r, stats) > 0)
  const proof = [
    `Return = (end price ÷ start price − 1) × 100. ${stats.approximate ? 'The quoted window return is supplied by CoinGecko, not reconstructed from the sparkline.' : `Complete daily closes through ${stamp(stats.times.at(-1))}.`}`,
    `Basket = sum of weight × return = ${pct(basket)}. ${useReserves ? `Weight = current positive token reserve ÷ ${usd(stats.totalReserve)}; missing reserves have zero weight.` : `Each token carries 1/${all.total} of the basket.`}`,
    `Breadth = ${all.wins}/${all.total} strictly above SOL (${pct(benchmark.at(-1))}). Each complete token return counts once, including zero-weight tokens.`,
  ]
  if (finding.basis === 'liquidity') {
    const row = scan.rows.find(r => r.direction === 1) ?? scan.rows[0]
    return [
      `${scan.window}. Compare (close ÷ open − 1) × 100 for both inputs on the same UTC day. ${scan.exact ? 'UTC closing prices' : 'Approximate hourly market prices'} and two-sided Raydium TVL are not flows.`,
      `${scan.up} price up / TVL down and ${scan.down} price down / TVL up out of ${scan.rows.length} aligned pairs. Equal readings count in neither direction.`,
      `${row.token.symbol}: ${usd(row.open)} → ${usd(row.close)} (${pct(row.price)}); TVL ${usd(row.before)} → ${usd(row.after)} (${pct(row.tvl)}).`,
    ]
  }
  if (finding.basis === 'rotation') {
    const last = sol.prices.length - 1
    return [
      `Across all sectors, subtract the SOL return from each token’s return over the same 24 hourly intervals. Rank by median excess and separately by its change. The alignment is approximate.`,
      `SOL: ${usd(sol.prices[last - 48])} → ${usd(sol.prices[last - 24])} → ${usd(sol.prices[last])}.`,
      ...model.rotation.map(r => `${r.sector} (n=${r.count}): ${pp(r.prior)} → ${pp(r.latest)}; change ${pp(r.shift)}.`),
    ]
  }
  if (finding.basis === 'cohorts') {
    const gap = 100 * (small.wins / small.total - large.wins / large.total)
    proof.push(`Below $1M minus at least $1M: 100 × (${small.wins}/${small.total} − ${large.wins}/${large.total}) = ${pp(gap)}. Excluded unknown reserves: ${all.total - small.total - large.total}.`)
  } else if (finding.tokenId) {
    const row = rows.find(t => t.id === finding.tokenId)
    proof.push(`Remove each invested token in turn. Without ${row.symbol} (${pp(contribution(row, stats))} contribution): sum of remaining contributions ÷ sum of remaining weights = ${pct(row.without)}.`,
      'Prefer an omission that moves the basket to the other side of SOL by at least 0.005 pp on both sides. Otherwise show the greatest absolute change.')
  } else {
    const gains = weighted.filter(t => t.change > 0).map(t => contribution(t, stats)).sort((a, b) => b - a)
    const gross = gains.reduce((a, b) => a + b, 0)
    if (gross) {
      const take = finding.gains ? 3 : 1
      const value = gains.slice(0, take).reduce((a, b) => a + b, 0)
      proof.push(`Top ${Math.min(take, gains.length)} contribution ÷ all positive contributions: ${pp(value)} ÷ ${pp(gross)} = ${(100 * value / gross).toFixed(1)}%.`)
    } else proof.push('No positive contributions; the share of gains is undefined.')
    if (!finding.gains) {
      const up = gains.length, down = weighted.filter(t => t.change < 0).length
      proof.push(`${weighted.length} invested tokens; ${up} rose and ${down} fell. Minimum 5. A broad rally needs ≥ +0.5%, ≥ 60% rising and a leader below 50% of gains. Other rallies are concentrated.`,
        'At ≤ −0.5%, a spread of at least 2 pp in favor of the $1M+ group takes precedence (at least three per cohort). Otherwise ≥ 60% falling means broad decline. Remaining cases are mixed.')
      if (basket < 0) {
        const a = weighted.filter(t => t.reserve >= 1e6)
        const b = weighted.filter(t => t.reserve != null && t.reserve < 1e6)
        const mean = group => group.reduce((sum, row) => sum + row.change / group.length, 0)
        proof.push(a.length >= 3 && b.length >= 3 ? `Mean returns: ${pct(mean(a))} − ${pct(mean(b))} = ${pp(mean(a) - mean(b))}.` : `Cohorts n=${a.length} and n=${b.length}: no defensive comparison.`)
      }
    }
  }
  return proof
}
