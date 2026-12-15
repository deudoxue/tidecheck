import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCache } from '../lib/cache.js'
import { day } from '../lib/calendar.js'
import { pools } from '../lib/raydium.js'
import { universe } from '../lib/universe.js'
import { usage } from '../lib/usage.js'
import { sourceHealth } from '../lib/warming.js'
import { guard, Throttled } from '../lib/guard.js'
import history, { historyData } from '../api/history.js'
import market, { marketData } from '../api/market.js'
import liquidity from '../api/liquidity.js'

const end = Date.UTC(2026, 7, 25)
const first = universe[0]
const credential = 'test-analyst-only'

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'tidecheck-endpoints-'))
  const env = {
    TIDECHECK_CACHE_DIR: dir,
    TIDECHECK_ANALYST_UNTIL: '2099-01-01',
    TIDECHECK_DAILY_CALLS: '2400',
    COINGECKO_PRO_API_KEY: credential,
  }
  for (const [name, value] of Object.entries(env)) {
    const previous = process.env[name]
    process.env[name] = value
    t.after(() => {
      if (previous === undefined) delete process.env[name]
      else process.env[name] = previous
    })
  }
  const ledger = usage()
  t.after(() => {
    ledger.close()
    return rm(dir, { recursive: true, force: true })
  })
  const routes = { '/api/history': history, '/api/liquidity': liquidity, '/api/market': market }
  const server = createServer((req, res) => routes[req.url.split('?')[0]](req, res))
  server.listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const request = globalThis.fetch
  return (path, headers) => request(`http://127.0.0.1:${server.address().port}/api/${path}`, { headers })
}

test('cached endpoint projections share the server ledger', async (t) => {
  const get = await setup(t)
  await t.test('UTC rollover requests only trailing days and merges exact pool dates', (t) => rollover(t, get))
  await t.test('warm Analyst data cannot mask authorization loss or leak into public mode', (t) => access(t, get))
})

async function rollover(t, get) {
  let now = end - 3_600_000
  // Advance beyond each scheduler slot without making real upstream calls.
  t.mock.method(Date, 'now', () => now += 200)
  const prices = { solana: Array.from({ length: 181 }, (_, i) => i + 1) }
  prices.solana[174] = null
  prices[first.id] = Array(181).fill(10)
  prices[first.id][180] = null
  const fetched = end - 3_600_000
  await createCache('history', () => ({ prices, end: end - day, fetched, expires: end }))()
  const [address, quote] = pools[first.mint]
  const time = end / 1000
  const line = [{ time: time - 86_400, liquidity: 8 }, { time: time - 172_800, liquidity: 6 }]
  await createCache('liquidity', () => ({
    pools: { [first.mint]: { address, quote, line, fetched } }, fetched, expires: end,
  }))()

  now = end + 3_600_000
  const days = new Map()
  t.mock.method(globalThis, 'fetch', async (input) => {
    const url = new URL(input)
    if (url.hostname === 'api-v3.raydium.io') {
      const line = url.searchParams.get('id') === address
        ? [{ time, liquidity: 12, extra: 'not public' }, { time: time + 1, liquidity: 100 }]
        : [{ time, liquidity: 20 }, { time: time - 172_800, liquidity: 10 }]
      return Response.json({ success: true, data: { line } })
    }
    const id = url.pathname.split('/').at(-2)
    days.set(id, Number(url.searchParams.get('days')))
    return Response.json({ prices: [[end, 50], [end + 10, 900]] })
  })

  const current = await historyData()
  assert.equal(days.get('solana'), 1)
  assert.equal(days.get(first.id), 2)
  assert.equal(days.get(universe[1].id), 181)
  assert.equal(current.end, end)
  assert.equal(current.prices.solana[0], 2)
  assert.equal(current.prices.solana[173], null)
  assert.deepEqual(current.prices.solana.slice(-2), [181, 50])
  assert.deepEqual(current.prices[first.id].slice(-3), [10, null, 50])
  assert.deepEqual(await (await get('history')).json(), current)
  const dailyPools = await (await get('liquidity')).json()
  assert.deepEqual(Object.keys(dailyPools.pools), [first.mint])
  assert.deepEqual(dailyPools.pools[first.mint].line.find((p) => p.time === time), { time, liquidity: 12 })
  assert.equal(dailyPools.pools[first.mint].line.find((p) => p.time === time - 86_400).liquidity, 8)
  delete process.env.COINGECKO_PRO_API_KEY
  assert.equal(await historyData(), null)
  process.env.COINGECKO_PRO_API_KEY = credential
  assert.equal(sourceHealth().liquidity.status, 'partial')
  t.mock.method(guard, 'check', () => { throw new Throttled(60_000) })
  now += day
  const previous = await (await get('history')).json()
  assert.deepEqual(previous, current)
  assert.equal(sourceHealth().history.status, 'stale')
  assert.deepEqual(await (await get('liquidity')).json(), dailyPools)
  assert.equal(sourceHealth().liquidity.status, 'stale')
  now += day
  assert.equal((await get('history')).status, 429)
  assert.equal((await get('liquidity')).status, 429)
  assert.equal(sourceHealth().history.status, 'down')
  assert.equal(sourceHealth().liquidity.status, 'down')
}

async function access(t, get) {
  let now = end + 7_200_000
  t.mock.method(Date, 'now', () => now)
  const sol = { prices: Array(168).fill(20), price: 20 }
  await createCache('market-analyst', () => ({
    sol, tokens: [{ ...first, ...sol }], size: universe.length,
    pro: true, source: 'analyst', fetched: now, expires: now + 60_000,
  }))()
  const calls = []
  t.mock.method(globalThis, 'fetch', async (input) => {
    const url = new URL(input)
    calls.push(url.hostname)
    if (url.hostname === 'pro-api.coingecko.com') return new Response(credential, { status: 401 })
    if (url.hostname === 'api.geckoterminal.com') return Response.json({ data: [] })
    const quote = (id) => ({
      id, symbol: id, name: id, last_updated: new Date(now).toISOString(), current_price: 8,
      price_change_percentage_24h_in_currency: 1, price_change_percentage_7d_in_currency: 2,
      sparkline_in_7d: { price: Array(168).fill(8) }, internal: credential,
    })
    return Response.json([
      quote('solana'), quote(first.id),
      { ...quote(universe[1].id), price_change_percentage_24h_in_currency: -100 },
      { ...quote(universe[2].id), price_change_percentage_7d_in_currency: -101 },
      { ...quote(universe[3].id), last_updated: '2026-02-30T00:00:00Z' },
      { ...quote(universe[4].id), last_updated: 'not a timestamp' },
      { ...quote(universe[5].id), last_updated: new Date(now - 1_800_001).toISOString() },
      { ...quote(universe[6].id), sparkline_in_7d: { price: [8] }, last_updated: new Date(now - 1_800_000).toISOString() },
    ])
  })

  const pro = await get('market')
  assert.equal((await pro.json()).pro, true)
  assert.equal((await marketData()).sol.price, 20)
  assert.equal(calls.length, 0)
  delete process.env.COINGECKO_PRO_API_KEY
  const fallback = await get('market', { 'If-None-Match': pro.headers.get('etag') })
  assert.equal(fallback.status, 200)
  const data = await fallback.json()
  assert.equal(data.pro, false)
  assert.equal(data.source, 'public')
  assert.equal(sourceHealth().market.status, 'partial')
  assert.equal(data.sol.price, 8)
  assert.deepEqual(data.tokens.map(({ id }) => id), [first.id, universe[6].id])
  assert.equal(data.tokens[1].samples, null)
  assert.equal(data.tokens[1]['24H'], 1)
  const archive = await (await get('market?part=observations')).json()
  assert.equal(archive.pro, false)
  assert.deepEqual(archive.observations.at(-1).tokens.map(t => t.id), [first.id, universe[6].id])
  assert.equal(JSON.stringify(data).includes(credential), false)
  process.env.COINGECKO_PRO_API_KEY = credential
  assert.equal((await marketData()).pro, true)
  now += 60_001
  const rejected = await get('market?part=hourly')
  assert.equal(rejected.status, 200)
  const hourly = await rejected.json()
  assert.equal(hourly.pro, false)
  assert.equal(hourly.sol.prices[0], 8)
  // The cooldown disabled paid reads; it did not erase the prior observations.
  const retained = createCache('market-analyst', () => assert.fail('unexpected refresh'), { stale: () => true })
  assert.equal((await retained()).data.sol.price, 20)
  assert.ok(calls.includes('pro-api.coingecko.com'))
  assert.equal(calls.filter((host) => host === 'api.coingecko.com').length, 1)
}
