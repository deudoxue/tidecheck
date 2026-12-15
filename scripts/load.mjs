import { fork } from 'node:child_process'
import { subscribe } from 'node:diagnostics_channel'
import { once } from 'node:events'
import { get } from 'node:http'
import { createServer } from 'node:net'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from '@playwright/test'
import sharp from 'sharp'
import { streamLimit } from '../lib/capacity.js'

const host = '127.0.0.1'
const origin = 'https://tidecheck.test'
const waves = process.argv[2] && !process.send ? [Number(process.argv[2])] : [10, 50, 100]
const limited = Symbol('HTTP 429')
const readers = (count, run) => Array.from({ length: count }, (_, i) => run(i))
const log = (result) => console.log(JSON.stringify(result))
const check = (ok) => { if (!ok) throw new Error('Verification failed') }

// The app and the driver have separate heaps. Observe only aggregate counts,
// never credentials, provider URLs, response bodies or account balances.
async function serve() {
  process.on('disconnect', () => process.exit())
  let rest = 0, history = 0, peak = 0
  subscribe('undici:request:create', ({ request }) => {
    if (request.origin !== 'https://pro-api.coingecko.com') return
    rest++
    if (request.path.includes('/market_chart?')) history++
  })
  const sample = () => { peak = Math.max(peak, process.memoryUsage.rss()) }
  setInterval(sample, 50).unref()
  await import('../server.js')
  const { usage } = await import('../lib/usage.js')
  const { streamStats } = await import('../api/stream.js')
  process.on('message', () => {
    sample()
    process.send({ rest, history, streams: streamStats(), calls: usage().stats().calls, peakMiB: Math.ceil(peak / 1048576) })
    peak = 0
  })
}

async function snapshot(server) {
  const response = once(server, 'message', { signal: AbortSignal.timeout(3000) })
  server.send('sample')
  return (await response)[0]
}

// Simulate one trusted TLS terminator and one distinct client per reader.
// Nothing accepts a target URL: forwarding headers go only to our own child.
function client(i) {
  return { 'x-forwarded-proto': 'https', 'x-forwarded-for': `192.0.2.${i + 1}` }
}

function measurements() {
  const stages = {}
  async function measure(name, work) {
    const stage = stages[name] ??= { times: [], http429: 0, errors: 0 }
    const start = performance.now()
    try {
      await work()
      stage.times.push(performance.now() - start)
      return true
    } catch (error) {
      if (error === limited) stage.http429++
      else {
        if (!stage.errors) log({ stage: name, failure: error.code ?? error.name })
        stage.errors++
      }
      return false
    }
  }
  function report() {
    let errors = 0, http429 = 0, attempts = 0
    for (const [name, stage] of Object.entries(stages)) {
      const times = stage.times.sort((a, b) => a - b)
      const p95 = times[Math.ceil(times.length * 0.95) - 1]
      errors += stage.errors
      http429 += stage.http429
      attempts += times.length + stage.errors + stage.http429
      stages[name] = { ok: times.length, http429: stage.http429, errors: stage.errors,
        p95Ms: times.length ? Math.ceil(p95) : null }
    }
    return { attempts, errors, http429, errorPct: +(100 * errors / attempts).toFixed(2), stages }
  }
  return { measure, report }
}

async function read(base, i, path, timeout = 6000) {
  const res = await fetch(base + path, { headers: client(i), redirect: 'error', signal: AbortSignal.timeout(timeout) })
  if (!res.ok) {
    await res.body.cancel()
    if (res.status === 429) throw limited
    throw new Error('HTTP error')
  }
  if (path.startsWith('/share.png')) {
    const png = Buffer.from(await res.arrayBuffer())
    check(res.headers.get('content-type') === 'image/png' && png.length > 1024 &&
      png.readUInt32BE(0) === 0x89504e47 && png.readUInt32BE(16) === 1200 && png.readUInt32BE(20) === 630)
    return
  }
  const data = await res.json()
  if (path === '/api/history') check(data.prices?.solana?.length === 181 && data.prices.solana.at(-1) > 0)
  else if (path === '/api/liquidity') check(Object.keys(data.pools).length)
  else check(data.pro && data.sol?.price > 0 && data.tokens?.length)
}

// Keep every admitted SSE reader open through the burst. The production
// handler owns the real upstream WebSocket; never open one per reader here.
function quotes(base, expected) {
  const events = { connecting: 0, waiting: 0, retrying: 0, disabled: 0, denied: 0, price: 0, subscribed: 0, errors: 0 }
  const sockets = []
  const subscribed = Promise.withResolvers()
  let closing = false
  function open(i) {
    return new Promise((resolve, reject) => {
      const req = get(base + '/api/stream?id=jupiter-exchange-solana', {
        headers: client(i), signal: AbortSignal.timeout(20000), agent: false,
      }, (res) => {
        if (res.statusCode === 429) {
          res.resume()
          if (!(Number(res.headers['retry-after']) > 0)) events.errors++
          reject(limited)
          return
        }
        if (res.statusCode !== 200 || res.headers['content-type'] !== 'text/event-stream') {
          res.resume()
          reject(new Error('Invalid stream'))
          return
        }
        sockets.push(res)
        let pending = '', active = false
        res.setEncoding('utf8')
        res.on('data', (chunk) => {
          const frames = (pending + chunk).split('\n\n')
          pending = frames.pop()
          for (const frame of frames) {
            if (!frame.startsWith('data: ')) continue
            try {
              const data = JSON.parse(frame.slice(6))
              const state = data.price > 0 && Number.isInteger(data.updated) ? 'price' : data.state
              check(['connecting', 'waiting', 'retrying', 'disabled', 'denied', 'price'].includes(state))
              events[state]++
              if (!active && (state === 'waiting' || state === 'price')) {
                active = true
                events.subscribed++
                if (events.subscribed === expected) subscribed.resolve()
              }
              resolve()
            } catch (error) {
              events.errors++
              reject(error)
            }
          }
        })
        res.on('error', reject)
        res.on('close', () => {
          if (!closing) events.errors++
          reject(new Error('Stream closed'))
        })
      })
      req.on('error', reject)
    })
  }
  async function close() {
    if (events.subscribed < sockets.length && !events.disabled && !events.denied) {
      await Promise.race([subscribed.promise, delay(3500, undefined, { ref: false })])
    }
    closing = true
    for (const socket of sockets) socket.destroy()
    return events
  }
  return { open, close }
}

async function download(page, action, width, height) {
  const [file] = await Promise.all([page.waitForEvent('download'), action()])
  const image = sharp(await file.path())
  const meta = await image.metadata()
  check(meta.format === 'png' && meta.width === width && meta.height === height)
  check((await image.stats()).channels[0].stdev > 1)
}

async function browse(page, base, measure) {
  let throttled = false, failed = false
  page.on('pageerror', () => { failed = true })
  page.on('response', (res) => {
    if (res.status() === 429) {
      throttled = true
      void page.close()
    } else if (res.status() >= 400) failed = true
  })
  page.setDefaultTimeout(5000)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const chart = (period) => page.getByRole('slider', { name: new RegExp(`${period} returns`) })
    .locator('path[stroke]').first().waitFor({ state: 'visible' })
  const steps = [
    ['chart', async () => { await page.goto(base, { waitUntil: 'domcontentloaded' }); await chart('7D') }],
    ['switch24H', async () => { await button('24H').click(); await chart('24H') }],
    ['switch30D', async () => { await button('30D').click(); await chart('30D') }],
    ['chartPNG', () => download(page, () => page.getByLabel('Download chart').selectOption('png'), 2048, 960)],
    ['reportPNG', async () => {
      await button('Research Studio').click()
      await download(page, () => button('PNG').click(), 1200, 675)
    }],
  ]
  for (const [name, run] of steps) {
    const ok = await measure(name, async () => {
      try { await run() } catch (error) { throw throttled ? limited : error }
      if (throttled) throw limited
      check(!failed)
    })
    if (!ok) break
  }
}

async function wave(server, browser, base, count) {
  const pages = await Promise.all(readers(2, async (i) => {
    const page = await browser.newPage()
    // Keep Chromium's real HTTPS Origin intact, including module preloads.
    // Relay each request to loopback and return the actual server response.
    await page.route('**/*', async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin !== origin) return route.abort()
      const response = await route.fetch({
        url: base + url.pathname + url.search,
        headers: { ...request.headers(), ...client(i) },
        maxRedirects: 0,
      })
      await route.fulfill({ response })
    })
    return page
  }))
  const before = await snapshot(server)
  const { measure, report } = measurements()
  const expected = Math.min(streamLimit, count)
  const stream = quotes(base, expected)
  const paths = ['/api/market', '/api/history', '/share.png?period=30D']
  const start = performance.now()
  // One simultaneous arrival per reader. Hold admitted streams open during
  // the second action rather than spawning two TCP handshakes per reader.
  await Promise.all(readers(count, async (i) => {
    await measure('stream', () => stream.open(i))
    if (i < pages.length) return browse(pages[i], origin, measure)
    const path = paths[(i - pages.length) % paths.length]
    return measure(path, () => read(base, i, path))
  }))
  const active = await snapshot(server)
  const events = await stream.close()
  await Promise.all(pages.map((page) => page.close()))
  const after = await snapshot(server)
  const result = report()
  const { ok, http429 } = result.stages.stream
  const capVerified = ok === expected && http429 === count - ok && active.streams.active === ok
  const connections = after.streams.connections - before.streams.connections
  const subscriptionVerified = events.subscribed === ok && ok > 0 && !events.denied && !events.disabled &&
    connections === 1 && active.streams.mints === 1
  const verified = capVerified && subscriptionVerified && !after.streams.active && !events.errors &&
    !result.errors && result.http429 === http429 && result.stages.reportPNG?.ok === pages.length
  log({ readers: count, chromium: pages.length, elapsedMs: Math.ceil(performance.now() - start),
    ...result, events, capVerified, subscriptionVerified, streamLimit, connections,
    frames: after.streams.frames - before.streams.frames, streamsOpen: active.streams.active,
    streamsAfterClose: after.streams.active,
    serverPeakMiB: Math.max(active.peakMiB, after.peakMiB), analystRestAttempts: after.rest - before.rest,
    sharedLedgerDelta: after.calls - before.calls, verified })
  if (!verified) process.exitCode = 1
}

async function main() {
  if (waves.some(n => !Number.isInteger(n) || n < 2 || n > 150)) {
    log({ error: 'Expected a single wave of 2–150 readers: npm run load -- 25' })
    process.exitCode = 1
    return
  }
  if (!process.env.COINGECKO_PRO_API_KEY) {
    log({ error: 'Analyst access is required for the daily history and WebSocket checks.' })
    process.exitCode = 1
    return
  }
  const socket = createServer().listen(0, host)
  await once(socket, 'listening')
  const port = socket.address().port
  await new Promise((resolve) => socket.close(resolve))
  const base = `http://${host}:${port}`
  const server = fork(import.meta.filename, ['serve'], { silent: true, execArgv: [], env: {
    ...process.env, HOST: host, PORT: port, TIDECHECK_PROXY: host, TIDECHECK_ORIGIN: origin,
    TIDECHECK_TLS_CERT: '', TIDECHECK_TLS_KEY: '', TIDECHECK_PREWARM: '0', TIDECHECK_CONTACT: 'team@example.org',
  } })
  let browser
  try {
    const output = createInterface({ input: server.stdout })
    server.stderr.resume()
    const ready = Promise.withResolvers()
    output.on('line', (line) => { if (line.startsWith('{"service":"tidecheck"')) ready.resolve() })
    server.once('exit', () => ready.reject(new Error('Server stopped')))
    await Promise.race([ready.promise, delay(10000, undefined, { ref: false }).then(() => check(false))])
    browser = await chromium.launch({ env: { PATH: process.env.PATH, HOME: process.env.HOME } })
    const initial = await snapshot(server)
    const warm = measurements()
    await Promise.all(['/api/market', '/api/history', '/api/liquidity'].map((path) =>
      warm.measure(path, () => read(base, 200, path, 30000))))
    const warmed = await snapshot(server)
    const result = warm.report()
    log({ methodology: 'One loopback process; two isolated Chromium journeys plus round-robin HTTP readers per wave. Every reader also requests one JUP SSE stream. Success-only nearest-rank P95 through validated body, first SSE event or UI action. RSS every 50 ms. REST attempts include startup checks, not billable WebSocket frames. Shared UTC ledger may include other processes.',
      warmup: result, startupRestAttempts: initial.rest, warmupRestAttempts: warmed.rest - initial.rest,
      warmupHistoryAttempts: warmed.history - initial.history })
    if (result.errors || result.http429) process.exitCode = 1
    // Never turn a failed cold cache fill into a repeated external load test.
    if (result.stages['/api/market'].errors || result.stages['/api/history'].errors) return
    for (const count of waves) await wave(server, browser, base, count)
    const total = await snapshot(server)
    log({ totalAnalystRestAttempts: total.rest, loadRestAttempts: total.rest - warmed.rest,
      loadHistoryAttempts: total.history - warmed.history, loadSharedLedgerDelta: total.calls - warmed.calls })
  } finally {
    server.kill()
    await browser?.close()
  }
}

if (process.send && process.argv[2] === 'serve') await serve()
else await main().catch(() => {
  log({ error: 'Load harness stopped. Check the production build, Chromium installation and local server settings.' })
  process.exitCode = 1
})
