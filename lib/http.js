import { isIP } from 'node:net'
import { guard } from './guard.js'

const normal = (ip) => ip?.replace(/^::ffff:/, '')

function isPrivateAddress(ip) {
  if (!ip) return false
  const value = normal(ip).toLowerCase()
  return (
    /^127\./.test(value) ||
    /^10\./.test(value) ||
    /^192\.168\./.test(value) ||
    /^172\.(?:1[6-9]|2\d|3[01])\./.test(value) ||
    /^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(value) ||
    /^169\.254\./.test(value) ||
    value === '::1' ||
    /^f[cd][0-9a-f]{2}:/.test(value) ||
    /^fe[89ab][0-9a-f]:/.test(value)
  )
}

function proxyClient(headers) {
  const real = normal(headers['x-real-ip']?.trim())
  if (real && isIP(real)) return real
  const forwarded = headers['x-forwarded-for']
  if (typeof forwarded !== 'string') return null
  const parts = forwarded.split(',').map((item) => normal(item.trim())).filter(Boolean)
  const last = parts.at(-1)
  return last && isIP(last) ? last : null
}

// Only an explicitly configured proxy can assert forwarding headers.
// - Literal IP (e.g. 127.0.0.1): directly connected proxy overwriting X-Forwarded-For with a single IP.
// - "private": managed cloud HTTPS edge (e.g. Railway) connecting over private/CGNAT/ULA networking.
export function requestOrigin(req, origin, proxy) {
  const { host, 'x-forwarded-for': client, 'x-forwarded-proto': scheme, 'x-forwarded-host': forwardedHost } = req.headers
  const peer = normal(req.socket.remoteAddress)
  if (proxy === 'private' && isPrivateAddress(peer)) {
    if (!origin?.startsWith('https://')) return null
    const probe = (req.url === '/healthz' || req.url === '/readyz') &&
      scheme === undefined && client === undefined && req.headers['x-real-ip'] === undefined
    if (probe) {
      req.clientAddress = peer
      req.publicOrigin = origin
      return origin
    }
    if (scheme !== 'https') return null
    const target = forwardedHost || host
    if (!target || !/^[\w.:[\]-]+$/.test(target) || URL.parse(`https://${target}`)?.origin !== origin) return null
    const addr = proxyClient(req.headers)
    if (!addr) return null
    req.clientAddress = addr
  } else if (proxy && proxy !== 'private' && peer === normal(proxy)) {
    if (!origin || scheme !== 'https' || !origin.startsWith('https://') || !isIP(client)) return null
    req.clientAddress = normal(client)
  } else {
    const protocol = req.socket.encrypted ? 'https' : 'http'
    if (!host || !/^[\w.:[\]-]+$/.test(host)) return null
    const own = URL.parse(`${protocol}://${host}`)
    if (!own || (origin ? own.origin !== origin : !['127.0.0.1','localhost','[::1]'].includes(own.hostname))) return null
    origin = own.origin
  }
  req.publicOrigin = origin
  return origin
}

export function headers(res, origin, embed) {
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:", "object-src 'none'", "base-uri 'none'", "form-action 'none'",
    `frame-ancestors ${embed ? "'self' https: http://localhost:* http://127.0.0.1:*" : "'none'"}`,
  ].join('; '))
  if (!embed) res.setHeader('X-Frame-Options', 'DENY')
  if (origin.startsWith('https://')) res.setHeader('Strict-Transport-Security', 'max-age=31536000')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Cache-Control', 'no-store')
}

// Operational metrics contain bounded counts only, no request or visitor identifiers.
export function metrics() {
  let finished = 0, errors = 0, limited = 0, latency = 0, slowest = 0
  const totals = { render: 0, runtime: 0, lcp: 0, cls: 0, fcp: 0 }
  const samples = { ...totals }
  function track(res) {
    const start = performance.now()
    res.once('finish', () => {
      if (res.getHeader('Content-Type') === 'text/event-stream') return
      const ms = Math.round(performance.now() - start)
      if (res.statusCode >= 500) errors++
      if (res.statusCode === 429) limited++
      finished++
      latency += ms
      slowest = Math.max(slowest, ms)
    })
  }
  async function record(req, res) {
    if (!guard.enter(req, res, 'vitals')) return
    if (req.headers['sec-fetch-site'] !== 'same-origin' || !/^text\/plain\b/i.test(req.headers['content-type']))
      return res.writeHead(403).end()
    if (!(Number(req.headers['content-length']) <= 100)) return res.writeHead(413).end()
    let body = ''
    for await (const chunk of req) body += chunk
    let input
    try { input = JSON.parse(body) } catch { return res.writeHead(400).end() }
    if (!input || typeof input !== 'object') return res.writeHead(400).end()
    const entries = Object.entries(input)
    for (const [key, n] of entries) {
      if (!Object.hasOwn(totals, key) || !Number.isInteger(n) || n < 0 || n > 120000) return res.writeHead(400).end()
    }
    for (const [key, n] of entries) {
      samples[key]++
      totals[key] += n
    }
    res.writeHead(204).end()
  }
  function summary() {
    const mean = (key) => samples[key] ? Math.round(totals[key] / samples[key]) : null
    return { finished, errors, limited, meanMs: finished ? Math.round(latency / finished) : null,
      slowestMs: slowest, samples, meanFcpMs: mean('fcp'), meanLcpMs: mean('lcp'), meanClsMilli: mean('cls'),
      renderErrors: totals.render, runtimeErrors: totals.runtime }
  }
  return { track, record, summary }
}
