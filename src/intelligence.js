import { cutoff, pct, rate } from './analytics.js'
import { periods, windowDays } from '../lib/calendar.js'

const weight = (stats, row) =>
  stats.useReserves ? (row.reserve ?? 0) / stats.totalReserve : 1 / stats.all.total
export const pp = (n) => `${pct(n).slice(0, -1)} pp`

// Allow for rounding in sums of fractional weights at inclusive thresholds.
const atLeast = (value, threshold) => value >= threshold - 1e-12

export const regimeTitles = {
  rally: 'Broad-based rally',
  concentrated: 'Concentrated rally',
  decline: 'Broad-based decline',
  mixed: 'Mixed',
  defensive: 'Defensive rotation (proxy)',
}
export const regimeRules = { move: 0.5, participation: 0.6, concentration: 0.5 }

// Historical callers have no point-in-time reserve observations, so no defensive gap.
export function classifyRegime(
  { basket, count, up, down, leaderShare, defensiveGap },
  rules = regimeRules,
) {
  if (count < 5) return null
  if (atLeast(basket, rules.move))
    return up / count >= rules.participation && !atLeast(leaderShare, rules.concentration)
      ? 'rally'
      : 'concentrated'
  if (atLeast(-basket, rules.move)) {
    if (defensiveGap != null && atLeast(defensiveGap, 2)) return 'defensive'
    if (down / count >= rules.participation) return 'decline'
  }
  return 'mixed'
}

export function marketRegime(stats) {
  const basket = stats.line.at(-1)
  let count = 0,
    up = 0,
    down = 0,
    gross = 0,
    biggest = 0,
    leader,
    largeSum = 0,
    largeCount = 0,
    smallSum = 0,
    smallCount = 0

  // Count each invested token once, including flat prices, regardless of SOL's return.
  for (const row of stats.rows) {
    const share = weight(stats, row)
    if (share <= 0) continue
    count++
    if (row.change > 0) up++
    if (row.change < 0) down++
    if (basket > 0 && row.change > 0) {
      const gain = row.change * share
      gross += gain
      if (gain > biggest) {
        biggest = gain
        leader = row
      }
    }
    if (basket < 0 && row.reserve != null) {
      if (row.reserve >= cutoff) {
        largeSum += row.change
        largeCount++
      } else {
        smallSum += row.change
        smallCount++
      }
    }
  }

  const leaderShare = gross ? biggest / gross : 0
  const defensiveGap =
    largeCount >= 3 && smallCount >= 3 ? largeSum / largeCount - smallSum / smallCount : null
  const label = classifyRegime({ basket, count, up, down, leaderShare, defensiveGap })
  if (!label)
    return {
      title: 'Insufficient sample',
      body: `Only ${count} of ${stats.rows.length} tokens have positive weight. At least 5 are needed to classify the basket.`,
    }

  const title = regimeTitles[label]
  const evidence = `Basket ${pct(basket)}. Of ${count} tokens with positive weight, ${up} rose and ${down} fell.`
  if (label === 'rally' || label === 'concentrated') {
    const name = /^[A-Za-z0-9_-]{1,16}$/.test(leader.symbol) ? leader.symbol : leader.id
    return {
      title,
      body: `${evidence} ${name} supplied ${(leaderShare * 100).toFixed(1)}% of weighted gains before losses.`,
    }
  }
  if (label === 'defensive')
    return {
      usesReserves: true,
      sample: Math.min(largeCount, smallCount),
      title,
      body: `Basket ${pct(basket)}. Average return: ${pct(largeSum / largeCount)} for reserves of $1M or more (n=${largeCount}) vs ${pct(smallSum / smallCount)} below $1M (n=${smallCount}). This does not prove fund flows.`,
    }
  return { title, body: evidence }
}

export function insights(stats, model) {
  const { small, large, line, benchmark, rows } = stats
  const result = []
  const basket = line.at(-1),
    sol = benchmark.at(-1)
  let reversal,
    gross = 0
  const positive = []
  for (const row of rows) {
    const share = weight(stats, row)
    const contribution = share * row.change
    if (contribution > 0) {
      gross += contribution
      positive.push({ symbol: row.symbol, contribution })
    }
    const without = row.without
    if (without == null) continue
    if (
      (without - sol) * (basket - sol) < 0 &&
      Math.abs(without - sol) >= 0.005 &&
      Math.abs(basket - sol) >= 0.005 &&
      (!reversal || Math.abs(without - sol) > Math.abs(reversal.without - sol))
    )
      reversal = { id: row.id, symbol: row.symbol, without }
  }
  if (reversal) {
    result.push({
      reversal: true,
      tokenId: reversal.id,
      title: `${reversal.symbol} changes the verdict`,
      body: `The basket returned ${pct(basket)} versus SOL at ${pct(sol)}. Removing ${reversal.symbol} and rescaling the remaining weights gives ${pct(reversal.without)}, ${reversal.without > sol ? 'ahead of' : 'behind'} SOL.`,
    })
  } else if (stats.influence) {
    result.push({
      tokenId: stats.influence.id,
      title: 'Single-token sensitivity',
      body: `No single removal clearly reverses the result vs SOL. Excluding ${stats.influence.symbol} changes the basket most: ${pct(basket)} → ${pct(stats.influence.without)}.`,
    })
  }
  if (positive.length) {
    positive.sort((a, b) => b.contribution - a.contribution)
    const top = positive.slice(0, 3),
      share = top.reduce((sum, row) => sum + row.contribution, 0) / gross
    result.push({
      gains: true,
      title: 'Upside concentration',
      body: `${top.map((t) => t.symbol).join(', ')} contributed ${(100 * share).toFixed(1)}% of gross gains across ${positive.length} positive contributors, before losses. ${top[0].symbol} alone added ${pp(top[0].contribution)} to the basket.`,
    })
  } else
    result.push({
      gains: true,
      title: 'No positive contributions',
      body: 'No token with a positive weight rose over this period.',
    })
  if (small.total && large.total) {
    const gap = 100 * (small.wins / small.total - large.wins / large.total)
    result.push({
      basis: 'cohorts',
      sample: Math.min(small.total, large.total),
      title: 'Participation by reserves',
      body: `Below $1M in Solana token reserves, ${small.wins}/${small.total} (${rate(small)}) beat SOL versus ${large.wins}/${large.total} (${rate(large)}) at $1M or more. Difference: ${pp(gap)}.`,
    })
  }
  if (model?.rotation.length) {
    const leader = model.rotation.reduce((a, b) => (a.latest > b.latest ? a : b))
    const shift = model.rotation[0]
    result.push({
      basis: 'rotation',
      sample: Math.min(leader.count, shift.count),
      title: 'Sector leadership · sampled 24h',
      body: `${leader.sector} ranked first across the basket by median return vs SOL (${pp(leader.latest)}, n=${leader.count}). ${shift.sector} had the highest change in that gap (${pp(shift.shift)} vs the previous day).`,
    })
  }
  return result
}

export function liquidityInsight(scan) {
  const row = scan.rows.find((r) => r.direction === 1)
  if (!row) return null
  return {
    basis: 'liquidity',
    title: 'Price up, pool TVL down',
    body: `${scan.up}/${scan.rows.length} matched this pattern over ${scan.window}. ${row.token.symbol} rose ${scan.exact ? 'between UTC closes by' : 'an estimated'} ${pct(row.price)} while ${row.token.symbol}/${row.pool.quote} TVL changed ${pct(row.tvl)}. TVL includes both assets; this does not prove withdrawals.`,
  }
}

// Sample standard deviation of one-period log returns, never annualized.
export function volatility(prices) {
  if (prices.length < 3) return null
  let mean = 0,
    m2 = 0
  for (let i = 1; i < prices.length; i++) {
    if (!(prices[i] > 0 && prices[i - 1] > 0)) return null
    const value = Math.log(prices[i] / prices[i - 1]) * 100
    const delta = value - mean
    mean += delta / i
    m2 += delta * (value - mean)
  }
  return Math.sqrt(m2 / (prices.length - 2))
}

// Same tokens and today's weights for both adjacent windows, no interpolation.
export function comparisons(stats, sol) {
  return periods.map((period) => {
    const days = windowDays(period),
      length = days * 2 + 1
    const available = (t) => t.daily?.length >= length && t.daily.slice(-length).every((n) => n > 0)
    if (!available(sol)) return { period }
    const rows = stats.rows.filter((row) => weight(stats, row) > 0 && available(row))
    const total = rows.reduce((sum, t) => sum + weight(stats, t), 0)
    if (!total) return { period }
    const path = Array(days + 1).fill(0)
    let prior = 0
    for (const row of rows) {
      const share = weight(stats, row) / total
      const values = row.daily,
        start = values.length - 1 - days
      prior += share * (values[start] / values[start - days] - 1) * 100
      for (let i = 0; i <= days; i++) path[i] += (share * values[start + i]) / values[start]
    }
    const current = (path.at(-1) - 1) * 100
    const benchmark = (sol.daily.at(-1) / sol.daily.at(-1 - days) - 1) * 100
    return { period, count: rows.length, prior, current, benchmark, volatility: volatility(path) }
  })
}
