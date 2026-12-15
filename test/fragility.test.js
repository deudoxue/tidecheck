import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analyze } from '../src/analytics.js'
import { fragility } from '../src/fragility.js'
import { insights } from '../src/intelligence.js'
import { calculation } from '../src/verification.js'

const token = (change, reserve, i) => ({id:`T${i}`, symbol:`T${i}`, '24H':change, reserve, price:100+change, prices:Array(168).fill(100)})
const tokens = () => [6,6,6,2,2,2].map((n,i) => token(n, i<3 ? 2e6 : 5e5, i))
const sample = (rows, weighted = false) => analyze(rows, token(3), '24H', weighted)

test('independent six-token rally: $4 equal, $5.20 reserve, $3.60 without a leader per $100', () => {
  const stats = sample(tokens())
  const result = fragility(stats, 6)
  assert.deepEqual([result.score,result.low,result.high], [50,37,60])
  assert.deepEqual(result.factors.map(f => Math.round(f.value*1000)), [750,500,100,1000,130])
  assert.equal(result.quality, 'Limited sample')
  assert.equal(fragility(stats, 6, true).quality, 'Stale data')
  const weighted = fragility(sample(tokens(), true), 6)
  assert.equal(weighted.score, 52)
})

test('no score for a decline, one cohort, sparse reserves or an insufficient basket', () => {
  for (const rows of [tokens().map(t=>({...t, '24H':-2})), tokens().slice(1), tokens().slice(0,3), tokens().map((t,i)=>i>3?{...t,reserve:0}:t)]) {
    assert.equal(fragility(sample(rows), 6).score, null)
  }
})

test('removing a dominant reserve still exposes the return of tiny positions and a real reversal', () => {
  const rows = tokens().map((t,i)=>({...t, '24H': i ? -1 : 10, reserve: i ? t.reserve : 1e25}))
  const stats = sample(rows, true)
  assert.equal(stats.influence.id, 'T0')
  assert.ok(Math.abs(stats.influence.without + 1) < 1e-10)
  assert.equal(fragility(stats, 6).factors[2].value, 1)
  const [finding] = insights(stats)
  assert.equal(finding.reversal, true)
  assert.match(calculation(finding, {stats}).join(' '), /-1.00%/)
})
