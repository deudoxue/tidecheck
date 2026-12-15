import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { universe } from '../lib/universe.js'

const cutoff = Date.UTC(2027, 0, 1)

test('a configured listener cap shares one upstream and rejects duplicates, late ticks and access past expiry', async (t) => {
  const env = { TIDECHECK_STREAM_LIMIT: '2', TIDECHECK_CACHE_DIR: '', TIDECHECK_DAILY_CALLS: '100',
    COINGECKO_PRO_API_KEY: 'test', TIDECHECK_ANALYST_UNTIL: '2027-01-01' }
  for (const [name, value] of Object.entries(env)) {
    const old = process.env[name]
    process.env[name] = value
    t.after(() => {
      if (old == null) delete process.env[name]
      else process.env[name] = old
    })
  }
  t.mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: cutoff - 4000 })
  const sockets = []
  const original = globalThis.WebSocket
  globalThis.WebSocket = class {
    static OPEN = 1
    readyState = 1
    sent = []
    constructor() { sockets.push(this) }
    send(frame) { this.sent.push(JSON.parse(frame)) }
    close() { this.readyState = 3 }
    receive(frame) { this.onmessage({ data: JSON.stringify(frame) }) }
  }
  t.after(() => { globalThis.WebSocket = original })
  const { default: stream, streamStats } = await import('../api/stream.js')
  const { usage } = await import('../lib/usage.js')
  const token = universe[0]
  function read(ip) {
    const res = Object.assign(new EventEmitter(), {
      data: [], headers: {},
      writeHead(code, headers) { this.status = code; Object.assign(this.headers, headers); return this },
      setHeader(name, value) { this.headers[name] = value },
      write(frame) { this.data.push(JSON.parse(frame.slice(6))); return true },
      end() { this.emit('close') },
    })
    stream({ url: `/api/stream?id=${token.id}`, headers: {}, method: 'GET', clientAddress: ip }, res)
    return res
  }
  const one = read('192.0.2.1'), two = read('192.0.2.2')
  assert.equal(read('192.0.2.3').status, 429)
  assert.equal(sockets.length, 1)
  const ws = sockets[0]
  ws.receive({ type: 'welcome' })
  ws.receive({ type: 'confirm_subscription', identifier: ws.sent[0].identifier })
  const tick = { c: 'G1', n: 'solana', ta: token.mint, p: 2, t: Date.now() / 1000 }
  ws.receive(tick)
  ws.receive(tick)
  ws.receive({ ...tick, p: 1, t: tick.t - 1 })
  assert.deepEqual(one.data, [{ state: 'connecting' }, { state: 'waiting' }, { price: 2, updated: Date.now() }])
  assert.deepEqual(two.data, one.data)
  one.end()
  const late = read('192.0.2.3')
  assert.deepEqual(late.data, [two.data.at(-1)])
  assert.equal(streamStats().mints, 1)
  assert.equal(usage().stats().streamCredits, 1)
  for (let i = 0; i < 6; i++) ws.receive({ type: 'ping' })
  assert.equal(usage().stats().streamCredits, 2)
  assert.equal(usage().stats().calls, 0)
  t.mock.timers.tick(4000)
  assert.deepEqual(two.data.at(-1), { state: 'denied' })
  assert.equal(streamStats().active, 0)
  assert.equal(ws.readyState, 3)
  assert.deepEqual(read('192.0.2.4').data, [{ state: 'disabled' }])
  assert.equal(sockets.length, 1)
})
