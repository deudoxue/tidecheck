import { limited, usage } from './usage.js'
import { streamLimit } from './capacity.js'

const minute = 60_000
const day = 1440 * minute
const params = {
  market: ['part'],
  history: [],
  liquidity: [],
  candles: ['id', 'period'],
  chain: ['id', 'min', 'page', 'sort', 'view'],
  stream: ['id'],
  share: ['period', 'weight', 'sector', 'basket'],
  vitals: [],
}

// Disjoint shares of the process budget. Draining Discover, OHLCV and token
// details cannot spend the market refreshes or the 61 daily-history reads.
const limits = {
  market: [6, 900],
  history: [61, 244],
  liquidity: [60, 600],
  detail: [40, 1200],
  connections: [12, 240],
  frames: [1200, 60_000],
}

export class Throttled extends Error {
  constructor(wait) {
    super('Rate limit reached. Please retry later.')
    this.retryAfter = Math.max(1, Math.ceil(wait / 1000))
  }
}

export function throttle(res, error) {
  if (!(error instanceof Throttled)) return false
  res.writeHead(429, { 'Cache-Control': 'no-store', 'Retry-After': error.retryAfter, 'Content-Type': 'application/json' })
    .end(JSON.stringify({ error: error.message }))
  return true
}

// Exact rolling windows, with no timer or per-frame growth. The next slot is
// the oldest start; a batch needs its count-th oldest slot to have expired.
class Window {
  constructor(size, duration) {
    this.times = new Float64Array(size).fill(-Infinity)
    this.duration = duration
    this.next = 0
  }

  availableAt(count) {
    if (count > this.times.length) throw new RangeError('Batch exceeds budget')
    return this.times[(this.next + count - 1) % this.times.length] + this.duration
  }

  record(now) {
    this.times[this.next] = now
    this.next = (this.next + 1) % this.times.length
  }
}

function sameOrigin(req) {
  const { host, origin, referer, 'sec-fetch-site': site } = req.headers
  if (site !== undefined && site !== 'same-origin' && site !== 'none') return false
  // CLI clients need no browser metadata. Do not infer TLS or a client IP
  // from arbitrary forwarding headers supplied by the visitor.
  if (origin === undefined && referer === undefined) return true
  if (!host || /[^\w.:\[\]-]/.test(host)) return false
  const expected = req.publicOrigin ?? URL.parse(`${req.socket?.encrypted ? 'https' : 'http'}://${host}`)?.origin
  return expected && (origin === undefined || origin === expected) &&
    (referer === undefined || URL.parse(referer)?.origin === expected)
}

function address(req) {
  return req.clientAddress ?? req.socket?.remoteAddress?.replace(/^::ffff:/, '') ?? 'unknown'
}

function createState() {
  const windows = Object.fromEntries(Object.entries(limits).map(([group, [perMinute, perDay]]) =>
    [group, [new Window(perMinute, minute), new Window(perDay, day)]]))
  return { windows, requests: [], clients: new Map(), streams: 0 }
}

export function createGuard(clock = () => performance.now(), state = createState()) {
  const { windows, requests, clients } = state

  function check(group, count = 1, now = clock()) {
    const [short, long] = windows[group]
    const wait = Math.max(short.availableAt(count), long.availableAt(count)) - now
    if (wait > 0) throw new Throttled(wait)
  }

  function consume(group) {
    const now = clock()
    check(group, 1, now)
    for (const window of windows[group]) window.record(now)
  }

  function enter(req, res, name) {
    res.setHeader('Cross-Origin-Resource-Policy', name === 'share' ? 'cross-origin' : 'same-origin')
    res.setHeader('Content-Type', 'application/json')
    const method = name === 'vitals' ? 'POST' : 'GET'
    if (req.method !== method) return void res.writeHead(405, { Allow: method }).end()
    if (name !== 'share' && !sameOrigin(req)) return void res.writeHead(403).end()

    // Keep only admitted requests. Even a flood of distinct IPs cannot grow
    // the queue beyond the global limit or evict a still-active IP's history.
    const now = clock(), ip = address(req)
    while (requests.length && requests[0].time <= now - minute) requests.shift()
    let count = 0, first
    for (const entry of requests) {
      if (entry.ip !== ip) continue
      first ??= entry.time
      count++
    }
    if (count >= 60 || requests.length >= 360) {
      const oldest = count >= 60 ? first : requests[0].time
      return void throttle(res, new Throttled(oldest + minute - now))
    }
    requests.push({ time: now, ip })

    // Connect strips the mount prefix; originalUrl, when present, must still
    // match exactly. Never resolve a caller-supplied URL against a base URL.
    const route = name === 'share' ? '/share.png' : `/api/${name}`
    const target = req.originalUrl ?? req.url
    const maxLength = name === 'share' ? 2048 : 256
    if (target.length > maxLength || req.url.length > maxLength) return void res.writeHead(400).end()
    const [path, query = ''] = req.url.split('?')
    if ((path !== '/' && path !== route) || (req.originalUrl && target.split('?')[0] !== route))
      return void res.writeHead(404).end()
    const search = new URLSearchParams(query)
    const allowed = params[name]
    if (req.url.includes('?', path.length + 1) || query !== search.toString() ||
        search.size > allowed.length || new Set(search.keys()).size !== search.size)
      return void res.writeHead(400).end()
    for (const key of search.keys()) if (!allowed.includes(key)) return void res.writeHead(400).end()
    return search
  }

  function openStream(req) {
    const ip = address(req)
    const current = clients.get(ip) ?? 0
    if (current >= 3 || state.streams >= streamLimit) throw new Throttled(15_000)
    check('frames')
    clients.set(ip, current + 1)
    state.streams++
    return () => {
      const remaining = clients.get(ip) - 1
      if (remaining) clients.set(ip, remaining)
      else clients.delete(ip)
      state.streams--
    }
  }

  return { enter, check, consume, openStream }
}

// Share budgets even when Vite reloads its bundled server configuration.
const state = globalThis[Symbol.for('tidecheck.guard.v1')] ??= createState()
export const guard = createGuard(undefined, state)

export function analystAvailable(count = 1) {
  return !!process.env.COINGECKO_PRO_API_KEY && usage().allows(count)
}

export async function upstream(group, url, signal) {
  const paid = url.startsWith('https://pro-api.coingecko.com/api/v3/')
  guard.consume(group)
  if (paid && (!process.env.COINGECKO_PRO_API_KEY || !usage().charge())) throw new Throttled(minute)
  const headers = paid ? { 'x-cg-pro-api-key': process.env.COINGECKO_PRO_API_KEY } : undefined
  const response = await fetch(url, { signal, headers, redirect: 'error' })
  if (paid) usage().observe(response.status, response.headers.get('retry-after'))
  return limited(response)
}
