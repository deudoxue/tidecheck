import { setTimeout as delay } from 'node:timers/promises'
import { universe } from '../lib/universe.js'
import { analystAvailable, guard, throttle, Throttled, upstream } from '../lib/guard.js'
import { createCache } from '../lib/cache.js'
import { usage } from '../lib/usage.js'
import { encodeSnapshot, sendSnapshot } from '../lib/snapshot.js'
import { calendarPrices, day } from '../lib/calendar.js'

const ids = ['solana', ...universe.map((t) => t.id)]
const midnight = (now = Date.now()) => Math.floor(now / day) * day
// CoinGecko publishes the last completed UTC day after 00:35. Don't spend
// a full daily batch at midnight, or present yesterday's print as fresh.
const publication = 35 * 60_000
let readers = 0
const complete = (prices) => ids.every((id) => prices[id]?.at(-1))
const usable = (prices) => prices.solana?.at(-1) && universe.some(({ id }) => prices[id]?.at(-1))
const cached = createCache('history', load, {
  retry: 15 * 60_000,
  defer: (data, now) => now % day < publication && data?.end === midnight(now) - day && usable(data.prices),
  stale: ({ end, prices }) => (end === midnight() || end === midnight() - day) && usable(prices),
  quality: ({ prices }) => complete(prices) ? 'fresh' : 'partial',
})

// Roll by calendar date, not sample count. Never close a gap by moving the
// next quote into it. A lagging provider may need more than one trailing day.
async function load(previous) {
  const now = Date.now()
  const end = midnight(now - publication)
  const lag = (midnight(now) - end) / day
  const shift = previous && (end - previous.end) / day
  const prices = {}
  const missing = []
  for (const id of ids) {
    const prior = previous?.prices[id]
    if (prior && shift >= 0 && shift < prior.length) {
      prices[id] = shift ? prior.slice(shift).concat(Array(shift).fill(null)) : prior
    }
    const row = prices[id]
    if (row?.at(-1)) continue
    const last = row?.findLastIndex((price) => price > 0) ?? -1
    missing.push({ id, days: lag + (last < 0 ? 181 : row.length - 1 - last) })
  }
  if (!missing.length) return previous
  // A final credit above the reserve is required to serve the paid result.
  if (!analystAvailable(missing.length + 1)) throw new Error('Insufficient Analyst credits')
  guard.check('history', missing.length)
  const jobs = missing.values()
  const deadline = AbortSignal.timeout(18_000)
  const { account } = usage().stats()
  const fast = account?.rpm >= 500 && now - account.checked < 30 * 60_000
  let limited = false, improved = false, throttled, next = 0
  async function fetchRow({ id, days }) {
    try {
      const response = await upstream(
        'history',
        `https://pro-api.coingecko.com/api/v3/coins/${id}/market_chart?vs_currency=usd&days=${days}&interval=daily`,
        AbortSignal.any([deadline, AbortSignal.timeout(6500)]),
      )
      if (!response.ok) {
        if ([401, 403, 429].includes(response.status)) limited = true
        await response.body?.cancel()
        return
      }
      const result = await response.json()
      if (!Array.isArray(result?.prices)) return
      const row = calendarPrices(result.prices, end)
      const prior = prices[id]
      if (prior) {
        for (let i = 0; i < row.length; i++) row[i] ??= prior[i]
      }
      if (row.at(-1)) improved = true
      prices[id] = row
    } catch (error) {
      // A failed series stays missing. Drain in-flight workers on rate limits.
      if (error instanceof Throttled) {
        limited = true
        throttled = error
      }
    }
  }
  // No aligned return can be calculated without SOL. Probe it before
  // scheduling up to sixty other calls on a cold cache or a UTC rollover.
  if (missing[0]?.id === 'solana') await fetchRow(jobs.next().value)
  if (throttled) throw throttled
  if (!prices.solana?.at(-1)) throw new Error('Benchmark close unavailable')
  async function worker() {
    for (const job of jobs) {
      if (limited || deadline.aborted) return
      const now = Date.now()
      const start = Math.max(next, now)
      // A visible read promotes the existing flight, never starts a second
      // batch. The same 61/minute, 244/day and shared credit checks apply.
      next = start + (readers ? fast ? 40 : 80 : 160)
      if (start > now) await delay(start - now)
      if (limited || deadline.aborted) return
      await fetchRow(job)
    }
  }
  const concurrency = readers ? fast ? 8 : 6 : 4
  await Promise.all(Array.from({ length: Math.min(concurrency, missing.length) }, worker))
  if (throttled) throw throttled
  const fetched = Date.now()
  // Do not relabel yesterday's window as today's when the latest close is
  // unpublished, or change the retrieval time on an unsuccessful retry.
  if (!usable(prices) || !improved) throw new Error('Daily closes unavailable')
  const expires = complete(prices) ? end + day : Math.min(end + day, fetched + 15 * 60_000)
  return { prices, end, fetched, expires }
}

async function daily(project, lead) {
  if (!analystAvailable()) return null
  const visible = lead === undefined
  if (visible) readers++
  try {
    const current = await cached(lead)
    if (!usable(current.data.prices)) return null
    const result = await project(current)
    const age = midnight() - current.data.end
    return (age === 0 || age === day) && analystAvailable() ? result : null
  } finally {
    if (visible) readers--
  }
}

function snapshot(current) {
  return current.snapshot ??= encodeSnapshot(current.data)
}

export const historySource = {
  health: () => analystAvailable() ? cached.health() : { status: 'disabled' },
  async warm(lead = 0) {
    // Skip optional fills near exhaustion; leave room for a market refresh.
    if (cached.due(lead) && analystAvailable(ids.length + 4)) await daily(snapshot, lead)
  },
}

export async function historyData() {
  return daily(({ data }) => data)
}

export default async function history(req, res) {
  if (!guard.enter(req, res, 'history')) return
  try {
    const result = await daily(snapshot)
    if (!result) {
      const error = analystAvailable()
        ? 'Daily closes unavailable. Try a shorter period.'
        : 'Daily history needs Analyst access.'
      return res.writeHead(503).end(JSON.stringify({ error }))
    }
    // A shared HTTP cache cannot know when our Analyst access ends.
    res.setHeader('X-Analyst-Until', usage().expiry)
    sendSnapshot(req, res, result, 0)
  } catch (error) {
    if (!throttle(res, error)) res.writeHead(503).end(JSON.stringify({ error: 'Daily history unavailable.' }))
  }
}
