import { test } from 'node:test'
import assert from 'node:assert/strict'
import { day } from '../lib/calendar.js'
import { analyze } from '../src/analytics.js'
import { fragility } from '../src/fragility.js'
import { validation } from '../src/validation.js'

const start = Date.UTC(2026, 0, 1)
const view = { period: '24H', weight: 'Reserve weight', sector: 'A', basket: ['0', '1', '2', '3', '4', '5', '6'] }
const tokens = () => [6, 6, 6, 2, 2, 2, 80, 100].map((value, i) => ({
  id: String(i), symbol: `T${i}`, sector: i === 6 ? 'B' : 'A', '24H': value,
  price: 100, reserve: i < 3 ? 2e6 : 5e5,
}))
const snapshot = days => ({ fetched: start + days * day, tokens: tokens(), sol: { '24H': 3, price: 100 } })
const result = { fragility: { score: null }, universe: [] }

test('prior scores use archived membership and weights; exit reclassification cannot change start holdings', () => {
  const first = snapshot(0), exit = snapshot(7)
  for (const t of exit.tokens) {
    t.price = t.reserve > 1e6 ? 110 : 90
    t.reserve = 1
    t.sector = 'B'
  }
  exit.sol.price = 102
  const current = fragility(analyze(first.tokens.slice(0, 6), first.sol, '24H', true, true), 6)
  const study = validation({ ...result, fragility: current }, view, exit, [first, exit])
  assert.equal(study.history[0].score, 52)
  assert.equal(study.percentile, 100)
  assert.equal(study.groups[1].n, 1)
  assert.ok(Math.abs(study.groups[1].mean - 4) < 1e-10)
  assert.equal(study.groups[1].sd, null)
  assert.deepEqual(study.sensitivity.map(r => r.switches), [0, 0, 1, 0, 1])
})

test('a missing exit removes only the pair; current date and missing reserves never inflate the baseline', () => {
  const first = snapshot(0), sparse = snapshot(1), exit = snapshot(7)
  sparse.tokens[0].reserve = null
  exit.tokens.splice(0, 1)
  const current = snapshot(8)
  const study = validation(result, view, current, [first, sparse, exit, current])
  assert.equal(study.history[1].score, null)
  assert.equal(study.history[3].score, 52)
  assert.equal(study.n, 1)
  assert.deepEqual(study.groups[1], { signals: 1, n: 0, mean: null, sd: null, wins: 0 })
  assert.equal(study.percentile, null)
})

test('long windows end at the archived UTC midnight and cannot borrow later closes across gaps', () => {
  const data = snapshot(32)
  for (const t of [data.sol, ...data.tokens]) {
    t.dailyEnd = data.fetched
    t.daily = [...Array(30).fill(100), 100 + t['24H'], 50, 50]
  }
  const selection = { ...view, period: '30D' }
  const archive = [snapshot(30)]
  assert.equal(validation(result, selection, data, archive).median, 52)
  data.tokens[0].daily[20] = null
  assert.equal(validation(result, selection, data, archive).median, null)
})

test('price-only signals survive missing future closes without survivor reweighting or reserve dependence', () => {
  const data = snapshot(8)
  const universe = data.tokens.slice(0, 5)
  data.sol.daily = Array(9).fill(100)
  data.sol.dailyEnd = data.fetched
  for (const [i, t] of universe.entries()) {
    t.dailyEnd = data.fetched
    t.daily = [100, ...Array(7).fill(i === 0 ? 104 : 101), i === 0 ? 114.4 : 101]
    t.reserve = null
  }
  const run = () => validation({ ...result, universe }, view, data, []).prices
  assert.ok(Math.abs(run().groups[1].mean - 2) < 1e-10)
  universe[0].daily[8] = null
  const study = run()
  assert.equal(study.rallies, 1)
  assert.equal(study.groups[1].n, 0)
  assert.equal(study.windows, 7)
})
