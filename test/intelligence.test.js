import test from 'node:test'
import assert from 'node:assert/strict'
import { calendarPrices, day, joinHistory } from '../lib/calendar.js'
import { analyze, series } from '../src/analytics.js'
import { comparisons, insights, liquidityInsight, marketRegime, volatility } from '../src/intelligence.js'
import { regimeStudy } from '../src/regime.js'
import { parseView, research, withLiquidity } from '../src/research.js'

const end = Date.UTC(2026, 11, 12)
const asset = (id, change, reserve = 1) => ({
  id,
  sector: 'DeFi',
  symbol: id.toUpperCase(),
  price: 100 + change,
  reserve,
  updated: new Date(end + 3600000).toISOString(),
  prices: Array(168).fill(100),
  '24H': change,
  '7D': change,
})
const sol = asset('solana', 0)
const data = {
  fetched: end + 3600000,
  size: 2,
  tokens: [asset('raydium', 20), asset('bonk', -2, 3)],
  sol,
}
const points = Array.from({ length: 181 }, (_, i) => [end - (180 - i) * day, 100 + i])
const history = {
  end,
  prices: {
    solana: Array(181).fill(100),
    raydium: calendarPrices([...points, [end + 1, 1]], end),
    bonk: calendarPrices(
      points.filter(([t]) => t !== end - 56 * day),
      end,
    ),
  },
}

test('historical windows discard intraday quotes and exclude gaps without shifting timestamps', () => {
  const daily = joinHistory(data, history)
  for (const period of ['30D', '90D']) {
    const view = parseView('https://example.org/?period=' + period)
    const report = withLiquidity(research(daily, view), null)
    const { stats } = report
    const days = parseInt(period)
    assert.equal(stats.approximate, false)
    assert.equal(stats.times.at(-1), end)
    assert.equal(stats.times[0], end - days * day)
    assert.equal(stats.all.total, period === '90D' ? 1 : 2)
    assert.ok(Math.abs(stats.line.at(-1) - (280 / (280 - days) - 1) * 100) < 1e-8)
    assert.match(report.notes, /UTC closes/)
  }
})

test('previous windows use identical weighted coverage even for missing prior prices', () => {
  const daily = joinHistory(data, history)
  const stats = analyze(daily.tokens, daily.sol, '7D', true)
  const [one, seven, month, quarter] = comparisons(stats, daily.sol)
  assert.equal(one.volatility, null)
  assert.ok(seven.volatility > 0)
  assert.equal(month.count, 1)
  assert.equal(quarter.count, 1)
  assert.ok(Math.abs(month.prior - (250 / 220 - 1) * 100) < 1e-9)
  assert.ok(Math.abs(month.current - 12) < 1e-9)
  assert.equal(volatility([1, 2, 4, 8]), 0)
  assert.equal(volatility([1, 0, 2]), null)
})

test('concentration uses gross upside and the verdict checks more than the biggest absolute move', () => {
  const rows = [asset('up', 12), asset('other', 9), asset('loss', -15)]
  const stats = analyze(rows, sol, '24H', false)
  assert.equal(stats.influence.symbol, 'LOSS')
  const findings = insights(stats, null)
  assert.match(findings[0].title, /UP changes the verdict/)
  assert.match(findings[0].body, /-3.00%/)
  assert.match(findings[1].body, /100.0% of gross gains/)
  assert.doesNotMatch(findings[1].body, /LOSS/)
  const one = insights(analyze([asset('flat', 0)], sol, '24H', false), null)
  assert.match(one[0].title, /No positive/)
})

const regime = (moves, reserves, weighted = false, benchmark = sol) => {
  const rows = moves.map((change, i) => asset(`t${i}`, change, reserves?.[i]))
  return marketRegime(analyze(rows, benchmark, '7D', weighted))
}

test('regime counts absolute moves, not wins against SOL, and keeps flats in the denominator', () => {
  const falling = regime([-1, -1, -1, 0, 0], null, false, asset('solana', -5))
  assert.equal(falling.title, 'Broad-based decline')
  assert.match(falling.body, /-0\.60%.*0 rose and 3 fell/)
  const rising = regime([1, 1, 1, 0, 0], null, false, asset('solana', 5))
  assert.equal(rising.title, 'Broad-based rally')
  assert.match(rising.body, /\+0\.60%.*3 rose and 0 fell/)
  assert.equal(regime([3, 3, 0, 0, 0]).title, 'Concentrated rally')
  assert.equal(regime([-3, -3, 0, 0, 0]).title, 'Mixed')
})

test('regime requires a half-percent basket move even with unanimous participation', () => {
  assert.equal(regime(Array(6).fill(0.5)).title, 'Broad-based rally')
  assert.equal(regime(Array(6).fill(-0.5)).title, 'Broad-based decline')
  for (const move of [0.49, 0, -0.49]) assert.equal(regime(Array(6).fill(move)).title, 'Mixed')
})

test('concentration measures weighted upside before losses, excluding zero weights', () => {
  const moves = [4, 4, 4, 4, -3, 100, 100]
  const reserves = [3, 1, 1, 1, 1, 0, null]
  const result = regime(moves, reserves, true)
  assert.equal(result.title, 'Concentrated rally')
  assert.match(result.body, /\+3\.00%.*4 rose and 1 fell.*T0 supplied 50\.0%/)
  assert.equal(regime([4, 4, 4, 4, -10]).title, 'Broad-based rally')
  assert.equal(regime(moves, [3, 1, 1, 1, null, 0, null], true).title, 'Insufficient sample')
  assert.equal(regime([5, 6]).title, 'Insufficient sample')
  assert.equal(regime(Array(5).fill(2), Array(5).fill(null), true).title, 'Broad-based rally')
})

test('rally evidence uses the canonical ID for link-like or oversized provider symbols', () => {
  const rows = [4, 1, 1, 1, 1].map((change, i) => asset(`token-${i}`, change))
  for (const symbol of ['example.org', 'X'.repeat(17)]) {
    rows[0].symbol = symbol
    const result = marketRegime(analyze(rows, sol, '7D', false))
    assert.match(result.body, /token-0 supplied 50\.0%/)
  }
})

test('defensive rotation is only a proxy for a two-point average gap in a falling basket', () => {
  const reserves = [1e6, 2e6, 3e6, 1, 2, 3, null]
  const moves = [-1, -2, 0, -3, -3, -3, -10]
  const result = regime(moves, reserves, true)
  assert.match(result.title, /Defensive rotation.*proxy/)
  assert.match(result.body, /-1\.00%.*-3\.00%.*does not prove fund flows/)
  const equal = regime(moves, reserves)
  assert.equal(equal.title, result.title)
  assert.equal(equal.usesReserves, true)
  assert.equal(regime([-1, -2, 0, -3, -3, -2.97, -10], reserves).title, 'Broad-based decline')
  assert.equal(regime(moves, [1e6, 2e6, 3e6, 1, 2, null, null]).title, 'Broad-based decline')
  assert.equal(regime([4, 4, 4, 1, 1, 1], reserves).title, 'Broad-based rally')
})

test('90D history admits earlier matches, not today’s reserves or return filter', () => {
  const tokens = Array.from({ length: 6 }, (_, i) => asset(`t${i}`, 0, i < 3 ? 1e6 : 1))
  const prices = { solana: Array(181).fill(100) }
  for (const [i, token] of tokens.entries())
    prices[token.id] = Array(181).fill(100).fill(i < 3 ? 99 : 96, 90)
  prices.t5[180] = null
  const daily = joinHistory({ ...data, tokens, size: 6 }, { prices, end })
  const view = parseView('https://example.org/?period=90D&weight=reserve')
  const report = research(daily, view)
  assert.equal(report.stats.all.total, 5)
  const study = regimeStudy(report.universe, daily.sol, view.period)
  assert.equal(study.classified, 91)
  const first = study.timeline[0]
  assert.equal(first.time, end - 90 * day)
  assert.equal(first.count, 6)
  assert.ok(Math.abs(first.basket + 2.5) < 1e-9)
  assert.equal(first.label, 'decline')
  assert.equal(study.frequency.decline.days, 90)
  assert.equal(study.timeline.at(-1).count, 5)
  assert.equal(study.timeline.at(-1).label, 'mixed')
  assert.equal(study.switches, 1)
  assert.equal(study.paired, 0)
  assert.equal(study.after, null)
})

const dailyRow = (daily) => ({ daily, dailyEnd: end })

test('missing SOL or token closes break runs; misaligned history cannot fill the gap', () => {
  const line = [100, 101, 102, 103, 104, 105, 106, 107, 108]
  const tokens = [
    ...Array(4).fill(dailyRow(line)),
    dailyRow(line.with(6, null)),
    { daily: line, dailyEnd: end - day },
  ]
  const study = regimeStudy(tokens, dailyRow(Array(9).fill(100).with(2, null)), '24H')
  assert.deepEqual(study.timeline.map((p) => p.label), [
    'rally', null, null, 'rally', 'rally', null, null, 'rally',
  ])
  assert.equal(study.timeline[1].benchmark, null)
  assert.equal(study.timeline[5].count, 4)
  assert.deepEqual(study.frequency.rally, { days: 4, runs: 3, longest: 2 })
  assert.equal(study.switches, 0)
})

test('a gap inside a trailing window excludes that token even with both endpoints', () => {
  const prices = Array(10).fill(100)
  const gap = dailyRow(prices.with(1, null))
  const study = regimeStudy(Array(5).fill(gap), dailyRow(prices), '7D')
  assert.deepEqual(study.timeline.map((p) => p.label), [null, null, 'mixed'])
  assert.equal(study.classified, 1)
})

test('switch breadth matches t−1 and t+1 constituents without leaking follow-up into labels', () => {
  const study = (n) => regimeStudy([
    ...Array(n).fill(dailyRow([100, 104, 100, 98])),
    dailyRow([100, 97, 94, null]),
    dailyRow([null, 98, 97, 99]),
  ], dailyRow([100, 101, 101, 101]), '24H')
  const { timeline, switches, paired, before, after } = study(5)
  assert.equal(switches, 1)
  assert.equal(paired, 1)
  assert.deepEqual(timeline.map((p) => p.wins), [5, 0, 1])
  assert.equal(timeline[1].from, 'rally')
  assert.equal(timeline[1].count, 7)
  assert.deepEqual(timeline[1].pair, { count: 5, before: 100, after: 0 })
  assert.equal(before, 100)
  assert.equal(after, 0)
  const thin = study(4)
  assert.equal(thin.switches, 1)
  assert.equal(thin.paired, 0)
  assert.equal(thin.before, null)
})

test('historical sensitivity changes one cutoff at a time, retaining the live boundary rules', () => {
  const run = (moves) => regimeStudy(
    moves.map((move) => dailyRow([100, 100 + move])),
    dailyRow([100, 100]),
    '24H',
  )
  const changes = (study, key) => study.sensitivity.find((rule) => rule.key === key)
  const concentrated = run([1.5, 1, 0.5, 0, 0])
  assert.equal(concentrated.timeline[0].label, 'concentrated')
  assert.equal(changes(concentrated, 'concentration').higherChanges, 1)
  assert.equal(changes(concentrated, 'participation').higherChanges, 0)
  assert.equal(changes(concentrated, 'move').higherChanges, 1)
  const broad = run([1, 1, 1, 0, 0])
  assert.equal(broad.timeline[0].label, 'rally')
  assert.equal(changes(broad, 'participation').higherChanges, 1)
  assert.equal(changes(run(Array(5).fill(-0.3)), 'move').lowerChanges, 1)
})

test('a daily pool divergence stays separate from the selected seven-day regime', () => {
  const tokens = Array.from({ length: 5 }, (_, i) => asset(`t${i}`, -2))
  tokens[0].mint = 'first'
  tokens[0].prices[166] = 105
  const study = research({ ...data, tokens, size: 5 }, parseView('https://example.org/?period=7D'))
  const report = withLiquidity(study, {
    pools: {
      first: {
        quote: 'USDC',
        line: [
          { time: (end - day) / 1000, liquidity: 100 },
          { time: end / 1000, liquidity: 98 },
        ],
      },
    },
  })
  assert.equal(report.regime.title, 'Broad-based decline')
  assert.match(report.regime.body, /-2\.00%/)
  const divergence = report.insights.find((row) => row.title === 'Price up, pool TVL down')
  assert.match(divergence.body, /24h to .* UTC.*\+5\.00%/)
})

test('a liquidity warning requires a verified opposite price and pool direction', () => {
  assert.equal(liquidityInsight({ rows: [{ direction: 0 }] }), null)
  const flag = liquidityInsight({
    rows: [{ token: { symbol: 'JUP' }, pool: { quote: 'USDC' }, price: 3, tvl: -2, direction: 1 }],
    up: 1,
    window: '24h',
  })
  assert.match(flag.body, /JUP\/USDC TVL changed -2.00%/)
  assert.match(flag.body, /does not prove withdrawals/)
})

test('overview uses the same prices and quoted hourly endpoints for its lower resolution chart', () => {
  const token = { ...sol, prices: Array.from({ length: 168 }, (_, i) => 100 + i) }
  const preview = {
    ...token,
    samples: {
      '7D': Array.from({ length: 41 }, (_, i) => 103 + i * 4),
      '24H': Array.from({ length: 23 }, (_, i) => 244 + i),
    },
  }
  delete preview.prices
  assert.deepEqual(
    series(preview, '7D'),
    series(token, '7D').filter((_, i) => i % 4 === 0),
  )
  assert.deepEqual(series(preview, '24H'), series(token, '24H'))
})
