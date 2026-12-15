import test from 'node:test'
import assert from 'node:assert/strict'
import { liquidityScan } from '../src/liquidity.js'

const end = Date.UTC(2026, 0, 1)
const day = 86_400

function token(mint, close) {
  const prices = Array(168).fill(75)
  prices[134] = 100
  prices[158] = close
  return { mint, symbol: mint, updated: '2026-01-01T08:31:00Z', prices, price: 67, '24H': -19 }
}

function pool(value, daysAgo = 0) {
  const time = end / 1000 - day * daysAgo
  return {
    quote: 'USDC',
    line: [
      { time, liquidity: value },
      { time: time - day, liquidity: 10_000 },
    ],
  }
}

test('uses the nearest hourly samples at both UTC midnights, not the live quote or symbol', () => {
  const asset = { ...token('mint1', 110), symbol: 'DUP' }
  const scan = liquidityScan([asset, { ...asset, mint: 'mint2' }], { pools: { mint1: pool(9500) } })
  assert.equal(scan.rows.length, 1)
  assert.equal(scan.rows[0].price, 10)
  assert.equal(scan.rows[0].tvl, -5)
  assert.equal(scan.up, 1)
  assert.match(scan.summary, /24h to 2026-01-01 00:00 UTC.*1\/2.*DUP.*\+10\.00%.*-5\.00%/)
})

test('ranks opposing moves first, counts each direction, and retains flat comparisons', () => {
  const tokens = [token('A', 110), token('B', 80), token('C', 190), token('D', 100)]
  const pools = { A: pool(9000), B: pool(11000), C: pool(10000), D: pool(9100) }
  const scan = liquidityScan(tokens, { pools })
  assert.equal(scan.up, 1)
  assert.equal(scan.down, 1)
  assert.deepEqual(scan.rows.map((r) => r.token.mint), ['B', 'A', 'C', 'D'])
  const same = liquidityScan([token('B', 104)], { pools })
  assert.equal(same.up + same.down, 0)
  assert.match(same.summary, /B.*\+4\.00%.*\+10\.00%/)
})

test('falls back one UTC day when necessary, without mixing windows or filling missing dates', () => {
  const tokens = [token('A', 110), token('B', 80)]
  const pools = { A: pool(9000), B: pool(9500, 1) }
  const today = liquidityScan(tokens, { pools })
  assert.deepEqual(today.rows.map((r) => r.token.mint), ['A'])
  pools.A.line[1].time -= day
  const delayed = liquidityScan(tokens, { pools })
  assert.deepEqual(delayed.rows.map((r) => r.token.mint), ['B'])
  assert.match(delayed.summary, /2025-12-31 00:00 UTC/)
  assert.equal(delayed.rows[0].close, 100)
})

test('does not turn stale, missing or invalid observations into signals', () => {
  const tokens = [token('A', 110), token('B', 0), token('C', 105), token('D', 106)]
  tokens[3].prices = [95, 100]
  const pools = { A: pool(0), B: pool(10100), C: pool(9000, 2), D: pool(8000) }
  const scan = liquidityScan(tokens, { pools })
  assert.equal(scan.rows.length, 0)
  assert.match(scan.summary, /0\/4/)
  assert.match(liquidityScan(tokens, null).summary, /unavailable/)
})
