import { concentration, discover, extendedScreen, extendedUniverse, maxPage, minimums, mintFor, rankings, tradeFlow } from '../lib/chain.js'
import { encodeSnapshot, sendSnapshot } from '../lib/snapshot.js'
import { usage } from '../lib/usage.js'
import { analystAvailable, guard, throttle, Throttled, upstream } from '../lib/guard.js'

// Keys are bounded by the research universe and the allowed preset/page combinations.
const cache = new Map()

function cached(key, ttl, load) {
  const previous = cache.get(key)
  if (previous && Date.now() < previous.expires) return previous.result
  const entry = { expires: Infinity }
  entry.result = load().then((value) => {
    entry.expires = value?.expires ?? Date.now() + (value == null ? 30_000 : ttl)
    return value
  }, (error) => {
    cache.delete(key)
    throw error
  })
  cache.set(key, entry)
  return entry.result
}

async function get(path) {
  const response = await upstream('detail', `https://pro-api.coingecko.com/api/v3/onchain/${path}`, AbortSignal.timeout(8000))
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error(`CoinGecko: ${response.status}`)
  }
  return response.json()
}

function unavailable(error) {
  if (error instanceof Throttled) throw error
  return null
}

async function flow(mint) {
  const root = `networks/solana/tokens/${mint}`
  const [holders, trades] = await Promise.all([
    cached(mint, 300_000, () => get(`${root}/top_holders?holders=10`)
      .then((result) => concentration(result, mint)).catch(unavailable)),
    get(`${root}/trades?per_page=100`).then((result) => tradeFlow(result, mint)).catch(unavailable),
  ])
  if (!holders && !trades) throw new Error('No token coverage')
  return { holders, trades }
}

async function extended() {
  const { pages, reserve, volume } = extendedScreen
  if (!analystAvailable(pages)) throw new Error('Insufficient discovery budget')
  guard.check('detail', pages)
  const path = `pools/megafilter?networks=solana&include=base_token&sort=h24_volume_usd_desc&pool_created_hour_min=24&reserve_in_usd_min=${reserve}&h24_volume_usd_min=${volume}`
  // Never publish a shorter ranking because one page timed out.
  const results = await Promise.all(Array.from({ length: pages }, (_, i) => get(`${path}&page=${i + 1}`)))
  return extendedUniverse(results, Date.now())
}

function query(params) {
  if (params.has('view')) {
    if (params.size !== 1 || params.get('view') !== 'extended') return null
    return { key: 'extended', ttl: extendedScreen.ttl, load: extended }
  }
  if (params.has('id')) {
    const mint = mintFor(params.get('id'))
    if (!mint || params.size !== 1) return null
    return { key: `flow:${mint}`, ttl: 30_000, load: () => flow(mint) }
  }
  const min = Number(params.get('min') ?? 100_000)
  const page = Number(params.get('page') ?? 1)
  const sort = params.get('sort') ?? 'h6_trending'
  if (params.has('min') && params.get('min') !== String(min)) return null
  if (params.has('page') && params.get('page') !== String(page)) return null
  if (!minimums.includes(min) || !Object.hasOwn(rankings, sort) || !Number.isInteger(page) || page < 1 || page > maxPage) return null
  const path = `pools/megafilter?networks=solana&reserve_in_usd_min=${min}&include=dex&page=${page}&sort=${sort}`
  return { key: path, ttl: 60_000, load: async () => discover(await get(path), min) }
}

export default async function chain(req, res) {
  const params = guard.enter(req, res, 'chain')
  if (!params) return
  const request = query(params)
  if (!request) return res.writeHead(400).end(JSON.stringify({ error: 'Invalid pool filter or token.' }))
  if (!analystAvailable()) {
    return res.writeHead(503).end(JSON.stringify({ error: 'CoinGecko Analyst access required.' }))
  }
  try {
    const { key, ttl, load } = request
    const result = await cached(key, ttl, async () => {
      const data = await load()
      const fetched = Date.now()
      const expires = fetched + ttl
      return { expires, snapshot: await encodeSnapshot({ ...data, fetched, expires }) }
    })
    if (!analystAvailable()) return res.writeHead(503).end(JSON.stringify({ error: 'Analyst access ended.' }))
    res.setHeader('X-Analyst-Until', usage().expiry)
    sendSnapshot(req, res, result.snapshot, 0)
  } catch (error) {
    if (!throttle(res, error)) res.writeHead(503).end(JSON.stringify({ error: 'CoinGecko onchain data unavailable.' }))
  }
}
