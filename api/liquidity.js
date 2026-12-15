import { setTimeout as delay } from 'node:timers/promises'
import { pools } from '../lib/raydium.js'
import { guard, throttle, Throttled, upstream } from '../lib/guard.js'
import { encodeSnapshot, sendSnapshot } from '../lib/snapshot.js'
import { universe } from '../lib/universe.js'
import { createCache } from '../lib/cache.js'
import { day as dayMs } from '../lib/calendar.js'

const day = dayMs / 1000
const tracked = universe.filter(({ mint }) => pools[mint])
const midnight = (now) => Math.floor(now / dayMs) * day
const cached = createCache('liquidity', load, {
  retry: 15 * 60_000,
  stale: (data, now) => Object.values(data.pools).some(({ line }) => usable(line, midnight(now))),
  quality(data, now) {
    const today = midnight(now)
    let current = 0
    for (const { mint } of tracked) if (pair(data.pools[mint]?.line, today)) current++
    return current === tracked.length ? 'fresh' : current ? 'partial' : 'stale'
  },
})

function pair(line, end) {
  return line?.some((p) => p.time === end) && line.some((p) => p.time === end - day)
}

function usable(line, today) {
  return pair(line, today) || pair(line, today - day)
}

async function load(previous) {
  const today = midnight(Date.now())
  const results = {}
  const queue = []
  for (const { mint } of tracked) {
    const prior = previous?.pools[mint]
    if (prior?.address === pools[mint][0]) {
      const line = prior.line.filter((p) => p.time >= today - 2 * day && p.time <= today)
      if (line.length) results[mint] = { ...prior, line }
    }
    if (!pair(results[mint]?.line, today)) queue.push(mint)
  }

  // Daily snapshots don't change intraday. Only request missing pools, at most
  // four at once and ten starts per second. Stop scheduling if rate limited.
  if (queue.length) guard.check('liquidity', queue.length)
  const deadline = AbortSignal.timeout(12_000)
  const jobs = queue.values()
  let limited = false, throttled, improved = false
  let nextStart = 0
  async function worker() {
    for (const mint of jobs) {
      const now = Date.now()
      const start = Math.max(now, nextStart)
      nextStart = start + 100
      if (start > now) await delay(start - now)
      if (limited || deadline.aborted) return
      const [address, quote] = pools[mint]
      try {
        const response = await upstream(
          'liquidity',
          `https://api-v3.raydium.io/pools/line/liquidity?id=${address}`,
          AbortSignal.any([deadline, AbortSignal.timeout(3_500)]),
        )
        if (!response.ok) {
          if (response.status === 429) limited = true
          await response.body?.cancel()
          continue
        }
        const { success, data } = await response.json()
        if (!success || !Array.isArray(data?.line)) continue
        // Raydium has no date range parameter. Merge by exact UTC time,
        // retaining only the two possible adjacent-day comparisons.
        const values = new Map()
        const prior = results[mint]
        for (const point of prior?.line ?? []) values.set(point.time, point.liquidity)
        let latest = 0
        for (const point of data.line) {
          const time = point?.time, liquidity = point?.liquidity
          if (!Number.isInteger(time) || time % day || time > today || time < today - 2 * day ||
              !Number.isFinite(liquidity) || liquidity <= 0) continue
          values.set(time, liquidity)
          latest = Math.max(latest, time)
        }
        if (latest) {
          const line = Array.from(values, ([time, liquidity]) => ({ time, liquidity }))
          const fetched = prior?.line.some((p) => p.time > latest) ? prior.fetched : Date.now()
          if (usable(line, today)) improved = true
          results[mint] = { address, quote, line, fetched }
        }
      } catch (error) {
        if (error instanceof Throttled) {
          limited = true
          throttled = error
        }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, worker))

  if (throttled) throw throttled
  if (queue.length && !improved) throw new Error('Pool history unavailable')
  const fetched = Date.now()
  let expires = (today + day) * 1000
  for (const { mint } of tracked) {
    const pool = results[mint]
    if (!usable(pool?.line, today)) delete results[mint]
    if (!pair(results[mint]?.line, today)) expires = Math.min(expires, fetched + 15 * 60_000)
  }
  return { fetched, expires, pools: results }
}

async function snapshot(lead) {
  const current = await cached(lead)
  const { data } = current
  const today = midnight(Date.now())
  if (current.day !== today) {
    // A failed rollover can leave yesterday's mixed-coverage snapshot in
    // cache. Drop pairs now two days behind, preserving original UTC times.
    let value = data
    if (data.fetched < today * 1000) {
      const pools = Object.fromEntries(Object.entries(data.pools).filter(([, pool]) => usable(pool.line, today)))
      value = { ...data, pools }
    }
    if (!Object.keys(value.pools).length) throw new Error('Pool history unavailable')
    current.snapshot = encodeSnapshot(value)
    current.day = today
  }
  return current
}

export const liquiditySource = {
  health: cached.health,
  async warm(lead) {
    if (cached.due(lead)) await (await snapshot(lead)).snapshot
  },
}

export default async function liquidity(req, res) {
  if (!guard.enter(req, res, 'liquidity')) return
  try {
    const current = await snapshot()
    sendSnapshot(req, res, await current.snapshot, current.data.expires)
  } catch (error) {
    if (!throttle(res, error)) res.writeHead(503).end(JSON.stringify({ error: 'Raydium history unavailable.' }))
  }
}
