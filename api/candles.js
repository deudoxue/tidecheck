import { universe } from '../lib/universe.js'
import { analystAvailable, guard, throttle, upstream } from '../lib/guard.js'
import { encodeSnapshot, sendSnapshot } from '../lib/snapshot.js'

const windows = new Map([
  ['24H', ['hour', 1, 24]],
  ['7D', ['hour', 4, 42]],
  ['30D', ['day', 1, 30]],
  ['90D', ['day', 1, 90]],
])
const cache = new Map()
async function load(mint, [unit, aggregate, limit]) {
  const url = `https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/${mint}/ohlcv/${unit}?aggregate=${aggregate}&limit=${limit}&currency=usd&include_empty_intervals=true`
  const response = await upstream('detail', url, AbortSignal.timeout(10000))
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error('No candles')
  }
  const rows = (await response.json()).data?.attributes?.ohlcv_list
  if (!Array.isArray(rows)) throw new Error('Missing OHLCV')
  const candles = rows
    .filter(
      (row) =>
        Array.isArray(row) &&
        row.length === 6 &&
        row.every(Number.isFinite) &&
        row[0] > 0 &&
        row[3] > 0 &&
        row[5] >= 0 &&
        row[2] >= Math.max(row[1], row[4]) &&
        row[3] <= Math.min(row[1], row[4]),
    )
    .sort((a, b) => a[0] - b[0])
  if (!candles.length) throw new Error('No trades')
  const fetched = Date.now(),
    expires = fetched + 300000
  const snapshot = await encodeSnapshot({
    candles,
    fetched,
    expires,
    interval: aggregate * (unit === 'hour' ? 3600 : 86400),
  })
  return { expires, snapshot }
}
export default async function candles(req, res) {
  const params = guard.enter(req, res, 'candles')
  if (!params) return
  const token = universe.find((t) => t.id === params.get('id')),
    period = params.get('period')
  if (!token || !windows.has(period))
    return res.writeHead(400).end(JSON.stringify({ error: 'Unknown token or period.' }))
  if (!analystAvailable())
    return res.writeHead(503).end(JSON.stringify({ error: 'Token OHLCV needs Analyst access.' }))
  const id = `${token.id}:${period}`
  let entry = cache.get(id)
  if (!entry || Date.now() >= entry.expires) {
    entry = { pending: load(token.mint, windows.get(period)) }
    cache.set(id, entry)
  }
  if (entry.pending) {
    try {
      entry = await entry.pending
    } catch (error) {
      if (throttle(res, error)) {
        if (cache.get(id) === entry) cache.delete(id)
        return
      }
      entry = { expires: Date.now() + 60000 }
    }
    cache.set(id, entry)
  }
  if (!entry.snapshot || !analystAvailable())
    return res.writeHead(503).end(JSON.stringify({ error: 'No verified candles for this market.' }))
  sendSnapshot(req, res, entry.snapshot, 0)
}
