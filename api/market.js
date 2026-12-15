import { universe } from '../lib/universe.js'
import { analystAvailable, guard, throttle, Throttled, upstream } from '../lib/guard.js'
import { createCache } from '../lib/cache.js'
import { usage } from '../lib/usage.js'
import { archiveDay } from '../lib/observations.js'
import { sampledDay } from '../src/pulse.js'
import { day } from '../lib/calendar.js'
import { encodeSnapshot, sendSnapshot } from '../lib/snapshot.js'

const ttl = 300_000
const coverage = {
  stale: (data, now) => now - data.fetched <= 3_600_000,
  quality: ({ tokens, size, sol }) => tokens.length === size && !sol.missingSpark &&
    tokens.every((t) => !t.missingSpark && t.reserve != null && t.volume != null)
    ? 'fresh' : 'partial',
}
const analyst = createCache('market-analyst', () => load(true), coverage)
const publicMarket = createCache('market-public', () => load(false), coverage)

class AnalystUnavailable extends Error {}

async function get(url) {
  const response = await upstream('market', url, AbortSignal.timeout(12_000))
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error('Market source unavailable')
  }
  return response.json()
}

function amount(value) {
  if (typeof value === 'string' && value.trim()) value = Number(value)
  return Number.isFinite(value) && value >= 0 ? value : null
}

function validUpdate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(value)) return false
  const time = Date.parse(value)
  // Reject impossible calendar dates that Date.parse silently rolls forward.
  const age = Date.now() - time
  return age >= -60_000 && age <= 30 * 60_000 && new Date(time).toISOString().startsWith(value.slice(0, 19))
}

function priceData(coin) {
  if (!coin) return null
  const prices = coin.sparkline_in_7d?.price
  const complete = Array.isArray(prices) && prices.length >= 168 && prices.every((p) => Number.isFinite(p) && p > 0)
  if (
    typeof coin.name !== 'string' ||
    typeof coin.symbol !== 'string' ||
    !validUpdate(coin.last_updated) ||
    !Number.isFinite(coin.current_price) ||
    coin.current_price <= 0 ||
    !Number.isFinite(coin.price_change_percentage_24h_in_currency) ||
    coin.price_change_percentage_24h_in_currency <= -100 ||
    !Number.isFinite(coin.price_change_percentage_7d_in_currency) ||
    coin.price_change_percentage_7d_in_currency <= -100
  )
    return null
  return {
    name: coin.name,
    symbol: coin.symbol.toUpperCase(),
    price: coin.current_price,
    updated: coin.last_updated,
    '24H': coin.price_change_percentage_24h_in_currency,
    '7D': coin.price_change_percentage_7d_in_currency,
    prices: complete ? (prices.length === 168 ? prices : prices.slice(-168)) : null,
    missingSpark: complete ? undefined : true,
  }
}

async function load(pro) {
  // The public multi-token endpoint accepts 30 mints, Analyst accepts 50.
  const limit = pro ? 50 : 30
  const count = 1 + Math.ceil(universe.length / limit)
  if (pro && !analystAvailable(count)) throw new AnalystUnavailable()
  guard.check('market', count)
  const data = await fetchMarket(pro, limit)
  if (pro && !analystAvailable()) throw new AnalystUnavailable()
  return data
}

async function fetchMarket(pro, limit) {
  const cg = `https://${pro ? 'pro-api' : 'api'}.coingecko.com/api/v3`
  const chain = pro ? `${cg}/onchain` : 'https://api.geckoterminal.com/api/v2'
  const ids = ['solana', ...universe.map((t) => t.id)].join(',')
  const batches = []
  for (let i = 0; i < universe.length; i += limit) {
    const mints = universe
      .slice(i, i + limit)
      .map((t) => t.mint)
      .join(',')
    batches.push(
      get(`${chain}/networks/solana/tokens/multi/${mints}?include=top_pools`),
    )
  }
  const [quotes, ...pages] = await Promise.allSettled([
    get(
      `${cg}/coins/markets?vs_currency=usd&ids=${ids}&sparkline=true&price_change_percentage=24h,7d`,
    ),
    ...batches,
  ])
  if (quotes.status === 'rejected') throw quotes.reason
  const coins = new Map(quotes.value.map((c) => [c.id, c]))
  const sol = priceData(coins.get('solana'))
  if (!sol) throw new Error('Missing or outdated SOL quote')
  const byMint = new Map()
  const pools = new Map()
  for (const { value: page, reason } of pages) {
    if (reason instanceof Throttled) throw reason
    if (!Array.isArray(page?.data)) continue
    for (const token of page.data) byMint.set(token?.attributes?.address, token)
    if (Array.isArray(page.included)) {
      for (const pool of page.included) if (pool?.id) pools.set(pool.id, pool.attributes)
    }
  }
  const tokens = []
  for (const item of universe) {
    const market = priceData(coins.get(item.id))
    if (!market) continue
    const token = byMint.get(item.mint)
    const top = pools.get(token?.relationships?.top_pools?.data?.[0]?.id)
    tokens.push({
      ...item,
      ...market,
      reserve: amount(token?.attributes.total_reserve_in_usd),
      onchainPrice: amount(token?.attributes.price_usd) || null,
      volume: amount(token?.attributes.volume_usd?.h24),
      pool: typeof top?.name === 'string' && typeof top.address === 'string'
        ? { name: top.name, address: top.address, reserve: amount(top.reserve_in_usd) }
        : undefined,
    })
  }
  if (!tokens.length) throw new Error('No recent token quotes')
  const fetched = Date.now()
  return { sol, tokens, fetched, expires: fetched + ttl, size: universe.length, pro, source: pro ? 'analyst' : 'public' }
}

function overview(data) {
  // Keep exact quotes and intermediate prices, but ship only the points drawn
  // on the overview: hourly for a day, every four hours for a week.
  function summary({ prices, ...token }) {
    if (!prices) return { ...token, samples: null }
    const week = []
    for (let i = 3; i < 167; i += 4) week.push(prices[i])
    return { ...token, sampledDay: sampledDay({ prices }), samples: { '24H': prices.slice(-24, -1), '7D': week } }
  }
  return encodeSnapshot({ ...data, sol: summary(data.sol), tokens: data.tokens.map(summary) })
}

// One immutable observation per UTC day. Do not delay quote delivery on disk I/O.
const recorded = new Map()
function observe(current, requested = false) {
  const { data } = current
  if (data.expires <= Date.now()) return
  const date = Math.floor(data.fetched / day)
  if (!requested && recorded.get(data.pro) === date) return
  return current.archive ??= archiveDay(data).then(rows => {
    recorded.set(data.pro, date)
    return rows
  }).catch(() => {
    console.warn('Daily observation unavailable')
    return null
  })
}

function snapshot(current) {
  observe(current)
  return current.snapshot ??= overview(current.data)
}

export const marketSource = {
  health: () => (analystAvailable() ? analyst : publicMarket).health(),
  async warm(lead) {
    if (analyst.due(lead) && analystAvailable(1 + Math.ceil(universe.length / 50)))
      await snapshot(await analyst(lead))
  },
}

async function marketResult(project) {
  if (analystAvailable()) {
    try {
      const result = await project(await analyst())
      if (analystAvailable()) return result
    } catch (error) {
      if (!(error instanceof AnalystUnavailable) && analystAvailable()) throw error
    }
  }
  return project(await publicMarket())
}

export async function marketData() {
  return marketResult(({ data }) => data)
}

export default async function market(req, res) {
  const params = guard.enter(req, res, 'market')
  if (!params) return
  const part = params.get('part')
  if (part != null && part !== 'hourly' && part !== 'observations') return res.writeHead(400).end()
  try {
    const result = await marketResult((current) => {
      if (part === 'observations') {
        return current.observationSnapshot ??= Promise.resolve(observe(current, true)).then((observations) => {
          if (!observations) throw new Error('Archive unavailable')
          const { pro, fetched, expires } = current.data
          return encodeSnapshot({ pro, fetched, expires, observations })
        })
      }
      if (part === 'hourly') return current.hourly ??= encodeSnapshot(current.data)
      return snapshot(current)
    })
    // Revalidate the source on every request, including conditional GETs.
    res.setHeader('X-Analyst-Until', usage().expiry)
    sendSnapshot(req, res, result, 0)
  } catch (error) {
    if (throttle(res, error)) return
    res.writeHead(503).end(JSON.stringify({ error: 'Market data unavailable. Please retry shortly.' }))
  }
}
