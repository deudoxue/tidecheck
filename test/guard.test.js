import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ServerResponse } from 'node:http'
import { createGuard, Throttled } from '../lib/guard.js'
import market from '../api/market.js'
import history from '../api/history.js'
import liquidity from '../api/liquidity.js'
import chain from '../api/chain.js'
import candles from '../api/candles.js'
import stream from '../api/stream.js'

const minute = 60_000
const local = 'http://localhost:5173'

function request(url, headers, remoteAddress = '127.0.0.1') {
  return { url, method: 'GET', headers: { host: 'localhost:5173', ...headers }, socket: { remoteAddress } }
}

function admit(guard, req, name = 'market') {
  const res = new ServerResponse(req)
  const search = guard.enter(req, res, name)
  return { res, search }
}

test('all endpoints reject cross-origin, unsupported methods and arbitrary targets before lookup', async () => {
  for (const [name, handle] of Object.entries({ market, history, liquidity, chain, candles, stream })) {
    const path = `/api/${name}`
    for (const [req, status] of [
      [{ ...request(path), method: 'HEAD' }, 405],
      [request(path, { 'sec-fetch-site': 'same-site' }), 403],
      [request(path, { origin: 'https://other.example' }), 403],
      [request(`${path}?url=https://example.org`), 400],
      [request(`${path}/../${name}`), 404],
    ]) {
      const res = new ServerResponse(req)
      await handle(req, res)
      assert.equal(res.statusCode, status, name)
    }
  }
})

test('only canonical parameters reach the token, preset and period lookups', async () => {
  for (const [handle, url] of [
    [market, '/api/market?part=daily'],
    [market, '/api/market?part=hourly&part=hourly'],
    [chain, '/api/chain?min=1e5'],
    [chain, '/api/chain?view=extended&sort=h6_trending'],
    [chain, '/api/chain?view=other'],
    [chain, '/api/chain?sort=__proto__'],
    [chain, '/api/chain?page=1&page=2'],
    [chain, '/api/chain?id=raydium&sort=h6_trending'],
    [candles, '/api/candles?id=raydium&period=7D&id=raydium'],
    [stream, '/api/stream?id=raydium&token=other'],
  ]) {
    const req = request(url)
    const res = new ServerResponse(req)
    await handle(req, res)
    assert.equal(res.statusCode, 400, url)
  }
})

test('CLI, embedded same-origin reads, IPv6 and mounted Vite routes share strict origin and path checks', () => {
  const guard = createGuard()
  assert.equal(admit(guard, request('/api/market?part=hourly')).search.get('part'), 'hourly')
  const mounted = request('/?part=hourly', { origin: local, referer: `${local}/?embed=1`, 'sec-fetch-site': 'same-origin' })
  mounted.originalUrl = '/api/market?part=hourly'
  assert.equal(admit(guard, mounted).search.get('part'), 'hourly')
  mounted.originalUrl = '/api/market/api/market?part=hourly'
  assert.equal(admit(guard, mounted).res.statusCode, 404)
  const https = request('/', { host: '[::1]:5173', origin: 'https://[::1]:5173' })
  https.socket.encrypted = true
  assert.equal(admit(guard, https).search.size, 0)
  for (const headers of [
    { 'sec-fetch-site': 'cross-site' },
    { origin: 'null' },
    { origin: 'https://localhost:5173', 'x-forwarded-proto': 'https' },
    { origin: 'http://localhost:5174', 'sec-fetch-site': 'same-origin' },
    { referer: 'http://localhost:5173@other.example/' },
    { origin: local, referer: 'not a URL' },
  ]) assert.equal(admit(guard, request('/', headers)).res.statusCode, 403)
  assert.equal(admit(guard, request('//example.org/api/market')).res.statusCode, 404)
})

test('the same socket IP cannot bypass limits with aliases, proxy headers or another endpoint', () => {
  let now = 59_000
  const guard = createGuard(() => now)
  for (let i = 0; i < 60; i++) {
    const addr = i % 2 ? '::ffff:127.0.0.1' : '127.0.0.1'
    const req = request('/', { 'x-forwarded-for': `192.0.2.${i}` }, addr)
    assert.equal(admit(guard, req, i % 2 ? 'market' : 'history').search.size, 0)
  }
  now = minute
  const { res } = admit(guard, request('/'), 'chain')
  assert.equal(res.statusCode, 429)
  assert.equal(Number(res.getHeader('retry-after')), 59)
  assert.equal(admit(guard, request('/', {}, '192.0.2.1')).search.size, 0)
  now = 119_000
  assert.equal(admit(guard, request('/')).search.size, 0)
})

test('rotating addresses cannot evict active admissions or reset the process limit', () => {
  let now = 0
  const guard = createGuard(() => now)
  for (let i = 0; i < 360; i++) {
    const req = request('/', {}, `2001:db8::${i}`)
    assert.equal(admit(guard, req).search.size, 0)
    now++
  }
  assert.equal(admit(guard, request('/')).res.statusCode, 429)
  now = minute
  assert.equal(admit(guard, request('/')).search.size, 0)
  assert.equal(admit(guard, request('/')).res.statusCode, 429)
})

test('bursting detail reads leaves a full 61-series cold load and market refresh available', () => {
  let now = 0
  const guard = createGuard(() => now)
  for (let i = 0; i < 40; i++) guard.consume('detail')
  assert.throws(() => guard.consume('detail'), Throttled)
  for (let i = 0; i < 3; i++) guard.consume('market')
  guard.check('history', 61)
  for (let i = 0; i < 61; i++) {
    guard.consume('history')
    now += 160
  }
  now = minute
  assert.throws(() => guard.check('history', 61), { retryAfter: 10 })
  guard.consume('history')
  assert.throws(() => guard.consume('history'), { retryAfter: 1 })
})

test('the rolling daily ceiling survives minute resets and frees only aged starts', () => {
  let now = 0
  const guard = createGuard(() => now)
  for (let batch = 0; batch < 4; batch++) {
    for (let i = 0; i < 61; i++) guard.consume('history')
    now += minute
  }
  now = 1440 * minute - 1
  assert.throws(() => guard.consume('history'), { retryAfter: 1 })
  now++
  for (let i = 0; i < 61; i++) guard.consume('history')
  assert.throws(() => guard.consume('history'), { retryAfter: 60 })
})

test('stream leases account for shared IPs, global capacity, disconnects and provider usage', () => {
  let now = 0
  const guard = createGuard(() => now)
  const releases = []
  for (let i = 0; i < 8; i++) {
    const req = request('/', {}, `192.0.2.${i}`)
    for (let count = 0; count < 3; count++) releases.push(guard.openStream(req))
    assert.throws(() => guard.openStream(req), Throttled)
  }
  const other = request('/')
  assert.throws(() => guard.openStream(other), Throttled)
  releases.pop()()
  releases.push(guard.openStream(other))
  for (const release of releases) release()
  for (let i = 0; i < 12; i++) guard.consume('connections')
  assert.throws(() => guard.consume('connections'), Throttled)
  for (let i = 0; i < 1200; i++) guard.consume('frames')
  assert.throws(() => guard.openStream(other), { retryAfter: 60 })
  now = minute
  const release = guard.openStream(other)
  release()
})
