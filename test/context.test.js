import test from 'node:test'
import assert from 'node:assert/strict'
import { day } from '../lib/calendar.js'
import { contextInsights } from '../src/context.js'
import { trends } from '../src/trends.js'

const end = Date.UTC(2026, 11, 12)
function sample(length = 22) {
  const asset = (id) => ({
    id, symbol: id.toUpperCase(), sector: 'DeFi', dailyEnd: end,
    daily: Array(length).fill(100), prices: Array(49).fill(100),
  })
  const sol = asset('sol')
  const universe = ['a', 'b', 'c', 'd', 'e', 'f'].map(asset)
  const findings = (period = '24H') => contextInsights({
    universe, selected: 6, basketSize: 6, model: trends(universe, sol, 'All sectors'),
  }, sol, period)
  return { universe, sol, findings }
}

test('latest UTC breadth ranks strictly against earlier windows, keeping ties in the denominator', () => {
  const { universe, sol, findings } = sample()
  universe[0].daily[1] = 101
  universe[1].daily[21] = 101
  universe[2].dailyEnd -= day
  const [rank] = findings()
  assert.match(rank.body, /1\/5 beat SOL/)
  assert.match(rank.body, /95.0%.*19\/20.*Ties: 1/)
  assert.match(rank.detail, /2026-12-11 → 2026-12-12 UTC/)
  assert.match(rank.proof.join('\n'), /2026-12-12: 1; 2026-12-11: 0/)
  sol.daily[21] = 101
  assert.match(findings()[0].body, /0\/5 beat SOL.*0.0% of prior windows/)
  universe[3].daily[21] = null
  assert.equal(findings()[0].quality, 'Unavailable')
})

test('an interior gap invalidates each overlapping window, not just a token or its endpoints', () => {
  const { universe, sol, findings } = sample(36)
  universe[0].daily[10] = null
  const [rank] = findings('7D')
  assert.match(rank.detail, /20\/28 valid prior windows/)
  assert.match(rank.body, /0\/6 beat SOL.*Ties: 20/)
  sol.daily[0] = 0
  const [short] = findings('7D')
  assert.equal(short.quality, 'Unavailable')
  assert.match(short.detail, /19\/28/)
  sol.daily[34] = null
  assert.deepEqual(findings('7D')[0].proof, [])
})

test('short series align at their end; missing history never rolls back the latest close', () => {
  const { universe, sol, findings } = sample(181)
  universe[0].daily = Array(111).fill(100)
  universe[0].daily[110] = 102
  const [rank] = findings('90D')
  assert.match(rank.detail, /20\/90/)
  assert.match(rank.body, /1\/6 beat SOL.*100.0% of prior windows/)
  sol.dailyEnd += 1
  assert.equal(findings('90D')[0].quality, 'Unavailable')
  delete sol.daily
  assert.deepEqual(findings()[0].proof, [])
})

test('yesterday uses two matched samples, not quotes, and distinguishes breadth from gains', () => {
  const { universe, sol, findings } = sample()
  sol.prices[24] = 110
  sol.prices[48] = 110
  for (const [i, token] of universe.entries()) {
    token['24H'] = -30
    token.prices[24] = i === 0 ? 120 : 110
    token.prices[48] = [120, 140, 111, 111, 110, 110][i]
  }
  const [, change] = findings('90D')
  assert.deepEqual(change.entered, ['B', 'C', 'D'])
  assert.deepEqual(change.exited, ['A'])
  assert.match(change.body, /1\/6 → 3\/6 \(\+33.33 pp\)/)
  assert.match(change.body, /Broad-based rally.*Concentrated rally.*B 93.8%/)
  assert.match(change.shifts, /DeFi \(n=6\)/)
  assert.match(change.proof.join('\n'), /SOL: 100 → 110 → 110/)
  assert.match(change.detail, /approximate.*not quotes/)
})

test('incomplete paired histories cannot create movers, regimes or a spurious leader', () => {
  const { universe, sol, findings } = sample()
  universe[0].prices[24] = null
  universe[1].prices[0] = 0
  const [, change] = findings()
  assert.match(change.body, /0\/4 → 0\/4.*Unclassified.*no gains/)
  assert.deepEqual(change.entered, [])
  assert.deepEqual(change.exited, [])
  sol.prices[48] = NaN
  assert.equal(findings()[1].quality, 'Unavailable')
})
