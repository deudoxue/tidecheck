import { createServer } from 'node:http'
import { createServer as secureServer } from 'node:https'
import { isIP } from 'node:net'
import { homedir } from 'node:os'
import { readFile, readdir } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { privateDirectory } from './lib/cache.js'
import { gzipSync } from 'node:zlib'
import { headers, metrics, requestOrigin } from './lib/http.js'
import { analystAvailable, guard } from './lib/guard.js'
import { usage } from './lib/usage.js'
import { joinHistory, longWindow } from './lib/calendar.js'
import { parseView, permalink } from './src/research.js'
import { pageMetadata, socialCard } from './lib/social.js'

const env = process.env
const port = Number(env.PORT ?? 3000)
const host = env.HOST || (env.RAILWAY_ENVIRONMENT_ID ? '::' : '127.0.0.1')
const origin = env.TIDECHECK_ORIGIN || (env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : undefined)
const proxy = env.TIDECHECK_PROXY || (env.RAILWAY_ENVIRONMENT_ID && origin?.startsWith('https://') ? 'private' : undefined)
if (origin && (URL.parse(origin)?.origin !== origin || !/^https?:\/\//.test(origin)))
  throw new Error('TIDECHECK_ORIGIN must be a canonical http(s) origin without a path')
if (proxy && ((proxy !== 'private' && !isIP(proxy)) || !origin?.startsWith('https://')))
  throw new Error('Expected a single proxy IP (or "private") and HTTPS origin')
const tls = env.TIDECHECK_TLS_CERT || env.TIDECHECK_TLS_KEY
if (!['127.0.0.1','localhost','::1'].includes(host) && !(origin?.startsWith('https://') && (proxy || tls)))
  throw new Error('Non-local binds require HTTPS and TIDECHECK_ORIGIN')
const contact = env.TIDECHECK_CONTACT || ''
if (contact && !/^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$/.test(contact))
  throw new Error('Expected an email address for TIDECHECK_CONTACT')
if (!contact && origin && !['127.0.0.1','localhost','[::1]'].includes(new URL(origin).hostname))
  throw new Error('Configure TIDECHECK_CONTACT for the operator of this origin')
env.TIDECHECK_CACHE_DIR ||= join(homedir(), '.cache', 'tidecheck')
const dir = await privateDirectory(true)
if (!dir)
  throw new Error('Use a private, user-owned cache directory (0700) outside the project')
env.TIDECHECK_CACHE_DIR = dir
const routes = new Map()
for (const name of ['market', 'history', 'liquidity', 'chain', 'candles', 'stream']) {
  routes.set(`/api/${name}`, await import(`./api/${name}.js`))
}
const { sourceHealth, startWarming } = await import('./lib/warming.js')
const runtime = metrics()
const ledger = usage()
const html = (await readFile('dist/index.html', 'utf8')).replace('<head>',
  `<head><meta name="tidecheck-metrics" content="local"><meta name="tidecheck-contact" content="${contact}">`)
const types = { '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.png': 'image/png' }
const files = new Map()
for (const path of ['coins.webp', 'tide.svg', ...(await readdir('dist/assets')).map((name) => 'assets/' + name)]) {
  const type = types[extname(path)]
  if (!type) continue
  const bytes = await readFile('dist/' + path)
  const gzip = /\.(js|css|svg)$/.test(path) ? gzipSync(bytes) : null
  files.set('/' + path, { type, bytes, gzip })
}

const cards = new Map()
let rendering = 0
async function card(req, res, url) {
  if (!guard.enter(req, res, 'share')) return
  const view = parseView(url)
  const paid = analystAvailable()
  const key = `${paid}:${permalink(url.href, view)}`
  let entry = cards.get(key)
  if (!entry || entry.until <= Date.now()) {
    if (rendering >= 3) return res.writeHead(429, { 'Retry-After': 10 }).end()
    if (entry) clearTimeout(entry.timer)
    if (cards.size >= 32) {
      const oldest = cards.keys().next().value
      clearTimeout(cards.get(oldest).timer)
      cards.delete(oldest)
    }
    rendering++
    entry = { until: Math.min(Date.now() + 300000, paid ? ledger.expiry : Infinity) }
    const current = entry
    current.result = (async () => {
      const [data, history] = await Promise.all([
        routes.get('/api/market').marketData().catch(() => null),
        longWindow(view.period) ? routes.get('/api/history').historyData().catch(() => null) : null,
      ])
      current.until = Math.min(current.until, data?.expires ?? Date.now() + 15000, history?.expires ?? Infinity)
      return socialCard(url, data && current.until > Date.now() && data.pro === paid ? joinHistory(data, paid ? history : null) : null)
    })().finally(() => { rendering-- })
    current.timer = setTimeout(() => cards.delete(key), current.until - Date.now()).unref()
    cards.set(key, entry)
  }
  const image = await entry.result.catch((error) => {
    clearTimeout(entry.timer)
    if (cards.get(key) === entry) cards.delete(key)
    throw error
  })
  if (paid && !analystAvailable()) return res.writeHead(503).end()
  res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-cache' }).end(image)
}

async function serve(req, res) {
  runtime.track(res)
  const base = requestOrigin(req, origin, proxy)
  if (!base || !req.url.startsWith('/') || req.url.startsWith('//') || req.url.includes('\\')) return res.writeHead(400).end()
  if (req.url.length > 2048) return res.writeHead(414).end()
  const url = new URL(req.url, base)
  const path = url.pathname
  const page = path === '/' || path === '/index.html'
  headers(res, base, page && url.searchParams.get('embed') === '1')
  if (path === '/api/vitals') return runtime.record(req, res)
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end()
  if (req.headers['transfer-encoding'] || Number(req.headers['content-length'] || 0)) return res.writeHead(400).end()
  if (routes.has(path)) return routes.get(path).default(req, res)
  if (path === '/healthz' || path === '/readyz') {
    const sources = sourceHealth()
    const ready = path === '/healthz' || ['fresh', 'partial'].includes(sources.market.status)
    return res.writeHead(ready ? 200 : 503, { 'Content-Type': 'application/json' })
      .end(JSON.stringify({ status: ready ? 'ok' : 'unavailable', sources }))
  }
  if (path === '/share.png') return card(req, res, url)
  if (page) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    return res.end(pageMetadata(html, url))
  }
  const asset = files.get(path)
  if (!asset) return res.writeHead(404).end()
  res.setHeader('Content-Type', asset.type)
  res.setHeader('Cache-Control', path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600')
  if (asset.gzip) {
    res.setHeader('Vary', 'Accept-Encoding')
    if (/(?:^|,\s*)gzip(?:,|$)/i.test(req.headers['accept-encoding'])) {
      res.setHeader('Content-Encoding', 'gzip')
      return res.end(asset.gzip)
    }
  }
  res.end(asset.bytes)
}

const options = { headersTimeout: 8000, requestTimeout: 15000, keepAliveTimeout: 5000, maxHeaderSize: 8192 }
const server = tls ? secureServer({ ...options, key: await readFile(env.TIDECHECK_TLS_KEY), cert: await readFile(env.TIDECHECK_TLS_CERT) }) : createServer(options)
server.setTimeout(30000, (socket) => socket.destroy())
server.on('request', (req, res) => {
  serve(req, res).catch(() => {
    if (!res.headersSent) res.writeHead(500).end()
    else res.destroy()
  })
})
function report() {
  console.log(JSON.stringify({ service: 'tidecheck', http: runtime.summary(), analyst: ledger.stats(), streams: routes.get('/api/stream').streamStats() }))
}
server.listen(port, host, () => {
  console.log(`Tidecheck ready: ${origin || `${tls ? 'https' : 'http'}://${host}:${server.address().port}`} (${host}:${server.address().port})`)
  ledger.poll().then(() => {
    report()
    server.once('close', startWarming())
  })
  const timer = setInterval(() => ledger.poll().then(report), 900000).unref()
  server.once('close', () => clearInterval(timer))
  process.on('SIGUSR2', report)
})
