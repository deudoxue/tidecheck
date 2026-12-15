import test from 'node:test'
import assert from 'node:assert/strict'
import { joinHistory } from '../lib/calendar.js'
import { research } from '../src/research.js'
import { regimeStudy } from '../src/regime.js'

const asset = (id, change, reserve, midway = 100) => ({
  id, symbol: id, '24H': change, reserve, price: 100 + change,
  updated: '2026-10-12T00:00:00Z', samples: { '24H': [midway] },
})

function study(tokens, weighted, sol = asset('SOL', 2, null, 101)) {
  return research({ tokens, sol, size: tokens.length }, {
    period: '24H', sector: 'All sectors', weight: weighted ? 'Reserve weight' : 'Equal weight',
  })
}

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} vs ${expected}`)
}

// Buy at $100 and value the actual units held. For each omission, start again
// from cash with just the remaining tokens, not the original basket return.
function replay(holdings, weighted, price) {
  let cash = 0, value = 0
  for (const token of holdings) {
    const dollars = weighted ? token.reserve ?? 0 : 100
    cash += dollars
    value += dollars / 100 * price(token)
  }
  return 100 * (value - cash) / cash
}

for (const weighted of [false, true]) {
  test(`${weighted ? 'Reserve' : 'Equal'} portfolio matches independently funded paths and omissions`, () => {
    const holdings = [
      asset('TIE', 2, 1e6, 99), asset('WIN', 14, 3e6, 105), asset('LOSS', -99.9, 5e5, 10),
      asset('UNKNOWN', 100000, null, 400), asset('ZERO', 9, 0, 94), asset('FLAT', 0, 2e5, 92),
    ]
    const { stats } = study([...holdings, asset('NOQUOTE', null, 1e9)], weighted)
    assert.deepEqual(stats.all, { wins: 3, total: 6 })
    assert.deepEqual(stats.small, { wins: 1, total: 3 })
    assert.deepEqual(stats.large, { wins: 1, total: 2 })
    assert.equal(stats.totalReserve, 4.7e6)
    assert.equal(stats.benchmark.at(-1), 2)
    close(stats.line[1], replay(holdings, weighted, t => t.samples['24H'][0]))
    const finish = tokens => replay(tokens, weighted, t => t.price)
    const basket = finish(holdings)
    close(stats.line.at(-1), basket)
    const omissions = holdings.map(token => {
      const without = finish(holdings.filter(t => t !== token))
      return { id: token.id, without, impact: Math.abs(basket - without) }
    })
    const [largest] = omissions.sort((a, b) => b.impact - a.impact)
    assert.equal(stats.influence.id, largest.id)
    close(stats.influence.without, largest.without)
    close(stats.influence.impact, largest.impact)
  })
}

test('no investable peers, no reserves and no usable quotes are distinct cases', () => {
  const sparse = [asset('A', 12, null), asset('B', -4, 0)]
  const fallback = study(sparse, true)
  close(fallback.stats.line.at(-1), 4)
  assert.equal(fallback.stats.useReserves, false)
  const single = study([...sparse, asset('C', -6, 1e6)], true)
  close(single.stats.line.at(-1), -6)
  assert.equal(single.stats.influence, null)
  assert.equal(single.regime.title, 'Insufficient sample')
  assert.equal(study([], true), null)
  assert.equal(study([asset('A', null, 1e6)], false), null)
  assert.equal(study(sparse, false, asset('SOL', null)), null)
})

test('a missing interior close excludes the whole token and its capital, even with both endpoints', () => {
  const tokens = [asset('A', 4, 1e6), asset('B', 0, 3e6), asset('GAP', -30, 1e9)]
  const prices = {
    solana: [...Array(30).fill(100), 101],
    A: [...Array(30).fill(100), 120],
    B: [...Array(30).fill(100), 96],
    GAP: [...Array(15).fill(100), null, ...Array(14).fill(100), 500],
  }
  const selection = { sector: 'All sectors', period: '30D', weight: 'Reserve weight' }
  const analyze = () => research(joinHistory(
    { tokens, sol: asset('solana', -2), size: 3 },
    { end: Date.UTC(2026, 10, 1), prices },
  ), selection)
  const { stats } = analyze()
  assert.deepEqual(stats.all, { wins: 1, total: 2 })
  close(stats.line.at(-1), 2) // $120 + 3 × $96 = $408 on $400 invested.
  close(stats.benchmark.at(-1), 1)
  prices.solana[8] = null
  assert.equal(analyze(), null)
})

test('regime distinguishes market direction from SOL breadth, gross gain share and cohort gaps', () => {
  const tokens = [2, 2, 2, -1, -1].map((change, i) => asset(`T${i}`, change, i ? 1e6 : 2e6))
  const equal = study(tokens, false)
  assert.equal(equal.stats.all.wins, 0)
  assert.equal(equal.regime.title, 'Broad-based rally') // 3/5 rose; each contributed 1/3 of gains.
  assert.equal(study(tokens, true).regime.title, 'Concentrated rally') // 4 of 8 gross, not 4 of 6 net.
  const falling = [-4, -3, -2, -1, -1, -1].map((change, i) => asset(`T${i}`, change, i < 3 ? 5e5 : 1e6))
  assert.equal(study(falling, true).regime.title, 'Defensive rotation (proxy)') // -1 vs -3
  assert.equal(study(falling.slice(1), true).regime.title, 'Broad-based decline')
})

test('one-rule sensitivity counts hand-labelled closes only, never the gaps between them', () => {
  // Each row is a separate session starting at $100. Null closes prevent
  // the reset to $100 from becoming an extra observation in the study.
  const sessions = [
    [0.25, 0.25, 0.25, 0.25, 0.25, 0.25], // mixed; move 0.25 → rally
    [-0.4, -0.4, -0.4, -0.4, -0.4, -0.4], // mixed; move 0.25 → decline
    [0.75, 0.75, 0.75, 0.75, 0, 0], // rally; move 1 → mixed, participation 70% → concentrated
    [4, 3, 2, 1, 0, 0], // rally; concentration 40% → concentrated, participation 70% → concentrated
    [5, 2, 2, 1, 0, 0], // concentrated; concentration 60% → rally
    [3, 3, 3, 0, 0, 0], // concentrated; participation 50% → rally
    [-3, -3, -3, 0, 0, 0], // mixed; participation 50% → decline
    [-2, -2, -2, -2, 0, 0], // decline; participation 70% → mixed
    [8, 8, 8, 8, null, null], // insufficient, even at the lowest move threshold
  ]
  const history = column => ({
    dailyEnd: Date.UTC(2026, 10, 1),
    daily: sessions.flatMap(row => {
      const change = column == null ? 0 : row[column]
      return [null, 100, change == null ? null : 100 + change]
    }),
  })
  const result = regimeStudy(sessions[0].map((_, i) => history(i)), history(), '24H')
  assert.deepEqual(result.timeline.filter(p => p.benchmark != null).map(p => p.label), [
    'mixed', 'mixed', 'rally', 'rally', 'concentrated', 'concentrated', 'mixed', 'decline', null,
  ])
  assert.equal(result.classified, 8)
  assert.equal(result.switches, 0)
  assert.deepEqual(Object.fromEntries(result.sensitivity.map(v => [v.key, [v.lowerChanges, v.higherChanges]])), {
    move: [2, 1], participation: [2, 3], concentration: [1, 1],
  })
})
