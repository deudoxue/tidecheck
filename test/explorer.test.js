import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hasTrend, priceDirection, returnRanks } from '../src/explorer.js'

const fetched = Date.UTC(2026, 10, 18, 12)
const rows = [
  { id: 'a', change: -4 }, { id: 'b', change: 5 }, { id: 'c', change: 5 }, { id: 'd', change: 8 },
]
const previous = {
  fetched: fetched - 300_000,
  tokens: [
    { id: 'outside', '7D': 20 }, { id: 'b', '7D': -2 }, { id: 'a', '7D': 0 },
    { id: 'd', '7D': null, '24H': 10 }, { id: 'c', '7D': -2 },
  ],
}

test('return rank changes match IDs within the current scope, excluding entrants and missing prior returns', () => {
  const { ranks, before, after } = returnRanks(rows, '7D', previous, fetched, false)
  assert.deepEqual(Object.fromEntries(ranks), { d: 1, b: 2, c: 2, a: 4 })
  assert.deepEqual(Object.fromEntries(before), { a: 1, b: 2, c: 2 })
  assert.deepEqual(Object.fromEntries(after), { b: 1, c: 1, a: 3 })
  const reversed = returnRanks(rows.toReversed(), '7D', previous, fetched, false)
  assert.deepEqual(reversed.after, after)
})

test('no movement implied for missing, single, cached, duplicate or newer visit baselines', () => {
  for (const [period, baseline, at, cached] of [
    ['7D', null, fetched, false], ['24H', previous, fetched, false], ['30D', previous, fetched, false],
    ['7D', previous, fetched, true], ['7D', previous, previous.fetched, false],
    ['7D', previous, previous.fetched - 1000, false],
  ]) {
    const result = returnRanks(rows, period, baseline, at, cached)
    assert.equal(result.before, undefined)
    assert.equal(result.ranks.get('d'), 1)
  }
})

test('price highlights require an actual change and a newer quote in a newer snapshot', () => {
  const before = { price: 2, updated: '2026-11-18T11:59:00Z', fetched }
  const updated = '2026-11-18T12:03:00Z'
  const next = fetched + 300_000
  assert.equal(priceDirection(before, 1, updated, next), -1)
  assert.equal(priceDirection(before, 3, updated, next), 1)
  assert.equal(priceDirection(before, 2, updated, next), 0)
  assert.equal(priceDirection(before, 1, before.updated, next), 0)
  assert.equal(priceDirection(before, 1, updated, fetched), 0)
  assert.equal(priceDirection(null, 1, updated, next), 0)
  assert.equal(priceDirection(before, null, updated, next), 0)
})

test('sparklines never present endpoint-only or incomplete samples as a price path', () => {
  const token = { missingSpark: true, line: [0, 1, 0] }
  assert.equal(hasTrend(token, '24H'), false)
  assert.equal(hasTrend(token, '7D'), false)
  assert.equal(hasTrend(token, '30D'), true)
  for (const line of [null, [], [0, 1], [0, null, 1], [0, NaN, 1]]) {
    assert.equal(hasTrend({ line }, '90D'), false)
  }
  assert.equal(hasTrend({ line: [0, 0, 0] }, '24H'), true)
})
