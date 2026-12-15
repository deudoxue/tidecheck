import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { marketData } from '../api/market.js'
import { createCache } from '../lib/cache.js'
import { guard, Throttled } from '../lib/guard.js'
import { universe } from '../lib/universe.js'
import { sourceHealth, startWarming } from '../lib/warming.js'

const cutoff = Date.UTC(2026, 8, 20)

test('warming is opt-in by key, refreshes ahead, and never renews a stale quote or Analyst access', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: cutoff - 7_200_000 })
  const env = { TIDECHECK_ANALYST_UNTIL: '2026-09-20', TIDECHECK_DAILY_CALLS: '2400',
    TIDECHECK_CACHE_DIR: '', COINGECKO_PRO_API_KEY: '', TIDECHECK_PREWARM: '1' }
  for (const [key, value] of Object.entries(env)) {
    const old = process.env[key]
    process.env[key] = value
    t.after(() => {
      if (old === undefined) delete process.env[key]
      else process.env[key] = old
    })
  }
  // A blocked daily feed must not delay or stop the independent quote job.
  const check = guard.check
  t.mock.method(guard, 'check', (group, count) => {
    if (group !== 'market') throw new Throttled(60_000)
    check(group, count)
  })
  let quotes = 0
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (!url.includes('/coins/markets')) return Response.json({ data: [] })
    if (++quotes > 1) throw new Error('temporary outage')
    return Response.json(['solana', universe[0].id].map((id) => ({
      id, name: id, symbol: id, current_price: 10, last_updated: new Date().toISOString(),
      price_change_percentage_24h_in_currency: 1, price_change_percentage_7d_in_currency: 1,
      sparkline_in_7d: { price: Array(168).fill(10) },
    })))
  })
  const unkeyed = startWarming()
  assert.equal(sourceHealth().market.status, 'disabled')
  unkeyed()
  process.env.COINGECKO_PRO_API_KEY = 'test-only'
  process.env.TIDECHECK_PREWARM = '0'
  const disabled = startWarming()
  assert.equal(sourceHealth().market.status, 'disabled')
  disabled()
  delete process.env.TIDECHECK_PREWARM
  const stop = startWarming()
  assert.equal(sourceHealth().market.status, 'warming')
  const first = await marketData()
  assert.equal(sourceHealth().market.status, 'partial')
  t.mock.timers.tick(290_000)
  await setImmediate()
  assert.equal(quotes, 2)
  t.mock.timers.tick(10_000)
  assert.deepEqual(await marketData(), first)
  assert.deepEqual(sourceHealth().market, { status: 'stale', fetched: first.fetched, expires: first.expires })
  stop()
  t.mock.timers.tick(3_300_001)
  await assert.rejects(marketData())
  assert.equal(sourceHealth().market.status, 'down')

  const paid = createCache('history', () => ({ fetched: Date.now(), expires: cutoff }))
  await paid()
  process.env.TIDECHECK_PREWARM = '0'
  const stopExpiry = startWarming()
  t.mock.timers.tick(cutoff - Date.now())
  assert.equal(paid.health().status, 'disabled')
  assert.equal(sourceHealth().history.status, 'disabled')
  stopExpiry()
})
