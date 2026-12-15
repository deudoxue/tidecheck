import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { encodeSnapshot, sendSnapshot } from '../lib/snapshot.js'

test('clients can revalidate across encodings without losing market precision or caching stale data', async (t) => {
  const data = { prices: [0.00000003110987, 4.5, 1e-10], reserve: null }
  const snapshot = await encodeSnapshot(data)
  const server = createServer((req, res) => {
    res.setHeader('Vary', 'Origin')
    sendSnapshot(req, res, snapshot, Date.now() + (req.url === '/stale' ? -1000 : 12_000))
  })
  server.listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const base = `http://127.0.0.1:${server.address().port}`
  const compressed = await fetch(base, { headers: { 'Accept-Encoding': 'br, gzip' } })
  assert.equal(compressed.headers.get('content-encoding'), 'gzip')
  assert.match(compressed.headers.get('vary'), /Origin, Accept-Encoding/)
  assert.deepEqual(await compressed.json(), data)
  const identity = await fetch(base + '/stale', { headers: { 'Accept-Encoding': 'gzip;q=0, identity' } })
  assert.equal(identity.headers.get('content-encoding'), null)
  assert.equal(identity.headers.get('cache-control'), 'no-cache')
  assert.deepEqual(await identity.json(), data)
  const hit = await fetch(base, { headers: { 'If-None-Match': compressed.headers.get('etag') } })
  assert.equal(hit.status, 304)
  assert.equal(await hit.text(), '')
})
