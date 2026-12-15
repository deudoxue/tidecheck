import test from 'node:test'
import assert from 'node:assert/strict'
import { historyData, historySource } from '../api/history.js'
import { day } from '../lib/calendar.js'
import { universe } from '../lib/universe.js'

const end = Date.UTC(2026, 9, 12)

test('a cold warmup and visible readers share 181 aligned dates; avoid fan-out until the next SOL print', async (t) => {
  let now = end + 3_600_000
  const env = { TIDECHECK_CACHE_DIR: '', TIDECHECK_ANALYST_UNTIL: '2027-01-01',
    TIDECHECK_DAILY_CALLS: '2400', COINGECKO_PRO_API_KEY: 'test' }
  for (const [name, value] of Object.entries(env)) {
    const old = process.env[name]
    process.env[name] = value
    t.after(() => {
      if (old == null) delete process.env[name]
      else process.env[name] = old
    })
  }
  // Advance both wall and rolling-window clocks without waiting on real timers.
  t.mock.method(Date, 'now', () => now += 200)
  t.mock.method(performance, 'now', () => now - end)
  const requests = []
  const points = Array.from({ length: 181 }, (_, i) => [end - (180 - i) * day, i + 10])
  t.mock.method(globalThis, 'fetch', async (input) => {
    requests.push(new URL(input))
    return Response.json({ prices: points })
  })
  const [, first, second] = await Promise.all([historySource.warm(), historyData(), historyData()])
  assert.equal(first, second)
  assert.equal(first.end, end)
  assert.equal(first.expires, end + day)
  assert.deepEqual(first.prices[universe.at(-1).id], points.map(([, price]) => price))
  assert.equal(requests.length, 1 + universe.length)
  assert.equal(requests[0].searchParams.get('days'), '181')
  now = end + day + 15 * 60_000
  assert.equal(await historyData(), first)
  assert.equal(historySource.health().status, 'stale')
  assert.equal(requests.length, 1 + universe.length)
  now = end + day + 36 * 60_000
  // Provider still returns yesterday's SOL: no new timestamp, no 60 wasted calls.
  assert.equal(await historyData(), first)
  assert.equal(requests.length, 2 + universe.length)
  assert.equal(requests.at(-1).pathname, '/api/v3/coins/solana/market_chart')
  assert.equal(requests.at(-1).searchParams.get('days'), '1')
})
