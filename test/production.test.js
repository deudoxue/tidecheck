import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { budget, limited } from '../lib/usage.js'
import { requestOrigin } from '../lib/http.js'
import { qualityLabel, selectionQuality } from '../src/quality.js'

const start = Date.UTC(2026, 11, 30)

test('shared daily debits survive a restart, reset at UTC midnight and stop on expiry', () => {
  const directory = mkdtempSync(join(tmpdir(), 'tide-usage-'))
  let clock = start
  const settings = { directory, now: () => clock, limit: 2, until: '2027-01-01' }
  const a = budget(settings)
  const b = budget(settings)
  try {
    assert.ok(a.charge())
    assert.equal(b.allows(2), false)
    assert.ok(b.charge())
    assert.equal(a.charge(), false)
    assert.equal(b.stats().calls, 2)
    clock += 86400000
    assert.ok(b.charge())
    assert.equal(a.stats().calls, 1)
    clock += 86400000
    assert.equal(a.charge(), false)
  } finally {
    a.close(); b.close()
    rmSync(directory, { recursive: true })
  }
})

test('quota cooldown blocks new charges without changing the count and honors a zero budget', () => {
  let now = start
  const limits = { until: '2027-01-01', limit: 8, now: () => now }
  const meter = budget(limits)
  meter.observe(429, '120')
  now += 119999
  assert.equal(meter.charge(), false)
  now++
  assert.equal(meter.charge(), true)
  meter.observe(401)
  assert.equal(meter.allows(), false)
  assert.equal(meter.stats().calls, 1)
  assert.equal(budget({ ...limits, limit: 0 }).charge(), false)
  assert.throws(() => budget({ ...limits, limit: -1 }))
  assert.throws(() => budget({ ...limits, until: '2027-02-30' }))
})

test('untrusted peers cannot supply their origin or client IP; accept a single trusted TLS hop', () => {
  const proxy = '127.0.0.1', origin = 'https://market.example'
  const req = { socket: { remoteAddress: '10.0.0.2' }, headers: { host: 'localhost:3000', 'x-forwarded-proto': 'https', 'x-forwarded-for': '192.0.2.3' } }
  assert.equal(requestOrigin(req, origin, proxy), null)
  assert.equal(req.clientAddress, undefined)
  req.socket.remoteAddress = '::ffff:127.0.0.1'
  assert.equal(requestOrigin(req, origin, proxy), origin)
  assert.equal(req.clientAddress, '192.0.2.3')
  req.headers['x-forwarded-for'] += ', 127.0.0.1'
  assert.equal(requestOrigin(req, origin, proxy), null)
  req.headers.host = 'evil.example'
  assert.equal(requestOrigin(req), null)
})

test('managed cloud proxy mode accepts private peers with matching HTTPS host and rejects public peers', () => {
  const origin = 'https://tidecheck.up.railway.app'
  const ok = {
    url: '/',
    socket: { remoteAddress: '::ffff:100.64.0.12' },
    headers: {
      host: 'tidecheck.up.railway.app',
      'x-forwarded-proto': 'https',
      'x-forwarded-for': '198.51.100.9, 203.0.113.42',
    },
  }
  assert.equal(requestOrigin(ok, origin, 'private'), origin)
  assert.equal(ok.clientAddress, '203.0.113.42')

  const realIp = {
    url: '/',
    socket: { remoteAddress: 'fd12::1' },
    headers: {
      host: 'internal:3000',
      'x-forwarded-host': 'tidecheck.up.railway.app',
      'x-forwarded-proto': 'https',
      'x-real-ip': '203.0.113.77',
    },
  }
  assert.equal(requestOrigin(realIp, origin, 'private'), origin)
  assert.equal(realIp.clientAddress, '203.0.113.77')

  // Public peer cannot spoof private-proxy forwarding headers.
  const external = {
    url: '/',
    socket: { remoteAddress: '203.0.113.5' },
    headers: { host: 'tidecheck.up.railway.app', 'x-forwarded-proto': 'https', 'x-forwarded-for': '192.0.2.1' },
  }
  assert.equal(requestOrigin(external, origin, 'private'), null)

  // Foreign host and non-HTTPS scheme are rejected.
  const badHost = {
    url: '/',
    socket: { remoteAddress: '10.0.0.8' },
    headers: { host: 'evil.example', 'x-forwarded-proto': 'https', 'x-forwarded-for': '192.0.2.1' },
  }
  assert.equal(requestOrigin(badHost, origin, 'private'), null)
  const badScheme = {
    url: '/',
    socket: { remoteAddress: '10.0.0.8' },
    headers: { host: 'tidecheck.up.railway.app', 'x-forwarded-proto': 'http', 'x-forwarded-for': '192.0.2.1' },
  }
  assert.equal(requestOrigin(badScheme, origin, 'private'), null)

  // Internal private-network healthcheck probe works without forwarding headers, but rejects spoofed ones.
  const probe = { url: '/healthz', socket: { remoteAddress: '100.64.0.2' }, headers: { host: 'healthcheck.railway.app' } }
  assert.equal(requestOrigin(probe, origin, 'private'), origin)
  const spoofedProbe = {
    url: '/healthz',
    socket: { remoteAddress: '100.64.0.2' },
    headers: { host: 'healthcheck.railway.app', 'x-forwarded-proto': 'http', 'x-forwarded-for': '192.0.2.1' },
  }
  assert.equal(requestOrigin(spoofedProbe, origin, 'private'), null)
})

test('decoded bytes count even if an upstream length header understates the body', async () => {
  const input = () => new Response('123456', { headers: { 'content-length': '1' } })
  assert.equal(await limited(input(), 6).json(), 123456)
  await assert.rejects(limited(input(), 5).json(), /too large/)
})

test('a missing reserve reduces weighted coverage even if every token has a price', () => {
  const stats = { all: { total: 6 }, rows: [1,2,3,4,5,null].map((reserve) => ({ reserve })) }
  assert.equal(selectionQuality(stats, 6, true), 'Partial coverage')
  assert.equal(selectionQuality(stats, 6, false), 'Complete coverage')
  assert.equal(qualityLabel(2, 2), 'Limited sample')
  assert.equal(qualityLabel(2, 2, true), 'Stale data')
})
