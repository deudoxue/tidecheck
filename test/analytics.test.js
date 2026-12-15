import test from 'node:test'
import assert from 'node:assert/strict'
import { analyze, brief, series } from '../src/analytics.js'

function asset(change, reserve) {
  return { price: 110, prices: Array(168).fill(100), '24H': change, '7D': change * 2, reserve }
}

test('one vote per token, even for losses, ties, exactly $1M and missing reserves', () => {
  const stats = analyze([asset(-2, 1e6), asset(-4, 8e5), asset(2, null)], asset(-4), '24H', false)
  assert.deepEqual(stats.all, { wins: 2, total: 3 })
  assert.deepEqual(stats.large, { wins: 1, total: 1 })
  assert.deepEqual(stats.small, { wins: 0, total: 1 })
  assert.equal(stats.rows[0].edge, 2)
  assert.match(brief(stats), /0% beat SOL versus 100%/)
})

test('reserves affect basket but not breadth; unavailable isn’t zero', () => {
  const tokens = [asset(12, 3e6), asset(-4, 1e6), asset(-20, null)]
  const equal = analyze(tokens, asset(0), '7D', false)
  const weighted = analyze(tokens, asset(0), '7D', true)
  assert.deepEqual(weighted.all, equal.all)
  assert.equal(weighted.line.at(-1), 16)
  assert.ok(Math.abs(equal.line.at(-1) + 8) < 1e-10)
  const sparse = analyze([asset(8, null), asset(-2, 0)], asset(0), '24H', true)
  assert.equal(sparse.line.at(-1), 3)
  assert.equal(sparse.small.total, 1)
  assert.doesNotMatch(brief(sparse), /Below/)
})

test('removing the most influential token can reverse the result, even if not the largest mover', () => {
  const tokens = [
    { ...asset(10, 9e6), symbol: 'HEAVY' },
    { ...asset(-2, 1e6), symbol: 'BASE' },
    { ...asset(80, 0), symbol: 'THIN' },
  ]
  const stats = analyze(tokens, asset(5), '24H', true)
  assert.ok(stats.line.at(-1) > 5)
  assert.match(brief(stats), /Without HEAVY, the basket would be -2.00%, behind SOL/)
  assert.equal(analyze(tokens, asset(5), '24H', false).influence.symbol, 'THIN')
  assert.equal(analyze(tokens.slice(0, 1), asset(5), '24H', true).influence, null)
})

test('both timeframes start at zero and end on the quoted change, not the last hourly sample', () => {
  const token = asset(10)
  const day = series(token, '24H')
  assert.equal(day.length, 25)
  assert.equal(day[0], 0)
  assert.ok(Math.abs(day[1]) < 1e-10)
  assert.equal(day.at(-1), 10)
  const week = series(token, '7D')
  assert.equal(week.length, 169)
  assert.equal(week.at(-1), 20)
})
